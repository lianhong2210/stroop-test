// start-run: check the player's Turnstile token, then issue a ranked run.
//
// POST { mode: "easy" | "normal" | "hard" | "overload", token: string }
// → 200 { runId, seed }
// → 400 / 401 / 403 / 429 { error }
//
// The player is signed in, or a guest (a Supabase anonymous user).
//
// The seed decides every round of the run, so the server can replay it later
// in finish-run and score the answers itself.
//
// Banned players and players over the hourly limit get no run; the game then
// plays unranked. The limit stops a script from playing thousands of runs
// until one happens to look human.
import { adminClient, corsHeaders, json, readJson, requireUser } from "../_shared/http.ts";
import { isDifficultyId } from "../_shared/stroop.ts";
import { clientIp, verifyTurnstile } from "../_shared/turnstile.ts";

/** Ranked runs one player may start per hour. A real player rarely gets near it. */
const RUNS_PER_HOUR = 60;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user) return json({ error: "no session for a ranked run" }, 401);

  const body = await readJson(req);
  const mode = body?.mode;
  const token = body?.token;
  if (!isDifficultyId(mode)) return json({ error: "unknown mode" }, 400);
  if (typeof token !== "string" || !token || token.length > 4096) {
    return json({ error: "missing bot check token" }, 400);
  }

  // Cheap checks before asking Cloudflare.
  const [{ data: ban, error: banError }, { count, error: countError }] = await Promise.all([
    admin.from("banned_players").select("user_id").eq("user_id", user.id).maybeSingle(),
    admin
      .from("runs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("started_at", new Date(Date.now() - 60 * 60 * 1000).toISOString()),
  ]);
  if (banError || countError) {
    console.error("start-run checks failed", banError ?? countError);
    return json({ error: "could not start the run" }, 500);
  }
  if (ban) return json({ error: "ranked play is off for this account" }, 403);
  if ((count ?? 0) >= RUNS_PER_HOUR) {
    return json({ error: "too many ranked runs this hour; try again later" }, 429);
  }

  const failed = await verifyTurnstile(token, clientIp(req));
  if (failed) return json({ error: failed }, 403);

  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const { data, error } = await admin
    .from("runs")
    .insert({ user_id: user.id, mode, seed })
    .select("id")
    .single();
  if (error || !data) {
    console.error("start-run insert failed", error);
    return json({ error: "could not start the run" }, 500);
  }

  return json({ runId: data.id, seed });
});
