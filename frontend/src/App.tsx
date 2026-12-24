import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { useApp } from "./context/app";
import { ProjectionView } from "./dm/docs2";
import { DmScreen } from "./dm/screen";
import { usePref } from "./lib/hooks";
import { applyTheme, otherTheme, type Theme } from "./lib/theme";
import { CampaignList } from "./views/campaigns";
import { CharacterList, CharacterSheet } from "./views/characters";
import { RulesData } from "./views/rules-data";
import { Settings } from "./views/settings";
import { UpdatesProvider, useUpdates } from "./context/updates";
import { DataPage } from "./views/data";
import { HandbookEditor, HandbookList } from "./views/handbook";
import { Reference } from "./views/reference";
import { Tools } from "./views/tools";
import { backupDue, BACKUP_EVERY_DAYS, useLastBackup } from "./web/backup";
import { switchToNewVersion, useNewVersion } from "./web/updates";
import { Icon } from "./components/icons";

const MODES = [
  { to: "/", label: "DM Screen", end: true },
  { to: "/characters", label: "Characters" },
  { to: "/library", label: "Library" },
  { to: "/handbook", label: "Handbook" },
  { to: "/tools", label: "Tools" },
  { to: "/data", label: "Data" },
];

function useTheme() {
  const [theme, setTheme] = usePref<Theme>("theme", "");
  useEffect(() => applyTheme(theme), [theme]);
  return () => setTheme(otherTheme(theme));
}

function CampaignChip() {
  const { campaigns, campaign, setCampaignId, meta } = useApp();
  const navigate = useNavigate();
  return (
    <div className="campaign-chip">
      <span className="eyebrow">Campaign</span>
      <select aria-label="Active campaign" value={campaign?.id ?? ""} onChange={(e) => {
        if (e.target.value === "__manage") return navigate("/campaigns");
        setCampaignId(e.target.value);
      }}>
        {!campaign && <option value="">None yet</option>}
        {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value="__manage">Manage campaigns…</option>
      </select>
      {campaign && <span className="edition-badge" title="Rules edition">{meta?.editions?.[campaign.edition] ?? campaign.edition}</span>}
    </div>
  );
}

/** The clip on the title's slip of paper, pushed down over its top edge (8px down the drawing):
 *  one wire, from the large loop behind the paper, over the bend, down the front and round the
 *  small loop. The clip path hides the back leg from the paper's edge down. */
function Paperclip() {
  const wire = "M12 9V6.5a4.5 4.5 0 0 0-9 0V23a2.75 2.75 0 0 0 5.5 0V13.5";
  return (
    <svg className="paperclip" viewBox="0 0 15 34" aria-hidden="true">
      <clipPath id="behind-paper"><path d="M-5-5H20V8H7v4h13V40H-5z" /></clipPath>
      <g clipPath="url(#behind-paper)">
        <g transform="rotate(4 7 8)">
          <path className="edge" d={wire} />
          <path className="metal" d={wire} />
          <path className="shine" d={wire} />
        </g>
      </g>
    </svg>
  );
}

function TopBar() {
  const toggleTheme = useTheme();
  const [nav, setNav] = usePref("dm.nav", true);
  const { pathname } = useLocation();
  const onDm = pathname === "/";
  const { campaigns } = useApp();
  const [lastBackup] = useLastBackup();
  const remind = backupDue(lastBackup, campaigns.length > 0);
  return (
    <header className="topbar">
      <button type="button" className="icon-btn menu-btn" aria-label="Show or hide the navigator" disabled={!onDm}
        title={onDm ? "Show or hide the navigator (scenes, NPCs, notes…)" : "The navigator is on the DM screen"} onClick={() => setNav(!nav)}><Icon name="menu" /></button>
      <NavLink className="brand" to="/campaigns" title="All campaigns" aria-label="Questodian"><Paperclip />Q<span className="brand-rest">uestodian</span></NavLink>
      <nav className="modes" aria-label="Main">
        {MODES.map((m) => (
          <NavLink key={m.to} to={m.to} end={m.end} className={({ isActive }) => (isActive ? "on" : "")}
            title={m.to === "/data" && remind ? `No full backup from this browser in ${BACKUP_EVERY_DAYS} days` : undefined}>
            {m.label}{m.to === "/data" && remind && <span className="nav-dot" aria-label="(backup due)" />}
          </NavLink>
        ))}
      </nav>
      <span className="grow" />
      {onDm && (
        <button type="button" className="search-btn" onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}>
          Search <kbd>Ctrl K</kbd>
        </button>
      )}
      <CampaignChip />
      <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle light/dark theme" title="Toggle theme"><Icon name="theme" /></button>
      <SettingsLink />
    </header>
  );
}

