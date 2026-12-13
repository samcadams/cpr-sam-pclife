import { hasHQ, hqRank, hqCard, activateHQ } from "./hq.mjs";
import {
  PROJECT_TYPES, techProfile, benchSize, workshopData, benchPlan, workable,
  needsRoll, checkAt, halfwayDue, materialsOk, resolveRoll,
  checkBonus, canLinkItem, proposeProject, reviseProject, deleteProject, linkItem, benchProject, unbenchProject, work,
  rollProject, startPrototype, reviewProject, adjustProgress, finishProject, designsOf, fabricationOf, fabricateAgain
} from "./model.mjs";
import { projectDialog, reviewDialog, bankDialog } from "./dialogs.mjs";

/**
 * The Workshop panel (api.panels.workshop): the PC Life window's and Sam's CPR Sheet's Workshop tab, and CPR HQ's
 * Workshop page. `ui` is per-view state: {actorUuid, hours, view, open, filter, sort}.
 */

const loc = key => game.i18n.localize(key);
const DRAG_TYPE = "cpr-hq-ws-project";

export function newWorkshopUI(actorUuid = null) {
  return { actorUuid, hours: null, view: "active", open: null, filter: "all", sort: null };
}

/** The column sorts: sorted lists are flat, ascending on these keys. A hidden DV sorts as no DV. */
const SORTS = {
  name: v => v.name.toLowerCase(),
  dv: v => -((v.approved && v.showDV && v.dv) || -1),
  chance: v => -(v.chance ?? -1),
  hours: v => (v.hours ? v.remaining : Infinity)
};

/**
 * Chance (%) that bonus + 1d10 beats the DV, counting CP:R criticals: a 10 adds a second d10, a 1 subtracts one.
 * Every pair (first die, second die) is one of 100 equally likely outcomes; the second die only matters on a 10 or 1.
 */
export function successChance(bonus, dv) {
  let wins = 0;
  for ( let face = 1; face <= 10; face++ ) {
    for ( let k = 1; k <= 10; k++ ) {
      const total = bonus + face + ((face === 10) ? k : (face === 1) ? -k : 0);
      if ( total > dv ) wins++;
    }
  }
  return Math.round(wins);
}

/** What a project shows: approved ones are Available (on the shelf) or In progress (on the bench) unless held up. */
function statusOf(p, onBench) {
  if ( p.status !== "approved" ) return p.status;
  if ( p.pendingRoll ) return "rolled";
  if ( needsRoll(p) ) return "ready";
  if ( !materialsOk(p) ) return "materials";
  return onBench ? "active" : "available";
}

/**
 * Where a project is in the Maker process, as steps: propose, GM review, materials (if any are listed), work, the
 * Maker check and done. A project checked halfway (inventions, by default) has a second stretch of work after the check.
 * @param {object} p           The project (a new one has no id yet)
 * @param {string} [status]    statusOf(); defaults to the project's own
 * @returns {{steps: {key, label, who, state}[], next: string, status: string}}
 */
export function processSteps(p, status) {
  status ??= p.id ? statusOf(p, false) : "draft";
  const invent = p.type === "invent";
  // Checked halfway: by the table rule, or already (the rule changed after its check).
  const twoStage = halfwayDue(p) || !!p.checked;
  const keys = ["propose", "review"];
  if ( p.materials ) keys.push("materials");
  keys.push("work", twoStage ? "halfway" : "check");
  if ( twoStage ) keys.push("finishWork");
  keys.push("done");
  const at = {
    draft: "propose", returned: "propose", pending: "review", materials: "materials",
    available: p.checked ? "finishWork" : "work",
    active: p.checked ? "finishWork" : "work",
    ready: halfwayDue(p) ? "halfway" : "check", rolled: halfwayDue(p) ? "halfway" : "check",
    complete: "done"
  }[status] ?? "propose";
  const current = p.finished ? keys.length : keys.indexOf(at);
  const gm = new Set(["review", "materials"]);
  const steps = keys.map((key, i) => ({
    key,
    label: loc(`PCLIFE.workshop.step.${key}`),
    who: loc(gm.has(key) ? "PCLIFE.workshop.who.gm" : "PCLIFE.workshop.who.tech"),
    state: (i < current) ? "done" : (i === current) ? "current" : "todo"
  }));
  const nextKey = (status === "available") ? "available" : (status === "complete" && invent) ? "completeInvent" : status;
  return { steps, status, next: p.finished ? loc("PCLIFE.workshop.next.finished") : loc(`PCLIFE.workshop.next.${nextKey}`) };
}

