/**
 * Table rules: the GM's world switches (settings.mjs registers them) and the helper that reads them.
 * No Foundry globals at import time, so node tests can import it.
 */

export const MODULE_ID = "cpr-sam-pclife";
export const DEFAULT_SLEEP = "22:00-06:00";

/**
 * The Table rules settings: key -> { type, default, choices?, range? }. Labels: PCLIFE.settings.<key>.name / .hint, choice
 * labels PCLIFE.settings.<key>.<choice>.
 */
export const TABLE_RULES = {
  workshop: { type: Boolean, default: true },
  workDay: { type: Number, default: 16, choices: [8, 16] },
  halfwayCheck: { type: String, default: "invent", choices: ["invent", "all", "none"] },
  workshopRoles: { type: String, default: "tech" },
  reputationSystem: { type: Boolean, default: true },
  upkeep: { type: Boolean, default: true },
  upkeepMalfunctions: { type: String, default: "combat", choices: ["off", "combat", "always"] },
  upkeepNeglect: { type: Boolean, default: true },
  lifestyle: { type: Boolean, default: true },
  billAgentPlans: { type: Boolean, default: true },
  downtime: { type: Boolean, default: true },
  requireFullDay: { type: Boolean, default: true },
  bankedHours: { type: Boolean, default: false },
  sleepMinimum: { type: Number, default: 6, range: { min: 0, max: 12, step: 1 } },
  defaultSleep: { type: String, default: DEFAULT_SLEEP },
  fatigueOnSettle: { type: Boolean, default: true }
};

/**
 * The module's settings in setup order (api.settings and the Table rules form both read these).
 * Labels and hints: PCLIFE.settings.group.<id>.label / .hint. `menu`: the registerMenu key that edits them.
 */
export const SETTING_GROUPS = [
  { id: "workshop", menu: "tableRules", keys: ["workshop", "workDay", "halfwayCheck", "workshopRoles"] },
  { id: "upkeep", menu: "tableRules", keys: ["upkeep", "upkeepMalfunctions", "upkeepNeglect"] },
  { id: "reputation", menu: "tableRules", keys: ["reputationSystem"] },
  { id: "lifestyle", menu: "tableRules", keys: ["lifestyle", "billAgentPlans"] },
  { id: "lifestylePresets", menu: "editPresets", keys: ["lifestylePresets"] },
  { id: "downtime", menu: "tableRules", keys: ["downtime", "requireFullDay", "bankedHours", "sleepMinimum", "defaultSleep", "fatigueOnSettle"] },
  { id: "activities", menu: "editActivities", keys: ["downtimeActivities"] }
];

/** A Table rules value. */
export const rule = (key) => game.settings.get(MODULE_ID, key);

/** Does this project type get the halfway check (halfwayCheck: Inventions only, every project or none)? */
export function checksHalfway(type, mode) {
  if (mode === "all") return true;
  if (mode === "none") return false;
  return type === "invent";
}

/** "Tech, Medtech" -> ["tech", "medtech"]; Tech when empty. */
export function roleList(text) {
  const roles = String(text ?? "").split(",").map((r) => r.trim().toLowerCase()).filter(Boolean);
  return roles.length ? roles : ["tech"];
}

/** "22:00-06:00" -> { from: 22, hours: 8 } (whole hours, wraps past midnight); anything else -> the default. */
export function parseSleep(text) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(text ?? "");
  const valid = m && [m[1], m[3]].every((h) => Number(h) < 24) && [m[2], m[4]].every((min) => Number(min) < 60);
  const from = valid ? Number(m[1]) : null;
  const hours = valid ? (Number(m[3]) - from + 24) % 24 : 0;
  return hours ? { from, hours } : { from: 22, hours: 8 };
}
