/**
 * Small helpers the moved features share, copied from cpr-hq (calendar.mjs, benefits.mjs, effects.mjs) when gear
 * upkeep moved here (T301). cpr-hq keeps its own copies until it requires this module (Phase 3), then imports these
 * through the api.
 */

const SC_ID = "foundryvtt-simple-calendar";
/** Simple Calendar Reborn: the Foundry 13 fork, same API. */
const SC_REBORN_ID = "foundryvtt-simple-calendar-reborn";

/** Simple Calendar's hook when the date or time changes. */
export const SC_DATE_HOOK = "simple-calendar-date-time-change";

export function calendarActive() {
  return !!([SC_ID, SC_REBORN_ID].some(id => game.modules.get(id)?.active) && globalThis.SimpleCalendar?.api);
}

/** Current Simple Calendar timestamp (seconds), or null. */
export function currentTimestamp() {
  if (!calendarActive()) return null;
  try {
    return SimpleCalendar.api.timestamp();
  } catch (err) {
    return null;
  }
}

/** Current in-game month and year, e.g. "March 2045", or null. */
export function currentMonthLabel() {
  if (!calendarActive()) return null;
  try {
    const d = SimpleCalendar.api.timestampToDate(SimpleCalendar.api.timestamp());
    return `${d.display.monthName} ${d.display.year}`;
  } catch (err) {
    return null;
  }
}

/** A number in the user's locale, e.g. 1,500. */
export function formatNumber(n) {
  return Number(n ?? 0).toLocaleString(game.i18n.lang);
}

/** Simple Calendar's current date, e.g. "March 3, 2045", or null. */
export function currentDateLabel() {
  if (!calendarActive()) return null;
  try {
    return SimpleCalendar.api.currentDateTimeDisplay()?.date ?? null;
  } catch (err) {
    return null;
  }
}

/** Simple Calendar's date for a timestamp, e.g. "March 3, 2045", or null. */
export function dateLabelAt(timestamp) {
  if (!calendarActive() || !Number.isFinite(timestamp)) return null;
  try {
    return SimpleCalendar.api.timestampToDate(timestamp)?.display?.date ?? null;
  } catch (err) {
    return null;
  }
}

/** A span of in-game time, e.g. "2.5 days" or "3 hours". */
export function formatSpan(seconds) {
  const DAY = 86400;
  if (seconds >= DAY) {
    const days = Math.round(seconds / DAY * 10) / 10;
    return game.i18n.format(days === 1 ? "PCLIFE.downtime.time.day" : "PCLIFE.downtime.time.days", { n: days });
  }
  const hours = Math.max(1, Math.round(seconds / 3600));
  return game.i18n.format(hours === 1 ? "PCLIFE.downtime.time.hour" : "PCLIFE.downtime.time.hours", { n: hours });
}

/** Lower-cased names of every Role the actor has, e.g. Set{"solo", "fixer"}. */
export function actorRoles(actor) {
  const roles = new Set((actor?.itemTypes?.role ?? []).map((r) => r.name.toLowerCase()));
  const active = actor?.system.roleInfo?.activeRole;
  if (active) roles.add(active.toLowerCase());
  return roles;
}

/** CPR's skill-name slug, as used for bonuses.<slug> keys (copy of CPR 0.92.4 SystemUtils.slugify). */
export function slugify(name) {
  const join = name.split(" ").join("");
  if (["Conceal/Reveal Object", "Paint/Draw/Sculpt", "Resist Torture/Drugs"].includes(name)) {
    const s = join.split("/").join("Or");
    return s.charAt(0).toLowerCase() + s.slice(1);
  }
  if (name === "Language (Streetslang)") {
    const s = join.split("(").join("").split(")").join("");
    return s.charAt(0).toLowerCase() + s.slice(1);
  }
  const s = join.split("/").join("And").split("&").join("And");
  return s.charAt(0).toLowerCase() + s.slice(1);
}
