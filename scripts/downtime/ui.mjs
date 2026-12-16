import {
  currentRound, unsettled, settledAt, dayLabel, startRound, releaseRound, cancelRound, missionBlocks, setMission,
  draftFor, saveDraft, unassignedHours, sleepPerDay, hoursByActivity, settleRound, roundParticipants, pastDays, sleepMinimum, HOURS,
  blockSpec, fillGaps, missingDetails, costsOf, parseCost, DAY, daysBehind, shiftDates,
  setRoundEnd, roundBounds, roundOver, dayStart, scheduleBlocks, clippedPlan, missionTook,
  likelyBlocks, setLikely, makeMission, likelyLeftovers, settleNowAt, settleToNow, bankPreview
} from "./model.mjs";
import { timelineView, activateTimeline, blockDialog, blockInfoDialog, blockTip, captionOf } from "./timeline.mjs";
import { dateLabelAt, formatSpan, formatNumber, calendarActive, currentTimestamp } from "../helpers.mjs";
import { activitiesDialog } from "./editor.mjs";
import { applyContext, appliedResults, activateApply } from "./apply.mjs";
import { hasMissionIP, hqMissionIP } from "./hq.mjs";
import { rule } from "../rules.mjs";

/**
 * The Downtime section (top of the Downtime/Lifestyle panel). Hosts (the window and the HQ tab) keep a small UI state
 * object and call `downtimeContext` when rendering and `activateDowntime` afterwards.
 * Buttons use data-dt-action (handled here), so either host works without registering actions.
 */

const loc = key => game.i18n.localize(key);
const PAST_STEP = 7;

export function newDowntimeUI() {
  return { target: null, pastOpen: false, pastLimit: PAST_STEP, pastActor: null, paintMission: false };
}

/** The player's status banner: what's happening with their schedule. */
const BANNER_ICONS = { draft: "fa-solid fa-calendar-plus", submitted: "fa-solid fa-paper-plane", approved: "fa-solid fa-circle-check", returned: "fa-solid fa-rotate-left" };

const STATUS_ICONS = { draft: "fa-solid fa-pen", submitted: "fa-solid fa-paper-plane", approved: "fa-solid fa-check", returned: "fa-solid fa-rotate-left" };

/** "Tue 14:00" for a whole-hour timestamp (24:00 for the end of a day). */
function momentLabel(timestamp, { end = false } = {}) {
  let day = dayStart(timestamp);
  if ( end && (day === timestamp) ) day -= DAY;
  return `${dateLabelAt(day) ?? ""} ${clock((timestamp - day) / 3600)}`.trim();
}
const clock = hour => `${String(Math.round(hour)).padStart(2, "0")}:00`;

/**
 * Review summary for a character's schedule as it counts (mission hours win): unassigned hours, hours per activity,
 * days short on sleep, details still missing, costs to settle by hand, and comments.
 */
function summary(round, actor, plan) {
  const blocks = scheduleBlocks(round, actor, plan);
  const sleep = sleepPerDay(round, blocks);
  const day = b => dayLabel(round.start, Math.floor(b.start / HOURS));
  const missing = missingDetails(blocks);
  const minimum = sleepMinimum();
  return {
    unassigned: unassignedHours(round, blocks),
    totals: hoursByActivity(blocks),
    shortSleep: (() => {
      const days = sleep.map((h, d) => ({ h, label: dayLabel(round.start, d) })).filter(x => (x.h !== null) && (x.h < minimum));
      return days.length ? { n: days.length, tip: days.map(x => `${x.label}: ${x.h}h`).join("<br>") } : null;
    })(),
    missing: missing.length ? { n: missing.length, tip: missing.map(b => `${Handlebars.escapeExpression(blockSpec(b).fullName)} · ${day(b)}`).join("<br>") } : null,
    costs: costSummary(costsOf(round, blocks)),
    notes: onePerGroup(blocks).filter(b => b.notes || b.detail).map(b => ({ name: blockSpec(b).fullName, day: day(b), detail: b.detail, notes: b.notes })),
    banks: bankBars(actor, blocks)
  };
}

