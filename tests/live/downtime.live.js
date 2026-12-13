// Live check for Downtime's move from cpr-hq (T301, Phases 4b and 5): the migration, the panels and api.downtime,
// cpr-hq's forwards gone, the PC Life "Downtime & Lifestyle" tab, the header button, the GM window, the HQ seam
// (upgrade requirements, Mission IP), a real one-day settle (history, settled date, Workshop banking, no cpr-hq
// mirror or re-fired cpr-hq.downtimeSettled) and the switch. Downtime weeks (T358): a week past the clock, moving the
// end, the settle gate and advance (the clock moves up to 2h and back), a mission painted while open (clip, took,
// Interrupted, changed flag), a clipped settle, Shift dates (+1 day and back) and Likely Busy (§4a).
// Run as the active GM in the test world, with pclife 0.5.0 and cpr-hq 3.0.0 enabled:
//   fpw eval gm -f tests/live/downtime.live.js
// Uses (and leaves) the actor "<prefix>T301 Downtime". The settle covers the day before the settled date, so the
// world's settled date ends where it started; it does reset every HQ's unapplied time (as any settle does).
const MODULE_ID = "cpr-sam-pclife";
const DAY = 86400;
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => {
  for (let t = 0; t < ms && !fn(); t += 100) await wait(100);
  return fn();
};
const raw = (key) => {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
};
const model = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/model.mjs`));
const hqAlerts = await import(foundry.utils.getRoute("modules/cpr-hq/scripts/alerts.mjs"));
const hqModel = await import(foundry.utils.getRoute("modules/cpr-hq/scripts/hq.mjs"));

const savedSwitch = game.settings.get(MODULE_ID, "downtime");
const savedSettled = game.settings.get(MODULE_ID, "downtimeSettled");
const savedRound = game.settings.get(MODULE_ID, "downtimeRound");
const savedClock = SimpleCalendar.api.timestamp();
const windows = [];
const fired = [];
const hooks = [
  [`${MODULE_ID}.downtimeSettled`, Hooks.on(`${MODULE_ID}.downtimeSettled`, (round) => fired.push(["pclife", round.id]))],
  // cpr-hq no longer re-fires it (Phase 5).
  ["cpr-hq.downtimeSettled", Hooks.on("cpr-hq.downtimeSettled", (round) => fired.push(["cpr-hq", round.id]))],
  // cpr-hq hands each HQ the round's time (T358: the hours it covered, not whole days).
  ["cpr-hq.applyTime", Hooks.on("cpr-hq.applyTime", (entry, seconds) => fired.push(["applyTime", seconds]))]
];

try {
  check("versions", !foundry.utils.isNewerVersion("0.5.0", game.modules.get(MODULE_ID).version) && !foundry.utils.isNewerVersion("3.0.0", game.modules.get("cpr-hq").version),
    `${game.modules.get(MODULE_ID).version} / ${game.modules.get("cpr-hq").version}`);

  // Migration: version 5; every character with cpr-hq Downtime history or a draft has pclife's copy, cpr-hq's kept.
  check("migration version", game.settings.get(MODULE_ID, "migration") >= 5, game.settings.get(MODULE_ID, "migration"));
  const old = game.actors.filter((a) => a.flags?.["cpr-hq"]?.downtimeHistory || a.flags?.["cpr-hq"]?.downtime);
  const missing = old.filter((a) => ["downtime", "downtimeHistory"].some((k) => a.flags["cpr-hq"][k] !== undefined && a.flags[MODULE_ID]?.[k] === undefined));
  check("actor flags copied", old.length > 0 && !missing.length, `${old.length} / ${missing.map((a) => a.name).join()}`);
  const acts = raw("cpr-hq.downtimeActivities");
  if (acts !== undefined) check("activities copied", game.settings.get(MODULE_ID, "downtimeActivities")?.length >= acts.length);
  const sys = raw("cpr-hq.downtimeSystem");
  if (sys !== undefined) check("switch copied", savedSwitch === sys, `${sys} / ${savedSwitch}`);

  // The api, partials and settings; cpr-hq has neither its own nor forwards.
  const api = game.modules.get(MODULE_ID).api;
  const hqApi = game.modules.get("cpr-hq").api;
  check("partials", ["life", "downtime", "downtime-timeline"].every((p) => Handlebars.partials[`cpr-sam-pclife.${p}`])
    && !["lifestyle-panel", "downtime-section", "downtime-timeline"].some((p) => Handlebars.partials[`cpr-hq.${p}`]));
  check("settings moved", game.settings.settings.has(`${MODULE_ID}.downtimeRound`) && !game.settings.settings.has("cpr-hq.downtimeRound")
    && !game.settings.settings.has("cpr-hq.downtimeSystem"));
  check("api.downtime", ["enabled", "days", "round", "currentRound", "unsettled", "holdRender", "context", "activate", "registerHQ"]
    .every((k) => typeof api.downtime[k] === "function"));
  check("panels", api.panels.life?.partial === "cpr-sam-pclife.life" && api.panels.downtime?.tab === false && api.panels.lifestyle?.tab === false);
  check("cpr-hq forwards gone", ["openDowntime", "openWorkshop", "downtime", "lifestyle", "upkeep", "panels"].every((k) => !(k in hqApi)), Object.keys(hqApi).join());
  check("cpr-hq groups lose downtime", !hqApi.settings.groups.some((g) => ["downtime", "activities"].includes(g.id)), hqApi.settings.groups.map((g) => g.id).join());

  // Test character: a Tech with a Lifestyle, crew of no HQ.
  const actor = game.actors.getName(`${prefix}T301 Downtime`) ?? await Actor.create({ name: `${prefix}T301 Downtime`, type: "character" });
  if (!actor.itemTypes.role.some((r) => r.name.toLowerCase() === "tech")) await actor.createEmbeddedDocuments("Item", [{ name: "Tech", type: "role" }]);
  await actor.update({ "system.lifestyle.lifeStyle.cost": 100, "system.lifestyle.lifeStyle.description": "Kibble" });
  // Each run starts from no history (earlier runs' days would add up).
  await actor.unsetFlag(MODULE_ID, "downtimeHistory");

  // The header button keeps cpr-hq's class (Sam's CPR Sheet hides it).
  const buttons = ((sheet) => { const controls = []; Hooks.callAll("getHeaderControlsActorSheetV2", sheet, controls); return controls.map((b) => b.action); })(actor.sheet);
  check("header button", buttons.includes("cpr-hq-lifestyle-button"), buttons.join());

  // PC Life: one "life" tab with Downtime and Lifestyle; "lifestyle" opens it.
  const app = api.openPCLife(actor, "lifestyle");
  windows.push(app);
  await wait(800);
  const panel = () => app.element?.querySelector(".cpr-pclife-panel[data-pclife-panel=life]");
  check("PC Life life tab", app.element?.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "life", app.element?.querySelector(".cpr-pclife-tab.active")?.dataset.tab);
  check("no separate tabs", !app.element?.querySelector(".cpr-pclife-tab[data-tab=lifestyle], .cpr-pclife-tab[data-tab=downtime]"));
  check("life shows both", !!panel()?.querySelector(".dt-downtime") && !!panel()?.querySelector(".dt-lifestyle"), panel()?.innerHTML.slice(0, 200));

  // The GM window; Mission IP from cpr-hq's provider.
  await api.openDowntime();
  await wait(800);
  const dt = foundry.applications.instances.get(`${MODULE_ID}-downtime`);
  windows.push(dt);
  check("GM window", !!dt?.element?.querySelector(".dt-downtime"));
  check("Mission IP button", !!dt?.element?.querySelector("[data-dt-action=missionIP]"));

  // HQ seam: an upgrade requirement the character's (no) HQ doesn't meet, named by cpr-hq.
  const gated = model.availability({ id: "t301gated", requires: { improvement: "studio", rank: 2 } }, actor);
  check("requirement from cpr-hq", gated.ok === false && gated.reason?.includes(game.i18n.localize("CPRHQ.Imp.studio.name")), JSON.stringify(gated));

  // A one-day round on the day before the settled date: 8h sleep, 8h Tech work, approved; settle it.
  const start = savedSettled - DAY;
  await game.settings.set(MODULE_ID, "downtimeRound", { id: "t301dt", start, days: 1, status: "open", mission: [], missionFor: {} });
  await actor.setFlag(MODULE_ID, "downtime", { roundId: "t301dt", status: "approved", note: "", blocks: [
    { id: "b1", activity: "sleep", start: 0, length: 8 }, { id: "b2", activity: "techWork", start: 8, length: 8 }] });
  check("round for", api.downtime.round(actor)?.schedule === "approved", JSON.stringify(api.downtime.round(actor)));
  const hqHistory = foundry.utils.deepClone(actor.getFlag("cpr-hq", "downtimeHistory") ?? null);
  await model.settleRound([actor], { applyFatigue: false });
  for (let i = 0; i < 20 && !fired.some(([m]) => m === "pclife"); i++) await wait(250);
  await wait(1000);
  check("history written", actor.getFlag(MODULE_ID, "downtimeHistory")?.at(-1)?.roundId === "t301dt");
  check("settled date back", game.settings.get(MODULE_ID, "downtimeSettled") === savedSettled && !api.downtime.currentRound());
  check("pclife hook", fired.some(([m, id]) => m === "pclife" && id === "t301dt"), JSON.stringify(fired));
  check("no cpr-hq hook", !fired.some(([m]) => m === "cpr-hq"), JSON.stringify(fired));
  check("no mirror", foundry.utils.objectsEqual({ h: actor.getFlag("cpr-hq", "downtimeHistory") ?? null }, { h: hqHistory }));
  if (api.workshop.enabled()) check("Workshop banked", api.workshop.data(actor).bank === 8, api.workshop.data(actor).bank);
  const day = api.downtime.days(actor, start, start + DAY).get(start) ?? [];
  check("days", day.length === 2 && day[0].start === 0 && day[1].end === 16, JSON.stringify(day));
  const legacy = actor.getFlag(MODULE_ID, "downtimeHistory").at(-1);
  check("legacy round reads as whole days", legacy.startAt === start && legacy.endAt === start + DAY, JSON.stringify(legacy));

  // T358, a week past the clock: opened from the settled point to an end three days ahead (rounded to the hour).
  const now = SimpleCalendar.api.timestamp();
  await model.startRound(now + (3 * DAY) + 1800);
  let round = model.currentRound();
  const roundStart = model.dayStart(savedSettled);
  check("week: bounds", round.startAt === savedSettled && round.start === roundStart && (round.endAt - roundStart) % 3600 === 0
    && round.endAt > now + (3 * DAY) && round.days === Math.ceil((round.endAt - roundStart) / DAY), JSON.stringify(round));
  check("week: not over", !model.roundOver(round) && !api.downtime.roundOver(round));
  const nh = model.nowHour(round);
  check("week: now inside", nh > 0 && nh < model.spanOf(round).to, nh);
  await model.releaseRound();
  dt.render();
  const el = () => dt.element;
  check("week: now line", await until(() => el()?.querySelector(".dt-now")));
  check("week: settle gated", await until(() => el()?.querySelector("[data-dt-action=settle][disabled]") && el()?.querySelector("[data-dt-action=advance]")));
  // Moving the end hides later hours (kept), and past the clock unlocks settle.
  await actor.setFlag(MODULE_ID, "downtime", { roundId: round.id, status: "draft", note: "", blocks: [{ id: "late", activity: "freetime", start: 40, length: 2 }] });
  await model.setRoundEnd(roundStart + (30 * 3600));
  round = model.currentRound();
  check("end moved: over", round.endAt === roundStart + (30 * 3600) && round.days === 2 && model.roundOver(round), JSON.stringify(round));
  check("end moved: hidden, kept", !model.scheduleBlocks(round, actor).some((b) => b.id === "late") && actor.getFlag(MODULE_ID, "downtime").blocks[0].id === "late");
  dt.render();
  check("end moved: settle open, week over", await until(() => el()?.querySelector("[data-dt-action=settle]:not([disabled])") && el()?.querySelector(".dt-week-over")));
  const hqEntry = game.journal.find((j) => hqModel.isHQ(j));
  if (hqEntry) {
    const alert = hqAlerts.getAlerts(hqModel.getHQ(hqEntry), hqEntry).find((a) => a.id === "downtime");
    check("HQ alert: week over", alert?.level === "action" && alert.text === game.i18n.localize("CPRHQ.Alert.downtimeOver"), JSON.stringify(alert));
  }
  await model.setRoundEnd(roundStart + (60 * 3600));
  check("end back: hours back", model.scheduleBlocks(model.currentRound(), actor).some((b) => b.id === "late"));

  // Advance: Simple Calendar moves to the end and the round reads as over straight away. The clock goes back after.
  const ahead = roundStart + ((Math.ceil((now - roundStart) / 3600) + 1) * 3600);
  await model.setRoundEnd(ahead);
  round = model.currentRound();
  dt.render();
  await wait(800);
  el()?.querySelector("[data-dt-action=advance]")?.click();
  await wait(600);
  const dialog = [...foundry.applications.instances.values()].find((a) => a instanceof foundry.applications.api.DialogV2 && a.rendered);
  check("advance: dialog", !!dialog?.element?.querySelector(".fa-forward"), dialog?.element?.innerHTML.slice(0, 200));
  await dialog?.close();
  const before = SimpleCalendar.api.timestamp();
  await SimpleCalendar.api.changeDate({ seconds: round.endAt - before });
  check("advance: over at once", model.roundOver(round), `${SimpleCalendar.api.timestamp()} / ${round.endAt}`);
  await SimpleCalendar.api.changeDate({ seconds: before - SimpleCalendar.api.timestamp() });
  check("advance: clock back", await until(() => SimpleCalendar.api.timestamp() === before), `${SimpleCalendar.api.timestamp()} / ${before}`);

  // A mission painted while the round is open, on an approved schedule: clipped on read, "took", Interrupted, flagged.
  const S = savedSettled - (2 * DAY);
  await game.settings.set(MODULE_ID, "downtimeRound", { id: "t358dt", start: S, startAt: S + (6 * 3600), endAt: S + (30 * 3600), days: 2, status: "open", mission: [], missionFor: {} });
  const plan = [
    { id: "s", activity: "sleep", start: 0, length: 8 },
    { id: "h", activity: "naturalHealing", start: 8, length: 16 },
    { id: "t", activity: "techWork", start: 24, length: 10 }];
  await actor.setFlag(MODULE_ID, "downtime", { roundId: "t358dt", status: "approved", note: "", blocks: plan });
  await model.setMission(null, [{ id: "m1", start: 12, length: 3 }]);
  await wait(300);
  round = model.currentRound();
  const shown = model.scheduleBlocks(round, actor).map((b) => `${b.id}:${b.start}+${b.length}`);
  check("mission: clipped", JSON.stringify(shown) === JSON.stringify(["m1:12+3", "s:6+2", "h:8+4", "h:15+9", "t:24+6"]), JSON.stringify(shown));
  check("mission: plan kept", JSON.stringify(actor.getFlag(MODULE_ID, "downtime").blocks) === JSON.stringify(plan));
  const took = model.missionTook(round, actor);
  check("mission: took", took.length === 1 && took[0].block.id === "h" && took[0].start === 12 && took[0].length === 3, JSON.stringify(took));
  check("mission: interrupted", [...model.interruptedBlocks(round, actor)].join() === "h");
  check("mission: changed flag", actor.getFlag(MODULE_ID, "downtime").changed === true);
  app.render();
  dt.render();
  check("mission: took notice", await until(() => panel()?.querySelector(".dt-took")), panel()?.innerHTML.slice(0, 200));
  check("mission: interrupted tag", panel()?.textContent.includes(game.i18n.localize("PCLIFE.downtime.interruptedTag")));
  // (The GM window lists player-owned characters only; the test actor has no owner, so its own panel shows it.)
  check("mission: changed shown", await until(() => panel()?.querySelector(".dt-changed")));
  await model.saveDraft(actor, { status: "submitted" });
  check("resubmit clears changed", !actor.getFlag(MODULE_ID, "downtime").changed);

  // Clipped settle: history holds the hours as they counted; the settled point moves to the round's end.
  fired.length = 0;
  await model.settleRound([actor], { applyFatigue: false });
  await wait(500);
  if (hqEntry) check("HQ time: the round's hours", fired.some(([k, s]) => k === "applyTime" && s === 24 * 3600), JSON.stringify(fired));
  const entry = actor.getFlag(MODULE_ID, "downtimeHistory").at(-1);
  check("settle: entry", entry.roundId === "t358dt" && entry.startAt === S + (6 * 3600) && entry.endAt === S + (30 * 3600), JSON.stringify(entry));
  check("settle: clipped blocks", entry.blocks.reduce((n, b) => n + b.length, 0) === 24 && entry.blocks.every((b) => b.start >= 6 && b.start + b.length <= 30));
  check("settle: settled = end", game.settings.get(MODULE_ID, "downtimeSettled") === S + (30 * 3600));
  if (api.workshop.enabled()) check("settle: Workshop banked clipped", api.workshop.data(actor).bank === 6, api.workshop.data(actor).bank);
  const days = api.downtime.days(actor, S, S + (2 * DAY));
  check("settle: days", (days.get(S)?.length ?? 0) > 0 && (days.get(S + DAY)?.length ?? 0) > 0, JSON.stringify([...days]));

  // Shift dates: the round's and history's startAt/endAt move with everything else.
  await game.settings.set(MODULE_ID, "downtimeRound", { id: "t358sh", start: S, startAt: S + 3600, endAt: S + (5 * 3600), days: 1, status: "open", mission: [], missionFor: {} });
  const settledBefore = game.settings.get(MODULE_ID, "downtimeSettled");
  await model.shiftDates(1);
  const r1 = model.currentRound();
  const e1 = actor.getFlag(MODULE_ID, "downtimeHistory").at(-1);
  check("shift: round", r1.start === S + DAY && r1.startAt === S + DAY + 3600 && r1.endAt === S + DAY + (5 * 3600), JSON.stringify(r1));
  check("shift: history", e1.startAt === entry.startAt + DAY && e1.endAt === entry.endAt + DAY, JSON.stringify(e1));
  check("shift: settled", game.settings.get(MODULE_ID, "downtimeSettled") === settledBefore + DAY);
  await model.shiftDates(-1);
  check("shift back", model.currentRound().endAt === S + (5 * 3600) && actor.getFlag(MODULE_ID, "downtimeHistory").at(-1).endAt === entry.endAt);
  await game.settings.set(MODULE_ID, "downtimeRound", null);

  // Likely Busy (T358 §4a): scheduled over (no clip, soft tag), cut by a mission painted over it, made In Mission,
  // listed at settle, the rest dropped (never in history). The settle dialog is only opened: settling from it would
  // write history for every PC in the world.
  const span = (list) => JSON.stringify(list.map((b) => `${b.id}:${b.start}+${b.length}`));
  await game.settings.set(MODULE_ID, "downtimeRound", { id: "t358lb", start: S, startAt: S, endAt: S + (2 * DAY), days: 2, status: "open", mission: [], missionFor: {} });
  await actor.setFlag(MODULE_ID, "downtime", { roundId: "t358lb", status: "draft", note: "", blocks: [{ id: "w", activity: "freetime", start: 10, length: 6 }] });
  await model.setLikely(null, [{ id: "lp", activity: "likely", start: 12, length: 4, notes: "possible job" }]);
  await model.setLikely(actor.uuid, [{ id: "la", activity: "likely", start: 30, length: 2 }]);
  round = model.currentRound();
  check("likely: no clip", span(model.scheduleBlocks(round, actor)) === '["w:10+6"]', span(model.scheduleBlocks(round, actor)));
  check("likely: party + own", model.likelyBlocks(round, actor.uuid).map((b) => b.id).join() === "lp,la");
  check("likely: not changed", !actor.getFlag(MODULE_ID, "downtime").changed);
  app.render();
  check("likely: band + note", await until(() => panel()?.querySelector(".dt-likely") && panel().querySelector(".dt-likely").textContent.includes("possible job")), panel()?.innerHTML.slice(0, 300));
  check("likely: soft tag", !!panel()?.querySelector(".dt-seg.maybe[data-id=w]") && !panel()?.querySelector(".dt-seg.missing"));
  // GM painting: In Mission and Likely Busy pills in one palette, one hint line (T360).
  dt.render();
  await until(() => el()?.querySelector("[data-dt-action=paintMission]"));
  el().querySelector("[data-dt-action=paintMission]").click();
  check("likely: paint pills", await until(() => el()?.querySelector(".dt-timeline[data-mode=paint]")
    && el().querySelector(".dt-palette [data-activity=mission][draggable=true]") && el().querySelector(".dt-palette [data-activity=likely][draggable=true]")
    && !el().querySelector("[data-dt-action=paintKind]")
    && el().querySelector(".dt-palette-hint")?.textContent.includes(game.i18n.localize("PCLIFE.downtime.paintKindsHint"))));
  check("likely: party bar resizable", !!el()?.querySelector(".dt-seg.likely[data-id=lp] .dt-handle.end"));
  // A character on the party's mission (the window lists player characters, not the test actor): the party's Likely
  // Busy is a clickable band behind, In Mission is greyed out.
  el().querySelector("[data-dt-action=target]:not([data-uuid=''])")?.click();
  check("likely: character paint", await until(() => el()?.querySelector(".dt-likely.clickable[data-id=lp]")
    && el().querySelector(".dt-palette [data-activity=mission].unavailable[draggable=false]")));
  el().querySelector("[data-dt-action=target][data-uuid='']")?.click();
  await until(() => el()?.querySelector(".dt-seg.likely[data-id=lp]"));
  el().querySelector("[data-dt-action=paintMission]")?.click();
  // In Mission painted over part of it: the Likely Busy under it goes for good.
  await model.setMission(null, [{ id: "m2", activity: "mission", start: 14, length: 1 }]);
  round = model.currentRound();
  check("likely: cut by mission", span(round.likely) === '["lp:12+2","lp-2:15+1"]', span(round.likely));
  // Make In Mission: it becomes a normal mission with its note, and clips the plan.
  await model.makeMission(null, "lp-2");
  round = model.currentRound();
  check("likely: made In Mission", round.mission.some((b) => b.start === 15 && b.length === 1 && b.notes === "possible job") && span(round.likely) === '["lp:12+2"]', JSON.stringify(round));
  check("likely: mission clips", span(model.clippedPlan(round, actor)) === '["w:10+4"]', span(model.clippedPlan(round, actor)));
  check("likely: leftovers", model.likelyLeftovers(round).map((l) => `${l.uuid ?? "party"}:${l.block.id}`).join() === `party:lp,${actor.uuid}:la`);
  dt.render();
  await until(() => el()?.querySelector("[data-dt-action=settle]:not([disabled])"));
  el()?.querySelector("[data-dt-action=settle]")?.click();
  await wait(600);
  const settleBox = [...foundry.applications.instances.values()].find((a) => a instanceof foundry.applications.api.DialogV2 && a.rendered && a.element.querySelector(".dt-settle-likely"));
  check("likely: settle lists them", settleBox?.element.querySelectorAll(".dt-settle-likely select").length === 2
    && settleBox.element.querySelector(".dt-settle-likely").textContent.includes("possible job"), settleBox?.element.innerHTML.slice(0, 300));
  await settleBox?.close();
  // As the dialog does: the character's one made In Mission (their override), the party's dropped.
  await model.makeMission(actor.uuid, "la");
  round = model.currentRound();
  check("likely: own made In Mission", model.missionBlocks(round, actor.uuid).some((b) => b.start === 30 && b.length === 2) && !round.likelyFor?.[actor.uuid], JSON.stringify(round));
  await model.settleRound([actor], { applyFatigue: false });
  const lbEntry = actor.getFlag(MODULE_ID, "downtimeHistory").at(-1);
  check("likely: never in history", lbEntry.roundId === "t358lb" && !lbEntry.blocks.some((b) => b.activity === "likely")
    && lbEntry.blocks.some((b) => b.activity === "mission" && b.start === 30) && !lbEntry.blocks.some((b) => b.activity === "mission" && b.start === 12), JSON.stringify(lbEntry.blocks));

  // Switch off: no round for anyone, no Downtime section, Lifestyle stays; data kept.
  await game.settings.set(MODULE_ID, "downtime", false);
  await wait(1000);
  app.render();
  await wait(600);
  check("off: round null", api.downtime.round(actor) === null);
  check("off: panels.downtime unavailable", !api.panels.downtime.available(actor));
  check("off: life without Downtime", !panel()?.querySelector(".dt-downtime") && !!panel()?.querySelector(".dt-lifestyle"));
  check("off: data kept", actor.getFlag(MODULE_ID, "downtimeHistory")?.some((h) => h.roundId === "t301dt"));
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  for (const [name, id] of hooks) Hooks.off(name, id);
  if (SimpleCalendar.api.timestamp() !== savedClock) {
    await SimpleCalendar.api.changeDate({ seconds: savedClock - SimpleCalendar.api.timestamp() });
    await until(() => SimpleCalendar.api.timestamp() === savedClock);
  }
  if (game.settings.get(MODULE_ID, "downtime") !== savedSwitch) await game.settings.set(MODULE_ID, "downtime", savedSwitch);
  if (game.settings.get(MODULE_ID, "downtimeSettled") !== savedSettled) await game.settings.set(MODULE_ID, "downtimeSettled", savedSettled);
  if (!foundry.utils.objectsEqual({ r: game.settings.get(MODULE_ID, "downtimeRound") }, { r: savedRound })) await game.settings.set(MODULE_ID, "downtimeRound", savedRound);
  for (const w of windows) await w?.close?.();
}
return results;
