// Live check for gear upkeep's move from cpr-hq (T301): the migration, api.panels.upkeep, the PC Life Upkeep tab
// (show-all toggle, condition and hide controls), the skin's gear tags, an old cpr-hq chat card, cpr-hq's forward gone (Phase 5),
// Gear Maintenance, and the upkeep switch.
// Run as the active GM in the test world, with pclife 0.2.0, cpr-hq 1.3.0 and cpr-sheet-skin enabled:
//   fpw eval gm -f tests/live/upkeep.live.js
// Uses (and leaves) the actors "<prefix>T301 System" and "<prefix>T301 Skin" and two gear items on the latter;
// deletes the chat cards it makes and restores the switch.
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (key) => {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
};
const actorFor = async (name, sheetClass) => game.actors.getName(name)
  ?? Actor.create({ name, type: "character", ...(sheetClass ? { flags: { core: { sheetClass } } } : {}) });
const itemFor = async (actor, name) => actor.items.getName(name)
  ?? (await actor.createEmbeddedDocuments("Item", [{ name, type: "gear", system: { price: { market: 500 } } }]))[0];
const ukClasses = (el) => [...(el?.classList ?? [])].filter((c) => /^uk-/.test(c)).sort().join();

const saved = game.settings.get(MODULE_ID, "upkeep");
const windows = [];
const messages = [];
const hook = Hooks.on("createChatMessage", (m) => messages.push(m.id));

