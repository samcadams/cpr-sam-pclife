// Live check for Reputation's move from cpr-sheet-skin (T301): the migration, api.panels, the PC Life window,
// the system sheet's header button, the skin's Life tab and the reputationSystem switch.
// Run as the active GM in the test world, with pclife and cpr-sheet-skin 0.4.0 enabled:
//   fpw eval gm -f tests/live/reputation.live.js
// Uses (and leaves) the actors "<prefix>T301 System" and "<prefix>T301 Skin"; restores the switch.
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

const saved = game.settings.get(MODULE_ID, "reputationSystem");
const windows = [];

try {
  // Migration: version 1 done, pclife's copy matches the skin's rollback copy, which is still there.
  const skinData = raw("cpr-sheet-skin.reputation");
  const ours = game.settings.get(MODULE_ID, "reputation");
  check("migration version", game.settings.get(MODULE_ID, "migration") >= 1, game.settings.get(MODULE_ID, "migration"));
  check("skin copy kept", !!skinData?.entities);
  if (skinData?.entities) {
    const names = (d) => Object.values(d.entities).map((e) => e.name).sort().join();
    check("entities copied", Object.keys(skinData.entities).every((id) => ours.entities[id]), `${names(skinData)} / ${names(ours)}`);
  }

  // api.panels.
  const api = game.modules.get(MODULE_ID).api;
  const panel = api.panels.reputation;
  check("panel shape", panel?.partial === "cpr-sam-pclife.reputation" && ["available", "newUI", "context", "activate"].every((k) => typeof panel[k] === "function"));
  check("partial registered", !!Handlebars.partials["cpr-sam-pclife.reputation"]);
  check("settings group", api.settings.groups.some((g) => g.id === "reputation"), JSON.stringify(api.settings.groups.map((g) => g.id)));

  // System sheet: header button opens PC Life on the Reputation tab, themed by the skin.
  const sysActor = await actorFor(`${prefix}T301 System`);
  const buttons = (sheet) => { const controls = []; Hooks.callAll("getHeaderControlsActorSheetV2", sheet, controls); return controls.map((b) => b.action); };
  check("system sheet button", buttons(sysActor.sheet).includes("cpr-sam-pclife-reputation-button"), buttons(sysActor.sheet).join());
  const app = api.openPCLife(sysActor, "reputation");
  windows.push(app);
  await wait(800);
  const appEl = () => app.element;
  check("PC Life renders Rep", !!appEl()?.querySelector(".cpr-pclife-panel[data-pclife-panel=reputation] .cprlab-rep"));
  check("PC Life tab", appEl()?.querySelector(".cpr-pclife-tab.active")?.dataset.tab === "reputation");
  const theme = game.modules.get("cpr-sheet-skin")?.active ? game.modules.get("cpr-sheet-skin").api.getPrefs().theme : null;
  check("theme hand-off", theme ? appEl().classList.contains(`cprskin-theme-${theme}`) : !appEl().classList.contains("cprskin"), appEl()?.className);
  check("palette applies", getComputedStyle(appEl()).getPropertyValue("--sk-accent").trim() !== "", appEl()?.className);
  // Without the skin's classes, pclife's default (HQ) palette and the link reset apply.
  const skinClasses = [...appEl().classList].filter((c) => c.startsWith("cprskin"));
  appEl().classList.remove(...skinClasses);
  const plain = getComputedStyle(appEl());
  check("default palette", plain.getPropertyValue("--sk-accent").trim() === "#31c6d4" && plain.getPropertyValue("--sk-radius").trim() === "4px", plain.getPropertyValue("--sk-accent"));
  const link = appEl().querySelector(".cprlab-rep-facedown");
  check("links not system red", getComputedStyle(link).color === plain.color, `${getComputedStyle(link).color} / ${plain.color}`);
  appEl().classList.add(...skinClasses);

  // Skin sheet: Rep block on the Life tab, chip opens it, pclife's header button hidden.
  const skinActor = await actorFor(`${prefix}T301 Skin`, "cpr-sheet-skin.CPRLabSheet");
  const sheet = skinActor.sheet;
  await sheet.render({ force: true });
  windows.push(sheet);
  const el = () => sheet.element;
  check("skin Life tab Rep", !!el().querySelector(".tab[data-tab=lifepath] [data-lab-pclife=reputation] .cprlab-rep"));
  check("skin chip opens Rep", !!el().querySelector("[data-lab-rep-chip]"));
  check("skin hides button", !buttons(sheet).includes("cpr-sam-pclife-reputation-button"), buttons(sheet).join());
  const tiles = el().querySelectorAll("[data-lab-rep-entity]").length;
  const appTiles = appEl().querySelectorAll("[data-lab-rep-entity]").length;
  check("same tiles on both", tiles === appTiles, `${tiles} / ${appTiles}`);

  // Switch off: gone everywhere, the skin's chip keeps a ledger button.
  await game.settings.set(MODULE_ID, "reputationSystem", false);
  await wait(800);
  check("off: skin no Rep", !el().querySelector(".cprlab-rep"));
  check("off: chip ledger", !el().querySelector("[data-lab-rep-chip]") && !!el().querySelector(".cprlab-chip .reputation-open-ledger"));
  check("off: no system button", !buttons(sysActor.sheet).includes("cpr-sam-pclife-reputation-button"));
  // PC Life drops the tab (falling back to another panel's, or "empty" when none is left).
  check("off: no PC Life tab", !appEl()?.querySelector(".cpr-pclife-tab[data-tab=reputation]") && !appEl()?.querySelector(".cprlab-rep"));
  await game.settings.set(MODULE_ID, "reputationSystem", true);
  await wait(800);
  check("on again: skin Rep", !!el().querySelector(".cprlab-rep"));
  api.openPCLife(sysActor, "reputation");
  await wait(800);
  check("on again: PC Life Rep", !!appEl()?.querySelector(".cprlab-rep"));
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  await game.settings.set(MODULE_ID, "reputationSystem", saved);
  for (const w of windows) await w.close?.();
}
return results;
