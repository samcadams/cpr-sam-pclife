// Live check for Lifestyle & Housing's move from cpr-hq (T301, Phase 4a): the migration, api.panels.lifestyle and
// api.lifestyle, the PC Life Lifestyle tab, the HQ seam, the Lifestyle bill (cpr-hq's old hook no longer re-fired),
// the Agent's "Billed by PC Life" hand-off, the Downtime/Lifestyle window, cpr-hq's forwards gone (Phase 5), and the
// switch. Run as the active GM in the test world, with pclife 0.5.0 and cpr-hq 3.0.0 enabled:
//   fpw eval gm -f tests/live/lifestyle.live.js
// Uses (and leaves) the actor "<prefix>T301 Life"; deletes the chat cards it makes and restores the switch.
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (key) => {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
};
const agentModule = game.modules.get("cpr-sam-agent");
const agent = agentModule?.active ? agentModule.api : null;
const hqLifestyle = await import(foundry.utils.getRoute("modules/cpr-hq/scripts/lifestyle.mjs"));

const saved = game.settings.get(MODULE_ID, "lifestyle");
const windows = [];
const messages = [];
const billed = [];
const hooks = [
  ["createChatMessage", Hooks.on("createChatMessage", (m) => messages.push(m.id))],
  [`${MODULE_ID}.billed`, Hooks.on(`${MODULE_ID}.billed`, (b) => billed.push(["pclife", b.kind]))],
  ["cpr-hq.billed", Hooks.on("cpr-hq.billed", (entry, b) => billed.push(["cpr-hq", b?.kind, entry]))]
];

