# Developer & Operations Runbook

## Local Development
- Open `index.html` directly, or serve locally from the repository root:
  ```sh
  npx serve .
  ```
- Test against a local WebSocket relay / `wrangler dev`:
  - Run `cd worker && npx wrangler dev`
  - Open `http://localhost:<PORT>/?ws=ws://127.0.0.1:8787`

## Static Verification
Run syntax and invariant checks on `index.html`, `sw.js`, and `worker/src/index.js`:
```powershell
node -e "
const fs = require('fs'), { execSync } = require('child_process');
const html = fs.readFileSync('index.html', 'utf8');
const scripts = [];
html.replace(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi, (_, c) => { if (c.trim()) scripts.push(c); });
fs.writeFileSync('tmp_idx.js', scripts.join('\n;\n'));
execSync('node --check tmp_idx.js'); fs.unlinkSync('tmp_idx.js');
execSync('node --check sw.js');
fs.copyFileSync('worker/src/index.js', 'tmp_w.mjs');
execSync('node --check tmp_w.mjs'); fs.unlinkSync('tmp_w.mjs');
const urls = (html.match(/https?:\/\/[^\s\"'<>)]+/gi) || []).filter(u => !u.startsWith('http://www.w3.org/'));
console.log('externalHttpUrls:', urls.length);
"
```

## Merge & Production Deploy Checklist (PR #22)
1. Merge **PR #22** (`agy/09-verify-and-4p`) into `main`.
   - GitHub Pages auto-updates ~1 minute after merge.
2. Deploy the updated Cloudflare Worker (required for 2–4P rooms, `inMatch` guard, host-only `match_end`, `HOST_EVENT_KINDS`, rate cap, and lobby host promotion):
   ```sh
   cd worker
   npx wrangler deploy
   ```
3. Smoke-test live:
   - Open `https://mido191020.github.io/batman-11pm-brawl/` on PC + phone.
   - Verify Online 2–4P room creation, Guest jump arc smoothness, `#hudPingPill` color, `#cdOverlay` cooldown sync, and lobby disconnect promotion.
   - Verify mid-match Host disconnect returns Guests cleanly to lobby.

## Notes & Troubleshooting
- **`worker/.wrangler/` untracked directory**: Local Wrangler cache — keep untracked and never commit.
- **Headless Chrome multi-tab throttling**: Chromium throttles `requestAnimationFrame` on background tabs even with throttling flags. Always use **separate isolated contexts/processes** when running automated Host + Guest E2E tests.
