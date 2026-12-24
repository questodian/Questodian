# Troubleshooting and known issues

[Documentation](../README.md) › Troubleshooting and known issues

## The app won't open the first time

The builds aren't code-signed yet. See
[Getting started: First launch](getting-started.md#first-launch) for the one-time step on Windows,
macOS and Linux.

## "It was made by a newer version of Questodian"

A newer version upgraded your database, and the version you're running is older, so it leaves the
database untouched. Use the newer version. To go back to the older version for good, restore the
backup the upgrade saved: see [Data and backups](data-and-backups.md#automatic-backups).

The desktop app then opens on a page that says so, with where your data is, instead of the usual
screens. From there it can check GitHub for the newer version and install it (or open the download
page); the newer version opens your data as it was. The same page shows any other reason the data
can't be opened, to sort out before opening Questodian again.

## An export won't import

Files exported by a newer version can't be imported into an older one. Update the copy you're
importing into first.

## The browser shows "The UI hasn't been built yet"

`questodian serve` didn't find the built UI. Run `make run` from the source folder, or see
[Command line](command-line.md#serve).

## The web version says it "couldn't download all of its files"

On its first visit the web version downloads all of its files, about 4 MB, so it can work
offline; each file is tried three times. The message ends with the file that failed and why:

- **"the site answered …"** or **"couldn't be downloaded"**: the connection, or something
  blocking the site. Reload once the connection is back.
- **"arrived changed"**: something between you and the site altered the file, such as a school or
  work network filter, antivirus that inspects web traffic, or a browser extension. Try another
  network, or turn the extension off for the site.
- **"the browser wouldn't store …"**: no room. Free some disk space, or use a normal window
  rather than a private one.

If none of these fit, open an [issue](https://github.com/questodian/Questodian/issues) with the
whole message and your browser.

## Two copies of Questodian at once

Two copies can use the same data folder; they share it safely. If one needs to upgrade the
database, the other waits until it's done.

## An update didn't install

Nothing was changed. Try again from **Settings**, or download the new version from the release
page. On Linux, only the AppImage is known to update itself: see [Updates](updates.md).

## Known issues

- **Touchpad pinch-to-zoom** on maps and handout images hasn't been tested on every system. Two-finger
  scrolling zooms.
- **Dragging panels in Arrange** has been tested in a browser but not yet in every desktop window.

Found something else? Open an issue on
[GitHub](https://github.com/questodian/Questodian/issues).
