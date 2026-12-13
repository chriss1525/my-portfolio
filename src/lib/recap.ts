import { Chess, type PieceSymbol } from "chess.js";

/** Standard piece values, for the material count. */
const POINTS: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

export interface Ply {
  /** 1-based move number, as chess counts it (one white move and one black reply per number). */
  number: number;
  color: "w" | "b";
  piece: PieceSymbol;
  san: string;
  captured?: PieceSymbol;
  /** The piece a pawn became. */
  promotion?: PieceSymbol;
  check: boolean;
  /** Your material minus black's after this half-move, in points. */
  balance: number;
  /** The position after this half-move. */
  fen: string;
  from: string;
  to: string;
}

export interface Recap {
  plies: Ply[];
  start: string;
  moves: number;
  took: { count: number; points: number; pieces: PieceSymbol[] };
  lost: { count: number; points: number; pieces: PieceSymbol[] };
  checks: number;
  /** Your best and worst material balance during the game. */
  high: number;
  low: number;
  /** The capture that changed the balance most, if any. */
  swing: Ply | null;
  /** How it ended, in words: "checkmate", "stalemate"… */
  ending: string;
}

/** Replays a game (UCI moves from the start) and collects what the recap shows. */
export function analyse(history: string[]): Recap {
  const game = new Chess();
  const start = game.fen();
  const plies: Ply[] = [];
  let balance = 0;
  const took: PieceSymbol[] = [];
  const lost: PieceSymbol[] = [];

  history.forEach((uci, i) => {
    const m = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const sign = m.color === "w" ? 1 : -1;
    if (m.captured) {
      balance += sign * POINTS[m.captured];
      (m.color === "w" ? took : lost).push(m.captured);
    }
    if (m.promotion) balance += sign * (POINTS[m.promotion] - POINTS.p);
    plies.push({
      number: Math.floor(i / 2) + 1,
      color: m.color,
      piece: m.piece,
      san: m.san,
      captured: m.captured,
      promotion: m.promotion,
      check: game.isCheck(),
      balance,
      fen: game.fen(),
      from: m.from,
      to: m.to,
    });
  });

  const sum = (ps: PieceSymbol[]) => ps.reduce((n, p) => n + POINTS[p], 0);
  const balances = plies.map((p) => p.balance);
  const captures = plies.filter((p) => p.captured);
  const swing = captures.length ? captures.reduce((a, b) => (POINTS[b.captured!] > POINTS[a.captured!] ? b : a)) : null;

  return {
    plies,
    start,
    moves: Math.ceil(history.length / 2),
    took: { count: took.length, points: sum(took), pieces: took },
    lost: { count: lost.length, points: sum(lost), pieces: lost },
    checks: plies.filter((p) => p.color === "w" && p.check).length,
    high: Math.max(0, ...balances),
    low: Math.min(0, ...balances),
    swing,
    ending: game.isCheckmate()
      ? "checkmate"
      : game.isStalemate()
        ? "stalemate"
        : game.isThreefoldRepetition()
          ? "threefold repetition"
          : game.isInsufficientMaterial()
            ? "insufficient material"
            : game.isDraw()
              ? "the fifty-move rule"
              : "",
  };
}

/** "4m 12s", "38s". */
export function duration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}

/* ------------------------------------------------------------- Coaching */

export type Tag = "mate" | "sacrifice" | "blunder" | "missedMate" | "missed" | "risky" | "fork" | "good";

export interface Note {
  tag: Tag;
  /** What happened, in a sentence or two. */
  text: string;
  /** A better move you had, drawn as a green arrow. */
  better?: { from: string; to: string; san: string };
}

export interface Coaching {
  /** One note or null per half-move, matching `plies`; only your moves get notes. */
  notes: (Note | null)[];
  /** The half-move (1-based, like the replay) of your best move, if there was one worth naming. */
  best: number | null;
  counts: { blunders: number; risky: number; missed: number; good: number };
}

interface Capture {
  from: string;
  to: string;
  san: string;
  piece: PieceSymbol;
  captured: PieceSymbol;
  /** Points won once the other side's best recapture is counted. */
  gain: number;
}

/**
 * The side to move's options in a position: a mate in one if there is one, and every capture
 * with what it wins after a recapture. A one-move look ahead, not an engine.
 */
function scan(fen: string) {
  const c = new Chess(fen);
  let mate: { from: string; to: string; san: string } | null = null;
  const caps: Capture[] = [];
  for (const m of c.moves({ verbose: true })) {
    c.move({ from: m.from, to: m.to, promotion: m.promotion });
    if (!mate && c.isCheckmate()) mate = { from: m.from, to: m.to, san: m.san };
    if (m.captured) {
      const defended = c.moves({ verbose: true }).some((x) => x.to === m.to);
      const mover = m.promotion ?? m.piece;
      const gain = POINTS[m.captured] + (m.promotion ? POINTS[m.promotion] - POINTS.p : 0) - (defended ? POINTS[mover] : 0);
      caps.push({ from: m.from, to: m.to, san: m.san, piece: m.piece, captured: m.captured, gain });
    }
    c.undo();
  }
  caps.sort((a, b) => b.gain - a.gain);
  return { mate, caps, free: caps[0] && caps[0].gain >= 2 ? caps[0] : null };
}

