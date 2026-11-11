/**
 * The PC Life window: one per character, a tab per api.panels entry that applies to them, each showing the
 * same panel Sam's CPR Sheet embeds in its tabs. Opened from the system sheet's header buttons.
 */
import { MODULE_ID } from "./rules.mjs";
import { themeWindow } from "./theme.mjs";
import { holdRender } from "./downtime/timeline.mjs";

/** Panels without a tab of their own open the tab that shows them. */
const TAB_ALIASES = { lifestyle: "life", downtime: "life" };

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class PCLifeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super({ ...options, id: PCLifeApp.idFor(actor) });
    this.actor = actor;
    /** Per-panel UI state, kept across renders. */
    this.panelUI = {};
    this.tab = null;
  }

  static DEFAULT_OPTIONS = {
    classes: ["cpr-pclife", "cpr-pclife-window"],
    window: { icon: "fa-solid fa-id-card", resizable: true },
    position: { width: 780, height: 640 },
    actions: { tab: PCLifeApp.#onTab }
  };

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/pclife.hbs`, scrollable: [".cpr-pclife-body"] } };

  static idFor(actor) {
    return `cpr-sam-pclife-${actor.id}`;
  }

  /** Open (or bring up) a character's window, on one panel's tab. */
  static open(actor, tab = null) {
    const app = foundry.applications.instances.get(PCLifeApp.idFor(actor)) ?? new PCLifeApp(actor);
    if (tab) app.tab = TAB_ALIASES[tab] ?? tab;
    app.render({ force: true });
    if (app.rendered) app.bringToFront();
    return app;
  }

  get title() {
    return game.i18n.format("PCLIFE.window.title", { name: this.actor.name });
  }

  render(options, _options) {
    // Wait while a Downtime timeline bar is being dragged (see holdRender).
    if (holdRender(this, options)) return Promise.resolve(this);
    return super.render(options, _options);
  }

  /** The panels that get a tab for this character: [key, panel]. */
  _panels() {
    return Object.entries(game.modules.get(MODULE_ID).api.panels).filter(([key, panel]) => {
      if (panel.tab === false) return false;
      try {
        return panel.available(this.actor);
      } catch (err) {
        console.error(`${MODULE_ID} | ${key} panel failed`, err);
        return false;
      }
    });
  }

  async _prepareContext() {
    const panels = this._panels();
    if (!panels.some(([key]) => key === this.tab)) this.tab = panels[0]?.[0] ?? null;
    const tabs = panels.map(([key, p]) => ({ key, label: game.i18n.localize(p.label), icon: p.icon, active: key === this.tab }));
    const active = panels.find(([key]) => key === this.tab)?.[1];
    if (!active) return { tabs, panel: null };
    this.panelUI[this.tab] ??= active.newUI(this.actor);
    return { tabs, panel: { key: this.tab, partial: active.partial, context: await active.context(this.actor, this.panelUI[this.tab]) } };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    themeWindow(this.element);
    const element = this.element.querySelector("[data-pclife-panel]");
    if (!element) return;
    const key = element.dataset.pclifePanel;
    try {
      game.modules.get(MODULE_ID).api.panels[key]?.activate(element, this.panelUI[key], () => this.render());
    } catch (err) {
      console.error(`${MODULE_ID} | ${key} panel listeners failed`, err);
    }
    // System sheet controls inside a panel (the Rep ledger, Facedown): on a sheet the system's own listeners
    // handle them, here the character's sheet does.
    element.querySelector(".reputation-open-ledger")?.addEventListener("click", () => this.actor.sheet.showLedger("reputation"));
    for (const roll of element.querySelectorAll(".rollable[data-roll-type]")) {
      roll.addEventListener("click", (event) => {
        event.preventDefault();
        this.actor.sheet._onRoll(event);
      });
    }
  }

  static #onTab(_event, target) {
    this.tab = target.dataset.tab;
    this.render();
  }
}
