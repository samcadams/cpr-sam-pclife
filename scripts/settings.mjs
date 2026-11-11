import { MODULE_ID, TABLE_RULES, SETTING_GROUPS } from "./rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const loc = (key) => game.i18n.localize(key);

/** The settings, grouped in setup order, labels localized now. */
function settingsGroups() {
  return SETTING_GROUPS.map((g) => ({
    ...g, keys: [...g.keys],
    label: loc(`PCLIFE.settings.group.${g.id}.label`), hint: loc(`PCLIFE.settings.group.${g.id}.hint`)
  }));
}

/** One form field for a registered setting. */
function ruleField(key) {
  const setting = game.settings.settings.get(`${MODULE_ID}.${key}`);
  const value = game.settings.get(MODULE_ID, key);
  const field = { key, id: `cpr-sam-pclife-rule-${key}`, name: loc(setting.name), hint: loc(setting.hint), value };
  if (setting.type === Boolean) return { ...field, checkbox: true };
  if (setting.choices) return { ...field, choices: Object.entries(setting.choices)
    .map(([choice, label]) => ({ value: choice, label: loc(label), selected: String(choice) === String(value) })) };
  if (setting.type === Number) return { ...field, number: true, range: setting.range ?? {} };
  return { ...field, text: true };
}

/** GM: the Table rules form, from Configure Settings. Sections are the groups the Table rules menu edits. */
class TableRulesApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "cpr-sam-pclife-table-rules",
    tag: "form",
    classes: ["cpr-sam-pclife-table-rules"],
    window: { title: "PCLIFE.settings.menu.tableRules.name", icon: "fa-solid fa-scale-balanced", contentClasses: ["standard-form"] },
    position: { width: 560, height: "auto" },
    form: { handler: TableRulesApp.#onSubmit, closeOnSubmit: true }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/table-rules.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  async _prepareContext() {
    const groups = settingsGroups().filter((g) => g.menu === "tableRules")
      .map((g) => ({ ...g, fields: g.keys.map(ruleField) }));
    return { groups, buttons: [{ type: "submit", icon: "fa-solid fa-floppy-disk", label: "PCLIFE.save" }] };
  }

  /** Save the values that changed. */
  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    for (const group of SETTING_GROUPS.filter((g) => g.menu === "tableRules")) {
      for (const key of group.keys) {
        if (!(key in data)) continue;
        const { type } = game.settings.settings.get(`${MODULE_ID}.${key}`);
        const value = type === Boolean ? !!data[key] : type === Number ? Number(data[key]) : String(data[key] ?? "");
        if (value !== game.settings.get(MODULE_ID, key)) await game.settings.set(MODULE_ID, key, value);
      }
    }
  }
}

/**
 * init: the table rules and their Configure Settings menu. After a rule changes (on every client), `onChange[key]`
 * runs with the new value, then `redraw`.
 */
export function registerTableSettings(redraw, onChange = {}) {
  game.settings.registerMenu(MODULE_ID, "tableRules", {
    name: "PCLIFE.settings.menu.tableRules.name", label: "PCLIFE.settings.menu.tableRules.label",
    hint: "PCLIFE.settings.menu.tableRules.hint", icon: "fa-solid fa-scale-balanced", type: TableRulesApp, restricted: true
  });
  for (const [key, r] of Object.entries(TABLE_RULES)) {
    game.settings.register(MODULE_ID, key, {
      name: `PCLIFE.settings.${key}.name`, hint: `PCLIFE.settings.${key}.hint`,
      scope: "world", config: false, type: r.type, default: r.default,
      ...(r.choices ? { choices: Object.fromEntries(r.choices.map((c) => [c, `PCLIFE.settings.${key}.${c}`])) } : {}),
      ...(r.range ? { range: r.range } : {}),
      onChange: (value) => {
        onChange[key]?.(value);
        redraw();
      }
    });
  }
}

/** api.settings: the module's settings grouped in setup order (labels localized when read). */
export const settingsAPI = {
  get groups() { return settingsGroups(); }
};
