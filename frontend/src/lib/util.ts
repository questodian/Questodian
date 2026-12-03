// Small formatting and browser helpers shared by every view.

import type { Ability } from "../types";

export const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];
export const ABILITY_NAMES: Record<Ability, string> = {
  str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma",
};

export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const modOf = (score: number | string) => Math.floor((Number(score || 10) - 10) / 2);
export const profBonus = (level: number) => 2 + Math.floor((Math.min(Math.max(level, 1), 20) - 1) / 4);
export const titleCase = (s: string) => String(s).replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const slug = (s: string, fallback = "export") =>
  String(s).replace(/\W+/g, "-").replace(/^-|-$/g, "").toLowerCase() || fallback;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const today = () => new Date().toISOString().slice(0, 10);

export function fmtDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function hpLevel(pct: number) {
  return pct > 50 ? "ok" : pct > 25 ? "warn" : "bad";
}

export const d20 = (bonus: number) => `d20${signed(bonus)}`;

/**
 * The roll for a damage text ("1d8+3 Slashing"): its dice and modifiers, with the dice doubled for
 * a critical hit, and never below 0 ("it's possible to deal 0 damage but not negative damage":
 * SRD 5.2.1, Damage and Healing; the same in SRD 5.1). Null when it doesn't start with dice.
 */
export function damageRoll(damage: string, crit = false): string | null {
  const m = String(damage).match(/^[\d\sd+\-*()]+/i);
  let expr = m?.[0].trim().replace(/[+-]$/, "") ?? "";
  if (!/\d/.test(expr)) return null;
  if (crit) expr = expr.replace(/(\d*)d(\d+)/gi, (_, n, sides) => `${(Number(n) || 1) * 2}d${sides}`);
  return `max(0, ${expr})`;
}

/** How far one wheel event scrolled, in pixels: Firefox counts some mice in lines. */
function wheelPixels(wheel: { deltaY: number; deltaMode?: number }) {
  return wheel.deltaMode === 1 ? wheel.deltaY * 33 : wheel.deltaMode === 2 ? wheel.deltaY * 800 : wheel.deltaY;
}

/** One mouse-wheel notch (about 100px) zooms 15%; a touchpad's small scrolls zoom a little each. */
const ZOOM_PER_PIXEL = Math.log(1.15) / 100;

/**
 * Zoom a pan-and-zoom view by a wheel event, keeping the point under the pointer still. The zoom
 * follows how far the wheel scrolled, capped at one mouse notch, so a touchpad's stream of small
 * scrolls is as gentle as a wheel. A touchpad pinch comes as a scroll with Ctrl held, in much
 * smaller steps, so it counts for more. `x`/`y` are offsets from the centre of `box`, so the
 * same view looks the same in a window of another size (the players' screen mirrors the DM's).
 */
export function zoomAround<V extends { zoom: number; x: number; y: number }>(
  view: V,
  wheel: { clientX: number; clientY: number; deltaY: number; deltaMode?: number; ctrlKey?: boolean },
  box: DOMRect,
  [min, max]: [number, number],
): V {
  const cx = wheel.clientX - box.left - box.width / 2;
  const cy = wheel.clientY - box.top - box.height / 2;
  const scrolled = Math.max(-100, Math.min(100, wheelPixels(wheel) * (wheel.ctrlKey ? 8 : 1)));
  const zoom = Math.max(min, Math.min(max, view.zoom * Math.exp(-scrolled * ZOOM_PER_PIXEL)));
  const k = zoom / view.zoom;
  return { ...view, zoom, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k };
}

/** Put the cursor in a text field, except on a touch screen, where that opens the on-screen
 *  keyboard over the buttons (the calculator's keypad, say). There, the keyboard opens only when
 *  the field itself is tapped. */
export function focusUnlessTouch(field: HTMLElement | null) {
  if (field && !touchScreen()) field.focus();
}

/** A Hit Point Die pool: its size, how many, how many are left. */
export interface DiePool { sides: number; count: number; left: number }