/** Banked hours: one bar per bank, what's in it now and what this plan adds ("32 → 108 / 80", "1 due"). */
function bankBars(actor, blocks) {
  return bankPreview(actor, blocks).map(b => {
    const pct = n => Math.min(100, Math.round((n / b.threshold) * 100));
    return {
      name: b.def.name, color: b.def.color, icon: b.def.icon,
      now: pct(b.before), adds: Math.max(0, pct(b.before + b.gained) - pct(b.before)),
      label: game.i18n.format("PCLIFE.downtime.bank.label", { before: b.before, after: b.before + b.gained, threshold: b.threshold }),
      due: b.completions ? game.i18n.format("PCLIFE.downtime.bank.due", { n: b.completions, left: b.after }) : ""
    };
  });
}

/** "In Mission took Tue 14:00–16:00 from Workshop": one line per stretch of the plan a mission covers. */
function tookNotice(round, actor, plan) {
  return missionTook(round, actor, plan).map(t => game.i18n.format("PCLIFE.downtime.took", {
    when: `${dayLabel(round.start, Math.floor(t.start / HOURS))} ${clock(t.start % HOURS)}–${clock(((t.start + t.length - 1) % HOURS) + 1)}`,
    what: blockSpec(t.block).fullName
  }));
}

/** Hours new activities can use: unassigned, plus Sleep (which makes way for anything placed on it). */
function freeHours(sum, blocks) {
  return sum.unassigned + blocks.filter(b => b.activity === "sleep").reduce((n, b) => n + b.length, 0);
}

/** One entry per multi-day activity (its first day), so a 5-day Training lists once. */
function onePerGroup(blocks) {
  const seen = new Set();
  return blocks.filter(b => {
    if ( !b.group ) return true;
    if ( seen.has(b.group) ) return false;
    seen.add(b.group);
    return true;
  });
}

/** "Total costs: 650eb" (with "+" when a cost can run higher), and the lines behind it. */
function costSummary(lines) {
  if ( !lines.length ) return null;
  const parsed = lines.map(l => parseCost(l.cost));
  const total = parsed.reduce((sum, p) => sum + p.value, 0);
  return { lines, total: `${formatNumber(total)}eb${parsed.some(p => p.extra) ? "+" : ""}` };
}

/**
 * @param {Actor[]} actors  Characters this view covers (participants)
 * @param {object} ui       State from newDowntimeUI()
 */
