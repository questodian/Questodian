//! Questodian as a desktop app.
//!
//! The window shows `questodian://localhost/` (`http://questodian.localhost/` on
//! Windows and Android). Every request to that address goes straight to the same
//! router `questodian serve` uses, inside this process: the UI from files compiled
//! into the binary, and the API under `/api`. Nothing listens on the network.
//!
//! Addresses under `/desktop/` belong to the desktop app itself (see [`desktop`]): the
//! players' window for a second screen, the update check (`updates.rs`), and signing in to
//! Google for sync (crates/google).
//! Set `QUESTODIAN_LOG=1` to print every request.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod updates;

use std::borrow::Cow;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Method, Request, Response, StatusCode, header};
use questodian_core::db::{self, Database};
use questodian_core::server::{self, App, Ui};
use questodian_google::{self as google, Google};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tower::ServiceExt;
use updates::Updates;

const SCHEME: &str = "questodian";

/// The built UI, compiled in (`npm run build` in `frontend/` first).
#[derive(rust_embed::RustEmbed)]
#[folder = "../frontend/dist"]
struct Web;

fn ui_file(path: &str) -> Option<Cow<'static, [u8]>> {
    Web::get(path).map(|file| file.data)
}

/// Where the app's pages live on this platform.
fn base_url() -> Url {
    let url = if cfg!(any(windows, target_os = "android")) {
        format!("http://{SCHEME}.localhost/")
    } else {
        format!("{SCHEME}://localhost/")
    };
    url.parse().expect("a valid URL")
}

