# Batman 11PM Brawl — Online Rooms Worker

Cloudflare Worker + SQLite-backed Durable Object (`BrawlRoom`) using the WebSocket Hibernation API (Free Plan compatible, `new_sqlite_classes`).

## Deploy (2 commands)

```bash
cd worker && npx wrangler login && npx wrangler deploy
```

## Connect `index.html`

Copy your deployed `*.workers.dev` URL (using `wss://`) and update `ONLINE_WS_BASE` near the top of `<script>` in `index.html`:

```js
const ONLINE_WS_BASE = 'wss://batman-11pm-rooms.<your-subdomain>.workers.dev';
```

For local testing (`npx wrangler dev`), pass `?ws=ws://127.0.0.1:8787` in the browser URL.
