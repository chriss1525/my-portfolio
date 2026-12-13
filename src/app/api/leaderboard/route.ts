import { NextResponse, type NextRequest } from "next/server";
import { HOURLY_LIMIT, SaveError, cleanName, publicEntry, saveGame, store } from "@/lib/leaderboard/store";
import { GameError, verifyGame } from "@/lib/leaderboard/verify";

export const dynamic = "force-dynamic";

const notSetUp = () => NextResponse.json({ error: "The leaderboard isn’t set up yet." }, { status: 503 });

/** The top players. */
export async function GET() {
  const db = store();
  if (!db) return notSetUp();
  const top = await db.top(50);
  return NextResponse.json({ top: top.map(publicEntry) });
}

/** Saves a finished game: `{ name, token?, moves }`, with moves as UCI strings from the start. */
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

  const name = cleanName(body.name);
  if (!name) return NextResponse.json({ error: "Pick a name of 2 to 20 letters or numbers." }, { status: 400 });

  try {
    const game = verifyGame(body.moves);
    const saved = await saveGame(db, name, typeof body.token === "string" ? body.token : undefined, body.moves as string[], game);
    return NextResponse.json({ ...saved, game });
  } catch (e) {
    if (e instanceof SaveError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof GameError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
