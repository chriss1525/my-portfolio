import { NextResponse, type NextRequest } from "next/server";
import { cleanName, nameKey, publicEntry, store } from "@/lib/leaderboard/store";

export const dynamic = "force-dynamic";

/** One player's row, rank and recent games: `?name=`. */
export async function GET(req: NextRequest) {
  const db = store();
  if (!db) return NextResponse.json({ error: "The leaderboard isn’t set up yet." }, { status: 503 });
  const name = cleanName(req.nextUrl.searchParams.get("name"));
  if (!name) return NextResponse.json({ error: "No such player." }, { status: 404 });
  const key = nameKey(name);
  const player = await db.getPlayer(key);
  if (!player) return NextResponse.json({ error: "No such player." }, { status: 404 });
  const [rank, games] = await Promise.all([db.rank(key), db.games(key, 20)]);
  return NextResponse.json({ player: publicEntry(player), rank, games });
}
