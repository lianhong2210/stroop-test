"use client";

import { useEffect, useRef, useState } from "react";
import { COLORS, paletteFor, type ColorId } from "@/lib/colors";
import { DIFFICULTIES } from "@/lib/difficulty";
import { COUNTDOWN_MS } from "@/lib/ranked";
import type { Settings } from "@/lib/settings";
import { sfx, startDrone, stopDrone } from "@/lib/sfx";
import { silence, speak } from "@/lib/soundbot";
import type { VersusMatch, VersusPlayer } from "@/lib/versus";

interface Props {
  match: VersusMatch;
  /** Server time minus this page's performance.now(). */
  offset: number;
  settings: Settings;
  voices: SpeechSynthesisVoice[];
  /** Resolves to false if the answer didn't get through. */
  onBuzz: (q: number, pick: ColorId, rtMs: number) => Promise<boolean>;
  /** Something is due (a question or the clock ran out): ask the server. */
  onDue: () => void;
  onQuit: () => void;
}

const COUNT_MS = COUNTDOWN_MS / 3;
const COUNT_WORDS = ["", "one", "two", "three"];
/** Ask just after the server would have moved on by itself. */
const DUE_MS = 450;

/** 83400 → "01:23.4" */
function timecode(ms: number) {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
}

/**
 * One shared question at a time: the first correct answer takes the point,
 * a wrong one locks you out until the next. The server decides who was first;
 * this only shows its state and sends answers.
 */