export function downtimeContext(actors, ui) {
  const isGM = game.user.isGM;
  const round = currentRound();
  const { days: unsettledDays, seconds } = unsettled();
  const settled = settledAt();
  const ctx = {
    isGM, unsettledDays, missionIP: isGM && hasMissionIP(),
    // The GM can open downtime up to any hour, past or future (T358).
    canStart: isGM && (settled !== null) && calendarActive(),
    // Less than a day isn't worth mentioning (e.g. the hour since a round was settled).
    pendingLabel: seconds >= DAY ? formatSpan(seconds) : null,
    settledLabel: settled !== null ? dateLabelAt(settled) : null,
    // Simple Calendar turned back past the settled date: nothing settles until it catches up (or the GM shifts dates).
    behindLabel: isGM && daysBehind() ? game.i18n.format("PCLIFE.downtime.behind", { n: daysBehind() }) : null,
    round: null, past: pastContext(actors, ui), applyRounds: applyContext(actors)
  };
  if ( !round ) return ctx;

  const { startAt, endAt } = roundBounds(round);
  const over = roundOver(round);
  // Missions are painted in planning, or while the round is open (live scenes, T358).
  const painting = isGM && ((round.status === "planning") || !!ui.paintMission);
  ctx.round = {
    status: round.status, planning: round.status === "planning", open: round.status === "open", days: round.days,
    range: `${momentLabel(startAt)} – ${momentLabel(endAt, { end: true })}`, endLabel: momentLabel(endAt, { end: true }),
    over, painting, canPaint: round.status === "open", weekOver: isGM && (round.status === "open") && over,
    // Settle the hours up to the clock and keep the rest of the week open.
    canSettleNow: isGM && (round.status === "open") && !over && (settleNowAt(round) !== null),
    paintLabel: loc(painting ? "PCLIFE.downtime.paintDone" : "PCLIFE.downtime.paintMission")
  };

  if ( isGM ) {
    ctx.participants = actors.map(a => {
      const draft = draftFor(a, round);
      return { uuid: a.uuid, name: a.name, status: draft.status, icon: STATUS_ICONS[draft.status],
        statusLabel: loc(`PCLIFE.downtime.status.${draft.status}`), custom: !!round.missionFor?.[a.uuid], changed: draft.changed };
    });
    ctx.allApproved = ctx.participants.length && ctx.participants.every(p => p.status === "approved");
    if ( painting ) {
      // Planning (or painting live scenes): the GM blocks out In Mission for the party, or overrides one character.
      const target = actors.find(a => a.uuid === ui.target) ?? null;
      ctx.target = target?.uuid ?? "party";
      ctx.targetName = target?.name ?? loc("PCLIFE.downtime.party");
      ctx.targetCustom = !!(target && round.missionFor?.[target.uuid]);
      // In Mission and Likely Busy pills in one palette (T360). A character on the party's mission can't paint In
      // Mission (locked underneath); their own Likely Busy adds to the party's (drawn behind).
      const missions = target ? (round.missionFor?.[target.uuid] ?? null) : (round.mission ?? []);
      const own = target ? (round.likelyFor?.[target.uuid] ?? []) : (round.likely ?? []);
      ctx.timeline = timelineView(round, {
        blocks: [...(missions ?? []), ...own], locked: missions ? [] : (round.mission ?? []),
        likely: target ? (round.likely ?? []) : [], editable: true, mode: "paint", missionEditable: !!missions
      });
      // The party's mission is saved with no character.
      ctx.timelineTarget = target?.uuid ?? "";
    } else {
      const target = actors.find(a => a.uuid === ui.target) ?? actors[0];
      if ( target ) {
        const draft = draftFor(target, round);
        const mission = missionBlocks(round, target.uuid);
        ctx.target = target.uuid;
        ctx.targetName = target.name;
        ctx.draft = { ...draft, statusLabel: loc(`PCLIFE.downtime.status.${draft.status}`) };
        ctx.summary = summary(round, target, draft.blocks);
        ctx.took = tookNotice(round, target, draft.blocks);
        ctx.timeline = timelineView(round, { blocks: draft.blocks, locked: mission, likely: likelyBlocks(round, target.uuid), editable: true, mode: "schedule", actor: target, free: freeHours(ctx.summary, clippedPlan(round, target, draft.blocks)) });
        ctx.timelineTarget = target.uuid;
      }
    }
    return ctx;
  }

  // Player: their own character's schedule once the GM releases the round.
  if ( round.status !== "open" ) return ctx;
  const mine = actors.filter(a => a.isOwner);
  const target = mine.find(a => a.uuid === ui.target) ?? mine[0];
  if ( !target ) return ctx;
  const draft = draftFor(target, round);
  const mission = missionBlocks(round, target.uuid);
  ctx.mine = mine.length > 1 ? mine.map(a => ({ uuid: a.uuid, name: a.name, selected: a === target })) : null;
  ctx.target = target.uuid;
  ctx.targetName = target.name;
  ctx.draft = { ...draft, statusLabel: loc(`PCLIFE.downtime.status.${draft.status}`) };
  const editable = ["draft", "returned"].includes(draft.status);
  ctx.banner = { icon: BANNER_ICONS[draft.status], title: loc(`PCLIFE.downtime.banner.${draft.status}`) };
  ctx.summary = summary(round, target, draft.blocks);
  ctx.took = tookNotice(round, target, draft.blocks);
  ctx.timeline = timelineView(round, { blocks: draft.blocks, locked: mission, likely: likelyBlocks(round, target.uuid), editable, mode: "schedule", actor: target, free: freeHours(ctx.summary, clippedPlan(round, target, draft.blocks)) });
  ctx.timelineTarget = target.uuid;
  // Every hour must be accounted for (table rule) and every detail given before submitting: offer to fill the rest with Freetime.
  ctx.canSubmit = editable;
  ctx.needsFill = editable && rule("requireFullDay") && (ctx.summary.unassigned > 0);
  ctx.blockedSubmit = editable && !ctx.needsFill && !!ctx.summary.missing;
  return ctx;
}