/** The settings button, with a dot while a new version is waiting. */
function SettingsLink() {
  const { state } = useUpdates();
  const waiting = !!state?.check && !!state.available;
  return (
    <NavLink to="/settings" className="icon-btn settings-btn" aria-label={waiting ? "Settings: an update is available" : "Settings"}
      title={waiting ? `Settings: Questodian ${state!.available!.version} is out` : "Settings"}>
      <Icon name="settings" />{waiting && <span className="dot" aria-hidden="true" />}
    </NavLink>
  );
}

/** Old links (/sessions/…, /campaigns/:id, /reference/…) still land somewhere sensible. */
function CampaignRedirect() {
  const { id = "" } = useParams();
  const { setCampaignId } = useApp();
  useEffect(() => setCampaignId(id), [id, setCampaignId]);
  return <Navigate to="/" replace />;
}

function ReferenceRedirect() {
  const rest = useParams()["*"] || "";
  return <Navigate to={`/library/${rest}`} replace />;
}

function ProjectRoute() {
  const { id = "" } = useParams();
  return <ProjectionView id={id} />;
}

/** Where the web version moved to (2026-11-30): the old address keeps a copy that still opens from
 *  this browser's cache, with its data, so that data can be synced or backed up before moving. */
const NEW_HOME = "https://questodian.github.io/Questodian/";
const OLD_HOST = "veloxity343.github.io";

function MovedNotice() {
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem("questodian-moved-seen") === "1"; } catch { return false; }
  });
  if (location.hostname !== OLD_HOST || hidden) return null;
  const hide = () => {
    try { sessionStorage.setItem("questodian-moved-seen", "1"); } catch { /* shown again next time */ }
    setHidden(true);
  };
  return (
    <div className="moved-notice" role="status">
      <span>
        Questodian has moved to <a href={NEW_HOME}>questodian.github.io/Questodian</a>. Your data here
        doesn't move by itself: turn on sync on the Data page (or save a full backup), then open the
        new address and sync (or restore the backup) there.
      </span>
      <button type="button" className="icon-btn" aria-label="Hide until next time" onClick={hide}><Icon name="close" /></button>
    </div>
  );
}

/** In the web version: a new version is downloaded, and this switches to it (web/updates.ts). */
function NewVersionNotice() {
  const ready = useNewVersion();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!ready || hidden) return null;
  const reload = async () => {
    setBusy(true);
    setProblem(await switchToNewVersion());
    setBusy(false);
  };
  return (
    <div className="moved-notice new-version" role="status">
      <span>{problem || "A new version is ready. Reload saves your edits and updates every open window."}</span>
      <button type="button" className="btn small primary" disabled={busy} onClick={() => void reload()}>{busy ? "Updating…" : "Reload"}</button>
      <button type="button" className="icon-btn" aria-label="Not now" title="Not now" onClick={() => setHidden(true)}><Icon name="close" /></button>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => main.current?.focus({ preventScroll: true }), [pathname]);
  if (pathname === "/project" || pathname.startsWith("/project/")) {
    return (
      <Routes>
        <Route path="/project" element={<ProjectionView />} />
        <Route path="/project/:id" element={<ProjectRoute />} />
      </Routes>
    );
  }
  const onDm = pathname === "/";
  const page = MODES.findIndex((m) => (m.end ? pathname === m.to : pathname.startsWith(m.to)));
  // The page's place in the top bar, shown beside its title (app.css, .page-head h1).
  const pageNo = page < 0 ? undefined : ({ "--page-no": `"${String(page + 1).padStart(2, "0")}"` } as CSSProperties);
  return (
    <UpdatesProvider>
    <div className="app">
      <TopBar />
      <main ref={main} tabIndex={-1} className={onDm ? "app-main dm-main" : "app-main page"} style={pageNo}>
        <Routes>
          <Route path="/" element={<DmScreen />} />
          <Route path="/campaigns" element={<CampaignList />} />
          <Route path="/campaigns/:id" element={<CampaignRedirect />} />
          <Route path="/sessions/*" element={<Navigate to="/" replace />} />
          <Route path="/characters" element={<CharacterList />} />
          <Route path="/characters/:id" element={<CharacterSheet />} />
          <Route path="/rules-data" element={<RulesData />} />
          <Route path="/rules-data/:kind" element={<RulesData />} />
          <Route path="/library/*" element={<Reference />} />
          <Route path="/reference/*" element={<ReferenceRedirect />} />
          <Route path="/handbook" element={<HandbookList />} />
          <Route path="/handbook/:id" element={<HandbookEditor />} />
          <Route path="/tools" element={<Tools />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <MovedNotice />
      <NewVersionNotice />
    </div>
    </UpdatesProvider>
  );
}
