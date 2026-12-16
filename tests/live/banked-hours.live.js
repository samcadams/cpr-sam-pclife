// Live check for T402: the Banked hours table rule. A 5-day round with Hustle every day and 2h of Standard Therapy on
// day 4, a 1h mission on day 3: the planner's bank bars, nothing Interrupted, settle banks the hours (cap, carry-over),
// the Apply panel shows one row per completion (Hustle note, therapy Humanity and cost), and the Hustle note applies.
// cpr-hq's Training Area: Practice starts only from a round that fills the Training bank (two more one-round settles).
// Run as a GM in the test world:  fpw eval gm -f tests/live/banked-hours.live.js
// Uses (and leaves) the actor "<prefix>T402 Banked" and the HQ "<prefix>T402 HQ"; clears its Practice; restores the rule, the settled date and the round. Settling fires
// downtimeSettled, so every HQ's unapplied time is reset (as in downtime.live.js).
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const model = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/model.mjs`));
const apply = await import(foundry.utils.getRoute(`modules/${MODULE_ID}/scripts/downtime/apply.mjs`));
const api = game.modules.get(MODULE_ID).api;

const saved = Object.fromEntries(["downtime", "bankedHours", "downtimeSettled", "downtimeRound"].map((k) => [k, game.settings.get(MODULE_ID, k)]));
let app;

try {
  check("rule registered, off by default", game.settings.settings.get(`${MODULE_ID}.bankedHours`)?.default === false);
  if (!saved.downtime) await game.settings.set(MODULE_ID, "downtime", true);

  await game.settings.set(MODULE_ID, "bankedHours", false);
  const strict = model.blockSpec({ activity: "hustle" });
  check("rule off: Hustle fixed 16h", !strict.flexible && strict.minHours === 16 && !strict.banked, JSON.stringify(strict));
  check("rule off: placing Hustle makes a group", model.blocksFor(model.activity("hustle"), 8).every((b) => b.group));

  await game.settings.set(MODULE_ID, "bankedHours", true);
  const spec = model.blockSpec({ activity: "hustle" });
  check("rule on: Hustle flexible from 2h, bank 80h", spec.flexible && spec.minHours === 2 && spec.banked?.threshold === 80, JSON.stringify(spec.banked));
  const placed = model.blocksFor(model.activity("hustle"), 8);
  check("rule on: one 2h block, no group", placed.length === 1 && placed[0].length === 2 && placed[0].start === 8 && !("group" in placed[0]), JSON.stringify(placed));
  const therapyPlaced = model.blocksFor(model.activity("therapy"), 8);
  check("rule on: therapy places one 2h block too", therapyPlaced.length === 1 && therapyPlaced[0].length === 2, JSON.stringify(therapyPlaced));

  const actor = game.actors.getName(`${prefix}T402 Banked`) ?? await Actor.create({ name: `${prefix}T402 Banked`, type: "character" });
  await actor.update({ [`flags.${MODULE_ID}.-=banks`]: null, [`flags.${MODULE_ID}.-=downtimeHistory`]: null });
  await actor.setFlag(MODULE_ID, "banks", { hustle: { hours: 32 }, therapy: { hours: 38 } });

  const start = model.dayStart(saved.downtimeSettled ?? game.time.worldTime);
  const round = { id: "t402dt", start, startAt: start, endAt: start + (5 * model.DAY), days: 5, status: "open", mission: [],
    missionFor: { [actor.uuid]: [{ id: "m1", activity: "mission", start: 48 + 14, length: 1 }] } };
  await game.settings.set(MODULE_ID, "downtimeRound", round);
  const blocks = [];
  for (let d = 0; d < 5; d++) {
    blocks.push({ id: `s${d}`, activity: "sleep", start: d * 24, length: 8 });
    if (d === 3) {
      blocks.push({ id: "t3", activity: "therapy", start: (d * 24) + 8, length: 2 });
      blocks.push({ id: `h${d}`, activity: "hustle", start: (d * 24) + 10, length: 14 });
    } else blocks.push({ id: `h${d}`, activity: "hustle", start: (d * 24) + 8, length: 16 });
  }
  await actor.setFlag(MODULE_ID, "downtime", { roundId: "t402dt", status: "approved", note: "", blocks });

  check("mission cuts nothing to Interrupted", model.interruptedBlocks(model.currentRound(), actor).size === 0);
  const preview = model.bankPreview(actor, model.scheduleBlocks(model.currentRound(), actor, blocks));
  const hp = preview.find((b) => b.id === "hustle");
  const tp = preview.find((b) => b.id === "therapy");
  check("preview: Hustle 32 + 77 = 1 due, 29 left", hp?.gained === 77 && hp.completions === 1 && hp.after === 29, JSON.stringify(hp));
  check("preview: Therapy 38 + 2 = 1 due, 0 left", tp?.gained === 2 && tp.completions === 1 && tp.after === 0, JSON.stringify(tp));

  app = api.openPCLife(actor, "life");
  await wait(1200);
  const bars = [...(app.element?.querySelectorAll(".dt-banks li") ?? [])].map((li) => li.textContent.replace(/\s+/g, " ").trim());
  check("planner shows two bank bars", bars.length === 2, JSON.stringify(bars));
  check("Hustle bar label", bars.some((t) => t.includes("Hustle") && t.includes("32 → 109 / 80h") && t.includes("1 ready to roll · 29h toward the next")), JSON.stringify(bars));
  const label = app.element?.querySelector(".dt-banks li:has(strong) .dt-bank-label");
  const name = app.element?.querySelector(".dt-banks li .dt-bank-name");
  check("bank label with a due count stays on one line", !!label && label.offsetHeight <= name.offsetHeight + 2, `${label?.offsetHeight} vs ${name?.offsetHeight}`);
  await app.close();
  app = null;

  await model.settleRound([actor], { applyFatigue: false });
  const banks = actor.getFlag(MODULE_ID, "banks");
  check("settle: banks carried over", banks?.hustle?.hours === 29 && banks?.therapy?.hours === 0, JSON.stringify(banks));
  const entry = actor.getFlag(MODULE_ID, "downtimeHistory")?.at(-1);
  check("settle: history entry records the bank", entry?.bank?.hustle?.completions === 1 && entry?.bank?.therapy?.gained === 2, JSON.stringify(entry?.bank));

  const rows = apply.applyContext([actor]).find((r) => r.id === "t402dt")?.characters[0]?.rows ?? [];
  const keys = rows.map((r) => `${r.kind}:${r.key}`).sort();
  check("apply rows: one per completion, none per block",
    JSON.stringify(keys) === JSON.stringify(["bank:bank-hustle-0", "humanity:bank-therapy-0", "paid:bank-therapy-0"]), JSON.stringify(keys));
  check("therapy row rolls 2d6, costs 500eb", rows.some((r) => r.formula === "2d6") && rows.some((r) => r.kind === "paid" && r.value === 500));

  const before = game.messages.size;
  const done = await apply.applyEffect(actor, "t402dt", "bank", "bank-hustle-0");
  const after = actor.getFlag(MODULE_ID, "downtimeHistory").at(-1).applied;
  check("Hustle note applies and posts", done && after.bank?.["bank-hustle-0"]?.note && game.messages.size === before + 1, JSON.stringify(after));
  check("Past Days lists the result", apply.appliedResults(actor)[0]?.lines.some((l) => l.includes("Hustle")));

  // Training Area (cpr-hq): full crew of an active HQ with the area, a Training block with a skill each round.
  const hqApi = game.modules.get("cpr-hq").api;
  const training = await import(foundry.utils.getRoute("modules/cpr-hq/scripts/training.mjs"));
  const hqEntry = game.journal.getName(`${prefix}T402 HQ`) ?? await hqApi.createHQ({ name: `${prefix}T402 HQ`, renderSheet: false });
  await hqApi.updateHQ(hqEntry, { status: "active", improvements: { trainingArea: { rank: 1 } },
    crew: [{ uuid: actor.uuid, tenant: false, teamMember: false, sponsor: "" }] });
  await training.clearPractice([actor]);
  const practiced = () => actor.getFlag("cpr-hq", "practice")?.skills ?? [];
  const settleTraining = async (id, bankHours) => {
    const at = model.dayStart(game.settings.get(MODULE_ID, "downtimeSettled"));
    await actor.setFlag(MODULE_ID, "banks", { training: { hours: bankHours } });
    await game.settings.set(MODULE_ID, "downtimeRound", { id, start: at, startAt: at, endAt: at + model.DAY, days: 1, status: "open", mission: [], missionFor: {} });
    await actor.setFlag(MODULE_ID, "downtime", { roundId: id, status: "approved", note: "", blocks: [
      { id: "ts", activity: "sleep", start: 0, length: 8 }, { id: "tt", activity: "training", start: 8, length: 16, detail: "Handgun" }] });
    await model.settleRound([actor], { applyFatigue: false });
    await wait(1000); // cpr-hq's downtimeSettled handler isn't awaited
  };
  await settleTraining("t402tr1", 0);
  check("Training bank not full: no Practice", practiced().length === 0 && actor.getFlag(MODULE_ID, "banks")?.training?.hours === 16,
    JSON.stringify({ practice: practiced(), bank: actor.getFlag(MODULE_ID, "banks") }));
  await settleTraining("t402tr2", 70);
  check("Training bank filled: Practice Handgun", practiced().includes("Handgun") && actor.getFlag(MODULE_ID, "banks")?.training?.hours === 6,
    JSON.stringify({ practice: practiced(), bank: actor.getFlag(MODULE_ID, "banks") }));
  await training.clearPractice([actor]);
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  await app?.close?.();
  await game.actors.getName(`${prefix}T402 Banked`)?.unsetFlag(MODULE_ID, "downtime");
  for (const [key, value] of Object.entries(saved)) {
    if (!foundry.utils.objectsEqual({ v: game.settings.get(MODULE_ID, key) }, { v: value })) await game.settings.set(MODULE_ID, key, value);
  }
}
return results;
