// versus: private 1v1 matches by invite link.
//
// POST { action, ... } → 200 match (VersusMatch), or 4xx/5xx { error }
//
//   create { mode, token }              signed-in host; also returns seatToken
//   join   { code, nickname?, token }   friend, signed in or guest; also seatToken
//   sync   { seatToken }                current state; also marks the player present
//   ready  { seatToken, round }         starts the round once both are ready
//   finish { seatToken, round, answers } or { …, forfeit: true }
//   leave  { seatToken }
//
// `token` is a Turnstile token: creating and joining pass the bot check. After
// that the random seat token proves who is asking, so guests need no account.
// Scores come from replaying the answers (checkRun), as in finish-run, but
// never reach the leaderboard: both players share a seed.
import { adminClient, corsHeaders, json, readJson, requireUser } from "../_shared/http.ts";
import { checkRun, PAUSE_AFTER_MISS_MS, RULES } from "../_shared/stroop.ts";
import { clientIp, verifyTurnstile } from "../_shared/turnstile.ts";
import {
  isVersusMode,
  nicknameProblem,
  normalizeCode,
  randomCode,
  type VersusMatch,
  type VersusMode,
} from "../_shared/versus.ts";

/** Matches one host may open per hour. */
const MATCHES_PER_HOUR = 30;
/** Joins per IP per hour, wrong codes included, so codes can't be guessed. */
const JOINS_PER_HOUR = 40;
/** From both being ready to the first word: time to hear about it, then 3·2·1. */
const LEAD_MS = 5500;
/** Extra time after the longest possible run before a silent player forfeits. */
const GRACE_MS = 15_000;

const ERRORS: Record<string, [string, number]> = {
  banned: ["hosting is off for this account", 403],
  too_many: ["too many matches this hour; try again later", 429],
  no_profile: ["your account has no username yet; try again", 409],
  not_found: ["this match is over or the code is wrong", 404],
  full: ["this match already has two players", 409],
};

type Snapshot = VersusMatch & { error?: string };

function runMs(mode: VersusMode): number {
  const r = RULES[mode];
  return (r.rounds ?? 0) * (r.roundMs + PAUSE_AFTER_MISS_MS) + GRACE_MS;
}

const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Keyed hash, so stored values can't be turned back into addresses. */
async function hashIp(ip: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(ip)));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const admin = adminClient();
  const body = await readJson(req);
  const action = body?.action;

  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  const refuse = (code: string) => {
    const [error, status] = ERRORS[code] ?? ["could not do that", 400];
    return json({ error }, status);
  };

  try {
    if (action === "create" || action === "join") {
      const token = body?.token;
      if (typeof token !== "string" || !token || token.length > 4096) {
        return json({ error: "missing bot check token" }, 400);
      }
      const ip = clientIp(req);
      const seatToken = hex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash = await sha256(seatToken);
      const user = await requireUser(req, admin);

      if (action === "create") {
        if (!user) return json({ error: "sign in to host a match" }, 401);
        const mode = body?.mode;
        if (!isVersusMode(mode)) return json({ error: "unknown mode" }, 400);
        const failed = await verifyTurnstile(token, ip);
        if (failed) return json({ error: failed }, 403);
        for (let i = 0; i < 5; i++) {
          const made = await rpc<Snapshot>("versus_create", {
            p_user: user.id,
            p_mode: mode,
            p_code: randomCode(),
            p_token_hash: tokenHash,
            p_max: MATCHES_PER_HOUR,
          });
          if (made.error === "code_taken") continue;
          return made.error ? refuse(made.error) : json({ ...made, seatToken });
        }
        return json({ error: "could not create the match" }, 500);
      }

      // Count the try first, so wrong codes use up the allowance too.
      const allowed = await rpc<boolean>("versus_attempt", {
        p_ip_hash: await hashIp(ip ?? "unknown"),
        p_max: JOINS_PER_HOUR,
      });
      if (!allowed) return json({ error: "too many tries; wait a while" }, 429);
      const code = normalizeCode(body?.code);
      if (!code) return refuse("not_found");
      const nickname = typeof body?.nickname === "string" ? body.nickname.trim() : "";
      if (!user) {
        const problem = nicknameProblem(nickname);
        if (problem) return json({ error: problem }, 400);
      }
      const failed = await verifyTurnstile(token, ip);
      if (failed) return json({ error: failed }, 403);
      const joined = await rpc<Snapshot>("versus_join", {
        p_code: code,
        p_user: user?.id ?? null,
        p_name: user ? null : nickname,
        p_token_hash: tokenHash,
      });
      return joined.error ? refuse(joined.error) : json({ ...joined, seatToken });
    }

    const seatToken = body?.seatToken;
    if (typeof seatToken !== "string" || !/^[0-9a-f]{64}$/.test(seatToken)) {
      return json({ error: "bad seat" }, 400);
    }
    const p_token_hash = await sha256(seatToken);

    if (action === "leave") {
      await rpc("versus_leave", { p_token_hash });
      return json({ ok: true });
    }

    const match = await rpc<Snapshot | null>("versus_sync", { p_token_hash });
    if (!match) return refuse("not_found");
    if (action === "sync") return json(match);

    const round = body?.round;
    if (typeof round !== "number" || !Number.isInteger(round)) {
      return json({ error: "bad round" }, 400);
    }

    if (action === "ready") {
      return json(
        await rpc("versus_ready", {
          p_token_hash,
          p_round: round,
          p_seed: crypto.getRandomValues(new Uint32Array(1))[0],
          p_lead_ms: LEAD_MS,
          p_run_ms: runMs(match.mode),
        }),
      );
    }

    if (action === "finish") {
      if (match.status !== "playing" || match.round !== round) return json(match);
      const check =
        body?.forfeit === true
          ? null
          : checkRun(match.mode, Number(match.seed), body?.answers, match.startedMsAgo ?? 0);
      return json(
        await rpc("versus_finish", {
          p_token_hash,
          p_round: round,
          p_outcome: !check ? "forfeit" : check.ok ? "scored" : "rejected",
          p_score: check?.ok ? check.score : null,
          p_avg_rt_ms: check?.ok ? check.avgRtMs : null,
          p_answers: check?.ok ? body?.answers : null,
          p_reason: check && !check.ok ? check.reason : null,
        }),
      );
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error("versus failed", action, e);
    return json({ error: "server error; try again" }, 500);
  }
});
