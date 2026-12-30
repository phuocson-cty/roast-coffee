// Preloaded into roastd by run.mjs: its clock runs ROAST_SPEED times faster, from 20 minutes ago, so a roast is not in the future.
const speed = Number(process.env.ROAST_SPEED || 1);
const wall = Date.now.bind(Date);
const mono = performance.now.bind(performance);
const timer = globalThis.setTimeout;
const wall0 = wall();
const mono0 = mono();
Date.now = () => Math.round(wall0 - 20 * 60_000 + (wall() - wall0) * speed);
Object.defineProperty(performance, 'now', { value: () => mono0 + (mono() - mono0) * speed, configurable: true });
// Rounded up: a delay cut short by 1 ms here would be `speed` ms early for roastd.
globalThis.setTimeout = (fn, ms, ...args) => timer(fn, Math.ceil((ms || 0) / speed) + 1, ...args);
