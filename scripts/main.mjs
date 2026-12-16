/**
 * Sam's CPR PC Lifestyle Mechanics
 *
 * The parts of a character's life between gigs that are neither an HQ nor a
 * sheet: Downtime, Lifestyle & Housing, the Tech Workshop, gear upkeep and
 * Reputation. They move here from cpr-hq and cpr-sheet-skin step by step;
 * until a feature has moved, it still lives in its old module.
 */

import { MODULE_ID, rule } from "./rules.mjs";
import { registerTableSettings, settingsAPI } from "./settings.mjs";
import { registerMigrationSetting, runMigrations } from "./migration.mjs";
import { registerReputationSetting, reputationPanel } from "./reputation.mjs";
import { registerUpkeepHooks, upkeepAPI, upkeepSwitchedOn } from "./upkeep.mjs";
import { upkeepPanel } from "./upkeep-panel.mjs";
import { workshopPanel, workshopAPI, registerWorkshopHooks } from "./workshop/panel.mjs";
import { PCLifeApp } from "./pclife-app.mjs";
import {
  lifestylePanel, lifestyleOn, housingContext, activateHousing, lifestyleBillDialog, presetsDialog, registerLifestyle,
  lifestyleRuleChanges
} from "./lifestyle/panel.mjs";
import { lifestyleOf, lifestyleState, lifestyleActors, setBadSleep } from "./lifestyle/lifestyle.mjs";
import { registerHQ as registerLifestyleHQ } from "./lifestyle/hq.mjs";
import DowntimeApp, {
  downtimeOn, lifeContext, downtimePanelContext, activateLife, renderDowntimeApp, registerDowntime
} from "./downtime/app.mjs";
import { initSettled, mergeNewDefaults, downtimeDays, downtimeRoundFor, currentRound, unsettled, daysBehind, roundOver, DAY } from "./downtime/model.mjs";
import { newDowntimeUI, activateDowntime } from "./downtime/ui.mjs";
import { holdRender } from "./downtime/timeline.mjs";
import { registerHQ as registerDowntimeHQ } from "./downtime/hq.mjs";
import {
  chargeAndPost, billReviewDialog, invoiceAgent, BILL_COLUMNS, billingMonth, INVOICE_TAG
} from "./billing.mjs";

/** Redraw what a rule or a shared setting can change: PC Life windows, the Downtime window and character sheets. */
const redraw = foundry.utils.debounce(() => {
  for (const app of foundry.applications.instances.values()) {
    if (app instanceof PCLifeApp && app.rendered) app.render();
    // Foundry 13: CPR's sheets (and Sam's CPR Sheet) are ApplicationV2, which ui.windows doesn't list.
    else if (app instanceof foundry.applications.sheets.ActorSheetV2 && app.actor?.type === "character" && app.rendered) app.render();
  }
  renderDowntimeApp();
  for (const app of Object.values(ui.windows)) {
    if (app instanceof ActorSheet && app.actor?.type === "character" && app.rendered) app.render(false);
  }
}, 100);

const refreshPCLifeWindows = foundry.utils.debounce(() => {
  for (const app of foundry.applications.instances.values()) if (app instanceof PCLifeApp && app.rendered) app.render();
}, 100);

/** Redraw every view of Lifestyle: PC Life windows here, other modules' (CPR HQ's) through the hook. */
const refreshLifestyle = () => {
  refreshPCLifeWindows();
  Hooks.callAll(`${MODULE_ID}.lifestyleChanged`);
};

/** Redraw every view of Downtime: PC Life windows and the Downtime window here, other modules' through the hook. */
const refreshDowntime = () => {
  refreshPCLifeWindows();
  renderDowntimeApp();
  Hooks.callAll(`${MODULE_ID}.downtimeChanged`);
};
const downtimeRuleChanges = Object.fromEntries(["downtime", "requireFullDay", "bankedHours", "sleepMinimum", "defaultSleep", "fatigueOnSettle"]
  .map((key) => [key, refreshDowntime]));

/** Downtime/Lifestyle panels: characters with a Lifestyle; one UI state per sheet (Downtime's, plus the character). */
const hasLifestyle = (actor) => actor?.type === "character" && !!actor.system?.lifestyle?.lifeStyle;
const panelUI = (actor) => ({ ...newDowntimeUI(), actorUuid: actor.uuid });
const panelActors = (ui) => lifestyleActors({ actors: [fromUuidSync(ui.actorUuid)].filter(Boolean) });

/** System sheet header buttons that open the PC Life window on one panel (Sam's CPR Sheet hides them: it has tabs). */
const HEADER_BUTTONS = [
  { panel: "workshop", label: "PCLIFE.workshop.button", class: "cpr-sam-pclife-workshop-button", icon: "fa-solid fa-screwdriver-wrench" },
  { panel: "upkeep", label: "PCLIFE.upkeep.title", class: "cpr-sam-pclife-upkeep-button", icon: "fa-solid fa-toolbox" },
  { panel: "reputation", label: "PCLIFE.rep.title", class: "cpr-sam-pclife-reputation-button", icon: "fa-solid fa-user-group" },
  { panel: "life", label: "PCLIFE.downtime.button", class: "cpr-hq-lifestyle-button", icon: "fa-solid fa-hourglass-half" }
];

