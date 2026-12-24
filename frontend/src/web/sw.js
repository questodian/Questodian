// The web version's service worker (see boot.ts). Built into sw.js at the top of the site by
// vite.config.ts, which fills in PRECACHE: every file of the build, and a version that changes
// with them.
//
// - Keeps the app's files, so the app opens offline. A new build installs alongside and takes
//   over once every window of the old one has closed, or when a window asks (updates.ts); every
//   window then reloads, so open windows never mix versions.
// - Answers `/api/...` by passing the request to the host window (the one with the database
//   open), which answers it from its worker. A request with no answer (its host closed, say)
//   is sent again: each save carries an id, and the core makes a save with a known id only
//   once (crates/web), so sending one twice is safe.

const PRECACHE = /* PRECACHE */ { version: "dev", build: "dev", files: [], hashes: null };
const CACHE = `questodian-${PRECACHE.version}`;
const SCOPE = self.registration.scope; // e.g. https://example.github.io/Questodian/
const API = new URL("api/", SCOPE).href;
/** How long a request waits for a window to open the database. */
const HOST_WAIT = 15000;
/** How long a write waits before it's sent again (an import of a large backup takes a while). */
const REPLY_WAIT = 120000;
/** How long a read waits before it's asked again (of whichever window hosts by then). */
const READ_WAIT = 30000;
/** How many times a request is sent before giving up. */
const ATTEMPTS = 3;

self.addEventListener("install", (event) => {
  // If it fails, the windows waiting for it say why (boot.ts), so whoever sees it can tell us.
  event.waitUntil(keepFiles().catch(async (e) => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of windows) w.postMessage({ type: "install-failed", reason: e.message });
    throw e;
  }));
});

/** Tries per file: a dropped connection shouldn't fail the whole install. */
const FILE_ATTEMPTS = 3;

/** Keep every file of this build, each checked against its SHA-256 from the build first. Something
 *  else in its place (a Wi-Fi sign-in page answering every request, say) fails the install, so the
 *  version already here goes on working and this one is tried again later. */
async function keepFiles() {
  const cache = await caches.open(CACHE);
  await Promise.all(PRECACHE.files.map((file) => keepFile(cache, file)));
}

async function keepFile(cache, file) {
  const name = file || "index.html";
  // Fresh from the network: the HTTP cache may still hold the previous build's index.html.
  const request = new Request(new URL(file, SCOPE), { cache: "reload" });
  let copy;
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const response = await fetch(request);
      copy = response.clone();
      const bytes = await response.arrayBuffer();
      const expected = PRECACHE.hashes?.[file];
      if (!response.ok) problem = `${name}: the site answered ${response.status}`;
      else if (expected && (await sha256(bytes)) !== expected) {
        problem = `${name} arrived changed, perhaps by a network filter, antivirus or browser extension`;
      }
    } catch (e) {
      problem = `${name} couldn't be downloaded (${e.message})`;
    }
    if (!problem) break;
    if (attempt === FILE_ATTEMPTS) throw new Error(problem);
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  try {
    await cache.put(request, copy);
  } catch (e) {
    // Most often: no room (low disk space, or a private window's small allowance).
    throw new Error(`the browser wouldn't store ${name} (${e.name === "QuotaExceededError" ? "no room" : e.message})`);
  }
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("questodian-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  if (url.startsWith(API)) {
    // Only the app's own pages may write. A form on another website that posts here arrives as
    // a navigation; the desktop app refuses those by their Origin, and so does this.
    const write = event.request.method !== "GET" && event.request.method !== "HEAD";
    event.respondWith(write && event.request.mode === "navigate" ? problem(403, "cross-origin request refused") : relay(event.request, event.clientId));
  } else if (event.request.method === "GET" && url.startsWith(SCOPE)) {
    event.respondWith(fromCache(event.request));
  }
});

/** The app's own files from the cache; any page of the app is index.html (the router shows it),
 *  except a page of its own that's part of the build (privacy.html). */
async function fromCache(request) {
  const cache = await caches.open(CACHE);
  if (request.mode === "navigate") {
    const page = new URL(request.url).pathname.endsWith(".html") && !request.url.endsWith("/index.html") && (await cache.match(request, { ignoreSearch: true }));
    return page || (await cache.match(SCOPE)) || (await cache.match(new URL("index.html", SCOPE).href)) || fetch(request);
  }
  return (await cache.match(request, { ignoreSearch: true })) || fetch(request);
}

// --------------------------------------------------------------------------- the host window

