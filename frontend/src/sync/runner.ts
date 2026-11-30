// Running sync: moves files between the cloud folder and the core's sync steps
// (crates/core/src/sync.rs, /api/sync/...), one sync at a time across every window, and keeps a
// status to show.
//
// When: on opening the app, a little after a change, every few minutes, and when the app goes
// into the background. Offline, or signed out, nothing happens and changes wait.

import { useSyncExternalStore } from "react";
import { backUp, backUpIfDue, backupsIn, noteChanged, restore, type CloudBackup } from "./backups";
import { DriveError, googleDrive } from "./drive";
import type { Folder } from "./folder";
import {
  currentGoogleToken, localGoogle, signsInHere, localSignIn, localSignOut, localToken, forgetGoogleToken, signInToGoogle, signOutOfGoogle,
} from "./google";
import { sha256Hex } from "./sha256";

const API = `${import.meta.env.BASE_URL}api/`;
const SETTINGS_KEY = "questodian-sync";
/** What every change file says it is (`FORMAT` in crates/core/src/sync.rs). */
const SYNC_FORMAT = "questodian-sync";
/** After a change, wait this long for more before syncing. */
const AFTER_CHANGE_MS = 15_000;
/** And sync this often anyway, to get other devices' changes. */
const EVERY_MS = 5 * 60_000;
/** Change files are applied in batches of about this size (the API takes up to 20 MB a request). */
const BATCH_BYTES = 8 * 1024 * 1024;
/** Windows tell each other when a sync brought changes, or sync was connected or disconnected. */
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("questodian-sync");

export type Phase = "off" | "idle" | "syncing" | "paused" | "error";

export interface SyncStatus {
  phase: Phase;
  /** When the last sync finished, if one has. */
  last?: number;
  /** Records changed here by the last sync. */
  received?: number;
  /** Changes not yet sent. */
  waiting?: number;
  /** Versions replaced by another device's, kept to restore. */
  replaced?: number;
  error?: string;
  /** Records that couldn't be written by the last sync, and why. */
  skipped?: string[];
  /** The cloud backups in the folder, newest first. */
  backups?: CloudBackup[];
  /** Why the last cloud backup couldn't be made, if it couldn't. */
  backupError?: string;
}

interface Settings {
  provider: "google";
}

/** Where settings are kept if the browser won't keep them (private browsing, storage full). */
let memorySettings: Settings | null = null;
let stored = true;

/** Whether sync is connected, read fresh each time: another window may have changed it. */
function settings(): Settings | null {
  if (!stored) return memorySettings;
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null") as Settings | null;
  } catch {
    return memorySettings;
  }
}

function saveSettings(value: Settings | null) {
  memorySettings = value;
  try {
    if (value) localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
    else localStorage.removeItem(SETTINGS_KEY);
    stored = true;
  } catch {
    stored = false; // kept in memory instead
  }
  channel?.postMessage("settings");
}

let status: SyncStatus = { phase: settings() ? "idle" : "off" };
const listeners = new Set<() => void>();

function update(change: Partial<SyncStatus>) {
  status = { ...status, ...change };
  for (const l of listeners) l();
}

/** The sync status, kept current. */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) throw new Error((data as { detail?: string })?.detail || `${res.status}`);
  return data as T;
}

interface Applied {
  changed: number;
  older: number;
  skipped: string[];
}
interface Outgoing {
  name: string;
  file: unknown;
  images: { name: string; handout: string }[];
}

function folder(): Folder | null {
  if (settings()?.provider !== "google") return null;
  // The desktop app keeps its own lasting sign-in (src-tauri/src/google.rs).
  if (signsInHere()) return googleDrive((fresh) => localToken(fresh));
  if (!currentGoogleToken()) return null;
  return googleDrive(() => currentGoogleToken() || "");
}

/** Whether sync could go on now without a tap to sign in again. */
const signedIn = () => signsInHere() || !!currentGoogleToken();