/**
 * Hit Point Dice by size, biggest first, from a total like "3d10 + 2d6". What's left is `by_die`
 * where it covers every size, else `remaining` shared out biggest dice first (a sheet from before
 * `by_die`). The same as `hit_dice_pools` in crates/core/src/rules.rs, which rests use.
 */
export function hitDicePools(hd: { total: string; remaining: number; by_die?: Record<string, number> }): DiePool[] {
  const pools: DiePool[] = [];
  for (const part of String(hd.total).split("+")) {
    const m = part.trim().match(/^(\d+)\s*[dD]\s*(\d+)$/);
    if (!m || +m[1] <= 0 || +m[2] <= 0) continue;
    const same = pools.find((p) => p.sides === +m[2]);
    if (same) same.count += +m[1];
    else pools.push({ sides: +m[2], count: +m[1], left: 0 });
  }
  pools.sort((a, b) => b.sides - a.sides);
  const byDie = hd.by_die ?? {};
  const known = pools.every((p) => `d${p.sides}` in byDie);
  let rest = Math.max(0, Number(hd.remaining) || 0);
  for (const p of pools) {
    p.left = known ? Math.min(p.count, Math.max(0, Number(byDie[`d${p.sides}`]) || 0)) : Math.min(p.count, rest);
    if (!known) rest -= p.left;
  }
  return pools;
}

/** Hit Dice with what's left of each size, and `remaining` their sum. */
export const hitDiceLeft = (total: string, pools: DiePool[]) => ({
  total,
  remaining: pools.reduce((n, p) => n + p.left, 0),
  by_die: Object.fromEntries(pools.map((p) => [`d${p.sides}`, p.left])),
});

/** Whether the device's main pointer is a finger (a phone or tablet). */
export const touchScreen = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Share files rather than download them: in the web version on a touch screen, where the Share
 *  sheet offers Save to Files (a download goes to Safari's Downloads, easily missed). */
export function sharesFiles(): boolean {
  if (import.meta.env.MODE !== "web" || !matchMedia("(pointer: coarse)").matches) return false;
  return !!navigator.canShare?.({ files: [new File(["{}"], "probe.json", { type: "application/json" })] });
}

/** Save text or a file the browser already has (a PNG, say): shared (see sharesFiles), else
 *  downloaded. */
export function download(filename: string, content: string | Blob, type = "application/json") {
  const blob = typeof content === "string" ? new Blob([content], { type }) : content;
  if (sharesFiles()) {
    const file = new File([blob], filename, { type: blob.type || type });
    navigator.share({ files: [file] }).catch((e: Error) => e.name !== "AbortError" && saveAsDownload(filename, blob));
    return;
  }
  saveAsDownload(filename, blob);
}

/** Save as a download, without offering to share. */
export function saveAsDownload(filename: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}

export const downloadJson = (filename: string, data: unknown) => download(filename, JSON.stringify(data, null, 2));

export interface PickedFile {
  name: string;
  text: string;
}

export function pickFiles({ accept = "", multiple = false } = {}): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const files = await Promise.all([...(input.files || [])].map(async (f) => ({ name: f.name, text: await f.text() })));
      input.remove();
      resolve(files);
    });
    document.body.append(input);
    input.click();
  });
}

// ------------------------------------------------------------------ browser-local preferences

const KEY = (k: string) => `questodian.${k}`;

export function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(KEY(key));
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(KEY(key), JSON.stringify(value));
  } catch {
    /* storage unavailable: preferences just won't persist */
  }
}

/** `order` with `x` moved next to `target`: after it, or before it. Others keep their places
 *  (a page's hidden panels too). Used to rearrange panels and the DM screen's tabs. */
export function placed<T>(order: T[], x: T, target: T, after: boolean): T[] {
  const next = order.filter((y) => y !== x);
  const at = next.indexOf(target);
  if (at < 0) return order;
  next.splice(after ? at + 1 : at, 0, x);
  return next;
}
