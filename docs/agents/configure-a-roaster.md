# Configuring a roaster model

You are helping someone connect their coffee roaster to roast-coffee. The deliverable is a **machine profile** that `roastd` can
use to read Bean Temperature (BT) and Environmental Temperature (ET) at 1 Hz. If no existing driver can speak the roaster's
protocol, the deliverable is a new **driver** as well.

You cannot see or touch the roaster. The person at the machine, the **operator**, is your eyes and hands. Plan every step
around what they can see, read out and do.

## Principles

**Read-only, always.** The software only ever *reads* from a roaster's controller. Use read commands only: for Modbus that
means function codes 3 (holding registers) and 4 (input registers). The profile schema rejects anything else. Never send a
write of any kind (Modbus 5, 6, 15 or 16, vendor "set" commands, raw bytes you do not understand). The roaster burns gas or
draws kilowatts next to a person. A stray write can change a setpoint, a burner output or a safety limit.

**The panel is ground truth.** A register or field counts as BT or ET only when its live value tracks the roaster's own
display while the temperature is changing, as confirmed by the operator. A value that merely looks like a temperature is a
*candidate*, not a channel. Documentation, forum posts and register maps are leads to test, not proof.

**Configuration before code.** Common controllers (Modbus RTU over USB-serial or RS485) need only a YAML profile. Write a driver only
when no existing driver kind can read the roaster. Check which kinds exist in `KINDS` in
`packages/drivers/src/registry.ts`. Never adapt the core to a roaster. `packages/core`, `packages/protocol` and `apps/roastd` stay
roaster-agnostic. A new driver touches `packages/drivers` only.

**Roaster settings belong to the operator.** Some controllers need communication switched on or a slave address set from
their front panel. That is the operator's call, made from the roaster's manual. Your part is to say what the manual suggests
and why.

**Leave evidence.** Whoever maintains the profile later needs to know how each channel was identified. Record it in the profile's header
comment: date, controller model or firmware if known, port settings, and the panel-versus-reading matches you observed.

## Workflow

Work through the steps in order. Each ends on a completion criterion. Move on only when it holds.

### 1. Gather what is already known

Ask the operator for:
- the roaster make and model;
- the controller or PID brand printed on the panel;
- how the cable connects (USB socket on the roaster, USB-serial adapter, RS485 terminals);
- any manual, register map, or vendor contact.

Search the repo first: an existing profile in `packages/drivers/machines/` may already fit, and so may a sibling model from the same
manufacturer. Artisan's device list is a good lead for protocols and parameters. Its code is GPL, so learn from it rather than
copying it.

*Done when* you know the make, model and connection type, and you have either a register map or a firm "none available".

### 2. Find the port

With the roaster powered and its cable in the Pi:
- list `/dev/ttyUSB*` and `/dev/ttyACM*`;
- read `dmesg` (the last lines after plugging in);
- get the USB vendor and product ids (`udevadm info -q property -n <port>` or `lsusb`).

Ask the operator to unplug and replug the cable to confirm which device is the roaster.

*Done when* you have the device path and its `vid:pid`, and the device disappears on unplug and returns on replug.

### 3. Free the port

Only one program can hold a serial port. Run `roastd status`.
- If a batch is roasting, wait until it ends.
- Otherwise run `sudo systemctl stop roastd` for the duration of discovery.

Check that the user is in the `dialout` group (`groups`).

*Done when* the port opens without "busy" or "permission denied" errors.

### 4. Discover the protocol

Prefer `roastd probe` when `roastd --help` lists it. It scans port settings and Modbus addresses with read-only requests.
Otherwise work up from passive to active:

1. **Listen.** Open the port at common bauds (9600, 19200, 38400, 57600, 115200) and record anything the controller sends
   unprompted. Some controllers stream readings as text.
2. **Ask, read-only.** For Modbus RTU, try those bauds with 8N1, 8E1 and 8N2, and slave ids 1–10. Read FC3/FC4 register blocks
   (0–200 to start). Look for registers whose values, raw or scaled ×0.1 or ×0.01, fall in a plausible 0–300 °C band.

Use small, slow requests (one block, then a pause). A controller that stops answering needs a rest, not more traffic.

