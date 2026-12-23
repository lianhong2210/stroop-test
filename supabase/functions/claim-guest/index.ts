// claim-guest: after a guest signs in, move their scores to the account.
//
// POST { guestToken: string }   (Authorization: the account's session)
// → 200 { claimed: boolean }
// → 400 / 401 / 500 { error }
//
// `guestToken` is the guest's own access token, so holding it proves the
// scores are theirs to move. See claim_guest in the guest migration.
import { adminClient, corsHeaders, json, readJson, requireUser } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user || user.is_anonymous) return json({ error: "sign in first" }, 401);

  const body = await readJson(req);
  const guestToken = body?.guestToken;
  if (typeof guestToken !== "string" || !guestToken || guestToken.length > 8192) {
    return json({ error: "missing guest token" }, 400);
  }
  const { data, error: guestError } = await admin.auth.getUser(guestToken);
  if (guestError) {
    // Only a definite "no" is final; the game retries after a server error.
    const status = guestError.status ?? 500;
    return status >= 400 && status < 500 && status !== 429
      ? json({ error: "guest session is over" }, 401)
      : json({ error: "could not check the guest session" }, 500);
  }
  if (!data.user?.is_anonymous) return json({ error: "not a guest" }, 400);

  const { data: claimed, error } = await admin.rpc("claim_guest", {
    p_guest: data.user.id,
    p_user: user.id,
  });
  if (error) {
    console.error("claim_guest failed", error);
    return json({ error: "could not move the scores" }, 500);
  }
  return json({ claimed: claimed === true });
});
