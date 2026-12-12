/**
 * Hour arithmetic for downtime weeks (T358), free of Foundry so it can be unit-tested (tests/downtime-hours.test.mjs).
 * Blocks are {id, start, length, ...} in round hours: hour 0 is midnight of the round's first day.
 */

const SECONDS = 3600;
const DAY_HOURS = 24;

/**
 * The hours a round covers, [from, to) in round hours. Rounds opened before T358 have no startAt/endAt: every day.
 * @param {{start: number, days: number, startAt?: number, endAt?: number}} round
 */
export function spanOf(round) {
  const from = Number.isFinite(round.startAt) ? Math.round((round.startAt - round.start) / SECONDS) : 0;
  const to = Number.isFinite(round.endAt) ? Math.round((round.endAt - round.start) / SECONDS) : round.days * DAY_HOURS;
  return { from, to };
}

/** The set of hours these blocks cover. */
function hoursOf(blocks) {
  const set = new Set();
  for ( const b of blocks ) for ( let h = b.start; h < b.start + b.length; h++ ) set.add(h);
  return set;
}

/**
 * The blocks as they count: hours outside [from, to) and hours under `taken` (In Mission) removed. Nothing is
 * rewritten: a block cut in two becomes two pieces with the same id. Blocks with nothing left are dropped.
 * @param {object[]} blocks
 * @param {{from: number, to: number}} span
 * @param {object[]} [taken]
 */
export function clipBlocks(blocks, { from, to }, taken = []) {
  const busy = hoursOf(taken);
  const out = [];
  for ( const b of blocks ) {
    let piece = null;
    for ( let h = b.start; h <= b.start + b.length; h++ ) {
      const free = (h < b.start + b.length) && (h >= from) && (h < to) && !busy.has(h);
      if ( free ) piece = piece ? { ...piece, length: piece.length + 1 } : { ...b, start: h, length: 1 };
      else if ( piece ) {
        out.push(piece);
        piece = null;
      }
    }
  }
  return out;
}

/**
 * Hours of each block (inside the span) that `taken` covers, as stretches: [{block, start, length}], for the
 * "In Mission took … from …" notice.
 */
export function takenStretches(blocks, { from, to }, taken) {
  const busy = hoursOf(taken);
  const out = [];
  for ( const b of blocks ) {
    let run = null;
    for ( let h = b.start; h <= b.start + b.length; h++ ) {
      const hit = (h < b.start + b.length) && (h >= from) && (h < to) && busy.has(h);
      if ( hit ) run = run ? { ...run, length: run.length + 1 } : { block: b, start: h, length: 1 };
      else if ( run ) {
        out.push(run);
        run = null;
      }
    }
  }
  return out;
}

/**
 * Blocks that lost hours and no longer meet their own rules: fixed-length activities, flexible ones cut below their
 * shortest length, and every day of a multi-day activity when any day is cut (not for a banked one: `spec.banked`, each
 * day stands alone). Returns their ids.
 * @param {object[]} blocks   As stored
 * @param {object[]} shown    clipBlocks() of them
 * @param {(block: object) => {flexible: boolean, minHours: number, banked?: object|null}} specOf
 */
export function interruptedIds(blocks, shown, specOf) {
  const kept = new Map();
  for ( const p of shown ) kept.set(p.id, (kept.get(p.id) ?? 0) + p.length);
  const ids = new Set();
  const groups = new Set();
  for ( const b of blocks ) {
    const left = kept.get(b.id) ?? 0;
    if ( left >= b.length ) continue;
    const spec = specOf(b);
    if ( spec.flexible && (left >= (spec.minHours ?? 1)) ) continue;
    ids.add(b.id);
    if ( b.group && !spec.banked ) groups.add(b.group);
  }
  for ( const b of blocks ) if ( b.group && groups.has(b.group) ) ids.add(b.id);
  return ids;
}

/**
 * Can these candidates go here? Inside the span, and adding no hours under `locked` (In Mission) that the blocks
 * they replace (`was`) didn't already have there: a plan clipped by a mission can still be resized or edited.
 * @returns {{ok: boolean, reason?: "noRoom"|"overlap"}}
 */
export function fitsSpanAndMission(candidates, { from, to }, locked, was = []) {
  if ( !candidates.every(c => (c.start >= from) && (c.length >= 1) && (c.start + c.length <= to)) ) return { ok: false, reason: "noRoom" };
  const busy = hoursOf(locked);
  const before = hoursOf(was);
  for ( const c of candidates ) {
    for ( let h = c.start; h < c.start + c.length; h++ ) if ( busy.has(h) && !before.has(h) ) return { ok: false, reason: "overlap" };
  }
  return { ok: true };
}

/**
 * Likely Busy (T358 §4a): the blocks with the hours under `taken` removed for good, when a mission now covers them.
 * Unlike clipBlocks this is written back, so a block cut in two gets a second id ("id-2", …).
 */
export function cutBlocks(blocks, taken) {
  const seen = new Map();
  return clipBlocks(blocks, { from: -Infinity, to: Infinity }, taken).map(p => {
    const n = (seen.get(p.id) ?? 0) + 1;
    seen.set(p.id, n);
    return (n === 1) ? p : { ...p, id: `${p.id}-${n}` };
  });
}

/** Ids of the blocks that share an hour with any of `others` (the soft "may be interrupted" tag). */
export function overlapIds(blocks, others) {
  const busy = hoursOf(others);
  const ids = new Set();
  for ( const b of blocks ) {
    for ( let h = b.start; h < b.start + b.length; h++ ) if ( busy.has(h) ) { ids.add(b.id); break; }
  }
  return ids;
}

/**
 * Settle up to now: blocks moved `shift` hours earlier (settled whole days drop off the round), with the hours before
 * `from` (the new start) cut off for good. Ids stay; a block across `from` keeps only its later part, so it isn't
 * shown as cut (Interrupted) afterwards.
 */
export function dropBefore(blocks, from, shift = 0) {
  return clipBlocks(blocks.map(b => ({ ...b, start: b.start - shift })), { from, to: Infinity });
}
