import { MODULE_ID, rule } from "./rules.mjs";
import { currentMonthLabel, formatNumber } from "./helpers.mjs";
import { traumaAgent } from "./lifestyle/trauma.mjs";
import { appsAgent } from "./lifestyle/apps-subs.mjs";

/**
 * Monthly billing (moved from cpr-hq, T301). Nothing is automatic: the GM reviews a proposed bill and sends it.
 *  - Lifestyle bill: each character's Lifestyle and Housing rent, Trauma Team, app subscriptions and pets.
 *  - api.billing lends the rest to other modules: CPR HQ's rent bill reviews and sends through it.
 * Other modules (e.g. a phone app) can listen for the `cpr-sam-pclife.billed` hook to deliver bills in-world.
 * A bill can go out as BangMe! invoices with the Agent module (api.money.invoice): nothing moves until each
 * character pays, and anyone who can't get one (no Agent, no wallet, no signal) is deducted as usual.
 */

const { DialogV2 } = foundry.applications.api;
const loc = key => game.i18n.localize(key);
const esc = value => Handlebars.escapeExpression(value ?? "");

/** Marks Lifestyle invoices (the tag CPR HQ used, so the Agent and old invoices see no change). */
export const INVOICE_TAG = "cpr-hq-bill";

/** The Agent's API, if the module is active, can send invoices and BangMe! is switched on. */
export function invoiceAgent() {
  const module = game.modules.get("cpr-sam-agent");
  const api = module?.active ? module.api : null;
  if ( !api?.money?.invoice ) return null;
  return api.feature("app_bangme") ? api : null;
}

/** Bill columns, in display order. */
export const BILL_COLUMNS = {
  rent: "PCLIFE.bill.rent",
  housing: "PCLIFE.bill.housing",
  lifestyle: "PCLIFE.bill.lifestyle",
  trauma: "PCLIFE.bill.trauma",
  apps: "PCLIFE.bill.apps",
  pets: "PCLIFE.bill.pets"
};

/**
 * The Lifestyle bill's columns: Housing and Lifestyle, Trauma Team with the Agent module, and Apps (subscriptions)
 * while its App Store is on; those two only while the table bills them here (billAgentPlans). Then Pets (their Lifestyles).
 */
export const lifestyleBillColumns = () => ["housing", "lifestyle",
  ...(rule("billAgentPlans") && traumaAgent() ? ["trauma"] : []), ...(rule("billAgentPlans") && appsAgent() ? ["apps"] : []), "pets"];

/** The month a new bill is for: Simple Calendar's current month, else blank for the GM to fill in. */
export function billingMonth() {
  return currentMonthLabel() ?? "";
}

/** What an invoice says it's for, with the breakdown when there's more than one charge on it. */
function invoiceMemo(reason, charges) {
  const parts = Object.entries(charges).filter(([, eb]) => eb > 0);
  if ( parts.length < 2 ) return reason;
  return `${reason} (${parts.map(([c, eb]) => `${loc(BILL_COLUMNS[c])} ${formatNumber(eb)}eb`).join(", ")})`;
}

/**
 * Deduct charges from each character's eb (CPR ledger, with a reason), or invoice them, and post the bill to chat.
 * @param {object} bill
 * @param {string} bill.title     Chat card heading and invoice sender, e.g. the HQ name or "Lifestyle & Housing"
 * @param {string} bill.month
 * @param {string} bill.reason    Ledger reason
 * @param {string[]} bill.columns Keys of BILL_COLUMNS present on this bill
 * @param {{uuid, charges: Record<string, number>}[]} bill.lines
 * @param {string[]} [bill.notes] Lines printed under the bill
 * @param {string} [bill.invoiceTag]  Send invoices with this tag instead of deducting, where possible
 * @returns {Promise<{results: object[], grand: number}|null>}
 */
