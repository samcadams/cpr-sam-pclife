/**
 * The Tech Workshop (moved from cpr-hq, T301): api.panels.workshop, api.workshop, and the GM's "Review" button on
 * new-project notices (old cpr-hq cards too).
 */
import { rule } from "../rules.mjs";
import { isTech, benchSize, workshopData, bankDowntime } from "./model.mjs";
import { newWorkshopUI, workshopContext, activateWorkshop } from "./ui.mjs";
import { registerHQ } from "./hq.mjs";
import { registerImageSocket } from "./images.mjs";

/** A character gets the Workshop when the switch is on and they have one of the Workshop Roles. */
const available = (actor) => rule("workshop") && isTech(actor);

export const workshopPanel = {
  partial: "cpr-sam-pclife.ws-panel",
  available,
  newUI: (actor) => newWorkshopUI(actor.uuid),
  context: (actor, ui) => workshopContext(actor, ui),
  activate: (element, ui, rerender) => activateWorkshop(element, ui, rerender)
};

/**
 * api.workshop: for the HQ module (CPR HQ) and macros.
 *  - enabled(), available(actor), isTech(actor), benchSize(actor), data(actor)
 *  - registerHQ(provider): bench slots and the Workshop card (see hq.mjs)
 *  - bankDowntime(actor, hours): a settled downtime round's Tech hours become the bank (GM)
 *  - newUI / context / activate: the panel, for an HQ page (context with `inHQ: true` hides the HQ card)
 */
export const workshopAPI = {
  enabled: () => !!rule("workshop"),
  available,
  isTech,
  benchSize,
  data: workshopData,
  registerHQ,
  bankDowntime,
  partial: workshopPanel.partial,
  newUI: newWorkshopUI,
  context: workshopContext,
  activate: activateWorkshop
};

export function registerWorkshopHooks(open) {
  Hooks.once("ready", registerImageSocket);
  // "Review" on the GM's notice of a new project; cpr-hq's cards before 2.0.0 carry data-cpr-hq-workshop.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = html instanceof HTMLElement ? html : html[0];
    root?.querySelector("[data-pclife-workshop], [data-cpr-hq-workshop]")?.addEventListener("click", async (event) => {
      const el = event.currentTarget;
      const actor = await fromUuid(el.dataset.pclifeWorkshop ?? el.dataset.cprHqWorkshop);
      if (actor) open(actor, "workshop");
    });
  });
}
