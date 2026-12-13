# Batch time does not follow the Pi's clock

Accepted 2026-12-11.

The Pi has no battery-backed clock. After a power cut it can come back showing about the time of the cut until the
network is up, and the first synchronization then jumps forward by the whole outage.

- While a batch is roasting, its time runs on the monotonic clock from where the wall clock stood at Charge
  (`BatchClock`). A correction during a roast is therefore not counted as roast time. It is taken up when the batch ends.
- After a restart of the Pi with a batch open, `roastd` waits up to 60 s for the clock to synchronize. If it does, the
  usual rule applies: resume when the gap is under 30 minutes, abort otherwise. If it does not, the batch is aborted and
  its readings are kept. `roastd` never guesses how long the Pi was off.
- A restart of `roastd` alone (same boot id) resumes as before: the clock was not lost.
- The systemd unit does **not** wait for time synchronization: a Pi without Internet would then never record.

Consequence: a batch charged before the first synchronization keeps its early date and batch ID for its whole length. The
screen warns about that before Charge.
