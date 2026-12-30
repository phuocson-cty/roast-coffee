# A mark can be corrected; its temperature cannot be typed

Accepted 2026-12-30.

A First Crack pressed by mistake could not be taken back, and it also stopped the automatic Dry End. The phases and DTR of
that batch were then wrong for good. One command, `set_mark`, now moves, adds or removes TP, Dry End, First Crack or Second
Crack, during the roast and after Drop.

- **Only the time is given.** The temperatures come from the recorded curve, so a mark never disagrees with it. A mark stays
  strictly between the marks beside it. Charge and Drop are fixed: every other time is measured from Charge, and Drop ends
  the recording.
- **The rules live in one function** (`editMark` in `packages/core`). roastd applies it and the screen uses it for the
  preview, so what is shown before Save is what is saved.
- **Automatic marks are put where they belong.** After a change of First Crack, a missing Dry End is filled in at the moment
  the curve crossed the dry end temperature, not at the next reading. While roasting, an automatic mark can be moved but the
  screen does not offer to remove it, since roastd would find it again.
- **Every change leaves a row in `batch_edits`:** the mark, its old and new time, who and when. Undo is the same command.
- **While roasting, the frame that corrects a mark opens by itself for 30 seconds** after the press and then goes away, so the
  roast screen stays tidy; an unsaved move is dropped and the screen says so. After Drop the marks are always listed, on the
  Details page and in the batch history.

Consequences: the summary, the files in the logs folder and later reports follow the correction; mails already sent do not.
The chart file of an older batch waits until the running roast ends, because drawing it would hold up the readings.