/** Past Days: collapsed by default; a few days at a time; the GM picks the character. */
function pastContext(actors, ui) {
  const options = game.user.isGM ? actors : actors.filter(a => a.isOwner);
  const actor = options.find(a => a.uuid === ui.pastActor) ?? options[0];
  const past = { open: ui.pastOpen, choices: options.map(a => ({ uuid: a.uuid, name: a.name, selected: a === actor })) };
  ui.pastShown = actor?.uuid ?? null;
  if ( !ui.pastOpen || !actor ) return past;
  const { days, more } = pastDays(actor, ui.pastLimit);
  past.more = more;
  past.results = appliedResults(actor);
  past.days = days.map(d => ({
    label: d.label,
    segments: d.blocks.map(b => {
      const spec = blockSpec(b);
      const shown = { ...b, length: b.end - b.start };
      return { left: (b.start / HOURS) * 100, width: ((b.end - b.start) / HOURS) * 100, color: spec.color, icon: spec.icon,
        name: spec.variant?.name ?? spec.name, caption: captionOf(b), tip: blockTip(shown, spec) };
    })
  }));
  return past;
}

/**
 * Wire the section. `rerender` redraws the host (UI-state changes); data changes redraw through hooks.
 */
export function activateDowntime(root, ui, rerender) {
  const section = root.querySelector(".dt-downtime");
  if ( !section ) return;
  activateApply(section);
  const round = currentRound();

  section.addEventListener("change", event => {
    const el = event.target;
    if ( !el.dataset.dtSelect ) return;
    event.stopPropagation();
    if ( el.dataset.dtSelect === "target" ) ui.target = el.value || null;
    if ( el.dataset.dtSelect === "past" ) { ui.pastActor = el.value; ui.pastLimit = PAST_STEP; }
    rerender();
  });

  section.addEventListener("click", async event => {
    const button = event.target.closest("[data-dt-action]");
    if ( !button ) return;
    event.preventDefault();
    const action = button.dataset.dtAction;
    const actor = ui.target ? fromUuidSync(ui.target) : null;
    switch ( action ) {
      case "start": {
        const end = await endDialog(settledAt(), null);
        return (end !== null) && startRound(end);
      }
      case "end": {
        const { startAt, endAt } = roundBounds(round);
        const end = await endDialog(startAt, endAt);
        return (end !== null) && setRoundEnd(end);
      }
      case "paintMission":
        ui.paintMission = !ui.paintMission;
        return rerender();
      case "release": return releaseRound();
      case "cancel": {
        const ok = await confirm("PCLIFE.downtime.cancel", loc("PCLIFE.downtime.cancelConfirm"));
        return ok && cancelRound();
      }
      case "target":
        ui.target = button.dataset.uuid || null;
        return rerender();
      case "customMission":
        return actor && setMission(actor.uuid, foundry.utils.deepClone(round.mission ?? []));
      case "partyMission":
        return actor && setMission(actor.uuid, null);
      case "fill": {
        const target = fromUuidSync(button.dataset.uuid);
        const draft = draftFor(target, round);
        const filler = fillGaps(round, scheduleBlocks(round, target, draft.blocks));
        return saveDraft(target, { blocks: [...draft.blocks, ...filler], status: game.user.isGM ? draft.status : "draft" });
      }
      case "submit": {
        const target = fromUuidSync(button.dataset.uuid);
        const draft = draftFor(target, round);
        const all = scheduleBlocks(round, target, draft.blocks);
        if ( rule("requireFullDay") && unassignedHours(round, all) ) return globalThis.ui.notifications.warn("PCLIFE.downtime.fillFirst", { localize: true });
        if ( missingDetails(all).length ) return globalThis.ui.notifications.warn("PCLIFE.downtime.detailsFirst", { localize: true });
        return saveDraft(target, { status: "submitted" });
      }
      case "pastBlock": {
        const owner = fromUuidSync(ui.pastShown);
        const day = owner && pastDays(owner, ui.pastLimit).days[Number(button.dataset.day)];
        const block = day?.blocks[Number(button.dataset.seg)];
        return block && blockInfoDialog({ ...block, length: block.end - block.start }, day.label);
      }
      case "approve":
        return saveDraft(fromUuidSync(button.dataset.uuid), { status: "approved", note: "" });
      case "return": {
        const target = fromUuidSync(button.dataset.uuid);
        const note = await returnDialog(target.name);
        return (note !== null) && saveDraft(target, { status: "returned", note });
      }
      case "settle":
        // The whole round, not just this view's characters: settling clears the round for everyone (T357).
        // Only once the clock reaches the week's end (T358); before that, "advance" moves it there first.
        if ( !roundOver(round) ) return globalThis.ui.notifications.warn("PCLIFE.downtime.notOver", { localize: true });
        return settleDialog(roundParticipants());
      case "advance":
        return settleDialog(roundParticipants(), { advance: true });
      case "settleNow":
        return settleDialog(roundParticipants(), { toNow: true });
      case "activities":
        return activitiesDialog();
      case "shiftDates":
        return shiftDialog();
      case "missionIP": {
        // The HQ module ends the Practice and says so.
        if ( !await confirm("PCLIFE.downtime.missionIP", loc("PCLIFE.downtime.missionIPConfirm")) ) return;
        return hqMissionIP();
      }
      case "pastToggle":
        ui.pastOpen = !ui.pastOpen;
        return rerender();
      case "pastMore":
        ui.pastLimit += PAST_STEP;
        return rerender();
    }
  });

  // The timeline: mission painting (GM, planning or live) or a character's schedule.
  if ( !round ) return;
  const mode = section.querySelector(".dt-timeline")?.dataset.mode;
  const targetUuid = section.querySelector(".dt-timeline")?.dataset.target || null;
  const target = targetUuid ? fromUuidSync(targetUuid) : null;
  // GM, painting: click a Likely Busy band (the party's, behind a character) to make it In Mission or remove it.
  if ( game.user.isGM && (mode === "paint") ) {
    for ( const band of section.querySelectorAll(".dt-likely") ) {
      band.classList.add("clickable");
      band.addEventListener("click", async () => {
        const found = likelyLeftovers(round).find(l => l.block.id === band.dataset.id);
        if ( !found ) return;
        const result = await likelyDialog(found.block, { editable: false });
        if ( result === "mission" ) return makeMission(found.uuid, found.block.id);
        if ( result === false ) {
          const list = found.uuid ? (round.likelyFor?.[found.uuid] ?? []) : (round.likely ?? []);
          return setLikely(found.uuid, list.filter(b => b.id !== found.block.id));
        }
      });
    }
  }
  activateTimeline(section, {
    save: blocks => {
      if ( mode === "paint" ) return savePaint(targetUuid, blocks);
      if ( !target ) return;
      const draft = draftFor(target, round);
      // Players editing a returned schedule put it back to draft; GM edits keep the status.
      return saveDraft(target, { blocks, status: game.user.isGM ? draft.status : "draft" });
    },
    edit: async block => {
      if ( block.activity !== "likely" ) return blockDialog(block, { actor: target });
      const result = await likelyDialog(block, { editable: true });
      if ( result !== "mission" ) return result;
      await makeMission(targetUuid, block.id);
      return null;
    }
  });
}

