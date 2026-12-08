# chill6 ulasan API

Cloudflare Worker + D1 behind `https://api.chill6.space`, used by `/ulasan` on chill6.space.

| Endpoint | |
|---|---|
| `GET /posts?before=<id>` | newest visible posts, 20 per page, `next` cursor |
| `POST /posts` | `{ place, body, lat?, lng? }` with header `X-Chill6-Device: <uuid>`; `lat`/`lng` is the optional map pin of the place (both or neither) |
| `GET /pins?q=&media=&tag=&since=` | every visible pinned post matching the timeline filters (`id, place, excerpt, lat, lng`), newest first, max 1000 |
| `POST /posts/:id/report` | one report per IP; hidden after 3 |
| `POST /media` | one photo (WebP/JPEG ≤10 MB) or MP4 video (≤95 MB, ≤120 s), already compressed by the browser; returns an id for `POST /posts { media: [...] }` (max 4) |
| `GET /media/:id` | the file from R2 bucket `chill6-ulasan-media`, only while its post is visible; supports Range |

Rules (in `src/index.ts`, `src/media.ts`): place 2–80 chars, body 10–2000 (line breaks kept), no phone numbers / e-mail / links,
5 posts and 30 uploads per IP per hour, real file type and MP4 duration checked server-side, unattached uploads deleted by a daily cron, CORS only for chill6.space and localhost:3001.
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
