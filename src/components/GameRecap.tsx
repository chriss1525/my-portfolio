"use client";
import { Chess, type PieceSymbol } from "chess.js";
import { useEffect, useMemo, useState } from "react";
import { loadMe } from "@/lib/leaderboard/me";
import type { GameRecord } from "@/lib/leaderboard/store";
import { MARK, analyse, coach, duration, type Note, type Ply } from "@/lib/recap";

const GLYPH: Record<PieceSymbol, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const label = "font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dim";
const next = "rounded-lg border-2 border-black px-3.5 py-2.5 shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000]";
const ctrl = "flex h-9 w-10 items-center justify-center rounded-lg border-2 border-black bg-raised font-mono text-sm text-fg shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000] disabled:opacity-40";

/** After a game: how it went, the material over time, the moments that mattered, and a replay. */
export default function GameRecap({
  history,
  outcome,
  ms,
  ended,
  onRead,
  onHello,
  save,
}: {
  history: string[];
  outcome: "win" | "loss" | "draw";
  ms: number | null;
  ended: number | null;
  onRead: () => void;
  onHello: () => void;
  /** The save-to-leaderboard box, at the foot of the recap. */
  save: React.ReactNode;
}) {
  const r = useMemo(() => analyse(history), [history]);
  const c = useMemo(() => coach(r), [r]);
  /** The half-move on show in the replay: 0 is the starting position. */
  const [at, setAt] = useState(history.length);
  const [past, setPast] = useState<GameRecord[] | null>(null);

  useEffect(() => {
    const me = loadMe();
    if (!me) return;
    fetch(`/api/leaderboard/player?name=${encodeURIComponent(me.name)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => d && setPast(d.games))
      .catch(() => {});
  }, []);

  const headline = outcome === "win" ? `Checkmate in ${r.moves}.` : outcome === "loss" ? `Checkmated in ${r.moves}.` : `Draw after ${r.moves}.`;
  const sub = [outcome === "draw" ? `by ${r.ending}` : "", ms ? `took ${duration(ms)}` : ""].filter(Boolean).join(" · ");

  // Your other games with the same result, for comparison. This game may already be saved: anything saved after it ended is left out.
  const others = (past ?? []).filter((g) => g.result === outcome && (ended === null || g.at < ended));
  const avg = others.length ? Math.round(others.reduce((n, g) => n + g.moves, 0) / others.length) : null;
  const compare =
    avg === null || outcome === "draw"
      ? null
      : outcome === "win"
        ? `${r.moves < avg ? "Faster than usual" : r.moves > avg ? "A slower one" : "Right on your average"}: your other wins took ${avg} moves on average${r.moves !== avg ? `, this one ${r.moves}` : ""}.`
        : r.moves > avg
          ? `You lasted ${r.moves} moves, longer than your usual ${avg} in a loss. That’s progress.`
          : r.moves < avg
            ? `A quick one: your losses usually last ${avg} moves, this one ${r.moves}.`
            : `About as long as your usual loss: ${avg} moves.`;


  return (
    <section aria-label="How you did">
      <p className={label}>let’s see how you did</p>
      <h2 className="mt-1 font-display text-[28px] font-extrabold leading-none tracking-tight">{headline}</h2>
      {sub && <p className="mt-1.5 font-mono text-[13px] text-dim">{sub}</p>}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["moves", String(r.moves)],
          ["you took", `${r.took.points} pts`],
          ["you lost", `${r.lost.points} pts`],
          ["checks given", String(r.checks)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-raised px-3 py-2.5">
            <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-dim">{k}</p>
            <p className="mt-0.5 font-display text-[22px] font-extrabold leading-none">{v}</p>
          </div>
        ))}
      </div>

      {compare && <p className="mt-3 rounded-lg bg-raised px-3 py-2.5 text-sm">{compare}</p>}

      <p className={`${label} mb-2 mt-5`}>coach’s notes</p>
      <Coach plies={r.plies} c={c} at={at} setAt={setAt} />

      <p className={`${label} mb-2 mt-6`}>walk through it</p>
      <Replay plies={r.plies} start={r.start} notes={c.notes} best={c.best} at={at} setAt={setAt} />

      <p className={`${label} mb-2 mt-6`}>material, move by move</p>
      <Material plies={r.plies} notes={c.notes} high={r.high} low={r.low} at={at} onPick={setAt} />

      <div className="mt-6">{save}</div>

      <div className="mt-4 flex flex-wrap gap-2.5 font-mono text-[13px]">
        <button onClick={onRead} className={`${next} bg-[#00852b] font-semibold text-white`}>
          ✦{"\uFE0E"} read all my cards →
        </button>
        <button onClick={onHello} className={`${next} bg-raised text-fg`}>
          say hello
        </button>
      </div>
    </section>
  );
}

/** Your material lead over the game: green above the line when you're ahead, red below when behind. */
function Material({ plies, notes, high, low, at, onPick }: { plies: Ply[]; notes: (Note | null)[]; high: number; low: number; at: number; onPick: (i: number) => void }) {
  const W = 560;
  const H = 140;
  const pad = 8;
  const top = Math.max(high, 3);
  const bottom = Math.min(low, -3);
  const n = plies.length;
  const x = (i: number) => pad + (i / Math.max(1, n)) * (W - pad * 2);
  const y = (v: number) => pad + ((top - v) / (top - bottom)) * (H - pad * 2);
  const pts = [[0, 0], ...plies.map((p, i) => [i + 1, p.balance])];
  // A step line: the balance holds until the next capture.
  const line = pts.map(([i, v], k) => (k === 0 ? `M${x(i)},${y(v)}` : `H${x(i)}V${y(v)}`)).join("");
  const area = `${line}H${x(n)}V${y(0)}H${x(0)}Z`;
  const zero = y(0);

  return (
    <div className="rounded-lg bg-bg px-1 py-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Material balance over ${n} half-moves: best +${high}, worst ${low}.`}>
        <defs>
          <clipPath id="ahead">
            <rect x="0" y="0" width={W} height={zero} />
          </clipPath>
          <clipPath id="behind">
            <rect x="0" y={zero} width={W} height={H - zero} />
          </clipPath>
        </defs>
        <path d={area} fill="#00852b" fillOpacity=".55" clipPath="url(#ahead)" />
        <path d={area} fill="#c91a09" fillOpacity=".55" clipPath="url(#behind)" />
        <line x1={pad} x2={W - pad} y1={zero} y2={zero} stroke="var(--line)" strokeWidth="2" />
        <path d={line} fill="none" stroke="var(--fg)" strokeWidth="2" />
        {notes.map((n, i) => n && <circle key={i} cx={x(i + 1)} cy={y(plies[i].balance)} r="6" fill={MARK[n.tag].bg} stroke="#141416" strokeWidth="2" />)}
        <line x1={x(at)} x2={x(at)} y1={pad} y2={H - pad} stroke="#ffd500" strokeWidth="2" />
        <circle cx={x(at)} cy={y(pts[at][1])} r="5" fill="#ffd500" stroke="#1b1b1f" strokeWidth="2" />
        {pts.map(([i]) => (
          <rect key={i} x={x(i) - (W - pad * 2) / Math.max(1, n) / 2} y="0" width={(W - pad * 2) / Math.max(1, n)} height={H} fill="transparent" className="cursor-pointer" onClick={() => onPick(i)} />
        ))}
      </svg>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1 font-mono text-[11px] text-dim">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-[#00852b]" /> you ahead, best +{high}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-[#c91a09]" /> black ahead, worst {low}
        </span>
        <span>tap the chart to jump there</span>
      </p>
    </div>
  );
}

function Replay({ plies, start, notes, best, at, setAt }: { plies: Ply[]; start: string; notes: (Note | null)[]; best: number | null; at: number; setAt: (i: number) => void }) {
  const n = plies.length;
  const fen = at === 0 ? start : plies[at - 1].fen;
  const rows = useMemo(() => new Chess(fen).board(), [fen]);
  const last = at > 0 ? [plies[at - 1].from, plies[at - 1].to] : [];
  const p = at > 0 ? plies[at - 1] : null;
  const note = at > 0 ? notes[at - 1] : null;
  // The next note after this point, so "next lesson" can jump straight there.
  const ahead = notes.findIndex((n, i) => n && i + 1 > at);

  return (
    <div
      className="flex flex-col gap-4 sm:flex-row"
      tabIndex={0}
      aria-label="Replay. Use the left and right arrow keys to step through the game."
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setAt(Math.max(0, at - 1));
        if (e.key === "ArrowRight") setAt(Math.min(n, at + 1));
      }}
    >
      <div className="w-full max-w-[260px] shrink-0 self-start rounded-md bg-black p-1.5">
        <div className="relative grid grid-cols-8 overflow-hidden rounded-sm">
          {rows.flatMap((row, r) =>
            row.map((cell, c) => {
              const sq = `${"abcdefgh"[c]}${8 - r}`;
              const light = (r + c) % 2 === 0;
              const bg = last.includes(sq) ? (light ? "#fff1a8" : "#e0b400") : light ? "#f7f7f4" : "#2f6fd6";
              return (
                <div key={sq} className="flex aspect-square items-center justify-center text-[clamp(16px,5vw,24px)] leading-none" style={{ background: bg }}>
                  {cell && (
                    <span style={cell.color === "w" ? { color: "#fff", textShadow: "-1px 0 #1b1b1f,1px 0 #1b1b1f,0 -1px #1b1b1f,0 1px #1b1b1f" } : { color: "#1b1b1f" }}>
                      {GLYPH[cell.type]}
                      {"︎"}
                    </span>
                  )}
                </div>
              );
            }),
          )}
          <Arrows played={p} better={note?.better} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <p className="font-mono text-sm font-semibold" aria-live="polite">
          {p ? `${p.number}${p.color === "w" ? "." : "…"} ${p.san}` : "Start"}
          <span className="ml-2 font-normal text-dim">
            {at} / {n}
          </span>
        </p>
        <div className="mt-2 flex gap-1.5">
          <button className={ctrl} onClick={() => setAt(0)} disabled={at === 0} aria-label="To the start">⏮{"︎"}</button>
          <button className={ctrl} onClick={() => setAt(at - 1)} disabled={at === 0} aria-label="Back one move">◀{"︎"}</button>
          <button className={ctrl} onClick={() => setAt(at + 1)} disabled={at === n} aria-label="Forward one move">▶{"︎"}</button>
          <button className={ctrl} onClick={() => setAt(n)} disabled={at === n} aria-label="To the end">⏭{"︎"}</button>
        </div>
        {note || at === best ? (
          <div className="mt-3 rounded-lg bg-raised px-3 py-2.5 text-[14px]">
            <p className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em]">
              {at === best && <span className="rounded bg-[#ffd500] px-1.5 py-0.5 text-[#1b1b1f]">★ your best move</span>}
              {note && (
                <span className="rounded px-1.5 py-0.5" style={{ background: MARK[note.tag].bg, color: MARK[note.tag].fg }}>
                  {MARK[note.tag].sym} {MARK[note.tag].name}
                </span>
              )}
            </p>
            {note && <p className="mt-1.5">{note.text}</p>}
            {note?.better && (
              <p className="mt-1 font-mono text-[12px] text-dim">
                <span className="text-[#3ddc84]">green arrow</span>: {note.better.san}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-[13px] text-dim">{at === 0 ? "The starting position." : p?.color === "b" ? "Black’s move." : "Nothing to flag here."}</p>
        )}
        {ahead >= 0 && (
          <button onClick={() => setAt(ahead + 1)} className="mt-2 self-start font-mono text-[12px] font-semibold text-blue underline-offset-4 hover:underline">
            next note → move {plies[ahead].number}
          </button>
        )}
        <ol className="mt-3 flex max-h-[180px] flex-wrap content-start gap-x-1 gap-y-0.5 overflow-y-auto font-mono text-[12.5px]">
          {plies.map((q, i) => (
            <li key={i} className="flex items-baseline">
              {q.color === "w" && <span className="ml-1 mr-0.5 text-dim">{q.number}.</span>}
              <button onClick={() => setAt(i + 1)} className={`rounded px-1 py-0.5 ${at === i + 1 ? "bg-[#ffd500] text-[#1b1b1f]" : "hover:bg-raised"}`}>
                {q.san}
                {notes[i] && notes[i]!.tag !== "mate" && (
                  <sup className="ml-0.5 font-bold" style={{ color: at === i + 1 ? "#1b1b1f" : MARK[notes[i]!.tag].bg === "#00852b" ? "#3ddc84" : MARK[notes[i]!.tag].bg === "#c91a09" ? "#ff6b5e" : MARK[notes[i]!.tag].bg }}>
                    {MARK[notes[i]!.tag].sym}
                  </sup>
                )}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The move just played as a yellow arrow and, where the coach has one, a better move as a green dashed one. */
function Arrows({ played, better }: { played: Ply | null; better?: { from: string; to: string } }) {
  if (!played && !better) return null;
  const at = (sq: string) => ({ x: sq.charCodeAt(0) - 96.5, y: 8.5 - Number(sq[1]) });
  const arrow = (from: string, to: string, color: string, dashed: boolean, id: string) => {
    const a = at(from);
    const b = at(to);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const k = (len - 0.32) / len;
    return (
      <g key={id}>
        <defs>
          <marker id={id} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill={color} />
          </marker>
        </defs>
        <line x1={a.x} y1={a.y} x2={a.x + (b.x - a.x) * k} y2={a.y + (b.y - a.y) * k} stroke={color} strokeWidth="0.16" strokeLinecap="round" strokeDasharray={dashed ? "0.3 0.22" : undefined} markerEnd={`url(#${id})`} opacity=".9" />
      </g>
    );
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 8 8" className="pointer-events-none absolute inset-0 h-full w-full">
      {played && arrow(played.from, played.to, "#e0a800", false, "arrow-played")}
      {better && arrow(better.from, better.to, "#1fb866", true, "arrow-better")}
    </svg>
  );
}

/** The coach's summary: counts, your best move, and every note, each a jump into the replay. */
function Coach({ plies, c, at, setAt }: { plies: Ply[]; c: ReturnType<typeof coach>; at: number; setAt: (i: number) => void }) {
  const chips: [keyof typeof c.counts, string, string][] = [
    ["good", "fork", "good move"],
    ["missed", "missed", "missed chance"],
    ["risky", "risky", "risky move"],
    ["blunders", "blunder", "blunder"],
  ];
  const noted = c.notes.map((n, i) => ({ n, i })).filter((x): x is { n: Note; i: number } => !!x.n && x.n.tag !== "mate");
  const bestPly = c.best ? plies[c.best - 1] : null;
  const bestNote = c.best ? c.notes[c.best - 1] : null;

  return (
    <div>
      <div className="flex flex-wrap gap-1.5 font-mono text-[12px]">
        {chips.map(([k, tag, name]) => {
          const n = c.counts[k];
          const m = MARK[tag as Note["tag"]];
          return (
            <span key={k} className="flex items-center gap-1.5 rounded-md bg-raised px-2 py-1.5" style={{ opacity: n ? 1 : 0.55 }}>
              <span className="rounded px-1 font-bold" style={{ background: m.bg, color: m.fg }}>
                {m.sym}
              </span>
              {n} {name}
              {n === 1 ? "" : "s"}
            </span>
          );
        })}
      </div>

      {bestPly && (
        <button onClick={() => setAt(c.best!)} className="mt-3 block w-full rounded-lg bg-[#ffd500] px-3.5 py-2.5 text-left text-[#1b1b1f] shadow-[inset_0_-4px_0_rgba(0,0,0,.15)]">
          <span className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] opacity-75">★ your best move</span>
          <span className="mt-0.5 block font-mono text-[15px] font-bold">
            {bestPly.number}. {bestPly.san}
          </span>
          {bestNote && <span className="mt-0.5 block text-[14px]">{bestNote.text}</span>}
        </button>
      )}

      {noted.length ? (
        <ol className="mt-3 flex flex-col gap-1 text-[14px]">
          {noted.map(({ n, i }) => {
            const m = MARK[n.tag];
            return (
              <li key={i}>
                <button onClick={() => setAt(i + 1)} className={`flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left hover:bg-raised ${at === i + 1 ? "bg-raised" : ""}`}>
                  <span className="w-7 shrink-0 rounded text-center font-mono text-[11px] font-bold" style={{ background: m.bg, color: m.fg }}>
                    {m.sym}
                  </span>
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap font-mono text-[12px] text-dim">
                    {plies[i].number}. {plies[i].san}
                  </span>
                  <span>{n.text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-3 rounded-lg bg-raised px-3 py-2.5 text-[14px]">A clean game: nothing left hanging, and no free pieces missed.</p>
      )}
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
        Rules of thumb from your moves: hanging pieces, free captures, forks and mates. Not a chess engine, so it won’t catch everything.
      </p>
    </div>
  );
}
