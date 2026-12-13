"use client";
import { useEffect, useState } from "react";
import { fetchMine } from "@/lib/leaderboard/me";
import type { Entry, GameRecord } from "@/lib/leaderboard/store";
import { NameForm } from "./RecordBox";

const RESULT = { win: { label: "W", bg: "#00852b", fg: "#ffffff" }, loss: { label: "L", bg: "#c91a09", fg: "#ffffff" }, draw: { label: "D", bg: "#3a3a42", fg: "#ffffff" } };

/** Your own row and recent games, for whoever this browser has been playing as (guest or named). */
export default function MyRecord() {
  const [data, setData] = useState<{ player: Entry; rank: number | null; games: GameRecord[] } | null>(null);

  useEffect(() => {
    fetchMine<{ player: Entry; rank: number | null; games: GameRecord[] }>().then((d) => d && setData(d));
  }, []);

  useEffect(() => {
    // Light up your row in the table.
    if (!data) return;
    document.querySelectorAll<HTMLElement>("[data-player]").forEach((row) => {
      row.style.background = row.dataset.player === data.player.name.toLowerCase() ? "rgba(92,157,255,.12)" : "";
    });
  }, [data]);

  if (!data) return null;
  const { player: p, rank, games } = data;
  const rate = p.played ? Math.round((p.wins / p.played) * 100) : 0;
  const stats = [
    ["rank", rank ? `#${rank}` : "–"],
    ["wins", String(p.wins)],
    ["win rate", `${rate}%`],
    ["fastest mate", p.best === null ? "–" : `${p.best}`],
  ];

  return (
    <section aria-label="Your record" className="mt-8 rounded-[10px] bg-[#0055bf] px-5 pb-5 pt-4 text-white shadow-[inset_0_-6px_0_rgba(0,0,0,.18),inset_0_3px_0_rgba(255,255,255,.3),0_6px_0_rgba(0,0,0,.25)]">
      <p className="font-mono text-xs font-semibold opacity-75">your record · {p.name}</p>
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-white/[.12] px-3 py-2.5">
            <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] opacity-80">{label}</p>
            <p className="mt-0.5 font-display text-[24px] font-extrabold leading-none">{value}</p>
          </div>
        ))}
      </div>
      {p.guest && (
        <div className="mt-4 rounded-lg bg-black/20 px-3.5 py-3">
          <NameForm
            card
            id="name-record"
            label={`You’re on the board as ${p.name}. Add your name to show who you are:`}
            start=""
            onDone={(player, r) => setData((d) => (d ? { ...d, player: { ...d.player, ...player }, rank: r } : d))}
          />
        </div>
      )}
      {games.length > 0 && (
        <>
          <p className="mb-2 mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] opacity-80">Last {games.length} games, newest first</p>
          <ol className="flex flex-wrap gap-1.5">
            {games.map((g) => {
              const r = RESULT[g.result];
              const when = new Date(g.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
              return (
                <li
                  key={g.at}
                  title={`${g.result} · ${g.ending} · ${g.moves} moves · ${when}`}
                  className="flex h-9 min-w-9 flex-col items-center justify-center rounded px-1.5 font-mono leading-none"
                  style={{ background: r.bg, color: r.fg, boxShadow: "inset 0 -3px 0 rgba(0,0,0,.2), inset 0 2px 0 rgba(255,255,255,.25)" }}
                >
                  <span className="text-[12px] font-bold">{r.label}</span>
                  <span className="mt-0.5 text-[9px] opacity-85">{g.moves}m</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-2 font-mono text-[11px] opacity-75">
            {p.wins}W · {p.losses}L · {p.draws}D over {p.played} games. Each brick is a game and its length in moves.
          </p>
        </>
      )}
    </section>
  );
}
