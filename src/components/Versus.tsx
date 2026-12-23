"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthState } from "@/lib/auth";
import { DIFFICULTIES } from "@/lib/difficulty";
import { isUnlocked, type Progress } from "@/lib/progress";
import type { Settings } from "@/lib/settings";
import { primeAudio, sfx } from "@/lib/sfx";
import { SITE_TITLE } from "@/lib/site";
import { warmTurnstile } from "@/lib/turnstile";
import {
  createMatch,
  forgetSeat,
  inviteUrl,
  joinMatch,
  nicknameProblem,
  normalizeCode,
  savedSeat,
  setUrlCode,
  setVersusIntent,
  useVersusMatch,
  VERSUS_MODES,
  winnerOf,
  type Seat,
  type VersusMode,
  type VersusPlayer,
} from "@/lib/versus";
import { VersusGame } from "./VersusGame";

interface Props {
  /** Invite code from the link, or null to host. */
  code: string | null;
  auth: AuthState;
  progress: Progress;
  settings: Settings;
  voices: SpeechSynthesisVoice[];
  onOpenAccount: () => void;
  onPlaying: (playing: boolean) => void;
  onExit: () => void;
}

const Cursor = () => (
  <span className="loading-cursor" aria-hidden>
    ▍
  </span>
);

export function Versus(props: Props) {
  const { code, onExit } = props;
  const [seat, setSeat] = useState<Seat | null>(() =>
    code ? savedSeat(code) : null,
  );

  const exit = useCallback(() => {
    forgetSeat();
    setVersusIntent(false);
    setUrlCode(null);
    onExit();
  }, [onExit]);

  if (seat) return <Match key={seat.token} {...props} seat={seat} onExit={exit} />;
  return code ? (
    <Join {...props} code={code} onSeat={setSeat} onExit={exit} />
  ) : (
    <Host {...props} onSeat={setSeat} onExit={exit} />
  );
}

/* ---------- hosting ---------- */

