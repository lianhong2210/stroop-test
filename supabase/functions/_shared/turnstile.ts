// Cloudflare Turnstile check, shared by start-run and versus.

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Must match the `action` the game sets on its Turnstile widget. */
const TURNSTILE_ACTION = "start-run";

export function clientIp(req: Request): string | null {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    null
  );
}

/** Null if the token is good, otherwise why it isn't. */
export async function verifyTurnstile(token: string, ip: string | null): Promise<string | null> {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return "server is missing TURNSTILE_SECRET_KEY";
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const res = await fetch(SITEVERIFY, { method: "POST", body: form });
  if (!res.ok) return `turnstile siteverify returned ${res.status}`;
  const out = (await res.json()) as {
    success: boolean;
    action?: string;
    "error-codes"?: string[];
  };
  if (!out.success) return `bot check failed (${(out["error-codes"] ?? []).join(", ") || "unknown"})`;
  if (out.action && out.action !== TURNSTILE_ACTION) return "bot check was for another action";
  return null;
}
