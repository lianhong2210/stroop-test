/**
 * Versus mode: types and rules shared by the game (Next.js) and the `versus`
 * Edge Function (Deno). Keep it free of imports, like stroop.ts.
 */

export type VersusMode = "easy" | "normal" | "hard";

/** Overload is left out: it's a hidden unlock, and an invite would give it away. */
export const VERSUS_MODES: VersusMode[] = ["easy", "normal", "hard"];

export function isVersusMode(v: unknown): v is VersusMode {
  return typeof v === "string" && (VERSUS_MODES as string[]).includes(v);
}

/* ---------- invite codes ---------- */

/** No I, L, O, 0 or 1: easy to read out and type. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function randomCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    // Drop the uneven tail so every letter is equally likely.
    if (b < 256 - (256 % CODE_ALPHABET.length)) {
      code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return code;
}

/** "k7q-x2m " → "K7QX2M", or null if it can't be a code. */
export function normalizeCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const code = v.toUpperCase().replace(/[\s-]/g, "");
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c))
    ? code
    : null;
}

/* ---------- match, as sent to a player ---------- */

export type Outcome = "scored" | "forfeit" | "rejected";

export interface VersusPlayer {
  seat: 1 | 2;
  name: string;
  /** Playing without an account. */
  guest: boolean;
  ready: boolean;
  /** Heard from in the last few seconds. */
  present: boolean;
  /** Left for good. */
  left: boolean;
  /** This round's result; null while still playing. */
  outcome: Outcome | null;
  /** Only once the round is over. */
  score: number | null;
  avgRtMs: number | null;
}

export interface VersusMatch {
  /** Server time of this state: replies can arrive out of order. */
  at: number;
  code: string;
  mode: VersusMode;
  topic: string;
  status: "lobby" | "playing" | "finished" | "closed";
  round: number;
  /** Only while playing. */
  seed: number | null;
  /** Milliseconds since the round's start; negative before it. */
  startedMsAgo: number | null;
  /** Which player is reading this. */
  seat: 1 | 2;
  players: VersusPlayer[];
}

/**
 * Seat that won a finished round, or 0 for a draw. Higher score, then faster
 * average. A player with no counted result loses to one who has one.
 */
export function winnerOf(players: VersusPlayer[]): 0 | 1 | 2 {
  const a = players.find((p) => p.seat === 1);
  const b = players.find((p) => p.seat === 2);
  const aIn = a?.outcome === "scored";
  const bIn = b?.outcome === "scored";
  if (!aIn && !bIn) return 0;
  if (!bIn) return 1;
  if (!aIn) return 2;
  const byScore = (a!.score ?? 0) - (b!.score ?? 0);
  if (byScore) return byScore > 0 ? 1 : 2;
  const byTime = (a!.avgRtMs ?? 0) - (b!.avgRtMs ?? 0);
  if (byTime) return byTime < 0 ? 1 : 2;
  return 0;
}

/* ---------- guest nicknames ---------- */

/** Same shape as usernames. */
export const NICKNAME_PATTERN = /^[A-Za-z0-9_-]{3,16}$/;

/** Blocked anywhere in a name. Only words that aren't part of ordinary ones. */
const BLOCKED_ANYWHERE = [
  "fuck", "shit", "cunt", "bitch", "nigger", "nigga", "faggot", "whore",
  "slut", "penis", "vagina", "hitler", "retard", "tranny", "pussy", "asshole",
  "molest",
  // Malay
  "pukimak", "kimak", "lancau", "lanjiao", "pantat", "sundal",
];

/** Blocked only as a whole word: these turn up inside innocent names. */
const BLOCKED_WORDS = [
  "ass", "arse", "cock", "dick", "cum", "fag", "rape", "nazi", "tits", "spic",
  "chink", "coon", "anal", "sex", "kkk", "puki", "butoh", "cibai",
  "babi", "kike", "wank", "wanker", "pedo", "paedo", "porn", "rapist",
];

/** Ordinary names that contain a blocked word (Yamashita). */
const INNOCENT = /shita/g;

/** "fuck" → /f+u+c+k+/, so "fuuuck" is caught but "shenanigans" isn't. */
const stretched = (w: string) => new RegExp([...w].join("+") + "+");

/** Names that could pass for whoever runs the game. */
const RESERVED = ["admin", "administrator", "moderator", "mod", "staff", "official", "system", "stroop"];

const LEET: Record<string, string> = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b",
};

/**
 * Basic filter for guest nicknames. Returns a message for the player, or null
 * if the name is fine. It sees through l33t digits, separators and repeated
 * letters, but it's a first line, not a guarantee.
 */
export function nicknameProblem(name: string): string | null {
  if (!NICKNAME_PATTERN.test(name)) return "Use 3–16 letters, numbers, _ or -.";
  const plain = name.toLowerCase().replace(/[0134578]/g, (d) => LEET[d] ?? d);
  const joined = plain.replace(/[^a-z]/g, "");
  const words = [joined, ...plain.split(/[^a-z]+/), ...name.toLowerCase().split(/[^a-z]+/)];
  const isWord = (w: string) => words.includes(w);
  if (
    BLOCKED_ANYWHERE.some((w) => stretched(w).test(joined.replace(INNOCENT, ""))) ||
    BLOCKED_WORDS.some(isWord)
  ) {
    return "Pick a different name.";
  }
  if (RESERVED.some(isWord)) return "That name is reserved.";
  return null;
}