/**
 * GM painting: split the timeline's blocks into In Mission and Likely Busy and save only the list that changed
 * (Likely Busy first: In Mission painted over it trims it, see setMission).
 */
async function savePaint(uuid, blocks) {
  const round = currentRound();
  const likely = blocks.filter(b => b.activity === "likely");
  const missions = blocks.filter(b => b.activity !== "likely");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b ?? []);
  if ( !same(likely, uuid ? round.likelyFor?.[uuid] : round.likely) ) await setLikely(uuid, likely);
  if ( !same(missions, uuid ? round.missionFor?.[uuid] : round.mission) ) await setMission(uuid, missions);
}

/** "Thu 20:00–02:00": a stretch of round hours. */
function hoursLabel(round, start, length) {
  return `${dayLabel(round.start, Math.floor(start / HOURS))} ${clock(start % HOURS)}–${clock(((start + length - 1) % HOURS) + 1)}`;
}

/**
 * GM: one Likely Busy run. Editable (painting Likely Busy): length and the note players see. Resolves to
 * {length, notes}, "mission" (Make In Mission), false (remove) or null.
 */
async function likelyDialog(block, { editable }) {
  const esc = Handlebars.escapeExpression;
  let choice = null;
  const data = await foundry.applications.api.DialogV2.wait({
    classes: ["cpr-hq-dialog", "cpr-hq-block-dialog"],
    window: { title: loc("PCLIFE.downtime.likely.name"), icon: "fa-solid fa-hourglass-half" },
    position: { width: 460 },
    content: editable ? `
      <div class="form-group">
        <label>${loc("PCLIFE.downtime.length")}</label>
        <div class="form-fields"><input type="number" name="hours" min="1" step="1" value="${block.length}"> h</div>
      </div>
      <div class="form-group stacked">
        <label>${loc("PCLIFE.downtime.likely.note")}</label>
        <div class="form-fields"><input type="text" name="notes" value="${esc(block.notes ?? "")}" placeholder="${esc(loc("PCLIFE.downtime.likely.noteHint"))}"></div>
      </div>` : `
      <p><strong>${esc(hoursLabel(currentRound(), block.start, block.length))}</strong>${block.notes ? ` · <em>${esc(block.notes)}</em>` : ""}</p>
      <p class="hint">${loc("PCLIFE.downtime.likely.bandHint")}</p>`,
    rejectClose: false,
    modal: true,
    buttons: [
      { action: "delete", label: loc("PCLIFE.downtime.remove"), icon: "fa-solid fa-trash", callback: () => { choice = "delete"; return "delete"; } },
      { action: "mission", label: loc("PCLIFE.downtime.likely.makeMission"), icon: "fa-solid fa-crosshairs", callback: () => { choice = "mission"; return "mission"; } },
      ...(editable ? [{ action: "ok", label: loc("PCLIFE.save"), icon: "fa-solid fa-floppy-disk", default: true,
        callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }] : [])
    ]
  });
  if ( choice === "delete" ) return false;
  if ( choice === "mission" ) return "mission";
  if ( !data || (typeof data !== "object") ) return null;
  return { length: Math.max(1, Math.floor(Number(data.hours) || block.length)), notes: String(data.notes ?? "").trim() };
}

