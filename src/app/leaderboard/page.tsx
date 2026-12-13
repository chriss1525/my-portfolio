import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import MyRecord from "@/components/MyRecord";
import { publicEntry, stats, store } from "@/lib/leaderboard/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Leaderboard · ~/chriss",
  description: "Who has beaten the bot on Christine Okoth’s chess portfolio, and how fast.",
};

const pct = (wins: number, played: number) => (played ? `${Math.round((wins / played) * 100)}%` : "–");

export default async function LeaderboardPage() {
  const db = store();
  const [top, counts] = db ? await Promise.all([db.top(50).then((t) => t.map(publicEntry)), stats(db)]) : [null, null];

  return (
    <>
      <Header />
      <main className="mx-auto max-w-[860px] px-4 pb-24 pt-1 md:px-7">
        <p className="font-mono text-xs font-semibold text-dim">the bot keeps score</p>
        <h1 className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-tight md:text-[42px]">Leaderboard.</h1>
        <p className="mt-3 max-w-[560px] text-dim">
          Every game you finish counts. Most wins ranks first; between equal wins, the faster checkmate does. Players who haven’t picked a name show as guests. Légal’s mate from the hint doesn’t count.
        </p>

        {counts && counts.games > 0 && (
          <p className="mt-4 font-mono text-[13px] text-dim">
            {counts.games.toLocaleString("en-GB")} {counts.games === 1 ? "game" : "games"} played by {counts.players.toLocaleString("en-GB")} {counts.players === 1 ? "player" : "players"} so far.
          </p>
        )}

        <MyRecord />

        {top === null ? (
          <p className="mt-8 rounded-[10px] border-2 border-dashed border-line px-4 py-6 text-center font-mono text-sm text-dim">The leaderboard isn’t switched on yet.</p>
        ) : top.length === 0 ? (
          <p className="mt-8 rounded-[10px] border-2 border-dashed border-line px-4 py-6 text-center font-mono text-sm text-dim">
            Nobody yet. <Link href="/" className="text-blue underline-offset-4 hover:underline">Be the first →</Link>
          </p>
        ) : (
          <div className="mt-8 overflow-x-auto rounded-[10px] border-2 border-line bg-surface">
            <table className="w-full border-collapse font-mono text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-dim">
                  <th scope="col" className="px-4 py-3 font-semibold">#</th>
                  <th scope="col" className="px-2 py-3 font-semibold">player</th>
                  <th scope="col" className="px-2 py-3 text-right font-semibold">wins</th>
                  <th scope="col" className="px-2 py-3 text-right font-semibold">fastest</th>
                  <th scope="col" className="hidden px-2 py-3 text-right font-semibold sm:table-cell">W · L · D</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">win rate</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p, i) => (
                  <tr key={p.name} data-player={p.name.toLowerCase()} className="border-t border-line">
                    <td className="px-4 py-3">
                      <span
                        className="inline-flex h-7 w-7 items-center justify-center rounded font-bold"
                        style={i < 3 ? { background: ["#ffd500", "#ecebe7", "#fe8a18"][i], color: "#1b1b1f", boxShadow: "inset 0 -3px 0 rgba(0,0,0,.2)" } : { color: "var(--dim)" }}
                      >
                        {i + 1}
                      </span>
                    </td>
                    <td className="max-w-[200px] truncate px-2 py-3">
                      {p.guest ? (
                        <span className="text-dim">
                          {p.name} <span className="ml-1 rounded bg-raised px-1.5 py-0.5 text-[10.5px] uppercase tracking-[0.06em]">guest</span>
                        </span>
                      ) : (
                        <span className="font-semibold">{p.name}</span>
                      )}
                    </td>
                    <td className="px-2 py-3 text-right text-[15px] font-bold">{p.wins}</td>
                    <td className="px-2 py-3 text-right">{p.best === null ? "–" : `${p.best} mv`}</td>
                    <td className="hidden px-2 py-3 text-right text-dim sm:table-cell">
                      {p.wins} · {p.losses} · {p.draws}
                    </td>
                    <td className="px-4 py-3 text-right">{pct(p.wins, p.played)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Link href="/" className="mt-8 inline-block rounded-lg border-2 border-black bg-[#ffd500] px-4 py-2.5 font-mono text-sm font-semibold text-[#1b1b1f] shadow-[0_3px_0_#000]">
          ← play a game
        </Link>
      </main>
    </>
  );
}