/** Fetch and apply other devices' change files, in batches. Returns what came in. */
async function receive(cloud: Folder, listing: string[]): Promise<{ received: number; skipped: string[] }> {
  let received = 0;
  let skipped: string[] = [];
  // A record waiting for one from a later batch is applied in the next round.
  for (let round = 0; round < 3; round++) {
    const { files: wanted } = await call<{ files: string[] }>("POST", "sync/wanted", { listing });
    if (!wanted.length) break;
    const decoder = new TextDecoder();
    let progress = 0;
    skipped = [];
    for (let start = 0; start < wanted.length; ) {
      const batch: unknown[] = [];
      let size = 0;
      while (start < wanted.length && (batch.length === 0 || size < BATCH_BYTES)) {
        const name = wanted[start++];
        const bytes = await cloud.get(name);
        size += bytes.byteLength;
        // One that can't be read (damaged, or not Questodian's) is reported, and the rest carry on.
        let file: unknown;
        try {
          file = JSON.parse(decoder.decode(bytes));
        } catch {
          /* reported below */
        }
        // Not a change file at all would stop the server taking the whole batch (crates/core/src/sync.rs).
        if ((file as { format?: unknown } | null)?.format === SYNC_FORMAT) batch.push(file);
        else skipped.push(`${name}: can't be read`);
      }
      if (!batch.length) continue;
      const { images } = await call<{ images: string[] }>("POST", "sync/images-needed", { files: batch });
      for (const name of images) {
        if (!listing.includes(name)) continue; // not in the folder: that record waits
        const bytes = await cloud.get(name);
        // An image is named by its contents' SHA-256: one that doesn't match isn't taken (its record waits).
        if (!(await matchesName(name, bytes))) continue;
        const res = await fetch(`${API}sync/images/${encodeURIComponent(name)}`, { method: "PUT", body: bytes });
        if (!res.ok) throw new Error(`keeping ${name}: ${res.status}`);
      }
      const applied = await call<Applied>("POST", "sync/apply", { files: batch });
      received += applied.changed;
      progress += applied.changed;
      skipped.push(...applied.skipped);
    }
    if (!skipped.length || !progress) break;
  }
  if (received) {
    noteChanged();
    window.dispatchEvent(new Event("questodian:synced"));
    channel?.postMessage("synced");
  }
  return { received, skipped };
}

/** Whether an image's contents are what its name says (`image-<sha256>.<ext>`). */
async function matchesName(name: string, bytes: ArrayBuffer | Uint8Array): Promise<boolean> {
  const hash = /^image-([0-9a-f]{64})\./.exec(name)?.[1];
  return !!hash && (await sha256Hex(bytes)) === hash;
}

/** Send this device's changes, each file after the images it uses. */
async function send(cloud: Folder, listing: string[]) {
  for (;;) {
    const out = await call<Outgoing | null>("POST", "sync/outgoing", { listing });
    if (!out) return;
    for (const image of out.images) {
      if (listing.includes(image.name)) continue;
      const res = await fetch(`${API}handouts/${encodeURIComponent(image.handout)}/file`);
      if (!res.ok) throw new Error(`couldn't read a handout's image (${res.status}): trying again next sync`);
      const bytes = await res.arrayBuffer();
      // Changed since: the change file is made again next sync, with the new image.
      if (!image.name.startsWith(`image-${await sha256Hex(bytes)}.`)) throw new Error("a handout's image changed while syncing: trying again");
      await cloud.put(image.name, new Blob([bytes], { type: res.headers.get("Content-Type") || "application/octet-stream" }));
      listing.push(image.name);
    }
    await cloud.put(out.name, new Blob([JSON.stringify(out.file)], { type: "application/json" }));
    listing.push(out.name);
    await call("POST", "sync/sent", { name: out.name });
  }
}

