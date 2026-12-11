//! Signing in to Google for sync on this computer, for the desktop app (src-tauri) and
//! `questodian serve` (crates/cli), the way Google's guide for desktop apps says (RFC 8252): the
//! system browser opens Google's page, which sends you back to a listener on this computer
//! (`http://127.0.0.1:<port>`), with PKCE (the code is useless without a verifier only this app
//! holds) and a random `state` (so no other page can pass its own sign-in off as yours). Only
//! Questodian's hidden Drive folder is asked for (`drive.appdata`).
//!
//! The refresh token Google gives a desktop app stays here, in the operating system's
//! credential store (Keychain, Credential Manager, the Secret Service), or where there's none (a
//! Linux system without one) in a file only this user can read. The page asks for an access
//! token (an hour's) when it needs one (`GET /desktop/google/token`), and syncs with it the same
//! way the web version does (frontend/src/sync/).
//!
//! Signing in runs in the background: the page starts it, then asks how it's going, and can
//! cancel it. Both apps answer the same routes ([`answer`]) and keep the sign-in in the same
//! place, so signing in with one signs in the other. The desktop client's secret is added when
//! building (build.rs). Google says a
//! desktop app's secret can't be kept secret, and doesn't rely on it; it's only kept out of the
//! repository. A build without it can't sign in.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rand::RngExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;

/// Questodian's OAuth client for desktop apps (public, like the web version's).
pub const CLIENT_ID: &str = "177586812233-itich281g87nnqhk7fp6oihfk2uevrd6.apps.googleusercontent.com";
const SECRET: Option<&str> = option_env!("QUESTODIAN_GOOGLE_DESKTOP_SECRET");
const SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const AUTHORIZE: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
/// How long the listener waits for you to finish in the browser.
const SIGN_IN_WAIT: Duration = Duration::from_secs(5 * 60);
/// How long one visit to the listener may take to say what it wants.
const VISIT_WAIT: Duration = Duration::from_secs(5);
/// How long a request to Google may take.
const GOOGLE_WAIT: Duration = Duration::from_secs(30);
/// An access token isn't handed out with less than this left.
const MARGIN: Duration = Duration::from_secs(120);
/// Where the refresh token is kept in the credential store.
/// A development build (debug) has a sign-in of its own, so it can't sync with the installed
/// version's Drive folder by accident (see `questodian_core::db::DEVELOPMENT`).
const KEYRING: (&str, &str) =
    ("Questodian", if cfg!(debug_assertions) { "google-sync-development" } else { "google-sync" });

/// Whether this build can sign in at all (it was built with the client secret).
pub fn available() -> bool {
    SECRET.is_some_and(|s| !s.is_empty())
}

fn secret() -> &'static str {
    SECRET.unwrap_or("")
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().timeout(GOOGLE_WAIT).build().expect("an HTTP client")
}

/// The signed-in state, for the page.
#[derive(Serialize)]
pub struct Status {
    available: bool,
    connected: bool,
    signing_in: bool,
    /// Why the last sign-in didn't work, if it didn't.
    error: Option<String>,
    /// Where the sign-in is kept, when there is one: `"keychain"` (the system's credential store),
    /// or `"file"` (a file only this user can read, where the system has no credential store).
    kept_in: Option<&'static str>,
}

/// The current access token. The refresh token isn't held here: it's read from where it's kept
/// each time, as the desktop app and `questodian serve` share it, and either may sign in or out.
#[derive(Default)]
struct Tokens {
    access: Option<Access>,
}

struct Access {
    /// The refresh token it came from: it's used only while that's still the one kept.
    from: String,
    token: String,
    /// When Google stops taking it (wall-clock time, so a computer asleep meanwhile doesn't make
    /// it look younger than it is).
    until: SystemTime,
}

enum SignIn {
    Idle,
    Waiting(Arc<Notify>),
    Failed(String),
}

pub struct Google {
    /// The fallback file, in the app's settings folder.
    file: PathBuf,
    /// Whether the credential store is used (not by tests, which mustn't touch a real sign-in).
    keyring: bool,
    /// Held while tokens are read, refreshed or replaced, so those never cross.
    tokens: tokio::sync::Mutex<Tokens>,
    signing: Mutex<SignIn>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
    scope: Option<String>,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
    error_description: Option<String>,
}

