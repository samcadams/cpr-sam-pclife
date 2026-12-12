// Banked hours (T402): bank definitions, hours earned per round, completions and carry-over.  node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { bankOf, bankGains, bankUp, BANK_DEFAULTS } from "../scripts/downtime/bank.mjs";
import { interruptedIds } from "../scripts/downtime/hours.mjs";

const b = (id, activity, start, length, extra = {}) => ({ id, activity, start, length, ...extra });
const banks = { hustle: bankOf({ id: "hustle" }), therapy: bankOf({ id: "therapy" }) };
const bankFor = id => banks[id] ?? null;

test("bankOf: book defaults, saved fields win, 0 turns it off, cap 0 = none", () => {
  assert.deepEqual(bankOf({ id: "hustle" }), { threshold: 80, cap: 16, min: 2 });
  assert.deepEqual(bankOf({ id: "therapy" }), { threshold: 40, cap: 8, min: 2 });
  assert.equal(bankOf({ id: "sleep" }), null);
  assert.equal(bankOf({ id: "hustle", bankHours: 0 }), null);
  assert.deepEqual(bankOf({ id: "custom", bankHours: 10, bankCap: 0, bankMin: 3 }), { threshold: 10, cap: 24, min: 3 });
  assert.equal(Object.keys(BANK_DEFAULTS).length, 8);
});

test("bankGains: a mission hour only costs that hour", () => {
  // Day 2 (hours 48-72): Hustle 08-24 with a mission at 14:00; clipped into two pieces of one block.
  const blocks = [b("a", "hustle", 8, 16), b("c", "hustle", 56, 6), b("c", "hustle", 63, 9), b("s", "sleep", 0, 8)];
  assert.deepEqual([...bankGains(blocks, bankFor)], [["hustle", 31]]);
});

test("bankGains: daily cap, 24h inpatient therapy banks 8 a day", () => {
  assert.deepEqual([...bankGains([b("t", "therapy", 0, 120)], bankFor)], [["therapy", 40]]);
  assert.deepEqual([...bankGains([b("x", "hustle", 0, 10), b("y", "hustle", 12, 10)], bankFor)], [["hustle", 16]]);
});

test("bankGains: a block cut below its shortest length banks nothing, but the activity is listed", () => {
  assert.deepEqual([...bankGains([b("t", "therapy", 9, 1)], bankFor)], [["therapy", 0]]);
});

test("bankUp: completions and carry-over", () => {
  assert.deepEqual(bankUp(32, 76, 80), { before: 32, gained: 76, after: 28, completions: 1, threshold: 80 });
  assert.deepEqual(bankUp(0, 30, 40), { before: 0, gained: 30, after: 30, completions: 0, threshold: 40 });
  assert.equal(bankUp(10, 150, 40).completions, 4);
});

test("interruptedIds: a banked day cut short doesn't take its group down", () => {
  const plan = [b("d1", "hustle", 8, 16, { group: "g" }), b("d2", "hustle", 32, 16, { group: "g" })];
  const shown = [plan[0], b("d2", "hustle", 32, 1)];
  const strict = interruptedIds(plan, shown, () => ({ flexible: false, minHours: 16 }));
  assert.deepEqual([...strict].sort(), ["d1", "d2"]);
  const banked = interruptedIds(plan, shown, () => ({ flexible: true, minHours: 2, banked: { threshold: 80 } }));
  assert.deepEqual([...banked], ["d2"]);
});