*Done when* you have a working set of port settings and a short list of candidate registers or fields that change over time.

### 5. Identify the channels with the operator

Run this while the roaster heats or cools: preheating is ideal, and a live roast is fine because everything is read-only.
1. Print the candidates once per second.
2. Ask the operator to read out the panel's BT and ET at the same moments.
3. Settle each channel's register, scale and signedness from the matches.
4. Repeat for any extra channel the operator wants (for example a second probe or a burner percentage), kept under `extra`.

*Done when* BT and ET each match the panel within about 1 °C at two or more moments at least 20 °C apart, and the operator
agrees with the match.

### 6. Write the profile

Create `packages/drivers/machines/<manufacturer>-<model>.yaml`, all lowercase with dashes. The schema is `machineProfileSchema`
in `packages/drivers/src/profile.ts`, which is the source of truth for fields and limits.

A channel is one temperature: a `slave` id and **either** a controller type **or** its own registers, never both. A controller
type is a register map in `packages/drivers/controllers/<id>.yaml` (see `controllers.ts` for its fields). With a known one, a
Modbus profile looks like this:

```yaml
# Acme R15 — controllers: two Hanyoung Nux VX4
# Identified 2026-12-07: 9600 8N1. BT = slave 1 (panel 151.0/151.2, 187.4/187.3), ET = slave 2 (panel 203/203.1, 226/225.8).
id: acme-r15
name: Acme R15
manufacturer: Acme
driver: modbus-rtu
usb: { vid: "1a86", pid: "7523" }
serial: { baudRate: 9600, parity: none, dataBits: 8, stopBits: 1 }
channels:
  - { name: BT, controller: hanyoung-nux-vx, slave: 1 }
  - { name: ET, controller: hanyoung-nux-vx, slave: 2 }
```

Without one, each channel names its register itself:

```yaml
channels:
  - { name: BT, slave: 1, functionCode: 3, register: 40, scale: 0.1, range: [0, 300] }
  - { name: ET, slave: 1, functionCode: 3, register: 41, scale: 0.1 }
```

`type` defaults to `int16` (`uint16`, `int32`, `uint32` and `float32` also work, with `wordOrder` for the 32-bit ones) and
`scale` to 1. A Modbus profile needs `serial` and a channel named `BT`. `chart: false` shows a channel as a card only.

*Done when* `npx vitest run packages/drivers` passes and `loadProfiles` returns your profile without errors (and, for a new
controller type, `loadControllers` returns it).

### 7. Write a driver (only when no driver kind fits)

Implement the `RoasterDriver` interface from `packages/drivers/src/driver.ts` in `packages/drivers/src/<kind>.ts`, and add the
kind to `KINDS` in `registry.ts` with its `needsPort` and its own reading of a profile file (shared fields: `profile.ts`):
- `read()` returns one `Reading`, or throws on I/O failure. The sampler handles timeouts, nulls and reconnects.
- Keep the driver read-only, as above.
- Test it against a recorded capture of real traffic. Tests never need hardware.

*Done when* the driver's tests pass with a real capture, the full suite (`npx vitest run`) is green, and `npx tsc -b` is clean.

### 8. Activate and verify live

1. Point `~/.config/roastd/config.yaml` at the profile: `machine: { profile: <id>, port: <device> }`.
2. If `roastd init` exists, use it to create the udev rule that maps the profile's `vid:pid` to the stable path `/dev/roaster`.
   Otherwise write `/etc/udev/rules.d/99-roaster.rules` with the operator's agreement.
3. Start roastd again (`sudo systemctl start roastd`).
4. Watch `roastd watch` for at least two minutes while the operator compares it with the panel.
5. Ask the operator to unplug the cable for ten seconds, then replug it.

*Done when* readings track the panel for those two minutes, and on unplug the status shows `no_signal` then `disconnected`
before returning to `ok` on its own after the replug.

### 9. Contribute it back

Offer to open a pull request with the profile, any driver, its tests and capture, and a short note in the profile header. Remove
serial numbers and other personal details from captures.

*Done when* the operator has the PR link, or has said they want to keep the profile local.