function projectView(actor, p, { benchIndex, owner, open }) {
  const type = PROJECT_TYPES[p.type];
  const status = statusOf(p, benchIndex >= 0);
  // The GM may keep a DV secret: players see no DV, and so no chance either.
  const showDV = !p.hideDV || game.user.isGM;
  const hours = Number(p.hours) || 0;
  const progress = Math.min(Number(p.progress) || 0, hours || Infinity);
  const bonus = checkBonus(actor, p);
  const approved = (p.status === "approved") || (p.status === "complete");
  const last = p.attempts?.at(-1);
  // Projects checked halfway (inventions, by default): the bar shows where.
  const halfway = halfwayDue(p) && hours ? checkAt(p) : null;
  const chance = approved && p.dv && showDV ? successChance(bonus.total, p.dv) : null;
  const pending = p.pendingRoll;
  const pendingText = pending ? game.i18n.format(game.user.isGM ? "PCLIFE.workshop.pendingGM" : "PCLIFE.workshop.pendingPlayer",
      { total: pending.total, dv: pending.dv, verdict: loc(pending.total > pending.dv ? "PCLIFE.workshop.beatsDV" : "PCLIFE.workshop.missesDV") }) : "";
  return {
    ...p,
    process: processSteps(p, status),
    typeLabel: loc(`PCLIFE.workshop.type.${p.type}`),
    icon: type.icon,
    color: type.color,
    status,
    statusLabel: (status === "active") ? loc(`PCLIFE.workshop.onSlot.${benchIndex}`) : loc(`PCLIFE.workshop.status.${status}`),
    open,
    // The row's buttons sit beside the note, so the sentence doesn't lead into them.
    rowNote: pending ? pendingText.replace(/:$/, "") : (status === "returned") ? p.gmNote : "",
    categoryLabel: p.category ? loc(`PCLIFE.workshop.cat.${p.category}`) : "",
    upgradeLabel: p.upgrade ? loc(`PCLIFE.workshop.up.${p.upgrade}`) : "",
    specialty: type.specialty,
    approved,
    showDV,
    dvHiddenIcon: !!p.hideDV && game.user.isGM,
    pending: pending ? { total: pending.total, text: pendingText } : null,
    canResolve: game.user.isGM && !!pending,
    needsMaterials: (p.status === "approved") && !materialsOk(p),
    hours, progress,
    pct: hours ? Math.round((progress / hours) * 100) : 0,
    remaining: Math.max(0, hours - progress),
    bonus: bonus.total,
    bonusTip: bonus.parts.map(([label, n]) => `${label} ${n}`).join(" + "),
    chance,
    chanceClass: (chance === null) ? "" : (chance >= 70) ? "ws-odds-high" : (chance >= 40) ? "ws-odds-mid" : "ws-odds-low",
    chanceTip: (chance !== null) ? game.i18n.format("PCLIFE.workshop.chanceTip", { bonus: bonus.total, dv: p.dv }) : "",
    halfway,
    halfwayPct: halfway ? Math.round((halfway / hours) * 100) : null,
    checked: !!p.checked,
    attemptsCount: p.attempts?.length ?? 0,
    lastAttempt: last ? game.i18n.format(last.success ? "PCLIFE.workshop.lastSuccess" : "PCLIFE.workshop.lastFail", { total: last.total })
      + (showDV && last.dv ? ` (DV ${last.dv})` : "") : "",
    benchIndex,
    onBench: benchIndex >= 0,
    benchLabel: benchIndex >= 0 ? loc(`PCLIFE.workshop.slot.${benchIndex}`) : "",
    workable: workable(p),
    canBench: owner && workable(p),
    canUnbench: owner && (benchIndex >= 0),
    noWorkshop: !!type.noWorkshop,
    canDrop: owner && canLinkItem(p),
    awaitingItem: type.gmItem && !p.item && (p.status !== "complete"),
    canEdit: owner && ["pending", "returned"].includes(p.status),
    canReview: game.user.isGM,
    canAdjust: game.user.isGM && (p.status === "approved") && !pending,
    canRoll: owner && (status === "ready"),
    rollLabel: loc(halfway ? "PCLIFE.workshop.rollHalfway" : "PCLIFE.workshop.roll"),
    canDelete: game.user.isGM || (owner && (p.status !== "complete")),
    canPrototype: owner && (p.type === "invent") && (p.status === "complete") && !p.finished,
    canFinish: owner && (p.type !== "invent") && (p.status === "complete") && !p.finished,
    draggable: owner && workable(p)
  };
}

