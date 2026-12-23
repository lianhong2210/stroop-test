"use client";

import { createPersistentStore } from "./store";

/**
 * The guest (user id) who has already been asked for a leaderboard name on
 * this device, so nobody is asked twice. A new guest is asked again.
 */
export const guestNamedStore = createPersistentStore<string | null>(
  "stroop.guest.named.v1",
  null,
  (raw) => (typeof raw === "string" ? raw : null),
);
