// Table rules: the Workshop's and Downtime's helpers (moved from cpr-hq in T301) and the settings groups.  node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { checksHalfway, roleList, parseSleep, SETTING_GROUPS, TABLE_RULES } from "../scripts/rules.mjs";

test("checksHalfway by mode", () => {
  assert.equal(checksHalfway("invent", "invent"), true);
  assert.equal(checksHalfway("fabricate", "invent"), false);
  assert.equal(checksHalfway("fabricate", "all"), true);
  assert.equal(checksHalfway("invent", "none"), false);
  assert.equal(checksHalfway("invent", undefined), true);
});

test("roleList: trimmed, lowercased, empty names dropped", () => {
  assert.deepEqual(roleList("Tech, Medtech"), ["tech", "medtech"]);
  assert.deepEqual(roleList("  TECH ,, fixer ,"), ["tech", "fixer"]);
  assert.deepEqual(roleList("netrunner"), ["netrunner"]);
});

test("roleList: empty means Tech", () => {
  for (const text of ["", "  ", ",, ,", null, undefined]) assert.deepEqual(roleList(text), ["tech"]);
});

test("parseSleep reads the start hour and length", () => {
  assert.deepEqual(parseSleep("22:00-06:00"), { from: 22, hours: 8 });
  assert.deepEqual(parseSleep("01:00-07:00"), { from: 1, hours: 6 });
  assert.deepEqual(parseSleep(" 23:30 - 7:00 "), { from: 23, hours: 8 });
});

test("parseSleep wraps past midnight", () => {
  assert.deepEqual(parseSleep("20:00-04:00"), { from: 20, hours: 8 });
  assert.deepEqual(parseSleep("00:00-23:00"), { from: 0, hours: 23 });
  assert.deepEqual(parseSleep("23:00-00:00"), { from: 23, hours: 1 });
});

test("parseSleep: invalid, empty or zero-length gives the default", () => {
  const fallback = { from: 22, hours: 8 };
  for (const text of ["", null, undefined, "nonsense", "22-06", "25:00-06:00", "22:60-06:00", "22:00-24:00", "06:00-06:00"]) {
    assert.deepEqual(parseSleep(text), fallback, String(text));
  }
});

test("setting groups: setup order, menus and keys", () => {
  assert.deepEqual(SETTING_GROUPS.map((g) => [g.id, g.menu, g.keys]), [
    ["workshop", "tableRules", ["workshop", "workDay", "halfwayCheck", "workshopRoles"]],
    ["upkeep", "tableRules", ["upkeep", "upkeepMalfunctions", "upkeepNeglect"]],
    ["reputation", "tableRules", ["reputationSystem"]],
    ["lifestyle", "tableRules", ["lifestyle", "billAgentPlans"]],
    ["lifestylePresets", "editPresets", ["lifestylePresets"]],
    ["downtime", "tableRules", ["downtime", "requireFullDay", "bankedHours", "sleepMinimum", "defaultSleep", "fatigueOnSettle"]],
    ["activities", "editActivities", ["downtimeActivities"]]
  ]);
});

test("every table rule is in a group, with a valid default", () => {
  const grouped = SETTING_GROUPS.flatMap((g) => g.keys);
  for (const [key, rule] of Object.entries(TABLE_RULES)) {
    assert.ok(grouped.includes(key), key);
    if (rule.choices) assert.ok(rule.choices.includes(rule.default), key);
  }
  assert.deepEqual(roleList(TABLE_RULES.workshopRoles.default), ["tech"]);
  assert.equal(TABLE_RULES.sleepMinimum.default, 6);
  assert.deepEqual(parseSleep(TABLE_RULES.defaultSleep.default), { from: 22, hours: 8 });
});