fn main() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());
    #[cfg(feature = "updater")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .register_asynchronous_uri_scheme_protocol(SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                responder.respond(handle(&app, request).await);
            });
        })
        .setup(|app| {
            let data_dir = db::default_data_dir();
            // Data this version can't open (made by a newer one, say) mustn't make the app quit
            // without a word: the window opens on a page that says why, and can still update.
            app.manage(match tauri::async_runtime::block_on(Database::open(&data_dir)) {
                Ok(database) => Data::Open(server::router(App::new(database, Ui::Embedded(ui_file)))),
                Err(e) => {
                    eprintln!("questodian: {e}");
                    Data::Unopened(e.to_string())
                }
            });
            // The same folder Tauri's `app_config_dir` gives, or a development build's own.
            let config_dir = google::config_dir();
            app.manage(Arc::new(Google::new(config_dir.clone())));
            let updates = Arc::new(Updates::load(updates::settings_path(config_dir)));
            app.manage(updates.clone());
            // Check when due: at start, then every half hour (a check is due once a day).
            tauri::async_runtime::spawn(async move {
                loop {
                    if updates.due() {
                        updates.check_now().await;
                    }
                    tokio::time::sleep(Duration::from_secs(30 * 60)).await;
                }
            });
            own_storage(WebviewWindowBuilder::new(app, "main", WebviewUrl::External(base_url())), app.handle())
                .on_navigation(stay_in_app(app.handle().clone()))
                .title(format!(
                    "Questodian {}{}",
                    env!("CARGO_PKG_VERSION"),
                    if db::DEVELOPMENT { " (development)" } else { "" }
                ))
                .inner_size(1600.0, 960.0)
                .min_inner_size(900.0, 600.0)
                // The page takes files by HTML drag and drop (a handout's image), which Tauri's
                // own file-drop handler would take over on Windows.
                .disable_drag_drop_handler()
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Questodian failed to start");
}

/// Answer one request from the app's windows: the desktop app's own addresses, else the API and UI.
async fn handle(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let (method, path) = (request.method().clone(), request.uri().path().to_string());
    let response = match path.strip_prefix("/desktop/") {
        Some(rest) => desktop(app, &method, rest, request.body()).await,
        None => api(app, request).await,
    };
    if std::env::var_os("QUESTODIAN_LOG").is_some() {
        eprintln!("{method} {path} -> {}", response.status().as_u16());
    }
    response
}

/// The data folder, open behind the router `questodian serve` uses, or why it couldn't be opened.
enum Data {
    Open(axum::Router),
    Unopened(String),
}

/// The router `questodian serve` uses, called directly.
async fn api(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let router = match app.state::<Data>().inner() {
        Data::Open(router) => router.clone(),
        Data::Unopened(why) => return unopened(request.uri().path(), why),
    };
    let (mut parts, body) = request.into_parts();
    // Only this app's own windows can reach this scheme, so the API's guard against
    // other websites doesn't apply (and their Origin wouldn't match a Host anyway).
    parts.headers.remove(header::ORIGIN);
    let response = router.oneshot(Request::from_parts(parts, Body::from(body))).await.expect("the router never fails");
    let (parts, body) = response.into_parts();
    let bytes = axum::body::to_bytes(body, usize::MAX).await.unwrap_or_default();
    Response::from_parts(parts, bytes.to_vec())
}

/// `POST players` (the players' window at the path in the body), `POST players/fullscreen`,
/// and `updates...` (the update check).
async fn desktop(app: &AppHandle, method: &Method, rest: &str, body: &[u8]) -> Response<Vec<u8>> {
    match (method.as_str(), rest) {
        ("POST", "players") => match open_players(app, &String::from_utf8_lossy(body)) {
            Ok(()) => status(StatusCode::NO_CONTENT),
            Err(e) => {
                eprintln!("questodian: couldn't open the players' window: {e}");
                status(StatusCode::INTERNAL_SERVER_ERROR)
            }
        },
        // For a projector or a TV.
        ("POST", "players/fullscreen") => {
            let toggled =
                app.get_webview_window("players").map(|w| w.set_fullscreen(!w.is_fullscreen().unwrap_or(false)));
            status(if matches!(toggled, Some(Ok(()))) { StatusCode::NO_CONTENT } else { StatusCode::NOT_FOUND })
        }
        (_, updates) if updates == "updates" || updates.starts_with("updates/") => {
            updates_route(app, method, &updates["updates".len()..], body).await
        }
        (_, google) if google == "google" || google.starts_with("google/") => {
            google_route(app, method, &google["google".len()..]).await
        }
        _ => status(StatusCode::NOT_FOUND),
    }
}

/// Signing in to Google for sync: the routes are questodian-google's; the browser opens with
/// the opener plugin.
async fn google_route(app: &AppHandle, method: &Method, rest: &str) -> Response<Vec<u8>> {
    let google = app.state::<Arc<Google>>().inner().clone();
    let opener = app.clone();
    let open = move |url: String| {
        opener.opener().open_url(url, None::<&str>).map_err(|e| format!("couldn't open your browser: {e}"))
    };
    match google::answer(&google, method.as_str(), rest, open).await {
        Some(answer) => Response::builder()
            .status(answer.status)
            .header(header::CONTENT_TYPE, "application/json")
            .body(answer.body.to_string().into_bytes())
            .expect("a valid response"),
        None => status(StatusCode::NOT_FOUND),
    }
}

/// `GET` the state; `PUT {check, announced}`; `POST /check`, `/install` or `/page`.
async fn updates_route(app: &AppHandle, method: &Method, rest: &str, body: &[u8]) -> Response<Vec<u8>> {
    let updates = app.state::<Arc<Updates>>().inner().clone();
    match (method.as_str(), rest) {
        ("GET", "") => {}
        ("PUT", "") => {
            #[derive(serde::Deserialize)]
            struct Change {
                check: Option<bool>,
                announced: Option<String>,
            }
            let Ok(change) = serde_json::from_slice::<Change>(body) else { return status(StatusCode::BAD_REQUEST) };
            updates.change(change.check, change.announced.as_deref());
            // Turning checks on checks straight away if one is due.
            if updates.due() {
                tauri::async_runtime::spawn(async move { updates.check_now().await });
            }
        }
        ("POST", "/check") => updates.check_now().await,
        ("POST", "/page") => {
            // Only ever a page this app builds itself from the version.
            let page = updates.available().map_or_else(
                || format!("https://github.com/{}/releases/latest", updates::REPOSITORY),
                |v| v.release_page(),
            );
            if let Err(e) = app.opener().open_url(page, None::<&str>) {
                eprintln!("questodian: couldn't open the release page: {e}");
            }
        }
        ("POST", "/install") => install(app, updates.clone()),
        _ => return status(StatusCode::NOT_FOUND),
    }
    let state = app.state::<Arc<Updates>>().state();
    Response::builder()
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::to_vec(&state).expect("the update state serializes"))
        .expect("a valid response")
}

/// Download, check and install the new version, then restart as it. The UI follows the
/// progress through the state.
#[cfg(feature = "updater")]
fn install(app: &AppHandle, updates: Arc<Updates>) {
    use tauri_plugin_updater::UpdaterExt;
    if !updates.start_installing() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result: Result<(), String> = async {
            let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
            let Some(update) = update else { return Err("GitHub has no update for this computer yet.".into()) };
            let mut done = 0usize;
            update
                .download_and_install(
                    |chunk, total| {
                        done += chunk;
                        let total = total.unwrap_or(0) as f64;
                        updates.set_installing(Some(if total > 0.0 { done as f64 / total } else { 0.0 }), None);
                    },
                    || {},
                )
                .await
                .map_err(|e| e.to_string())
        }
        .await;
        match result {
            Ok(()) => app.restart(),
            Err(e) => {
                eprintln!("questodian: updating failed: {e}");
                let message = "The update couldn't be downloaded or didn't check out, so nothing was changed. Try again, or download it from GitHub.";
                updates.set_installing(None, Some(message.into()));
            }
        }
    });
}

