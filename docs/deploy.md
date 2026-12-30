# Deploying roastd to the Raspberry Pi

The Pi runs `roastd` as a systemd service. Code is developed on a laptop and deployed with `git push`.

Scripts are staged in the admin's home (`~/deploy-stage`), not in `/tmp`: other users can write to `/tmp`, and these scripts run
with sudo.

## One-time setup (a new Pi)

The Pi must run a 64-bit OS: `uname -m` must print `aarch64`. The deploy relies on the prebuilt better-sqlite3 binary for that
platform. On a 32-bit OS (`armv7l`) there is no prebuilt binary and nothing compiles it, so the hook's smoke check fails the
deploy with `BUILD FAILED` and the running release stays in place.

The commands below use `pi` as your login on the Pi: put your own user name there. The services run as that user.
That user needs `sudo` without a password: the deploy hook uses it with no terminal to type one into.

From the repo root on the laptop:

```bash
ssh pi@raspberrypi.local 'mkdir -p ~/deploy-stage'
scp deploy/bootstrap-pi.sh deploy/post-receive deploy/pre-receive deploy/roaster-state deploy/roastd.service pi@raspberrypi.local:deploy-stage/
ssh pi@raspberrypi.local 'bash ~/deploy-stage/bootstrap-pi.sh'
git remote add pi pi@raspberrypi.local:roaster_tools.git
git push pi main            # the first deploy builds into /opt/roastd and installs the systemd unit
```

`bootstrap-pi.sh` is safe to run again. It does the following:
- installs Node 24 (NodeSource), `build-essential` and `fonts-dejavu-core` (the PNG chart draws its text with DejaVu Sans);
- creates the `roastd` group;
- creates `/opt/roastd` (owned by the admin, mode 755), where the releases live;
- creates the bare repo `~/roaster_tools.git` with the deploy hook;
- writes `~/.config/roastd/config.yaml` (simulator) if it is missing;
- installs and enables `roastd.service` only when a build already exists in `/opt/roastd/current`. Otherwise it says so, and
  the first deploy installs the unit (the hook does that after a successful build).

## Upgrading an existing Pi to /opt

An existing Pi still has the old hook, which builds into `~/roastd`. **Pushing before step 2 takes the daemon down:** the old
hook installs the new unit, whose `ExecStart` in `/opt/roastd` does not exist yet, and the next push then fails because `/opt/roastd`
is missing. Keep this order.

1. Stage the new scripts (from the repo root on the laptop):
   ```bash
   ssh pi@raspberrypi.local 'mkdir -p ~/deploy-stage'
   scp deploy/bootstrap-pi.sh deploy/post-receive deploy/pre-receive deploy/roaster-state deploy/roastd.service pi@raspberrypi.local:deploy-stage/
   ```
2. Rerun bootstrap. It installs the new hook and creates `/opt/roastd`, and leaves the running unit alone:
   ```bash
   ssh pi@raspberrypi.local 'bash ~/deploy-stage/bootstrap-pi.sh'
   ```
3. Push, then confirm that the build succeeded and the daemon runs from `/opt`:
   ```bash
   git push pi main            # or: git push pi <branch>:main; the output must not end with BUILD FAILED
   ssh pi@raspberrypi.local 'readlink /opt/roastd/current; systemctl is-active roastd; roastd status'
   ssh pi@raspberrypi.local "tr '\\0' ' ' < /proc/\$(systemctl show -p MainPID --value roastd)/cmdline; echo"
   ```
   The last command must print a path under `/opt/roastd/current`. If a batch is roasting the push is refused: push again after Drop.
4. Remove the old releases: see "One-time cleanup of the old releases" below.

## Everyday deploy

```bash
git push pi main            # or: git push pi <branch>:main
```

While a batch is roasting the push is refused (`pre-receive`) and nothing changes: push again after Drop. A batch that starts
during the build keeps the running version too, and the branch is put back so that the next push builds again.

**Before deploying a version that changes the database**, back it up on the Pi: `ssh pi@raspberrypi.local 'roastd backup'`.
**After every deploy**, reload every open tab of the web screen on tablets and phones: an open tab keeps the old screen.