async function confirm(title, content) {
  const result = await foundry.applications.api.DialogV2.confirm({
    classes: ["cpr-hq-dialog"], window: { title: loc(title) }, content: `<p>${content}</p>`, rejectClose: false, modal: true
  });
  return result === true;
}

async function returnDialog(name) {
  const data = await foundry.applications.api.DialogV2.prompt({
    classes: ["cpr-hq-dialog"],
    window: { title: game.i18n.format("PCLIFE.downtime.returnTitle", { name }), icon: "fa-solid fa-rotate-left" },
    content: `<div class="form-group stacked"><label>${loc("PCLIFE.downtime.returnNote")}</label><textarea name="note" rows="3"></textarea></div>`,
    rejectClose: false, modal: true,
    ok: { label: loc("PCLIFE.downtime.return"), icon: "fa-solid fa-rotate-left", callback: (e, b) => b.form.elements.note.value }
  });
  return (data === null || data === undefined) ? null : String(data);
}

/**
 * GM: settle the round. Warn if anyone isn't approved; optionally apply Fatigued for short sleep on the last day.
 * With `advance`, Simple Calendar first moves to the round's end (the clock hasn't reached it yet). With `toNow`, only
 * the hours up to the clock settle and the week stays open (no fatigue: the day isn't over).
 */
