// versus: opens private 1v1 matches and starts their games.
//
// POST { action, ... } → 200 match (VersusMatch), or 4xx/5xx { error }
//
//   create { mode, token }              signed-in host; also returns seatToken
//   join   { code, nickname?, token }   friend, signed in or guest; also seatToken
//   ready  { seatToken, round }         starts the game once both are ready
//
// `token` is a Turnstile token: creating and joining pass the bot check. After
// that the random seat token proves who is asking, so guests need no account.
//
// Everything during a game (answers, state, giving up) goes straight to the
// database functions in the versus migration, because the first correct answer
// wins. This function makes the questions: the database keeps them, and hands
// out only the current one, so nobody can look ahead.
import { adminClient, corsHeaders, json, readJson, requireUser } from "../_shared/http.ts";
import { makeRound, paletteFor, RULES, type RoundSpec } from "../_shared/stroop.ts";
import { clientIp, verifyTurnstile } from "../_shared/turnstile.ts";
import {
  isVersusMode,
  nicknameProblem,
  normalizeCode,
  randomCode,
  VERSUS_TOTAL_MS,
  type VersusMatch,
  type VersusMode,
} from "../_shared/versus.ts";

/** Matches one host may open per hour. */
const MATCHES_PER_HOUR = 30;
/** Joins per IP per hour, wrong codes included, so codes can't be guessed. */
const JOINS_PER_HOUR = 40;
/** From both being ready to the first question: time to hear about it, then 3·2·1. */
const LEAD_MS = 5500;
/** More than two minutes can hold: each takes 1.3 s of pause plus an answer. */
const QUESTIONS = 120;

const ERRORS: Record<string, [string, number]> = {
  banned: ["hosting is off for this account", 403],
  too_many: ["too many matches this hour; try again later", 429],
  no_profile: ["your account has no username yet; try again", 409],
  not_found: ["this match is over or the code is wrong", 404],
  full: ["this match already has two players", 409],
};

type Snapshot = VersusMatch & { error?: string };

/** Real randomness rather than a seed: nothing has to be replayed. */
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

function makeQuestions(mode: VersusMode): RoundSpec[] {
  const rules = RULES[mode];
  const palette = paletteFor(rules.options);
  const opts = { shuffle: rules.shuffleButtons, mislabel: rules.mislabelButtons };
  const out: RoundSpec[] = [];
  while (out.length < QUESTIONS) out.push(makeRound(palette, out.at(-1) ?? null, opts, random));
  return out;
}

const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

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
      // Someone with a guest session (guests on the leaderboard) is still a
      // guest here: they can't host, and they join under a nickname.
      const session = await requireUser(req, admin);
      const user = session?.is_anonymous ? null : session;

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
            p_token: seatToken,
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
        p_token: seatToken,
      });
      return joined.error ? refuse(joined.error) : json({ ...joined, seatToken });
    }

    const seatToken = body?.seatToken;
    if (typeof seatToken !== "string" || !/^[0-9a-f]{64}$/.test(seatToken)) {
      return json({ error: "bad seat" }, 400);
    }
    if (action === "ready") {
      const round = body?.round;
      if (typeof round !== "number" || !Number.isInteger(round)) {
        return json({ error: "bad round" }, 400);
      }
      const match = await rpc<Snapshot | null>("versus_sync", { p_token: seatToken });
      if (!match) return refuse("not_found");
      return json(
        await rpc("versus_ready", {
          p_token: seatToken,
          p_round: round,
          p_questions: makeQuestions(match.mode),
          p_lead_ms: LEAD_MS,
          p_question_ms: RULES[match.mode].roundMs,
          p_total_ms: VERSUS_TOTAL_MS,
        }),
      );
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error("versus failed", action, e);
    return json({ error: "server error; try again" }, 500);
  }
});
