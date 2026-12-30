# A roast day with a plan, held by roastd

Accepted 2026-12-30. Extends 0005: the first batch of the day starts from the curve too.

Many coffees are roasted in one day, back to back. With 0005 a batch that starts by itself took the name of the batch before,
which is wrong as soon as the coffee changes, and nobody has a free hand to type.

- **The plan is a list of coffees** with a weight and a number of batches left. A batch that starts takes the next one; a batch
  that is aborted or put back together gives it back. An empty or finished plan stops nothing: the batch before is copied.
- **It can change at any moment**, and never touches the batch in the drum.
- **Start day** is what allows a first batch without a press: beans going into a hot drum look the same as a probe that is
  disturbed, so the curve is trusted alone only while someone has said they are roasting. The day ends by hand, or after 3 hours without a roast.
- **An aborted batch does not break the chain:** the next one still starts from the curve.
- **One wrong reading proves nothing.** Beans in needs two falling readings, and no batch ends by itself in its first 4 minutes.
- **roastd holds it**, not the browser: every screen shows the same plan, and a tablet that sleeps loses nothing.
- **One review at the end, not one after each batch.** End day opens a page with every batch of the day. A Drop can be moved there
  along the recorded curve; Charge cannot, because every other time counts from it.
- **An unheard First Crack stays unknown.** It is left out of the day's average, and so is the first batch, roasted in a drum still heating.
- **The day report is one mail** in the same queue as the batch reports (`outbox.day_batches`), written when it leaves.