try {
  // Migration: version 4 done; every character with cpr-hq housing or pets has pclife's copy, cpr-hq's kept.
  check("migration version", game.settings.get(MODULE_ID, "migration") >= 4, game.settings.get(MODULE_ID, "migration"));
  const old = game.actors.filter((a) => a.flags?.["cpr-hq"]?.housing || a.flags?.["cpr-hq"]?.pets);
  const missing = old.filter((a) => ["housing", "pets"].some((k) => a.flags["cpr-hq"][k] !== undefined && a.flags[MODULE_ID]?.[k] === undefined));
  check("actor flags copied", !missing.length, missing.map((a) => a.name).join());
  for (const key of ["lifestylePresets", "billAgentPlans"]) {
    const from = raw(`cpr-hq.${key}`);
    if (from !== undefined) check(`setting ${key} copied`, JSON.stringify(game.settings.get(MODULE_ID, key)) === JSON.stringify(from));
  }

  // The api, the partials and the settings; cpr-hq has neither its own nor forwards.
  const api = game.modules.get(MODULE_ID).api;
  const hqApi = game.modules.get("cpr-hq").api;
  const panel = api.panels.lifestyle;
  check("panel shape", panel?.partial === "cpr-sam-pclife.lifestyle" && ["available", "newUI", "context", "activate"].every((k) => typeof panel[k] === "function"));
  check("partials registered", !!Handlebars.partials["cpr-sam-pclife.lifestyle"] && !!Handlebars.partials["cpr-sam-pclife.lifestyle-card"]);
  check("cpr-hq partials gone", !Handlebars.partials["cpr-hq.lifestyle-section"] && !Handlebars.partials["cpr-hq.lifestyle-card"]);
  check("settings registered", game.settings.settings.has(`${MODULE_ID}.lifestylePresets`) && !game.settings.settings.has("cpr-hq.lifestylePresets") && !game.settings.settings.has("cpr-hq.billAgentPlans"));
  check("cpr-hq forwards gone", ["openDowntime", "openWorkshop", "downtime", "lifestyle", "upkeep", "panels"].every((k) => !(k in hqApi)), Object.keys(hqApi).join());
  check("billing api", ["review", "charge", "invoiceAgent", "month"].every((k) => typeof api.billing[k] === "function") && api.billing.invoiceTag === "cpr-hq-bill");
  if (agent) {
    // The hand-off runs on the Agent's own ready hook, which can come a moment after the page's ready.
    for (let i = 0; i < 20 && !agent.trauma?.billedBy?.(); i++) await wait(250);
    check("Agent: Trauma billed by PC Life", agent.trauma?.billedBy?.() === "PC Life", agent.trauma?.billedBy?.());
    check("Agent: apps billed by PC Life", agent.subscriptions?.billedBy?.() === "PC Life", agent.subscriptions?.billedBy?.());
  }

  // Test character: Kibble, a Cube; no HQ.
  const actor = game.actors.getName(`${prefix}T301 Life`) ?? await Actor.create({ name: `${prefix}T301 Life`, type: "character" });
  await actor.update({ "system.lifestyle.lifeStyle.cost": 100, "system.lifestyle.lifeStyle.description": "Kibble", "system.wealth.value": 5000 });
  await actor.update({ [`flags.${MODULE_ID}.housing`]: { id: "cube", purchased: false, uncomfortable: false } });
  check("of: Kibble perks", api.lifestyle.of(actor)?.perks?.taxi?.per === "month", JSON.stringify(api.lifestyle.of(actor)));

  // The HQ seam: cpr-hq's provider (no HQ: no residence, no discount), then a stand-in, then cpr-hq's again.
  check("HQ seam: no residence", api.lifestyle.state(actor).home === null && api.lifestyle.state(actor).discount === 0);
  api.lifestyle.registerHQ({ residence: () => ({ name: "Test HQ" }), discount: () => -40 });
  const seamed = api.lifestyle.state(actor);
  check("HQ seam: tenant pays no rent", seamed.home?.name === "Test HQ" && seamed.housingCharge === 0, JSON.stringify(seamed.home));
  check("HQ seam: discount", seamed.lifestyleCharge === 60, seamed.lifestyleCharge);
  hqLifestyle.registerLifestyleHQ();
  check("HQ seam: cpr-hq's back", api.lifestyle.state(actor).housingCharge === 500, api.lifestyle.state(actor).housingCharge);

  // PC Life's "Downtime & Lifestyle" tab (opened as "lifestyle"): the card; choosing Studio saves pclife's flag.
  const app = api.openPCLife(actor, "lifestyle");
  windows.push(app);
  await wait(800);
  const root = () => app.element?.querySelector(".cpr-pclife-panel[data-pclife-panel=life] .dt-lifestyle");
  const card = () => root()?.querySelector(`[data-ls-actor="${actor.uuid}"]`);
  check("PC Life renders Lifestyle", !!card(), app.element?.innerHTML.slice(0, 200));
  check("PC Life tab", app.element?.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "life");
  check("GM buttons", !!root()?.querySelector("[data-ls-act=billLifestyle]") && !!root()?.querySelector("[data-ls-act=managePresets]"));
  const select = card()?.querySelector("select[data-ls=housing]");
  select.value = "studio";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(800);
  check("housing select saves", actor.getFlag(MODULE_ID, "housing")?.id === "studio", JSON.stringify(actor.flags[MODULE_ID]?.housing));
  check("old flag untouched", actor.flags["cpr-hq"]?.housing?.id !== "studio");
  const total = api.lifestyle.state(actor).total;
  check("state: Studio + Kibble", api.lifestyle.state(actor).housingCharge === 1500 && api.lifestyle.state(actor).lifestyleCharge === 100, JSON.stringify(api.lifestyle.state(actor)));

  // The Downtime/Lifestyle window shows the same card.
  await api.openDowntime(actor);
  await wait(800);
  const dt = foundry.applications.instances.get("cpr-sam-pclife-downtime");
  windows.push(dt);
  check("Downtime window card", !!dt?.element?.querySelector(`.dt-lifestyle [data-ls-actor="${actor.uuid}"] select[data-ls=housing]`));
  check("Downtime window bill button", !!dt?.element?.querySelector(".dt-lifestyle [data-ls-act=billLifestyle]"));

  // The Lifestyle bill, deducted: eb down by the total, one chat card, both hooks.
  const before = actor.system.wealth.value;
  const sending = api.lifestyle.billDialog([actor]);
  await wait(800);
  const dialog = [...foundry.applications.instances.values()].find((a) => a.element?.querySelector?.(".cpr-hq-bill-table"));
  check("bill dialog", !!dialog);
  const mode = dialog?.element.querySelector("select[name=mode]");
  if (mode) mode.value = "deduct";
  dialog?.element.querySelector("button[data-action=ok]")?.click();
  await sending;
  await wait(800);
  check("bill deducts", actor.system.wealth.value === before - total, `${before} -> ${actor.system.wealth.value}, total ${total}`);
  const cardMsg = messages.map((id) => game.messages.get(id)).find((m) => m?.content?.includes("cpr-hq-bill"));
  check("bill chat card", !!cardMsg, messages.length);
  check("billed hook (pclife only)", billed.some(([m, k]) => m === "pclife" && k === "lifestyle") && !billed.some(([m]) => m === "cpr-hq"), JSON.stringify(billed));

  // Switch off: no Lifestyle in PC Life, the Agent bills itself, no Lifestyle in the Downtime window; data kept.
  await game.settings.set(MODULE_ID, "lifestyle", false);
  await wait(1000);
  app.render({ parts: undefined });
  await wait(500);
  check("off: no PC Life Lifestyle", !root());
  check("off: of null", api.lifestyle.of(actor) === null);
  if (agent) check("off: Agent bills itself", !agent.trauma?.billedBy?.() && !agent.subscriptions?.billedBy?.(), `${agent.trauma?.billedBy?.()} / ${agent.subscriptions?.billedBy?.()}`);
  check("off: Downtime window without Lifestyle", !dt?.element?.querySelector(".dt-lifestyle"));
  check("off: data kept", actor.getFlag(MODULE_ID, "housing")?.id === "studio");
  await game.settings.set(MODULE_ID, "lifestyle", true);
  await wait(1000);
  if (agent) check("on again: billed by PC Life", agent.trauma?.billedBy?.() === "PC Life");
  check("on again: Downtime window card", !!dt?.element?.querySelector(`.dt-lifestyle [data-ls-actor="${actor.uuid}"]`));
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  for (const [name, id] of hooks) Hooks.off(name, id);
  if (game.settings.get(MODULE_ID, "lifestyle") !== saved) await game.settings.set(MODULE_ID, "lifestyle", saved);
  hqLifestyle.registerLifestyleHQ();
  const own = messages.filter((id) => game.messages.has(id));
  if (own.length) await ChatMessage.deleteDocuments(own);
  for (const w of windows) await w?.close?.();
}
return results;