/** One sync: fetch and apply other devices' changes, then send this device's. */
async function syncOnce(cloud: Folder): Promise<void> {
  const listing = await cloud.list();
  const { received, skipped } = await receive(cloud, listing);
  await send(cloud, listing);
  // A day's backup (after sending, so it has everything); a failure doesn't stop sync.
  let backupError: string | undefined;
  try {
    await backUpIfDue(cloud, listing);
  } catch (e) {
    backupError = (e as Error).message;
  }
  const counts = await call<{ waiting: number; replaced: number }>("GET", "sync");
  const phase = settings() ? "idle" : "off"; // disconnected meanwhile
  update({
    phase, last: Date.now(), received, skipped, waiting: counts.waiting, replaced: counts.replaced, error: undefined,
    backups: backupsIn(listing), backupError,
  });
}

let running: Promise<void> | null = null;

/** Sync now, unless sync is off, offline, or needs a tap to sign in again (then "paused"). */
export function syncNow(): Promise<void> {
  if (running) return running;
  if (!settings()) {
    if (status.phase !== "off") update({ phase: "off" });
    return Promise.resolve();
  }
  if (!navigator.onLine) return Promise.resolve();
  const cloud = folder();
  if (!cloud) {
    update({ phase: "paused" });
    return Promise.resolve();
  }
  update({ phase: "syncing" });
  // One sync at a time across this browser's windows (where the browser can say so).
  running = (navigator.locks ? navigator.locks.request("questodian-sync", () => syncOnce(cloud)) : syncOnce(cloud))
    .catch((e: Error) => {
      const refused = e instanceof DriveError && e.status === 401; // Google refused the sign-in
      if (refused && !signsInHere()) forgetGoogleToken();
      if (!settings()) update({ phase: "off", error: undefined }); // disconnected meanwhile
      else update({ phase: refused || !signedIn() ? "paused" : "error", error: e.message });
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Run `job` with the folder, one at a time with syncs; then sync. */
async function withFolder(job: (cloud: Folder) => Promise<void>) {
  await running;
  const cloud = folder();
  if (!cloud) throw new Error("sign in to Google Drive again first");
  update({ phase: "syncing" });
  try {
    await (navigator.locks ? navigator.locks.request("questodian-sync", () => job(cloud)) : job(cloud));
  } finally {
    update({ phase: "idle" });
  }
  await syncNow();
}

/** List the folder's backups for the panel (when signed in; quietly nothing otherwise). */
export async function refreshBackups() {
  const cloud = settings() && navigator.onLine ? folder() : null;
  if (!cloud) return;
  try {
    update({ backups: backupsIn(await cloud.list()) });
  } catch {
    // shown after the next sync instead
  }
}

/** Back up to the folder now, whether or not one is due. */
export const backUpNow = () => withFolder(async (cloud) => void (await backUp(cloud, await cloud.list())));

/** Make this device's data what a cloud backup holds; sync takes it to the other devices. */
export const restoreBackup = (name: string) =>
  withFolder(async (cloud) => {
    // Take in what other devices sent first, so the restore covers it too.
    const listing = await cloud.list();
    await receive(cloud, listing);
    await restore(cloud, name, listing);
    // Everything here changed, so the day's cloud backup isn't skipped.
    noteChanged();
    window.dispatchEvent(new Event("questodian:synced"));
    channel?.postMessage("synced");
  });

/** A version replaced by another device's (or deleted there), kept 30 days to restore. */
export interface Kept {
  n: number;
  kind: string;
  id: string;
  title: string;
  /** When it was replaced. */
  replaced: string;
  /** Whether the record is still here (it isn't if the other device deleted it). */
  exists: boolean;
  /** A handout's image, by its name in the folder. */
  image?: string | null;
}

export async function keptVersions(): Promise<Kept[]> {
  return (await call<{ replaced: Kept[] }>("GET", "sync/replaced")).replaced;
}

async function afterKeptChanged() {
  const counts = await call<{ waiting: number; replaced: number }>("GET", "sync");
  update({ waiting: counts.waiting, replaced: counts.replaced });
}

/** Bring a kept version back; sync then sends it. False if a handout came back without its image
 *  (not here, and Drive couldn't be reached). */
export async function restoreKept(kept: Kept): Promise<boolean> {
  const cloud = kept.image ? folder() : null;
  if (cloud && kept.image) {
    try {
      if ((await cloud.list()).includes(kept.image)) {
        await fetch(`${API}sync/images/${encodeURIComponent(kept.image)}`, { method: "PUT", body: await cloud.get(kept.image) });
      }
    } catch {
      // offline: it comes back without its image
    }
  }
  const out = await call<{ image: boolean }>("POST", `sync/replaced/${kept.n}/restore`);
  window.dispatchEvent(new Event("questodian:synced")); // show it
  channel?.postMessage("synced");
  window.dispatchEvent(new Event("questodian:changed")); // and send it
  await afterKeptChanged();
  return out.image;
}

export async function forgetKept(kept: Kept) {
  await call("DELETE", `sync/replaced/${kept.n}`);
  await afterKeptChanged();
}

/** A sign-in this page started, in case it finishes after the page is reloaded (kept for the
 *  page's tab only; see `adoptLocalSignIn`). */
const CONNECTING_KEY = "questodian-sync-connecting";
const connecting = (on: boolean) => {
  try {
    if (on) sessionStorage.setItem(CONNECTING_KEY, "1");
    else sessionStorage.removeItem(CONNECTING_KEY);
  } catch {
    // no storage: a reload while signing in means tapping Connect again
  }
};

/** Connect Google Drive: call straight from a tap. On this computer (`signsInHere`), the app
 *  may be signed in already (the desktop app and `questodian serve` share it): then that's used. */
export async function connectGoogleDrive() {
  if (signsInHere()) {
    if (!(await localGoogle()).connected) {
      connecting(true);
      await localSignIn().finally(() => connecting(false));
    }
  } else await signInToGoogle(true);
  saveSettings({ provider: "google" });
  update({ phase: "idle", error: undefined });
  await syncNow();
}

/** After "paused": sign in again (from a tap) and carry on. */
export async function resumeSync() {
  if (signsInHere()) await localSignIn();
  else await signInToGoogle(false);
  await syncNow();
}

/** Stop syncing on this device. What's here stays; the cloud folder is left as it is. */
export async function disconnect() {
  saveSettings(null);
  update({ phase: "off", error: undefined, skipped: undefined });
  if (signsInHere()) await localSignOut().catch(() => {});
  else await signOutOfGoogle();
}

/** On this computer: match the page to the app's sign-in: one this page started that finished
 *  after it was reloaded, or one Google withdrew. Not a sign-in made elsewhere (another browser,
 *  or the other of the desktop app and `questodian serve`): that page connects with a tap. */
export async function adoptLocalSignIn() {
  if (!signsInHere()) return;
  const google = await localGoogle().catch(() => null);
  if (!google) return;
  let ours = false;
  try {
    ours = sessionStorage.getItem(CONNECTING_KEY) === "1";
  } catch {
    // no storage
  }
  if (google.connected && !settings() && ours && !google.signing_in) {
    connecting(false);
    saveSettings({ provider: "google" });
    update({ phase: "idle" });
  } else if (!google.connected && settings() && status.phase !== "paused") {
    update({ phase: "paused" });
  }
}

let started = false;

/** Start syncing on a schedule (once, at startup). */
export function startSync() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), ms);
  };
  const counts = () =>
    void call<{ waiting: number; replaced: number }>("GET", "sync")
      .then((c) => update({ waiting: c.waiting, replaced: c.replaced }))
      .catch(() => {});
  if (channel) {
    channel.onmessage = (e) => {
      if (e.data === "synced") window.dispatchEvent(new Event("questodian:synced"));
      if (e.data === "settings") {
        update({ phase: settings() ? (status.phase === "off" ? "idle" : status.phase) : "off" });
        if (settings()) soon(1000);
      }
      counts();
    };
  }
  window.addEventListener("questodian:changed", () => {
    noteChanged();
    soon(AFTER_CHANGE_MS);
  });
  window.addEventListener("online", () => soon(1000));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void syncNow();
    else soon(1000);
  });
  setInterval(() => void syncNow(), EVERY_MS);
  void adoptLocalSignIn();
  if (settings()) counts();
  soon(2000);
}
