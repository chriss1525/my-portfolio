import { Chess } from "chess.js";
import { legalsMate } from "@/data/game";

export type Result = "win" | "loss" | "draw";

export interface Verified {
  result: Result;
  /** Your moves in the game (white's), which is how chess counts a game's length. */
  moves: number;
  /** How the game ended, in words. */
  ending: string;
}

/** A game that can't count, with a message for the player. */
export class GameError extends Error {}

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
/** The longest game we accept, in half-moves. Real games against the bot are far shorter. */
const MAX_PLIES = 600;

/** The hint's seven-move line, as the half-moves it plays. */
const LEGAL_LINE = legalsMate.flatMap((m) => [m.white.join(""), ...(m.black ? [m.black.join("")] : [])]);

/**
 * Replays a game from the starting position and says how it ended. The server never trusts the
 * client's word for the result: every move must be legal and the last one must end the game.
 * Throws with a message for the player when the game can't count.
 */
export function verifyGame(moves: unknown): Verified {
  if (!Array.isArray(moves) || moves.length === 0 || moves.length > MAX_PLIES || !moves.every((m) => typeof m === "string" && UCI.test(m))) {
    throw new GameError("That game couldn’t be read.");
  }
  if (moves.length === LEGAL_LINE.length && moves.every((m, i) => m === LEGAL_LINE[i])) {
    throw new GameError("That’s Légal’s mate from the hint. Nice, but only games you play yourself go on the leaderboard.");
  }

  const game = new Chess();
  for (const m of moves as string[]) {
    try {
      game.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    } catch {
      throw new GameError("That game has a move that isn’t legal.");
    }
    if (game.isGameOver() && game.history().length < moves.length) throw new GameError("That game kept going after it ended.");
  }
  if (!game.isGameOver()) throw new GameError("That game isn’t finished yet.");

  const ply = moves.length;
  const whiteMoves = Math.ceil(ply / 2);
  if (game.isCheckmate()) {
    // The side to move is the side that was mated.
    return game.turn() === "b"
      ? { result: "win", moves: whiteMoves, ending: "checkmate" }
      : { result: "loss", moves: whiteMoves, ending: "checkmated" };
  }
  const ending = game.isStalemate()
    ? "stalemate"
    : game.isThreefoldRepetition()
      ? "threefold repetition"
      : game.isInsufficientMaterial()
        ? "insufficient material"
        : "fifty-move rule";
  return { result: "draw", moves: whiteMoves, ending };
}
