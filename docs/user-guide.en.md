# roast-coffee user guide

[Tiếng Việt](user-guide.vi.md) · English

roast-coffee records your roasts. You open it as a web page on a tablet, phone or laptop; the recording itself runs on a Raspberry Pi
connected to the roaster. The page shows the temperature curve, and you press a button to mark each step of the batch.

**The most important thing:** the recording runs on the Pi, not in your phone or laptop. A lost connection, a screen that turns off or a
closed browser does **not stop the batch** (section 11).

## 1. Opening the screen

Your device must be on the same Wi-Fi (or wired) network as the Pi. In a browser, open:

```
http://raspberrypi.local:8080
```

If the device cannot find `raspberrypi.local`, use the Pi's IP address instead (ask the owner).

The screen does not ask for your name when it opens. You choose the roaster's name in the next-batch area above the mark buttons (the button with the name, section 2) or in the `Settings` tab (section 9); it is remembered on that device and saved with each
batch. Until a name is chosen the batch is still recorded, under the source `web`. If the page shows `The app is locked`, enter the app PIN first (section 9).

Three tabs sit at the top: `Roast`, `Batches` and `Settings`. Beside them you choose the language of this phone or tablet (`English`, `Tiếng Việt`) and the theme: `Light`, `Dark` or `Warm`. On a phone the tabs, the language and the theme are behind the ☰ (`Menu`) button in the top corner. Until you pick a language, the screen is in the roastery's (section 8); what you pick stays on that device.

## 2. The `Roast` screen

The `Roast` tab fits on one screen. On a small phone, a phone held sideways, or with a warning showing, the part above the mark buttons may scroll; the mark buttons always stay whole at the bottom. On a tablet held sideways (and on a laptop) the numbers and the entry fields are in a column on the right; held upright, or on a
phone, everything is stacked from top to bottom. Turning the device in the middle of a batch loses nothing, not even what you are typing.

- **The top line:** a green dot means connected (words appear only when something is wrong, for example `Reconnecting…` or `No signal from roaster`). While roasting there is a red `Recording` dot, then the batch number, material, weight and roaster's name (for example `#05 · Cau Dat · 15.0 kg · Lan`), and the `Bad batch` button. Otherwise it says `Ready · next batch`.
  The buttons `Load overlay` and `Past` (after Drop: `Email`, `Set overlay`, `Past`) are at the top too; on a phone they are inside ☰.
- **The numbers:** `BT`, `Time` and `RoR BT` large, then one small line with `ET`, each extra channel the roaster reports (for example `CT`) and `DTR` (development time ratio). A missing reading shows `—`, never 0.
- **The phase bar:** each phase of the batch with its time and share. With no batch this place is empty. After Drop it holds the `Last batch` strip (section 5).
- **The temperature curve:** BT (bean temperature), ET (air temperature), RoR (rate of rise, scale on the right) and, if you chose one, the
  reference batch; the colour key is along the top of the chart. Before a batch starts it shows the roaster's last minutes, so you can see it is alive. Messages appear over the top of the chart; tap one to close it.
- **The area above the mark buttons** changes with the stage:
  - Before a batch (and after Drop): the **next batch**, with the three buttons `Robusta`, `Arabica`, `Liberica`, the material field, the weight field (kg) and the button with the roaster's name. See section 3.
  - While roasting: the question that waits, or the frame that corrects a mark (section 3). With nothing to ask or correct it is not there, and the chart takes its place.
- **The `Note` button** (only while roasting) is in the lower right corner of the chart.
- **The mark buttons** along the bottom (section 4): six buttons that always stay in the same place (on a phone, two rows of three); the one filled in colour is the usual next step.

During a batch the RoR curve, the `RoR BT` card and the forecast line appear only after TP, because the temperature is still falling before it.

### The roast day

With nothing roasting, the `Roast` tab opens on the start of the day. You fill it in once a day, not for every batch:

- **`What will you roast today?`** Tap a coffee under `Roasted lately`, or `+ New coffee` to type one. − and + set the kg of a batch and the number of batches; × takes the coffee off the list.
- **`Start day`:** from now on a batch starts by itself when the beans go in, the first one too; nobody presses `Charge`. An empty list is fine: correct the names later in the `Batches` tab.
- **`Press Charge each time`:** skips this page and works as in section 3.

While roasting, the row **`What is next?`** is above the mark buttons. The coffee in colour is the next batch; tap another one to change it. The batch in the drum is not touched.

- **A sudden order:** press `+ Add batch`, choose the coffee, change the kg if needed, then `Roast it next` or `Add at the end`.
- **A bad batch:** press `Bad batch` twice. Its coffee goes back on the list, and the next batch still starts by itself when the beans go in.
- **The list is done:** the next batch is recorded like the last one.

When you finish, press `End day` at the top twice. It shows when no batch is roasting, or when the beans of the last batch are out; that batch is then dropped at the moment they left. If you forget, the day ends by itself after 3 hours without a roast.