/// Without the updater plugin, "Update" opens the release page instead (see `updates_route`).
#[cfg(not(feature = "updater"))]
fn install(app: &AppHandle, updates: Arc<Updates>) {
    let page = updates.available().map(|v| v.release_page());
    if let Some(page) = page
        && let Err(e) = app.opener().open_url(page, None::<&str>)
    {
        eprintln!("questodian: couldn't open the release page: {e}");
    }
}

/// A development build's windows keep their own browser storage (whether sync is on, the UI's
/// remembered state), so they can't turn on, or off, the installed app's sync. Windows and Linux:
/// a folder beside the installed app's (`app_local_data_dir` is its default); macOS 14 and later:
/// a store of its own (older ones share the installed app's).
fn own_storage<'a, M: Manager<tauri::Wry>>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, M>,
    app: &AppHandle,
) -> WebviewWindowBuilder<'a, tauri::Wry, M> {
    if !db::DEVELOPMENT {
        return builder;
    }
    let builder = match app.path().app_local_data_dir() {
        Ok(dir) => {
            let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            builder.data_directory(dir.with_file_name(format!("{name}.development")))
        }
        Err(_) => builder,
    };
    builder.data_store_identifier(*b"questodian-dev01")
}

/// While the data can't be opened: the API answers 503 with the reason, and every page is one
/// that says what happened and where the data and its backups are; when a newer version made
/// the data, it offers that version (the script, `unopened.js`, asks the update check).
fn unopened(path: &str, why: &str) -> Response<Vec<u8>> {
    let respond = |status: StatusCode, kind: &str, body: Vec<u8>| {
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, kind)
            // The page's own script and styles, and requests to this app only.
            .header(
                header::CONTENT_SECURITY_POLICY,
                // (`questodian:` too, as macOS serves the window from `questodian://localhost`.)
                "default-src 'none'; script-src 'self' questodian:; style-src 'unsafe-inline'; connect-src 'self' questodian:; frame-ancestors 'none'; base-uri 'none'",
            )
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::REFERRER_POLICY, "no-referrer")
            .body(body)
            .expect("a valid response")
    };
    if path == "/api" || path.starts_with("/api/") {
        let body = serde_json::json!({ "detail": why }).to_string().into_bytes();
        return respond(StatusCode::SERVICE_UNAVAILABLE, "application/json", body);
    }
    if path == "/unopened.js" {
        return respond(StatusCode::OK, "text/javascript; charset=utf-8", UNOPENED_SCRIPT.as_bytes().to_vec());
    }
    let folder = db::default_data_dir().display().to_string();
    let advice = if from_newer_version(why, &folder) {
        format!(
            "<h2>A newer version of Questodian made it</h2>\n  <p>This is Questodian {}. Install the newer version, and it opens your data as it was.</p>\n  <p id=\"state\" class=\"muted\" aria-live=\"polite\"></p>\n  <div id=\"actions\"></div>",
            env!("CARGO_PKG_VERSION")
        )
    } else {
        "<p>Once that's sorted out, close Questodian and open it again.</p>".to_string()
    };
    let folder = escape(&folder);
    let page = fill(UNOPENED_PAGE, &[("{why}", &escape(why)), ("{folder}", &folder), ("{advice}", &advice)]);
    // A plain 200: the window shows this page as it is, whatever a webview makes of an error status.
    respond(StatusCode::OK, "text/html; charset=utf-8", page.into_bytes())
}

/// Whether the reason is data from a newer version. It names the data's path, which is left out.
fn from_newer_version(why: &str, folder: &str) -> bool {
    why.replace(folder, "").contains(db::NEWER_VERSION)
}

/// Put each value in place of its key, in one pass over the template: a value is never searched
/// for keys itself (a data folder named `{advice}` stays as it is).
fn fill(template: &str, values: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some((at, key, value)) =
        values.iter().filter_map(|(key, value)| rest.find(key).map(|at| (at, key, value))).min_by_key(|x| x.0)
    {
        out.push_str(&rest[..at]);
        out.push_str(value);
        rest = &rest[at + key.len()..];
    }
    out.push_str(rest);
    out
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

const UNOPENED_PAGE: &str = include_str!("unopened.html");
const UNOPENED_SCRIPT: &str = include_str!("unopened.js");

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(code).body(Vec::new()).expect("a valid response")
}

/// Open the players' window at `path`, or point the open one there and bring it forward.
/// The app's windows only ever show the app's own pages (which reach its data and Google
/// sign-in): a link to anywhere else opens in the browser instead.
fn stay_in_app(app: AppHandle) -> impl Fn(&Url) -> bool + Send + 'static {
    let base = base_url();
    move |url| {
        if url.scheme() == base.scheme() && url.host_str() == base.host_str() || url.scheme() == "about" {
            return true;
        }
        if matches!(url.scheme(), "http" | "https" | "mailto")
            && let Err(e) = app.opener().open_url(url.as_str(), None::<&str>)
        {
            eprintln!("questodian: couldn't open {url}: {e}");
        }
        false
    }
}