The `post-receive` hook then does the following:
1. unpacks the pushed commit into a new release folder, `/opt/roastd/releases/<time>-<sha>`;
2. runs `npm ci && npm run build` there (this also builds the web screen), makes `roastd` and `roast-web` executable,
   checks that the built web screen exists (`apps/roast-web-ui/dist/index.html`), and checks that better-sqlite3 loads
   (it opens an in-memory database) and that `@resvg/resvg-js` (the PNG renderer) and `nodemailer` load. A Pi that cannot load
   one of them fails the deploy here, with `BUILD FAILED`, instead of breaking exports or email later;
3. on success only, switches the `/opt/roastd/current` symlink to it and links `/usr/local/bin/roastd`;
4. updates the systemd units if they changed. **This also re-enables the service**: a push that changes `deploy/roastd.service` runs
   `systemctl enable roastd`, and one that changes `deploy/roast-web.service` runs `systemctl enable roast-web`, even if you disabled
   the service by hand;
5. keeps the last 3 releases;
6. restarts `roastd` (it waits for the batch to end when its state cannot be read, see below);
7. restarts `roast-web`. It keeps no batch data (only the Settings PIN file, see below), so it restarts at once even mid-roast: `roastd` keeps
   recording, and open browser tabs reconnect by themselves (and ask for the Settings PIN again, once; with an app PIN set, they go back to its login screen, see below).

### Before the first push of the web release (a Pi that is already set up)

**A Pi that already runs an older release must be prepared once, before the first push of the release that adds the web screen** (and exports and email). A push is
always run by the hook that is *already installed* on the Pi, and each deploy installs only the hook of the *next* push (the line `install -m 755 deploy/post-receive ...`
in the hook). The hook installed now is the one of the last release you pushed to `main`: it knows nothing about `roast-web`. Only `bootstrap-pi.sh` installs the new hook ahead of time. Do this, in order, from the repo root on the laptop, with the commit you are about to push checked out:

1. Stage the scripts of this release (`bootstrap-pi.sh` carries the new hook and the font; the hook installs `roast-web.service` from the release itself, so that file is not staged):
   ```bash
   ssh pi@raspberrypi.local 'mkdir -p ~/deploy-stage'
   scp deploy/bootstrap-pi.sh deploy/post-receive deploy/pre-receive deploy/roaster-state deploy/roastd.service pi@raspberrypi.local:deploy-stage/
   ```
2. Run bootstrap (safe to run again). It installs `fonts-dejavu-core` (the PNG chart needs it) and copies the staged `post-receive` into `~/roaster_tools.git/hooks/`:
   ```bash
   ssh pi@raspberrypi.local 'bash ~/deploy-stage/bootstrap-pi.sh'
   ```
3. Push:
   ```bash
   git push pi main            # or: git push pi <branch>:main
   ```
4. Check the push output: it must show `== updating roast-web systemd unit` and end with `== roast-web restarted` (and not `BUILD FAILED`). Then check the service:
   ```bash
   ssh pi@raspberrypi.local 'systemctl is-active roast-web; systemctl is-enabled roast-web; curl -s localhost:8080/api/health'
   ```
5. Open `http://raspberrypi.local:8080` and set the Settings PIN right away, together with the owner (whoever asks first sets it).

**If you skip steps 1 and 2:** the push still builds the release and switches `roastd` to it, but the old hook has no `roast-web` steps, so `roast-web` is neither installed nor
started (`systemctl status roast-web` says `Unit roast-web.service could not be found`, and nothing answers on port 8080), and `fonts-dejavu-core` is not installed, which the PNG chart needs for its text. **Recovery:** the push did install the new hook, so push once more with a new commit: `git commit --allow-empty -m "redeploy"` and `git push pi main` (pushing the same
commit again does nothing: `Everything up-to-date`, the hook does not run). Run step 2 as well so the font is installed. A brand-new Pi (the "One-time setup" above) already gets the new hook from its bootstrap, so none of this applies to it.

**A failed build changes nothing.** The running version and its files stay in place, and the push output ends with
`BUILD FAILED`.

