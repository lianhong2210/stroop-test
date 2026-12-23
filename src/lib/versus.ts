"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  normalizeCode,
  type VersusMatch,
  type VersusMode,
} from "@shared/versus";
import { errorText } from "./ranked";
import { SITE_URL } from "./site";
import { getSupabase } from "./supabase";
import type { RoundRecord } from "./trial";
import { takeTurnstileToken } from "./turnstile";

export {
  nicknameProblem,
  normalizeCode,
  VERSUS_MODES,
  winnerOf,
  type VersusMatch,
  type VersusMode,
  type VersusPlayer,
} from "@shared/versus";

type Reply<T> = { ok: true; data: T } | { ok: false; error: string; gone: boolean };

async function call<T>(body: Record<string, unknown>): Promise<Reply<T>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: "versus isn't set up on this site", gone: false };
  const { data, error } = await sb.functions.invoke<T>("versus", { body });
  if (error || !data) {
    const status = (error as { context?: { status?: number } } | null)?.context?.status;
    return { ok: false, error: await errorText(error), gone: status === 404 };
  }
  return { ok: true, data };
}

/* ---------- this tab's seat ---------- */

export interface Seat {
  code: string;
  token: string;
}

// Per tab, so a reload keeps the seat and a second tab doesn't share it.
const SEAT_KEY = "stroop.versus.seat";
const INTENT_KEY = "stroop.versus.intent";

function readKey(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable: a reload loses the seat */
  }
}

export function savedSeat(code: string): Seat | null {
  try {
    const s = JSON.parse(readKey(SEAT_KEY) ?? "null") as Seat | null;
    return s && s.code === code && typeof s.token === "string" ? s : null;
  } catch {
    return null;
  }
}

export function forgetSeat() {
  writeKey(SEAT_KEY, null);
}

/** Google's redirect sign-in returns to the menu: remember to reopen versus. */
export function setVersusIntent(on: boolean) {
  writeKey(INTENT_KEY, on ? "1" : null);
}

/* ---------- invite links ---------- */

export function inviteUrl(code: string): string {
  const base = typeof window === "undefined" ? SITE_URL : window.location.origin;
  return `${base}/?vs=${code}`;
}

/** Keep the code in the address bar, so a reload comes back to the match. */
export function setUrlCode(code: string | null) {
  window.history.replaceState(null, "", code ? `/?vs=${code}` : "/");
}

/** What the page was opened for: an invite code, hosting, or neither. */
export function versusEntry(): { code: string | null } | null {
  const raw = new URLSearchParams(window.location.search).get("vs");
  if (raw !== null) return { code: normalizeCode(raw) ?? raw.slice(0, 12) };
  return readKey(INTENT_KEY) ? { code: null } : null;
}

/* ---------- opening a match ---------- */

/** Nobody is racing a countdown here, so the bot check may take its time. */
const BOT_CHECK_MS = 20_000;

async function enter(
  body: Record<string, unknown>,
): Promise<{ seat: Seat } | { error: string }> {
  const token = await takeTurnstileToken(BOT_CHECK_MS);
  if (!token) return { error: "The bot check didn't answer. Try again." };
  const r = await call<VersusMatch & { seatToken: string }>({ ...body, token });
  if (!r.ok) return { error: r.error };
  const seat = { code: r.data.code, token: r.data.seatToken };
  writeKey(SEAT_KEY, JSON.stringify(seat));
  setUrlCode(seat.code);
  return { seat };
}

export const createMatch = (mode: VersusMode) => enter({ action: "create", mode });

export const joinMatch = (code: string, nickname: string | null) =>
  enter({ action: "join", code, nickname });

/* ---------- a match in progress ---------- */

export interface RivalProgress {
  round: number;
  answered: number;
  correct: number;
}

/** How often to ask the server, as a fallback for live messages. */
const POLL_LIVE_MS = 5000;
const POLL_ALONE_MS = 2000;
const FINISH_TRIES = 4;

/**
 * Follow a match. The server's copy is the truth. The live channel only says
 * "something changed" and carries the opponent's progress for display, so a
 * dropped or forged message can't change a result.
 */
