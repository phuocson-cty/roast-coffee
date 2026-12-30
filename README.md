# roast-coffee: coffee roast logging from your phone, no laptop needed

**Add phone roast logging to the coffee roaster you already own.** roast-coffee is free, open-source roast logger software for
Raspberry Pi. A small Pi stays plugged into the roaster and records; your phone shows the live roast curve and rate of rise (RoR)
over Wi-Fi. Nothing to install on the phone: open a web address in the browser.

<p align="center">
<img src="docs/images/roast-screen.png" width="74%" alt="Coffee roast curve on a tablet: bean temperature, air temperature and rate of rise, watched over Wi-Fi">
<img src="docs/images/roast-phone.png" width="21%" alt="Coffee roast logging on a phone: live bean temperature, roast curve and buttons for first crack and drop">
</p>

*One roast, watched on a tablet and a phone at the same time. These are from the built-in demo roaster.*

## No laptop. No cable to your phone.

- **No laptop beside the roaster.** The Raspberry Pi does the recording. Only it is wired to the machine.
- **Your phone is enough.** A tablet or a computer works too, on the same Wi-Fi.
- **Nothing to install on it.** Type the Pi's address, or stick it on the roaster as a QR code and scan it.
- **The whole team sees the roast.** Up to 16 screens can follow the same curve live: the roaster, the owner, a trainee.
- **A locked or disconnected phone loses nothing.** The batch keeps recording on the Pi.

## Manage your roast profiles with a few taps

1. **Before:** pick Robusta, Arabica or Liberica, type the beans and the weight. The next batch remembers them.
2. **While roasting:** tap `Charge`, `FC` (first crack) and `Drop`. Turning point and dry end are marked for you.
3. **After:** enter the roasted weight, make a good batch your **reference curve** and roast the next one against it.

Every batch is saved and listed by day, ready to open again, download or email. No subscription and no cloud account: your
profiles stay on your own Pi, backed up every night. In Vietnamese or English.

It only *reads* temperatures and never controls gas, air or drum. Anyone on your Wi-Fi who opens the page can use its buttons
unless you set an app PIN ([how](docs/deploy.md#the-app-pin-roast_web_pin)).

## Show your customers how their coffee was roasted

Email a batch report to a café or a buyer. They see exactly how the coffee they drink, serve or sell was roasted.

<p align="center">
<img src="docs/images/report-email-phone.png" width="640" alt="Coffee roast profile report by email, read on a phone: drop temperature 207 °C, roast time, weight loss, roast curve and each stage of the roast">
</p>

*The report a customer receives, as it reads on a phone. From a demo roast.*

Each report shows:

- the **drop temperature** and the total roast time
- the **roast curve**, and the share of drying, Maillard and development
- the time and bean temperature of each mark: charge, turning point, dry end, first crack and drop
- green weight, roasted weight and weight loss
- your roastery's name, logo and contact, with the chart and the raw data (CSV) attached

After the drop, press `Email` and type your customer's address; for an older batch, open it in `Batches` and press `Send report`.
A manager's address can also receive every finished batch automatically. Notes you type during a roast are part of the report, so
write them as a customer may read them. Email needs an internet connection and is set up once in `Settings`
([how](docs/user-guide.en.md#emailing-a-report)).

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
roaster's panel. Run it on the Pi, or on a laptop that can reach the Pi over SSH (only for this one-time setup).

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

The web screen is plain HTTP. Keep it on your own network, not on the internet.

### 3. Roast

Open `http://raspberrypi.local:8080` on your phone (or use the Pi's IP address) and read the operator guide:
[Tiếng Việt](docs/user-guide.vi.md) · [English](docs/user-guide.en.md).

## Tiếng Việt: ghi mẻ rang cà phê bằng điện thoại, không cần laptop

**Thêm chức năng ghi mẻ rang trên điện thoại cho máy rang cà phê bạn đang có.** roast-coffee là phần mềm rang cà phê miễn phí,
mã nguồn mở. Một chiếc Raspberry Pi nhỏ cắm vào máy rang và ghi lại nhiệt độ; điện thoại xem đường rang trực tiếp qua Wi-Fi.

- **Không cần laptop** cạnh máy rang, **không cần cắm dây vào điện thoại**. Chỉ Pi nối dây với máy rang.
- **Điện thoại không phải cài gì:** mở địa chỉ trên trình duyệt, hoặc quét mã QR dán trên máy.
- **Nhiều người cùng xem** đường rang qua Wi-Fi, tối đa 16 màn hình.
- **Quản lý profile rang** dễ dàng: lưu mọi mẻ, chọn mẻ ngon làm đường tham chiếu cho mẻ sau.
- **Gửi báo cáo qua email cho khách hàng:** nhiệt độ xả, thời gian rang, đường rang và hao hụt, để quán cà phê biết rõ hạt mình
  đang pha và bán được rang thế nào.

Phần mềm chỉ đọc nhiệt độ, không điều khiển máy rang. Máy rang của bạn khác loại? Trợ lý lập trình AI có thể hướng dẫn bạn viết
file cấu hình. [Xem hướng dẫn sử dụng](docs/user-guide.vi.md).

Dự án mã nguồn mở của Công ty Phước Sơn. Chúng tôi cung cấp cà phê nhân Việt Nam ra thế giới:
[phuocson.net.vn](https://phuocson.net.vn).

## About Phuoc Son

roast-coffee is an open-source solution by **Phuoc Son Agricultural Products Company Limited**, from Lâm Đồng, Vietnam. We supply
Vietnamese green coffee beans to the world. Visit us at **[phuocson.net.vn](https://phuocson.net.vn)**.

## Contributing and licence

New roaster profiles, fixes and ideas are welcome. [AGENTS.md](AGENTS.md) explains how the code is laid out; before a pull
request, run `npx vitest run` and `npm run typecheck`.

The screen and the report emails are in English and Vietnamese. To add your language, follow
[docs/agents/add-a-language.md](docs/agents/add-a-language.md): one text file and two lines.

Copyright (C) 2026 Phuoc Son Agricultural Products Company Limited. Licensed under the
[GNU AGPL, version 3](LICENSE): you may use, change and share it, and if you share a changed version, or let others use one over
a network, you must share its source under the same licence. It comes with no warranty.

The optional voices of the spoken announcements were made with VieNeu-TTS (Vietnamese) and Kokoro-82M (English), both under
Apache 2.0; authors and links are in [`tools/voices/README.md`](tools/voices/README.md).
