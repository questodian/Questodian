# Questodian

A D&D campaign manager and DM screen: campaigns, sessions, scenes, NPCs, encounters, character sheets and the SRD rules reference, for both the 2014 rules (SRD 5.1) and the 2024 rules (SRD 5.2.1). It runs locally and offline, as a desktop app or in the browser.

## Stack

React + TypeScript UI (`frontend/`, Vite) on a Rust backend, in a Cargo workspace:

- `crates/core`: dice, rules, the SRD, schemas, the SQLite repo (rusqlite), migrations, game logic, import/export and the axum router.
- `crates/cli`: the `questodian` command (`serve`, `roll`, `calc`, `srd`, `export`, `import`).
- `crates/web`: the core in WebAssembly for the browser version (`make wasm`), answering the API in a Web Worker with SQLite in browser storage (OPFS).
- `src-tauri`: the Tauri 2 desktop app, serving the router to its window through its `questodian://` scheme.

The first version of Questodian was Python (FastAPI, SQLAlchemy, Alembic); it was retired after the Rust port reached parity. Its databases, backups and exports must keep working: the schema version stays in `alembic_version`, and the lenient input rules in `schemas.rs` match what it accepted. Background and decisions: `docs/rust-port.md`. The web version (installable and offline, for iPads and tablets) is at https://questodian.github.io/Questodian/, deployed by the Release workflow; the `ipad` branch (Tauri mobile) is kept as an alternative.

The repository is `questodian/Questodian` on GitHub, in its own organisation so the web version has its own origin (browser storage). It moved from `veloxity343/Questodian` on 2026-11-30: never create a repository at the old address, as that ends GitHub's redirects from it.

## Commands

`make` lists everything. The main ones:

- `make install`: frontend and Tauri CLI dependencies (Rust crates download on the first build).
- `make dev`: API and UI dev servers with hot reload.
- `make check`: Rust format check, lint and tests; the frontend typecheck and tests; the SRD build scripts' tests. Run this before committing.
- `make run` builds the UI and serves the app in the browser; `make app` opens the desktop app.
- `make desktop` builds the desktop app and its installers for this OS.
- Releases: bump the version (on a branch: `main` takes PRs only), merge, then push a `v*` tag matching `src-tauri/tauri.conf.json`. Steps and update signing: `docs/dev/releasing.md`.

## Rules

### Ask first

- **Never run `sudo` (or doas/pkexec/su) or push to a remote without the user's explicit approval for that specific action.** That includes `git push` in any form and GitHub CLI commands that change GitHub (`gh pr create/merge`, releases, `gh api` …). A hook in `.claude/settings.json` enforces this. Don't try to get around it. Local commits are fine.
- Never modify the user's real data folder (`~/.local/share/questodian`, `%APPDATA%\Questodian`, `~/Library/Application Support/Questodian`) without asking, and back it up first. Test on scratch copies. Debug builds use their own `… (development)` / `questodian-development` folder; a release build (`--release`, `make desktop`) uses the real one, so give it `QUESTODIAN_DATA` or `--data-dir`.
- Don't move or rewrite files under an app that's running. Check first.

### No hallucinations

- Don't state anything as fact that you haven't verified in this session: read the code, run the command, check the data, or fetch the official docs. If you can't verify something, say "unverified" and what you'd need. "I don't know" is a fine answer; a confident guess is not.
- Never invent APIs, config options, crate/package versions, file paths or command flags. Check them (use `docs-checker` for external libraries).
- Never say something works, passes or builds unless you ran it and saw the result. Quote the real output. Report failures as failures.
- D&D rules come only from the bundled SRD data (`data/srd*.json.gz`), for the right edition, never from memory. Use `rules-lawyer` for any rule, number or stat block. If the SRD doesn't cover it, say so. The app ships SRD content (CC BY 4.0) and the user's own homebrew. The one exception, by the user's choice: the character builder's rules data (`data/rules-2024.json.gz`) includes some 2024 backgrounds and origin feats from outside the SRD, carried over from their own character sheet. They're marked `"srd": false` in the data and tagged "not SRD" on the Rules data page (not in the builder's lists). Don't add other non-SRD content without asking. No Wizards of the Coast product identity.
- The data files are built by `scripts/` (`docs/dev/data.md`): from the official SRD 5.1 and 5.2.1 PDFs and the character sheet in the user's private `dnd` repo (ask before using it), and `scripts/srd_sections/` for sections the converter can't read, transcribed by hand from those PDFs. Fix the script and rebuild rather than editing a data file; check what the rebuild changed before committing.

