// Live check for the Tech Workshop's move from cpr-hq (T301): the migration, api.panels.workshop and api.workshop, a
// Tech with no HQ (one-slot bench, no HQ card), an HQ Workshop's bench slots and card (cpr-hq 2.0.0's provider), the
// HQ's Workshop page, downtime banking, an old cpr-hq chat card, the skin's tab, cpr-hq's forwards gone (Phase 5) and the switch.
// Run as the active GM in the test world, with pclife 0.5.0, cpr-hq 3.0.0 and cpr-sheet-skin enabled:
//   fpw eval gm -f tests/live/workshop.live.js
// Uses (and leaves) the actors "<prefix>T301 Tech" and "<prefix>T301 Skin Tech" and the HQ "<prefix>T301 HQ"; deletes
// the chat cards it makes and restores the switch.
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (key) => {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
};
const techFor = async (name, sheetClass) => {
  const actor = game.actors.getName(name)
    ?? await Actor.create({ name, type: "character", ...(sheetClass ? { flags: { core: { sheetClass } } } : {}) });
  if (!actor.itemTypes.role.some((r) => r.name.toLowerCase() === "tech")) await actor.createEmbeddedDocuments("Item", [{ name: "Tech", type: "role" }]);
  return actor;
};

const saved = game.settings.get(MODULE_ID, "workshop");
const windows = [];
const messages = [];
const hook = Hooks.on("createChatMessage", (m) => messages.push(m.id));
const hqApi = game.modules.get("cpr-hq").api;