**If `roastd` runs but cannot be asked its state, the restart waits.** The hook writes `~/.local/share/roastd/restart-pending`, and `roastd` exits by
itself once the batch is dropped or aborted. systemd then starts the new version.

## Web screen

`roast-web` is a second systemd service (`deploy/roast-web.service`: the user who set up the Pi, group `roastd`, starts after `roastd`). It serves
the browser app and bridges each browser tab to the `roastd` socket. The hook installs and enables it on the first deploy that runs a hook with the `roast-web` steps: on a Pi
that already runs an older release that is the *second* push, unless you prepare the Pi first (see "Before the first push of the web release" above, steps 1 to 5); a new Pi gets it on its first push. The screen cannot control the roaster (no gas, air or drum command reaches the machine), but its
buttons do write to the batch log.

**There is no login unless you turn one on, and there are two separate PINs.** The page is plain HTTP and listens on `0.0.0.0`, so anyone on the same network can
open it and use every button: start, mark, drop or abort a batch, write the Gas/Air log and notes, set a roasted weight, pick the reference batch and download any
batch. Two things sit behind PINs:

- **The Settings PIN** (set from the screen, 4 to 8 digits, below) guards viewing and changing the settings, Reset, the test e-mail and sending e-mail.
- **The app PIN** (`ROAST_WEB_PIN`, optional, off when unset, below) is a login in front of the whole app.

Keep the Pi on the roastery's own Wi-Fi, and do not forward port 8080 to the internet. The operator name is a label saved with the batch, not a login. The Settings tab
edits the language, the roastery, the roaster, the batch defaults and e-mail in `roastd`'s `config.yaml` (including the two turning-point
numbers), and can reset them (below). It touches no other key of that file.

Open it from a phone, tablet or laptop on the same network: **http://raspberrypi.local:8080**

| Variable | Default | What it does |
|---|---|---|
| `ROAST_WEB_HOST` | `0.0.0.0` (Linux), `127.0.0.1` (Windows) | Address to listen on |
| `ROAST_WEB_PORT` | `8080` | Port to listen on |
| `ROASTD_SOCKET` | `/run/roastd/roastd.sock` | The `roastd` socket (reading it needs group `roastd`) |
| `ROAST_WEB_STATIC` | `apps/roast-web-ui/dist` of the release | The built browser app |
| `ROAST_WEB_ALLOWED_HOSTS` | none | Extra host names the page may be opened by, comma-separated (for a router name or a DNS name of your own) |
| `ROAST_WEB_PIN_FILE` | `/var/lib/roast-web/pin.json` (Linux), `<home>/.roast-web/pin.json` (elsewhere) | Where the Settings PIN hash is stored |
| `ROAST_WEB_VOICES_DIR` | `voices` next to the PIN file | Where the downloaded voices are kept |
| `ROAST_WEB_VOICES_URL` | this project's GitHub release `voices-1` | Where voices are downloaded from; set it to use a copy on your own network |
| `ROAST_WEB_PIN` | none (no login) | The app PIN, 4 to 64 characters; see "The app PIN" below. Put it in `/etc/roast-web.env`, not in the unit |

The live screen (WebSocket) and the downloads below only accept a page opened by an IP address, `localhost`, a `*.local` name, the Pi's own host name or a name in
`ROAST_WEB_ALLOWED_HOSTS` (any other Host header gets `403`); this stops a web page on the internet from steering the roaster through a rebound DNS name.

The unit sets none of them, so the defaults apply. To change one, add an `Environment=` line with `sudo systemctl edit roast-web` (a
drop-in; the hook replaces the unit file itself, so do not edit that). The exception is `ROAST_WEB_PIN`, which is a secret: it goes in `/etc/roast-web.env` (below), which
the unit already reads (`EnvironmentFile=-/etc/roast-web.env`; the `-` means a missing file is fine, so nothing changes until you create it).

```bash
ssh pi@raspberrypi.local 'systemctl status roast-web'
ssh pi@raspberrypi.local 'journalctl -u roast-web -n 50'
ssh pi@raspberrypi.local 'curl -s localhost:8080/api/health'
```

