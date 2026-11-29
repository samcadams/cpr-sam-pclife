// Live check for T357: Settle covers the whole round, not just the characters of the view it was pressed in.
// Opens PC Life on one character, presses Settle and reads the dialog's "not approved" list (the dialog is
// cancelled, nothing is settled). A character without a Lifestyle but with a schedule for the round is included.
// Run as a GM in the test world:  fpw eval gm -f tests/live/settle-scope.live.js
// Uses (and leaves) the actors "<prefix>T357 Viewed" and "<prefix>T357 No Lifestyle"; restores the round and switch.
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const model = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/model.mjs`));
const { lifestyleActors } = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/lifestyle/lifestyle.mjs`));
const api = game.modules.get(MODULE_ID).api;

const savedSwitch = game.settings.get(MODULE_ID, "downtime");
const savedRound = game.settings.get(MODULE_ID, "downtimeRound");
const DialogV2 = foundry.applications.api.DialogV2;
const savedPrompt = DialogV2.prompt;
let app;
const getActor = async (name, data = {}) => game.actors.getName(name) ?? Actor.create({ name, type: "character", ...data });

try {
  if (!savedSwitch) await game.settings.set(MODULE_ID, "downtime", true);
  const viewed = await getActor(`${prefix}T357 Viewed`);
  await viewed.update({ "system.lifestyle.lifeStyle.cost": 100, "system.lifestyle.lifeStyle.description": "Kibble" });
  const bare = await getActor(`${prefix}T357 No Lifestyle`);
  await bare.update({ "system.lifestyle.lifeStyle": null });
  check("bare has no Lifestyle", !lifestyleActors().includes(bare));

  const start = game.settings.get(MODULE_ID, "downtimeSettled");
  await game.settings.set(MODULE_ID, "downtimeRound", { id: "t357dt", start, days: 1, status: "open", mission: [], missionFor: {} });
  await viewed.setFlag(MODULE_ID, "downtime", { roundId: "t357dt", status: "approved", note: "", blocks: [] });
  await bare.setFlag(MODULE_ID, "downtime", { roundId: "t357dt", status: "submitted", note: "", blocks: [] });

  const all = model.roundParticipants();
  check("participants: full window", lifestyleActors().every((a) => all.includes(a)));
  check("participants: drafted without Lifestyle", all.includes(bare), all.map((a) => a.name).join());
  check("participants: no duplicates", new Set(all).size === all.length);

  // One-character view (the bug's case): press Settle, capture the dialog, cancel it.
  app = api.openPCLife(viewed, "life");
  await wait(1000);
  let content = null;
  DialogV2.prompt = async (opts) => { content = opts.content; return null; };
  app.element?.querySelector("[data-dt-action=settle]")?.click();
  for (let i = 0; i < 20 && content === null; i++) await wait(100);
  check("settle dialog opened", content !== null);
  check("dialog lists the character outside the view", !!content?.includes(Handlebars.escapeExpression(bare.name)), content);
  check("round still open (cancelled)", model.currentRound()?.id === "t357dt");
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  DialogV2.prompt = savedPrompt;
  await app?.close?.();
  for (const name of ["T357 Viewed", "T357 No Lifestyle"]) await game.actors.getName(`${prefix}${name}`)?.unsetFlag(MODULE_ID, "downtime");
  if (!foundry.utils.objectsEqual({ r: game.settings.get(MODULE_ID, "downtimeRound") }, { r: savedRound })) await game.settings.set(MODULE_ID, "downtimeRound", savedRound);
  if (game.settings.get(MODULE_ID, "downtime") !== savedSwitch) await game.settings.set(MODULE_ID, "downtime", savedSwitch);
}
return results;
