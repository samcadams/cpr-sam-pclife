/**
 * Window theme: pclife's windows (class cpr-pclife) take the user's Sam's CPR Sheet theme
 * (cprskin cprskin-theme-*) when that module is active, else pclife's own palette (styles/pclife.css).
 */

const THEMED = (cls) => cls === "cprskin" || cls.startsWith("cprskin-theme-");

/** Set the skin's theme classes on a window element (call on every render: the theme can change). */
export function themeWindow(element) {
  for (const cls of [...element.classList]) if (THEMED(cls)) element.classList.remove(cls);
  const skin = game.modules.get("cpr-sheet-skin");
  const theme = skin?.active ? skin.api?.getPrefs?.().theme : null;
  if (theme) element.classList.add("cprskin", `cprskin-theme-${theme}`);
}
