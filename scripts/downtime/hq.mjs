/**
 * The HQ seam for Downtime (T301): Downtime works without any HQ; a module with HQs (CPR HQ) registers itself here
 * through api.downtime.registerHQ. pclife never imports it.
 *
 * A provider: {
 *   requirement(actor, {improvement, rank}) -> {ok, name}   does the character's HQ have this upgrade at this rank?
 *   improvements() -> [{id, name}]                         upgrades an activity can require (the editor's picker).
 *   settledFloor() -> timestamp|null                       first run: the earliest unapplied HQ time, if any.
 *   trainingSlots(actor) -> 1|2                            skills one Training block can practice.
 *   missionIP() -> Promise<number>                         "Mission IP received": ends Training Practice (and says so).
 * }
 */

let provider = null;

export function registerHQ(p) {
  provider = p ?? null;
}

export function hqRequirement(actor, requires) {
  try {
    if (provider?.requirement) return provider.requirement(actor, requires);
  } catch (err) {
    console.error("cpr-sam-pclife | HQ requirement failed", err);
  }
  return { ok: false, name: requires.improvement };
}

export function hqImprovements() {
  try {
    return provider?.improvements?.() ?? [];
  } catch (err) {
    console.error("cpr-sam-pclife | HQ improvements failed", err);
    return [];
  }
}

export function hqSettledFloor() {
  try {
    const floor = provider?.settledFloor?.();
    return Number.isFinite(floor) ? floor : null;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ settled floor failed", err);
    return null;
  }
}

export function hqTrainingSlots(actor) {
  try {
    return (provider?.trainingSlots?.(actor) === 2) ? 2 : 1;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ training slots failed", err);
    return 1;
  }
}

export const hasMissionIP = () => !!provider?.missionIP;

export async function hqMissionIP() {
  try {
    return await provider?.missionIP?.() ?? 0;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ mission IP failed", err);
    return 0;
  }
}
