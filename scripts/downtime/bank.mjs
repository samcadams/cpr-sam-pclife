/**
 * Banked hours (T402, Table rule `bankedHours`, off by default): multi-day activities stop being one unbroken group.
 * Every hour a character spends on one goes into their bank for that activity; a full bank is one completion (a Hustle
 * roll, a therapy's Humanity), the threshold comes out and the rest carries over. A mission only takes the hours it
 * covers. The daily cap keeps the fastest finish at the book's week (therapy: a 24h inpatient day banks 8h).
 *
 * Storage: flags.cpr-sam-pclife.banks = {[activityId]: {hours}}; each settled history entry gets
 * `bank: {[activityId]: {threshold, before, gained, after, completions}}` for every banked activity it had blocks of.
 * Pure: no Foundry globals, so node tests can import it.
 */

/** Book activities banked out of the box: threshold (h), daily cap (h), shortest block that counts (h). */
export const BANK_DEFAULTS = {
  hustle: { threshold: 80, cap: 16, min: 2 },
  salvage: { threshold: 80, cap: 16, min: 4 },
  training: { threshold: 80, cap: 16, min: 2 },
  rockerStudio: { threshold: 80, cap: 16, min: 2 },
  nomadGarage: { threshold: 80, cap: 16, min: 4 },
  therapy: { threshold: 40, cap: 8, min: 2 },
  therapyExtreme: { threshold: 40, cap: 8, min: 2 },
  therapyAddiction: { threshold: 40, cap: 8, min: 2 }
};

const num = value => (Number.isFinite(Number(value)) && (value !== "") && (value !== null) ? Math.max(0, Math.floor(Number(value))) : null);

/**
 * An activity's bank, or null when it isn't banked (threshold 0). Saved fields win over the defaults; a daily cap of
 * 0 means none (24h).
 * @returns {{threshold: number, cap: number, min: number}|null}
 */
export function bankOf(def) {
  if ( !def ) return null;
  const d = BANK_DEFAULTS[def.id] ?? {};
  const threshold = num(def.bankHours) ?? d.threshold ?? 0;
  if ( !threshold ) return null;
  return { threshold, cap: num(def.bankCap) || d.cap || 24, min: Math.max(1, num(def.bankMin) ?? d.min ?? 1) };
}

/**
 * Hours each banked activity earns from settled blocks (clipped: mission hours already gone). A block whose kept
 * pieces add up to less than its shortest block earns nothing; each calendar day earns at most the cap.
 * @param {object[]} blocks                       {id, activity, start, length} in round hours
 * @param {(activityId: string) => object|null} bankFor   bankOf() of the activity
 * @returns {Map<string, number>}  activity id -> hours (only banked activities that had blocks; may be 0)
 */
export function bankGains(blocks, bankFor) {
  const kept = new Map();
  for ( const b of blocks ) kept.set(b.id, (kept.get(b.id) ?? 0) + b.length);
  const perDay = new Map();
  const out = new Map();
  for ( const b of blocks ) {
    const bank = bankFor(b.activity);
    if ( !bank ) continue;
    if ( !out.has(b.activity) ) out.set(b.activity, 0);
    if ( kept.get(b.id) < bank.min ) continue;
    for ( let h = b.start; h < b.start + b.length; h++ ) {
      const key = `${b.activity}|${Math.floor(h / 24)}`;
      const used = perDay.get(key) ?? 0;
      if ( used >= bank.cap ) continue;
      perDay.set(key, used + 1);
      out.set(b.activity, out.get(b.activity) + 1);
    }
  }
  return out;
}

/** Add `gained` to a bank of `before` hours: how many thresholds it fills and what's left. */
export function bankUp(before, gained, threshold) {
  const total = Math.max(0, before) + Math.max(0, gained);
  const completions = threshold > 0 ? Math.floor(total / threshold) : 0;
  return { before, gained, after: total - (completions * threshold), completions, threshold };
}
