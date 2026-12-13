import { createHash, randomBytes, randomInt } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { Result, Verified } from "./verify";

/** A player's row on the leaderboard. */
export interface Entry {
  name: string;
  /** Saved automatically under a "Guest 1234" name, until they pick one. Ranked like everyone else. */
  guest: boolean;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  /** Fewest moves to checkmate the bot; null until the first win. */
  best: number | null;
  /** When they last played, in ms. */
  last: number;
}

/** One saved game, for a player's own history. */
export interface GameRecord {
  result: Result;
  moves: number;
  ending: string;
  at: number;
}

export interface Stats {
  games: number;
  players: number;
}

interface Player extends Entry {
  tokenHash: string;
}

/** The storage the leaderboard needs: Upstash Redis in production, memory while developing. */
interface Backend {
  getPlayer(key: string): Promise<Player | null>;
  /** Saves a player; a null score keeps them off the public board. */
  putPlayer(key: string, p: Player, score: number | null): Promise<void>;
  /** Moves a player, with their games, to a new key. */
  move(from: string, to: string): Promise<void>;
  /** Which player a browser's token belongs to. */
  byToken(hash: string): Promise<string | null>;
  setToken(hash: string, key: string): Promise<void>;
  /** Adds the game to the player's history; false if this exact game was saved before. */
  addGame(key: string, hash: string, game: GameRecord): Promise<boolean>;
  games(key: string, limit: number): Promise<GameRecord[]>;
  top(limit: number): Promise<Player[]>;
  rank(key: string): Promise<number | null>;
  stats(): Promise<Stats | null>;
  bump(games: number, players: number): Promise<void>;
  setStats(s: Stats): Promise<void>;
  /** Counts a request from this address in the current hour and returns the count. */
  hit(ip: string): Promise<number>;
}

const HISTORY = 50;
/** Saves allowed from one address per hour. */
export const HOURLY_LIMIT = 40;

/* ---------------------------------------------------------------- Redis */

function redisBackend(redis: Redis): Backend {
  const P = (k: string) => `lb:player:${k}`;
  const G = (k: string) => `lb:games:${k}`;
  const S = (k: string) => `lb:seen:${k}`;
  const T = (h: string) => `lb:token:${h}`;
  const RANK = "lb:rank";
  const STATS = "lb:stats";

  const parse = (h: Record<string, unknown> | null): Player | null =>
    h && h.name
      ? {
          name: String(h.name),
          tokenHash: String(h.tokenHash),
          guest: h.guest === true || h.guest === "true" || h.guest === 1 || h.guest === "1",
          wins: Number(h.wins ?? 0),
          losses: Number(h.losses ?? 0),
          draws: Number(h.draws ?? 0),
          played: Number(h.played ?? 0),
          best: h.best === undefined || h.best === null || h.best === "" ? null : Number(h.best),
          last: Number(h.last ?? 0),
        }
      : null;

  return {
    async getPlayer(key) {
      return parse(await redis.hgetall(P(key)));
    },
    async putPlayer(key, p, score) {
      const tx = redis.multi();
      tx.hset(P(key), { ...p, guest: p.guest ? 1 : 0, best: p.best ?? "" });
      if (score === null) tx.zrem(RANK, key);
      else tx.zadd(RANK, { score, member: key });
      await tx.exec();
    },
    async move(from, to) {
      const [g, s] = await Promise.all([redis.exists(G(from)), redis.exists(S(from))]);
      const tx = redis.multi();
      tx.rename(P(from), P(to));
      if (g) tx.rename(G(from), G(to));
      if (s) tx.rename(S(from), S(to));
      tx.zrem(RANK, from);
      await tx.exec();
    },
    async byToken(hash) {
      return (await redis.get<string>(T(hash))) ?? null;
    },
    async setToken(hash, key) {
      await redis.set(T(hash), key);
    },
    async addGame(key, hash, game) {
      if ((await redis.sadd(S(key), hash)) === 0) return false;
      const tx = redis.multi();
      tx.lpush(G(key), JSON.stringify(game));
      tx.ltrim(G(key), 0, HISTORY - 1);
      await tx.exec();
      return true;
    },
    async games(key, limit) {
      const raw = await redis.lrange<GameRecord | string>(G(key), 0, limit - 1);
      return raw.map((g) => (typeof g === "string" ? JSON.parse(g) : g));
    },
    async top(limit) {
      const keys = await redis.zrange<string[]>(RANK, 0, limit - 1, { rev: true });
      if (!keys.length) return [];
      const tx = redis.pipeline();
      keys.forEach((k) => tx.hgetall(P(k)));
      const rows = (await tx.exec()) as (Record<string, unknown> | null)[];
      return rows.map(parse).filter((p): p is Player => p !== null);
    },
    async rank(key) {
      const r = await redis.zrevrank(RANK, key);
      return r === null ? null : r + 1;
    },
    async stats() {
      const h = await redis.hgetall<Record<string, unknown>>(STATS);
      return h && h.games !== undefined ? { games: Number(h.games), players: Number(h.players ?? 0) } : null;
    },
    async bump(games, players) {
      const tx = redis.multi();
      if (games) tx.hincrby(STATS, "games", games);
      if (players) tx.hincrby(STATS, "players", players);
      await tx.exec();
    },
    async setStats(s) {
      await redis.hset(STATS, { ...s });
    },
    async hit(ip) {
      const k = `lb:rl:${ip}:${Math.floor(Date.now() / 3_600_000)}`;
      const n = await redis.incr(k);
      if (n === 1) await redis.expire(k, 3600);
      return n;
    },
  };
}

