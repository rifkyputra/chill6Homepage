# lounge-proxy

Serves the worldkit Lounge at `https://chill6.space/lounge/`. Route `chill6.space/lounge*`: `/lounge` redirects to
`/lounge/`; `/lounge/*` loses the prefix and goes to sumo `127.0.0.1:3110` (HTTP and the `/ws` WebSocket) through the
Workers VPC service `chill6-lounge` (tunnel `lounge`). Other paths under the route (`/lounge.html`) pass through to the
site. sumo's `.env` must point `PUBLIC_WS_URL`, `PUBLIC_API_URL` and `ASSETS_BASE_URL` at `https://chill6.space/lounge`
(`worlds/lounge/deploy/deploy.sh` does this).

Deploy with the `cf` CLI where its Cloudflare login lives: `npm install && npx cf deploy`.
