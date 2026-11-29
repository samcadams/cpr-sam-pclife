// Live check for "Settle up to now" (T358): the hours up to the clock settle as their own history entry (hook, HQ
// time, settled point), and the week stays open from the clock with the plan, status, missions and Likely Busy after
// it kept (settled days dropped, blocks trimmed, nothing Interrupted). Also the GM window's button and its dialog (no
// fatigue, Likely Busy only before the clock); the dialog is closed and the model settles just the test actor, since
// settling from the dialog would write history for every PC in the world.
// Run as a GM in the test world:  fpw eval gm -f tests/live/settle-now.live.js
// Uses (and leaves) the actor "<prefix>T358 Settle Now"; restores the settled date and the round. Like any settle, it
// resets every HQ's unapplied time. The clock isn't moved.
const MODULE_ID = "cpr-sam-pclife";
const DAY = 86400;
const H = 3600;
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => {
  for (let t = 0; t < ms && !fn(); t += 100) await wait(100);
  return fn();
};
const span = (list) => JSON.stringify((list ?? []).map((b) => `${b.id}:${b.start}+${b.length}`));
const model = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/model.mjs`));
const api = game.modules.get(MODULE_ID).api;

const savedSwitch = game.settings.get(MODULE_ID, "downtime");
const savedSettled = game.settings.get(MODULE_ID, "downtimeSettled");
const savedRound = game.settings.get(MODULE_ID, "downtimeRound");
const fired = [];
const hooks = [
  [`${MODULE_ID}.downtimeSettled`, Hooks.on(`${MODULE_ID}.downtimeSettled`, (round) => fired.push(["pclife", round.id, round.startAt, round.endAt]))],
  ["cpr-hq.applyTime", Hooks.on("cpr-hq.applyTime", (entry, seconds) => fired.push(["applyTime", seconds]))]
];
let dt;

try {
  if (!savedSwitch) await game.settings.set(MODULE_ID, "downtime", true);
  const actor = game.actors.getName(`${prefix}T358 Settle Now`) ?? await Actor.create({ name: `${prefix}T358 Settle Now`, type: "character" });
  await actor.unsetFlag(MODULE_ID, "downtimeHistory");

  // A round from two days ago 06:00 to tomorrow 12:00; the clock is today at hour `ch`, round hour `cutH`.
  const now = SimpleCalendar.api.timestamp();
  const D = model.dayStart(now);
  const S = D - (2 * DAY);
  const ch = Math.floor((now - D) / H);
  const cutH = 48 + ch;
  const cut = S + (cutH * H);
  await game.settings.set(MODULE_ID, "downtimeSettled", S + (6 * H));
  await game.settings.set(MODULE_ID, "downtimeRound", {
    id: "t358sn", start: S, startAt: S + (6 * H), endAt: D + DAY + (12 * H), days: 4, status: "open",
    mission: [{ id: "m", activity: "mission", start: cutH - 1, length: 1 }, { id: "m2", activity: "mission", start: cutH + 8, length: 1 }],
    missionFor: { "Actor.t358fake": [{ id: "mo", activity: "mission", start: 10, length: 2 }] },
    likely: [{ id: "lb", activity: "likely", start: cutH - 3, length: 6 }, { id: "lo", activity: "likely", start: 20, length: 2 },
      { id: "lf", activity: "likely", start: cutH + 6, length: 2 }]
  });
  await actor.setFlag(MODULE_ID, "downtime", { roundId: "t358sn", status: "approved", note: "", changed: false, blocks: [
    { id: "old", activity: "freetime", start: 8, length: 4 },
    { id: "w", activity: "freetime", start: cutH - 2, length: 4 },
    { id: "later", activity: "freetime", start: cutH + 3, length: 2 }
  ] });
  check("cut at the clock", model.settleNowAt(model.currentRound()) === cut, `${model.settleNowAt(model.currentRound())} / ${cut}`);

  // GM window: the button, and its dialog (no fatigue; Likely Busy starting before the clock only).
  await api.openDowntime();
  await wait(800);
  dt = foundry.applications.instances.get(`${MODULE_ID}-downtime`);
  const el = () => dt?.element;
  check("button", await until(() => el()?.querySelector("[data-dt-action=settleNow]")), el()?.querySelector(".dt-round-actions")?.innerHTML);
  el()?.querySelector("[data-dt-action=settleNow]")?.click();
  await wait(600);
  const box = [...foundry.applications.instances.values()].find((a) => a instanceof foundry.applications.api.DialogV2 && a.rendered
    && a.element.textContent.includes(game.i18n.localize("PCLIFE.downtime.settleNow")));
  check("dialog", !!box && !box.element.querySelector("input[name=fatigue]"), box?.element.innerHTML.slice(0, 300));
  check("dialog: likely before now", box?.element.querySelectorAll(".dt-settle-likely select").length === 2, box?.element.querySelector(".dt-settle-likely")?.textContent);
  await box?.close();

  await model.settleToNow([actor]);
  await wait(500);

  // The settled hours: their own entry, hook and HQ time.
  const entry = actor.getFlag(MODULE_ID, "downtimeHistory")?.at(-1);
  check("entry", entry && entry.roundId !== "t358sn" && entry.start === S && entry.startAt === S + (6 * H) && entry.endAt === cut, JSON.stringify(entry));
  check("entry blocks", entry?.blocks.reduce((n, b) => n + b.length, 0) === 6 && entry.blocks.every((b) => b.start + b.length <= cutH)
    && entry.blocks.some((b) => b.activity === "mission" && b.start === cutH - 1), span(entry?.blocks));
  check("hook", fired.some(([k, id, a, b]) => k === "pclife" && id === entry?.roundId && a === S + (6 * H) && b === cut), JSON.stringify(fired));
  const hasHQ = fired.some(([k]) => k === "applyTime");
  if (hasHQ) check("HQ time", fired.some(([k, s]) => k === "applyTime" && s === cut - (S + (6 * H))), JSON.stringify(fired));
  check("settled = now", game.settings.get(MODULE_ID, "downtimeSettled") === cut);

  // The week stays open from the clock.
  const round = model.currentRound();
  check("round open", round?.id === "t358sn" && round.status === "open" && round.start === D && round.startAt === cut
    && round.endAt === D + DAY + (12 * H) && round.days === 2, JSON.stringify(round));
  check("missions", span(round?.mission) === JSON.stringify([`m2:${ch + 8}+1`]) && JSON.stringify(round?.missionFor) === '{"Actor.t358fake":[]}', JSON.stringify(round));
  check("likely", span(round?.likely) === JSON.stringify([`lb:${ch}+3`, `lf:${ch + 6}+2`]), span(round?.likely));
  const draft = actor.getFlag(MODULE_ID, "downtime");
  check("draft kept", draft.roundId === "t358sn" && draft.status === "approved" && !draft.changed
    && span(draft.blocks) === JSON.stringify([`w:${ch}+2`, `later:${ch + 3}+2`]), JSON.stringify(draft));
  check("nothing interrupted", model.interruptedBlocks(round, actor).size === 0, [...model.interruptedBlocks(round, actor)].join());
  dt.render();
  check("button gone", await until(() => el()?.querySelector(".dt-round-actions") && !el().querySelector("[data-dt-action=settleNow]")));
  check("nothing more", model.settleNowAt(round) === null);
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  for (const [name, id] of hooks) Hooks.off(name, id);
  if (game.settings.get(MODULE_ID, "downtimeSettled") !== savedSettled) await game.settings.set(MODULE_ID, "downtimeSettled", savedSettled);
  if (!foundry.utils.objectsEqual({ r: game.settings.get(MODULE_ID, "downtimeRound") }, { r: savedRound })) await game.settings.set(MODULE_ID, "downtimeRound", savedRound);
  if (game.settings.get(MODULE_ID, "downtime") !== savedSwitch) await game.settings.set(MODULE_ID, "downtime", savedSwitch);
  await dt?.close?.();
}
return results;
