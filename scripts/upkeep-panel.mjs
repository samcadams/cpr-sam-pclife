/**
 * The Upkeep panel (`api.panels.upkeep`, T301): a character's tracked gear that needs attention, or all of it, each
 * row with its status, the same tags Sam's CPR Sheet puts on gear rows, and what this user may do about it (the
 * skin's upkeep dialog's actions: the owner rolls the check once time is booked, checks for damage and clears a
 * malfunction; the GM also sets the condition, hides it from players, rolls a malfunction, books time, counts it as
 * maintained or exempts it).
 */

import { rule } from "./rules.mjs";
import { upkeepAPI as api } from "./upkeep.mjs";

const loc = (key) => game.i18n.localize(`PCLIFE.upkeep.panel.${key}`);

/** Upkeep states that want the player's attention (same test as the skin's gear tab). */
const needsAttention = (s) => !!s && (["due", "neglected", "pending"].includes(s.state) || !!s.condition || !!s.malfunction);

/** The skin's gear-row tags; a condition the GM hides is dashed, with an eye-slash. */
function tags(s) {
  const tag = (cls, icon, key, secret = false) => ({
    cls: `uk ${cls} ${secret && s.hidden ? "uk-hidden" : ""}`, icon: secret && s.hidden ? "fa-solid fa-eye-slash" : icon, label: loc(key)
  });
  const out = [];
  if (s.malfunction) out.push(tag("uk-bad", "fa-solid fa-triangle-exclamation", "malfunction", true));
  if (s.beyondRepair) out.push(tag("uk-dead", "fa-solid fa-skull", "beyond", true));
  else if (s.destroyed) out.push(tag("uk-dead", "fa-solid fa-burst", "destroyed", true));
  else if (s.damaged) out.push(tag("uk-bad", "fa-solid fa-heart-crack", "damaged", true));
  if (s.state === "pending") out.push(tag("uk-info", "fa-solid fa-dice-d10", "check"));
  else if (s.state === "neglected") out.push(tag("uk-alert", "fa-solid fa-toolbox", "neglected"));
  else if (s.state === "due") out.push(tag("uk-warn", "fa-solid fa-toolbox", "due"));
  return out;
}

function actions(item, s, gm) {
  const out = [];
  const add = (action, icon, label, cls = "") => out.push({ action, icon, label, cls });
  if ((s.pending || gm) && !s.broken) add("check", "fa-solid fa-dice-d10", game.i18n.format("PCLIFE.upkeep.panel.roll", { dv: s.dv, skill: s.skill }), "primary");
  if (item.isOwner) add("inspect", "fa-solid fa-magnifying-glass", game.i18n.format("PCLIFE.upkeep.panel.inspect", { dv: s.inspectDV, skill: s.skill }));
  if (s.malfunction && item.isOwner) add("clear", "fa-solid fa-eraser", loc("clear"));
  if (gm) {
    if (s.damaged) add("malfunction", "fa-solid fa-triangle-exclamation", loc("rollMalfunction"));
    if (!s.pending && !s.broken) add("allot", "fa-solid fa-clock", loc("allot"));
    if (!s.broken) add("done", "fa-solid fa-circle-check", loc("markDone"));
    add("exempt", "fa-solid fa-ban", loc(s.exempt ? "unexempt" : "exempt"));
  }
  return out;
}

const CONDITIONS = [["", "fa-solid fa-circle-check", "fine"], ["damaged", "fa-solid fa-heart-crack", "damaged"],
  ["destroyed", "fa-solid fa-burst", "destroyed"], ["beyond", "fa-solid fa-skull", "beyond"]];

function upkeepContext(actor, ui) {
  const gm = game.user.isGM;
  const tracked = api.list(actor);
  const listed = ui.all ? tracked : tracked.filter(needsAttention);
  const rows = listed.map((s) => {
    const item = actor.items.get(s.id);
    return {
      id: s.id, name: s.name, img: item.img, state: s.state, label: s.label,
      condition: (s.condition && !s.broken) ? s.conditionLabel : "",
      lines: s.summary.split("\n"),
      malfunction: s.malfunction ? { title: `${s.tableName} ${s.malfunction.face}`, text: s.malfunction.text } : null,
      hint: (!s.pending && !gm && s.needs) ? loc("bookHint") : "",
      tags: tags(s),
      actions: actions(item, s, gm),
      conditions: gm ? CONDITIONS.map(([value, icon, key]) => ({ value, icon, label: loc(key), active: (s.condition ?? "") === value })) : null,
      hidden: s.hidden
    };
  });
  const attention = tracked.filter(needsAttention).length;
  return {
    rows, gm, all: ui.all, attention, total: tracked.length,
    empty: rows.length ? "" : loc(tracked.length ? "nothing" : "none")
  };
}

async function run(item, actor, action, button, event) {
  const s = api.status(item);
  if (!s) return;
  switch (action) {
    case "check": return api.check(item, { roller: actor, event });
    case "inspect": return api.inspect(item, { roller: actor, event });
    case "clear": return api.clearMalfunction(item);
    case "cond": return api.setCondition(item, button.dataset.cond || null);
    case "malfunction": return api.rollMalfunction(item);
    case "allot": return api.allotTime(item);
    case "done": return api.markMaintained(item);
    case "exempt": return api.setExempt(item, !s.exempt);
  }
}

export const upkeepPanel = {
  partial: "cpr-sam-pclife.upkeep",
  available: (actor) => rule("upkeep") && actor?.type === "character",
  newUI: (actor) => ({ actorUuid: actor.uuid, all: false }),
  context: (actor, ui) => upkeepContext(actor, ui),
  activate: (element, ui, rerender) => {
    const actor = fromUuidSync(ui.actorUuid);
    if (!actor) return;
    const root = element.querySelector(".cpr-pclife-upkeep");
    if (!root) return;
    root.addEventListener("click", (event) => {
      const show = event.target.closest("[data-uk-show]");
      if (show) {
        ui.all = show.dataset.ukShow === "all";
        return rerender();
      }
      const button = event.target.closest("[data-uk]");
      const item = actor.items.get(button?.closest("[data-item-id]")?.dataset.itemId);
      if (!item) return;
      event.preventDefault();
      run(item, actor, button.dataset.uk, button, event);
    });
    for (const box of root.querySelectorAll("[data-uk-hide]")) {
      box.addEventListener("change", (event) => {
        const item = actor.items.get(box.closest("[data-item-id]")?.dataset.itemId);
        if (item) api.setHidden(item, event.target.checked);
      });
    }
  }
};
