# Capabilities

Tauri grants the app's windows permissions from capability files in this folder. There are none,
on purpose: the page doesn't call Tauri's own APIs (it talks to the app through its HTTP routes on
the `questodian://` scheme, and the plugins are used from Rust), so it's granted nothing.

The folder is here because Tauri's build watches it: while it was missing, every build counted as
changed and recompiled the app.