/** A design's row shows what the next run would be: its DV, hours and materials, and the check for Fabricate. */
function designView(actor, design, { owner, open }) {
  const { source, invented, made } = design;
  return {
    ...projectView(actor, { ...fabricationOf(source), id: source.id }, { benchIndex: -1, owner, open }),
    isDesign: true,
    status: "complete",
    statusLabel: loc(`PCLIFE.workshop.kind.${invented ? "invent" : "fabricate"}`),
    made: made ? game.i18n.format("PCLIFE.workshop.madeN", { n: made }) : "",
    completed: source.completed,
    canAgain: owner,
    canBench: false,
    canDelete: game.user.isGM,
    draggable: false
  };
}

/** Context for one Tech's Workshop panel. */
export function workshopContext(actor, ui) {
  if ( !actor ) return { empty: loc("PCLIFE.workshop.noTech") };
  const owner = actor.isOwner;
  const data = workshopData(actor);
  const plan = benchPlan(actor, data);
  const size = benchSize(actor);
  const benchIds = plan.bench.map(p => p?.id ?? null);
  const views = data.projects.map(p => projectView(actor, p, { benchIndex: benchIds.indexOf(p.id), owner, open: ui.open === p.id }));
  const byId = new Map(views.map(v => [v.id, v]));
  const hours = Math.min(ui.hours ?? plan.max, plan.max);

  const slots = Array.from({ length: 3 }, (_, i) => {
    const project = plan.bench[i] ? byId.get(plan.bench[i].id) : null;
    const locked = i >= size;
    return {
      slot: i,
      label: loc(`PCLIFE.workshop.slot.${i}`),
      locked,
      lockText: !locked ? "" : (i === 1 ? loc("PCLIFE.workshop.slotNeedsWorkshop") : loc("PCLIFE.workshop.slotNeedsUpgrade")),
      project,
      gain: project ? plan.gets(plan.bench[i], i, hours) : 0,
      idle: project && (i > 0) && workable(plan.bench[i]) && !plan.gets(plan.bench[i], i, Math.max(1, hours)),
      idleText: project && (i > 0) ? loc(plan.echoes ? "PCLIFE.workshop.repairNoEcho" : "PCLIFE.workshop.mainIsRepair") : ""
    };
  });
  // Every slot the HQ could give, in one row: the next locked one shows what an upgrade would add (none without an
  // HQ module).
  const bench = slots.filter(s => !s.locked || (hasHQ() && (s.slot === size)));

  // Active: everything not finished. Designs: what can be made again, then finished upgrades and repairs.
  const active = views.filter(v => !v.finished);
  const types = [...new Set(active.map(v => v.type))];
  const filter = types.includes(ui.filter) ? ui.filter : "all";
  const shown = active.filter(v => (filter === "all") || (v.type === filter));
  const designs = designsOf(data).map(d => designView(actor, d, { owner, open: ui.open === d.source.id }));
  const finishedWork = views.filter(v => v.finished && !["invent", "fabricate"].includes(v.type))
    .map(v => ({ ...v, statusLabel: loc(`PCLIFE.workshop.kind.${v.type}`) }));
  const sortKey = SORTS[ui.sort];
  const group = (...statuses) => shown.filter(v => statuses.includes(v.status));
  const ctx = {
    actor: { uuid: actor.uuid, name: actor.name, img: actor.img },
    owner, isGM: game.user.isGM,
    profile: techProfile(actor),
    bank: data.bank,
    bench,
    hasWorkshop: hqRank(actor) > 0,
    work: {
      max: plan.max, hours,
      disabled: !owner || !plan.max,
      reason: !plan.main ? loc("PCLIFE.workshop.noMain") : !workable(plan.main) ? loc("PCLIFE.workshop.mainBlocked") : "",
      stop: plan.stop ? game.i18n.format("PCLIFE.workshop.stopAt", { n: plan.max, name: plan.stop.name }) : ""
    },
    view: (ui.view === "designs") ? "designs" : "active",
    activeCount: active.length,
    designCount: designs.length + finishedWork.length,
    filters: (types.length > 1) ? ["all", ...types].map(id => ({
      id,
      active: id === filter,
      label: (id === "all") ? loc("PCLIFE.workshop.filterAll") : loc(`PCLIFE.workshop.type.${id}`),
      icon: PROJECT_TYPES[id]?.icon,
      color: PROJECT_TYPES[id]?.color
    })) : [],
    sort: sortKey ? ui.sort : null,
    sorted: sortKey ? [...shown].sort((a, b) => { const [x, y] = [sortKey(a), sortKey(b)]; return (x < y) ? -1 : (x > y) ? 1 : 0; }) : null,
    groups: [
      { id: "ready", label: loc("PCLIFE.workshop.group.ready"), icon: "fa-solid fa-dice-d10", projects: group("ready", "rolled", "complete") },
      { id: "active", label: loc("PCLIFE.workshop.group.active"), icon: "fa-solid fa-hammer", projects: group("active") },
      { id: "available", label: loc("PCLIFE.workshop.group.available"), icon: "fa-solid fa-gears", projects: group("available", "materials") },
      { id: "pending", label: loc("PCLIFE.workshop.group.pending"), icon: "fa-solid fa-hourglass-half", projects: group("pending", "returned") }
    ],
    designs,
    finishedWork,
    projects: views,
    counts: { ready: group("ready").length, pending: group("pending").length },
    hq: hqCard(actor),
    log: data.log.slice(-12).reverse()
  };
  ctx.empty = !views.length;
  return ctx;
}