/* --------------------------------------------------------------- Memory */

interface Mem {
  players: Map<string, Player>;
  scores: Map<string, number>;
  games: Map<string, GameRecord[]>;
  seen: Set<string>;
  tokens: Map<string, string>;
  stats: Stats | null;
  hits: Map<string, number>;
}

function memoryBackend(): Backend {
  const g = globalThis as unknown as { __leaderboard2?: Mem };
  const m = (g.__leaderboard2 ??= { players: new Map(), scores: new Map(), games: new Map(), seen: new Set(), tokens: new Map(), stats: null, hits: new Map() });
  const ranked = () => [...m.scores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return {
    async getPlayer(key) {
      return m.players.has(key) ? { ...m.players.get(key)! } : null;
    },
    async putPlayer(key, p, score) {
      m.players.set(key, { ...p });
      if (score === null) m.scores.delete(key);
      else m.scores.set(key, score);
    },
    async move(from, to) {
      m.players.set(to, m.players.get(from)!);
      m.players.delete(from);
      m.games.set(to, m.games.get(from) ?? []);
      m.games.delete(from);
      for (const s of [...m.seen]) if (s.startsWith(`${from}:`)) m.seen.add(`${to}:${s.slice(from.length + 1)}`);
      m.scores.delete(from);
    },
    async byToken(hash) {
      return m.tokens.get(hash) ?? null;
    },
    async setToken(hash, key) {
      m.tokens.set(hash, key);
    },
    async addGame(key, hash, game) {
      if (m.seen.has(`${key}:${hash}`)) return false;
      m.seen.add(`${key}:${hash}`);
      m.games.set(key, [game, ...(m.games.get(key) ?? [])].slice(0, HISTORY));
      return true;
    },
    async games(key, limit) {
      return (m.games.get(key) ?? []).slice(0, limit);
    },
    async top(limit) {
      return ranked().slice(0, limit).map((k) => m.players.get(k)!);
    },
    async rank(key) {
      const i = ranked().indexOf(key);
      return i < 0 ? null : i + 1;
    },
    async stats() {
      return m.stats;
    },
    async bump(games, players) {
      m.stats = { games: (m.stats?.games ?? 0) + games, players: (m.stats?.players ?? 0) + players };
    },
    async setStats(s) {
      m.stats = { ...s };
    },
    async hit(ip) {
      const k = `${ip}:${Math.floor(Date.now() / 3_600_000)}`;
      const n = (m.hits.get(k) ?? 0) + 1;
      m.hits.set(k, n);
      return n;
    },
  };
}

/* ---------------------------------------------------------------- Setup */

let backend: Backend | null | undefined;

/**
 * The leaderboard's storage, or null when it isn't set up. Production reads the Upstash Redis
 * credentials Vercel adds when you connect an Upstash database (either naming works); without
 * them, `npm run dev` keeps scores in memory so the leaderboard still works locally.
 */
export function store(): Backend | null {
  if (backend !== undefined) return backend;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  backend = url && token ? redisBackend(new Redis({ url, token })) : process.env.NODE_ENV === "production" ? null : memoryBackend();
  return backend;
}

/* ---------------------------------------------------------------- Rules */

/** Names are 2–20 letters, digits, spaces, dots, dashes or underscores, and can't pose as a guest. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (/^guest\b/i.test(name)) return null;
  return /^[\p{L}\p{N} ._-]{2,20}$/u.test(name) ? name : null;
}

/** Names are matched without case, so "Chriss" and "chriss" are the same player. */
export const nameKey = (name: string) => name.toLowerCase();

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Wins rank first; between equal wins, the faster best mate ranks higher. */
const score = (p: Entry) => p.wins * 1000 + (p.best === null ? 0 : 999 - Math.min(p.best, 998));

export const publicEntry = ({ name, guest, wins, losses, draws, played, best, last }: Player): Entry => ({ name, guest, wins, losses, draws, played, best, last });

export class SaveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * The player a browser's token belongs to. Players from before tokens were indexed are found by
 * the name the browser remembers, checked against the token, and indexed on the way.
 */
async function whose(db: Backend, token: unknown, name: unknown): Promise<{ key: string; player: Player } | null> {
  if (typeof token !== "string" || !token) return null;
  const hash = sha(token);
  let key = await db.byToken(hash);
  if (!key && typeof name === "string") {
    const k = nameKey(name);
    const p = await db.getPlayer(k);
    if (p && p.tokenHash === hash) {
      key = k;
      await db.setToken(hash, k);
    }
  }
  if (!key) return null;
  const player = await db.getPlayer(key);
  return player ? { key, player } : null;
}

/** The game counter, worked out from the board once if it has never been kept. */
export async function stats(db: Backend): Promise<Stats> {
  const s = await db.stats();
  if (s) return s;
  const all = await db.top(1000);
  const fresh = { games: all.reduce((n, p) => n + p.played, 0), players: all.length };
  await db.setStats(fresh);
  return fresh;
}

/**
 * Saves a verified game for the browser that played it. A browser with no player yet becomes a
 * guest ("Guest 4821"), on the board like anyone else until it picks a name; the secret token it
 * gets back is how it is known from then on.
 */
export async function saveGame(db: Backend, token: unknown, name: unknown, moves: string[], game: Verified) {
  await stats(db);
  const found = await whose(db, token, name);
  let key: string;
  let player: Player;
  let issued: string | undefined;
  let fresh = 0;

  if (found) {
    ({ key, player } = found);
  } else {
    issued = randomBytes(24).toString("base64url");
    key = `guest-${randomBytes(6).toString("hex")}`;
    player = { name: `Guest ${randomInt(1000, 10000)}`, guest: true, tokenHash: sha(issued), wins: 0, losses: 0, draws: 0, played: 0, best: null, last: 0 };
    fresh = 1;
  }

  const at = Date.now();
  if (!(await db.addGame(key, sha(moves.join(" ")), { result: game.result, moves: game.moves, ending: game.ending, at }))) {
    throw new SaveError("You’ve already saved this game.", 409);
  }

  player.played += 1;
  player.last = at;
  if (game.result === "win") {
    player.wins += 1;
    player.best = player.best === null ? game.moves : Math.min(player.best, game.moves);
  } else if (game.result === "loss") player.losses += 1;
  else player.draws += 1;

  await db.putPlayer(key, player, score(player));
  if (issued) await db.setToken(player.tokenHash, key);
  await db.bump(1, fresh);
  return { token: issued, player: publicEntry(player), rank: await db.rank(key) };
}

/** Gives a browser's player a name (or a new one), keeping every game they've played. */
export async function renamePlayer(db: Backend, token: unknown, current: unknown, raw: unknown) {
  const name = cleanName(raw);
  if (!name) throw new SaveError("Pick a name of 2 to 20 letters or numbers.", 400);
  const found = await whose(db, token, current);
  if (!found) throw new SaveError("Play a game first, then add your name.", 404);
  let { key } = found;
  const { player } = found;
  const next = nameKey(name);
  if (next !== key) {
    if (await db.getPlayer(next)) throw new SaveError("That name is taken. Pick another.", 409);
    await db.move(key, next);
    await db.setToken(player.tokenHash, next);
    key = next;
  }
  player.name = name;
  player.guest = false;
  await db.putPlayer(key, player, score(player));
  return { player: publicEntry(player), rank: await db.rank(key) };
}

/** A browser's own record: its row, rank and recent games. */
export async function mine(db: Backend, token: unknown, name: unknown) {
  const found = await whose(db, token, name);
  if (!found) return null;
  const [rank, games] = await Promise.all([db.rank(found.key), db.games(found.key, 20)]);
  return { player: publicEntry(found.player), rank, games };
}