/// Why a token couldn't be had.
#[derive(Debug)]
pub enum Problem {
    /// Not signed in, or Google no longer accepts the sign-in (withdrawn, expired): sign in again.
    SignIn(String),
    /// Anything else (offline, Google unreachable): try again later.
    Other(String),
}

impl Google {
    pub fn new(config_dir: PathBuf) -> Google {
        Google {
            file: config_dir.join("google-sync.token"),
            keyring: true,
            tokens: Default::default(),
            signing: Mutex::new(SignIn::Idle),
        }
    }

    /// Keeping the sign-in only in a file in `dir`, never the credential store: for tests, so a
    /// real sign-in on the computer running them is left alone.
    pub fn file_only(dir: PathBuf) -> Google {
        Google { keyring: false, ..Google::new(dir) }
    }

    pub async fn status(&self) -> Status {
        let kept_in = self.kept_in().await;
        let connected = kept_in.is_some();
        let (signing_in, error) = match &*self.signing.lock().expect("not poisoned") {
            SignIn::Idle => (false, None),
            SignIn::Waiting(_) => (true, None),
            SignIn::Failed(e) => (false, Some(e.clone())),
        };
        Status { available: available(), connected, signing_in, error, kept_in }
    }

    /// Start signing in (unless already): `open` opens Google's page in the browser. The page
    /// follows it through [`Google::status`].
    pub fn start_sign_in(self: &Arc<Self>, open: impl FnOnce(String) -> Result<(), String> + Send + 'static) {
        let cancel = Arc::new(Notify::new());
        {
            let mut signing = self.signing.lock().expect("not poisoned");
            if matches!(*signing, SignIn::Waiting(_)) {
                return;
            }
            *signing = SignIn::Waiting(cancel.clone());
        }
        let google = self.clone();
        tokio::spawn(async move {
            let result = google.sign_in(open, &cancel).await;
            *google.signing.lock().expect("not poisoned") = match result {
                Ok(()) => SignIn::Idle,
                Err(e) => SignIn::Failed(e),
            };
        });
    }

    /// Stop waiting for a sign-in (the browser tab was closed, say).
    pub fn cancel_sign_in(&self) {
        if let SignIn::Waiting(cancel) = &*self.signing.lock().expect("not poisoned") {
            cancel.notify_one();
        }
    }

