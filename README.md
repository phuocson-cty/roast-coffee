# roast-coffee

An always-on coffee roast logger. A Raspberry Pi stays wired to the roaster and records every batch. You watch the curve and
press the buttons on a phone, tablet or laptop on the same network. No laptop has to sit beside the roaster, and a closed
browser or a lost Wi-Fi connection does not stop a batch.

**Tiếng Việt:** roast-coffee ghi lại từng mẻ rang trên một Raspberry Pi nối với máy rang; bạn xem và bấm trên điện thoại, máy
tính bảng hoặc laptop. Phần mềm chỉ đọc nhiệt độ, không điều khiển máy rang. Xem
[hướng dẫn sử dụng](docs/user-guide.vi.md).

**It only reads the roaster.** No code path writes to a roaster's controller: gas, air and drum stay with the person at the
machine. It is a logbook, not a safety system.

## What it does

- Reads the roaster once a second and keeps every batch in SQLite on the Pi.
- Shows bean temperature (BT), air temperature (ET), rate of rise and development time ratio, with a past batch as a reference curve.
- Records the marks of a batch: turning point, dry end, first and second crack, notes and the roasted weight.
- Exports each batch as CSV, JSON and a PNG chart, and can email the report.
- Backs the database up every night.
- Speaks Vietnamese and English.

## Supported roasters

| Profile | Roaster | Connection | Status |
|---|---|---|---|
| `bacco-bc30m1` | Bacco BC30M1 (Hanyoung Nux VX4 controllers) | Modbus RTU over a USB serial adapter | Temperature registers identified with the roaster cold |
| `simulator` | None: a made-up roast curve | — | For trying the software and for development |

To add your roaster, follow [docs/agents/configure-a-roaster.md](docs/agents/configure-a-roaster.md). It is written so that you,
or an AI coding agent working with you at the machine, can follow it step by step. A new profile or driver is very welcome as a
pull request.

## Try it on your own computer

You need [Node.js](https://nodejs.org) 24 or newer. No roaster and no Raspberry Pi: it starts with the simulator.

```bash
npm ci
npm run build
```

**If `npm ci` fails on `better-sqlite3`** (on Windows the error asks for Visual Studio and the "Desktop development with C++"
workload), run this instead. The packages ship ready-made binaries, so nothing needs to be compiled:

```bash
npm ci --ignore-scripts
```

On Linux or macOS, first run these in both terminals. The default paths there are the Pi's system folders, and these also keep
the page to your own computer:

```bash
export ROASTD_SOCKET=/tmp/roastd.sock ROAST_WEB_PIN_FILE=/tmp/roast-web-pin.json ROAST_WEB_HOST=127.0.0.1
```

Then start the recorder in one terminal and the web screen in another:

```bash
node apps/roastd/dist/cli.js run
```

```bash
node apps/roast-web/dist/cli.js
```

Open <http://127.0.0.1:8080>. The recorder keeps its settings in `~/.config/roastd`, its database in `~/.local/share/roastd`,
and writes exports and backups to `~/roast-logs` and `~/roast-backups`.

## Run it at the roaster

You need a Raspberry Pi with a 64-bit OS (developed on a Pi 4) and the USB serial adapter that reaches your roaster's
controllers. [docs/deploy.md](docs/deploy.md) sets the Pi up and deploys with `git push`.

The web screen is plain HTTP and has no login until you set one. Keep the Pi on your own network, never forward its port to the
internet, and read the part about PINs in the deploy guide.

Operator guides: [Tiếng Việt](docs/user-guide.vi.md) · [English](docs/user-guide.en.md).

## Development

`roastd` (the recorder) owns the roaster and the data. The web app and the `roastd` command line only send it commands and show
what it reports.

| Folder | What is in it |
|---|---|
| `apps/roastd` | The recorder and its command line |
| `apps/roast-web` | The web server between the browser and `roastd` |
| `apps/roast-web-ui` | The browser app |
| `packages/core` | Roast logic, with no input or output |
| `packages/drivers` | Roaster drivers and machine profiles: all roaster-specific code |
| `packages/protocol` | The messages between `roastd` and its clients |
| `packages/client` | The view model and button rules |
| `packages/export` | CSV, JSON and chart files |
| `packages/i18n` | The Vietnamese and English texts |

Before you open a pull request:

```bash
npx vitest run
npm run typecheck
```

[AGENTS.md](AGENTS.md) holds the rules for people and coding agents, [GLOSSARY.md](GLOSSARY.md) the words the project uses, and
[docs/adr/](docs/adr/) the decisions behind it.

## Licence

Copyright (C) 2026 Phuoc Son Agricultural Products Company Limited.

[GNU Affero General Public License, version 3](LICENSE). You may use, change and share this software. If you share a changed
version, or let others use one over a network, you must offer them its source under the same licence. It comes with no warranty.