export async function chargeAndPost({ title, month, reason, columns, lines, notes = [], invoiceTag = null }) {
  const agent = invoiceTag ? invoiceAgent() : null;
  const results = [];
  for ( const line of lines ) {
    const actor = await fromUuid(line.uuid);
    const charges = Object.fromEntries(columns.map(c => [c, Math.max(0, Math.floor(Number(line.charges?.[c]) || 0))]));
    const total = Object.values(charges).reduce((a, b) => a + b, 0);
    if ( !actor || !total ) continue;
    let after = null;
    const invoiced = !!agent?.money.canInvoice(actor) && agent.hasSignal(actor);
    if ( invoiced ) {
      await agent.money.invoice({ to: actor, from: title, amount: total, memo: invoiceMemo(reason, charges), tag: invoiceTag });
    } else if ( actor.deltaLedgerProperty ) {
      const before = actor.system.wealth?.value ?? 0;
      actor.deltaLedgerProperty("wealth", -total, reason);
      after = before - total;
    }
    results.push({ uuid: actor.uuid, name: actor.name, charges, total, after, invoiced, short: (after !== null) && (after < 0) });
  }
  if ( !results.length ) return null;
  const grand = results.reduce((sum, r) => sum + r.total, 0);
  const fallback = agent ? results.filter(r => !r.invoiced) : [];
  if ( fallback.length ) {
    ui.notifications.info(game.i18n.format("PCLIFE.bill.invoiceFallback", { names: fallback.map(r => r.name).join(", ") }));
  }

  await ChatMessage.implementation.create({
    speaker: { alias: title },
    content: await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/chat/bill.hbs`, {
      title, month, grand: formatNumber(grand), notes,
      how: loc(`PCLIFE.bill.${!results.some(r => r.invoiced) ? "chatDeduct" : (fallback.length ? "chatMixed" : "chatInvoice")}`),
      columns: columns.map(c => BILL_COLUMNS[c]),
      lines: results.map(r => ({
        ...r, cells: columns.map(c => formatNumber(r.charges[c])), total: formatNumber(r.total)
      }))
    })
  });
  return { results, grand };
}

/**
 * GM: review a proposed bill. Each line can be left out and its charges edited.
 * @param {{title: string, note?: string, columns: string[], lines: {uuid, name, wealth, charges, tips?}[]}} bill
 * @returns {Promise<{month: string, mode: "deduct"|"invoice", lines: {uuid, charges}[]}|null>}
 */
export async function billReviewDialog({ title, note, columns, lines }) {
  const rows = lines.map((l, i) => `
    <tr>
      <td><input type="checkbox" name="lines.${i}.include" checked></td>
      <td>${esc(l.name)}<input type="hidden" name="lines.${i}.uuid" value="${l.uuid}">
        ${l.wealth !== null ? `<br><small>${game.i18n.format("PCLIFE.bill.wealth", { eb: l.wealth })}</small>` : ""}</td>
      ${columns.map(c => `<td><input type="number" name="lines.${i}.charges.${c}" value="${l.charges[c] ?? 0}" min="0" step="1"
        ${l.tips?.[c] ? `data-tooltip="${esc(l.tips[c])}"` : ""}></td>`).join("")}
    </tr>`).join("");

  const data = await DialogV2.prompt({
    classes: ["cpr-hq-dialog"],
    window: { title, icon: "fa-solid fa-file-invoice-dollar" },
    position: { width: 420 + (columns.length * 100) },
    rejectClose: false,
    modal: true,
    ok: {
      label: loc("PCLIFE.bill.send"), icon: "fa-solid fa-paper-plane",
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    content: `
      <div class="form-group">
        <label>${loc("PCLIFE.bill.month")}</label>
        <div class="form-fields"><input type="text" name="month" value="${esc(billingMonth())}" required></div>
      </div>
      ${invoiceAgent() ? `<div class="form-group">
        <label>${loc("PCLIFE.bill.mode")}</label>
        <div class="form-fields"><select name="mode">
          <option value="deduct">${loc("PCLIFE.bill.modeDeduct")}</option>
          <option value="invoice" selected>${loc("PCLIFE.bill.modeInvoice")}</option>
        </select></div>
      </div>` : ""}
      ${note ? `<p class="hint">${note}</p>` : ""}
      <table class="cpr-hq-bill-table">
        <thead><tr><th></th><th>${loc("PCLIFE.bill.member")}</th>${columns.map(c => `<th>${loc(BILL_COLUMNS[c])}</th>`).join("")}</tr></thead>
        <tbody>${rows}</tbody>
      </table>`
  });
  if ( !data ) return null;
  const { month: rawMonth, mode, lines: chosenLines } = foundry.utils.expandObject(data);
  const month = rawMonth?.trim();
  if ( !month ) {
    ui.notifications.warn("PCLIFE.bill.noMonth", { localize: true });
    return null;
  }
  const chosen = Object.values(chosenLines ?? {}).filter(l => l.include)
    .map(l => ({ uuid: l.uuid, charges: Object.fromEntries(columns.map(c => [c, Math.max(0, Math.floor(Number(l.charges?.[c]) || 0))])) }));
  return chosen.length ? { month, mode: mode || "deduct", lines: chosen } : null;
}

/**
 * Send a Lifestyle bill (Lifestyle + Housing, and Trauma Team and Apps with the Agent module) for any characters.
 * @param {{month: string, mode?: "deduct"|"invoice", lines: {uuid, charges: {lifestyle, housing, trauma?, apps?, pets}}[]}} bill
 */
export async function sendLifestyleBill({ month, mode = "deduct", lines }) {
  if ( !game.user.isGM ) return;
  const title = loc("PCLIFE.lifestyle.billTitle");
  const sent = await chargeAndPost({
    title, month, columns: lifestyleBillColumns(), lines,
    reason: game.i18n.format("PCLIFE.lifestyle.billReason", { month }),
    invoiceTag: mode === "invoice" ? INVOICE_TAG : null
  });
  if ( !sent ) return;
  /**
   * A Lifestyle bill was sent. Plain data, so other modules (e.g. an in-world phone) can deliver it. mode: "deduct"
   * or "invoice"; with invoices, each line says whether it was `invoiced` (so unpaid) or deducted.
   */
  Hooks.callAll(`${MODULE_ID}.billed`, { kind: "lifestyle", month, mode, lines: sent.results, total: sent.grand });
}
