# chill6 ulasan API

Cloudflare Worker + D1 behind `https://api.chill6.space`, used by `/ulasan` on chill6.space.

| Endpoint | |
|---|---|
| `GET /posts?before=<id>` | newest visible posts, 20 per page, `next` cursor |
| `POST /posts` | `{ place, body }` with header `X-Chill6-Device: <uuid>` |
| `POST /posts/:id/report` | one report per IP; hidden after 3 |

Rules (in `src/index.ts`): place 2–80 chars, body 10–500, no phone numbers / e-mail / links,
5 posts per IP per hour, CORS only for chill6.space and localhost:3001.
Device tokens and IPs are stored only as salted SHA-256 hashes (`HASH_SALT` Worker secret).

## Deploy (kyy-acer, cf OAuth profile)

```sh
npm install
npx cf d1 migrations apply 5442d7b0-ed35-406d-b795-686a5e4ba48f   # new files in migrations/
npx cf deploy
```

## Moderation

```sh
DB=5442d7b0-ed35-406d-b795-686a5e4ba48f
npx cf d1 query $DB --sql "SELECT id, place, body, reports, hidden FROM posts ORDER BY id DESC LIMIT 50"
npx cf d1 query $DB --sql "UPDATE posts SET hidden = 1 WHERE id = <id>"   # take down
npx cf d1 query $DB --sql "UPDATE posts SET hidden = 0 WHERE id = <id>"   # restore
```
