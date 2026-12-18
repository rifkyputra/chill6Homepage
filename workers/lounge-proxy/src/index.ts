// The Lounge lives at chill6.space/lounge/. worldkit serves from its root, so strip the prefix and
// forward everything (pages, assets, API and the /ws WebSocket) to it over Workers VPC.
const PREFIX = "/lounge";
const ORIGIN = "http://127.0.0.1:3110";

interface Env {
	LOUNGE: Fetcher;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		// The route is chill6.space/lounge*: anything else under that prefix (/lounge.html…) is the site's.
		if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) return fetch(request);
		// worldkit's page loads its files relative to itself, so it must be opened as a folder.
		if (url.pathname === PREFIX) return Response.redirect(`${url.origin}${PREFIX}/${url.search}`, 301);
		const path = url.pathname.slice(PREFIX.length);
		return env.LOUNGE.fetch(new Request(`${ORIGIN}${path}${url.search}`, request));
	},
} satisfies ExportedHandler<Env>;
