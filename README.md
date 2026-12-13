# ~/chriss

Christine Okoth's portfolio, played as a game of chess. Built with Next.js 16, TypeScript, Tailwind CSS and [chess.js](https://github.com/jhlywa/chess.js).

You play white in a real game of chess. Each kind of move unlocks a Lego brick with part of the story: a pawn move, a knight, a bishop, a capture, your queen, a check, and checkmate. Hint walks you through Légal's mate, a famous seven-move win; "show me everything" shows every brick on one page.

## Content

Everything comes from `src/data/`:

| File | What it holds |
|---|---|
| `profile.ts` | name, pitch, links, education, the pawn's path, story, fun facts |
| `projects.ts` | your own projects, client work, and the early archive |
| `experience.ts` | roles with dates |
| `skills.ts` | skills; each links to the projects whose `stack` uses it |
| `game.ts` | the bricks: what unlocks each, the lines they say, and Légal's mate |

The writing brick pulls the latest Medium and Substack posts from their RSS feeds, refreshed daily.

## Leaderboard

Finish a game and you can save it to `/leaderboard`. The server replays every move with chess.js, so only real, finished games count. Légal's mate from the hint doesn't count. The first save of a name claims it: this browser keeps a secret token, and later saves under that name need it. Most wins ranks first; between equal wins, the fastest checkmate does. Your own record and last 20 games show at the top of the page.

Scores live in Upstash Redis. To switch it on:

1. In your Vercel project, open **Storage** → **Create Database** → **Upstash for Redis** (free tier is plenty) and connect it to this project.
2. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` to the project. `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` work too.
3. Redeploy.

Without those variables, `npm run dev` keeps scores in memory so you can try it locally, and the live site says the leaderboard isn't switched on yet.

## Scripts

```bash
npm install
npm run dev     # http://localhost:3000
npm run build
npm run lint
```