Then the **`Roast day`** page shows every batch of the day, to check once:

- The top line has the good batches, the kg and what is missing (`To check:`).
- Tap `FC` or `Beans out` of a batch to move that moment along its chart, then `Save`. If you did not hear the crack, leave it `Not known`: that batch stays out of the average first crack temperature. So does the first batch of the day, because the drum is still heating.
- Type the `Kg out` of each batch. Leave it empty if it is not weighed yet, and fill it in later.
- `Save, do not send` closes the page; every correction was saved when you made it. `Save and send the day report` sends one email about the whole day to the address beside it (email must be set up, and it asks for the PIN).
- `Back to roasting` opens the day again.

To see an earlier day, press `Whole day` on the line of that day in the `Batches` tab.

## 3. One batch from start to finish

**1. Prepare the next batch.** Before Charge (and right after every Drop), the area above the mark buttons is the next batch. Its values come from the previous batch, so a repeat batch needs no typing:

- Species: press `Robusta`, `Arabica` or `Liberica` (the chosen one has a dark border and a ✓); press it again to clear it.
- The material field: free text (origin, grade, supplier). If you leave it empty the batch records the remembered material (shown in grey in the field), or `Batch-N` if nothing was ever remembered (the field shows that name in grey too).
- The weight field (kg): both `12,5` and `12.5` work.
- The roaster: the button shows the name in use on this device. Press it to change it; until a name is chosen it reads `Who is roasting?`.

If the Pi's clock is not synced, this area warns you: the date in the batch ID may be wrong.

**2. Charge.** Press `Charge` when the beans go in. One press is enough: no box opens, and the batch uses the values shown in the next-batch area. An empty material never stops a Charge. Only a weight that is not a number, or is outside 0.1 to 100 kg, stops it, and the screen says why (`Enter a number (e.g. 12.5)`). Any `Charge` press within 2 seconds after the screen has just gone to idle or to the after-Drop state is ignored, the first one too, so a stray tap cannot start a new batch; the screen says `Wait 2 seconds and press Charge again`.

**3. While roasting.** **TP** (the turning point) is marked by itself once the bean temperature has dropped and started to rise, and **Dry**
(dry end) when it reaches the temperature set in `Settings`. You can still press `TP` or `Dry` yourself while it is not marked; each button marks once, and then shows the time it was marked. For a wrong press, see the end of step 6.

**4. Notes.** Press `Note` in the lower right corner of the chart: the note field opens above the button, over the chart. Type and press `Add`, or press Enter. Once recorded, the field closes. Press outside it, or the button again, to close it and keep the text; a red dot on the button reminds you.
A note that could not be sent, or was not sent before Drop, stays in the field: press `Note` in the next batch to find it.
Gas and air cannot be recorded on this screen for now.

**5. Questions that wait.** One small question at a time can appear above the mark buttons: first `Material?`, and once it is answered `Green weight?`, each with `Right` and `Change`.
They show only while roasting, after TP (or Dry) and before First Crack, and only while the bean temperature is under 185 °C; near first crack they disappear by themselves.
They never take the cursor, never make a sound, and record nothing until you tap. `Right` confirms the value on record, and that question is not asked again for this batch. `Change` opens a form upward, over the chart (`Save` or `Cancel`).
Ignoring them is fine: the data can be corrected afterwards (sections 5 and 6).

**6. First and Second Crack.** When you hear the first crack, press `FC`; the development time starts. For the second crack press `SC`.

**Pressed a mark by mistake?** Right after you press `TP`, `Dry`, `FC` or `SC`, the area above the mark buttons turns into a frame that corrects the mark. It stays for 30 seconds and then goes away. It shows the mark, its time and temperature:

- `Undo`: one press takes back the mark you just made.
- `−10`, `−1`, `+1`, `+10`: move the mark by seconds; the chart, the phase bar and DTR follow as a preview. Press `Save` to record it. Each touch of these buttons starts the 30 seconds over; if the time runs out before you save, the mark stays as it was and the screen says `Not saved`.
- ✕ closes the frame early.

To correct a mark later in the roast, tap a mark button with the pencil ✎: the frame opens for another 30 seconds. The button that takes the mark away then says `Remove` and needs a second press (`Tap again`). The mark buttons always work.

The temperature of a mark always comes from the recorded curve; it is never typed. A mark must lie between the marks beside it. Taking `FC` away takes `SC` away too and puts the batch back before First Crack; if the beans are already past the dry end temperature, `Dry` is filled in at the moment they reached it.
A mark the software made by itself can be moved but not removed while roasting. The time of `Charge` cannot be changed, except between two batches in a row (step 7). The time of `Drop` can be changed after the roast, in the `Beans out` column of the `Roast day` page (section 2). After Drop, correct marks in the `Marks` panel of the `Details` page (section 5) or of the `Batches` tab (section 6).

