import { NextResponse, type NextRequest } from "next/server";
import { HOURLY_LIMIT, SaveError, publicEntry, saveGame, stats, store } from "@/lib/leaderboard/store";
import { GameError, verifyGame } from "@/lib/leaderboard/verify";

export const dynamic = "force-dynamic";

const notSetUp = () => NextResponse.json({ error: "The leaderboard isn’t set up yet." }, { status: 503 });

/** The top players, and how many games have been played. */
export async function GET() {
  const db = store();
  if (!db) return notSetUp();
  const [top, counts] = await Promise.all([db.top(50), stats(db)]);
  return NextResponse.json({ top: top.map(publicEntry), stats: counts });
}

/**
 * Saves a finished game, automatically: `{ token?, name?, moves }`, with moves as UCI strings
 * from the start. A browser without a token becomes a guest and gets one back.
 */
export async function POST(req: NextRequest) {
  const db = store();
  if (!db) return notSetUp();

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if ((await db.hit(ip)) > HOURLY_LIMIT) {
    return NextResponse.json({ error: "That’s a lot of games. Take a breather and save again in an hour." }, { status: 429 });
  }

  let body: { name?: unknown; token?: unknown; moves?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request couldn’t be read." }, { status: 400 });
  }

  try {
    const game = verifyGame(body.moves);
    const saved = await saveGame(db, body.token, body.name, body.moves as string[], game);
    return NextResponse.json({ ...saved, game });
  } catch (e) {
    if (e instanceof SaveError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof GameError) return NextResponse.json({ error: e.message, skipped: true }, { status: 400 });
    throw e;
  }
}