If `roastd` is down, the page says so and retries by itself; `roast-web` stays up.

### Batch downloads

The screen's download buttons are plain links to read-only `GET` (or `HEAD`) routes. Each opens a short connection to `roastd`, reads the batch and closes it:

```
GET /api/batches/<id>/export.csv    the CSV, as a download (text/csv)
GET /api/batches/<id>/export.json   the batch as JSON (application/json)
GET /api/batches/<id>/export.png    the roast chart as a PNG (image/png)
```

The file name is `<id>.csv|json|png`. Answers other than `200`:

| Code | Meaning |
|---|---|
| `400` | The id has characters other than letters, digits, `.`, `_` and `-` (or is longer than 64) |
| `401` | The app PIN is on (`ROAST_WEB_PIN`, see "The app PIN") and the request has no valid session cookie |
| `403` | The Host header is not allowed (see above) |
| `404` | No such batch, or no such `/api/` route |
| `405` | Not a `GET` or `HEAD` |
| `409` | The batch is still roasting: export it after Drop or Abort |
| `502` | `roastd` is down or did not answer within 10 seconds |
| `503` | Two charts are already being drawn; try again in 2 seconds (`Retry-After`) |

**Without an app PIN, anyone who can reach the page can download any batch: the Settings PIN does not cover downloads.** With `ROAST_WEB_PIN` set (see "The app PIN" below) they need the login session instead. A batch holds temperatures, times, the lot name, notes and the operator
name, nothing secret, but keep it in mind. The chart uses the same PNG renderer as `roastd`'s e-mail (`@resvg/resvg-js`, already installed for it); `roast-web` now loads it
at start, so a Pi where that binding is missing will not start the web service (the deploy hook's check catches it first).

### The Settings PIN

Viewing or changing the settings, Reset, the test e-mail and sending e-mail all ask for a PIN, so a stray tap or a visitor on the Wi-Fi cannot change the roastery's
setup or send mail from its address.

- **What it guards.** `roast-web` refuses these `roastd` commands on a connection that has not entered the PIN, and never passes them on: `get_settings`, `list_machines`,
  `update_settings`, `reset_settings`, `test_email` and `email`. The server enforces it; it does not rely on the page. Reading the settings is gated too (they hold the
  roastery's address and contact, and which e-mail account is used), so a Settings tab that never loaded them shows only a locked note and the "This device" card. After an automatic re-lock (a PIN change in another tab, a change of operator, a `roastd` or `roast-web` restart) the form already on screen stays visible until the page is reloaded; the PIN is asked again at the next Save, test e-mail or Reset, or when the tab is opened again (a failed or cancelled PIN keeps the old form on screen). Lock now (or Sign out) hides it. Everything else (start,
  mark, drop, notes, weight, reference, the batch list, downloads) needs no Settings PIN (downloads need the app login when `ROAST_WEB_PIN` is set). One read is not gated: the live snapshot that every connected page receives still carries the e-mail default recipient address (`email.defaultTo`), so anyone who can open the page can see that one address.
- **First use.** Until a PIN exists, the first person who opens Settings, sends an e-mail or presses Set PIN is asked to choose one (4 to 8 digits, typed twice). Whoever
  asks first sets it, so choose it right after the deploy, together with the owner.
- **Storage.** Only a salted scrypt hash is stored, in `ROAST_WEB_PIN_FILE` (`/var/lib/roast-web/pin.json`, written with mode 0600). The unit has
  `StateDirectory=roast-web` with mode 0700, so systemd creates `/var/lib/roast-web` for the service user. A Pi that already runs `roast-web` gets it
  with the next deploy that carries the new unit file; the hook reloads systemd by itself.
- **When it is asked.** Once per browser connection: after a reload, a dropped connection, a change of the operator name on that device (it reconnects), a `roastd` restart
  (the link to `roastd` is cut, so the page reconnects) or a `roast-web` restart the page asks again.
- **Changing it.** Settings, "This device", Change PIN: the current PIN, then the new one twice (4 to 8 digits). A wrong current PIN counts as a failed try (see the lock-out).
  A successful change locks every other open tab at once (each asks for the new PIN); the tab that changed it stays unlocked. Lock now locks only that tab's connection.
- **Lock-out.** 5 wrong tries in a row lock the PIN for 30 seconds, for every browser at once. The count and the lock live in memory, so a restart clears them.
- **Forgotten PIN.** Stop the service, delete the file (the service user owns it, so no `sudo` for `rm`), start it again; the next person to ask sets a new PIN:

```bash
ssh -t pi@raspberrypi.local 'sudo systemctl stop roast-web && rm /var/lib/roast-web/pin.json && sudo systemctl start roast-web'
```

Reset setup (below) does not touch this PIN or its file.

### Which settings apply at once, and which need a restart

The Settings tab writes `config.yaml` (mode 0600, other keys of the file are kept as written) through the `roastd` command `update_settings`.

| Setting | Takes effect |
|---|---|
| Language, roastery (name, prefix, address, contact, logo), default batch weight, e-mail (server, port, secure, user, from, password, default recipient) | At once |
| Roaster profile, port, Dry End temperature, RoR window, turning-point rise, turning-point readings in a row | After `roastd` restarts |

When a save changes one of the second group, `roastd` writes the same `restart-pending` flag as a deploy (see "If a batch is roasting, the restart waits") and exits at its next
idle or summary tick, then systemd starts it with the new values. While a batch is `ROASTING` or `DEVELOPMENT` it waits until the batch is dropped or aborted. The Settings tab says so
under Save, and shows the saved values with a note that the running engine still uses the old ones. The restart cuts the link, so every open tab reconnects and asks for the Settings PIN again.

### Reset setup

Settings has a Reset card (the `roastd` command `reset_settings`), for starting the setup again from scratch. It removes the setup information from `config.yaml`, so the
built-in defaults apply again:

- **Cleared:** the language (back to Vietnamese), the roastery (name, prefix, address, contact and the logo setting; the logo file itself stays in the config folder), the roaster
  profile and port (back to the simulator), the batch defaults (15 kg, Dry End 150 °C, RoR window 30 s, turning-point rise 1.0 °C and 5 readings) and the e-mail settings with the saved password.
- **Kept:** every batch, sample, event and export, the logs, the reference curve, the operator names, the Settings PIN and its file, the look of each device, and every other key of
  `config.yaml` (`paths`, anything you added). `config.yaml` stays mode 0600.

Rules:

- **Refused while a roast is running** (`ROASTING` or `DEVELOPMENT`, error `cannot reset setup while a roast is running`); the file is left untouched. It works in `IDLE` and `SUMMARY`.
  Doing it twice changes nothing the second time.
- **The real roaster is not logged until it is set up again.** The machine goes back to the simulator (`roastd` restarts at its next idle tick when that changes the roaster or one of the batch thresholds Dry End, RoR window, turning-point rise or readings), so no
  batch from the real roaster is recorded until someone fills in the roastery and the roaster in Settings. Until then `setupComplete` is false and every tab of the web screen shows
  a banner, and `roastd status` says setup is not complete. There is no undo: the old values are not copied first.
- **Mail already queued** when the e-mail settings are cleared fails with `email is not set up` (it shows as a failed mail) instead of being sent.
- The PIN is enforced by `roast-web`, not by `roastd`: a process that talks to the `roastd` socket directly (group `roastd`) is not asked for it, as with every other command.
- The confirm dialog needs the word `RESET` typed (the screen's own word in each language) and says what is cleared and kept.

### The app PIN (`ROAST_WEB_PIN`)

An optional login in front of the whole web app, off by default. It is separate from the Settings PIN (with both on, a person types two PINs: one to open the app, one for Settings).

Set it in a file only root can read; the unit already has `EnvironmentFile=-/etc/roast-web.env`, so there is **no unit edit** (and the deploy hook, which replaces the unit file, does not undo it):

```bash
ssh -t pi@raspberrypi.local 'sudo touch /etc/roast-web.env && sudo chmod 600 /etc/roast-web.env && sudo nano /etc/roast-web.env'
```

The file holds one line (use your own PIN):

```
ROAST_WEB_PIN=roast-8-chars-or-more
```

Then restart the service and check it:

```bash
ssh -t pi@raspberrypi.local 'sudo systemctl restart roast-web'
ssh pi@raspberrypi.local 'curl -s localhost:8080/api/app-status'   # {"enabled":true,"locked":true}
```

To turn it off, delete the line (or the file) and restart.

- **Format.** 4 to 64 characters, letters allowed; use 8 or more. Unset or empty means no login. A value outside 4 to 64 stops the service at start (`journalctl -u roast-web` says
  `ROAST_WEB_PIN: must be 4 to 64 characters, or empty for no PIN`; the value is never printed, and systemd retries every few seconds and may give up after repeated failures; check `systemctl status roast-web`). Avoid quotes, backslashes and spaces: systemd reads the file by its own rules.
- **Never logged.** `roast-web` keeps only a SHA-256 hash of it in memory and compares in constant time. The plain value sits in `/etc/roast-web.env` (mode 600) and in the running service's environment (`/proc/<pid>/environ`, readable by the service user and root).
- **The session.** A correct PIN at the lock screen sets the cookie `roast_session`: random, 12 hours, `HttpOnly`, `SameSite=Strict`, and **not `Secure`**, because the Pi serves plain HTTP. Sessions
  live in memory (at most 64; the oldest goes first), so **a `roast-web` restart signs everyone out**; each tab shows the lock screen again. The 12 hours do not slide. Sign out is in Settings, "This device". A page that is already open keeps working until its connection drops: nothing cuts it at 12 hours, and Sign out does not close the connections that are already open, so another tab of the same browser stays live (and Settings-unlocked) after you sign out in one tab; closing the tab or restarting `roast-web` ends it.
- **What needs the cookie:** the live screen (`/ws`: with no or a wrong cookie the upgrade gets `401` and no data) and the downloads (`/api/batches/*` gets `401`).
  **What stays public:** `/api/health`, `/api/app-status` (`{"enabled":…,"locked":…}`), the login and logout routes, and the static page itself (the web app's files, which hold no batch data), so the lock screen can be drawn.
  Without an app PIN, anyone who can reach the page can download any batch.
- **Lock-out.** 5 wrong tries in a row lock the login for 30 seconds, **for every browser at once** (the answer is `429` with `Retry-After`). A wrong-PIN count and the lock live in memory.
- **A few request rules** (only matter if you script it): the login is a `POST` of `{"pin":"…"}` as `application/json` (other types get `415`), at most 1 KiB, from the same origin as the page.

### What the PINs do not do

**Read this before trusting them.**

- The page is plain HTTP, so both PINs and the session cookie travel unencrypted: anyone on the Wi-Fi who is looking can read them, and a stolen cookie works until it expires.
- A PIN is guessable from the Wi-Fi. A 4-digit PIN has 10,000 values; at 5 tries per 30 seconds that is about 8 hours on average and 17 at worst for either PIN (the Settings PIN is at most 8 digits;
  8 digits would take years). The lock-out is one counter for everyone, not per person, and it does not slow a patient guesser who stays under it.
- **The lock-out can be held on purpose.** Anyone on the network can keep new logins (app PIN) or Settings unlocking (Settings PIN) locked for everyone by entering 5 wrong PINs every 30 seconds. Sessions
  and connections that are already open keep working. A `roast-web` restart clears the count, but with an app PIN it also signs everybody out.
- With no app PIN, downloads and the live screen are open to everyone on the network, and the PINs guard only Settings and e-mail.
- Right after the PIN file is deleted (forgotten PIN), or on a Pi that never had one, whoever asks first chooses the Settings PIN.
- The PINs protect against accidents and casual use, not against a determined person on your network. For real protection keep the Wi-Fi private, use an app PIN of 8 or more characters (and 6 to 8 digits for the Settings PIN, which now guards Reset), and never forward port 8080 to the internet.

**Native binaries on the Pi.** The web build (Vite 8, which uses rolldown) needs platform-specific binaries. `npm ci` installs the one for
the machine it runs on, but only if `package-lock.json` lists the `linux-arm64` build; a lockfile written on Windows can omit it, and then
the build on the Pi fails with `BUILD FAILED`. Before a push, check from the repo root on the laptop; each line must print `1` or more:

```bash
grep -c 'node_modules/@rolldown/binding-linux-arm64-gnu"' package-lock.json
grep -c 'node_modules/@esbuild/linux-arm64"' package-lock.json
grep -c 'node_modules/lightningcss-linux-arm64-gnu"' package-lock.json
```

If one prints `0`, regenerate the lockfile so it carries the `linux-arm64` entries (npm's `--os`, `--cpu` and `--libc` install options), then commit
`package-lock.json`. The lockfile currently lists all three (checked 2026-12-10).

## Operators

Operators use the web screen at `http://<the Pi>:8080`; they have no login on the Pi. How to use it:
[`user-guide.vi.md`](user-guide.vi.md) (Vietnamese, primary) and [`user-guide.en.md`](user-guide.en.md) (English).
If `roast-web` is down the roast is still recorded, and the admin can press the buttons from an SSH session with `roastd ctl`.

### Removing the old `roast` login (once, on a Pi set up before 2026-12-11)

The terminal screen and its `roast` account are gone (`docs/adr/0001-web-is-the-only-screen.md`). On a Pi that still has them,
as the admin, keeping this SSH session open until a second one has logged in:

```bash
sudo rm -f /etc/ssh/sshd_config.d/50-roast.conf && sudo sshd -t && sudo systemctl reload ssh
for n in wayvnc lightdm vncserver; do
  f=/etc/pam.d/$n; bak=/etc/pam.d/.$n.bak-roast
  [ -f "$f" ] || continue
  sudo sed -i '/^auth requisite pam_succeed_if\.so user != roast quiet$/d' "$f"
  sudo cmp -s "$f" "$bak" && sudo rm "$bak"   # a file that differs for another reason keeps its backup
done
sudo userdel -r roast
sudo rm -f /usr/local/bin/roast-login /usr/local/bin/roast-coffee /roast-coffee
sudo sed -i '\|^/usr/local/bin/roast-login$|d' /etc/shells
```

### One-time cleanup of the old releases

Before this change the releases lived in `~/roastd` of the admin. After the first successful deploy to `/opt/roastd`, and once
`roastd` is running from there, the owner removes the old folder by hand. No script does it.

```bash
# 1. the running daemon must show /opt/roastd/current in its command line (a restart deferred by a batch has not happened yet)
tr '\0' ' ' < /proc/$(systemctl show -p MainPID --value roastd)/cmdline; echo
# 2. only then:
rm -rf ~/roastd/releases ~/roastd/current && rmdir ~/roastd
```

`rmdir` fails if anything else is left in `~/roastd`, which is the intent.

## Selecting the real roaster

A new Pi records the simulator. To record the roaster, plug its USB adapter into the Pi, then in the web screen:

1. Open **Settings** (it asks for the Settings PIN) and find the **Roaster** card.
2. **Roaster**: choose `Bacco BC30M1 · Bacco`.
3. **Port**: choose the `usb-1a86…` entry, `/dev/serial/by-id/usb-1a86_USB_Serial-if00-port0`. Do not type `/dev/ttyUSB0`: a reboot can
   renumber the `ttyUSB` ports, while the by-id link keeps its name.
4. **Save**. `roastd` restarts at the next idle moment (see "Which settings apply at once, and which need a restart"). After that
   `roastd status` shows `device  ok  bacco-bc30m1 @ /dev/serial/by-id/…`.

**Warnings at start.** A broken file in `~/.local/share/roastd/machines` or `~/.local/share/roastd/controllers` is skipped, and `roastd` still
starts. It also starts when the selected roaster cannot be loaded (`machine profile "<id>" cannot be loaded`): it then reads nothing, the status
is `disconnected` until the file is fixed and `roastd` restarted, or another roaster is chosen in Settings. The web screen shows these warnings,
and any unknown key of `config.yaml`, in the **Configuration warning** banner; `journalctl -u roastd` has them too.

## Checking on it

```bash
ssh pi@raspberrypi.local 'roastd status'
ssh pi@raspberrypi.local 'roastd watch'          # Ctrl-C to stop
ssh pi@raspberrypi.local 'journalctl -u roastd -n 50'
```

## Exports, email and backups

`roastd` writes everything below as the service user, the one who set up the Pi (`User=` in the installed `roastd.service`), in that user's home:

| What | Where |
|---|---|
| The database (SQLite, WAL) | `~/.local/share/roastd/roast.db`, with `roast.db-wal` and `roast.db-shm` beside it |
| Exports, written at every Drop | `~/roast-logs/<batchId>.csv`, `.json` and `.png` |
| Nightly backups | `~/roast-backups/roast-YYYYMMDD.db`, the newest 14 are kept |

The backup runs once per local day, at or after 03:00, and only when the Pi's clock is synced (so no file is ever named for 1970).
The folders can be changed in `~/.config/roastd/config.yaml` (`paths.logsDir`, `paths.backupsDir`).

**Copy them off the Pi** (from the laptop):

```bash
scp -r pi@raspberrypi.local:roast-backups .
scp -r pi@raspberrypi.local:roast-logs .
```

**Commands** (on the Pi, as the service user; `roastd` is the symlink the deploy hook puts in `/usr/local/bin`, which runs
`/opt/roastd/current/apps/roastd/dist/cli.js`):

```bash
roastd export PS-20261207-01     # write that dropped batch's csv, json and png again (for example after ~/roast-logs was missing)
roastd backup                    # back the database up now, to ~/roast-backups/roast-YYYYMMDD.db
```

Both open the database read-only, so they are safe while `roastd` runs.

**Restore a backup.**
Never restore while a batch is roasting: check `roastd status` first.
Run every step as the service user. Use `sudo` only for `systemctl`. Do not run the copy or
`roastd backup` as root or with `sudo`: a root-owned `roast.db-wal` or `roast.db-shm` would stop the daemon from opening the database.

```bash
sudo systemctl stop roastd
cp ~/.local/share/roastd/roast.db ~/roast.db.before-restore   # keep the current database, in case the restore is wrong
cp ~/roast-backups/roast-YYYYMMDD.db ~/.local/share/roastd/roast.db
rm -f ~/.local/share/roastd/roast.db-wal ~/.local/share/roastd/roast.db-shm
sudo systemctl start roastd
roastd status                    # the state must show IDLE
```

The `-wal` and `-shm` files belong to the old database: leaving them beside the restored file would mix old pages into it.

A restore replaces the whole database, **including the mail queue**: mails queued after the backup was made are gone, and mails that were still waiting when the backup was made, but have been sent since, will be sent again.

**Email** is set up in the Settings tab of the web screen (see the user guides). The SMTP password is a Gmail app password, never the normal Gmail
password. A mail that cannot be sent (no Internet) waits in the database and is retried for 24 hours; the journal
(`journalctl -u roastd`) shows the errors, with the password removed.
`smtp.from` in `config.yaml` must be one plain address. If it holds a display name such as `Phuoc Son <a@b.co>`, roastd still starts and logs
`config warning: smtp.from is not a bare email address; email is off until it is fixed in the web Settings tab`; email stays off until it is fixed there.

## Driving a batch from the command line

```bash
roastd ctl start [--lot "Cau Dat"] [--weight 15]
roastd ctl mark tp|dry|fc|sc
roastd ctl gas --gas 60 --air 3
roastd ctl note "vàng đều"
roastd ctl drop                # or: roastd ctl abort
roastd ctl weight PS-20261207-01 12.9
roastd ctl list
```

## Notes

- npm on the Pi warns that `better-sqlite3` and `esbuild` install scripts are not approved. That is harmless: `better-sqlite3`
  ships a prebuilt `linux-arm64` binary, and `esbuild` is only used by the dev tools.
- Releases live in `/opt/roastd/releases`, outside the admin's home.
- Data lives in `~/.local/share/roastd/roast.db` (SQLite, WAL). The config is `~/.config/roastd/config.yaml`. Exports and backups: see "Exports, email and backups".
