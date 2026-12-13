"use client";
import { Chess, type PieceSymbol, type Square } from "chess.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LOSSES, QUEEN_LOST, SPECIAL, bricks, legalsMate, quietMoves } from "@/data/game";
import { botMove } from "@/lib/bot";
import BrickContent, { type Writing } from "./BrickContent";
import RecordBox, { type GameSave } from "./RecordBox";
import { loadMe, saveMe } from "@/lib/leaderboard/me";
import GameRecap from "./GameRecap";
import EndChoice from "./EndChoice";

const GLYPH: Record<PieceSymbol, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const NAME: Record<PieceSymbol, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const FILES = "abcdefgh";

/** Brick indexes, matching `bricks` in data/game.ts. */
const B = { pawn: 0, knight: 1, bishop: 2, king: 3, capture: 4, rook: 5, queen: 6, check: 7, fun: 8, mate: 9 } as const;
/** Fun facts is the bonus: it isn't won by a move, and lands on top once every other brick is found. */
const COUNTED = bricks.length - 1;
/** The reading order: every brick, then the bonus last. */
const READ = [...bricks.keys()].filter((i) => i !== B.fun).concat(B.fun);
const found = (order: number[]) => order.filter((i) => i !== B.fun).length;

/** Finding every brick but say hello unlocks it; say hello brings the bonus with it. */
function settle(order: number[]) {
  let o = order;
  if (found(o) === COUNTED - 1) o = unlock(o, B.mate);
  if (o.includes(B.mate)) o = unlock(o, B.fun);
  return o;
}

interface Special {
  brick: number;
  eyebrow: string;
  heading?: string;
  note?: string;
}

interface State {
  fen: string;
  moves: number;
  onLine: boolean;
  /** Bricks won, in the order they were won. */
  order: number[];
  /** Brick on show: 0 = welcome, 1–7 = bricks[open - 1]. */
  open: number;
  /** How many times each brick has been shown, to cycle its lines. */
  visits: Record<number, number>;
  queenLost: boolean;
  /** A special move's lines, shown instead of the brick's usual ones until the next move. */
  special: Special | null;
  last: string[];
  selected: Square | null;
  promoting: { from: Square; to: Square } | null;
  hint: boolean;
  showLocked: boolean;
  thinking: boolean;
  message: string;
  /** Phones: the open brick is shown as a sheet over the board. */
  sheet: boolean;
  /** Phones: the bottom bar is announcing a brick that was just won. */
  barNew: boolean;
  /** Every brick on one page: "all" from show me everything, "won" after finding every brick. */
  reading: "all" | "won" | "after" | null;
  /** The game's moves from the start, as UCI ("e2e4", "e7e8q"), for the leaderboard. */
  history: string[];
  /** The board is playing the Légal's mate demo, which isn't a game to save. */
  demo: boolean;
  /** When the first move was made and when the game ended, for the recap's game time. */
  started: number | null;
  ended: number | null;
  /** After a finished game, the brick beside the board shows the "what next?" choice or the recap. */
  end: "choice" | "recap" | null;
  /** This game's place on the leaderboard: games save themselves when they end. */
  record: GameSave | null;
}

const fresh = (): State => ({
  fen: new Chess().fen(),
  moves: 0,
  onLine: true,
  order: [],
  open: 0,
  visits: {},
  queenLost: false,
  special: null,
  last: [],
  selected: null,
  promoting: null,
  hint: false,
  showLocked: false,
  thinking: false,
  message: "Your move. Try anything.",
  sheet: false,
  barNew: false,
  reading: null,
  history: [],
  demo: false,
  started: null,
  ended: null,
  end: null,
  record: null,
});

/** Wide screens show the open brick beside the board; only narrow ones use the sheet. */
const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

/** How long black "thinks" before replying, in ms: 1.3–2.2 s, so it doesn't feel instant. */
const thinkTime = () => 1300 + Math.random() * 900;

function unlock(order: number[], i: number) {
  return order.includes(i) ? order : [...order, i];
}

