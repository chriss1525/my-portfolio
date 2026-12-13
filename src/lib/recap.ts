import { Chess, type PieceSymbol } from "chess.js";

/** Standard piece values, for the material count. */
const POINTS: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

export interface Ply {
  /** 1-based move number, as chess counts it (one white move and one black reply per number). */
  number: number;
  color: "w" | "b";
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