/* -------------------------------------------- */
/*  Listeners                                   */
/* -------------------------------------------- */

async function confirm(title, content) {
  return foundry.applications.api.DialogV2.confirm({
    classes: ["cpr-hq-dialog"], window: { title: loc(title) }, content: `<p>${content}</p>`, rejectClose: false, modal: true
  });
}

export function activateWorkshop(root, ui, rerender) {
  const panel = root.querySelector(".ws-panel");
  if ( !panel ) return;
  const actor = fromUuidSync(panel.dataset.actorUuid);
  if ( !actor ) return;
  activateHQ(panel, actor, rerender);
  const projectOf = el => workshopData(actor).projects.find(p => p.id === el.closest("[data-ws-project]")?.dataset.wsProject);

  panel.addEventListener("click", async event => {
    const button = event.target.closest("[data-ws-action]");
    if ( !button || button.disabled ) return;
    event.preventDefault();
    event.stopPropagation();
    const project = projectOf(button);
    switch ( button.dataset.wsAction ) {
      case "toggleRow":
        ui.open = (ui.open === project?.id) ? null : project?.id;
        return rerender();
      case "view":
        ui.view = button.dataset.value;
        ui.open = null;
        return rerender();
      case "filter":
        ui.filter = button.dataset.value;
        return rerender();
      case "sort":
        ui.sort = (ui.sort === button.dataset.value) ? null : button.dataset.value;
        return rerender();
      case "again":
        ui.view = "active";
        return project && fabricateAgain(actor, project.id);
      case "new": {
        const input = await projectDialog(actor);
        return input && proposeProject(actor, input);
      }
      case "edit": {
        const input = project && await projectDialog(actor, project);
        return input && reviseProject(actor, project.id, input);
      }
      case "review": {
        const result = project && await reviewDialog(actor, project);
        return result && reviewProject(actor, project.id, result.input, result.status);
      }
      case "delete": {
        const ok = project && await confirm("PCLIFE.workshop.delete", game.i18n.format("PCLIFE.workshop.deleteConfirm", { name: project.name }));
        return ok && deleteProject(actor, project.id);
      }
      case "roll": return project && rollProject(actor, project.id, event);
      case "succeed": return project && resolveRoll(actor, project.id, true);
      case "fail": return project && resolveRoll(actor, project.id, false);
      case "prototype": return project && startPrototype(actor, project.id);
      case "finish": return project && finishProject(actor, project.id);
      case "bench": {
        // First free slot (the main slot when empty).
        const { bench } = benchPlan(actor);
        const size = benchSize(actor);
        let slot = Array.from({ length: size }, (_, i) => i).find(i => !bench[i]);
        if ( slot === undefined ) slot = 0;
        return project && benchProject(actor, project.id, slot);
      }
      case "unbench": return project && unbenchProject(actor, project.id);
      // GM: a click is 1 hour, shift-click 10.
      case "gmHours": return project && adjustProgress(actor, project.id, Number(button.dataset.delta) * (event.shiftKey ? 10 : 1));
      case "work": {
        const input = panel.querySelector("[data-ws-hours]");
        await work(actor, Number(input?.value) || 0);
        ui.hours = null;
        return;
      }
      case "bank": return bankDialog(actor);
      case "openItem": {
        const item = project?.item && await fromUuid(project.item.uuid);
        return item?.sheet.render(true);
      }
      case "unlinkItem": return project && linkItem(actor, project.id, null);
      case "showImage": {
        const src = button.dataset.src;
        return src && new foundry.applications.apps.ImagePopout(src, { title: button.dataset.title ?? "" }).render(true);
      }
    }
  });

  // Hours to spend: the preview of what each slot gets follows the slider without a re-render.
  for ( const input of panel.querySelectorAll("[data-ws-hours]") ) {
    // Not part of the HQ sheet's form.
    input.addEventListener("change", event => event.stopPropagation());
    input.addEventListener("input", () => {
      const hours = Math.max(0, Math.min(Number(input.value) || 0, Number(input.max) || 0));
      ui.hours = hours;
      for ( const other of panel.querySelectorAll("[data-ws-hours]") ) if ( other !== input ) other.value = hours;
      const plan = benchPlan(actor);
      for ( const gain of panel.querySelectorAll("[data-ws-gain]") ) {
        const i = Number(gain.dataset.wsGain);
        gain.textContent = `+${plan.gets(plan.bench[i], i, hours)}h`;
      }
      const label = panel.querySelector("[data-ws-work-label]");
      if ( label ) label.textContent = game.i18n.format("PCLIFE.workshop.workN", { n: hours });
    });
  }

  // Projects drag onto bench slots; items drag onto projects.
  for ( const card of panel.querySelectorAll("[draggable=true]") ) {
    const id = card.dataset.wsDrag ?? card.dataset.wsProject;
    if ( !id ) continue;
    card.addEventListener("dragstart", event => {
      event.dataTransfer.setData("text/plain", JSON.stringify({ type: DRAG_TYPE, id }));
      panel.classList.add("ws-dragging");
    });
    card.addEventListener("dragend", () => panel.classList.remove("ws-dragging"));
  }
  const dropTarget = (el, onDrop) => {
    el.addEventListener("dragover", event => { event.preventDefault(); el.classList.add("drag-over"); });
    el.addEventListener("dragleave", event => { if ( !el.contains(event.relatedTarget) ) el.classList.remove("drag-over"); });
    el.addEventListener("drop", async event => {
      event.preventDefault();
      event.stopPropagation();
      el.classList.remove("drag-over");
      panel.classList.remove("ws-dragging");
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      await onDrop(data);
    });
  };
  for ( const slot of panel.querySelectorAll("[data-ws-slot]:not(.locked)") ) {
    if ( !actor.isOwner ) continue;
    dropTarget(slot, data => {
      if ( data?.type === DRAG_TYPE ) return benchProject(actor, data.id, Number(slot.dataset.wsSlot));
    });
  }
  for ( const zone of panel.querySelectorAll("[data-ws-item-drop]") ) {
    dropTarget(zone, async data => {
      if ( data?.type === DRAG_TYPE ) {
        // A project dropped on a benched card takes its slot.
        const slot = zone.closest("[data-ws-slot]");
        if ( slot ) return benchProject(actor, data.id, Number(slot.dataset.wsSlot));
        return;
      }
      if ( data?.type !== "Item" ) return;
      const item = await fromUuid(data.uuid);
      const project = projectOf(zone);
      if ( item && project ) return linkItem(actor, project.id, item);
    });
  }
}
