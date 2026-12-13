# roast-coffee: open-source coffee roast logger for Raspberry Pi

**See your roast curve live on your phone, keep every batch, and roast the next one the same way.** roast-coffee is free,
open-source roast logging software: a Raspberry Pi stays connected to your coffee roaster, and from any phone, tablet or laptop
on your Wi-Fi you follow the temperature and rate of rise (RoR) and mark first crack.

![roast-coffee web screen showing a live coffee roast curve with bean temperature, air temperature and rate of rise](docs/images/roast-screen.png)

*The roast screen, running the built-in demo roaster.*

## Why roasters like it

- **No laptop beside the roaster.** The Pi records. A closed browser or a dropped Wi-Fi connection does not stop a batch.
- **No subscription, no cloud account.** Your batches stay on your own Pi, backed up every night.
- **Every batch remembered.** Load a good roast as a reference curve and follow it.
- **Reports you can share.** Each batch exports as a chart image, CSV or JSON, and can be emailed.
- **Vietnamese and English.**
- **Safe for your machine.** It only *reads* temperatures. It never controls gas, air or drum.

## Works with many coffee roasters

Roasters differ mostly in how you read their temperatures. In roast-coffee that is a small configuration file, and an AI coding
agent can help you write it.

- **Your controllers speak Modbus RTU** (common on PID temperature controllers, over USB or RS485): you need only a
  configuration file. No programming.
- **They speak something else:** it takes a small driver, which the same guide covers.

Open this project in an AI coding agent such as Claude Code, Codex or Cursor, and say:

```text
Follow docs/agents/configure-a-roaster.md and help me connect my roaster.
Make and model: ...   Temperature controllers: ...
```

The agent works through it with you at the machine: it finds the port, reads the controllers, and checks the numbers against your
roaster's panel. Run it on the Pi, or on a laptop that can reach the Pi over SSH.

| Roaster | Status |
|---|---|
| Bacco BC30M1 (Hanyoung Nux VX4 controllers) | Ready-made profile. Registers identified with the roaster cold: check them against your panel |
| Demo roaster | Built in, no hardware needed |
| **Yours** | [Add it](docs/agents/configure-a-roaster.md) and send a pull request so other roasters can use it |

## Get started

### 1. Try it on your computer (no roaster needed)

Install [Node.js](https://nodejs.org) 24 or newer and [Git](https://git-scm.com), then:

```bash
git clone https://github.com/phuocson-cty/roast-coffee.git
cd roast-coffee
npm ci --ignore-scripts
npm run build
```

`--ignore-scripts` uses the ready-made binaries in the packages, so you do not need Visual Studio or other C++ build tools.

**On Linux or macOS only,** run this first in both terminals:

```bash
export ROASTD_SOCKET=/tmp/roastd.sock ROAST_WEB_PIN_FILE=/tmp/roast-web-pin.json ROAST_WEB_HOST=127.0.0.1
```

Start the recorder in one terminal and the web screen in another:

```bash
node apps/roastd/dist/cli.js run
```

```bash
node apps/roast-web/dist/cli.js
```

Open <http://127.0.0.1:8080> and start a batch.

### 2. Put it on your roaster

You need a Raspberry Pi with a 64-bit OS (we use a Pi 4) and a USB adapter that reaches your roaster's temperature controllers.
Follow the [setup guide](docs/deploy.md), then add your roaster as above.

The web screen is plain HTTP with no login until you set a PIN. Keep it on your own network, not on the internet.

### 3. Roast

Read the operator guide: [Tiếng Việt](docs/user-guide.vi.md) · [English](docs/user-guide.en.md).

## Tiếng Việt: phần mềm ghi mẻ rang cà phê, mã nguồn mở

roast-coffee là phần mềm rang cà phê miễn phí: một chiếc Raspberry Pi nối với máy rang cà phê, ghi nhiệt độ từng mẻ rang và vẽ
đường rang trực tiếp trên điện thoại, máy tính bảng hoặc laptop. Phần mềm chỉ đọc nhiệt độ, không điều khiển máy rang. Máy rang
của bạn khác loại? Chỉ cần một file cấu hình, và trợ lý lập trình AI có thể hướng dẫn bạn làm.
[Xem hướng dẫn sử dụng](docs/user-guide.vi.md).

Dự án mã nguồn mở của Công ty Phước Sơn. Chúng tôi cung cấp cà phê nhân Việt Nam ra thế giới:
[phuocson.net.vn](https://phuocson.net.vn).

## About Phuoc Son

roast-coffee is an open-source solution by **Phuoc Son Agricultural Products Company Limited**, from Lâm Đồng, Vietnam. We supply
Vietnamese green coffee beans to the world. Visit us at **[phuocson.net.vn](https://phuocson.net.vn)**.

## Contributing and licence

New roaster profiles, fixes and ideas are welcome. [AGENTS.md](AGENTS.md) explains how the code is laid out; before a pull
request, run `npx vitest run` and `npm run typecheck`.

Copyright (C) 2026 Phuoc Son Agricultural Products Company Limited. Licensed under the
[GNU AGPL, version 3](LICENSE): you may use, change and share it, and if you share a changed version, or let others use one over
a network, you must share its source under the same licence. It comes with no warranty.
