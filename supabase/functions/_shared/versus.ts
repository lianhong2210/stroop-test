/**
 * Versus mode: types and rules shared by the game (Next.js) and the `versus`
 * Edge Function (Deno). Keep it free of imports, like stroop.ts.
 */

export type VersusMode = "easy" | "normal" | "hard" | "overload";

export const VERSUS_MODES: VersusMode[] = ["easy", "normal", "hard", "overload"];

/** Every game lasts this long, however many questions that turns out to be. */
export const VERSUS_TOTAL_MS = 120_000;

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
  /** Questions this player answered first, and correctly. */
  score: number;
  wrong: number;
  /** Average time to answer, right or wrong; null before the first answer. */
  avgRtMs: number | null;
  /** Got the current question wrong, so is locked out of it. */
  out: boolean;
  gaveUp: boolean;
}

/** One question, the same for both players. Colours are ColorId in stroop.ts. */
export interface VersusQuestion {
  word: string;
  ink: string;
  order: string[];
  labelInks: string[] | null;
}

/** Times are the server's clock, in milliseconds. */
export interface VersusMatch {
  /** When this state was read: replies can arrive out of order. */
  at: number;
  code: string;
  mode: VersusMode;
  topic: string;
  status: "lobby" | "playing" | "finished" | "closed";
  /** Games played or started in this match. */
  round: number;
  /** Which player is reading this. */
  seat: 1 | 2;
  endsAt: number | null;
  /** Current question (from 0), and when it appears. */
  q: number;
  qAt: number | null;
  question: VersusQuestion | null;
  /** The question before: its ink, and who took it (null = nobody). */
  last: { winner: 1 | 2 | null; ink: string } | null;
  players: VersusPlayer[];
}

/**
 * Seat that won a finished game, or 0 for a draw. More points, then the
 * faster average. Giving up loses.
 */
export function winnerOf(players: VersusPlayer[]): 0 | 1 | 2 {
  const a = players.find((p) => p.seat === 1);
  const b = players.find((p) => p.seat === 2);
  if (!a || !b) return 0;
  if (a.gaveUp !== b.gaveUp) return a.gaveUp ? 2 : 1;
  if (a.score !== b.score) return a.score > b.score ? 1 : 2;
  const [x, y] = [a.avgRtMs ?? Infinity, b.avgRtMs ?? Infinity];
  return x === y || a.score === 0 ? 0 : x < y ? 1 : 2;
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
