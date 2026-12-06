# Sync

[Documentation](../README.md) › Sync

Sync goes through a folder in the user's own cloud storage (Google Drive's hidden app folder;
WebDAV next), with no server of ours. The engine is `crates/core/src/sync.rs`; the page's side is
`frontend/src/sync/`.

## The folder

Nothing in the folder is ever changed once written, so no device can overwrite another's work,
whatever the cloud allows (Google Drive has no conditional writes: tried with the Drive test):
- `changes-<device>-<seq>.json`: a device's changes, numbered. Each holds whole records (or a
  deletion), each with a stamp: when the change was made, in milliseconds.
- `image-<sha256>.<ext>`: handout images, named by their content, sent once.

Change files carry a format `version` (`VERSION` in `sync.rs`). A device refuses files newer than
it knows ("update this one") and stops there, before sending its own, so an out-of-date device
can't rewrite records it doesn't understand. Version 2 (multiclassing: several classes, spells'
classes, Hit Dice by size) is what keeps devices on 0.3.2 and earlier out; version 3 (granted
spells: a character's land type and species spell ability and what the builder added, the spells,
roles and Eldritch Invocations a character chooses, subclasses in the rules data, and characters'
save bonus, resistances, immunities, senses and other speeds) keeps out 0.4.0 and earlier. Older files are still read.

- `backup-<date>-<time>[-before-restore].json.gz`: cloud backups (`frontend/src/sync/backups.ts`):
  the full export, gzipped, with each handout's image as `sync_image` (an image file above)
  instead of `file_b64`. Made once a day when something changed, after a sync's sends; kept for
  the last 14 days that have one and one a week for 8 weeks before. The only files ever removed.
  A handout whose image couldn't be read gets `keep_image` (a restore keeps the image it finds).
  Restoring first applies the folder's waiting changes, backs up, sends the images ahead
  (`PUT /api/sync/images/<name>`; a request has a 20 MB limit) and imports with `mode=replace`
  (`transfer.rs`), which takes `sync_image` from those and removes what the backup doesn't have
  (except rules-data edits it holds that this version can't use); the triggers note it all, so
  sync carries the restore.

## Which change wins

Per record, the latest stamp, then the device id. A change is always stamped later than the
version it was made to, whatever the clock says, so an edit made after seeing another wins. The
losing version goes to `sync_replaced` for 30 days.

A record replaced or deleted by another device's change is kept in `sync_replaced` too (a
handout with its image's folder name as `sync_image`). `GET /api/sync/replaced` lists them;
`POST /api/sync/replaced/<n>/restore` saves one as a change made here (the page fetches its image
into `/api/sync/images/<name>` first if needed); `DELETE` drops one.

Deleting a record takes along what its foreign keys cascade to (a campaign's sessions, say).
Applying another device's deletion keeps those changed after it (here, or in a later version from
another device), unlinked, and sends them on so every device keeps them; a change made here
before the deletion goes, and is kept to restore. Links that are only cleared (`ON DELETE SET
NULL`) are left to each device. A record linking to one that hasn't arrived yet waits: its file is
applied again next sync (`sync_applied` holds the files applied).

When the folder has none of a device's files (its first sync, or a new folder), it sends every
record: those never synced as changes, and the rest again as they are, under the stamp they have
and the device that made them (so devices that have them ignore them), unless that device has
files in the folder.

## Locally (schema 0006)

Triggers on every record table note changes in `sync_outbox`, except while sync itself writes
(the `applying` key in `sync_state`). `sync_stamps` holds the version of each record this device
has. See [Database and migrations](database.md).

## The page's part

The core does no networking: the page holds the cloud's sign-in and moves the files. One sync is:
1. List the folder; `POST /api/sync/wanted` gives the change files to fetch.
2. `POST /api/sync/images-needed` with them; fetch those images and `PUT /api/sync/images/<name>`.
3. `POST /api/sync/apply` with the files.
   Apply files in batches (a request takes up to 20 MB); a record waiting for one in a later
   batch is applied when its file is applied again.
4. `POST /api/sync/outgoing` with the current listing: a file to send and its images. Send the
   images the folder lacks (checking each one's bytes still match its name), then the file, then
   `POST /api/sync/sent`. If an image can't be sent, stop: the change file goes next time. Repeat until it returns
   null. Pass the listing as it is after each send: a listing without any of this device's files
   means a new folder, and everything is queued again.

## Signing in

- **Web version** (`frontend/src/sync/google.ts`): Google Identity Services' token flow, with the
  web client (origin `https://questodian.github.io`). An access token lasts an hour and there's
  no refresh token, so sync pauses until a tap (the popup then closes by itself).
- **Desktop app and `questodian serve`** (`crates/google`, routes under `/desktop/google` that both
  answer the same way: `questodian_google::answer`): the system browser,
  a loopback listener on `127.0.0.1`, PKCE (S256) and `state`, as RFC 8252 and Google's guide for
  desktop apps say; the desktop client. The refresh token stays in Rust, in the OS credential store
  (`keyring`), or a file only the user can read (`google-sync.token` in the desktop app's settings
  folder, which `serve` works out the same way: `questodian_google::config_dir`) where there's
  none, so signing in with one signs in the other. It's read from there each time (not held in
  memory), and one that Google refuses is deleted only if it's still the one kept, so the two
  apps can't undo each other's sign-in. The page gets access tokens from `GET
  /desktop/google/token` (401: sign in again); it uses these routes whenever it isn't the web
  version (`signsInHere` in `sync/google.ts`).
- **`serve` answers them only for this computer** (`crates/cli/src/google.rs`): a request from a
  loopback address, to `localhost`, `127.0.0.1` or `[::1]` (not a name another site could point at
  this computer), with no `Origin` or the app's own. Anything else gets 403. `serve` listens on this
  computer only, so this is a second guard; a page that gets a 403 anyway says sync is set up on
  the computer Questodian runs on. It does answer any program on this computer, other users' included:
  the same is true of `/api`, which holds the campaigns, and the token reaches only Questodian's
  folder in Drive.
- **Each browser connects with a tap** (sync settings are per page, in `localStorage`). A page
  takes up a sign-in by itself only if it started it (a reload while signing in); **Connect** on
  this computer uses the app's sign-in if it has one, without going to Google. **Disconnect**
  there signs out of Google for both apps (it asks first). The desktop app and `serve` share the
  database, so both can sync at once if both are connected: `outgoing` runs in `BEGIN IMMEDIATE`,
  so they never send the same change file name; at worst one's `sent` is refused (an error that
  clears on the next sync) and a change file is sent twice, which other devices apply once.
