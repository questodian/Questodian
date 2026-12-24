// The page that loads this (unopened.html, from main.rs) says why the data can't be opened; when a
// newer version made it, this offers that version through the update check (/desktop/updates).
// The theme chosen in the app (lib/util.ts readPref): light unless it was Dark.
try { if (localStorage.getItem("questodian.theme") === '"dark"') document.documentElement.dataset.theme = "dark"; } catch { /* no storage: light */ }
const state = document.getElementById("state");
const actions = document.getElementById("actions");
const call = async (method, path, body) => {
  try {
    const res = await fetch(`/desktop/updates${path}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
};
const button = (label, onClick, plain) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  if (plain) b.className = "plain";
  b.onclick = async () => { b.disabled = true; await onClick(); };
  return b;
};
let polling = false;
const show = (s) => {
  actions.replaceChildren();
  if (!s) { state.textContent = "The update check isn't available here."; return; }
  if (s.installing != null) {
    state.textContent = `Downloading Questodian ${s.available?.version ?? ""}: ${Math.round(s.installing * 100)}%. It restarts when it's done.`;
    if (!polling) { polling = true; const tick = async () => { const n = await call("GET", ""); show(n); if (n?.installing != null) setTimeout(tick, 1000); else polling = false; }; setTimeout(tick, 1000); }
    return;
  }
  if (s.available) {
    // A failed install leaves the version available: say why, beside it.
    state.textContent = `Questodian ${s.available.version} is available.${s.error ? ` ${s.error}` : ""}`;
    if (s.can_install) actions.append(button(`Update to ${s.available.version}`, async () => show(await call("POST", "/install"))));
    actions.append(button("Open the download page", async () => show(await call("POST", "/page")), s.can_install));
  } else if (s.checking) {
    state.textContent = "Checking GitHub for a newer version…";
    setTimeout(async () => show(await call("GET", "")), 1000);
  } else {
    state.textContent = s.error ?? (s.last_check?.answered ? "GitHub has no newer version than this one." : "");
    if (s.check === true) actions.append(button("Check GitHub for a newer version", async () => show(await call("POST", "/check"))));
    else actions.append(button("Turn on update checks and check now", async () => { await call("PUT", "", { check: true }); show(await call("POST", "/check")); }));
    actions.append(button("Open the download page", async () => show(await call("POST", "/page")), true));
  }
};
// Only when the data is from a newer version (the page then has these).
if (state && actions) call("GET", "").then(show);
