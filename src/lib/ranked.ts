"use client";

import { ensurePlayer } from "./auth";
import type { DifficultyId } from "./difficulty";
import { getSupabase } from "./supabase";
import { takeTurnstileToken } from "./turnstile";
import type { RoundRecord } from "./trial";

/** Length of the 3 · 2 · 1 countdown. The ranked run is requested as it starts. */
export const COUNTDOWN_MS = 2400;
/** One beat of the countdown. The ranked run is due before the last one. */
export const COUNT_BEAT_MS = COUNTDOWN_MS / 3;
/** How long the countdown may hold for a late ranked run before playing unranked. */
export const RANKED_WAIT_MS = 1500;
/** Time kept back from the bot check for the start-run call itself. */
const START_RUN_MS = 500;

/** A run issued by the server: its rounds come from `seed`. */
export interface RankedRun {
  runId: string;
  seed: number;
}

export type Submission =
  | { status: "pending" }
  | {
      status: "accepted";
      score: number;
      avgRtMs: number;
      isBest: boolean;
      rank: number | null;
      best: { score: number; avgRtMs: number } | null;
    }
  /** Passed the checks but waits for a manual look before reaching the board. */
  | { status: "held"; score: number; avgRtMs: number }
  | { status: "rejected"; reason: string }
  | { status: "error"; reason: string };

export async function errorText(error: unknown): Promise<string> {
  // FunctionsHttpError carries the Response; our functions return { error }.
  const ctx = (error as { context?: unknown })?.context;
  if (ctx instanceof Response) {
    try {
      const body = (await ctx.clone().json()) as { error?: string };
      if (body?.error) return body.error;
    } catch {
      /* not JSON */
    }
  }
  return error instanceof Error ? error.message : "network error";
}

/**
 * Wake the start-run function so the real call doesn't pay for a cold start.
 * OPTIONS only: it issues nothing and doesn't count towards the hourly limit.
 */
export function warmRankedRun() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!base) return;
  void fetch(new URL("/functions/v1/start-run", base), {
    method: "OPTIONS",
  }).catch(() => {});
}

/**
 * Ask the server for a ranked run: passes the bot check, then gets a seed.
 * A player who isn't signed in becomes a guest first.
 * Resolves to null if anything fails, and the game runs unranked instead.
 */
export async function startRankedRun(
  mode: DifficultyId,
): Promise<RankedRun | null> {
  const sb = getSupabase();
  if (!sb) return null;
  // Side by side: both have to fit in the countdown.
  const pendingToken = takeTurnstileToken(
    2 * COUNT_BEAT_MS + RANKED_WAIT_MS - START_RUN_MS,
  );
  if (!(await ensurePlayer())) return null;
  const token = await pendingToken;
  if (!token) {
    console.warn("[ranked] bot check unavailable; playing unranked");
    return null;
  }
  const { data, error } = await sb.functions.invoke<RankedRun>("start-run", {
    body: { mode, token },
  });
  if (error || !data) {
    console.warn("[ranked] start-run failed:", await errorText(error));
    return null;
  }
  return data;
}

export async function finishRankedRun(
  runId: string,
  records: RoundRecord[],
): Promise<Submission> {
  const sb = getSupabase();
  if (!sb) return { status: "error", reason: "accounts are off" };
  const answers = records.map((r) => ({ p: r.picked, t: Math.round(r.rt) }));
  const { data, error } = await sb.functions.invoke<Submission>("finish-run", {
    body: { runId, answers },
  });
  if (error || !data) {
    return { status: "error", reason: await errorText(error) };
  }
  return data;
}