- **Change files are checked as they're applied:** a change whose id isn't a record id, whose
  image name isn't one, or whose stamp is further than the year 3000 from 1970 (`MAX_STAMP`) is
  passed over by every device; no stamp sent is past that limit either. Left as it is: a change
  stamped exactly at the limit can't be beaten, only tied, and a tie goes by device name, so
  devices could disagree on that record until another edit. Only a crafted file in the user's own
  Drive folder (whose author could write anything there) or a clock past the year 3000 makes one.
- **The desktop client's secret** isn't in the repository. Release builds get it from the
  `GOOGLE_DESKTOP_CLIENT_SECRET` Actions secret; local builds from a `.google-desktop-secret` file
  at the top of the repository, or of the main checkout when building in a git worktree (git
  ignores it). `make` passes its contents to the build, which notices when it's added or changed;
  `crates/google/build.rs` also reads it for a plain `cargo` build. Without it the app builds and runs,
  but can't sign in. Google treats a desktop app's secret as not confidential.
- **Signing in runs in the background:** `POST /desktop/google/connect` starts it, `GET
  /desktop/google` says how it's going, `POST /desktop/google/cancel` stops it. The listener
  ignores any visit without the right `state` (and gives each 5 seconds to say what it wants), and
  requests to Google time out after 30 seconds. A token Drive refuses is replaced once
  (`/desktop/google/token/fresh`) before sync pauses. The app's windows only show its own pages;
  other links open in the browser.

## Tests

`crates/core/tests/sync.rs` (devices through an in-memory folder: conflicts, deletions,
cascades, images, clocks, files split and interleaved) and `crates/core/tests/api.rs` (the same
over HTTP). `crates/web/smoke/sync.py` runs two browsers through the web version, with Google's
sign-in and Drive stood in for.