try {
  // Migration: version 2 done; every item with cpr-hq upkeep data has pclife's copy, and cpr-hq's is still there.
  check("migration version", game.settings.get(MODULE_ID, "migration") >= 2, game.settings.get(MODULE_ID, "migration"));
  const old = game.actors.contents.flatMap((a) => [...a.items]).filter((i) => i.flags?.["cpr-hq"]?.upkeep);
  check("cpr-hq copy kept", old.length > 0, "no items with flags.cpr-hq.upkeep");
  const missing = old.filter((i) => !i.flags?.[MODULE_ID]?.upkeep).map((i) => i.uuid);
  check("item flags copied", !missing.length, missing.join());
  for (const key of ["upkeepMalfunctions", "upkeepNeglect"]) {
    const from = raw(`cpr-hq.${key}`);
    if (from !== undefined) check(`setting ${key} copied`, game.settings.get(MODULE_ID, key) === from, `${from} / ${game.settings.get(MODULE_ID, key)}`);
  }

  // api.panels.upkeep, the partial, the settings groups; cpr-hq no longer forwards api.upkeep.
  const api = game.modules.get(MODULE_ID).api;
  const panel = api.panels.upkeep;
  check("panel shape", panel?.partial === "cpr-sam-pclife.upkeep" && ["available", "newUI", "context", "activate"].every((k) => typeof panel[k] === "function"));
  check("partial registered", !!Handlebars.partials["cpr-sam-pclife.upkeep"]);
  check("settings groups", api.settings.groups.map((g) => g.id).join() === "workshop,upkeep,reputation,lifestyle,lifestylePresets,downtime,activities", JSON.stringify(api.settings.groups.map((g) => g.id)));
  check("cpr-hq forward gone", !("upkeep" in game.modules.get("cpr-hq").api));
  const model = await import(foundry.utils.getRoute("modules/cpr-sam-pclife/scripts/downtime/model.mjs"));
  const gearMaintenance = model.activity("gearMaintenance");
  check("Gear Maintenance shown", !!gearMaintenance && !model.availability(gearMaintenance, null).hidden, JSON.stringify(model.availability(gearMaintenance, null)));

  // Test gear: one due (needs attention), one exempt (only under "all").
  const sysActor = await actorFor(`${prefix}T301 System`);
  const skinActor = await actorFor(`${prefix}T301 Skin`, "cpr-sheet-skin.CPRLabSheet");
  const due = await itemFor(skinActor, `${prefix}T301 Widget`);
  const exempt = await itemFor(skinActor, `${prefix}T301 Spare`);
  await due.update({ [`flags.${MODULE_ID}.-=upkeep`]: null });
  await exempt.update({ [`flags.${MODULE_ID}.-=upkeep`]: null });
  await api.upkeep.setExempt(exempt, true);
  check("due state", api.upkeep.status(due)?.state === "due", api.upkeep.status(due)?.state);

  // System sheet: header button.
  const buttons = (sheet) => { const controls = []; Hooks.callAll("getHeaderControlsActorSheetV2", sheet, controls); return controls.map((b) => b.action); };
  check("system sheet button", buttons(sysActor.sheet).includes("cpr-sam-pclife-upkeep-button"), buttons(sysActor.sheet).join());

  // PC Life on the Upkeep tab.
  const app = api.openPCLife(skinActor, "upkeep");
  windows.push(app);
  await wait(800);
  const appEl = () => app.element;
  const root = () => appEl()?.querySelector(".cpr-pclife-panel[data-pclife-panel=upkeep] .cpr-pclife-upkeep");
  const row = (item) => root()?.querySelector(`.uk-item[data-item-id="${item.id}"]`);
  check("PC Life renders Upkeep", !!root());
  check("PC Life tab", appEl()?.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "upkeep");
  check("attention lists due", !!row(due) && !row(exempt), `${!!row(due)} / ${!!row(exempt)}`);
  root().querySelector("[data-uk-show=all]").click();
  await wait(500);
  check("show all lists exempt", !!row(due) && !!row(exempt));
  check("show all pill active", root()?.querySelector("[data-uk-show=all]")?.classList.contains("active"));
  const actionsOf = (item) => [...(row(item)?.querySelectorAll(".uk-buttons [data-uk]") ?? [])].map((b) => b.dataset.uk).join();
  check("GM actions", actionsOf(due) === "check,inspect,allot,done,exempt", actionsOf(due));

  // Condition button: Damaged; the row and its tags follow.
  row(due).querySelector("[data-uk=cond][data-cond=damaged]").click();
  await wait(800);
  check("cond button sets Damaged", api.upkeep.conditionOf(due) === "damaged", api.upkeep.conditionOf(due));
  check("row shows Damaged", !!row(due)?.querySelector(".uk-tags .uk.uk-bad") && !!row(due)?.querySelector(".uk-cond [data-cond=damaged].active"));
  check("malfunction action", actionsOf(due).includes("malfunction"), actionsOf(due));

  // Hide checkbox: the tag goes dashed with an eye-slash.
  const box = row(due).querySelector("[data-uk-hide]");
  box.checked = true;
  box.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(800);
  check("hide sets hidden", !!api.upkeep.upkeepFlag?.(due)?.hidden || !!due.flags[MODULE_ID]?.upkeep?.hidden);
  check("row tag hidden", !!row(due)?.querySelector(".uk-tags .uk-hidden .fa-eye-slash") || !!row(due)?.querySelector(".uk-tags .uk-hidden"));

  // Skin sheet: same tags on the gear row; pclife's header button hidden.
  const sheet = skinActor.sheet;
  await sheet.render({ force: true });
  windows.push(sheet);
  await wait(800);
  const el = () => sheet.element;
  const skinTags = () => [...el().querySelectorAll(`.cprlab-gear-row[data-item-id="${due.id}"] .cprlab-uk-col i`)].map(ukClasses);
  const appTags = [...row(due).querySelectorAll(".uk-tags span")].map(ukClasses);
  check("skin gear tags", skinTags().length > 0, "no tags on the skin row");
  check("same tags on both", skinTags().join("|") === appTags.join("|"), `${skinTags().join("|")} / ${appTags.join("|")}`);
  check("skin hides button", !buttons(sheet).includes("cpr-sam-pclife-upkeep-button"), buttons(sheet).join());

  // An old cpr-hq "check for damage" card still renders its GM buttons and writes its answer back to cpr-hq's scope.
  const card = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: skinActor }),
    flags: { "cpr-hq": { inspect: { item: due.uuid, total: 12, dv: 13, by: skinActor.name, answer: null } } },
    content: `<div class="cpr-hq-upkeep-card inspect"><header>${prefix}T301 old card</header>
      <div class="uk-penalty uk-inspect"><div class="uk-gm"></div><p class="uk-wait">waiting</p></div></div>`
  });
  await wait(800);
  const cardEl = () => ui.chat.element.querySelector(`[data-message-id="${card.id}"]`);
  const fine = cardEl()?.querySelector(".uk-gm [data-cprhq-inspect=fine]");
  check("old card GM buttons", !!fine && !!cardEl()?.querySelector(".uk-gm [data-cprhq-inspect=found]"), cardEl()?.innerHTML.slice(0, 300));
  fine?.click();
  await wait(800);
  const answered = game.messages.get(card.id);
  check("old card answer in cpr-hq scope", answered.flags["cpr-hq"]?.inspect?.answer === "fine" && !answered.flags[MODULE_ID], JSON.stringify(answered.flags));
  check("old card shows answer", !!cardEl()?.querySelector(".uk-wait.done"));

  // Switch off: tab, header button, skin tags and Gear Maintenance gone.
  await game.settings.set(MODULE_ID, "upkeep", false);
  await wait(800);
  check("off: no PC Life tab", !appEl()?.querySelector(".cpr-pclife-tab[data-tab=upkeep]"));
  check("off: no system button", !buttons(sysActor.sheet).includes("cpr-sam-pclife-upkeep-button"));
  check("off: no skin tags", skinTags().length === 0, skinTags().join("|"));
  check("off: Gear Maintenance hidden", !!model.availability(gearMaintenance, null).hidden);
  check("off: data kept", api.upkeep.conditionOf(due) === "damaged");
  await game.settings.set(MODULE_ID, "upkeep", true);
  await wait(800);
  check("on again: skin tags", skinTags().length > 0);
  check("on again: Gear Maintenance", !model.availability(gearMaintenance, null).hidden);
  app.render({ parts: undefined });
  await wait(500);
  check("on again: PC Life tab", !!appEl()?.querySelector(".cpr-pclife-tab[data-tab=upkeep]"));
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  Hooks.off("createChatMessage", hook);
  await game.settings.set(MODULE_ID, "upkeep", saved);
  const own = messages.filter((id) => game.messages.has(id));
  if (own.length) await ChatMessage.deleteDocuments(own);
  for (const w of windows) await w.close?.();
}
return results;
