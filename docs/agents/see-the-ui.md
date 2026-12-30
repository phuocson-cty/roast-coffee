# See the screen while you change it

No roaster is needed: the demo roaster gives a full curve. On Linux or macOS, with Node 24 or newer:

```bash
npm ci --ignore-scripts && npm run build
node tools/ui-loop/run.mjs
```

It starts `roastd` and `roast-web` with their own temporary data, roasts one batch by pressing `Charge`, `FC` and `Drop` on a
phone-sized page, saves phone and tablet screenshots (the last line says where) and stops both programs. It takes about a
minute, and fails if the browser reports an error. Look at the screenshots; a run that ends well does not mean the screen looks right.

- Only `roastd` runs faster (`--speed`, 15 by default, at most 20). To check recorded times, use `--speed 1` (about 12 minutes).
- It needs Playwright with Chromium, which is not a dependency of this repository. Claude Code cloud sessions have it.
- In a Claude Code cloud session Node 24 may not be the default: `export PATH=/opt/node24/bin:$PATH`.
- To see an edit at once, run `roastd` and `roast-web` on port 8080 (README, "Try it on your computer") and
  `npm run dev -w @roast/roast-web-ui`, then open the address Vite prints.

Only the real machine can show: reading the controllers over USB, the deploy to the Pi, and how the screen feels to touch.