async function settleDialog(actors, { advance = false, toNow = false } = {}) {
  const round = currentRound();
  if ( !round ) return;
  const { startAt, endAt } = roundBounds(round);
  const cut = toNow ? settleNowAt(round) : null;
  if ( toNow && (cut === null) ) return globalThis.ui.notifications.warn("PCLIFE.downtime.nothingToSettle", { localize: true });
  const pending = actors.filter(a => draftFor(a, round).status !== "approved");
  // Likely Busy still there (T358 §4a): the GM decides each one; it's never written to history. Up to now: only
  // those starting before the clock (the rest stays on the open week).
  const leftovers = likelyLeftovers(round).filter(({ block }) => !toNow || (round.start + (block.start * 3600) < cut));
  const esc = Handlebars.escapeExpression;
  const likelyRows = leftovers.map(({ uuid, block }, i) => `
    <div class="form-group">
      <label>${esc(hoursLabel(round, block.start, block.length))} · ${esc(uuid ? (fromUuidSync(uuid)?.name ?? "?") : loc("PCLIFE.downtime.party"))}${block.notes ? ` · <em>${esc(block.notes)}</em>` : ""}</label>
      <div class="form-fields"><select name="likely${i}">
        <option value="drop">${loc("PCLIFE.downtime.likely.drop")}</option>
        <option value="mission">${loc("PCLIFE.downtime.likely.makeMission")}</option>
      </select></div>
    </div>`).join("");
  const data = await foundry.applications.api.DialogV2.prompt({
    classes: ["cpr-hq-dialog"],
    window: { title: loc(toNow ? "PCLIFE.downtime.settleNow" : "PCLIFE.downtime.settle"), icon: "fa-solid fa-flag-checkered" },
    content: `
      <p>${toNow ? game.i18n.format("PCLIFE.downtime.settleNowText", { span: formatSpan(cut - startAt), now: momentLabel(cut), end: momentLabel(endAt, { end: true }) })
        : game.i18n.format("PCLIFE.downtime.settleText", { span: formatSpan(endAt - startAt) })}</p>
      ${advance ? `<p><i class="fa-solid fa-forward"></i> ${game.i18n.format("PCLIFE.downtime.advanceText", { end: momentLabel(endAt, { end: true }) })}</p>` : ""}
      ${pending.length ? `<p class="hint"><i class="fa-solid fa-triangle-exclamation"></i> ${game.i18n.format("PCLIFE.downtime.settlePending",
        { names: pending.map(a => Handlebars.escapeExpression(a.name)).join(", ") })}</p>` : ""}
      ${leftovers.length ? `<fieldset class="dt-settle-likely"><legend><i class="fa-solid fa-hourglass-half"></i> ${loc("PCLIFE.downtime.likely.settle")}</legend>
        ${likelyRows}<p class="hint">${loc("PCLIFE.downtime.likely.settleHint")}</p></fieldset>` : ""}
      ${toNow ? "" : `<div class="form-group"><label>${loc("PCLIFE.downtime.applyFatigue")}</label>
        <div class="form-fields"><input type="checkbox" name="fatigue" ${rule("fatigueOnSettle") ? "checked" : ""}></div></div>`}`,
    rejectClose: false, modal: true,
    ok: {
      label: loc(advance ? "PCLIFE.downtime.advance" : toNow ? "PCLIFE.downtime.settleNow" : "PCLIFE.downtime.settle"),
      icon: advance ? "fa-solid fa-forward" : "fa-solid fa-flag-checkered",
      callback: (e, b) => ({ fatigue: !!b.form.elements.fatigue?.checked, likely: leftovers.map((l, i) => b.form.elements[`likely${i}`].value) })
    }
  });
  if ( !data ) return;
  if ( advance ) {
    const now = currentTimestamp();
    if ( Number.isFinite(now) && (now < endAt) ) await SimpleCalendar.api.changeDate({ seconds: endAt - now });
    if ( !roundOver(round) ) return globalThis.ui.notifications.warn("PCLIFE.downtime.notOver", { localize: true });
  }
  for ( const [i, { uuid, block }] of leftovers.entries() ) if ( data.likely[i] === "mission" ) await makeMission(uuid, block.id);
  if ( toNow ) await settleToNow(actors);
  else await settleRound(actors, { applyFatigue: data.fatigue });
}

/**
 * GM: pick where downtime ends, a day and an hour (any length, past or future), with quick picks: "Up to now"
 * (rounded down to the hour), "+1 day" and "+7 days" from the start. Resolves to the end timestamp, or null.
 * @param {number} startAt  The round's first moment (the settled point)
 * @param {number|null} endAt  The current end (moving it), or null (opening)
 */