**7. Drop.** Press `Drop`. The button says `Tap again to confirm`: press it again within 5 seconds. A second press that comes too fast
(under 0.4 seconds) is ignored. `Bad batch` (at the top) works the same way; it marks the batch as aborted.

**Batch after batch, with no time to press.** The software sees the beans leave and the next ones go in from the temperature curve:

- When BT stops rising and falls after `Dry`, the screen says `Beans out at` with the time, and `Drop` shows that time too: pressed late, `Drop` still records it. If the beans are still in the drum, press `Not out yet`.
- When the next beans go in, the batch ends and the next one starts by itself, with the name and weight of the next coffee on the list (section 2), or of the batch before without a list. Both times are taken from the curve.
- When a hand is free, press `Right`, or `Edit` to move either time by seconds. `Not dropped, still batch 1` (press it twice) puts the two batches back together. With no answer the times stand.
- In the first 2 minutes of a batch started this way `Drop` and `Bad batch` do nothing, because that press is usually meant for the batch before.

Without `Start day`, Charge is still pressed for the first batch, and after a pause of more than 10 minutes. `autoChangeover: false` in `config.yaml` turns all this off.

**8. Weigh.** After Drop, type the roasted weight in the field of the `Last batch` strip (section 5), or enter it later in the `Batches` tab (section 6). No box opens by itself at Drop.

### The voice

The sound button in the top bar (on a phone, beside ☰) says the main events of a roast aloud, in the language of the screen. It works only on the device where you press it, and is off until you do; each device remembers its own choice.

- **The first time**, if the Pi has no voice for this language, the screen asks whether to download it and says how large it is. One download serves the whole roastery; the Pi needs Internet for it, but not while roasting.
- **What it says:** Charge, the turning point (TP), drying done, first crack coming, FC, and Drop with the total minutes. A chime comes before each sentence, and each is said once per batch. TP is said late, because the software waits for the temperature to rise again before it confirms it.
- **First crack coming** is an estimate from the temperature and its rate of rise, about a minute ahead. It is said only when `Usual first crack temperature (°C)` is filled in on the `Settings` tab. You still listen for the crack and press `FC`.
- **A dashed button** means the voice is on but cannot be heard yet, usually after the page was reopened. Tap the screen once.
- **Listening to a podcast or music** on the same iPhone or iPad: the voice plays over it; the other app keeps playing and does not get quieter by itself. The roast page must be the one on screen (the podcast can run in the background or in the small video window). Silent mode on the device silences the voice too.

With the screen locked or another app in front, the sound may stop: use a tablet that is plugged in, with auto-lock off and the roast page open. Events that were missed are not read out later. Turn the voice on at one device only, to avoid an echo.

## 4. The buttons and keys

Along the bottom of the screen is **one row of six mark buttons, always in this order and in this place** (on a phone, two rows: `Charge` `TP` `Dry` / `FC` `SC` `Drop`). They never move and are never swapped for other buttons; only their state changes:

- a button that does not apply right now is **written in grey**;
- a mark already made is **tinted green and shows its time**; while roasting, tap it to correct the mark (section 3);
- the button for the next step is **filled in colour** (the only filled button on the screen).

| Slot | Button | Key |
|---|---|---|
| 1 | `Charge` | 1 |
| 2 | `TP` | 2 or `t` |
| 3 | `Dry` | 3 or `d` |
| 4 | `FC` | 4 or `f` |
| 5 | `SC` | 5 or `s` |
| 6 | `Drop` | 6 (needs a second press to confirm) |

Which button works when:

| When | Can be pressed | Filled in colour |
|---|---|---|
| No batch, or after Drop | `Charge` | `Charge` |
| Roasting, no TP yet | `TP`, `Dry`, `Drop` | `TP` |
| TP or Dry marked, no First Crack | `FC`, `Drop`, and `TP` or `Dry` if not yet marked | `FC` |
| After First Crack | `SC` (if not yet marked), `Drop` | `Drop` |

The other buttons are **at the top** (on a phone inside ☰, except `Bad batch`) and depend on the state:

| When | Buttons at the top |
|---|---|
| No batch | `Load overlay`, `Past`, and `End day` while a roast day runs |
| Roasting | `Bad batch` |
| After Drop | `Email` (only when email is set up, and then it comes first), `Set overlay`, `Past` |

`Bad batch` has no number key, and also needs a second press within 5 seconds. A note is not a mark: it has the `Note` button on the chart (section 3).
Enter presses only the mark button that is filled in colour, never `Email`.

On a laptop, keys work on the `Roast` tab (not while you type in a box):

| Key | What it does |
|---|---|
| Enter | Presses the button filled in colour (the next step). Confirms an armed `Drop` or `Bad batch`. Ignored for 0.4 seconds after that button changes |
| 1 to 6 | Presses the button in that slot (1 = `Charge` … 6 = `Drop`); a dimmed button does nothing |
| `t` `d` `f` `s` | `TP`, `Dry`, `FC`, `SC` |
| `x` or Esc | Cancels an armed `Drop` or `Bad batch`. While the frame that corrects a mark shows, Esc closes it. After Drop, closes the `Last batch` strip |

