"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthState } from "@/lib/auth";
import { DIFFICULTIES, type Difficulty } from "@/lib/difficulty";
import { isUnlocked, type Progress } from "@/lib/progress";
import { COUNTDOWN_MS } from "@/lib/ranked";
import type { Settings } from "@/lib/settings";
import { primeAudio, sfx } from "@/lib/sfx";
import { SITE_TITLE } from "@/lib/site";
import type { GameResult, RoundRecord } from "@/lib/trial";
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
import { Game } from "./Game";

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

/** The solo modes without a pass mark: here you only have to beat the other player. */
const VERSUS_DIFFICULTIES = Object.fromEntries(
  VERSUS_MODES.map((id) => [id, { ...DIFFICULTIES[id], goal: null }]),
) as Record<VersusMode, Difficulty>;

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
          Two subjects. The same words at the same moment. One result.
        </p>
        <hr />
        {signedIn ? (
          <fieldset className="choices" disabled={busy}>
            <legend className="sr-only">Mode</legend>
            {VERSUS_MODES.map((id) => {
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
                      ? `${d.options} colours · ${d.rounds} rounds · ${d.roundMs / 1000}s each`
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
            Name the colour of the ink, not the word. You both get the same
            words at the same moment. Most correct wins, then the faster.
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
  const { match, start, finish, progress, leave } = v;
  /** Round this tab is playing right now, and the last one it handed in. */
  const [playing, setPlaying] = useState<number | null>(null);
  const [handedIn, setHandedIn] = useState(0);
  const [pressed, setPressed] = useState(-1);

  const me = match?.players.find((p) => p.seat === match.seat);
  const rival = match?.players.find((p) => p.seat !== match.seat);
  const round = match?.round ?? 0;

  // The round has a start time: wait for it, then count down.
  const pending =
    match?.status === "playing" &&
    start?.round === round &&
    me?.outcome === null &&
    handedIn < round;
  const startAt = start?.at ?? 0;
  // Reloading mid-game would let a player see the words and start over.
  const reloaded = start?.reloaded ?? false;
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(
      () => {
        if (reloaded) {
          setHandedIn(round);
          void finish(round, null);
        } else {
          setPlaying(round);
        }
      },
      Math.max(0, startAt - performance.now() - COUNTDOWN_MS),
    );
    return () => clearTimeout(t);
  }, [pending, round, startAt, reloaded, finish]);

  const inGame = playing !== null && handedIn < playing;
  useEffect(() => {
    onPlaying(inGame);
    return () => onPlaying(false);
  }, [inGame, onPlaying]);

  const done = (records: RoundRecord[] | null) => {
    if (playing === null) return;
    setHandedIn(playing);
    void finish(playing, records);
  };

  const quit = () => {
    void leave();
    onExit();
  };

  if (inGame && match) {
    const live = v.rival?.round === playing ? v.rival : null;
    const total = DIFFICULTIES[match.mode].rounds ?? 0;
    return (
      <Game
        key={playing}
        difficulty={VERSUS_DIFFICULTIES[match.mode]}
        settings={settings}
        voices={voices}
        ranked={null}
        seed={match.seed ?? undefined}
        startAt={startAt}
        onProgress={(records) => progress(playing, records)}
        onFinish={(r: GameResult) => done(r.records)}
        onAbort={() => done(null)}
        rival={
          <Rival
            player={rival}
            answered={live?.answered ?? 0}
            correct={live?.correct ?? 0}
            total={total}
          />
        }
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

  if (match.status === "playing") {
    return (
      <Sheet title={me.outcome || handedIn >= round ? "Tape submitted" : "Get ready"} onMenu={quit}>
        <p className="account-copy" role="status">
          {me.outcome || handedIn >= round ? (
            <>
              Waiting for {rival?.name ?? "your rival"} to finish
              <Cursor />
            </>
          ) : (
            "Both subjects are in place. Starting now."
          )}
        </p>
        {error}
      </Sheet>
    );
  }

  if (match.status === "finished") {
    const winner = winnerOf(match.players);
    const won = winner === me.seat;
    const counted = match.players.some((p) => p.outcome === "scored");
    const total = DIFFICULTIES[match.mode].rounds;
    return (
      <div className="results versus">
        <article className="paper report">
          <h2>Versus record</h2>
          <p className="paper-meta">
            {label} · match {match.code}
            {round > 1 && ` · game ${round}`}
          </p>
          <div className={`stamp ${won ? "stamp-good" : ""}`} role="status">
            {!counted ? "NO RESULT" : winner === 0 ? "DRAW" : won ? "YOU WIN" : "YOU LOSE"}
          </div>
          <table className="lb-table versus-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th className="lb-score">Correct</th>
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
                  {p.outcome === "scored" ? (
                    <>
                      <td className="lb-score">
                        {p.score}
                        <small>/{total}</small>
                      </td>
                      <td className="lb-rt">
                        {p.score ? `${p.avgRtMs} ms` : "n/a"}
                      </td>
                    </>
                  ) : (
                    <td className="lb-score" colSpan={2}>
                      {p.outcome === "rejected" ? "not counted" : "did not finish"}
                    </td>
                  )}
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
  const tags = [me && "you", player.guest && "guest"].filter(Boolean);
  return tags.length ? <span className="lb-you"> ({tags.join(", ")})</span> : null;
}

/** The opponent, inside the viewfinder. */
function Rival({
  player,
  answered,
  correct,
  total,
}: {
  player: VersusPlayer | undefined;
  answered: number;
  correct: number;
  total: number;
}) {
  const out = player?.left || player?.outcome === "forfeit";
  const finished = player?.outcome === "scored" || answered >= total;
  return (
    <div className="vf-rival">
      <span className="vf-rival-name">vs {player?.name ?? "rival"}</span>
      <span className="vf-rival-bar" aria-hidden>
        <span style={{ transform: `scaleX(${finished ? 1 : answered / total})` }} />
      </span>
      <span>{out ? "gave up" : finished ? "finished" : `${correct} correct`}</span>
    </div>
  );
}

function Invite({ code }: { code: string }) {
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const url = inviteUrl(code);

  const send = async () => {
    const data = {
      title: SITE_TITLE,
      text: "I challenge you. Name the ink, not the word.",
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