    async fn sign_in(&self, open: impl FnOnce(String) -> Result<(), String>, cancel: &Notify) -> Result<(), String> {
        if !available() {
            return Err("this build of Questodian can't sign in to Google".into());
        }
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|e| format!("couldn't listen for Google's answer: {e}"))?;
        let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(|e| e.to_string())?.port());
        let verifier = random_text();
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let state = random_text();
        let mut url = reqwest::Url::parse(AUTHORIZE).expect("a valid URL");
        url.query_pairs_mut()
            .append_pair("client_id", CLIENT_ID)
            .append_pair("redirect_uri", &redirect)
            .append_pair("response_type", "code")
            .append_pair("scope", SCOPE)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent"); // a refresh token every time
        open(url.to_string())?;

        let code = tokio::select! {
            code = tokio::time::timeout(SIGN_IN_WAIT, wait_for_code(&listener, &state)) => {
                code.map_err(|_| "no answer from Google in 5 minutes: try again".to_string())??
            }
            () = cancel.notified() => return Err("signing in was cancelled".into()),
        };
        drop(listener);
        let response = client()
            .post(TOKEN)
            .form(&[
                ("client_id", CLIENT_ID),
                ("client_secret", secret()),
                ("code", &code),
                ("code_verifier", &verifier),
                ("grant_type", "authorization_code"),
                ("redirect_uri", &redirect),
            ])
            .send()
            .await
            .map_err(|e| format!("couldn't reach Google: {e}"))?;
        let tokens = read_tokens(response).await.map_err(|p| match p {
            Problem::SignIn(e) | Problem::Other(e) => e,
        })?;
        if !tokens.scope.as_deref().unwrap_or("").split(' ').any(|s| s == SCOPE) {
            // Google issued a sign-in without the folder (the box was unticked): give it back.
            revoke(tokens.refresh_token.as_deref().unwrap_or(&tokens.access_token)).await;
            return Err("Questodian wasn't allowed its Drive folder: tick the box when Google asks".into());
        }
        let refresh = tokens.refresh_token.ok_or("Google gave no lasting sign-in: try again")?;
        let mut held = self.tokens.lock().await;
        let previous = self.stored().await;
        self.keep(refresh.clone()).await?;
        if let Some(previous) = previous.filter(|p| *p != refresh) {
            revoke(&previous).await; // the sign-in this one replaces
        }
        let until = SystemTime::now() + Duration::from_secs(tokens.expires_in);
        held.access = Some(Access { from: refresh, token: tokens.access_token, until });
        Ok(())
    }

    /// An access token, a new one if the last has (nearly) run out, or if `fresh` (Drive refused
    /// the last one).
    pub async fn access_token(&self, fresh: bool) -> Result<(String, u64), Problem> {
        let mut held = self.tokens.lock().await;
        let refresh = self.stored().await.ok_or_else(|| Problem::SignIn("not signed in to Google".into()))?;
        if !fresh
            && let Some(access) = &held.access
            && access.from == refresh
            && let Ok(left) = access.until.duration_since(SystemTime::now())
            && left > MARGIN
        {
            return Ok((access.token.clone(), left.as_secs()));
        }
        held.access = None;
        let response = client()
            .post(TOKEN)
            .form(&[
                ("client_id", CLIENT_ID),
                ("client_secret", secret()),
                ("refresh_token", &refresh),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .map_err(|e| Problem::Other(format!("couldn't reach Google: {e}")))?;
        let tokens = match read_tokens(response).await {
            Ok(tokens) => tokens,
            Err(Problem::SignIn(e)) => {
                // Withdrawn or expired: it's no use any more (unless the other app has kept a new
                // sign-in meanwhile, which stays).
                self.forget(Some(refresh)).await;
                return Err(Problem::SignIn(e));
            }
            Err(e) => return Err(e),
        };
        let until = SystemTime::now() + Duration::from_secs(tokens.expires_in);
        held.access = Some(Access { from: refresh, token: tokens.access_token.clone(), until });
        Ok((tokens.access_token, tokens.expires_in))
    }

    /// Sign out: Google withdraws the tokens (if it can be reached), and they're forgotten here
    /// (for both apps: they share the sign-in).
    pub async fn sign_out(&self) {
        let mut held = self.tokens.lock().await;
        if let Some(refresh) = self.stored().await {
            revoke(&refresh).await;
        }
        self.forget(None).await;
        held.access = None;
    }

    /// Where the refresh token is kept, if anywhere (see [`Status`]).
    async fn kept_in(&self) -> Option<&'static str> {
        let (file, keyring) = (self.file.clone(), self.keyring);
        tokio::task::spawn_blocking(move || {
            let in_keyring = keyring
                && keyring::Entry::new(KEYRING.0, KEYRING.1)
                    .and_then(|e| e.get_password())
                    .is_ok_and(|t| !t.trim().is_empty());
            if in_keyring {
                Some("keychain")
            } else {
                std::fs::read_to_string(&file).ok().filter(|t| !t.trim().is_empty()).map(|_| "file")
            }
        })
        .await
        .ok()
        .flatten()
    }

    /// The refresh token, from where it's kept.
    async fn stored(&self) -> Option<String> {
        let (file, keyring) = (self.file.clone(), self.keyring);
        tokio::task::spawn_blocking(move || stored_in(&file, keyring)).await.ok().flatten()
    }

    /// Keep the refresh token: in the credential store, else in a file only this user can read;
    /// never in both, so an old one can't come back from the other.
    async fn keep(&self, refresh: String) -> Result<(), String> {
        let (file, keyring) = (self.file.clone(), self.keyring);
        tokio::task::spawn_blocking(move || {
            if keyring {
                let entry = keyring::Entry::new(KEYRING.0, KEYRING.1);
                if entry.as_ref().is_ok_and(|e| e.set_password(&refresh).is_ok()) {
                    let _ = std::fs::remove_file(&file);
                    return Ok(());
                }
                if let Ok(entry) = entry {
                    let _ = entry.delete_credential();
                }
            }
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir).map_err(|e| format!("couldn't keep the sign-in: {e}"))?;
            }
            write_private(&file, &refresh).map_err(|e| format!("couldn't keep the sign-in: {e}"))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Forget the kept refresh token; with `only`, only if it's still that one.
    async fn forget(&self, only: Option<String>) {
        let (file, keyring) = (self.file.clone(), self.keyring);
        let _ = tokio::task::spawn_blocking(move || {
            if only.is_some() && stored_in(&file, keyring) != only {
                return;
            }
            if keyring && let Ok(entry) = keyring::Entry::new(KEYRING.0, KEYRING.1) {
                let _ = entry.delete_credential();
            }
            let _ = std::fs::remove_file(&file);
        })
        .await;
    }
}

/// The refresh token in the credential store (if it's used), else in the fallback file.
fn stored_in(file: &std::path::Path, keyring: bool) -> Option<String> {
    let from_keyring =
        if keyring { keyring::Entry::new(KEYRING.0, KEYRING.1).and_then(|e| e.get_password()).ok() } else { None };
    let found = from_keyring.or_else(|| std::fs::read_to_string(file).ok())?;
    Some(found.trim().to_string()).filter(|t| !t.is_empty())
}

async fn revoke(token: &str) {
    let _ = client().post(REVOKE).form(&[("token", token)]).send().await;
}

/// A Google token answer, or why there isn't one. Google answers `invalid_grant` when the sign-in
/// has been withdrawn or has expired.
async fn read_tokens(response: reqwest::Response) -> Result<TokenResponse, Problem> {
    let ok = response.status().is_success();
    let text = response.text().await.map_err(|e| Problem::Other(e.to_string()))?;
    if ok {
        return serde_json::from_str(&text).map_err(|e| Problem::Other(format!("Google's answer can't be read: {e}")));
    }
    Err(match serde_json::from_str::<TokenError>(&text) {
        Ok(e) if e.error == "invalid_grant" => {
            Problem::SignIn("Google no longer accepts this sign-in: connect again".into())
        }
        Ok(e) => Problem::Other(format!("Google refused: {}", e.error_description.unwrap_or(e.error))),
        Err(_) => Problem::Other(format!("Google refused: {}", text.chars().take(200).collect::<String>())),
    })
}

/// 43 random characters (32 bytes), for the PKCE verifier and the state.
fn random_text() -> String {
    let bytes: [u8; 32] = rand::rng().random();
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Wait for the browser's visit with Google's answer: the code, if `state` matches. Every other
/// visit (a browser asking for an icon, another program, a page probing ports, one that says
/// nothing) is answered or dropped, and the wait goes on.
async fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String, String> {
    // Each visit is looked at on its own, so ones that never say what they want (a program on this
    // computer holding connections open) can't keep Google's answer waiting.
    let (found, mut answer) = tokio::sync::mpsc::channel::<Result<String, String>>(1);
    loop {
        tokio::select! {
            result = answer.recv() => return result.unwrap_or_else(|| Err("the sign-in stopped".into())),
            visit = listener.accept() => {
                let (stream, _) = visit.map_err(|e| e.to_string())?;
                tokio::spawn(visit_once(stream, state.to_string(), found.clone()));
            }
        }
    }
}

/// One visit to the listener: Google's answer (with this sign-in's `state`) is passed on; any
/// other visit gets "Nothing here".
async fn visit_once(mut stream: TcpStream, state: String, found: tokio::sync::mpsc::Sender<Result<String, String>>) {
    let Ok(Some(target)) = tokio::time::timeout(VISIT_WAIT, request_target(&mut stream)).await else { return };
    let Ok(url) = reqwest::Url::parse(&format!("http://127.0.0.1{target}")) else { return };
    let query: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
    if url.path() != "/" || query.get("state") != Some(&state) {
        reply(&mut stream, "404 Not Found", "Nothing here.").await;
        return;
    }
    let result = match (query.get("code"), query.get("error").map(String::as_str)) {
        (Some(code), _) => Ok(code.clone()),
        (None, Some("access_denied")) => Err("Google sign-in was cancelled".to_string()),
        (None, Some(other)) => Err(format!("Google refused: {other}")),
        (None, None) => Err("Google's answer had no code".to_string()),
    };
    let message = match &result {
        Ok(_) => "Questodian is connected to Google Drive. You can close this tab.",
        Err(_) => "Questodian couldn't connect to Google Drive. Close this tab and try again from Questodian.",
    };
    reply(&mut stream, "200 OK", message).await;
    let _ = found.try_send(result);
}

/// The target of a visit's request line (`GET <target> HTTP/1.1`), read up to its end (a line may
/// come in pieces), at most 8 KB.
async fn request_target(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 1024];
    while !buffer.windows(2).any(|w| w == b"\r\n") {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 || buffer.len() + n > 8192 {
            return None;
        }
        buffer.extend_from_slice(&chunk[..n]);
    }
    let line = String::from_utf8_lossy(&buffer);
    line.lines().next()?.split_whitespace().nth(1).map(str::to_string)
}

async fn reply(stream: &mut TcpStream, status: &str, message: &str) {
    let page = format!(
        "<!doctype html><meta charset=utf-8><title>Questodian</title><body style=\"font:16px system-ui;padding:3em\"><p>{message}</p>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
}

/// Write a file only this user can read (on Unix; on Windows a user's settings folder already is).
fn write_private(path: &std::path::Path, text: &str) -> std::io::Result<()> {
    // Written beside it first and then put in its place, so a crash midway can't leave it empty,
    // and made readable by this user only from the start.
    let temporary = path.with_extension("token.new");
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let _ = std::fs::remove_file(&temporary);
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&temporary)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
    }
    #[cfg(not(unix))]
    {
        std::fs::write(&temporary, text)?;
    }
    std::fs::rename(&temporary, path)
}

