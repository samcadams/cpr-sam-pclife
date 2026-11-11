// Live check for Downtime's move from cpr-hq (T301, Phases 4b and 5): the migration, the panels and api.downtime,
// cpr-hq's forwards gone, the PC Life "Downtime & Lifestyle" tab, the header button, the GM window, the HQ seam
// (upgrade requirements, Mission IP), a real one-day settle (history, settled date, Workshop banking, no cpr-hq
// mirror or re-fired cpr-hq.downtimeSettled) and the switch.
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
const raw = (key) => {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
};
const model = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/model.mjs`));

const savedSwitch = game.settings.get(MODULE_ID, "downtime");
const savedSettled = game.settings.get(MODULE_ID, "downtimeSettled");
const savedRound = game.settings.get(MODULE_ID, "downtimeRound");
const windows = [];
const fired = [];
const hooks = [
  [`${MODULE_ID}.downtimeSettled`, Hooks.on(`${MODULE_ID}.downtimeSettled`, (round) => fired.push(["pclife", round.id]))],
  // cpr-hq no longer re-fires it (Phase 5).
  ["cpr-hq.downtimeSettled", Hooks.on("cpr-hq.downtimeSettled", (round) => fired.push(["cpr-hq", round.id]))]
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

  // The header button keeps cpr-hq's class (Sam's CPR Sheet hides it).
  const buttons = actor.sheet._getHeaderButtons().map((b) => b.class);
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

  // Switch off: no round for anyone, no Downtime section, Lifestyle stays; data kept.
  await game.settings.set(MODULE_ID, "downtime", false);
  await wait(1000);
  app.render();
  await wait(600);
  check("off: round null", api.downtime.round(actor) === null);
  check("off: panels.downtime unavailable", !api.panels.downtime.available(actor));
  check("off: life without Downtime", !panel()?.querySelector(".dt-downtime") && !!panel()?.querySelector(".dt-lifestyle"));
  check("off: data kept", actor.getFlag(MODULE_ID, "downtimeHistory")?.at(-1)?.roundId === "t301dt");
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  for (const [name, id] of hooks) Hooks.off(name, id);
  if (game.settings.get(MODULE_ID, "downtime") !== savedSwitch) await game.settings.set(MODULE_ID, "downtime", savedSwitch);
  if (game.settings.get(MODULE_ID, "downtimeSettled") !== savedSettled) await game.settings.set(MODULE_ID, "downtimeSettled", savedSettled);
  if (!foundry.utils.objectsEqual({ r: game.settings.get(MODULE_ID, "downtimeRound") }, { r: savedRound })) await game.settings.set(MODULE_ID, "downtimeRound", savedRound);
  for (const w of windows) await w?.close?.();
}
return results;
