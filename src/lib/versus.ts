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

/** Ask the `versus` Edge Function: opening, joining and starting. */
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

/**
 * Straight to the database, skipping the Edge Function: in a race for the
 * first answer the shorter trip matters. Null data means an unknown seat.
 */
async function direct(
  fn: "versus_sync" | "versus_buzz" | "versus_quit" | "versus_leave",
  args: Record<string, unknown>,
): Promise<Reply<VersusMatch>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: "versus isn't set up on this site", gone: false };
  const { data, error } = await sb.rpc(fn, args);
  if (error) return { ok: false, error: error.message || "network error", gone: false };
  if (!data) return { ok: false, error: "this match is over", gone: true };
  return { ok: true, data: data as VersusMatch };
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

/** How often to ask the server, as a fallback for live messages. */
const POLL_PLAYING_MS = 1000;
const POLL_LIVE_MS = 5000;
const POLL_ALONE_MS = 2000;

/**
 * Follow a match. The server's copy is the truth. The live channel only says
 * "something changed", so a dropped or forged message can't change a result.
 */
export function useVersusMatch(seat: Seat) {
  const [match, setMatch] = useState<VersusMatch | null>(null);
  /** Server clock minus performance.now(), from the quickest reply so far. */
  const [clock, setClock] = useState<{ offset: number; rtt: number } | null>(null);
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

  /** Run a request and take the state it returns. False if it didn't get through. */
  const act = useCallback(
    async (request: () => Promise<Reply<VersusMatch>>): Promise<boolean> => {
      const t0 = performance.now();
      const r = await request();
      const t1 = performance.now();
      if (!alive.current) return r.ok;
      if (!r.ok) {
        if (r.gone) setGone(true);
        else setError(r.error);
        return false;
      }
      setError(null);
      const m = r.data;
      const rtt = t1 - t0;
      setClock((c) => (c && c.rtt <= rtt ? c : { offset: m.at - (t0 + t1) / 2, rtt }));
      // Replies can arrive out of order: never go back to an older state.
      if (m.at >= newest.current) {
        newest.current = m.at;
        setMatch(m);
      }
      return true;
    },
    [],
  );

  const tellRival = useCallback(() => {
    if (isLive.current) {
      void channel.current?.send({ type: "broadcast", event: "changed", payload: {} });
    }
  }, []);

  const p_token = seat.token;
  const refresh = useCallback(
    () => act(() => direct("versus_sync", { p_token })),
    [act, p_token],
  );

  const status = match?.status;
  const over = gone || status === "closed";
  const pollMs =
    status === "playing" ? POLL_PLAYING_MS : live ? POLL_LIVE_MS : POLL_ALONE_MS;
  useEffect(() => {
    if (over) return;
    const first = setTimeout(() => void refresh());
    const poll = setInterval(() => {
      if (!document.hidden) void refresh();
    }, pollMs);
    const onShow = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [over, pollMs, refresh]);

  const topic = match?.topic;
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !topic || over) return;
    const ch = sb
      .channel(`versus:${topic}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "changed" }, () => void refresh())
      .subscribe((s) => {
        isLive.current = s === "SUBSCRIBED";
        setLive(isLive.current);
        // Tells a waiting host that their friend has arrived.
        tellRival();
      });
    channel.current = ch;
    return () => {
      isLive.current = false;
      channel.current = null;
      void sb.removeChannel(ch);
    };
  }, [topic, over, refresh, tellRival]);

  const ready = useCallback(
    async (round: number) => {
      const ok = await act(() =>
        call<VersusMatch>({ action: "ready", round, seatToken: p_token }),
      );
      if (ok) tellRival();
      return ok;
    },
    [act, tellRival, p_token],
  );

  const buzz = useCallback(
    async (round: number, q: number, pick: string, rtMs: number) => {
      const ok = await act(() =>
        direct("versus_buzz", {
          p_token,
          p_round: round,
          p_q: q,
          p_pick: pick,
          p_rt_ms: rtMs,
        }),
      );
      if (ok) tellRival();
      return ok;
    },
    [act, tellRival, p_token],
  );

  const quit = useCallback(
    async (round: number) => {
      if (await act(() => direct("versus_quit", { p_token, p_round: round }))) {
        tellRival();
      }
    },
    [act, tellRival, p_token],
  );

  const leave = useCallback(async () => {
    forgetSeat();
    // The opponent finds out on their next sync.
    await direct("versus_leave", { p_token });
  }, [p_token]);

  return {
    match,
    offset: clock?.offset ?? 0,
    gone: over,
    error,
    refresh,
    ready,
    buzz,
    quit,
    leave,
  };
}
