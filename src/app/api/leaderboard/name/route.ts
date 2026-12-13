import { NextResponse, type NextRequest } from "next/server";
import { SaveError, renamePlayer, store } from "@/lib/leaderboard/store";

export const dynamic = "force-dynamic";

/** Names (or renames) this browser's player: `{ token, current, name }`. */
export async function POST(req: NextRequest) {
  const db = store();
  if (!db) return NextResponse.json({ error: "The leaderboard isn’t set up yet." }, { status: 503 });
  let body: { token?: unknown; current?: unknown; name?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request couldn’t be read." }, { status: 400 });
  }
  try {
    return NextResponse.json(await renamePlayer(db, body.token, body.current, body.name));
  } catch (e) {
    if (e instanceof SaveError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