The keys `g`, `n` and `w` of the old version are gone. A button pressed twice in a row by accident runs once.

## 5. After Drop

When you press `Drop` (twice), the `Roast` tab **stays as it is**: no box opens by itself. The chart goes back to the roaster's live trace, and:

- The `Last batch` strip takes the place of the phase bar: the batch ID, `Total`, `FC`, `Drop`, and `Weight loss` once the roasted weight is known; the field `Roasted weight (kg)` with `Save weight`; the buttons `Edit` and `Details`.
  If you have not weighed yet, leave the field empty and fill it in later.
- The `Charge` button is in its usual place, with the next batch above it again (section 3). Pressed within 2 seconds of the Drop it does not start yet: the screen says `Wait 2 seconds and press Charge again`.
- At the top are the buttons `Email` (when set up), `Set overlay` and `Past` (on a phone inside ☰, section 4).
- On a narrow screen the strip shows fewer figures (open `Details` for all of them) and `Save weight` reads `Save`.
- `Edit` opens a panel right under the strip to change `Species`, `Material` and `Green weight (kg)` (the weight that went into the roaster; the roasted weight has its own field), then press `Save` or `Cancel`.
  When editing, `Material` must not be empty (`Enter the material detail`). Every change is kept with who made it, when, and the old value (no screen shows this history yet).
