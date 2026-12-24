// The colour theme: light unless Dark was chosen (the "theme" pref; "" is no choice).

export type Theme = "" | "light" | "dark";

/** What the top bar's switch goes to. */
export const otherTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

/** Puts the theme on the page, and its background on the browser's own bar (the web version). */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
}
