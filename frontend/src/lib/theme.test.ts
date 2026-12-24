import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { otherTheme } from "./theme";

const app = readFileSync(new URL("../styles/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The colours (#rrggbb) set by every rule with exactly this selector. */
function colours(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, sel, body] of app.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (sel.trim().replace(/\s+/g, " ") !== selector) continue;
    for (const [, name, value] of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/g)) out[name] = value;
  }
  return out;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = colours(":root");
const dark = { ...light, ...colours(':root[data-theme="dark"]') };

describe("the theme", () => {
  it("switches to dark from no choice, as light is the default", () => {
    expect(otherTheme("")).toBe("dark");
    expect(otherTheme("light")).toBe("dark");
    expect(otherTheme("dark")).toBe("light");
  });

  it.each([["light", light], ["dark", dark]])("has readable text on every layer (%s)", (_, t) => {
    for (const on of ["bg", "surface", "surface-2", "key", "well"]) {
      for (const text of ["text", "muted", "accent", "ok", "warn", "bad"]) {
        expect(contrast(t[text], t[on]), `--${text} on --${on}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([["light", light], ["dark", dark]])("has readable text on yellow and blue (%s)", (_, t) => {
    const yellow = { ...t, ...colours(".now-banner, .class-pick.on, .palette li button.on, .doc-section.read-aloud") };
    for (const text of ["ink", "ok", "warn", "bad"]) expect(contrast(yellow[text], t.mark), `--${text} on --mark`).toBeGreaterThanOrEqual(4.5);
    const blue = { ...yellow, ...colours(".doc-section.read-aloud") };
    for (const text of ["ink", "muted"]) expect(contrast(blue[text], t.action), `--${text} on --action`).toBeGreaterThanOrEqual(4.5);
    // Fields, menus and tags inside the read-aloud box have layers of their own.
    for (const on of ["surface", "surface-2", "surface-3", "key", "well"]) expect(contrast(t.ink, blue[on]), `--ink on --${on}`).toBeGreaterThanOrEqual(4.5);
  });
});
