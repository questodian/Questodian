// New versions of the web version. The service worker (sw.js) downloads one in the background,
// and it waits while windows of the old one are open. It takes over:
// - as a window opens or is refreshed, if no other window is open (boot.ts, `startWaitingVersion`);
// - when someone presses Reload in the notice (App.tsx), in every window at once;
// - or, as browsers do anyway, once every window has closed.
// Whenever it does, each window saves its edits and reloads into it, so versions never mix.

import { useSyncExternalStore } from "react";
import { leaving } from "../api";
import { saveOpenDrafts } from "../lib/hooks";

/** How often to look for a new version while open, and at most how often on coming back to it. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
const CHECK_AGAIN_MS = 10 * 60 * 1000;
/** How long to wait for the new version to take over: it waits for unfinished requests, and in
 *  Chromium for 30 quiet seconds if one arrived at the wrong moment (see `hold`). */
const TAKE_OVER_MS = 40_000;
/** The same as the app opens, when nothing else is being asked for. */
const TAKE_OVER_AT_START_MS = 10_000;
/** For the other windows to hear that requests are held, and theirs to finish. */
const SETTLE_MS = 300;

let registration: ServiceWorkerRegistration | null = null;
let ready = false;
/** A new version has taken over: this window is about to reload, and must not open the database. */
let replaced = false;
const listeners = new Set<() => void>();

export const isReplaced = () => replaced;

function setReady(value: boolean) {
  ready = value;
  for (const tell of listeners) tell();
}

/** Whether a new version is downloaded and waiting. Always false outside the web version. */
export const useNewVersion = () =>
  useSyncExternalStore((tell) => {
    listeners.add(tell);
    return () => void listeners.delete(tell);
  }, () => ready);

// While a new version takes over, no window asks the old one for anything. Chromium stops the old
// service worker once it's idle; a request arriving just then starts it again, and it then has to
// be idle for 30 seconds (which the players' view, asking twice a second, never allows).
let held: Promise<void> | null = null;
let release = () => {};
const channel = "BroadcastChannel" in self ? new BroadcastChannel("questodian-updates") : null;

function hold() {
  if (held || replaced) return;
  held = new Promise((resolve) => {
    // With a limit, in case the window that asked is closed before it says to go on.
    const limit = setTimeout(() => release(), TAKE_OVER_MS + 5000);
    release = () => {
      clearTimeout(limit);
      held = null;
      resolve();
    };
  });
}

/** Make this window's requests wait while they're held, except ones sent as it closes. */
function holdRequests() {
  const send = window.fetch;
  window.fetch = async (...args) => {
    if (held && !leaving.now) await held;
    return send(...args);
  };
  if (channel) channel.onmessage = (e) => (e.data === "hold" ? hold() : release());
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Ask the waiting version to take over; with `ifAlone`, only if no other window is open.
 *  Resolves to whether it will. */
function takeOver(waiting: ServiceWorker, ifAlone: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const answer = new MessageChannel();
    answer.port1.onmessage = (e) => resolve(e.data === true);
    waiting.postMessage({ type: "take-over", ifAlone }, [answer.port2]);
    setTimeout(() => resolve(false), 3000);
  });
}

/** Reload into the version that has taken over, once this window's edits are saved. */
async function reloadIntoIt() {
  if (replaced) return;
  replaced = true;
  release(); // the new version answers from here
  while (!(await saveOpenDrafts())) await pause(1000);
  location.reload();
}

/** At the start, once a service worker controls the page: switch to a version that's waiting, if
 *  this is the only window. If it takes over, the page reloads and this never resolves. */
export async function startWaitingVersion(reg: ServiceWorkerRegistration) {
  registration = reg;
  holdRequests();
  navigator.serviceWorker.addEventListener("controllerchange", () => void reloadIntoIt());
  if (reg.waiting && (await takeOver(reg.waiting, true))) {
    await pause(TAKE_OVER_AT_START_MS);
    if (replaced) await new Promise(() => {});
  }
}

/** While the app is open: look for new versions, and say when one is waiting. */
export function watchForVersions(reg: ServiceWorkerRegistration) {
  const follow = (worker: ServiceWorker | null) =>
    worker?.addEventListener("statechange", () => setReady(!!reg.waiting));
  follow(reg.installing);
  reg.addEventListener("updatefound", () => follow(reg.installing));
  setReady(!!reg.waiting);

  let checked = Date.now(); // opening the page checks too
  const check = () => {
    checked = Date.now();
    reg.update().catch(() => {}); // offline: next time
  };
  setInterval(check, CHECK_EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - checked > CHECK_AGAIN_MS) check();
  });
}

/** The notice's Reload: save this window's edits, then switch every window to the new version.
 *  Resolves (to what went wrong) only if it can't. */
export async function switchToNewVersion(): Promise<string> {
  if (!(await saveOpenDrafts())) return "Your last edit isn't saved yet, so nothing was reloaded. Try again in a moment.";
  const waiting = registration?.waiting;
  // Another window switched, or it was withdrawn: a plain reload gets whichever is current.
  if (!waiting) {
    location.reload();
    return new Promise(() => {});
  }
  hold();
  channel?.postMessage("hold");
  await pause(SETTLE_MS);
  if (await takeOver(waiting, false)) await pause(TAKE_OVER_MS);
  if (replaced) return new Promise(() => {});
  release();
  channel?.postMessage("go on");
  return "The new version couldn't take over yet. Try again in a moment, or close every Questodian window and open it again.";
}
