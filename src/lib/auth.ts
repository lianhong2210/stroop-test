"use client";

import type { User } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { nicknameProblem } from "@shared/versus";
import { forgetProgressOwner } from "./progressSync";
import { getSupabase, supabaseConfigured } from "./supabase";

export interface Profile {
  id: string;
  username: string;
}

export type AuthState =
  /** No Supabase env vars: accounts are switched off. */
  | { status: "off"; user: null; profile: null }
  | { status: "loading"; user: null; profile: null }
  | { status: "signed-out"; user: null; profile: null }
  /** Not signed in, but on the leaderboard: a Supabase anonymous user. */
  | { status: "guest"; user: User; profile: Profile | null }
  | { status: "signed-in"; user: User; profile: Profile | null };

const OFF: AuthState = { status: "off", user: null, profile: null };
const LOADING: AuthState = { status: "loading", user: null, profile: null };
const SIGNED_OUT: AuthState = { status: "signed-out", user: null, profile: null };

let state: AuthState = supabaseConfigured() ? LOADING : OFF;
const listeners = new Set<() => void>();
let started = false;

/**
 * The guest's access token, kept until they sign in. Signing in replaces the
 * guest's session (with a page load in between in the redirect flow), and this
 * is what proves the guest's scores are theirs to move to the account.
 */
const GUEST_TOKEN_KEY = "stroop.guest.token.v1";

function readGuestToken(): string | null {
  try {
    return window.localStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeGuestToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(GUEST_TOKEN_KEY, token);
    else window.localStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

function set(next: AuthState) {
  state = next;
  listeners.forEach((l) => l());
}

async function loadProfile(user: User, triesLeft = 3) {
  const sb = getSupabase();
  if (!sb) return;
  const { data, error } = await sb
    .from("profiles")
    .select("id, username")
    .eq("id", user.id)
    .maybeSingle();
  if (error) {
    // Otherwise one lost request leaves the menu showing "…" for a name.
    console.warn("[auth] couldn't load the profile:", error.message);
    if (triesLeft > 1) setTimeout(() => void loadProfile(user, triesLeft - 1), 2000);
    return;
  }
  // Ignore if the player signed out (or switched) while this was loading.
  if (state.user && state.user.id === user.id) {
    set({ ...state, profile: data ?? null });
  }
}

/**
 * Just signed in after playing as a guest: move the guest's scores over.
 * True if the server did, so the account's name may have changed.
 */
async function claimGuestScores(): Promise<boolean> {
  const guestToken = readGuestToken();
  const sb = getSupabase();
  if (!guestToken || !sb) return false;
  const { error } = await sb.functions.invoke("claim-guest", {
    body: { guestToken },
  });
  // Keep the token for another try only if the server couldn't be reached or
  // broke; a 4xx is a final answer.
  const status = (error as { context?: { status?: number } } | null)?.context?.status;
  if (!error || (status !== undefined && status >= 400 && status < 500)) {
    writeGuestToken(null);
  } else {
    console.warn("[auth] couldn't move the guest's scores:", error);
  }
  return !error;
}

function start() {
  if (started) return;
  started = true;
  const sb = getSupabase();
  if (!sb) {
    set(OFF);
    return;
  }
  sb.auth.onAuthStateChange((_event, session) => {
    const user = session?.user ?? null;
    if (!session || !user) {
      writeGuestToken(null);
      set(SIGNED_OUT);
      return;
    }
    const guest = user.is_anonymous === true;
    if (guest) writeGuestToken(session.access_token);
    const same = state.user?.id === user.id;
    set({
      status: guest ? "guest" : "signed-in",
      user,
      profile: same ? state.profile : null,
    });
    if (same) return;
    // Don't call Supabase inside this callback (it can deadlock the client).
    setTimeout(async () => {
      await loadProfile(user);
      // Again if the guest's scores came along: their name may have too.
      if (!guest && (await claimGuestScores())) await loadProfile(user);
    }, 0);
  });
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getAuth(): AuthState {
  return state;
}

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getAuth, () => LOADING);
}

/* ---------- actions ---------- */

let creatingGuest: Promise<boolean> | null = null;

/**
 * Make sure there's a session to play a ranked run with. Someone who isn't
 * signed in becomes a guest: an anonymous user with a random name. Done when
 * their first run starts, not on page load, so visitors who never play aren't
 * stored. False if it failed (e.g. anonymous sign-ins are off in Supabase).
 */
export function ensurePlayer(): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return Promise.resolve(false);
  creatingGuest ??= (async () => {
    const { data } = await sb.auth.getSession();
    if (data.session) return true;
    const { error } = await sb.auth.signInAnonymously();
    if (error) console.warn("[auth] couldn't start a guest session:", error.message);
    return !error;
  })()
    .catch(() => false)
    .finally(() => {
      creatingGuest = null;
    });
  return creatingGuest;
}

export async function signInWithGoogle(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return "Accounts aren't set up on this site.";
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback` },
  });
  return error ? error.message : null;
}

export async function signOut() {
  await getSupabase()?.auth.signOut();
}

export const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,16}$/;

/** Returns an error message for the player, or null on success. */
export async function changeUsername(username: string): Promise<string | null> {
  const sb = getSupabase();
  const s = state;
  if (!sb || !s.user) return "Sign in first.";
  const name = username.trim();
  if (!USERNAME_PATTERN.test(name)) {
    return "Use 3–16 letters, numbers, _ or -.";
  }
  // Same word filter as guest nicknames in versus.
  const problem = s.status === "guest" ? nicknameProblem(name) : null;
  if (problem) return problem;
  const { data, error } = await sb
    .from("profiles")
    .update({ username: name })
    .eq("id", s.user.id)
    .select("id, username")
    .single();
  if (error) {
    if (error.code === "23505") return "That name is taken.";
    if (error.code === "23514") return "Use 3–16 letters, numbers, _ or -.";
    return "Couldn't save. Try again.";
  }
  if (state.user && state.user.id === s.user.id) {
    set({ ...state, profile: data });
  }
  return null;
}

/** Permanently deletes the account (or guest), its username, runs and scores. */
export async function deleteAccount(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb || !state.user) return "Sign in first.";
  const guest = state.status === "guest";
  const { error } = await sb.rpc("delete_my_account");
  if (error) return `Couldn't delete ${guest ? "your scores" : "the account"}. Try again.`;
  // Progress on this device stays, and counts as a guest's again. (A guest's
  // may still belong to an account that was signed out here.)
  if (!guest) forgetProgressOwner();
  // The session belongs to a user that no longer exists; clear it locally.
  await sb.auth.signOut({ scope: "local" });
  return null;
}
