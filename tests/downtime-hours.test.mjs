// Downtime weeks (T358): the span, clip-on-read, the "took" notice, Interrupted and placement.  node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spanOf, clipBlocks, takenStretches, interruptedIds, fitsSpanAndMission, cutBlocks, overlapIds, dropBefore } from "../scripts/downtime/hours.mjs";

const H = 3600;
const b = (id, start, length, extra = {}) => ({ id, activity: "x", start, length, ...extra });
const pieces = list => list.map(p => [p.id, p.start, p.length]);

test("spanOf: startAt/endAt in round hours; old rounds cover every day", () => {
  assert.deepEqual(spanOf({ start: 1000 * 86400, days: 7 }), { from: 0, to: 168 });
  const start = 1000 * 86400;
  assert.deepEqual(spanOf({ start, days: 2, startAt: start + (18 * H), endAt: start + (30 * H) }), { from: 18, to: 30 });
});

test("clipBlocks: mission hours removed, the plan split, nothing rewritten", () => {
  const plan = [b("w", 12, 6), b("s", 0, 8)];
  const shown = clipBlocks(plan, { from: 0, to: 48 }, [b("m", 14, 2)]);
  assert.deepEqual(pieces(shown), [["w", 12, 2], ["w", 16, 2], ["s", 0, 8]]);
  assert.equal(plan[0].length, 6);
});

test("clipBlocks: hours outside the span hidden; fully hidden blocks dropped", () => {
  const shown = clipBlocks([b("a", 16, 4), b("c", 30, 2), b("d", 2, 2)], { from: 18, to: 31 });
  assert.deepEqual(pieces(shown), [["a", 18, 2], ["c", 30, 1]]);
});

test("clipBlocks: mission gone, plan back", () => {
  assert.deepEqual(pieces(clipBlocks([b("w", 12, 6)], { from: 0, to: 24 }, [])), [["w", 12, 6]]);
});

test("takenStretches: what the mission took, per block, inside the span", () => {
  const out = takenStretches([b("w", 12, 6), b("f", 20, 2)], { from: 0, to: 24 }, [b("m", 14, 2), b("m2", 17, 5)]);
  assert.deepEqual(out.map(t => [t.block.id, t.start, t.length]), [["w", 14, 2], ["w", 17, 1], ["f", 20, 2]]);
});

test("interruptedIds: fixed or below minimum, and the whole multi-day group", () => {
  const specs = { fixed: { flexible: false, minHours: 16 }, flex: { flexible: true, minHours: 2 } };
  const plan = [
    b("heal", 0, 16, { activity: "fixed" }),
    b("free", 20, 4, { activity: "flex" }),
    b("short", 30, 3, { activity: "flex" }),
    b("t1", 48, 16, { activity: "fixed", group: "g" }), b("t2", 72, 16, { activity: "fixed", group: "g" })
  ];
  const mission = [b("m", 10, 1), b("m", 21, 1), b("m", 31, 2), b("m", 80, 1)];
  const shown = clipBlocks(plan, { from: 0, to: 96 }, mission);
  const ids = interruptedIds(plan, shown, x => specs[x.activity]);
  assert.deepEqual([...ids].sort(), ["heal", "short", "t1", "t2"]);
});

test("fitsSpanAndMission: span bounds, no new hours under a mission", () => {
  const span = { from: 18, to: 48 };
  const mission = [b("m", 30, 2)];
  assert.equal(fitsSpanAndMission([b("n", 17, 2)], span, mission).reason, "noRoom");
  assert.equal(fitsSpanAndMission([b("n", 47, 2)], span, mission).reason, "noRoom");
  assert.equal(fitsSpanAndMission([b("n", 29, 2)], span, mission).reason, "overlap");
  assert.equal(fitsSpanAndMission([b("n", 20, 4)], span, mission).ok, true);
  // A plan the mission already cut can be resized (keeps its hours under the mission) but not pushed further under it.
  const was = [b("w", 28, 6)];
  assert.equal(fitsSpanAndMission([b("w", 28, 7)], span, mission, was).ok, true);
  assert.equal(fitsSpanAndMission([b("w", 29, 6)], span, [b("m", 30, 6)], was).reason, "overlap");
});

test("Likely Busy never clips: a plan under it counts in full, only tagged", () => {
  const plan = [b("w", 12, 6), b("s", 0, 8)];
  const likely = [b("l", 14, 4, { activity: "likely" })];
  assert.deepEqual(pieces(clipBlocks(plan, { from: 0, to: 24 }, [])), [["w", 12, 6], ["s", 0, 8]]);
  assert.deepEqual([...overlapIds(plan, likely)], ["w"]);
  assert.deepEqual([...overlapIds(plan, [])], []);
});

test("cutBlocks: Likely Busy under a mission goes for good; a split piece gets its own id", () => {
  const likely = [b("l", 10, 8), b("k", 30, 2)];
  const cut = cutBlocks(likely, [b("m", 12, 2), b("m2", 30, 2)]);
  assert.deepEqual(pieces(cut), [["l", 10, 2], ["l-2", 14, 4]]);
  assert.deepEqual(pieces(cutBlocks(likely, [])), [["l", 10, 8], ["k", 30, 2]]);
});

test("dropBefore: settle up to now drops settled days and hours, keeps ids, no Interrupted after", () => {
  // Settled at hour 62 (day 3, 14:00): the round moves 48 hours, the new start is hour 14.
  const blocks = [b("old", 10, 4), b("w", 60, 6), b("later", 70, 2), b("long", 40, 30)];
  const moved = dropBefore(blocks, 14, 48);
  assert.deepEqual(pieces(moved), [["w", 14, 4], ["later", 22, 2], ["long", 14, 8]]);
  const spec = () => ({ flexible: false, minHours: 1 });
  assert.equal(interruptedIds(moved, clipBlocks(moved, { from: 14, to: 72 }), spec).size, 0);
  assert.deepEqual(pieces(dropBefore(blocks, 0)), pieces(blocks));
});