- If something typed and not saved is in the roasted-weight field or in an edit form when it closes (for example you press `Charge`), the screen says `Unsaved changes to batch #NN. Edit it in the Batches tab.` (#NN is the last number of the batch ID).
- `Details` opens the summary page, titled `Summary`; the button `Back to roast screen` takes you back to the `Roast` tab.

The summary page shows the `Marks` panel to correct marks (as in section 6), the figures of the batch (times, phases, DTR, and `Weight out` and `Weight loss` once the roasted weight is known), the list `Gas/Air and notes` (or `No gas/air changes or notes`) and the finished chart, with the reference curve if one is set.
It has no row of mark buttons. Under the chart are the small buttons:

| Button | What it does |
|---|---|
| `Email` | Only when email is set up, and then it comes first. Asks for the address, then for the PIN (section 9) |
| `Set overlay` | Makes this batch the reference curve shown on the Roast chart (see "Reference" below) |
| `Past` | Opens the `Batches` tab |

If email is not set up, the `Email` button is missing and the page says `Email is not set up yet. Set it up in the Settings tab.` You set it up right in the `Settings` tab (section 8).
Under `Download` are three links, `CSV`, `JSON` and `Chart (PNG)`; they save the files of this batch to the device you are using.

`x` or Esc on a keyboard closes the `Last batch` strip (and the summary page if it is open) without starting another batch. The batch is saved either way.

## 6. The `Batches` tab

The tab lists your saved batches (the 200 most recent), newest first, grouped by day. Each row shows the batch ID, the date, whether it is `dropped`, `aborted` or `roasting`,
the material, kg in and out, total time, DTR and the weight loss. A batch used as the reference carries the mark `Reference`. On a phone the list and the detail take turns:
tap a row to open the batch, and `Back` returns to the list.

**The day strip.** Above each day is a strip of totals: `Batches`, `Kg in`, `Kg out`, `Avg loss`, `Avg DTR` and `Avg time`. Only batches that were dropped are counted: an aborted batch
or one still roasting is left out. `Kg in` adds up every dropped batch of the day, but `Kg out` adds up only those with a roasted weight. When some are missing, the strip says
how many have one, for example `weighed 2/3` (2 of the 3 dropped batches have a weight), and then `Kg out` and `Avg loss` cover only those 2. A dash means there is nothing to average yet.

**Opening a batch** shows its chart, its figures, `Gas/Air and notes` and these actions:

- **Edit marks.** The `Marks` panel is there for a finished batch: `TP`, `Dry`, `FC`, `SC`, each with `Edit`, or `Add` when it is missing. Drag the slider or press `−10`, `−1`, `+1`, `+10` (seconds); the chart follows, and the development time and DTR show the new figure beside the `saved` one. Press `Save`, `Cancel`, or `Remove` (twice).
  When `FC` moves later and the batch has no `Dry`, that mark says `filled in on save`. After saving, the panel says who edited, the old value and the new one; these changes are also kept in the batch's history. Downloads and reports sent afterwards use the new figures; mails already sent do not change.
- **Edit batch.** The `Edit batch` panel is there for every batch, a roasting one too: choose `Species` (press the selected one again, or `Not set`, to clear it), change `Material` (it must not be empty) and `Green weight (kg)`
  (the weight that went into the roaster, not the roasted weight), then press `Save`. Every change is kept with who made it, when, and the old value; no screen shows this history yet.
- **Roasted weight.** Type the weight in `Roasted weight (kg)` and press `Save weight`. The loss and the day strip update at once. You can correct it later the same way.
- **Email.** The box `Send to` is filled with the last address used, and `Language` with the language of your screen; change either if you need to and press `Send report`. The screen asks for the PIN once per connection (section 9). A wrong address
  gives `Not a valid email address`. Only dropped batches can be emailed, and only when email is set up (otherwise a message says how).
- **Reference.** `Use as reference` makes the batch the curve you roast against; the button then reads `Clear reference`.
  **The reference is shared by every screen:** the `Roast` chart of every browser shows it, and it stays until someone presses `Clear reference`
  (or picks another batch). Do not change it while a colleague is roasting against it.
- **Download.** `CSV`, `JSON` and `Chart (PNG)`, as on the summary page.

A batch that is still roasting only shows `This batch is roasting: follow it on the Roast tab.` Weight, reference and downloads are offered once the batch is finished (dropped or aborted); email only for a dropped batch.

## 7. Warnings and what to do

| What you see | What it means | What to do |
|---|---|---|
| `No signal from roaster` | The Pi is running but gets no bean temperature. | Check that the roaster is on and the USB cable is firmly plugged in. The batch keeps running and you can still press the buttons, but the curve has a gap |
| `Roaster disconnected` | The Pi lost contact with the roaster. It keeps trying to reconnect. | Plug the cable back in or switch the roaster on |
| `Reconnecting…` or `Cannot reach roastd`, with `No live data` | This page lost contact with the Pi. The buttons are dimmed. | Wait a few seconds; it reconnects by itself. The batch is still being recorded. If it lasts, tell the owner |
| `Emails waiting: …` | That many report e-mails are not sent yet. They are held while a batch roasts, and tried again when the network is back. | Nothing to do. If it stays long after the roast, tell the owner |
| `Clock not synced` | The Pi's clock is not right yet, usually because it has no Internet. The date in the batch ID may be wrong. | Tell the owner to check the Pi's network |
| `Batch running 31 min: forgot Drop?` | The batch has run for 30 minutes or more without a Drop. | If the beans are out, press `Drop`. To scrap the batch, press `Bad batch` |
| `Configuration warning` | Something is wrong in the Pi's settings, for example a roaster profile that cannot be loaded. | Tell the owner; the text says what is wrong |

When the Pi refuses a press (for example `SC` before First Crack), a message says why and nothing changes.

## 8. Setting up, and the `Settings` tab

**First run.** On a new machine, or after a reset, every tab shows `Setup is not complete, so the roaster may not be logged.` Press `Open settings` and fill in at least the roastery name and the batch ID prefix, then the roaster and its port, then `Save`.

This tab lets you view and change the settings. It **needs the PIN** (section 9): the first time
you open the tab in a connection, the screen asks for the PIN. If you cancel, the tab only says `Settings are protected by the PIN. Enter the PIN to view and change them.` with an `Unlock` button; the `This device` and `Voice` sections still work.

The form has the sections below and **one** `Save` button at the bottom. A wrong entry gets red text right under the field (for example `Weight must be 0.1 to 100 kg`) and `Save` stays
disabled until you fix it. While changes are unsaved, `Unsaved changes` shows beside the button; switching to another tab and back keeps what you typed. Only the fields you changed are sent.

- **`Roastery language (default)`**: the buttons `English` and `Tiếng Việt`. A screen is in it until someone picks another language on that device (section 4), and it is the language of the reports sent to the manager by themselves.
- **`Roastery`**: `Roastery name` (required), `Batch ID prefix (A-Z, 0-9, up to 8)`, `Address`, `Contact (phone or email)` and `Logo file (png/jpg, inside ~/.config/roastd)`.
  The prefix is suggested from the initials of the name and follows the name until you type your own. The last three can stay empty. The logo is a file path on the Pi, not an upload.
  While no roastery is saved (a new machine, or right after a reset), nothing can be saved until the name and prefix are valid: `Enter the roastery name`, `Prefix: 1 to 8 characters, A-Z or 0-9`.
- **`Roaster`**: the `Roaster` box picks the model from a list. If yours is not there, pick `My roaster is not listed` and type the model id (see the hint under the box, meant for the technician).
  A real roaster also has a `Port` box: pick the USB port from the list, or `Type a path…` to type it; with no port the screen says `No serial port found`. The simulator has no port, so the box is hidden.
- **`Batch defaults`**: six numbers: `Default batch weight (kg)`, `Dry End temperature (°C)`, `Usual first crack temperature (°C)` (for the voice, may be empty), `RoR window (seconds)`, `Turning-point rise (°C)` and `Turning-point readings in a row`. The last two have a line of explanation under the box.
- **`E-mail`**: see just below.
- **`Voice`**: downloads or removes the voice of each language on the Pi. It takes effect at once, without `Save`, and does not need this tab's PIN.
- **`This device`** and **`Reset`**: see section 9.

**The `E-mail` section.** Tick `Send e-mails from this roastery` and the e-mail fields appear: `SMTP server`, `SMTP port`, `Secure connection (SSL/TLS)`, `SMTP user`, `From address`, `App password`, `Default recipient` and `Manager e-mail` (section 10). Leave it unticked if you do not send e-mail.
For Gmail, press `Fill in for Gmail`: it fills in `smtp.gmail.com`, port 465 and turns the secure connection on; you add the user (the roastery's Gmail address too), the from address, the app password and the default recipient.
An empty `SMTP user` means no login to the mail server, so for Gmail always fill it with the Gmail address. The from address takes one plain address (`Enter just the address, e.g. name@gmail.com`).

**An app password is not your normal Gmail password.** It is a 16-character code that Google creates in the security settings of the Google account; turn on 2-step verification first. Google shows it in groups of four, and you may paste it with the spaces: they are removed.

Also:

- The password box is always empty and never shows text; its label shows the state, for example `App password (unchanged)` (or `set`, `not set`). Once a password is saved, just leave it empty: `Leave empty to keep the saved password. It is never shown.`
  You must type it again when none is saved, or when you change the server, the port or the user, or turn the secure connection off; otherwise you see `Enter the app password`.
- Unticking `Send e-mails from this roastery` and saving turns e-mail off and **deletes the saved password**.
- `Default recipient` and the logo file, once saved, **cannot be cleared here**: `Cannot be cleared here. Use Reset to remove it.` Emptying the box keeps the old value.
- **Test e-mail.** Type an address in `Send the test to` (empty uses the saved default recipient, shown faded in the box; with neither you get `Enter an address for the test e-mail`) and press `Send test e-mail`.
  While it sends the button reads `Sending, up to 45 seconds…`; when it works the screen says `Test email sent to ...`, and when it does not the reason appears under the box (in English, as the mail server gave it).
  The test email is written in the language of your screen. The test always uses the **saved** settings, so when you have just edited the e-mail fields the box says `The test uses the saved e-mail settings. Save changes first.`

**Saving and restarting.** Press `Save`. While it saves every field is locked and the button reads `Saving…`; afterwards the form shows exactly the values `roastd` stored. There are two cases:

- Only the language, the roastery, the default weight or e-mail changed: it applies at once, and you see `Settings saved`.
- The `Roaster`, the `Port`, `Dry End temperature (°C)`, `RoR window (seconds)` or one of the two turning-point numbers changed: these apply only when `roastd` restarts. The screen says `roastd is restarting…`, `roastd` restarts by itself, and the page shows that it lost the connection and then reconnects.
  **If a roast is running**, `roastd` does not restart in the middle of the batch; it waits until the batch ends (Drop or Bad batch), and the screen says `Saved. roastd will restart after this roast ends.` The roast in progress is not affected.
  While it waits, a line sits under the save button: `Saved. The form shows the saved values, but the running engine still uses the old ones. It switches to the new ones when roastd restarts, which waits until the roast ends if one is running.`
  After `roastd` restarts the connection is locked again: the next save or the next opening of the tab (when the form has no unsaved changes) asks for the PIN again.

While the roastery information is incomplete, every tab of the web screen shows a banner: `Setup is not complete, so the roaster may not be logged.` with an `Open settings` button (on the `Settings` tab itself there is no button). It goes away once the roastery information is saved.

## 9. PINs, `This device` and resetting

### The PIN

`The PIN protects viewing or changing settings and sending email from the roastery address, and is asked once per connection.` In practice it is asked when you open the `Settings` tab, press `Save`, `Send test e-mail`, `Reset setup`,
and when you send a report by email (`Email`, `Send report`). The batch buttons, notes, weights, the reference and downloads never ask for this PIN (downloads still need the app login when the whole app has a PIN, see "The app PIN").

- **First time.** The screen asks you to `Choose a PIN (4 to 8 digits)` and to `Enter the PIN again`. Whoever asks first (opens the `Settings` tab, sends an email, or presses `Set PIN`) sets it, so set it right after the machine is installed, together with the owner.
- **Afterwards.** The screen asks `Enter the PIN` once per connection: again after you reload the page, close the tab, when the connection drops and the screen reconnects, when `roastd` restarts after a save, and after you change the operator name.
- **Wrong tries and cancel.** Five wrong tries in a row lock it for 30 seconds on every device (`Too many wrong tries. Try again in 30 seconds`). If you cancel, the screen says `No PIN entered` (for settings) or `No PIN entered, so the email was not sent` (for email).
- **After an automatic lock.** When the connection is locked again by itself (another tab changed the PIN, you changed the operator, `roastd` or the web service restarted), the settings already on screen stay visible until you reload the page. The PIN is asked again at the next `Save`, `Send test e-mail` or `Reset setup`, or when you open the tab again (when the form has no unsaved changes). Press `Lock now` (see below) to hide them.
- **Changing the PIN and locking.** Use the `This device` section (below).
- **Forgotten PIN.** It is reset on the Pi by the person who looks after it (`docs/deploy.md`); whoever asks first then sets the new PIN. This is different from the `Reset setup` button, which keeps the PIN.

Downloads (`CSV`, `JSON`, `Chart (PNG)`) never ask for this PIN. (When the whole app has a PIN, they need that login instead; without it they are open to anyone on the network.)

### The `This device` section

The section of the `Settings` tab just before `Reset` (it works even while the settings are locked). The buttons here take effect at once; they do not need `Save`.

- **The operator.** The `Operator` line shows the name in use on this device; press `Change` to open the `Who is roasting?` box. It lists `Recent names`: tap one to pick it at once; or type in `Your name` and press `Save` (`Cancel` or Esc leaves the name as it was).
  The box warns: `The connection restarts. While a roast is running, the new name applies from the next events.` That is, the page reconnects with the new name (so the screen then asks for the PIN again), and during a roast the events already logged keep the old name.
  The name is remembered on this device only; it is a label saved with the batch, not a login.
- **The PIN.** If none is set it says `No PIN is set yet.` and offers `Set PIN`. Once set there are two buttons:
  - `Change PIN`: the `Change PIN` box asks for `Current PIN`, `New PIN (4 to 8 digits)` and `Enter the PIN again`. When done the screen says `PIN changed. Other open tabs are locked.`: every other open tab or device must enter the new PIN; the tab that changed it stays unlocked.
    A wrong current PIN gives `Wrong PIN` (and counts toward the shared lock-out); two different new entries give `The two entries are different`.
  - `Lock now`: locks this device's connection only and clears the settings shown on the screen; the screen says `Locked. The next protected action asks for the PIN again.` The button is dimmed while the connection is not unlocked.
- **`Sign out`**: only there when the whole app has its own PIN (see "The app PIN" below).

### Resetting the setup

The `Reset` section at the end of the `Settings` tab clears the setup information so you can set it up again from scratch. **It is dangerous on the Pi**, because the machine goes back to the simulator, and the real roaster is not logged until you set it up again.
Step by step:

1. Open the `Settings` tab (it needs the PIN) and make sure no batch is roasting. During a roast the `Reset setup` button is disabled, with a red line `Setup cannot be reset while a roast is running. Wait until the roast ends.` While idle or after Drop it works.
2. Read the `Reset` section, then press `Reset setup`. The confirm box opens, with three statements:
   - `Clears the language, the roastery details, the roaster (back to the simulator), the batch thresholds, and the e-mail settings with the saved password.`
   - `Keeps all batches, the exports and the PIN.`
   - `After a reset the real roaster is not logged until you set it up again: the app goes back to the simulator.`
3. Type `RESET` in the box `Type RESET to confirm` (capitals or not). The `Reset setup` button in the box works only when the word is right. To back out, press `Cancel` or Esc.
4. Press `Reset setup`. The screen says `Setup reset. Enter the roastery name to set up again.` (followed by `roastd is restarting…` when the roaster or a batch threshold had to change back). The screens switch to Vietnamese, the batch defaults show their default values, and the roastery and e-mail fields are empty; the banner `Setup is not complete, so the roaster may not be logged.` shows on every tab, and you fill the roastery in again, starting with its name.

Precisely, a reset puts back the defaults for: the roastery language (Vietnamese), the roastery information (name, prefix, address, contact, logo; the logo file itself stays on the Pi), the roaster and its port (the simulator), the batch defaults (15 kg, Dry End 150 °C, RoR 30 seconds, turning point at a 1.0 °C rise held for 5 readings in a row, no first crack temperature) and the e-mail settings with the password.
Every batch, sample, export, log, the reference curve, the operator names, the PIN and each device's look and language stay. There is no undo: the old values are not copied first. Emails still waiting to be sent will show as failed (email is no longer set up).

### The app PIN (optional)

The person who looks after the Pi can add a login for the whole app (how: `docs/deploy.md`, `ROAST_WEB_PIN`). Then opening the page shows `The app is locked` with `Enter the PIN to open the app` and an `Open` button; until you sign in you cannot see any batch or download any file.
A wrong PIN gives `Wrong PIN`; five wrong tries in a row lock the login for 30 seconds on every device: `Too many tries. Wait a moment and try again`.
The login lasts 12 hours in that browser; if the web service on the Pi restarts, everyone has to sign in again. The `Sign out` button is in the `This device` section. A page that is already open keeps working until its connection drops: nothing cuts it at 12 hours, and signing out does not close the other tabs of the same browser, which stay live and keep their settings unlocked; closing the tab or restarting the web service ends it.
This PIN is **different** from the settings PIN: with both on, you type two (one to open the app, one for settings and email).

## 10. Reports, exported files and email

### Files saved after each batch

After each `Drop`, the Pi saves three files of the batch in the `roast-logs` folder (named after the batch ID):

- `<batch ID>.csv`: the batch data. It opens in Artisan: **File › Import › CSV**.
- `<batch ID>.json`: the full batch data.
- `<batch ID>.png`: the roast chart.

The files are on the Pi, not on your phone or computer. The owner copies them to a computer (see [`deploy.md`](deploy.md)); you can also download them from the `Batches` tab. The Pi also backs up its database every night.
If writing the files fails, the batch is still saved and an email still carries the chart and the CSV.

### Emailing a report

This works only once email is set up (section 8). The email is in the language you pick when you send it; one sent to the manager by itself is in the roastery language. It is a short report: the result, weight in, weight out and loss, a bean temperature chart inside the mail,
and `How the roast went` stage by stage (written from what was recorded: the marks, gas and air changes, notes). The full chart (PNG) and the data (CSV) of the batch are attached.

**Sending to a manager automatically.** Fill in `Manager e-mail` in the `E-mail` section of the `Settings` tab and every finished batch is sent to that address by itself, once:

- when you enter the roasted weight; if you do not, when the next batch starts (the mail leaves once that roast ends). The last unweighed batch of a day waits for the next start.
- only batches finished **after** the address was filled in; older ones are not sent in a heap.
- only mail to this address says `Roasted by` and compares with the previous batch of the same lot. A mail you send by hand to another address (a customer, say) has neither.
- `Roasted by` is the roaster's name chosen on the device, not a login; with no name chosen it shows `—`.

Clear the box and save to turn automatic sending off.

**Right after Drop.** Press `Email`, at the top (on a phone inside ☰; it is also on the summary page, and shows only once email is set up). The box `Send to` opens filled with the
last address used, and `Language` with the language of your screen; change either if you need to and press `OK`. The screen asks for the PIN once per connection (section 9).

**From a past batch.** In the `Batches` tab open the batch, choose the `Language` and press `Send report`. Only dropped batches can be emailed.

**After sending,** a message says where the mail is:

| Message | What it means | What to do |
|---|---|---|
| `Sending to name@gmail.com…` | The mail is queued. | Nothing |
| `Sent PS-20261207-01 to name@gmail.com` | The mail has been sent. | Nothing |
| `Not sent yet (offline?), retrying at 14:35` | The Pi is offline. The mail is kept and sent again by itself, for up to 24 hours, even if the Pi restarts. | Wait for the network. Do not send it again |
| `Sending failed: ...` | Usually a wrong password or address; it is not retried. Also shown after 24 hours without success. | Read the text after the colon, check the `E-mail` section in `Settings` and the Pi's network, then send again |

Mail queued during a roast is sent only after the batch ends. To check that sending works, use `Send test e-mail` in `Settings` (section 8).

## 11. The batch keeps recording

The recording program runs on the Pi and stores the roast there. The page is only a window into it.

- A lost connection, a locked phone, a closed browser: the batch keeps running and keeps being recorded.
- Open the page again: it shows the **full curve** from the start, and the time is right.
- Only `Drop` or `Bad batch` ends a batch, except after a power cut, below.
- **Power cut during a roast.** When the Pi starts again, `roastd` waits up to 1 minute to get the time from the network.
  With the time and a gap under 30 minutes the batch is recorded on; after a longer gap it is aborted. Without the time
  (no network) it is aborted too. What was recorded stays in the `Batches` tab. While it waits, the screen shows
  `Cannot reach roastd`: give it that minute.

Several devices can be open at once; they see the same batch and the same reference.

## 12. What the screen cannot do, and how safe it is

**The screen cannot control the roaster:** no gas, air or drum command ever reaches the machine. Its buttons do write to the batch log, though:
they start, mark, drop and abort a batch, save notes, and edit a batch's material, species or weight. This screen records no gas or air. The batch keeps recording on the Pi if the browser closes or the connection drops; when you open it again, the screen reconnects by itself. The `Settings` tab only edits `roastd`'s configuration file; it writes nothing to the roaster.

**The PINs guard against mistakes, not against a determined person.** The page is plain HTTP, so someone on the same Wi-Fi who wants to can read a PIN and a login session as they cross the network.
A 4-digit PIN has only 10,000 values, and with 5 wrong tries per 30 seconds a person on the network can guess it in about 8 to 17 hours; an 8-digit PIN would take years. Use a long PIN (8 characters or more) for the whole app, and 6 to 8 digits for the settings PIN too, since it now also guards `Reset setup`. Keep the Wi-Fi private.
The wrong-try limit is shared by everyone: anyone on the network can keep a PIN locked for everybody by entering 5 wrong PINs every 30 seconds (sessions already open keep working); restarting the web service clears the count, but with an app PIN it also signs everyone out.
While no app PIN is on, anyone on the network can open the page and use every button, including starting, dropping or aborting a batch, setting a weight, picking the reference and **downloading any batch**; the settings PIN guards only settings and email.
After the PIN has been reset, or on a machine that never had one, whoever asks first sets the settings PIN.
Keep the Pi on the roastery's own Wi-Fi, and never forward its port 8080 to the internet. The operator name is only a label saved with the batch, not a login.
