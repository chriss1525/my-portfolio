/** Who you are on the leaderboard, remembered in this browser. */
export interface Me {
  name: string;
  token: string;
}

const KEY = "chriss.leaderboard.me";

export function loadMe(): Me | null {
  try {
    const me = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return me && typeof me.name === "string" && typeof me.token === "string" ? me : null;
  } catch {
    return null;
  }
}

export function saveMe(me: Me) {
  try {
    localStorage.setItem(KEY, JSON.stringify(me));
  } catch {
    // Private browsing: the save still worked, the name just won't be remembered.
  }
}

/** This browser's own record from the server, or null if it hasn't played (or can't be reached). */
export async function fetchMine<T>(): Promise<T | null> {
  const me = loadMe();
  if (!me) return null;
  try {
    const res = await fetch("/api/leaderboard/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(me) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Gives this browser's player a name, keeping their games. Throws with a message for the player. */
export async function rename(name: string) {
  const me = loadMe();
  const res = await fetch("/api/leaderboard/name", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: me?.token, current: me?.name, name }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Couldn’t save that name.");
  if (me) saveMe({ name: data.player.name, token: me.token });
  return data as { player: { name: string; guest: boolean; wins: number; losses: number; draws: number; best: number | null }; rank: number | null };
}
