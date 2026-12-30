// Runs the built app on the demo roaster, roasts one batch through the web screen and saves screenshots.
// Usage: node tools/ui-loop/run.mjs [--speed 15] [--port 8091] [--out DIR] [--locale vi]     See docs/agents/see-the-ui.md.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    speed: { type: 'string', default: '15' },
    port: { type: 'string', default: '8091' },
    out: { type: 'string', default: join(tmpdir(), 'roast-ui') },
    locale: { type: 'string', default: 'vi' },
  },
});
const speed = Number(values.speed);
if (!(speed >= 1 && speed <= 20)) throw new Error('--speed must be from 1 to 20');
const root = resolve(fileURLToPath(import.meta.url), '../../..');
const roastd = join(root, 'apps/roastd/dist/cli.js');
const web = join(root, 'apps/roast-web/dist/cli.js');
for (const f of [roastd, web, join(root, 'apps/roast-web-ui/dist/index.html')]) {
  if (!existsSync(f)) throw new Error(`${f} is missing: run npm run build first`);
}
// Not a dependency of this repository: the cloud container has it, elsewhere install it globally and set NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright');

const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'roast-ui-run-'));
const socket = join(dir, 's.sock');
const path = (name) => JSON.stringify(join(dir, name));
writeFileSync(
  join(dir, 'config.yaml'),
  `locale: ${values.locale}\npaths:\n  dataDir: ${path('data')}\n  logsDir: ${path('logs')}\n  backupsDir: ${path('backups')}\n`,
);
// A container has no time service; without this the screen warns that the clock is not synchronized.
writeFileSync(join(dir, 'timedatectl'), '#!/bin/sh\necho yes\n');
chmodSync(join(dir, 'timedatectl'), 0o755);
const env = {
  ...process.env,
  PATH: dir + delimiter + process.env.PATH,
  TZ: 'Asia/Ho_Chi_Minh',
  ROASTD_CONFIG: join(dir, 'config.yaml'),
  ROASTD_SOCKET: socket,
  ROAST_WEB_PIN_FILE: join(dir, 'pin.json'),
  ROAST_WEB_HOST: '127.0.0.1',
  ROAST_WEB_PORT: values.port,
  ROAST_WEB_PIN: '',
  ROAST_SPEED: String(speed),
};
const preload = pathToFileURL(fileURLToPath(new URL('speed.mjs', import.meta.url))).href;
const start = (args) => spawn(process.execPath, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });
const children = [start([...(speed === 1 ? [] : ['--import', preload]), roastd, 'run']), start([web])];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = `http://127.0.0.1:${values.port}/`;

let browser;
let failed = false;
try {
  for (let i = 0; ; i++) {
    if (children.some((c) => c.exitCode !== null)) throw new Error('roastd or roast-web stopped: see its message above');
    if (existsSync(socket) && (await fetch(url).then((r) => r.ok, () => false))) break;
    if (i === 40) throw new Error('the app did not start in 10 s');
    await sleep(250);
  }
  browser = await chromium.launch();
  const problems = [];
  const open = async (name, options) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, locale: values.locale, timezoneId: env.TZ, ...options });
    const page = await context.newPage();
    page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    await page.goto(url);
    await page.waitForSelector('.daystart', { timeout: 10_000 });
    if (name === 'tablet') await page.screenshot({ path: join(out, '0-day-start-tablet.png') });
    await page.locator('.daystart-go .btn').first().click(); // every batch by hand, as below
    await page.waitForSelector('[data-slot=start]', { timeout: 10_000 });
    return page;
  };
  const tablet = await open('tablet', { viewport: { width: 1180, height: 820 } });
  const phone = await open('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const shoot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });
  const both = (name) => Promise.all([shoot(tablet, `${name}-tablet`), shoot(phone, `${name}-phone`)]);

  await sleep(2500); // a Charge is held for the first 2 s
  await both('1-ready');
  await phone.click('[data-slot=start]');
  const charged = Date.now();
  const at = (sec) => sleep(Math.max(0, charged + (sec * 1000) / speed - Date.now()));
  await at(300);
  await both('2-drying');
  await at(570);
  await phone.click('[data-slot=fc]');
  await at(660);
  await both('3-development');
  await at(720);
  await phone.click('[data-slot=drop]');
  await sleep(600); // the confirming press counts only 0.4 s after the first
  await phone.click('[data-slot=drop]');
  await phone.waitForSelector('[data-slot=start]:not([aria-disabled])', { timeout: 10_000 });
  await sleep(1000);
  await both('4-dropped');
  await tablet.locator('nav.tabs .tab-btn').nth(1).click();
  await sleep(600);
  await shoot(tablet, '5-batches-tablet');
  console.log(`screenshots: ${out}`);
  if (problems.length > 0) throw new Error(`the browser reported errors:\n${problems.join('\n')}`);
} catch (e) {
  failed = true;
  console.error(e instanceof Error ? e.message : e);
} finally {
  await browser?.close();
  await Promise.all(children.map((c) => (c.exitCode !== null ? null : new Promise((r) => (c.once('exit', r), c.kill())))));
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