export function useVersusMatch(seat: Seat) {
  const [match, setMatch] = useState<VersusMatch | null>(null);
  /** performance.now() time of the current round's first word. */
  const [start, setStart] = useState<{
    round: number;
    at: number;
    /** This page opened with the round already under way, so its words may have been seen. */
    reloaded: boolean;
  } | null>(null);
  const [rival, setRival] = useState<RivalProgress | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const channel = useRef<RealtimeChannel | null>(null);
  const isLive = useRef(false);
  const newest = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const send = useCallback((event: string, payload: Record<string, unknown> = {}) => {
    if (isLive.current) void channel.current?.send({ type: "broadcast", event, payload });
  }, []);

  /** Run an action and take the state it returns. False if it didn't get through. */
  const act = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      const t0 = performance.now();
      const r = await call<VersusMatch>({ ...body, seatToken: seat.token });
      const t1 = performance.now();
      if (!alive.current) return r.ok;
      if (!r.ok) {
        if (r.gone) setGone(true);
        else setError(r.error);
        return false;
      }
      setError(null);
      const m = r.data;
      // Replies can arrive out of order: never go back to an older state.
      if (m.at < newest.current) return true;
      const reloaded = newest.current === 0 && (m.startedMsAgo ?? 0) > 0;
      newest.current = m.at;
      setMatch(m);
      const ago = m.startedMsAgo;
      if (m.status === "playing" && ago !== null) {
        // Kept from the first reply of a round, so the countdown never jumps.
        setStart((s) =>
          s?.round === m.round
            ? s
            : { round: m.round, at: (t0 + t1) / 2 - ago, reloaded },
        );
      }
      return true;
    },
    [seat.token],
  );

  const refresh = useCallback(() => act({ action: "sync" }), [act]);

  const status = match?.status;
  const over = gone || status === "closed";
  useEffect(() => {
    if (over) return;
    const first = setTimeout(() => void refresh());
    const poll = setInterval(
      () => {
        if (!document.hidden) void refresh();
      },
      live ? POLL_LIVE_MS : POLL_ALONE_MS,
    );
    const onShow = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [over, live, refresh]);

  const topic = match?.topic;
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !topic || over) return;
    const ch = sb
      .channel(`versus:${topic}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "changed" }, () => void refresh())
      .on("broadcast", { event: "progress" }, ({ payload }) => {
        const p = payload as Partial<RivalProgress> | undefined;
        if (
          Number.isInteger(p?.round) &&
          Number.isInteger(p?.answered) &&
          Number.isInteger(p?.correct)
        ) {
          setRival(p as RivalProgress);
        }
      })
      .subscribe((s) => {
        isLive.current = s === "SUBSCRIBED";
        setLive(isLive.current);
        // Tells a waiting host that their friend has arrived.
        if (isLive.current) send("changed");
      });
    channel.current = ch;
    return () => {
      isLive.current = false;
      channel.current = null;
      void sb.removeChannel(ch);
    };
  }, [topic, over, refresh, send]);

  const ready = useCallback(
    async (round: number) => {
      const ok = await act({ action: "ready", round });
      if (ok) send("changed");
      return ok;
    },
    [act, send],
  );

  /** Hand in a round; `records` null means giving up. Retries, then lets the deadline decide. */
  const finish = useCallback(
    async (round: number, records: RoundRecord[] | null) => {
      const body = records
        ? { answers: records.map((r) => ({ p: r.picked, t: Math.round(r.rt) })) }
        : { forfeit: true };
      for (let i = 0; i < FINISH_TRIES && alive.current; i++) {
        if (await act({ action: "finish", round, ...body })) {
          send("changed");
          return;
        }
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    },
    [act, send],
  );

  const progress = useCallback(
    (round: number, records: RoundRecord[]) =>
      send("progress", {
        round,
        answered: records.length,
        correct: records.filter((r) => r.outcome === "correct").length,
      }),
    [send],
  );

  const leave = useCallback(async () => {
    forgetSeat();
    // The opponent finds out on their next sync.
    await call({ action: "leave", seatToken: seat.token });
  }, [seat.token]);

  return { match, start, rival, gone: over, error, ready, finish, progress, leave };
}
