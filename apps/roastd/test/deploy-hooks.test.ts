import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { tempDir } from './helpers.js';

const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
const hook = fileURLToPath(new URL('../../../deploy/pre-receive', import.meta.url));

/** Runs the hook as git does, with a `roastd` on PATH that answers `status --json` with `answer`. */
function push(answer: string, ref = 'refs/heads/main') {
  const bin = tempDir('roastd-hook-');
  const fake = join(bin, 'roastd');
  writeFileSync(fake, `#!/usr/bin/env bash\ncat <<'JSON'\n${answer}\nJSON\n`);
  chmodSync(fake, 0o755);
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? process.env.Path ?? ''}` };
  return spawnSync(bash, [hook], { input: `1111111 2222222 ${ref}\n`, env, encoding: 'utf8' });
}

test.skipIf(!existsSync(bash)).each(['ROASTING', 'DEVELOPMENT'])('a push of main is refused while the roaster is %s', (state) => {
  const r = push(JSON.stringify({ state }));
  expect(r.status).toBe(1);
  expect(r.stdout + r.stderr).toContain('push again after Drop');
}, 30_000);

test.skipIf(!existsSync(bash))('a push goes through when idle, on a summary, and when roastd cannot be asked', () => {
  for (const answer of ['{"state":"IDLE"}', '{"state":"SUMMARY"}', 'not json']) expect(push(answer).status).toBe(0);
}, 60_000);

test.skipIf(!existsSync(bash))('another branch is accepted while roasting', () => {
  expect(push('{"state":"ROASTING"}', 'refs/heads/development').status).toBe(0);
}, 30_000);

const slashes = (path: string) => path.replaceAll('\\', '/');
const deploy = (name: string) => fileURLToPath(new URL(`../../../deploy/${name}`, import.meta.url));

/** A folder of stand-in commands, put in front of PATH. */
function stubs(scripts: Record<string, string>) {
  const bin = tempDir('roastd-bin-');
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return `${bin}${delimiter}${process.env.PATH ?? process.env.Path ?? ''}`;
}

test.skipIf(!existsSync(bash))('the hook asks roastd where it keeps its data, with the usual folder when it cannot say', () => {
  const ask = (roastd: string) =>
    spawnSync(bash, [deploy('roaster-data-dir')], { env: { ...process.env, HOME: '/home/pi', PATH: stubs({ roastd }) }, encoding: 'utf8' }).stdout.trim();
  expect(ask('[ "$1" = data-dir ] && echo /srv/roast')).toBe('/srv/roast');
  expect(ask('echo "unknown command" >&2; exit 1')).toBe('/home/pi/.local/share/roastd');
}, 30_000);

test.skipIf(!existsSync(bash))('a batch that starts while a push builds keeps the running version and puts the branch back', () => {
  const home = tempDir('roastd-home-');
  const base = tempDir('roastd-base-');
  const work = tempDir('roastd-work-');
  const repo = join(home, 'roaster_tools.git');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' }).trim();
  for (const dir of ['deploy', 'apps/roastd/dist', 'apps/roast-web/dist', 'apps/roast-web-ui/dist', 'packages/export', 'packages/drivers']) {
    mkdirSync(join(work, dir), { recursive: true });
    writeFileSync(join(work, dir, '.keep'), '');
  }
  copyFileSync(deploy('roaster-state'), join(work, 'deploy', 'roaster-state'));
  git('init', '-q', '-b', 'main', work);
  const commit = (message: string) => {
    git('-C', work, 'add', '-A');
    git('-C', work, 'commit', '-q', '--allow-empty', '-m', message);
    return git('-C', work, 'rev-parse', 'HEAD');
  };
  const old = commit('running');
  const next = commit('pushed');
  git('clone', '-q', '--bare', work, repo);
  git('--git-dir', repo, 'config', 'core.autocrlf', 'false');
  const path = stubs({
    // the build leaves what the hook then looks for
    npm: '[ "$1 $2" = "run build" ] && touch apps/roastd/dist/cli.js apps/roast-web/dist/cli.js apps/roast-web-ui/dist/index.html; exit 0',
    node: 'case "$*" in *"require("*) exit 0 ;; esac; exec "$REAL_NODE" "$@"',
    roastd: 'echo \'{"state":"ROASTING"}\'',
    sudo: 'exit 0', // never the real one, should the hook get further than it must
    systemctl: 'exit 0',
  });
  const r = spawnSync(bash, [deploy('post-receive')], {
    input: `${old} ${next} refs/heads/main\n`,
    env: { ...process.env, HOME: slashes(home), ROASTD_BASE: slashes(base), REAL_NODE: slashes(process.execPath), PATH: path },
    encoding: 'utf8',
  });
  expect(r.stdout + r.stderr).toContain('push again after Drop');
  expect(r.status).toBe(1);
  expect(git('--git-dir', repo, 'rev-parse', 'refs/heads/main')).toBe(old);
  expect(readdirSync(join(base, 'releases'))).toEqual([]);
  expect(existsSync(join(base, 'current'))).toBe(false);
}, 60_000);

test.skipIf(!existsSync(bash))('the services are installed to run as the user who set up the Pi', () => {
  const home = tempDir('roastd-home-');
  const base = tempDir('roastd-base-');
  const work = tempDir('roastd-work-');
  const repo = join(home, 'roaster_tools.git');
  const installed = join(tempDir('roastd-units-'), 'installed');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' }).trim();
  for (const dir of ['deploy', 'apps/roastd/dist', 'apps/roast-web/dist', 'apps/roast-web-ui/dist', 'packages/export', 'packages/drivers']) {
    mkdirSync(join(work, dir), { recursive: true });
    writeFileSync(join(work, dir, '.keep'), '');
  }
  for (const name of ['pre-receive', 'post-receive', 'roaster-state', 'roaster-data-dir', 'roastd.service', 'roast-web.service']) {
    copyFileSync(deploy(name), join(work, 'deploy', name));
  }
  git('init', '-q', '-b', 'main', work);
  git('-C', work, 'add', '-A');
  git('-C', work, 'commit', '-q', '-m', 'pushed');
  const next = git('-C', work, 'rev-parse', 'HEAD');
  git('clone', '-q', '--bare', work, repo);
  git('--git-dir', repo, 'config', 'core.autocrlf', 'false');
  const path = stubs({
    npm: '[ "$1 $2" = "run build" ] && touch apps/roastd/dist/cli.js apps/roast-web/dist/cli.js apps/roast-web-ui/dist/index.html; exit 0',
    node: 'case "$*" in *"require("*) exit 0 ;; esac; exec "$REAL_NODE" "$@"',
    roastd: 'echo \'{"state":"IDLE"}\'',
    // keeps what `sudo install -m 644 <unit> <path>` would have put in /etc; never runs the real sudo
    sudo: '[ "$1" = install ] && cat "$4" >> "$INSTALLED"; exit 0',
    systemctl: 'exit 0',
  });
  spawnSync(bash, [deploy('post-receive')], {
    input: `0000000000000000000000000000000000000000 ${next} refs/heads/main\n`,
    env: { ...process.env, HOME: slashes(home), ROASTD_BASE: slashes(base), INSTALLED: slashes(installed), REAL_NODE: slashes(process.execPath), PATH: path },
    encoding: 'utf8',
  });
  const me = execFileSync(bash, ['-c', 'id -un'], { encoding: 'utf8' }).trim();
  expect(readFileSync(installed, 'utf8').match(/^User=.*$/gm)).toEqual([`User=${me}`, `User=${me}`]);
}, 60_000);
