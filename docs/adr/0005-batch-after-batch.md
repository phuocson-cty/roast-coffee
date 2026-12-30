# roastd ends a batch and starts the next from the curve

Accepted 2026-12-30. Changes one rule of 0004: Charge and Drop can be corrected between two batches in a row.

On the first day of real roasts the next beans went into the hot drum 26 seconds after the last ones left, before anyone could
press Drop. The batch was recorded 33 seconds too long and 28 degrees too cold, and the next one began 12 seconds late.

- **Beans out:** BT and ET both fall 4 degrees within 15 seconds, after Dry End. This only notes the moment (the last reading
  at the peak): Drop, pressed or automatic, takes it. No batch ends on this sign alone, and First Crack is not needed for it.
- **Beans in:** BT falls 12 degrees within 6 seconds after the emptied drum has warmed the probe by 2, or 18 without that. Now
  the batch ends and the next one starts, in one transaction. After a Drop pressed by hand the same sign starts the next batch,
  for 10 minutes.
- **A question, not a gate.** The screen shows both times until someone says yes, corrects them or puts the batches back
  together. Silence keeps them.
- **Drop and Abort are refused in the first 2 minutes** of a batch started this way: the operator is pressing it for the batch before.
- **The curve between the two moments** stays with the batch that ended, so its Drop can be moved later.

Consequences: the thresholds come from the Bacco, from two changes of batches with real readings, and are constants in
`packages/core/src/changeover.ts`; another roaster may need others. `autoChangeover: false` in `config.yaml` turns it off. A
chart of the batch that ended is drawn when the roast after it ends.
