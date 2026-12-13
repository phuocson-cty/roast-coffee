# roast-coffee

The words this project uses for roasting and for the parts that record it.

## Language

**Batch**:
One load of green beans from Charge to Drop (or Abort), with its readings and marks. It has an id such as `PS-20261207-01`.
_Avoid_: roast (for the record), lot (that is the beans' name)

**Material**:
The green coffee in a Batch: its species (Robusta, Arabica or Liberica) and a free-text detail such as origin, grade or supplier.
The detail is stored in `lot`; the web screen calls it `Nguyên liệu`. It is optional: a Batch started with no detail records the detail remembered from the last named Batch, or the placeholder `Batch-N` when nothing is remembered.
_Avoid_: lot (in the UI), bean type

**Charge**:
The moment the beans go into the roaster; time zero of a Batch.

**Drop**:
The moment the roasted beans leave the roaster; it ends a Batch. The web screen calls it `Xả` in Vietnamese.

**Batch time**:
Seconds since Charge. It runs steadily while a Batch is roasting, whatever the Pi's clock does.
_Avoid_: wall time, timestamp (those are the Pi's clock)

**Mark**:
A moment noted on a Batch: TP, Dry End, First Crack, Second Crack, gas and air, a note.
_Avoid_: event (the code's word for the stored row)

**Recorder**:
The part of `roastd` that turns readings and button presses into stored Batches. It keeps what is on screen and what is
in the database in step.
_Avoid_: batch service, session manager

**Roaster**:
The machine. This project only reads it and never writes to it.
