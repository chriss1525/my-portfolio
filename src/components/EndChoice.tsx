import { useMemo } from "react";
import { analyse } from "@/lib/recap";

const big = "block w-full rounded-[10px] border-2 border-black px-4 py-3 text-left shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000]";

/** The brick a finished game opens: look back at the game, or read the whole story. */
export default function EndChoice({
  history,
  outcome,
  onRecap,
  onRead,
  onHello,
  save,
}: {
  history: string[];
  outcome: "win" | "loss" | "draw";
  onRecap: () => void;
  onRead: () => void;
  onHello: () => void;
  /** The save-to-leaderboard box. */
  save: React.ReactNode;
}) {
  const { moves, ending } = useMemo(() => analyse(history), [history]);
  const eyebrow = outcome === "win" ? "checkmate · you win" : outcome === "loss" ? "black checkmated you" : `a draw · ${ending}`;
  const heading = outcome === "win" ? "You won. What next?" : outcome === "loss" ? `Checkmated in ${moves}. What next?` : "A draw. What next?";
  const line =
    outcome === "win"
      ? "Look back at your game, or let me read you all my cards."
      : outcome === "loss"
        ? "See where it turned, or let me read you all my cards while you regroup."
        : "See how it went, or let me read you all my cards.";

  return (
    <>
      <p className="font-mono text-xs font-semibold opacity-75">{eyebrow}</p>
      <h2 className="mt-1.5 font-display text-[30px] font-extrabold leading-[1.05] tracking-tight text-balance md:text-[32px]">{heading}</h2>
      <p className="mt-2.5 text-[15px]">{line}</p>
      <div className="mt-5 flex flex-col gap-2.5">
        <button onClick={onRecap} className={`${big} bg-[#1b1b1f] text-white`}>
          <span className="block font-mono text-[15px] font-semibold">Let’s see how you did →</span>
          <span className="mt-0.5 block text-[13px] opacity-80">Your game, move by move.</span>
        </button>
        <button onClick={onRead} className={`${big} bg-white text-[#1b1b1f]`}>
          <span className="block font-mono text-[15px] font-semibold">✦{"\uFE0E"} Read all my cards →</span>
          <span className="mt-0.5 block text-[13px] opacity-80">Every card turned face up. The reading ends with how to say hello.</span>
        </button>
      </div>
      <div className="mt-4">{save}</div>
      <button onClick={onHello} className="mt-3 py-1.5 font-mono text-[13px] font-semibold underline underline-offset-4">
        or just say hello
      </button>
    </>
  );
}
