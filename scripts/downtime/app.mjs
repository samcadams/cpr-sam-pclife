import { MODULE_ID, rule } from "../rules.mjs";
import { lifestyleActors } from "../lifestyle/lifestyle.mjs";
import { lifestyleOn, housingContext, activateHousing } from "../lifestyle/panel.mjs";
import { downtimeContext, activateDowntime, newDowntimeUI } from "./ui.mjs";
import { holdRender } from "./timeline.mjs";
import { registerDowntimeSettings } from "./model.mjs";
import { activitiesDialog } from "./editor.mjs";
import { SC_DATE_HOOK } from "../helpers.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const APP_ID = "cpr-sam-pclife-downtime";

/** Is the Downtime system switched on? */
export const downtimeOn = () => !!rule("downtime");

/**
 * Downtime/Lifestyle (moved from cpr-hq, T301), independent of any HQ: Downtime on top, then each character's Housing
 * and Lifestyle cards. The GM sees every player character (and can bill Lifestyle + Housing); players see their own.
 * CPR HQ's sheet shows the same panel in its Downtime/Lifestyle tab (through api.downtime), so it keeps working
 * if the HQ is lost. Open from a macro: game.modules.get("cpr-sam-pclife").api.openDowntime(actor?)
 */
export default class DowntimeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["cpr-hq", "cpr-hq-downtime", "cpr-pclife"],
    position: { width: 760, height: 760 },
    window: { title: "PCLIFE.downtime.title", icon: "fa-solid fa-hourglass-half", resizable: true }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/downtime/app.hbs`, scrollable: [""] }
  };

  /** Only this character, if opened for one (e.g. from a character sheet). */
  actorUuid = null;

  /** Downtime section UI state (selected character, Past Days). */
  dtUI = newDowntimeUI();

  /** Open (or focus) the window, optionally focused on one character. */
  static open(actor) {
    const app = foundry.applications.instances.get(APP_ID) ?? new DowntimeApp();
    app.actorUuid = actor?.uuid ?? null;
    return app.render({ force: true });
  }

  get actors() {
    const one = this.actorUuid ? fromUuidSync(this.actorUuid) : null;
    return lifestyleActors(one ? { actors: [one] } : {});
  }

  /** @override "Lifestyle" without the downtime system. */
  get title() {
    return game.i18n.localize(downtimeOn() ? this.options.window.title : "PCLIFE.lifestyle.title");
  }

  /** @override */
  render(options, _options) {
    // Wait while a timeline bar is being dragged (see holdRender).
    if ( holdRender(this, options) ) return Promise.resolve(this);
    return super.render(options, _options);
  }

  /** @override */
  async _prepareContext() {
    return lifeContext(this.actors, { scope: this.actorUuid ? "one" : "all", ui: this.dtUI });
  }

  /** @override */
  _onRender(context, options) {
    // The frame keeps its first title: follow the downtime system switch.
    if ( this.window?.title ) this.window.title.textContent = this.title;
    activateLife(this.element, this.dtUI, () => this.render(), () => this.actors);
  }

  /** Re-render if one of the shown characters changed. */
  refreshFor(actor) {
    if ( this.rendered && this.actors.some(a => a.uuid === actor?.uuid) ) this.render();
  }
}

/**
 * Context for the shared Downtime/Lifestyle panel ("cpr-sam-pclife.life": the window, the PC Life tab, CPR HQ's tab).
 * No Downtime section without the downtime system; no Lifestyle & Housing section while Lifestyle is switched off.
 */
export function lifeContext(actors, { scope = "all", ui } = {}) {
  const downtime = downtimeOn() ? downtimePanelContext(actors, ui) : null;
  return { housing: lifestyleOn() ? housingContext(actors) : null, scope, downtime };
}

/** Context for the Downtime section alone (the "cpr-sam-pclife.downtime" partial). */
export function downtimePanelContext(actors, ui) {
  if ( ui ) ui.participants = () => actors;
  return downtimeContext(actors, ui ?? newDowntimeUI());
}

/**
 * After each render of the panel: the Lifestyle & Housing cards and their GM buttons, then the Downtime section.
 * @param {HTMLElement} root
 * @param {object} ui              state from newDowntimeUI()
 * @param {() => void} rerender
 * @param {() => Actor[]} actors   the characters a Lifestyle bill proposes lines for
 */
export function activateLife(root, ui, rerender, actors) {
  if ( lifestyleOn() ) activateHousing(root, actors);
  activateDowntime(root, ui, rerender);
}

/** Re-render the Downtime window (PC Life windows and other modules' views redraw through their own hooks). */
export function renderDowntimeApp() {
  foundry.applications.instances.get(APP_ID)?.render();
}

/**
 * init: the hidden Downtime settings, the activities menu, and the Downtime window's redraws.
 * @param {Function} refresh  redraws every view of Downtime (fires cpr-sam-pclife.downtimeChanged for other modules)
 */
export function registerDowntime(refresh) {
  registerDowntimeSettings(() => refresh());
  game.settings.registerMenu(MODULE_ID, "editActivities", {
    name: "PCLIFE.settings.menu.editActivities.name", label: "PCLIFE.settings.menu.editActivities.label",
    hint: "PCLIFE.settings.menu.editActivities.hint", icon: "fa-solid fa-list-check", restricted: true,
    type: class extends ApplicationV2 {
      async render() {
        activitiesDialog();
        return this;
      }
    }
  });
  registerDowntimeHooks();
}

/** Keep the open Downtime window current when a shown character changes, Lifestyle changes, or the calendar moves. */
function registerDowntimeHooks() {
  const refresh = doc => {
    const actor = doc instanceof Actor ? doc : doc?.parent;
    if ( !(actor instanceof Actor) ) return;
    foundry.applications.instances.get(APP_ID)?.refreshFor(actor);
  };
  for ( const hook of ["createActiveEffect", "deleteActiveEffect"] ) Hooks.on(hook, refresh);
  // A schedule change (submitted, edited) re-renders the whole window: the GM sees every character's status.
  Hooks.on("updateActor", (actor, changes) => {
    if ( foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`) ) renderDowntimeApp();
    else refresh(actor);
  });
  // HQ changes (tenancy, Morale Boost discount) change housing and bills too.
  Hooks.on("updateJournalEntry", entry => {
    if ( entry.flags?.["cpr-hq"] ) renderDowntimeApp();
  });
  Hooks.on(`${MODULE_ID}.lifestyleChanged`, renderDowntimeApp);
  // Downtime tracks time from the last settled date: the calendar only needs redraws.
  Hooks.on(SC_DATE_HOOK, foundry.utils.debounce(renderDowntimeApp, 1000));
}