let hostId = null;
let hostError = null;
const hostWaiters = new Set();

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "host") {
    hostId = event.source.id;
    hostError = null;
  } else if (data.type === "host-failed") {
    hostError = data.error;
  } else if (data.type === "claim") {
    event.waitUntil(self.clients.claim());
    return;
  } else if (data.type === "take-over") {
    event.waitUntil(takeOver(data.ifAlone, event.ports[0]));
    return;
  } else if (data.type === "build") {
    event.ports[0]?.postMessage(PRECACHE.build);
    return;
  } else if (data.type === "check") {
    event.waitUntil(check(event.source.id).then((report) => event.ports[0]?.postMessage(report)));
    return;
  } else {
    return;
  }
  for (const wake of hostWaiters) wake();
});

/** Take over from the version before this one (updates.ts); with `ifAlone`, only if the window
 *  asking is the only one of the app's (a page of its own, like privacy.html, doesn't count). */
async function takeOver(ifAlone, port) {
  const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))
    .filter((w) => w.url.startsWith(SCOPE) && !new URL(w.url).pathname.endsWith(".html"));
  const go = !ifAlone || open.length <= 1;
  port?.postMessage(go);
  if (go) await self.skipWaiting();
}

/** What the self-test (selftest.ts) asks of this worker. */
async function check(asker) {
  const cache = await caches.open(CACHE);
  return {
    build: PRECACHE.build,
    files: PRECACHE.files.length,
    cached: (await cache.keys()).length,
    seesAsker: !!(await self.clients.get(asker)),
    windows: (await self.clients.matchAll({ type: "window" })).length,
    host: !!(await findHost("")),
  };
}

/** The host window, asking the open windows if it isn't known (this worker may have been
 *  stopped and started again since). Null if none answers in time. */
async function findHost(asker) {
  if (hostId) {
    const client = await self.clients.get(hostId);
    if (client) return client;
    hostId = null;
  }
  const deadline = Date.now() + HOST_WAIT;
  while (!hostId && !hostError && Date.now() < deadline && !(await gone(asker))) {
    for (const client of await self.clients.matchAll({ type: "window" })) client.postMessage({ type: "who-hosts" });
    await new Promise((resolve) => {
      const wake = () => resolve();
      hostWaiters.add(wake);
      setTimeout(() => {
        hostWaiters.delete(wake);
        resolve();
      }, 1000);
    });
  }
  return hostId ? (await self.clients.get(hostId)) || null : null;
}

/** Whether the window (or worker) with this id has closed. Requests without one never are. */
async function gone(id) {
  return !!id && !(await self.clients.get(id));
}

function problem(status, detail) {
  return new Response(JSON.stringify({ detail }), { status, headers: { "content-type": "application/json" } });
}

async function relay(request, asker) {
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
  const headers = [];
  const type = request.headers.get("content-type");
  if (type) headers.push(["content-type", type]);
  const path = "/" + request.url.slice(SCOPE.length); // the API's own address: /api/...
  const read = request.method === "GET" || request.method === "HEAD";
  // The page may give its own (the self-test sends one save twice).
  if (!read) headers.push(["x-questodian-save", request.headers.get("x-questodian-save") || crypto.randomUUID()]);
  // A read for a page that has closed can stop; a write is sent anyway, so it's saved.
  const reader = read ? asker : "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const host = await findHost(reader);
    if (await gone(reader)) return problem(499, "the page that asked has closed");
    if (!host) {
      return problem(
        503,
        hostError ? `Questodian couldn't open its data in this browser: ${hostError}` : "Questodian's data isn't open yet. Try again in a moment.",
      );
    }
    const reply = await new Promise((settle) => {
      const channel = new MessageChannel();
      let limit, watch;
      const resolve = (value) => {
        clearTimeout(limit);
        clearInterval(watch);
        settle(value);
      };
      channel.port1.onmessage = (e) => resolve(e.data);
      // A copy of the body each try, since sending it hands it over.
      const copy = body && body.slice(0);
      host.postMessage({ type: "api", method: request.method, url: path, headers, body: copy }, [channel.port2, ...(copy ? [copy] : [])]);
      // No answer (the window closed mid-request, say): ask again, of whichever window hosts.
      const noAnswer = () => resolve({ notHost: true });
      limit = setTimeout(noAnswer, read ? READ_WAIT : REPLY_WAIT);
      // A closed host never answers, and nobody waits for a closed page's answer (a sent write
      // still finishes): stop waiting for either, since an unfinished request also holds up a
      // new version taking over.
      watch = setInterval(async () => {
        if (await gone(host.id)) noAnswer();
        else if (await gone(asker)) resolve({ abandoned: true });
      }, 1000);
    });
    if (reply.abandoned) return problem(499, "the page that asked has closed");
    if (reply.notHost) {
      hostId = null;
      continue;
    }
    const empty = reply.status === 204 || reply.status === 304 || request.method === "HEAD";
    return new Response(empty ? null : reply.body, { status: reply.status, headers: reply.headers });
  }
  return read
    ? problem(503, "Questodian's data isn't open yet. Try again in a moment.")
    : problem(504, "Questodian didn't answer in time. Check that your change was saved.");
}
