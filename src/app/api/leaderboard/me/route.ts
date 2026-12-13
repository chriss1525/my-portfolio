import { NextResponse, type NextRequest } from "next/server";
import { mine, store } from "@/lib/leaderboard/store";

export const dynamic = "force-dynamic";

/** This browser's own record, by its token: `{ token, name }`. Sent as a POST so the token stays out of URLs and logs. */
export async function POST(req: NextRequest) {
  const db = store();
  if (!db) return NextResponse.json({ error: "The leaderboard isn’t set up yet." }, { status: 503 });
  let body: { token?: unknown; name?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request couldn’t be read." }, { status: 400 });
  }
  const me = await mine(db, body.token, body.name);
  return me ? NextResponse.json(me) : NextResponse.json({ error: "No record yet." }, { status: 404 });
}