/**
 * Coach's notes for your moves: pieces left hanging, free captures and mates you missed,
 * forks, sacrifices that worked. Rules of thumb from the moves alone.
 */
export function coach(r: Recap): Coaching {
  const { plies } = r;
  const notes: (Note | null)[] = plies.map(() => null);
  const score: number[] = plies.map(() => 0);
  const last = plies[plies.length - 1];
  const wonByMate = !!last && last.color === "w" && last.san.endsWith("#");

  plies.forEach((p, i) => {
    if (p.color !== "w") return;
    const before = i === 0 ? r.start : plies[i - 1].fen;
    const mine = scan(before);
    const played = mine.caps.find((c) => c.san === p.san);
    const gain = played?.gain ?? 0;

    if (p.san.endsWith("#")) {
      notes[i] = { tag: "mate", text: "Checkmate. Game over." };
      score[i] = 100;
      return;
    }

    // What black could do next: is something of yours hanging?
    const reply = plies[i + 1];
    const theirs = reply ? scan(p.fen).free : null;
    const tookIt = !!theirs && !!reply && reply.to === theirs.to && !!reply.captured;
    // Moves in the run-up to your mate are judged by the mate, not by the material.
    const mateSoon = wonByMate && plies.length - 1 - i <= 5;

    if (mine.mate) {
      notes[i] = { tag: "missedMate", text: `You had checkmate here with ${mine.mate.san}.`, better: mine.mate };
    } else if (theirs && tookIt && mateSoon) {
      notes[i] = { tag: "sacrifice", text: `A sacrifice: you let your ${PIECE[theirs.captured]} go, and it led to mate ${Math.ceil((plies.length - 1 - i) / 2)} moves later.` };
      score[i] = 60;
    } else if (theirs && tookIt) {
      notes[i] = { tag: "blunder", text: `This left your ${PIECE[theirs.captured]} on ${theirs.to} hanging, and black took it with ${reply!.san}.` };
    } else if (mine.free && mine.free.gain - gain >= 2 && !mateSoon) {
      notes[i] = { tag: "missed", text: `You could have won a ${PIECE[mine.free.captured]} with ${mine.free.san}.`, better: mine.free };
    } else if (theirs && !mateSoon) {
      notes[i] = { tag: "risky", text: `Your ${PIECE[theirs.captured]} on ${theirs.to} was hanging after this. Black didn’t notice.` };
    }
    if (notes[i]) return;

    // Good moves: forks, and captures that win material.
    const after = new Chess(p.fen);
    const hit = after
      .board()
      .flat()
      .filter((c) => c && c.color === "b" && (c.type === "k" || POINTS[c.type] >= 3) && after.attackers(c.square, "w").includes(p.to as never))
      .map((c) => c!);
    if (hit.length >= 2) {
      const names = hit.map((c) => PIECE[c.type]);
      notes[i] = { tag: "fork", text: `A fork: your ${PIECE[p.promotion ?? p.piece]} attacks the ${names.slice(0, -1).join(", ")} and the ${names[names.length - 1]} at once.` };
      score[i] = 40 + gain;
    } else if (gain >= 2) {
      notes[i] = { tag: "good", text: played && played.gain === POINTS[played.captured] ? `Won a ${PIECE[played.captured]} for free.` : `Won material: you came out ${gain} points up from this capture.` };
      score[i] = 10 + gain * 3;
    }
  });

  // Your best move: the strongest one before the final blow, or the mate if nothing else stands out.
  let best: number | null = null;
  let top = 0;
  score.forEach((s, i) => {
    if (plies[i].san.endsWith("#")) return;
    if (s > top) {
      top = s;
      best = i + 1;
    }
  });
  if (best === null && wonByMate) best = plies.length;

  const count = (...tags: Tag[]) => notes.filter((n) => n && tags.includes(n.tag)).length;
  return {
    notes,
    best,
    counts: { blunders: count("blunder"), risky: count("risky"), missed: count("missed", "missedMate"), good: count("fork", "good", "sacrifice") },
  };
}

/** How each kind of note is marked: the chess symbol, its colours and a name. */
export const MARK: Record<Tag, { sym: string; bg: string; fg: string; name: string }> = {
  mate: { sym: "#", bg: "#00852b", fg: "#ffffff", name: "checkmate" },
  sacrifice: { sym: "!!", bg: "#00852b", fg: "#ffffff", name: "brilliant" },
  fork: { sym: "!", bg: "#00852b", fg: "#ffffff", name: "good move" },
  good: { sym: "!", bg: "#00852b", fg: "#ffffff", name: "good move" },
  missedMate: { sym: "○", bg: "#36aebf", fg: "#1b1b1f", name: "missed mate" },
  missed: { sym: "○", bg: "#36aebf", fg: "#1b1b1f", name: "missed chance" },
  risky: { sym: "?!", bg: "#fe8a18", fg: "#1b1b1f", name: "risky" },
  blunder: { sym: "??", bg: "#c91a09", fg: "#ffffff", name: "blunder" },
};