### Project conventions

- The app is called Questodian, and has always been. Don't add notes or compatibility code for any earlier name.
- Schema changes always come with a migration and a test that upgrades a database containing real data: add the upgrade to `crates/core/src/db.rs` (bump `HEAD`, keep writing `alembic_version`), and add a fixture database at the old version to `crates/core/tests/fixtures/` (see `docs/dev/database.md`).
- Match the surrounding code's style and comment density. Keep user-facing text plain and specific.
- The documentation is in `docs/` (`docs/README.md` is its contents page): `guide/` for people using the app, `dev/` for working on it. Update the page a change affects in the same PR.

## Agents (`.claude/agents/`)

Use these to plan work, check it, and audit it independently, so problems are caught before the user has to find them. Run several at once when they're independent.

**Engineering**

| Agent | Use it when |
|---|---|
| `architect` | Starting a feature or changing a data shape, file format or shared component: maps what it touches, older versions and sync, and the user's decisions |
| `code-reviewer` | Before committing a non-trivial change |
| `verifier` | Before saying anything works, and before every commit |
| `test-engineer` | After a feature works, to lock it in with unit and browser tests; when CI is flaky |
| `data-guardian` | Any change to the schema, migrations, data folder, backups or import/export |
| `docs-checker` | Before relying on a library API, version or platform behaviour you haven't confirmed |

**D&D rules and logic**

| Agent | Use it when |
|---|---|
| `rules-lawyer` | Any D&D rule, number, stat block or encounter maths the code or content depends on |
| `rules-designer` | Designing or reviewing a rules-driven feature: every case and interaction, what the sheet must enforce, what to do where the SRD is silent |

**Testing and audit**

| Agent | Use it when |
|---|---|
| `ui-tester` | After any UI change, to see it working in a real browser |
| `ux-reviewer` | After a UI change works: usability, consistency, wording, accessibility, phone and tablet, both themes |
| `security-auditor` | Changes to networking, sign-in, sync, rendering user content, CI or releases; and in each feature audit |
| `consistency-auditor` | In each feature audit, and after folding in another branch: duplicated logic, parallel solutions, leftovers, drift |

**When:** plan a feature with `architect` (and `rules-designer` when rules drive it); check as you build with `verifier`, `code-reviewer`, `rules-lawyer`, `data-guardian` and `ui-tester`. The **feature audit** (`consistency-auditor`, `security-auditor`, `ux-reviewer` for UI, `test-engineer`, and the reviewers again on what changed since they last looked) runs once per feature, after the user says they're satisfied with it, not mid-feature: it costs session credits.

### Running work: a task graph, in parallel where it can be

1. **Plan the work as a task graph.** Break any request with more than one step into tasks and what each needs first: a directed acyclic graph, where a task starts only when every task it depends on is done. For each task, say what it changes (files or areas), what it depends on, and how it's checked. Checks (`verifier`, the reviewers, `ui-tester`) are tasks in the graph too, after the work they check. For a feature, `architect` drafts the graph. Show the user the graph before starting anything of more than a few tasks; a one-step change needs none.
2. **Run independent tasks at the same time.** Tasks with no path between them in the graph run in parallel:
   - a task that edits files runs as an agent in its own git worktree (`isolation: "worktree"`). Commit what it builds on first, and check the worktree starts from the current branch, not `main`;
   - a read-only task (a review, a rules or docs check) needs no worktree.

   Tasks are only independent if they edit different files. Never in parallel: tasks touching the same files; schema changes (one migration at a time, as each moves `HEAD`); rebuilding a data file in `data/`; dependency and lock files; anything using the same scratch data folder or port.
3. **Merge back in graph order.** The main session merges each worktree's commits into the working branch, runs `make check` after each merge, and resolves conflicts itself. A failed task stops the tasks that depend on it, not the independent ones; keep its worktree until the failure is understood, then remove it.
4. **Mind the cost.** Every agent costs session credits: at most three agents at once unless the user says otherwise, and the feature audit stays once per feature.
