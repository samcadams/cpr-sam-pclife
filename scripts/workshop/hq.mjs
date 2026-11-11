/**
 * The HQ seam (T301): the Workshop works without any HQ (a one-slot bench); a module with HQs (CPR HQ) registers
 * itself here through api.workshop.registerHQ to add bench slots and its Workshop card. pclife never imports it.
 *
 * A provider: {
 *   rank(actor) -> number      Workshop rank the character can work at (0: none); each rank adds a bench slot.
 *   card?(actor) -> {partial, context}|null   shown beside the bench (not on the HQ's own Workshop page).
 *   activate?(element, actor, rerender)       after each render, `element` the Workshop panel (.ws-panel).
 * }
 */

let provider = null;

export function registerHQ(p) {
  provider = p ?? null;
}

/** Is an HQ module registered (the bench shows the slots an HQ Workshop could add)? */
export const hasHQ = () => !!provider;

export function hqRank(actor) {
  try {
    return Number(provider?.rank(actor)) || 0;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ Workshop rank failed", err);
    return 0;
  }
}

export function hqCard(actor) {
  try {
    return provider?.card?.(actor) ?? null;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ Workshop card failed", err);
    return null;
  }
}

export function activateHQ(element, actor, rerender) {
  try {
    provider?.activate?.(element, actor, rerender);
  } catch (err) {
    console.error("cpr-sam-pclife | HQ Workshop card listeners failed", err);
  }
}