async function endDialog(startAt, endAt) {
  const now = currentTimestamp();
  const nowHourAt = Number.isFinite(now) ? now - (((now % 3600) + 3600) % 3600) : null;
  const first = dayStart(startAt);
  const upToNow = ((nowHourAt !== null) && (nowHourAt > startAt)) ? nowHourAt : null;
  // Default: the current end; else up to now if that's a day or more; else a week.
  const initial = endAt ?? (((upToNow !== null) && (upToNow - startAt >= DAY)) ? upToNow : startAt + (7 * DAY));
  const last = Math.max(initial, upToNow ?? 0, startAt + (7 * DAY)) + (60 * DAY);
  const dayOptions = [];
  for ( let d = first; d < last; d += DAY ) dayOptions.push(`<option value="${d}">${Handlebars.escapeExpression(dateLabelAt(d) ?? "")}</option>`);
  const hourOptions = Array.from({ length: HOURS }, (_, i) => `<option value="${i + 1}">${clock(i + 1)}</option>`).join("");
  const quick = [
    upToNow !== null ? ["now", upToNow, "PCLIFE.downtime.endNow"] : null,
    ["day", startAt + DAY, "PCLIFE.downtime.endDay"],
    ["week", startAt + (7 * DAY), "PCLIFE.downtime.endWeek"]
  ].filter(Boolean);
  // An end at midnight shows as 24:00 of the day before.
  const pick = ts => {
    let day = dayStart(ts);
    if ( day === ts ) day -= DAY;
    return { day, hour: (ts - day) / 3600 };
  };
  const data = await foundry.applications.api.DialogV2.prompt({
    classes: ["cpr-hq-dialog"],
    window: { title: loc(endAt === null ? "PCLIFE.downtime.start" : "PCLIFE.downtime.endTitle"), icon: "fa-solid fa-calendar-week" },
    content: `
      <p>${game.i18n.format("PCLIFE.downtime.endText", { start: Handlebars.escapeExpression(momentLabel(startAt)) })}</p>
      <div class="form-group"><label>${loc("PCLIFE.downtime.endLabel")}</label>
        <div class="form-fields"><select name="day">${dayOptions.join("")}</select><select name="hour">${hourOptions}</select></div></div>
      <div class="row-actions dt-end-quick">${quick.map(([id, , label]) => `<button type="button" class="btn-sm" data-end="${id}">${loc(label)}</button>`).join("")}</div>
      <p class="hint dt-end-length"></p>`,
    rejectClose: false, modal: true,
    render: (event, { element }) => {
      const form = element.querySelector("form") ?? element;
      const day = form.querySelector("[name=day]");
      const hour = form.querySelector("[name=hour]");
      const length = form.querySelector(".dt-end-length");
      const show = () => {
        const end = Number(day.value) + (Number(hour.value) * 3600);
        length.textContent = (end > startAt) ? game.i18n.format("PCLIFE.downtime.endLength", { span: formatSpan(end - startAt) }) : loc("PCLIFE.downtime.badEnd");
      };
      const set = ts => {
        const p = pick(ts);
        day.value = String(p.day);
        hour.value = String(p.hour);
        show();
      };
      for ( const [id, ts] of quick ) form.querySelector(`[data-end="${id}"]`)?.addEventListener("click", () => set(ts));
      day.addEventListener("change", show);
      hour.addEventListener("change", show);
      set(initial);
    },
    ok: {
      label: loc(endAt === null ? "PCLIFE.downtime.start" : "PCLIFE.downtime.endSave"), icon: "fa-solid fa-calendar-check",
      callback: (e, b) => Number(b.form.elements.day.value) + (Number(b.form.elements.hour.value) * 3600)
    }
  });
  return Number.isFinite(data) ? data : null;
}

/**
 * GM: move every downtime date (settled date, open round, Past Days) by a number of days, and optionally Simple
 * Calendar with them. When the calendar was already turned back past the settled date, offers to catch up to it.
 */
async function shiftDialog() {
  const behind = daysBehind();
  const data = await foundry.applications.api.DialogV2.prompt({
    classes: ["cpr-hq-dialog"],
    window: { title: loc("PCLIFE.downtime.shift"), icon: "fa-solid fa-calendar-days" },
    content: `
      <p>${loc("PCLIFE.downtime.shiftText")}</p>
      ${behind ? `<p class="hint"><i class="fa-solid fa-triangle-exclamation"></i> ${game.i18n.format("PCLIFE.downtime.shiftBehind", { n: behind })}</p>` : ""}
      <div class="form-group"><label>${loc("PCLIFE.downtime.shiftDays")}</label>
        <div class="form-fields"><input type="number" name="days" step="1" value="${behind ? -behind : -7}" autofocus></div>
        <p class="hint">${loc("PCLIFE.downtime.shiftDaysHint")}</p></div>
      <div class="form-group"><label>${loc("PCLIFE.downtime.shiftCalendar")}</label>
        <div class="form-fields"><input type="checkbox" name="calendar" ${behind ? "" : "checked"}></div></div>`,
    rejectClose: false, modal: true,
    ok: {
      label: loc("PCLIFE.downtime.shift"), icon: "fa-solid fa-calendar-days",
      callback: (e, b) => ({ days: Math.trunc(Number(b.form.elements.days.value)), calendar: b.form.elements.calendar.checked })
    }
  });
  if ( !data?.days ) return;
  await shiftDates(data.days, { calendar: data.calendar });
}