export function VersusGame({
  match,
  offset,
  settings,
  voices,
  onBuzz,
  onDue,
  onQuit,
}: Props) {
  const d = DIFFICULTIES[match.mode];
  const { q } = match;
  const question = match.question;
  const qAt = (match.qAt ?? 0) - offset;
  const endAt = (match.endsAt ?? 0) - offset;
  const me = match.players.find((p) => p.seat === match.seat);
  const rival = match.players.find((p) => p.seat !== match.seat);

  const [now, setNow] = useState(() => performance.now());
  /** The question on screen, and when it got there. */
  const [shown, setShown] = useState<{ q: number; at: number } | null>(null);
  /** My answer to a question, until the server replies. */
  const [sent, setSent] = useState<{ q: number; pick: ColorId } | null>(null);

  const latest = useRef({ settings, voices, onDue, onQuit });
  useEffect(() => {
    latest.current = { settings, voices, onDue, onQuit };
  });

  /* ---------- clock ---------- */
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(t);
  }, []);

  const ambience = settings.ambience;
  useEffect(() => {
    if (ambience) startDrone();
    return () => {
      stopDrone();
      silence();
    };
  }, [ambience]);

  const say = (text: string) =>
    speak(text, latest.current.settings.soundbot, latest.current.voices);

  /* ---------- 3 · 2 · 1 ---------- */
  const untilFirst = qAt - now;
  const count =
    q === 0 && untilFirst > 0 && untilFirst <= COUNTDOWN_MS
      ? Math.ceil(untilFirst / COUNT_MS)
      : 0;
  useEffect(() => {
    if (!count) return;
    sfx.count(false);
    say(COUNT_WORDS[count]);
  }, [count]);

  /* ---------- show each question at its time ---------- */
  const word = question?.word as ColorId | undefined;
  useEffect(() => {
    if (!word) return;
    const show = setTimeout(
      () => {
        setShown({ q, at: performance.now() });
        setNow(performance.now());
        say(COLORS[word].name);
        if (q === 0) sfx.count(true);
        else sfx.tick();
      },
      Math.max(0, qAt - performance.now()),
    );
    const due = setTimeout(
      () => latest.current.onDue(),
      Math.max(0, qAt + d.roundMs + DUE_MS - performance.now()),
    );
    return () => {
      clearTimeout(show);
      clearTimeout(due);
    };
  }, [q, qAt, word, d.roundMs]);

  useEffect(() => {
    const t = setTimeout(
      () => latest.current.onDue(),
      Math.max(0, endAt - performance.now()) + 50,
    );
    return () => clearTimeout(t);
  }, [endAt]);

  /* ---------- sounds for what the server decided ---------- */
  const winner = match.last?.winner ?? null;
  const firstQ = useRef(q);
  useEffect(() => {
    if (q === firstQ.current) return; // nothing was decided on this screen yet
    if (winner === match.seat) sfx.correct();
    else sfx.timeout();
  }, [q, winner, match.seat]);
  const out = me?.out ?? false;
  useEffect(() => {
    if (out) sfx.wrong();
  }, [out, q]);

  const remaining = Math.max(0, Math.min(endAt - now, 120_000));
  const low = remaining > 0 && remaining <= 10_000;
  const lowSecond = low ? Math.ceil(remaining / 1000) : 0;
  useEffect(() => {
    if (lowSecond) sfx.pulse();
  }, [lowSecond]);

  /* ---------- answering ---------- */
  const open = shown?.q === q && question !== null && remaining > 0;
  const waiting = sent?.q === q;
  const canAnswer = open && !out && !waiting && now - (shown?.at ?? 0) < d.roundMs;

  const answer = (pick: ColorId) => {
    if (!canAnswer || !shown) return;
    const rt = Math.round(performance.now() - shown.at);
    setSent({ q, pick });
    void onBuzz(q, pick, rt).then((ok) => {
      if (!ok) setSent(null); // didn't get through: allow another go
    });
  };

  // Fixed order until the first question, so the panel doesn't jump in.
  const buttons = (open ? question.order : null) as ColorId[] | null;
  const [lastButtons, setLastButtons] = useState<ColorId[]>(() => paletteFor(d.options));
  if (buttons && buttons !== lastButtons) setLastButtons(buttons);
  const panel = buttons ?? lastButtons;

  const pickRef = useRef<(i: number) => void>(() => {});
  useEffect(() => {
    pickRef.current = (i) => {
      if (panel[i]) answer(panel[i]);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return latest.current.onQuit();
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= 9) {
        e.preventDefault();
        pickRef.current(n - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const lastInk = match.last ? COLORS[match.last.ink as ColorId] : null;

  return (
    <div className={`game ${open && out ? "is-shocked" : ""}`} data-mode={match.mode}>
      {open && out && <div key={q} className="flash flash-wrong" aria-hidden />}

      <section className="viewfinder">
        <div className="vf-corners" aria-hidden />
        <header className="vf-top">
          <div>
            <span className="rec">REC</span>
            <span className="vf-mode">Versus · {d.label}</span>
          </div>
          <div className="vf-right">
            <div className={`vf-big vf-clock ${low ? "is-low" : ""}`}>
              {timecode(remaining)}
            </div>
          </div>
        </header>

        <div className="duel" aria-label="Score">
          <Side player={me} label="you" />
          <Side player={rival} label={rival?.name ?? "rival"} />
        </div>

        <main className="stage" aria-live="polite">
          {open ? (
            <>
              <div
                key={q}
                className="stimulus scratch"
                style={{ color: COLORS[question.ink as ColorId].hex }}
                aria-label={`The word ${COLORS[question.word as ColorId].name} written in an ink colour`}
              >
                {COLORS[question.word as ColorId].name}
              </div>
              <div className="round-timer" aria-hidden>
                <div
                  key={q}
                  className="round-timer-fill"
                  style={{ animationDuration: `${d.roundMs}ms` }}
                />
              </div>
              <div className="verdict-slot">
                {out && (
                  <div className="verdict verdict-wrong">
                    WRONG
                    <span className="verdict-sub">locked out of this one</span>
                  </div>
                )}
                {!out && rival?.out && (
                  <div className="verdict-sub">{rival.name} is locked out</div>
                )}
              </div>
            </>
          ) : q === 0 ? (
            <div key={count} className={count ? "countdown scratch" : "session-end"}>
              {count || "GET READY"}
            </div>
          ) : (
            <div
              key={q}
              className={`verdict verdict-${winner === match.seat ? "correct" : winner ? "wrong" : "timeout"}`}
            >
              {winner === match.seat
                ? "YOUR POINT"
                : winner
                  ? `${rival?.name ?? "RIVAL"} WAS FIRST`
                  : "NO POINT"}
              {lastInk && (
                <span className="verdict-sub">
                  the ink was{" "}
                  <span style={{ color: lastInk.hex }}>
                    {lastInk.name.toLowerCase()}
                  </span>
                </span>
              )}
            </div>
          )}
        </main>

        <footer className="vf-bottom">
          <button className="vf-stop" onClick={onQuit}>
            [esc] give up
          </button>
          <span className="vf-sub">first correct wins</span>
        </footer>
      </section>

      <section className={`panel panel-${panel.length}`} aria-label="Answer panel">
        {panel.map((c, i) => {
          const picked = open && waiting && sent.pick === c;
          const labelInk = open ? (question.labelInks?.[i] as ColorId | undefined) : undefined;
          return (
            <button
              key={d.shuffleButtons ? i : c}
              className={`key ${picked ? `is-picked ${out ? "is-wrong" : ""}` : ""}`}
              disabled={!canAnswer}
              onClick={() => answer(c)}
              style={labelInk ? { color: COLORS[labelInk].hex } : undefined}
            >
              <span className="key-label scratch">{COLORS[c].name}</span>
            </button>
          );
        })}
      </section>
    </div>
  );
}

function Side({ player, label }: { player: VersusPlayer | undefined; label: string }) {
  return (
    <div className="duel-side">
      <span className="duel-name">
        {label}
        {player && !player.present && " (away)"}
      </span>
      <span key={player?.score} className="duel-score">
        {player?.score ?? 0}
      </span>
    </div>
  );
}
