import { MODULE_ID, rule } from "../rules.mjs";
import {
  lifestyleActors, lifestyleCard, activateLifestyleCards, lifestylePresets, saveCustomPresets, proposeLifestyleBill,
  registerLifestyleSettings
} from "./lifestyle.mjs";
import { billReviewDialog, lifestyleBillColumns, sendLifestyleBill } from "../billing.mjs";
import { BILLED_BY, registerTraumaHooks, registerTraumaSocket } from "./trauma.mjs";
import { registerAppsHooks } from "./apps-subs.mjs";

/**
 * The Lifestyle & Housing panel (moved from cpr-hq, T301): one card per character (lifestyle.mjs), the GM's
 * presets and Lifestyle bill buttons. The PC Life window's Lifestyle tab shows it for one character; CPR HQ's
 * Downtime/Lifestyle window and HQ sheet render the same partial for many, through api.lifestyle.
 */

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const loc = key => game.i18n.localize(key);
const esc = value => Handlebars.escapeExpression(value ?? "");

/** Is Lifestyle & Housing switched on? */
export const lifestyleOn = () => rule("lifestyle");

const hasLifestyle = actor => (actor?.type === "character") && !!actor.system?.lifestyle?.lifeStyle;

/** Context for the "cpr-sam-pclife.lifestyle" partial: these characters' cards. */
export function housingContext(actors) {
  return {
    isGM: game.user.isGM,
    cards: actors.map(lifestyleCard),
    empty: loc(game.user.isGM ? "PCLIFE.lifestyle.emptyGM" : "PCLIFE.lifestyle.empty")
  };
}

/**
 * After each render of the partial: the cards' inputs and buttons, and the GM's header buttons.
 * @param {HTMLElement} root     contains the rendered partial
 * @param {() => Actor[]} actors the characters the Lifestyle bill proposes lines for
 */
export function activateHousing(root, actors) {
  activateLifestyleCards(root);
  const section = root.querySelector(".dt-lifestyle");
  if ( !section || !game.user.isGM ) return;
  section.addEventListener("click", event => {
    const button = event.target.closest("[data-ls-act='managePresets'], [data-ls-act='billLifestyle']");
    if ( !button || !section.contains(button) ) return;
    event.preventDefault();
    event.stopPropagation();
    if ( button.dataset.lsAct === "managePresets" ) return presetsDialog();
    return lifestyleBillDialog(actors());
  });
}

/** api.panels.lifestyle: one character's Lifestyle & Housing (the PC Life tab, Sam's CPR Sheet). */
export const lifestylePanel = {
  partial: "cpr-sam-pclife.lifestyle",
  available: actor => lifestyleOn() && hasLifestyle(actor),
  newUI: actor => ({ actorUuid: actor.uuid }),
  context: actor => housingContext(lifestyleActors({ actors: [actor] })),
  activate: (element, ui) => activateHousing(element,
    () => lifestyleActors({ actors: [fromUuidSync(ui.actorUuid)].filter(Boolean) }))
};

/** GM: review and send a Lifestyle + Housing bill for these characters. */
export async function lifestyleBillDialog(actors) {
  if ( !game.user.isGM ) return;
  const lines = proposeLifestyleBill(actors);
  if ( !lines.length ) return ui.notifications.warn("PCLIFE.lifestyle.noCharacters", { localize: true });
  const bill = await billReviewDialog({
    title: loc("PCLIFE.lifestyle.billTitle"),
    note: loc("PCLIFE.lifestyle.billNote"),
    columns: lifestyleBillColumns(),
    lines
  });
  if ( bill ) return sendLifestyleBill(bill);
}

/** One custom preset row in the presets dialog. */
function presetRow(p = {}, i) {
  return `
    <fieldset class="preset-row">
      <legend><button type="button" class="preset-remove" data-tooltip="PCLIFE.lifestyle.removePreset"><i class="fa-solid fa-xmark"></i></button></legend>
      <input type="hidden" name="presets.${i}.id" value="${esc(p.id)}">
      <div class="preset-line">
        <input type="text" name="presets.${i}.name" value="${esc(p.name)}" placeholder="${loc("PCLIFE.lifestyle.presetName")}">
        <input type="number" name="presets.${i}.cost" value="${p.cost ?? 0}" min="0" step="1"> <span>eb</span>
      </div>
      <textarea name="presets.${i}.description" rows="2" placeholder="${loc("PCLIFE.lifestyle.presetDescription")}">${esc(p.description)}</textarea>
    </fieldset>`;
}

