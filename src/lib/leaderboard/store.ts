import { createHash, randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { Result, Verified } from "./verify";

/** A player's row on the leaderboard. */
export interface Entry {
  name: string;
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

interface Player extends Entry {
  tokenHash: string;
}

/** The storage the leaderboard needs: Upstash Redis in production, memory while developing. */
interface Backend {
  getPlayer(key: string): Promise<Player | null>;
  putPlayer(key: string, p: Player, score: number): Promise<void>;
  /** Adds the game to the player's history; false if this exact game was saved before. */
  addGame(key: string, hash: string, game: GameRecord): Promise<boolean>;
  games(key: string, limit: number): Promise<GameRecord[]>;
  top(limit: number): Promise<Player[]>;
  rank(key: string): Promise<number | null>;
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
  const RANK = "lb:rank";

  const parse = (h: Record<string, unknown> | null): Player | null =>
    h && h.name
      ? {
          name: String(h.name),
          tokenHash: String(h.tokenHash),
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
      tx.hset(P(key), { ...p, best: p.best ?? "" });
      tx.zadd(RANK, { score, member: key });
      await tx.exec();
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
  hits: Map<string, number>;
}

function memoryBackend(): Backend {
  const g = globalThis as unknown as { __leaderboard?: Mem };
  const m = (g.__leaderboard ??= { players: new Map(), scores: new Map(), games: new Map(), seen: new Set(), hits: new Map() });
  const ranked = () => [...m.scores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return {
    async getPlayer(key) {
      return m.players.get(key) ?? null;
    },
    async putPlayer(key, p, score) {
      m.players.set(key, { ...p });
      m.scores.set(key, score);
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

/** Names are 2–20 letters, digits, spaces, dots, dashes or underscores. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{N} ._-]{2,20}$/u.test(name) ? name : null;
}

/** Names are matched without case, so "Chriss" and "chriss" are the same player. */
export const nameKey = (name: string) => name.toLowerCase();

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Wins rank first; between equal wins, the faster best mate ranks higher. */
const score = (p: Entry) => p.wins * 1000 + (p.best === null ? 0 : 999 - Math.min(p.best, 998));

export const publicEntry = ({ name, wins, losses, draws, played, best, last }: Player): Entry => ({ name, wins, losses, draws, played, best, last });

export class SaveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * Saves a verified game under a name. The first save of a name claims it and returns a secret
 * token; later saves under that name need the token, so nobody else can add games to your row.
 */
export async function saveGame(db: Backend, name: string, token: string | undefined, moves: string[], game: Verified) {
  const key = nameKey(name);
  let player = await db.getPlayer(key);
  let issued: string | undefined;

  if (player) {
    if (!token || sha(token) !== player.tokenHash) {
      throw new SaveError("That name is taken. If it’s yours, save from the browser you first used it on, or pick another name.", 409);
    }
  } else {
    issued = randomBytes(24).toString("base64url");
    player = { name, tokenHash: sha(issued), wins: 0, losses: 0, draws: 0, played: 0, best: null, last: 0 };
  }

  const at = Date.now();
  const fresh = await db.addGame(key, sha(moves.join(" ")), { result: game.result, moves: game.moves, ending: game.ending, at });
  if (!fresh) throw new SaveError("You’ve already saved this game.", 409);

  player.played += 1;
  player.last = at;
  if (game.result === "win") {
    player.wins += 1;
    player.best = player.best === null ? game.moves : Math.min(player.best, game.moves);
  } else if (game.result === "loss") player.losses += 1;
  else player.draws += 1;

  await db.putPlayer(key, player, score(player));
  return { token: issued, player: publicEntry(player), rank: await db.rank(key) };
}
