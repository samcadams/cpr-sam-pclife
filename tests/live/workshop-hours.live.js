// Live check for T403: a bench spend stops where the first project that gets hours reaches its check or its end (no
// slot loses hours past it), the panel says why, and the GM's hour edits (bench +/-, the review's "Hours done") are
// logged and finish a checked project. Run as a GM in the test world with pclife and cpr-hq enabled:
//   fpw eval gm -f tests/live/workshop-hours.live.js
// Uses (and leaves) the actor "<prefix>T403 Tech" and the HQ "<prefix>T403 HQ"; restores halfwayCheck.
const MODULE_ID = "cpr-sam-pclife";
const prefix = game.user.name.replace(/^ClaudeGM(\d+)$/, "Claude$1 ");
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const m = await import(`/modules/${MODULE_ID}/scripts/workshop/model.mjs`);
const api = game.modules.get(MODULE_ID).api;
const hqApi = game.modules.get("cpr-hq").api;
const savedHalfway = game.settings.get(MODULE_ID, "halfwayCheck");
const windows = [];

const project = (id, name, type, hours, progress, extra = {}) => ({ id, name, type, hours, progress, dv: 15, status: "approved",
  materials: "", materialsReady: true, skill: "Basic Tech", attempts: [], ...extra });

try {
  await game.settings.set(MODULE_ID, "halfwayCheck", "invent");
  const name = `${prefix}T403 Tech`;
  const tech = game.actors.getName(name) ?? await Actor.create({ name, type: "character" });
  if (!tech.itemTypes.role.some((r) => r.name.toLowerCase() === "tech")) await tech.createEmbeddedDocuments("Item", [{ name: "Tech", type: "role" }]);
  const hqName = `${prefix}T403 HQ`;
  const entry = game.journal.getName(hqName) ?? await hqApi.createHQ({ name: hqName, renderSheet: false });
  await hqApi.updateHQ(entry, { status: "active", improvements: { ...hqApi.getHQ(entry).toObject().improvements, workshop: { rank: 1 } },
    crew: [{ uuid: tech.uuid, tenant: false, teamMember: false, sponsor: "" }] });
  check("bench 2", api.workshop.benchSize(tech) === 2, api.workshop.benchSize(tech));

  // Main: 100h to go. Slot 2: an invention 2h from its halfway check (10 of 20).
  const reset = (bank = 30) => tech.update({ [`flags.${MODULE_ID}.workshop`]: { bank, bench: ["t403main", "t403near"], log: [], projects: [
    project("t403main", "Claude T403 Main", "fabricate", 100, 0),
    project("t403near", "Claude T403 Near", "invent", 20, 8)
  ] } });
  await reset();
  let plan = m.benchPlan(tech);
  check("max stops at the near check", plan.max === 2, plan.max);
  check("stop names the near project", plan.stop?.id === "t403near", plan.stop?.id);

  const app = api.openPCLife(tech, "workshop");
  windows.push(app);
  await wait(800);
  const panel = () => app.element?.querySelector(".cpr-pclife-panel[data-pclife-panel=workshop] .ws-panel");
  check("slider max 2", panel()?.querySelector("input[type=range][data-ws-hours]")?.max === "2", panel()?.querySelector("input[type=range][data-ws-hours]")?.max);
  check("stop hint shown", /Claude T403 Near/.test(panel()?.querySelector(".ws-stop")?.textContent ?? ""), panel()?.querySelector(".ws-work")?.textContent);

  // Asking for more than the stop spends only up to it.
  await m.work(tech, 30);
  let data = api.workshop.data(tech);
  const p = (id) => data.projects.find((x) => x.id === id);
  check("work capped: bank 28", data.bank === 28, data.bank);
  check("work capped: main 2, near 10", p("t403main").progress === 2 && p("t403near").progress === 10, `${p("t403main").progress} / ${p("t403near").progress}`);
  check("near needs its roll", m.needsRoll(p("t403near")));
  // The near project waits on its roll, so it takes no hours: the rest goes to the main project, no stop.
  plan = m.benchPlan(tech);
  check("then max is the bank", plan.max === 28 && !plan.stop, `${plan.max} / ${plan.stop?.id}`);

  // Bank smaller than the stop: the bank is the limit, no stop hint.
  await reset(1);
  plan = m.benchPlan(tech);
  check("bank below the stop: no hint", plan.max === 1 && !plan.stop, `${plan.max} / ${plan.stop?.id}`);

  // GM +/- on the bench card: 1h a click, 10 with Shift, logged.
  await reset();
  await wait(500);
  const plus = () => panel()?.querySelector('[data-ws-slot="0"] [data-ws-action=gmHours][data-delta="1"]');
  check("GM +/- buttons", !!plus() && !!panel()?.querySelector('[data-ws-slot="0"] [data-ws-action=gmHours][data-delta="-1"]'));
  plus()?.click();
  await wait(500);
  data = api.workshop.data(tech);
  check("+ adds 1h", p("t403main").progress === 1, p("t403main").progress);
  plus()?.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  await wait(500);
  data = api.workshop.data(tech);
  check("Shift+ adds 10h", p("t403main").progress === 11, p("t403main").progress);
  check("logged", data.log.at(-1)?.type === "gmHours" && /11\/100h/.test(data.log.at(-1)?.text), JSON.stringify(data.log.at(-1)));
  await m.adjustProgress(tech, "t403main", -50);
  data = api.workshop.data(tech);
  check("- clamps at 0", p("t403main").progress === 0, p("t403main").progress);

  // A checked invention that gets its last hours from the GM is done (as from work()).
  await m.adjustProgress(tech, "t403near", 0);
  await tech.update({ [`flags.${MODULE_ID}.workshop.projects`]: data.projects.map((x) => (x.id === "t403near" ? { ...x, checked: true, progress: 18 } : x)) });
  await m.adjustProgress(tech, "t403near", 5);
  data = api.workshop.data(tech);
  check("GM finishes a checked project", p("t403near").status === "complete" && p("t403near").progress === 20, `${p("t403near").status} ${p("t403near").progress}`);

  // The review's "Hours done" on an approved project is logged too.
  await m.reviewProject(tech, "t403main", { ...p("t403main"), progress: 40 }, null);
  data = api.workshop.data(tech);
  check("review edit logged", p("t403main").progress === 40 && data.log.at(-1)?.type === "gmHours", JSON.stringify(data.log.at(-1)));
} catch (err) {
  check("no exception", false, err.stack);
} finally {
  await game.settings.set(MODULE_ID, "halfwayCheck", savedHalfway);
  for (const w of windows) await w.close?.();
}
return results;