Hooks.once("init", () => {
  registerTableSettings(redraw, {
    upkeep: (on) => on && upkeepSwitchedOn(),
    ...lifestyleRuleChanges,
    ...downtimeRuleChanges
  });
  registerLifestyle(refreshLifestyle);
  registerDowntime(refreshDowntime);
  registerMigrationSetting();
  registerReputationSetting(redraw);
  registerUpkeepHooks();
  registerWorkshopHooks((actor, tab) => PCLifeApp.open(actor, tab));
  foundry.applications.handlebars.loadTemplates({
    "cpr-sam-pclife.reputation": `modules/${MODULE_ID}/templates/reputation.hbs`,
    "cpr-sam-pclife.upkeep": `modules/${MODULE_ID}/templates/upkeep.hbs`,
    "cpr-sam-pclife.lifestyle": `modules/${MODULE_ID}/templates/lifestyle/section.hbs`,
    "cpr-sam-pclife.lifestyle-card": `modules/${MODULE_ID}/templates/lifestyle/card.hbs`,
    "cpr-sam-pclife.life": `modules/${MODULE_ID}/templates/downtime/panel.hbs`,
    "cpr-sam-pclife.downtime": `modules/${MODULE_ID}/templates/downtime/downtime.hbs`,
    "cpr-sam-pclife.downtime-timeline": `modules/${MODULE_ID}/templates/downtime/timeline.hbs`,
    ...Object.fromEntries(["panel", "layout", "profile", "bench", "row"]
      .map((name) => [`cpr-sam-pclife.ws-${name}`, `modules/${MODULE_ID}/templates/workshop/${name}.hbs`]))
  });

  game.modules.get(MODULE_ID).api = {
    /**
     * Panels a sheet can embed for one character (Sam's CPR Sheet's tabs; the PC Life window shows them too).
     * Each: `partial` (a registered partial name), `label` and `icon` (the PC Life tab), `available(actor)`,
     * `newUI(actor)` (keep one per sheet), `context(actor, ui)`, `activate(element, ui, rerender)` after each
     * render, with `element` the container the partial was rendered into. `tab: false`: no PC Life tab of its own
     * (a part of another panel, for sheets that embed it alone).
     */
    panels: {
      workshop: { ...workshopPanel, label: "PCLIFE.workshop.title", icon: "fa-solid fa-screwdriver-wrench" },
      upkeep: { ...upkeepPanel, label: "PCLIFE.upkeep.title", icon: "fa-solid fa-toolbox" },
      reputation: { ...reputationPanel, label: "PCLIFE.rep.title", icon: "fa-solid fa-user-group" },
      lifestyle: { ...lifestylePanel, label: "PCLIFE.lifestyle.tab", icon: "fa-solid fa-house-user", tab: false },
      /** The Downtime section alone (not without the downtime system). */
      downtime: {
        partial: "cpr-sam-pclife.downtime",
        label: "PCLIFE.downtime.heading",
        icon: "fa-solid fa-hourglass-half",
        tab: false,
        available: (actor) => downtimeOn() && hasLifestyle(actor),
        newUI: panelUI,
        context: (actor, ui) => downtimePanelContext(lifestyleActors({ actors: [actor] }), ui),
        activate: (element, ui, rerender) => activateDowntime(element, ui, rerender)
      },
      /** Downtime and Lifestyle & Housing together, as in the Downtime window (Lifestyle only while Downtime is off). */
      life: {
        partial: "cpr-sam-pclife.life",
        label: "PCLIFE.downtime.tab",
        icon: "fa-solid fa-hourglass-half",
        available: (actor) => (downtimeOn() || lifestyleOn()) && hasLifestyle(actor),
        newUI: panelUI,
        context: (actor, ui) => lifeContext(lifestyleActors({ actors: [actor] }), { scope: "one", ui }),
        activate: (element, ui, rerender) => activateLife(element, ui, rerender, () => panelActors(ui))
      }
    },
    /** Open a character's PC Life window, optionally on one panel's tab ("lifestyle" and "downtime" open "life"). */
    openPCLife: (actor, tab) => PCLifeApp.open(actor, tab),
    /** Open the Downtime/Lifestyle window (all player characters for the GM, or one character). */
    openDowntime: (actor) => DowntimeApp.open(actor),
    /** The module's settings, grouped in setup order: { groups: [{ id, label, hint, menu?, keys }] }. */
    settings: settingsAPI,
    /** Gear upkeep (Breaking Your Stuff): status, checks, malfunctions, conditions (see upkeep.mjs's upkeepAPI). */
    upkeep: upkeepAPI,
    /**
     * The Tech Workshop: the HQ seam, downtime banking and the panel for HQ pages (see workshop/panel.mjs);
     * refresh() redraws open PC Life windows (the HQ module calls it when an HQ's Workshop changes).
     */
    workshop: { ...workshopAPI, refresh: refreshPCLifeWindows },
    /**
     * Lifestyle & Housing. `of(actor)`: the Lifestyle preset and its Black Chrome perks (Combat Cabb's free taxi), null
     * while switched off. `state(actor)`: housing, Lifestyle, Trauma Team, apps and pets with this month's charges.
     * For hosts showing many characters (CPR HQ): `context(actors)` for the "cpr-sam-pclife.lifestyle" partial and
     * `activate(element, actorsFn)` after each render. `registerHQ({residence, discount})`: see lifestyle/hq.mjs.
     * `refresh()` redraws every Lifestyle view (fires `cpr-sam-pclife.lifestyleChanged` for other modules).
     */
    lifestyle: {
      enabled: lifestyleOn,
      of: (actor) => (lifestyleOn() ? lifestyleOf(actor) : null),
      state: lifestyleState,
      actors: lifestyleActors,
      context: housingContext,
      activate: activateHousing,
      setBadSleep,
      billDialog: lifestyleBillDialog,
      presetsDialog,
      registerHQ: registerLifestyleHQ,
      refresh: refreshLifestyle
    },
    /**
     * Downtime. `enabled()`: the switch. `days(actor)`: a character's settled downtime by day; `round(actor)`: the open
     * round as it stands for them (null while switched off). `currentRound()`, `unsettled()`, `daysBehind()`, `DAY`,
     * `roundOver(round)` (the clock reached its end: it can be settled).
     * `holdRender(app, options)`: hosts showing a timeline ask it first in render(). For hosts showing many characters
     * (CPR HQ): `newUI()`, `context(actors, {scope, ui})` for the "cpr-sam-pclife.life" partial and
     * `activate(element, ui, rerender, actorsFn)` after each render. `registerHQ(provider)`: see downtime/hq.mjs.
     * `refresh()` redraws every Downtime view (fires `cpr-sam-pclife.downtimeChanged` for other modules).
     * Hooks: `cpr-sam-pclife.downtimeSettled(round, actors)`, `.downtimeShifted(seconds)`, `.downtimeApplied(actor, result)`.
     */
    downtime: {
      enabled: downtimeOn,
      days: downtimeDays,
      round: (actor) => (downtimeOn() ? downtimeRoundFor(actor) : null),
      currentRound,
      unsettled,
      daysBehind,
      roundOver,
      DAY,
      holdRender,
      context: lifeContext,
      activate: activateLife,
      newUI: newDowntimeUI,
      registerHQ: registerDowntimeHQ,
      refresh: refreshDowntime
    },
    /**
     * Monthly bills for other modules (CPR HQ's rent): `review({title, note, columns, lines})` asks the GM,
     * `charge({title, month, reason, columns, lines, notes, invoiceTag})` deducts or invoices and posts the chat card.
     * `columns` are keys of BILL_COLUMNS; `invoiceTag` marks BangMe! invoices ("cpr-hq-bill" for Lifestyle's).
     */
    billing: {
      review: billReviewDialog,
      charge: chargeAndPost,
      invoiceAgent,
      columns: BILL_COLUMNS,
      month: billingMonth,
      invoiceTag: INVOICE_TAG
    }
  };
});

