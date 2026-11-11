/**
 * The HQ seam for Lifestyle & Housing (T301): Lifestyle works without any HQ; a module with HQs (CPR HQ) registers
 * itself here through api.lifestyle.registerHQ. pclife never imports it.
 *
 * A provider: {
 *   residence(actor) -> {name}|null   the HQ the character lives in as a tenant: no Housing rent while they do.
 *   discount(actor) -> number         a Lifestyle discount in eb (0 or less), e.g. an HQ's Morale Boost.
 * }
 */

let provider = null;

export function registerHQ(p) {
  provider = p ?? null;
}

export function hqResidence(actor) {
  try {
    return provider?.residence?.(actor) ?? null;
  } catch (err) {
    console.error("cpr-sam-pclife | HQ residence failed", err);
    return null;
  }
}

export function hqDiscount(actor) {
  try {
    return Math.min(0, Number(provider?.discount?.(actor)) || 0);
  } catch (err) {
    console.error("cpr-sam-pclife | HQ Lifestyle discount failed", err);
    return 0;
  }
}