/// The players' window's address for a path: only ever one of the app's own pages. `join` takes
/// a full address too (`https://...`, or `//elsewhere`), which would open someone else's page in
/// an app window; that gives the app's home page instead.
fn players_url(path: &str) -> Url {
    let base = base_url();
    base.join(path.trim_start_matches('/'))
        .ok()
        .filter(|u| u.scheme() == base.scheme() && u.host_str() == base.host_str() && u.port() == base.port())
        .unwrap_or(base)
}

fn open_players(app: &AppHandle, path: &str) -> tauri::Result<()> {
    let url = players_url(path);
    if let Some(window) = app.get_webview_window("players") {
        window.navigate(url)?;
        window.show()?;
        return window.set_focus();
    }
    own_storage(WebviewWindowBuilder::new(app, "players", WebviewUrl::External(url)), app)
        .on_navigation(stay_in_app(app.clone()))
        .title("Questodian: players")
        .inner_size(1280.0, 800.0)
        .disable_drag_drop_handler()
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_players_window_shows_only_the_apps_own_pages() {
        assert_eq!(players_url("/project").path(), "/project");
        assert_eq!(players_url("project?x=1").as_str(), format!("{}project?x=1", base_url()));
        let base = base_url();
        for elsewhere in
            ["https://example.com/", "//example.com/x", "/\\example.com", "javascript:alert(1)", "file:///etc/passwd"]
        {
            let url = players_url(elsewhere);
            assert_eq!((url.scheme(), url.host_str()), (base.scheme(), base.host_str()), "{elsewhere}");
        }
        assert_eq!(players_url("https://example.com/"), base);
    }

    #[test]
    fn data_it_cant_open_gets_a_page_saying_why_and_the_api_says_so_too() {
        let why = "Questodian can't open /data/<odd> & \"name\".db: it was made by a newer version of Questodian (schema 0007)";
        let api = unopened("/api/characters", why);
        assert_eq!(api.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body: serde_json::Value = serde_json::from_slice(api.body()).unwrap();
        assert_eq!(body["detail"], why);

        for path in ["/", "/project/abc", "/index.html"] {
            let page = unopened(path, why);
            assert_eq!(page.status(), StatusCode::OK);
            assert_eq!(page.headers()[header::CONTENT_TYPE], "text/html; charset=utf-8");
            let html = String::from_utf8(page.body().clone()).unwrap();
            assert!(html.contains("/data/&lt;odd&gt; &amp; &quot;name&quot;.db"), "{html}");
            assert!(!html.contains("<odd>"));
            assert!(html.contains(&format!("This is Questodian {}.", env!("CARGO_PKG_VERSION"))));
            assert!(!html.contains("{why}") && !html.contains("{folder}") && !html.contains("{advice}"));
            assert!(html.contains("A newer version of Questodian made it") && html.contains(r#"id="actions""#));
            assert!(page.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().contains("script-src 'self'"));
        }
        assert_eq!(unopened("/api", why).status(), StatusCode::SERVICE_UNAVAILABLE);
        let script = unopened("/unopened.js", why);
        assert_eq!(script.headers()[header::CONTENT_TYPE], "text/javascript; charset=utf-8");
        assert!(String::from_utf8(script.body().clone()).unwrap().contains("/desktop/updates"));
    }

    #[test]
    fn other_reasons_say_to_reopen_and_offer_no_update() {
        let why = "Questodian can't open /data/questodian.db: another copy of Questodian has it open.";
        let html = String::from_utf8(unopened("/", why).body().clone()).unwrap();
        assert!(html.contains("close Questodian and open it again"));
        assert!(!html.contains("newer version") && !html.contains(r#"id="actions""#));
    }

    #[test]
    fn only_the_reason_not_the_folder_decides_whether_to_offer_a_newer_version() {
        let folder = "/data/made by a newer version of Questodian";
        let busy = format!("Questodian can't open {folder}/questodian.db: another copy of Questodian has it open.");
        assert!(!from_newer_version(&busy, folder));
        let newer = format!(
            "Questodian can't open {folder}/questodian.db: it was made by a newer version of Questodian (schema 9)."
        );
        assert!(from_newer_version(&newer, folder));
    }

    #[test]
    fn filling_the_page_never_fills_in_a_value() {
        let page =
            fill("<p>{why}</p><code>{folder}</code>{why}", &[("{why}", "in {folder}"), ("{folder}", "/data/{why}")]);
        assert_eq!(page, "<p>in {folder}</p><code>/data/{why}</code>in {folder}");
    }
}
