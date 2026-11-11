/**
 * One-time copies of the data that moved here from cpr-hq and cpr-sheet-skin (T301). On ready, the active GM
 * runs the steps newer than the world's `migration` version, in order. The old keys stay where they were as a
 * rollback copy; a later release removes them (Sam's OK).
 */
import { MODULE_ID } from "./rules.mjs";

const SETTING = "migration";

/** Steps in ascending version order. */
const STEPS = [
  { version: 1, label: "Reputation from cpr-sheet-skin", run: () => copyWorldSetting("cpr-sheet-skin.reputation", "reputation") },
  { version: 2, label: "gear upkeep from cpr-hq", run: migrateUpkeep },
  { version: 3, label: "Tech Workshop from cpr-hq", run: migrateWorkshop },
  { version: 4, label: "Lifestyle & Housing from cpr-hq", run: migrateLifestyle },
  { version: 5, label: "Downtime from cpr-hq", run: migrateDowntime }
];

export function registerMigrationSetting() {
  game.settings.register(MODULE_ID, SETTING, { scope: "world", config: false, type: Number, default: 0 });
}

/** A world setting's stored value, read raw so it works while its module is off; undefined when none is stored. */
export function storedWorldSetting(key) {
  const doc = game.settings.storage.get("world").getSetting(key);
  return doc ? JSON.parse(doc._source.value) : undefined;
}

/** Copy another module's world setting to one of ours, unless ours already has a stored value. */
async function copyWorldSetting(from, to) {
  if (storedWorldSetting(`${MODULE_ID}.${to}`) !== undefined) return;
  const value = storedWorldSetting(from);
  if (value !== undefined) await game.settings.set(MODULE_ID, to, value);
}

/**
 * Update rows copying other-scope flags `keys` to ours on `docs`, for each key ours doesn't have yet. Read raw:
 * getFlag refuses a scope whose module is off.
 */
function flagCopies(docs, scope, keys) {
  const updates = [];
  for (const doc of docs) {
    const changes = {};
    for (const key of keys) {
      const value = doc.flags?.[scope]?.[key];
      if (value !== undefined && doc.flags?.[MODULE_ID]?.[key] === undefined) changes[`flags.${MODULE_ID}.${key}`] = foundry.utils.deepClone(value);
    }
    if (Object.keys(changes).length) updates.push({ _id: doc.id, ...changes });
  }
  return updates;
}

/** Gear upkeep: the switches, the item flag and the malfunction penalty effects (cpr-hq's upkeep.mjs). */
async function migrateUpkeep() {
  for (const key of ["upkeep", "upkeepMalfunctions", "upkeepNeglect"]) await copyWorldSetting(`cpr-hq.${key}`, key);
  // `own`: the documents that hold the items and effects (an unlinked token's delta holds only its own changes).
  const copyActor = async (actor, own = actor) => {
    const items = flagCopies(own.items, "cpr-hq", ["upkeep"]);
    if (items.length) await actor.updateEmbeddedDocuments("Item", items);
    const effects = flagCopies(own.effects, "cpr-hq", ["upkeepPenalty"]);
    if (effects.length) await actor.updateEmbeddedDocuments("ActiveEffect", effects);
  };
  for (const actor of game.actors) await copyActor(actor);
  // Unlinked tokens: only what their delta holds, so inherited items stay inherited (the base actor has the copy).
  for (const scene of game.scenes) {
    for (const token of scene.tokens) if (!token.actorLink && token.actor && token.delta) await copyActor(token.actor, token.delta);
  }
  const items = flagCopies(game.items, "cpr-hq", ["upkeep"]);
  if (items.length) await Item.updateDocuments(items);
}

/** The Tech Workshop: its table rules and each character's projects and bank (cpr-hq's workshop/model.mjs). */
async function migrateWorkshop() {
  for (const key of ["workDay", "halfwayCheck", "workshopRoles"]) await copyWorldSetting(`cpr-hq.${key}`, key);
  const actors = flagCopies(game.actors, "cpr-hq", ["workshop"]);
  if (actors.length) await Actor.updateDocuments(actors);
  // Unlinked tokens: only a delta that holds its own Workshop data (otherwise it inherits the base actor's copy).
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (token.actorLink || !token.actor || !token.delta) continue;
      const [change] = flagCopies([token.delta], "cpr-hq", ["workshop"]);
      if (!change) continue;
      const { _id, ...flags } = change;
      await token.actor.update(flags);
    }
  }
}

/**
 * Lifestyle & Housing: the custom presets, the Agent billing rule, each character's housing and pets, and the
 * "Bad sleep" effects (cpr-hq's lifestyle.mjs).
 */
async function migrateLifestyle() {
  for (const key of ["lifestylePresets", "billAgentPlans"]) await copyWorldSetting(`cpr-hq.${key}`, key);
  // `own`: the document that holds the flags and effects (an unlinked token's delta holds only its own changes).
  const copyActor = async (actor, own = actor) => {
    const [change] = flagCopies([own], "cpr-hq", ["housing", "pets"]);
    if (change) {
      const { _id, ...flags } = change;
      await actor.update(flags);
    }
    const effects = flagCopies(own.effects, "cpr-hq", ["badSleep"]);
    if (effects.length) await actor.updateEmbeddedDocuments("ActiveEffect", effects);
  };
  for (const actor of game.actors) await copyActor(actor);
  for (const scene of game.scenes) {
    for (const token of scene.tokens) if (!token.actorLink && token.actor && token.delta) await copyActor(token.actor, token.delta);
  }
}

/**
 * Downtime: the switch and its rules, the settled date, the open round, the activities, and each character's
 * schedule and history (cpr-hq's downtime/model.mjs).
 */
async function migrateDowntime() {
  await copyWorldSetting("cpr-hq.downtimeSystem", "downtime");
  for (const key of ["requireFullDay", "sleepMinimum", "defaultSleep", "fatigueOnSettle", "downtimeSettled", "downtimeRound",
    "downtimeActivities", "downtimeActivitiesAdded"]) await copyWorldSetting(`cpr-hq.${key}`, key);
  // `own`: the document that holds the flags (an unlinked token's delta holds only its own changes).
  const copyActor = async (actor, own = actor) => {
    const [change] = flagCopies([own], "cpr-hq", ["downtime", "downtimeHistory"]);
    if (!change) return;
    const { _id, ...flags } = change;
    await actor.update(flags);
  };
  for (const actor of game.actors) await copyActor(actor);
  for (const scene of game.scenes) {
    for (const token of scene.tokens) if (!token.actorLink && token.actor && token.delta) await copyActor(token.actor, token.delta);
  }
}

export async function runMigrations() {
  if (!game.users.activeGM?.isSelf) return;
  const done = game.settings.get(MODULE_ID, SETTING);
  for (const step of STEPS.filter((s) => s.version > done)) {
    try {
      await step.run();
    } catch (err) {
      console.error(`${MODULE_ID} | migration ${step.version} (${step.label}) failed`, err);
      ui.notifications.error(game.i18n.format("PCLIFE.migration.failed", { step: step.label }));
      return;
    }
    await game.settings.set(MODULE_ID, SETTING, step.version);
    console.log(`${MODULE_ID} | migration ${step.version}: ${step.label}`);
  }
}
