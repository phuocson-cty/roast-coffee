# roast-coffee

An always-on coffee roast logger for a Raspberry Pi wired to a roaster by USB. `roastd` (a daemon) reads the roaster at 1 Hz,
records batches to SQLite and serves state over a Unix socket. Clients (the web app, the `roastd` CLI) send
commands and render what it broadcasts. Decisions: `docs/adr/`. Deploying to the Pi: `docs/deploy.md`.
Operator guides: `docs/user-guide.vi.md` (primary) and `docs/user-guide.en.md`; keep their quoted labels equal to the wording files in `packages/i18n/src/locales/`.

**Roaster access is read-only.** No code path may write to a roaster's controller.

**Adding a language** for the screen and the report emails: follow `docs/agents/add-a-language.md`.

**Configuring a roaster** (a new model, probing a port, identifying temperature registers, writing a driver): follow
`docs/agents/configure-a-roaster.md`.

**Changing the screen:** run it on the demo roaster and look at the screenshots: `docs/agents/see-the-ui.md`.

Layout: `packages/core` (pure roast logic), `packages/i18n` (the screen and email wording, one JSON file per language), `packages/protocol` (socket messages), `packages/drivers` (drivers + machine
profiles in `machines/`), `packages/export` (CSV, JSON and chart files of a batch), `packages/client` (view model, button order and flow rules, no React), `apps/roastd`
(daemon + CLI), `apps/roast-web` (web server and roastd bridge), `apps/roast-web-ui` (browser app). Roaster-specific code lives in
`packages/drivers` only.

Checks, from the repo root: `npx vitest run` (tests) and `npm run typecheck` (types: the packages and apps, the `test/`
folders and the web screen; `npx tsc -b` alone covers neither of the last two).

Branches: all development work lands on `development`. `main` is the stable line that runs on the roaster's Pi
(`git push pi main` deploys it), and receives `development` only once it is tested.

Specs, plans, research and roadmaps are private: keep them in `docs/private/` or `docs/superpowers/` (both git-ignored) and
do not commit them.