/// Where the desktop app keeps its settings, and the sign-in when there's no credential store:
/// the system's settings folder and the app's identifier, as Tauri works it out
/// (`app_config_dir`), so `questodian serve` finds the same one. A development build (debug)
/// has its own, beside it.
pub fn config_dir() -> PathBuf {
    let home = std::env::home_dir().unwrap_or_default();
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home.join("AppData").join("Roaming"))
    } else if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support")
    } else {
        // Only an absolute one, as Tauri's `app_config_dir` (the `dirs` crate) takes it.
        let config = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|d| d.is_absolute());
        config.unwrap_or_else(|| home.join(".config"))
    };
    base.join(if cfg!(debug_assertions) { "app.questodian.desktop.development" } else { "app.questodian.desktop" })
}

/// An answer to the page: a status code and JSON.
pub struct Answer {
    pub status: u16,
    pub body: serde_json::Value,
}

/// The page's routes, after `/desktop/google`: `GET` whether this build can sign in, whether
/// it's signed in, and how a sign-in is going; `POST /connect` (`open` opens Google's page in the
/// browser; follow it with `GET`); `POST /cancel`; `GET /token` (an access token; `/token/fresh`
/// for a new one; 401 if it needs signing in again); `POST /disconnect`. `None` for anything else.
pub async fn answer(
    google: &Arc<Google>,
    method: &str,
    rest: &str,
    open: impl FnOnce(String) -> Result<(), String> + Send + 'static,
) -> Option<Answer> {
    let json = |status: u16, body: serde_json::Value| Some(Answer { status, body });
    match (method, rest) {
        ("GET", "") => {}
        ("POST", "/connect") => google.start_sign_in(open),
        ("POST", "/cancel") => google.cancel_sign_in(),
        ("GET", "/token" | "/token/fresh") => {
            return match google.access_token(rest.ends_with("/fresh")).await {
                Ok((token, expires_in)) => {
                    json(200, serde_json::json!({"access_token": token, "expires_in": expires_in}))
                }
                Err(Problem::SignIn(e)) => json(401, serde_json::json!({"detail": e})),
                Err(Problem::Other(e)) => json(502, serde_json::json!({"detail": e})),
            };
        }
        ("POST", "/disconnect") => google.sign_out().await,
        _ => return None,
    }
    json(200, serde_json::to_value(google.status().await).expect("the status serializes"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pkce_challenge_is_the_verifiers_sha256() {
        // BASE64URL(SHA256(verifier)) without padding, as worked out separately (Python's hashlib).
        let verifier = "dBjftJeZ4CVP-mJ92K9W6zaZmBMrSqtL5HKZ2l6jfZw";
        assert_eq!(
            URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
            "FYH1B09CiNRjHr8xoCSScGN3gOOLJYbVdShBydStWkA"
        );
        assert_eq!(random_text().len(), 43);
        assert_ne!(random_text(), random_text());
    }

    async fn visit(port: u16, parts: &[&[u8]]) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        for part in parts {
            s.write_all(part).await.unwrap();
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let mut out = String::new();
        let _ = s.read_to_string(&mut out).await;
        out
    }

    #[tokio::test]
    async fn only_the_answer_with_its_state_is_taken_whatever_else_visits() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(async move { wait_for_code(&listener, "right").await });
        // One that connects and says nothing doesn't hold the wait up past VISIT_WAIT.
        let idle = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(visit(port, &[b"GET /favicon.ico HTTP/1.1\r\n\r\n"]).await.starts_with("HTTP/1.1 404"));
        // Another page's answer is turned away, and the wait goes on.
        assert!(visit(port, &[b"GET /?state=wrong&code=evil HTTP/1.1\r\n\r\n"]).await.starts_with("HTTP/1.1 404"));
        // The real one, arriving in pieces.
        let page = visit(port, &[b"GET /?state=ri", b"ght&code=4/0Abc-d HTTP/1.1\r\n\r\n"]).await;
        assert!(page.contains("is connected"), "{page}");
        assert_eq!(waiting.await.unwrap(), Ok("4/0Abc-d".into()));
        drop(idle);
    }

    /// Many visits that never say anything don't keep Google's answer waiting: each is looked at
    /// on its own.
    #[tokio::test]
    async fn idle_visits_dont_hold_up_the_answer() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(async move { wait_for_code(&listener, "right").await });
        let mut idle = Vec::new();
        for _ in 0..20 {
            idle.push(TcpStream::connect(("127.0.0.1", port)).await.unwrap());
        }
        let started = std::time::Instant::now();
        let page = visit(port, &[b"GET /?state=right&code=c HTTP/1.1\r\n\r\n"]).await;
        assert!(page.contains("is connected"), "{page}");
        assert_eq!(waiting.await.unwrap(), Ok("c".into()));
        assert!(started.elapsed() < VISIT_WAIT, "answered at once, not after the idle ones");
    }

    /// The sign-in file is replaced whole and readable by this user only.
    #[test]
    fn the_sign_in_file_is_written_whole_and_private() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("google-sync.token");
        std::fs::write(&path, "old").unwrap();
        write_private(&path, "new").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "new");
        assert!(!path.with_extension("token.new").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }

    #[tokio::test]
    async fn a_refusal_ends_the_wait() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(async move { wait_for_code(&listener, "right").await });
        visit(port, &[b"GET /?state=right&error=access_denied HTTP/1.1\r\n\r\n"]).await;
        assert_eq!(waiting.await.unwrap(), Err("Google sign-in was cancelled".into()));
    }

    /// The desktop app and `questodian serve` share the kept sign-in: each sees the other's new
    /// one without restarting, and one whose old sign-in Google refused doesn't delete it.
    #[tokio::test]
    async fn a_sign_in_kept_by_the_other_app_is_seen_and_not_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let google = Google::file_only(dir.path().to_path_buf());
        let file = dir.path().join("google-sync.token");
        assert_eq!(google.stored().await, None);
        std::fs::write(&file, "new\n").unwrap(); // the other app signs in
        assert_eq!(google.stored().await.as_deref(), Some("new"));
        assert!(google.status().await.connected);
        google.forget(Some("old".into())).await; // this app's old one was refused
        assert_eq!(google.stored().await.as_deref(), Some("new"));
        google.forget(Some("new".into())).await;
        assert_eq!(google.stored().await, None);
    }
}
