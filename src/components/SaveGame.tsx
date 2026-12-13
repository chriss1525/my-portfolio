"use client";
import Link from "next/link";
import { useState } from "react";
import { loadMe, saveMe, type Me } from "@/lib/leaderboard/me";

export interface Saved {
  rank: number | null;
  player: { wins: number; losses: number; draws: number; best: number | null };
}

const btn = "whitespace-nowrap rounded-lg border-2 border-black px-3.5 py-2 font-mono text-[13px] font-semibold shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000] disabled:opacity-60";

/**
 * Puts a finished game on the leaderboard. It sits inside the end-of-game card (`tone` "card",
 * on the lilac) and at the foot of the recap (`tone` "dark"). The game's saved result lives in
 * the game, so saving in one place shows as saved in the other.
 */
export default function SaveGame({
  moves,
  outcome,
  tone,
  saved,
  onSaved,
}: {
  moves: string[];
  outcome: "win" | "loss" | "draw";
  tone: "card" | "dark";
  saved: Saved | null;
  onSaved: (s: Saved) => void;
}) {
  // Only ever shown after a game in the browser, never rendered on the server, so storage is safe to read here.
  const [me, setMe] = useState<Me | null>(loadMe);
  const [name, setName] = useState(() => me?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const card = tone === "card";
  const box = card ? "rounded-[10px] bg-black/25 px-3.5 py-3" : "rounded-[10px] border-2 border-line bg-raised/60 px-3.5 py-3";
  const eyebrow = `font-mono text-[11px] font-semibold uppercase tracking-[0.08em] ${card ? "opacity-80" : "text-dim"}`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const same = me && me.name.toLowerCase() === name.trim().toLowerCase();
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, token: same ? me.token : undefined, moves }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn’t save that game.");
      if (data.token) {
        const next = { name: data.player.name, token: data.token };
        saveMe(next);
        setMe(next);
      }
      onSaved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save that game.");
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    const p = saved.player;
    return (
      <div className={box}>
        <p className={eyebrow}>On the leaderboard{saved.rank ? ` · you’re #${saved.rank}` : ""}</p>
        <p className="mt-1 font-mono text-[13px]">
          {p.wins}W · {p.losses}L · {p.draws}D{p.best !== null ? ` · fastest mate ${p.best} moves` : ""}
        </p>
        <Link href="/leaderboard" className={`mt-1.5 inline-block font-mono text-[13px] font-semibold underline underline-offset-4 ${card ? "" : "text-blue"}`}>
          see the leaderboard →
        </Link>
      </div>
    );
  }

  const ask = outcome === "win" ? "Put this win on the leaderboard" : outcome === "loss" ? "Save it to your record: losses count too" : "Save the draw to your record";

  return (
    <form onSubmit={save} className={box}>
      <label htmlFor={`lb-name-${tone}`} className={`block ${eyebrow}`}>
        {ask}
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id={`lb-name-${tone}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="your name"
          maxLength={20}
          autoComplete="nickname"
          className={`min-w-0 flex-1 rounded-lg border-2 px-3 py-2 font-mono text-[13px] ${card ? "border-white/40 bg-white text-[#1b1b1f] placeholder:text-[#6b6b73]" : "border-line bg-bg text-fg placeholder:text-dim"}`}
        />
        <button type="submit" disabled={busy || name.trim().length < 2} className={`${btn} bg-[#1b1b1f] text-white`}>
          {busy ? "saving…" : "save"}
        </button>
      </div>
      {error && (
        <p role="alert" className={`mt-2 text-sm font-semibold ${card ? "" : "text-coral"}`}>
          {error}
        </p>
      )}
      {!error && me && <p className={`mt-1.5 font-mono text-[11px] ${card ? "opacity-80" : "text-dim"}`}>Saving as {me.name}. This browser remembers your name.</p>}
    </form>
  );
}
