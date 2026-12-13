"use client";
import Link from "next/link";
import { useState } from "react";
import { loadMe, saveMe, type Me } from "@/lib/leaderboard/me";

interface Saved {
  rank: number | null;
  player: { wins: number; losses: number; draws: number; best: number | null };
}

const btn = "whitespace-nowrap rounded-lg border-2 border-black px-3.5 py-2 font-mono text-[13px] font-semibold shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000] disabled:opacity-60";

/** Shown under the board once a game ends: puts it on the leaderboard. */
export default function SaveGame({ moves, outcome }: { moves: string[]; outcome: "win" | "loss" | "draw" }) {
  // Only ever shown after a game in the browser, never rendered on the server, so storage is safe to read here.
  const [me, setMe] = useState<Me | null>(loadMe);
  const [name, setName] = useState(() => me?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);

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
      setSaved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save that game.");
    } finally {
      setBusy(false);
    }
  }

  const verb = outcome === "win" ? "Put your win on the leaderboard." : outcome === "loss" ? "Save it anyway: losses count towards your record." : "Save the draw to your record.";

  if (saved) {
    const p = saved.player;
    return (
      <div className="mt-4 rounded-[10px] border-2 border-line bg-surface px-4 py-3.5">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dim">Saved{saved.rank ? ` · you’re #${saved.rank}` : ""}</p>
        <p className="mt-1 font-mono text-sm">
          {p.wins}W · {p.losses}L · {p.draws}D{p.best !== null ? ` · fastest mate ${p.best} moves` : ""}
        </p>
        <Link href="/leaderboard" className="mt-2 inline-block font-mono text-[13px] font-semibold text-blue underline-offset-4 hover:underline">
          see the leaderboard →
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="mt-4 rounded-[10px] border-2 border-line bg-surface px-4 py-3.5">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dim">Leaderboard</p>
      <p className="mt-1 text-[15px]">{verb}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="lb-name">
          Your name
        </label>
        <input
          id="lb-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="your name"
          maxLength={20}
          autoComplete="nickname"
          className="min-w-0 flex-1 rounded-lg border-2 border-line bg-bg px-3 py-2 font-mono text-[13px] text-fg placeholder:text-dim"
        />
        <button type="submit" disabled={busy || name.trim().length < 2} className={`${btn} bg-[#ffd500] text-[#1b1b1f]`}>
          {busy ? "saving…" : "save game"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-coral">
          {error}
        </p>
      )}
      {!error && me && <p className="mt-2 font-mono text-[11px] text-dim">Saving as {me.name}. This browser remembers your name.</p>}
    </form>
  );
}