try {
  const api = game.modules.get(MODULE_ID).api;
  check("versions", !foundry.utils.isNewerVersion("0.3.0", game.modules.get(MODULE_ID).version) && !foundry.utils.isNewerVersion("2.0.0", game.modules.get("cpr-hq").version),
    `${game.modules.get(MODULE_ID).version} / ${game.modules.get("cpr-hq").version}`);

  // Migration: version 3; every actor with cpr-hq Workshop data has pclife's copy, and cpr-hq's is still there.
  // (Right after a reload the ready-time migration may still be running.)
  for (let i = 0; i < 20 && game.settings.get(MODULE_ID, "migration") < 3; i++) await wait(500);
  check("migration version", game.settings.get(MODULE_ID, "migration") >= 3, game.settings.get(MODULE_ID, "migration"));
  const old = game.actors.filter((a) => a.flags?.["cpr-hq"]?.workshop);
  const missing = old.filter((a) => !a.flags?.[MODULE_ID]?.workshop).map((a) => a.name);
  check("actor flags copied", !missing.length, `${missing.join()} (of ${old.length})`);
  for (const key of ["workDay", "halfwayCheck", "workshopRoles"]) {
    const from = raw(`cpr-hq.${key}`);
    if (from !== undefined) check(`setting ${key} copied`, game.settings.get(MODULE_ID, key) === from, `${from} / ${game.settings.get(MODULE_ID, key)}`);
  }

  // The panel, partials, api.workshop and the settings groups; cpr-hq no longer forwards.
  const panel = api.panels.workshop;
  check("panel shape", panel?.partial === "cpr-sam-pclife.ws-panel" && ["available", "newUI", "context", "activate"].every((k) => typeof panel[k] === "function"));
  check("partials", ["ws-panel", "ws-layout", "ws-profile", "ws-bench", "ws-row"].every((p) => Handlebars.partials[`cpr-sam-pclife.${p}`])
    && !!Handlebars.partials["cpr-hq.ws-hq-card"] && !Handlebars.partials["cpr-hq.ws-panel"]);
  check("api.workshop", ["enabled", "available", "isTech", "benchSize", "data", "registerHQ", "bankDowntime", "refresh"].every((k) => typeof api.workshop[k] === "function"));
  check("settings groups", api.settings.groups.map((g) => g.id).join() === "workshop,upkeep,reputation,lifestyle,lifestylePresets,downtime,activities", api.settings.groups.map((g) => g.id).join());
  check("cpr-hq groups lose workshop", !hqApi.settings.groups.some((g) => g.id === "workshop"));
  check("cpr-hq forwards gone", !("openWorkshop" in hqApi) && !("panels" in hqApi));

  // A Tech with no HQ: the Workshop, a one-slot bench, no HQ card.
  const tech = await techFor(`${prefix}T301 Tech`);
  for (const entry of game.journal.filter((e) => hqApi.isHQ(e) && hqApi.getHQ(e).crew.some((m) => m.uuid === tech.uuid))) {
    await hqApi.updateHQ(entry, { crew: hqApi.getHQ(entry).toObject().crew.filter((m) => m.uuid !== tech.uuid) });
  }
  check("no-HQ Tech: available", api.workshop.available(tech));
  check("no-HQ Tech: bench 1", api.workshop.benchSize(tech) === 1, api.workshop.benchSize(tech));
  const buttons = (sheet) => { const controls = []; Hooks.callAll("getHeaderControlsActorSheetV2", sheet, controls); return controls.map((b) => b.action); };
  check("system sheet button", buttons(tech.sheet).includes("cpr-sam-pclife-workshop-button"), buttons(tech.sheet).join());
  const app = api.openPCLife(tech, "workshop");
  windows.push(app);
  await wait(800);
  const appEl = () => app.element;
  const wsPanel = () => appEl()?.querySelector(".cpr-pclife-panel[data-pclife-panel=workshop] .ws-panel");
  const open = () => [...(wsPanel()?.querySelectorAll(".ws-slot[data-ws-slot]:not(.locked)") ?? [])].length;
  check("openPCLife opens the Workshop tab", appEl()?.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "workshop" && !!wsPanel());
  check("no-HQ Tech: one open slot", open() === 1, open());
  check("no-HQ Tech: no HQ card", !wsPanel()?.querySelector(".ws-hq"));

  // An HQ with a rank-2 Workshop and the Tech as full crew: 1 + 2 slots, the card with its rank.
  const hqName = `${prefix}T301 HQ`;
  const entry = game.journal.getName(hqName) ?? await hqApi.createHQ({ name: hqName, renderSheet: false });
  await hqApi.updateHQ(entry, { status: "active", improvements: { ...hqApi.getHQ(entry).toObject().improvements, workshop: { rank: 2 } },
    crew: [{ uuid: tech.uuid, tenant: false, teamMember: false, sponsor: "" }] });
  await wait(800);
  check("HQ Tech: bench 3", api.workshop.benchSize(tech) === 3, api.workshop.benchSize(tech));
  check("HQ Tech: three open slots", open() === 3, open());
  check("HQ card shown", !!wsPanel()?.querySelector(".ws-hq.has-workshop [data-hq-ws-action=openHQ]"), wsPanel()?.querySelector(".ws-hq")?.outerHTML.slice(0, 200));
  check("HQ card: no advance at top rank", !wsPanel()?.querySelector(".ws-hq [data-hq-ws-action=advanceWorkshop]"));
  // Rank 1: 1 + 1 slots, and the GM can upgrade from the card.
  await hqApi.updateHQ(entry, { improvements: { ...hqApi.getHQ(entry).toObject().improvements, workshop: { rank: 1 } } });
  await wait(800);
  check("rank 1: bench 2", api.workshop.benchSize(tech) === 2 && open() === 2, `${api.workshop.benchSize(tech)} / ${open()}`);
  check("rank 1: GM advance button", !!wsPanel()?.querySelector(".ws-hq [data-hq-ws-action=advanceWorkshop]"));
  await hqApi.updateHQ(entry, { improvements: { ...hqApi.getHQ(entry).toObject().improvements, workshop: { rank: 2 } } });
  // As a Team Member, or with the HQ out of reach: back to one slot.
  await hqApi.updateHQ(entry, { crew: [{ uuid: tech.uuid, tenant: false, teamMember: true, sponsor: "" }] });
  check("Team Member: bench 1", api.workshop.benchSize(tech) === 1, api.workshop.benchSize(tech));
  await hqApi.updateHQ(entry, { status: "suspended", crew: [{ uuid: tech.uuid, tenant: false, teamMember: false, sponsor: "" }] });
  await wait(800);
  check("no access: bench 1", api.workshop.benchSize(tech) === 1, api.workshop.benchSize(tech));
  check("no access: card note", !!wsPanel()?.querySelector(".ws-hq .hint .fa-door-closed"));
  await hqApi.updateHQ(entry, { status: "active" });
  await wait(500);

  // The HQ's Workshop page: the crew's Tech and their panel, without the card.
  await entry.sheet.render(true);
  windows.push(entry.sheet);
  await wait(800);
  entry.sheet.changeTab("workshop", "page");
  await wait(800);
  const page = entry.sheet.element.querySelector(".ws-hq-page");
  check("HQ page panel", !!page?.querySelector(`.ws-panel[data-actor-uuid="${tech.uuid}"]`), page?.innerHTML.slice(0, 200));
  check("HQ page: no card", !page?.querySelector(".ws-hq"));

  // Downtime banking (settling a round calls it since pclife 0.5.0; tests/live/downtime.live.js settles one).
  const ws = await import(foundry.utils.getRoute("modules/cpr-hq/scripts/workshop.mjs"));
  check("cpr-hq workshopAccess", ws.workshopAccess(tech)?.rank === 2, JSON.stringify(ws.workshopAccess(tech)?.rank));
  await api.workshop.bankDowntime(tech, 8);
  check("bankDowntime banks hours", api.workshop.data(tech).bank === 8, api.workshop.data(tech).bank);

  // An old cpr-hq "new project" card opens the Tech's PC Life Workshop.
  await app.close();
  await wait(300);
  const card = await ChatMessage.create({
    whisper: [game.user.id],
    content: `<div class="cpr-hq-ws-notice">${prefix}T301 old card <button type="button" data-cpr-hq-workshop="${tech.uuid}">Review</button></div>`
  });
  await wait(800);
  ui.chat.element.querySelector(`[data-message-id="${card.id}"] [data-cpr-hq-workshop]`)?.click();
  await wait(1000);
  const reopened = foundry.applications.instances.get(`cpr-sam-pclife-${tech.id}`);
  if (reopened) windows.push(reopened);
  check("old card opens PC Life Workshop", !!reopened?.rendered && reopened.element.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "workshop");

  // Sam's CPR Sheet: the Workshop tab with pclife's panel; the header button hidden.
  const skinTech = await techFor(`${prefix}T301 Skin Tech`, "cpr-sheet-skin.CPRLabSheet");
  const sheet = skinTech.sheet;
  await sheet.render({ force: true });
  windows.push(sheet);
  await wait(800);
  const skinPanel = () => sheet.element.querySelector('.tab[data-tab=workshop] [data-lab-pclife=workshop] .ws-panel');
  check("skin Workshop tab", !!sheet.element.querySelector('[data-tab=workshop]') && !!skinPanel());
  check("skin hides button", !buttons(sheet).includes("cpr-sam-pclife-workshop-button"), buttons(sheet).join());

  // Switch off: not available, no button, no tab. Data kept.
  await game.settings.set(MODULE_ID, "workshop", false);
  await wait(800);
  check("off: not available", !api.workshop.available(tech));
  check("off: no system button", !buttons(tech.sheet).includes("cpr-sam-pclife-workshop-button"));
  check("off: no PC Life tab", !reopened?.element?.querySelector(".cpr-pclife-tab[data-tab=workshop]"));
  check("off: no skin tab", !skinPanel());
  check("off: data kept", api.workshop.data(tech).bank === 8);
  await game.settings.set(MODULE_ID, "workshop", true);
  await wait(800);
  check("on again: skin tab", !!skinPanel());
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  Hooks.off("createChatMessage", hook);
  await game.settings.set(MODULE_ID, "workshop", saved);
  const own = messages.filter((id) => game.messages.has(id));
  if (own.length) await ChatMessage.deleteDocuments(own);
  for (const w of windows) await w.close?.();
}
return results;