// Migrations first, so upkeep's start-of-tracking stamps and Downtime's first settled date don't beat the copy of
// cpr-hq's data.
Hooks.once("ready", async () => {
  await runMigrations();
  await initSettled();
  await mergeNewDefaults();
  if (rule("upkeep")) upkeepSwitchedOn();
});

// The system and Sam's CPR Sheet both use ActorSheetV2, whose header buttons sit in the window's controls menu.
Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
  const actor = sheet.actor;
  if (actor?.type !== "character" || !actor.testUserPermission(game.user, "OBSERVER")) return;
  const panels = game.modules.get(MODULE_ID).api.panels;
  for (const b of HEADER_BUTTONS) {
    if (!panels[b.panel]?.available(actor)) continue;
    controls.unshift({ label: b.label, action: b.class, icon: b.icon, onClick: () => PCLifeApp.open(actor, b.panel) });
  }
});

// Rep and its ledger are the system's: redraw the character's window when they change.
// Upkeep lives on the character's items; the Workshop on the character's flags, TECH, skills and roles.
function rerenderPCLife(actor) {
  if (!actor) return;
  const app = foundry.applications.instances.get(PCLifeApp.idFor(actor));
  if (app?.rendered) app.render();
}
Hooks.on("updateActor", rerenderPCLife);
for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item) => rerenderPCLife(item.parent));
// Lifestyle's "Bad sleep" effect.
for (const hook of ["createActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, (effect) => rerenderPCLife(effect.parent));