export default function ChessGame({ writing }: { writing: Writing }) {
  const [st, setSt] = useState<State>(fresh);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const board = useRef<HTMLDivElement>(null);
  const boardPin = usePin(board);
  const game = useMemo(() => new Chess(st.fen), [st.fen]);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => clearTimers, []);

  useEffect(() => {
    // The sheet is hidden on wide screens, so it must never freeze their scrolling.
    document.body.style.overflow = st.sheet && !wide() ? "hidden" : "";
  }, [st.sheet]);

  const over = game.isGameOver();
  const target = st.onLine && st.moves < legalsMate.length ? legalsMate[st.moves].white : null;

  function playWhite(from: Square, to: Square, promotion?: PieceSymbol) {
    const g = new Chess(st.fen);
    const m = g.move({ from, to, promotion: promotion ?? "q" });
    const line = legalsMate[st.moves];
    const onLine = st.onLine && !!line && line.white[0] === from && line.white[1] === to;

    const blackKing = g.board().flat().find((c) => c?.type === "k" && c.color === "b")?.square;
    const checkers = g.isCheck() && blackKing ? g.attackers(blackKing, "w") : [];
    const checker = checkers.length === 1 ? g.get(checkers[0])?.type : undefined;
    const castled = m.isKingsideCastle() || m.isQueensideCastle();
    const enPassant = m.isEnPassant();
    let special: Special | null = null;
    if (g.isCheckmate()) special = { brick: B.mate, ...SPECIAL.mate };
    else if (m.promotion) special = { brick: B.pawn, ...SPECIAL.promotion };
    else if (checkers.length > 1) special = { brick: B.check, ...SPECIAL.doubleCheck };
    else if (checkers.length && m.captured) special = { brick: B.check, ...SPECIAL.captureCheck };
    else if (checkers.length && !checkers.includes(to)) special = { brick: B.check, ...SPECIAL.discoveredCheck };
    else if (checker === "n") special = { brick: B.check, ...SPECIAL.knightCheck };
    else if (checker === "q") special = { brick: B.check, ...SPECIAL.queenCheck };
    else if (enPassant) special = { brick: B.capture, ...SPECIAL.enPassant };
    else if (castled) special = { brick: B.king, ...SPECIAL.castle };
    else if (m.captured) special = { brick: B.capture, ...SPECIAL.took[m.captured] };

    const hits: number[] = [];
    if (g.isCheckmate()) hits.push(B.mate);
    if (m.promotion) hits.push(B.pawn);
    if (g.isCheck()) hits.push(B.check);
    if (m.captured) hits.push(B.capture);
    if (m.piece === "q") hits.push(B.queen);
    if (m.piece === "r") hits.push(B.rook);
    if (m.piece === "k") hits.push(B.king);
    if (m.piece === "b") hits.push(B.bishop);
    if (m.piece === "n") hits.push(B.knight);
    if (m.piece === "p") hits.push(B.pawn);

    let order = st.order;
    hits.forEach((i) => (order = unlock(order, i)));
    if (found(order) === COUNTED - 1 && !order.includes(B.mate)) {
      hits.push(B.mate);
      special ??= { brick: B.mate, ...SPECIAL.allFound };
    }
    order = settle(order);
    const newly = order.filter((i) => !st.order.includes(i));
    const pick = special ? special.brick : newly.length ? newly[newly.length - 1] : hits.length ? hits[0] : -1;
    const visits = pick > -1 ? { ...st.visits, [pick]: (st.visits[pick] ?? 0) + 1 } : st.visits;
    const moves = st.moves + 1;
    const ended = g.isGameOver();

    setSt((s) => ({
      ...s,
      fen: g.fen(),
      moves,
      onLine,
      order,
      visits,
      open: pick > -1 ? pick + 1 : s.open,
      barNew: newly.length > 0 ? true : pick > -1 ? false : s.barNew,
      queenLost: false,
      special,
      last: [from, to],
      history: [...s.history, from + to + (m.promotion ?? "")],
      started: s.started ?? Date.now(),
      ended: ended ? Date.now() : null,
      end: ended && !s.demo ? "choice" : null,
      sheet: ended && !s.demo && !wide() ? true : s.sheet,
      selected: null,
      promoting: null,
      hint: false,
      thinking: !ended,
      message: g.isCheckmate()
        ? "Checkmate. You win."
        : ended
          ? "Stalemate: black has no legal move but isn’t in check. A draw. Press new game to try for mate."
          : (newly.includes(B.mate) && pick !== B.mate ? "Every other brick found, so say hello is unlocked too! " : newly.length ? "You won a brick! " : pick > -1 ? "Back to an old brick. " : `${quietMoves[moves % quietMoves.length]} `) + "Black is thinking…",
    }));
    const played = [...st.history, from + to + (m.promotion ?? "")];
    if (ended) {
      if (!st.demo) record(played);
      return;
    }

    later(() => {
      const reply = onLine && line?.black ? g.move({ from: line.black[0], to: line.black[1] }) : (() => {
        const b = botMove(g.fen());
        return b ? g.move(b) : null;
      })();
      if (!reply) return;
      if (g.isGameOver()) record([...played, reply.from + reply.to + (reply.promotion ?? "")]);
      setSt((s) => {
        let o = s.order;
        let open = s.open;
        let special = s.special;
        const lost = reply.captured === "q";
        if (lost) {
          o = unlock(o, B.queen);
          open = B.queen + 1;
          special = null;
          o = settle(o);
        }
        const loss = !onLine && reply.captured ? `${LOSSES[reply.captured]} ` : "";
        return {
          ...s,
          fen: g.fen(),
          order: o,
          open,
          barNew: lost ? true : s.barNew,
          queenLost: lost,
          special,
          thinking: false,
          last: [from, to, reply.from, reply.to],
          history: [...s.history, reply.from + reply.to + (reply.promotion ?? "")],
          ended: g.isGameOver() ? Date.now() : null,
          end: g.isGameOver() ? "choice" : s.end,
          sheet: g.isGameOver() && !wide() ? true : s.sheet,
          message: g.isCheckmate()
            ? "Black checkmated you. Your bricks are safe: press new game to keep building."
            : `${onLine ? `${line.reply} ` : loss || "Black does its own thing. "}Your move.${g.isCheck() ? " You’re in check." : ""}`,
        };
      });
    }, thinkTime());
  }

  /**
   * Saves a finished game to this browser's record, automatically: a first game makes the browser
   * a guest, which can add a name later. The answer only lands if the same game is still on show.
   */
  async function record(moves: string[]) {
    const same = (s: State) => s.history.length === moves.length && s.history.every((m, i) => m === moves[i]);
    const set = (rec: GameSave) => setSt((s) => (same(s) ? { ...s, record: rec } : s));
    setSt((s) => ({ ...s, record: { state: "saving" } }));
    const me = loadMe();
    try {
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: me?.token, name: me?.name, moves }),
      });
      const data = await res.json();
      if (res.ok) {
        if (data.token) saveMe({ name: data.player.name, token: data.token });
        set({ state: "saved", player: data.player, rank: data.rank });
      } else if (data.skipped) set({ state: "skipped", message: data.error });
      else set({ state: "error", message: data.error ?? "Something went wrong." });
    } catch {
      set({ state: "error", message: "The leaderboard couldn’t be reached." });
    }
  }

  function click(square: Square) {
    if (over || st.thinking || st.promoting) return;
    const piece = game.get(square);
    if (piece?.color === "w") return setSt((s) => ({ ...s, selected: square }));
    if (!st.selected) return;
    const legal = game.moves({ square: st.selected, verbose: true }).find((m) => m.to === square);
    if (!legal) {
      return setSt((s) => ({
        ...s,
        message: game.isCheck() ? "You’re in check. That move doesn’t get your king out." : "That piece can’t go there. The dots show where it can.",
      }));
    }
    if (legal.promotion) return setSt((s) => ({ ...s, promoting: { from: legal.from, to: legal.to } }));
    playWhite(legal.from, legal.to);
  }

  /** Reading everything is a look, not a win: the game, and the bricks found in it, wait as they were. */
  function read(reading: "all" | "won" | "after") {
    setSt((s) => ({ ...s, sheet: false, reading }));
    window.scrollTo(0, 0);
  }
  const showAll = () => read("all");
  const openBonus = () => setSt((s) => ({ ...s, open: B.fun + 1, queenLost: false, special: null, sheet: !wide(), barNew: false, end: null }));
  /** From the end of a game straight to say hello, which is the contact brick, so it unlocks whatever the result. */
  const sayHello = () => setSt((s) => ({ ...s, order: settle(unlock(s.order, B.mate)), open: B.mate + 1, queenLost: false, special: null, sheet: !wide(), barNew: false, end: null }));
  const readAll = () => read("won");

  function replay() {
    clearTimers();
    setSt({ ...fresh(), demo: true });
    const g = new Chess();
    const wins = [[B.pawn], [B.knight], [B.bishop], [], [B.capture], [B.check], [B.mate]];
    let order: number[] = [];
    legalsMate.forEach((m, i) => {
      later(() => {
        g.move({ from: m.white[0], to: m.white[1] });
        wins[i].forEach((k) => (order = unlock(order, k)));
        const o = order;
        setSt((s) => ({ ...s, fen: g.fen(), moves: i + 1, order: o, open: o.length ? o[o.length - 1] + 1 : 0, last: m.white, thinking: true, message: `${i + 1}. ${m.hint}` }));
      }, 900 + i * 1600);
      if (m.black) {
        const black = m.black;
        later(() => {
          g.move({ from: black[0], to: black[1] });
          const lost = i === 4;
          if (lost) order = unlock(order, B.queen);
          const o = order;
          setSt((s) => ({ ...s, fen: g.fen(), order: o, open: o[o.length - 1] + 1, queenLost: lost, last: [...m.white, ...black] }));
        }, 1700 + i * 1600);
      }
    });
    later(() => setSt((s) => ({ ...s, order: settle(s.order), thinking: false, onLine: true, special: { brick: B.mate, ...SPECIAL.mate }, message: "Légal’s mate, 1750. Seven moves. Some bricks are still hidden: try castling, your king and your rooks." })), 900 + 6 * 1600 + 300);
  }

  // What the board shows.
  const dots = st.selected ? game.moves({ square: st.selected, verbose: true }).map((m) => m.to as string) : [];
  const kingInCheck = game.isCheck() ? (game.turn() === "w" ? "K" : "k") : null;
  const mated = game.isCheckmate();
  const outcome = mated ? (game.turn() === "b" ? "win" : "loss") : "draw";
  const rows = game.board();

  const done = found(st.order) === COUNTED;
  const bonus = st.order.includes(B.fun);
  const cur = st.open > 0 ? bricks[st.open - 1] : { bg: "#ffffff", fg: "#1b1b1f" };
  const light = cur.fg !== "#ffffff";
  const visitsOf = (i: number) => Math.max(0, (st.visits[i] ?? 1) - 1);
  const brick = st.open > 0 ? bricks[st.open - 1] : null;
  let eyebrow = brick ? brick.eyebrows[visitsOf(st.open - 1) % brick.eyebrows.length] : "";
  let title = brick && brick.headings.length ? brick.headings[visitsOf(st.open - 1) % brick.headings.length] : "";
  if (st.open === B.queen + 1 && st.queenLost) {
    eyebrow = QUEEN_LOST.eyebrow;
    title = QUEEN_LOST.heading;
  }
  const special = st.special && st.special.brick === st.open - 1 ? st.special : null;
  if (special) {
    eyebrow = special.eyebrow;
    if (special.heading) title = special.heading;
  }
  const locked = bricks.map((b, i) => ({ b, i })).filter(({ i }) => i !== B.fun && !st.order.includes(i));
  const message = st.hint ? (target ? legalsMate[st.moves].hint : "You’ve left the famous line, so try what’s still hidden.") : st.message;
  const brickProps = { open: st.open, eyebrow, title, note: special?.note, finale: mated ? "Checkmate." : "Built.", tint: light ? "bg-black/[.08]" : "bg-white/[.12]", writing };
  // Lilac: a colour no brick uses, so the end of a game is its own card.
  const endColors = st.end === "recap" ? { bg: "#1d1d21", fg: "#ecebe7" } : { bg: "#6c3ba1", fg: "#ffffff" };
  const save = (tone: "card" | "dark") => (
    <RecordBox
      tone={tone}
      record={st.record}
      onRetry={() => record(st.history)}
      onRenamed={(player, rank) => setSt((s) => ({ ...s, record: { state: "saved", player, rank } }))}
    />
  );
  const endContent =
    st.end === "recap" ? (
      <GameRecap history={st.history} outcome={outcome} ms={st.started && st.ended ? st.ended - st.started : null} ended={st.ended} onRead={() => read("after")} onHello={sayHello} save={save("dark")} />
    ) : (
      <EndChoice history={st.history} outcome={outcome} onRecap={() => setSt((s) => ({ ...s, end: "recap" }))} onRead={() => read("after")} onHello={sayHello} save={save("card")} />
    );
  const btn = "whitespace-nowrap rounded-lg border-2 border-black px-3.5 py-2 font-mono text-[13px] shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000]";

  if (st.reading) {
    return (
      <Reading
        won={st.reading === "won"}
        after={st.reading === "after"}
        moves={st.moves}
        mated={mated}
        writing={writing}
        onBack={() => {
          setSt((s) => ({ ...s, reading: null }));
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  return (
    <div className="mx-auto flex max-w-[1360px] flex-wrap items-start justify-center gap-8 px-4 pb-28 pt-1 md:px-7 lg:gap-11 lg:pb-14">
      <div ref={board} className={`w-full min-w-0 max-w-[600px] flex-[0_1_600px] lg:max-w-[min(600px,calc(100vh-200px))] ${boardPin === null ? "" : "lg:sticky"}`} style={{ top: boardPin ?? undefined }}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <p className="whitespace-nowrap font-display text-[17px] font-extrabold tracking-tight sm:text-[22px]">
            {mated ? (game.turn() === "b" ? "Checkmate." : "Checkmated.") : over ? "Draw." : st.thinking ? "Black to move…" : done ? "Built." : "Your move."}
          </p>
          <p className="whitespace-nowrap font-mono text-xs text-dim">
            <span className="sm:hidden">
              {found(st.order)}/{COUNTED} bricks
            </span>
            <span className="hidden sm:inline">
              {found(st.order)} of {COUNTED} bricks · {over ? `${st.moves} moves` : `move ${st.moves + 1}`}
            </span>
          </p>
        </div>

        <div className="relative rounded-[14px] bg-black p-2.5 shadow-[0_0_0_2px_#2a2a30,0_24px_60px_rgba(0,0,0,.6)] md:p-3">
          <div role="grid" aria-label="Chessboard. You play white." className="grid grid-cols-8 overflow-hidden rounded-md">
            {rows.flatMap((row, r) =>
              row.map((cell, c) => {
                const name = `${FILES[c]}${8 - r}` as Square;
                const isLight = (r + c) % 2 === 0;
                let bg = isLight ? "#f7f7f4" : "#2f6fd6";
                if (st.last.includes(name)) bg = isLight ? "#fff1a8" : "#e0b400";
                if (st.selected === name) bg = "#fe8a18";
                const sym = cell ? (cell.color === "w" ? cell.type.toUpperCase() : cell.type) : null;
                if (sym && sym === kingInCheck) bg = mated ? "#c91a09" : "#ff8a80";
                const glowing = st.hint && target?.[0] === name && st.selected !== name;
                const isDot = dots.includes(name);
                const coord = (c === 0 ? String(8 - r) : "") + (r === 7 ? (c === 0 ? " " : "") + FILES[c] : "");
                return (
                  <button
                    key={name}
                    onClick={() => click(name)}
                    aria-label={`${name}, ${cell ? `${cell.color === "w" ? "white" : "black"} ${NAME[cell.type]}` : "empty"}`}
                    className={`relative flex aspect-square items-center justify-center ${glowing ? "animate-[glow_1s_ease-in-out_infinite]" : ""}`}
                    style={{ background: bg }}
                  >
                    {cell && (
                      <span
                        className="relative z-[1] text-[clamp(26px,8.2vw,52px)] leading-none"
                        style={
                          cell.color === "w"
                            ? { color: "#fff", textShadow: "-1.5px 0 #1b1b1f,1.5px 0 #1b1b1f,0 -1.5px #1b1b1f,0 1.5px #1b1b1f,0 4px 0 rgba(0,0,0,.18)" }
                            : { color: "#1b1b1f", textShadow: "0 4px 0 rgba(0,0,0,.18)" }
                        }
                      >
                        {GLYPH[cell.type]}
                        {"︎"}
                      </span>
                    )}
                    {isDot &&
                      (cell ? (
                        <span aria-hidden="true" className="absolute inset-[6%] rounded-full border-[5px] border-[rgba(27,27,31,.45)]" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="absolute h-[26%] w-[26%] rounded-full"
                          style={{ background: st.hint && target?.[1] === name && st.selected === target[0] ? "#fe8a18" : "rgba(27,27,31,.35)" }}
                        />
                      ))}
                    <span aria-hidden="true" className="absolute bottom-0.5 left-1 font-mono text-[10px] font-semibold" style={{ color: isLight ? "#2f6fd6" : "#f7f7f4" }}>
                      {coord}
                    </span>
                  </button>
                );
              }),
            )}
          </div>

          {st.promoting && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-[14px] bg-black/70">
              <div className="rounded-xl bg-surface p-4 text-center">
                <p className="mb-3 font-mono text-sm">Promote your pawn to…</p>
                <div className="flex gap-2">
                  {(["q", "r", "b", "n"] as PieceSymbol[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => playWhite(st.promoting!.from, st.promoting!.to, p)}
                      aria-label={NAME[p]}
                      className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#f7f7f4] text-4xl text-white"
                      style={{ textShadow: "-1.5px 0 #1b1b1f,1.5px 0 #1b1b1f,0 -1.5px #1b1b1f,0 1.5px #1b1b1f" }}
                    >
                      {GLYPH[p]}
                      {"︎"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p aria-live="polite" className="min-h-6 max-w-[380px] font-medium">
            {message}
          </p>
          <div className="flex flex-wrap gap-2">
            {bonus && (
              <button onClick={openBonus} className={`${btn} bg-[#e4adc8] font-semibold text-[#1b1b1f]`}>
                one more thing: read my cards →
              </button>
            )}
            {done && (
              <button onClick={readAll} className={`${btn} bg-[#00852b] font-semibold text-white`}>
                read it all
              </button>
            )}
            {done && !mated && (
              <button onClick={replay} className={`${btn} bg-[#c91a09] font-semibold text-white`}>
                show me the mate
              </button>
            )}
            <button onClick={() => setSt((s) => ({ ...s, hint: true }))} className={`${btn} flex items-center gap-2 bg-[#ffd500] font-semibold text-[#1b1b1f]`}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
              </svg>
              hint
            </button>
            <button
              onClick={() => {
                clearTimers();
                setSt((s) => ({ ...fresh(), order: s.order, visits: s.visits, open: s.open, message: s.order.length ? "New board. Your bricks are still here." : fresh().message }));
              }}
              className={`${btn} bg-raised text-fg`}
            >
              new game
            </button>
            <button onClick={showAll} className={`${btn} bg-raised text-fg lg:hidden`}>
              everything
            </button>
          </div>
        </div>

      </div>

      <section aria-label="Your build" className="flex w-full min-w-0 max-w-[520px] flex-[1_1_440px] flex-col gap-5">
        <div className="hidden justify-end lg:flex">
          <button onClick={showAll} className={`${btn} bg-raised text-xs text-fg`}>
            show me everything
          </button>
        </div>

        {st.end ? (
          <BrickCard key={`end-${st.end}`} bg={endColors.bg} fg={endColors.fg} capped className="mt-3 hidden animate-[drop_.5s_ease-out] lg:block">
            {endContent}
          </BrickCard>
        ) : (
          <BrickCard
            key={`${st.open}-${st.visits[st.open - 1] ?? 0}-${st.queenLost}-${special?.eyebrow ?? ""}`}
            bg={cur.bg}
            fg={cur.fg}
            capped
            className={`mt-3 animate-[drop_.5s_ease-out] ${st.open === 0 ? "" : "hidden lg:block"}`}
          >
            <BrickContent {...brickProps} />
          </BrickCard>
        )}

        <div>
          <p className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dim lg:hidden">Your bricks · tap to open</p>
          <div className="flex min-h-10 gap-2 overflow-x-auto pb-1 pt-2.5 lg:flex-col-reverse lg:items-center lg:gap-0 lg:overflow-visible lg:pb-0 lg:pt-0">
            {st.order.map((k, i) => {
              const b = bricks[k];
              return (
                <TowerBrick
                  key={k}
                  b={b}
                  active={st.open === k + 1}
                  className={i === st.order.length - 1 ? "animate-[drop_.45s_ease-out]" : ""}
                  onClick={() => setSt((s) => ({ ...s, open: k + 1, queenLost: false, special: null, sheet: !wide(), barNew: false, end: null }))}
                />
              );
            })}
            {!bonus && (
              <button
                onClick={() => setSt((s) => ({ ...s, message: "That’s the bonus brick. Find every other brick and it’s yours. In a hurry? Show me everything has it too." }))}
                aria-label="Bonus brick, locked: find every brick to unlock it"
                className="relative h-[42px] shrink-0 whitespace-nowrap rounded border-2 border-dashed border-[#ffd500] px-4 font-mono text-[12px] font-semibold text-[#ffd500] lg:mt-2 lg:w-[230px]"
              >
                ✦{"\uFE0E"} bonus: find every brick
              </button>
            )}
          </div>
          <div aria-hidden="true" className={BASEPLATE} />
          <p className="mt-2 font-mono text-xs text-dim">
            {st.order.length === 0 ? "Your build starts here." : done ? "Every brick. That’s me. Open any brick again from the tower." : "Open any brick again from the tower."}
          </p>
          {locked.length > 0 && (
            <>
              <button
                onClick={() => setSt((s) => ({ ...s, showLocked: !s.showLocked }))}
                className="mt-4 rounded-lg border-2 border-dashed border-[#55555c] bg-white/[.04] px-3 py-1.5 font-mono text-xs text-dim"
              >
                {st.showLocked ? "hide the hints" : `stuck? see what’s still hidden (${locked.length})`}
              </button>
              {st.showLocked && (
                <>
                  <p className="mb-2 mt-3.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dim">Still hidden: how to unlock</p>
                  <div className="flex flex-wrap gap-2">
                    {locked.map(({ b }) => (
                      <span key={b.label} className="rounded-md border-2 border-dashed border-[#55555c] bg-white/[.04] px-2.5 py-1.5 font-mono text-xs text-[#c8c8ce]">
                        {b.label}: {b.how}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>

      {(st.open > 0 || st.end) && !st.sheet && (
        <button
          key={`${st.open}-${st.visits[st.open - 1] ?? 0}-${st.barNew}-${st.end}`}
          onClick={() => setSt((s) => ({ ...s, sheet: true, barNew: false }))}
          className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex animate-[rise_.4s_ease-out] items-center justify-between gap-3 rounded-xl px-4 py-3.5 text-left font-mono text-sm font-semibold shadow-[inset_0_-5px_0_rgba(0,0,0,.2),0_10px_30px_rgba(0,0,0,.5)] lg:hidden"
          style={st.end ? { background: endColors.bg, color: endColors.fg } : { background: cur.bg, color: cur.fg }}
        >
          <span>{st.end === "recap" ? "how you did" : st.end ? "game over: what next?" : `${st.barNew ? "You won: " : ""}${brick?.label}`}</span>
          <span className="text-xs opacity-80">tap to open ↑</span>
        </button>
      )}

      {st.sheet && (st.open > 0 || st.end) && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 lg:hidden" onClick={() => setSt((s) => ({ ...s, sheet: false }))}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={st.end ? "What next?" : brick?.label}
            className="max-h-[88vh] overflow-y-auto rounded-t-2xl px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-4"
            style={st.end ? { background: endColors.bg, color: endColors.fg } : { background: cur.bg, color: cur.fg }}
            onClick={(e) => e.stopPropagation()}
          >
            <button onClick={() => setSt((s) => ({ ...s, sheet: false }))} className="mb-4 flex items-center gap-2 rounded-lg bg-black/20 px-3 py-2 font-mono text-[13px] font-semibold">
              ← back to the board
            </button>
            {st.end ? endContent : <BrickContent {...brickProps} />}
          </div>
        </div>
      )}
    </div>
  );
}

const STUDS = "inset 0 3px 0 rgba(255,255,255,.35), inset 0 -2px 0 rgba(0,0,0,.18)";

/**
 * The big brick a section is shown on. `capped` (the game's open brick) holds it to the
 * screen's height on wide screens: the content scrolls inside it, with a fade while there is more.
 */
function BrickCard({ bg, fg, capped, className = "", id, children }: { bg: string; fg: string; capped?: boolean; className?: string; id?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const check = () => {
    const el = box.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  };
  useEffect(() => {
    if (!capped) return;
    check();
    const ro = new ResizeObserver(check);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [capped]);

  return (
    <div
      id={id}
      className={`relative rounded-[10px] ${className}`}
      style={{ background: bg, color: fg, boxShadow: "inset 0 -8px 0 rgba(0,0,0,.18), inset 0 3px 0 rgba(255,255,255,.3), 0 8px 0 rgba(0,0,0,.25)" }}
    >
      <div aria-hidden="true" className="absolute -top-3 left-5 right-5 flex justify-between">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className="h-[19px] w-[34px] rounded-t-[4px] rounded-b-[2px]" style={{ background: bg, boxShadow: STUDS }} />
        ))}
      </div>
      <div
        ref={box}
        onScroll={capped ? check : undefined}
        tabIndex={capped && more ? 0 : undefined}
        className={`px-6 pb-8 pt-7 md:px-7 ${capped ? "lg:max-h-[calc(100vh-210px)] lg:overflow-y-auto lg:overscroll-contain" : ""}`}
      >
        {children}
      </div>
      {capped && more && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-2 hidden h-20 items-end justify-center rounded-b-[10px] pb-1 lg:flex" style={{ background: `linear-gradient(to bottom, transparent, ${bg})` }}>
          <span className="font-mono text-[11px] font-semibold opacity-70">scroll for more ↓</span>
        </div>
      )}
    </div>
  );
}

/** A brick in a tower: a pill on phones, a studded brick of its own width on wide screens. */
function TowerBrick({ b, active, faded, className = "", onClick }: { b: (typeof bricks)[number]; active: boolean; faded?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label={`Open brick: ${b.label}`}
      aria-current={active || undefined}
      className={`relative h-[42px] w-auto max-w-full shrink-0 whitespace-nowrap rounded px-4 font-mono text-[13px] font-semibold transition-[opacity,transform,box-shadow] duration-300 lg:mt-2 lg:w-[var(--w)] lg:px-0 ${active ? "z-10 scale-105 lg:translate-x-4 lg:scale-110" : faded ? "opacity-35 hover:opacity-80" : ""} ${className}`}
      style={{
        ["--w" as string]: `${b.width}px`,
        background: b.bg,
        color: b.fg,
        boxShadow: `inset 0 -5px 0 rgba(0,0,0,.2), inset 0 2px 0 rgba(255,255,255,.3)${active ? `, 0 0 0 3px #ecebe7, 0 0 28px 4px ${b.bg}` : ""}`,
      }}
    >
      <span aria-hidden="true" className="absolute -top-2 left-3.5 right-3.5 hidden justify-between lg:flex">
        {Array.from({ length: Math.max(2, Math.round(b.width / 60)) }, (_, j) => (
          <span key={j} className="h-3 w-[22px] rounded-t-[4px] rounded-b-[2px]" style={{ background: b.bg, boxShadow: STUDS }} />
        ))}
      </span>
      {b.label}
    </button>
  );
}

const BASEPLATE = "h-[18px] rounded bg-[#00852b] bg-[radial-gradient(circle_at_9px_6px,rgba(255,255,255,.35)_4px,transparent_4.5px)] bg-[length:18px_18px] shadow-[inset_0_-4px_0_rgba(0,0,0,.2)]";

/**
 * Every brick on one page, for someone who chose show me everything or found every brick.
 * The tower is the map: tap a brick to jump to it, and the brick you're reading is outlined.
 */
function Reading({ won, after, moves, mated, writing, onBack }: { won: boolean; after: boolean; moves: number; mated: boolean; writing: Writing; onBack: () => void }) {
  const [active, setActive] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const tower = useRef<HTMLDivElement>(null);
  const pin = usePin(tower);
  const chosen = useRef<number | null>(null);

  useEffect(() => {
    // The brick being read is the last card whose top has passed 45% of the screen; the last card
    // also counts once it is wholly on screen, since it may never reach that line.
    let frame = 0;
    const pick = () => {
      frame = 0;
      const cards = [...document.querySelectorAll<HTMLElement>("[data-brick]")];
      if (!cards.length) return;
      // A brick tapped in the tower stays lit while its card is on screen, until the reader scrolls on.
      const tapped = chosen.current === null ? null : document.getElementById(`brick-${chosen.current}`);
      if (tapped) {
        const r = tapped.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) return setActive(chosen.current!);
      }
      let on = cards[0];
      for (const c of cards) if (c.getBoundingClientRect().top <= window.innerHeight * 0.45) on = c;
      const last = cards[cards.length - 1];
      if (last.getBoundingClientRect().bottom <= window.innerHeight) on = last;
      setActive(Number(on.dataset.i));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(pick);
    };
    const moving = () => (chosen.current = null);
    const keys = (e: KeyboardEvent) => ["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"].includes(e.key) && moving();
    pick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("wheel", moving, { passive: true });
    window.addEventListener("touchmove", moving, { passive: true });
    window.addEventListener("keydown", keys);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", moving);
      window.removeEventListener("touchmove", moving);
      window.removeEventListener("keydown", keys);
    };
  }, []);

  // Phones: keep the brick being read in view in the strip.
  useEffect(() => {
    const row = strip.current;
    const tab = row?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    if (row && tab) row.scrollTo({ left: tab.offsetLeft - row.clientWidth / 2 + tab.clientWidth / 2, behavior: "smooth" });
  }, [active]);

  const jump = (i: number) => {
    chosen.current = i;
    setActive(i);
    document.getElementById(`brick-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const back = "whitespace-nowrap rounded-lg border-2 border-black bg-raised px-3.5 py-2 font-mono text-[13px] text-fg shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000]";

  const title = (
    <div>
      {won ? (
        <div className="rounded-[10px] bg-[#ffd500] px-5 py-4 text-[#1b1b1f] shadow-[inset_0_-6px_0_rgba(0,0,0,.18),0_6px_0_rgba(0,0,0,.25)]">
          <p className="font-mono text-xs font-semibold opacity-75">{mated ? "Checkmate. " : ""}Every brick found.</p>
          <h2 className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-tight md:text-[42px]">You built it.</h2>
          <p className="mt-2 font-mono text-[13px]">
            {moves} moves · all {COUNTED} bricks and the bonus
          </p>
        </div>
      ) : (
        <div>
          <p className="font-mono text-xs font-semibold text-dim">{after ? "the full reading" : "show me everything"}</p>
          <h2 className="mt-1 font-display text-[30px] font-extrabold leading-none tracking-tight md:text-[38px]">Everything, in one place.</h2>
          <p className="mt-2 text-dim">{after ? "Every card, face up. Scroll, or jump from the tower." : "No chess needed. Scroll, or jump from the tower."}</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1360px] px-4 pb-24 pt-1 md:px-7">
      <div className="mb-6 flex flex-col items-start gap-4 lg:hidden">
        <button onClick={onBack} className={back}>
          ← back to the game
        </button>
        {title}
      </div>

      <div ref={strip} className="sticky top-0 z-30 -mx-4 mb-6 flex gap-2 overflow-x-auto border-b-2 border-[#2a2a30] bg-bg px-4 pb-3 pt-3 lg:hidden">
        {READ.map((i) => (
          <span key={i} data-tab={i}>
            <TowerBrick b={bricks[i]} active={active === i} faded={active !== i} onClick={() => jump(i)} />
          </span>
        ))}
      </div>

      <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-12">
        <aside aria-label="The tower: jump to a brick" className="hidden lg:block">
          <div ref={tower} className={pin === null ? "" : "sticky"} style={{ top: pin ?? undefined }}>
            <button onClick={onBack} className={`${back} mb-8`}>
              ← back to the game
            </button>
            <div className="flex flex-col-reverse items-center">
              {READ.map((i) => (
                <TowerBrick key={i} b={bricks[i]} active={active === i} faded={active !== i} onClick={() => jump(i)} />
              ))}
            </div>
            <div aria-hidden="true" className={BASEPLATE} />
            <p className="mt-2 font-mono text-xs text-dim">Read from the ground up. Tap a brick to jump to it. The bonus on top is a little game of its own.</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-12">
          <div className="hidden lg:block">{title}</div>
          {READ.map((i, n) => (
            <div key={i} id={`brick-${i}`} data-brick data-i={i} className={`scroll-mt-24 transition-opacity duration-300 lg:scroll-mt-8 ${active === i ? "" : "opacity-55"}`}>
              <BrickCard bg={bricks[i].bg} fg={bricks[i].fg}>
                <BrickContent
                  open={i + 1}
                  eyebrow={i === B.fun ? `bonus · ${bricks[i].label}` : `${String(n + 1).padStart(2, "0")} · ${bricks[i].label}`}
                  title={bricks[i].headings[0] ?? ""}
                  finale={won ? (mated ? "Checkmate." : "Built.") : "Say hello."}
                  tint={bricks[i].fg !== "#ffffff" ? "bg-black/[.08]" : "bg-white/[.12]"}
                  writing={writing}
                />
              </BrickCard>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Where a column sticks so it stays exactly where it starts while the page scrolls past it,
 * or as high as it must to fit. null when the window is too short to show it whole: then it scrolls.
 */
function usePin(ref: React.RefObject<HTMLElement | null>) {
  const [pin, setPin] = useState<number | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const h = el.offsetHeight;
      // Measured from the parent: a column that is already stuck no longer sits where it started.
      const parent = el.parentElement!;
      const start = parent.getBoundingClientRect().top + window.scrollY + parseFloat(getComputedStyle(parent).paddingTop);
      setPin(h + 32 > window.innerHeight ? null : Math.max(16, Math.min(start, window.innerHeight - h - 16)));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [ref]);
  return pin;
}
