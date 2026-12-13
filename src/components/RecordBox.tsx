"use client";
import Link from "next/link";
import { useState } from "react";
import { rename } from "@/lib/leaderboard/me";

export interface Row {
  name: string;
  guest: boolean;
  wins: number;
  losses: number;
  draws: number;
  best: number | null;
}

/** Where saving this game has got to. Games save themselves when they end. */
export type GameSave =
  | { state: "saving" }
  | { state: "saved"; player: Row; rank: number | null }
  | { state: "skipped"; message: string }
  | { state: "error"; message: string };

const btn = "whitespace-nowrap rounded-lg border-2 border-black bg-[#1b1b1f] px-3.5 py-2 font-mono text-[13px] font-semibold text-white shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000] disabled:opacity-60";

/**
 * The game's place on the leaderboard, in the end-of-game card (`tone` "card", on the lilac) or at
 * the foot of the recap (`tone` "dark"). Guests are asked for a name; named players can change it.
 */
export default function RecordBox({ tone, record, onRetry, onRenamed }: { tone: "card" | "dark"; record: GameSave | null; onRetry: () => void; onRenamed: (player: Row, rank: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (!record) return null;
  const card = tone === "card";
  const box = card ? "rounded-[10px] bg-black/25 px-3.5 py-3" : "rounded-[10px] border-2 border-line bg-raised/60 px-3.5 py-3";
  const eyebrow = `font-mono text-[11px] font-semibold uppercase tracking-[0.08em] ${card ? "opacity-80" : "text-dim"}`;
  const quiet = `font-mono text-[11px] ${card ? "opacity-80" : "text-dim"}`;
  const link = `font-mono text-[13px] font-semibold underline underline-offset-4 ${card ? "" : "text-blue"}`;

  if (record.state === "saving") return <p className={`${box} ${quiet}`}>Saving this game to your record…</p>;
  if (record.state === "skipped")
    return (
      <div className={box}>
        <p className={eyebrow}>Not on the leaderboard</p>
        <p className="mt-1 text-[14px]">{record.message}</p>
      </div>
    );
  if (record.state === "error")
    return (
      <div className={box}>
        <p className={eyebrow}>Couldn’t save this game</p>
        <p className="mt-1 text-[14px]">{record.message}</p>
        <button onClick={onRetry} className={`${btn} mt-2`}>
          try again
        </button>
      </div>
    );

  const p = record.player;
  const line = `${p.wins}W · ${p.losses}L · ${p.draws}D${p.best !== null ? ` · fastest mate ${p.best} moves` : ""}`;
  return (
    <div className={box}>
      <p className={eyebrow}>
        Saved as {p.name}{record.rank ? ` · you’re #${record.rank}` : ""}
      </p>
      <p className="mt-1 font-mono text-[13px]">{line}</p>
      {p.guest || editing ? (
        <NameForm
          card={card}
          id={`name-${tone}`}
          label={p.guest ? "Add your name to the leaderboard" : "Change your name"}
          start={p.guest ? "" : p.name}
          onDone={(player, rank) => {
            setEditing(false);
            onRenamed(player, rank);
          }}
        />
      ) : null}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Link href="/leaderboard" className={link}>
          see the leaderboard →
        </Link>
        {!p.guest && !editing && (
          <button onClick={() => setEditing(true)} className={link}>
            change name
          </button>
        )}
      </p>
      {p.guest && <p className={`mt-1.5 ${quiet}`}>Or stay a guest: your games keep counting either way.</p>}
    </div>
  );
}

/** A name field: names this browser's player and keeps all their games. */
export function NameForm({ card, id, label, start, onDone }: { card: boolean; id: string; label: string; start: string; onDone: (player: Row, rank: number | null) => void }) {
  const [name, setName] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { player, rank } = await rename(name);
      onDone(player, rank);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save that name.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-2.5">
      <label htmlFor={id} className={`block text-[14px] ${card ? "" : "text-fg"}`}>
        {label}
      </label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input
          id={id}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="your name"
          maxLength={20}
          autoComplete="nickname"
          className={`min-w-0 flex-1 rounded-lg border-2 px-3 py-2 font-mono text-[13px] ${card ? "border-white/40 bg-white text-[#1b1b1f] placeholder:text-[#6b6b73]" : "border-line bg-bg text-fg placeholder:text-dim"}`}
        />
        <button type="submit" disabled={busy || name.trim().length < 2} className={btn}>
          {busy ? "saving…" : "save name"}
        </button>
      </div>
      {error && (
        <p role="alert" className={`mt-2 text-sm font-semibold ${card ? "" : "text-coral"}`}>
          {error}
        </p>
      )}
    </form>
  );
}