/** GM: add, edit and remove custom Lifestyle presets (everyone can pick them). Rulebook presets are listed read-only. */
export async function presetsDialog() {
  if ( !game.user.isGM ) return;
  const presets = lifestylePresets();
  const builtin = presets.filter(p => !p.custom)
    .map(p => `<li><strong>${esc(p.name)}</strong> · ${p.cost}eb${p.description ? `<br><small>${esc(p.description)}</small>` : ""}</li>`).join("");
  const custom = presets.filter(p => p.custom);
  const data = await DialogV2.prompt({
    classes: ["cpr-hq-dialog", "cpr-hq-presets"],
    window: { title: loc("PCLIFE.lifestyle.presetsTitle"), icon: "fa-solid fa-utensils" },
    position: { width: 560 },
    content: `
      <h4>${loc("PCLIFE.lifestyle.rulebook")}</h4>
      <ul class="preset-builtin">${builtin}</ul>
      <h4>${loc("PCLIFE.lifestyle.customPresets")}</h4>
      <div class="preset-list">${custom.map((p, i) => presetRow(p, i)).join("")}</div>
      <button type="button" class="preset-add"><i class="fa-solid fa-plus"></i> ${loc("PCLIFE.lifestyle.addPreset")}</button>`,
    rejectClose: false,
    modal: true,
    render: (event, { element }) => {
      const list = element.querySelector(".preset-list");
      let next = custom.length;
      element.querySelector(".preset-add").addEventListener("click", () => {
        list.insertAdjacentHTML("beforeend", presetRow({}, next++));
        list.lastElementChild.querySelector("input[type=text]").focus();
      });
      list.addEventListener("click", ev => ev.target.closest(".preset-remove")?.closest(".preset-row").remove());
    },
    ok: {
      label: loc("PCLIFE.save"), icon: "fa-solid fa-floppy-disk",
      callback: (event, button) => foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(button.form).object)
    }
  });
  if ( !data ) return;
  await saveCustomPresets(Object.values(data.presets ?? {}));
}

/**
 * Let the Lifestyle bill charge the Agent's Trauma Team plans and app subscriptions (the Agent then bills nothing
 * itself and says "Billed by PC Life"), or hand them back. Every client, each session.
 */
function handOffBilling() {
  const module = game.modules.get("cpr-sam-agent");
  const agent = module?.active ? module.api : null;
  const by = (lifestyleOn() && rule("billAgentPlans")) ? BILLED_BY : null;
  agent?.trauma?.handOffBilling?.(by);
  agent?.subscriptions?.handOffBilling?.(by);
}

/** Settings' onChange for the switch and the billing rule (registerTableSettings): other modules redraw too. */
function onRuleChange() {
  handOffBilling();
  Hooks.callAll(`${MODULE_ID}.lifestyleChanged`);
}
export const lifestyleRuleChanges = { lifestyle: onRuleChange, billAgentPlans: onRuleChange };

/**
 * init: the presets setting and its menu, the Agent hand-off, and redraws when the Agent's plans change.
 * @param {Function} refresh  redraws every view of Lifestyle (PC Life windows, and CPR HQ's through its hook)
 */
export function registerLifestyle(refresh) {
  registerLifestyleSettings(() => refresh());
  game.settings.registerMenu(MODULE_ID, "editPresets", {
    name: "PCLIFE.settings.menu.editPresets.name", label: "PCLIFE.settings.menu.editPresets.label",
    hint: "PCLIFE.settings.menu.editPresets.hint", icon: "fa-solid fa-house-user", restricted: true,
    type: class extends ApplicationV2 {
      async render() {
        presetsDialog();
        return this;
      }
    }
  });
  Hooks.once("cpr-sam-agent.ready", () => {
    if ( lifestyleOn() && rule("billAgentPlans") ) handOffBilling();
  });
  registerTraumaHooks(refresh);
  registerAppsHooks(refresh);
  Hooks.once("ready", registerTraumaSocket);
}
