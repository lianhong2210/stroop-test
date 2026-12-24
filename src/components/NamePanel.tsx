"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { changeUsername, USERNAME_PATTERN } from "@/lib/auth";

interface Props {
  /** The random name the guest is listed under (null while it loads). */
  current: string | null;
  /** Saved or skipped. */
  onClose: () => void;
}

/** After a guest's first finished run: the name to show on the leaderboard. */
export function NamePanel({ current, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = USERNAME_PATTERN.test(name.trim());
  /** Something is typed, but it can't be a name: the rule turns red. */
  const invalid = name !== "" && !valid;

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    // Captured and stopped: Escape on the report underneath leaves for the menu.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await changeUsername(name);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="modal-backdrop">
      <div
        className="modal paper"
        role="dialog"
        aria-modal="true"
        aria-labelledby="name-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="name-title">Name the subject</h2>
            <p className="paper-meta">
              Your scores go on the leaderboard as {current ?? "a random name"}.
              Put your own name on them?
            </p>
          </div>
        </div>

        <hr />

        <form className="account-form" onSubmit={save}>
          <label htmlFor="guest-name">Name on the leaderboard</label>
          <div className="account-row">
            <input
              ref={input}
              id="guest-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              maxLength={16}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              aria-invalid={invalid}
              aria-describedby="guest-name-help"
            />
            <button
              className={`act act-primary lockable ${valid ? "" : "is-locked"}`}
              type="submit"
              disabled={busy || !valid}
            >
              Save
            </button>
          </div>
          <small id="guest-name-help" className={invalid ? "is-bad" : undefined}>
            3–16 letters, numbers, _ or -. Everyone can see it.{" "}
            <Link href="/privacy">Privacy</Link>
          </small>
        </form>
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}

        <hr />

        <div className="paper-actions">
          <button className="act act-quiet" onClick={onClose} disabled={busy}>
            Keep {current ?? "the random name"}
          </button>
        </div>
      </div>
    </div>
  );
}
