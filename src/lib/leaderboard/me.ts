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