function Host({
  auth,
  progress,
  onSeat,
  onOpenAccount,
  onExit,
}: Props & { onSeat: (s: Seat) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<VersusMode>("easy");
  const signedIn = auth.status === "signed-in";

  const create = async () => {
    primeAudio();
    sfx.ui();
    setBusy(true);
    setError(null);
    const r = await createMatch(mode);
    setBusy(false);
    if ("error" in r) return setError(r.error);
    setVersusIntent(false);
    onSeat(r.seat);
  };

  return (
    <div className="results versus">
      <article className="paper report">
        <h2>Versus</h2>
        <p className="paper-meta">
          Two minutes. One question at a time. The first correct answer takes
          the point.
        </p>
        <hr />
        {signedIn ? (
          <fieldset className="choices" disabled={busy}>
            <legend className="sr-only">Mode</legend>
            {VERSUS_MODES.filter(
              // A hidden mode stays a secret until it's unlocked.
              (id) => !DIFFICULTIES[id].hidden || isUnlocked(progress, id),
            ).map((id) => {
              const d = DIFFICULTIES[id];
              const open = isUnlocked(progress, id);
              return (
                <label key={id} className="choice versus-choice">
                  <input
                    type="radio"
                    name="versus-mode"
                    checked={mode === id}
                    disabled={!open}
                    onChange={() => setMode(id)}
                  />
                  <span className="choice-name">{d.label}</span>
                  <span className="choice-tag">
                    {open
                      ? `${d.options} colours · ${d.roundMs / 1000}s a question${d.shuffleButtons ? " · the buttons move and lie" : ""}`
                      : "locked: pass the mode before it first"}
                  </span>
                </label>
              );
            })}
          </fieldset>
        ) : (
          <p className="account-copy">
            Sign in to host a match. Your friend doesn&apos;t need an account:
            they open your link and type a nickname.
          </p>
        )}
        {error && (
          <p className="warn versus-gap" role="alert">
            {error}
          </p>
        )}
      </article>
      <div className="results-actions">
        {signedIn ? (
          <button
            className="act act-primary"
            onClick={() => void create()}
            disabled={busy}
          >
            {busy ? "Opening a room" : "Create match"}
          </button>
        ) : (
          <button
            className="act act-primary"
            disabled={auth.status === "loading"}
            onClick={() => {
              setVersusIntent(true);
              onOpenAccount();
            }}
          >
            Sign in
          </button>
        )}
        <button className="act" onClick={onExit}>
          Menu
        </button>
      </div>
    </div>
  );
}

/* ---------- joining from a link ---------- */

function Join({
  code,
  auth,
  onSeat,
  onExit,
}: Props & { code: string; onSeat: (s: Seat) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = auth.status === "signed-in";
  const valid = normalizeCode(code) !== null;

  useEffect(() => {
    if (valid) warmTurnstile();
  }, [valid]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const nickname = name.trim();
    const problem = signedIn ? null : nicknameProblem(nickname);
    if (problem) return setError(problem);
    primeAudio();
    sfx.ui();
    setBusy(true);
    setError(null);
    const r = await joinMatch(code, signedIn ? null : nickname);
    setBusy(false);
    if ("error" in r) return setError(r.error);
    onSeat(r.seat);
  };

  return (
    <div className="results versus">
      <form className="versus-form" onSubmit={(e) => void join(e)}>
        <article className="paper report">
          <h2>You&apos;ve been challenged</h2>
          <p className="paper-meta">Match {code}</p>
          <hr />
          <p className="account-copy">
            Name the colour of the ink, not the word. You both see the same
            question, and the first correct answer takes the point. Answer
            wrong and you&apos;re locked out until the next one. Two minutes,
            most points wins.
          </p>
          <hr />
          {!valid ? (
            <p className="warn">This link doesn&apos;t hold a match code.</p>
          ) : auth.status === "loading" ? (
            <p className="lb-status">
              Retrieving your file
              <Cursor />
            </p>
          ) : signedIn ? (
            <p className="account-copy">
              Playing as <strong>{auth.profile?.username ?? "your account"}</strong>.
            </p>
          ) : (
            <div className="account-form">
              <label htmlFor="nickname">Your nickname</label>
              <div className="account-row">
                <input
                  id="nickname"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  maxLength={16}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  aria-describedby="nickname-help"
                />
              </div>
              <small id="nickname-help">
                3–16 letters, numbers, _ or -. No account needed.
              </small>
            </div>
          )}
          {error && (
            <p className="warn versus-gap" role="alert">
              {error}
            </p>
          )}
        </article>
        <div className="results-actions">
          {valid && (
            <button
              className="act act-primary"
              type="submit"
              disabled={busy || auth.status === "loading"}
            >
              {busy ? "Joining" : "Join"}
            </button>
          )}
          <button className="act" type="button" onClick={onExit}>
            Menu
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------- the match ---------- */

function Match({
  seat,
  settings,
  voices,
  onPlaying,
  onExit,
}: Props & { seat: Seat }) {
  const v = useVersusMatch(seat);
  const { match, leave } = v;
  const [pressed, setPressed] = useState(-1);

  const me = match?.players.find((p) => p.seat === match.seat);
  const rival = match?.players.find((p) => p.seat !== match.seat);
  const round = match?.round ?? 0;

  const inGame = match?.status === "playing" && !v.gone;
  useEffect(() => {
    onPlaying(inGame);
    return () => onPlaying(false);
  }, [inGame, onPlaying]);
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (wasPlaying.current && !inGame) sfx.end();
    wasPlaying.current = inGame;
  }, [inGame]);

  const quit = () => {
    void leave();
    onExit();
  };

  if (inGame) {
    return (
      <VersusGame
        key={round}
        match={match}
        offset={v.offset}
        settings={settings}
        voices={voices}
        onBuzz={(q, pick, rt) => v.buzz(round, q, pick, rt)}
        onDue={() => void v.refresh()}
        onQuit={() => void v.quit(round)}
      />
    );
  }

  if (v.gone) {
    return (
      <Sheet title="Match closed" onMenu={onExit}>
        <p className="account-copy">
          The match is over, or the host has left.
        </p>
      </Sheet>
    );
  }

  if (!match || !me) {
    return (
      <Sheet title="Versus" onMenu={quit}>
        {v.error ? (
          <p className="warn" role="alert">
            {v.error}
          </p>
        ) : (
          <p className="lb-status">
            Finding the match
            <Cursor />
          </p>
        )}
      </Sheet>
    );
  }

  const isReady = me.ready || pressed === round;
  const press = async () => {
    primeAudio();
    sfx.ui();
    setPressed(round);
    if (!(await v.ready(round))) setPressed(-1);
  };
  const label = DIFFICULTIES[match.mode].label;
  const error = v.error && (
    <p className="warn versus-gap" role="alert">
      {v.error}
    </p>
  );

  if (match.status === "finished") {
    const winner = winnerOf(match.players);
    const won = winner === me.seat;
    return (
      <div className="results versus">
        <article className="paper report">
          <h2>Versus record</h2>
          <p className="paper-meta">
            {label} · match {match.code}
            {round > 1 && ` · game ${round}`}
          </p>
          <div className={`stamp ${won ? "stamp-good" : ""}`} role="status">
            {winner === 0 ? "DRAW" : won ? "YOU WIN" : "YOU LOSE"}
          </div>
          <table className="lb-table versus-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th className="lb-score">Points</th>
                <th className="lb-score">Wrong</th>
                <th className="lb-rt">Avg reaction</th>
              </tr>
            </thead>
            <tbody>
              {match.players.map((p) => (
                <tr key={p.seat} className={p.seat === me.seat ? "is-me" : ""}>
                  <td className="lb-name">
                    {p.name}
                    <Tags player={p} me={p.seat === me.seat} />
                  </td>
                  <td className="lb-score">{p.score}</td>
                  <td className="lb-score">{p.wrong}</td>
                  <td className="lb-rt">
                    {p.avgRtMs === null ? "n/a" : `${p.avgRtMs} ms`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rival?.left ? (
            <p className="lb-status versus-gap">{rival.name} has left.</p>
          ) : isReady ? (
            <p className="lb-status versus-gap" role="status">
              Waiting for {rival?.name}
              <Cursor />
            </p>
          ) : (
            rival?.ready && (
              <p className="lb-status versus-gap" role="status">
                {rival.name} wants a rematch.
              </p>
            )
          )}
          {error}
        </article>
        <div className="results-actions">
          {!rival?.left && (
            <button
              className="act act-primary"
              onClick={() => void press()}
              disabled={isReady}
            >
              Rematch
            </button>
          )}
          <button className="act" onClick={quit}>
            Menu
          </button>
        </div>
      </div>
    );
  }

  /* lobby */
  return (
    <div className="results versus">
      <article className="paper report">
        <h2>Versus · {label}</h2>
        <p className="paper-meta">
          {rival ? "Both subjects present." : "Send the link to a friend."} The
          match starts when both are ready.
        </p>
        <hr />
        <div className="versus-code" aria-label={`Match code ${match.code}`}>
          {match.code}
        </div>
        {!rival && <Invite code={match.code} />}
        <hr />
        <ul className="versus-players">
          {match.players.map((p) => (
            <li key={p.seat}>
              <span>
                {p.name}
                <Tags player={p} me={p.seat === me.seat} />
              </span>
              <span className="versus-state">
                {p.seat === me.seat
                  ? isReady
                    ? "ready"
                    : "not ready"
                  : !p.present
                    ? "away"
                    : p.ready
                      ? "ready"
                      : "not ready"}
              </span>
            </li>
          ))}
          {!rival && (
            <li className="versus-empty">
              <span>
                Waiting for your friend
                <Cursor />
              </span>
            </li>
          )}
        </ul>
        {error}
      </article>
      <div className="results-actions">
        <button
          className="act act-primary"
          onClick={() => void press()}
          disabled={!rival || isReady}
        >
          {isReady ? "Ready" : "I'm ready"}
        </button>
        <button className="act" onClick={quit}>
          Leave
        </button>
      </div>
    </div>
  );
}

/* ---------- pieces ---------- */

function Sheet({
  title,
  onMenu,
  children,
}: {
  title: string;
  onMenu: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="results versus">
      <article className="paper report">
        <h2>{title}</h2>
        <hr />
        {children}
      </article>
      <div className="results-actions">
        <button className="act" onClick={onMenu}>
          Menu
        </button>
      </div>
    </div>
  );
}

function Tags({ player, me }: { player: VersusPlayer; me: boolean }) {
  const tags = [me && "you", player.guest && "guest", player.gaveUp && "gave up"].filter(Boolean);
  return tags.length ? <span className="lb-you"> ({tags.join(", ")})</span> : null;
}

function Invite({ code }: { code: string }) {
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const url = inviteUrl(code);

  const send = async () => {
    const data = {
      title: SITE_TITLE,
      text: "I challenge you. Name the ink, not the word. First answer wins.",
      url,
    };
    if (typeof navigator.share === "function" && navigator.canShare?.(data) !== false) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        // Closing the share sheet isn't an error.
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote("link copied");
    } catch {
      setNote("copy the link above");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 2400);
  };

  return (
    <div className="versus-invite">
      <span className="versus-url">{url}</span>
      <button className="act" onClick={() => void send()}>
        Send link
      </button>
      <span className="lb-status" role="status">
        {note}
      </span>
    </div>
  );
}
