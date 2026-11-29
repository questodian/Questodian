//! Signing in to Google for sync, the way Google's guide for desktop apps says (RFC 8252): the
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
//! The desktop client's secret is added when building (`QUESTODIAN_GOOGLE_DESKTOP_SECRET`, or a
//! `.google-desktop-secret` file: see build.rs). Google says a desktop app's secret can't be kept
//! secret, and doesn't rely on it; it's only kept out of the repository. A build without it
//! can't sign in.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rand::RngExt;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// Questodian's OAuth client for desktop apps (public, like the web version's).
pub const CLIENT_ID: &str = "177586812233-itich281g87nnqhk7fp6oihfk2uevrd6.apps.googleusercontent.com";
const SECRET: Option<&str> = option_env!("QUESTODIAN_GOOGLE_DESKTOP_SECRET");
const SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const AUTHORIZE: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
/// How long the listener waits for you to finish in the browser.
const SIGN_IN_WAIT: Duration = Duration::from_secs(5 * 60);
/// Where the refresh token is kept in the credential store.
const KEYRING: (&str, &str) = ("Questodian", "google-sync");

/// Whether this build can sign in at all (it was built with the client secret).
pub fn available() -> bool {
    SECRET.is_some_and(|s| !s.is_empty())
}

/// The signed-in state: the refresh token's home, and the current access token.
pub struct Google {
    /// The fallback file, in the app's settings folder.
    file: PathBuf,
    access: Mutex<Option<(String, Instant)>>,
    /// One sign-in at a time.
    signing_in: tokio::sync::Mutex<()>,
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
        Google { file: config_dir.join("google-sync.token"), access: Mutex::new(None), signing_in: Default::default() }
    }

    pub fn connected(&self) -> bool {
        self.refresh_token().is_some()
    }

    /// Sign in through the browser: opens Google's page with `open`, waits for the answer, and
    /// keeps the refresh token.
    pub async fn sign_in(&self, open: impl FnOnce(String) -> Result<(), String>) -> Result<(), String> {
        let _one = self.signing_in.try_lock().map_err(|_| "already signing in: finish in your browser".to_string())?;
        let secret = SECRET.filter(|s| !s.is_empty()).ok_or("this build of Questodian can't sign in to Google")?;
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

        let code = tokio::time::timeout(SIGN_IN_WAIT, wait_for_code(&listener, &state))
            .await
            .map_err(|_| "no answer from Google in 5 minutes: try again".to_string())??;
        let response = reqwest::Client::new()
            .post(TOKEN)
            .form(&[
                ("client_id", CLIENT_ID),
                ("client_secret", secret),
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
            return Err("Questodian wasn't allowed its Drive folder: tick the box when Google asks".into());
        }
        let refresh = tokens.refresh_token.ok_or("Google gave no lasting sign-in: try again")?;
        self.keep(&refresh)?;
        *self.access.lock().expect("not poisoned") =
            Some((tokens.access_token, Instant::now() + Duration::from_secs(tokens.expires_in)));
        Ok(())
    }

    /// An access token, a new one if the last has (nearly) run out.
    pub async fn access_token(&self) -> Result<(String, u64), Problem> {
        if let Some((token, until)) = self.access.lock().expect("not poisoned").clone()
            && let Some(left) = until.checked_duration_since(Instant::now()).filter(|l| *l > Duration::from_secs(120))
        {
            return Ok((token, left.as_secs()));
        }
        let refresh = self.refresh_token().ok_or_else(|| Problem::SignIn("not signed in to Google".into()))?;
        let secret = SECRET.unwrap_or("");
        let response = reqwest::Client::new()
            .post(TOKEN)
            .form(&[
                ("client_id", CLIENT_ID),
                ("client_secret", secret),
                ("refresh_token", &refresh),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .map_err(|e| Problem::Other(format!("couldn't reach Google: {e}")))?;
        let tokens = read_tokens(response).await?;
        *self.access.lock().expect("not poisoned") =
            Some((tokens.access_token.clone(), Instant::now() + Duration::from_secs(tokens.expires_in)));
        Ok((tokens.access_token, tokens.expires_in))
    }

    /// Sign out: Google withdraws the tokens (if it can be reached), and they're forgotten here.
    pub async fn sign_out(&self) {
        if let Some(refresh) = self.refresh_token() {
            let _ = reqwest::Client::new().post(REVOKE).form(&[("token", refresh.as_str())]).send().await;
        }
        self.forget();
    }

    fn forget(&self) {
        *self.access.lock().expect("not poisoned") = None;
        if let Ok(entry) = keyring::Entry::new(KEYRING.0, KEYRING.1) {
            let _ = entry.delete_credential();
        }
        let _ = std::fs::remove_file(&self.file);
    }

    fn refresh_token(&self) -> Option<String> {
        let from_keyring = keyring::Entry::new(KEYRING.0, KEYRING.1).and_then(|e| e.get_password()).ok();
        from_keyring
            .or_else(|| std::fs::read_to_string(&self.file).ok())
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
    }

    /// Keep the refresh token: in the credential store, else in a file only this user can read.
    fn keep(&self, refresh: &str) -> Result<(), String> {
        let in_keyring = keyring::Entry::new(KEYRING.0, KEYRING.1).and_then(|e| e.set_password(refresh));
        if in_keyring.is_ok() {
            let _ = std::fs::remove_file(&self.file);
            return Ok(());
        }
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| format!("couldn't keep the sign-in: {e}"))?;
        }
        write_private(&self.file, refresh).map_err(|e| format!("couldn't keep the sign-in: {e}"))
    }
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

/// Wait for the browser's visit with Google's answer: the code, if `state` matches. Other visits
/// (a browser asking for an icon, say) are answered and ignored.
async fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String, String> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(|e| e.to_string())?;
        let mut buffer = vec![0u8; 8192];
        let n = stream.read(&mut buffer).await.unwrap_or(0);
        let request = String::from_utf8_lossy(&buffer[..n]);
        let target = request.split_whitespace().nth(1).unwrap_or("");
        let Ok(url) = reqwest::Url::parse(&format!("http://127.0.0.1{target}")) else { continue };
        let query: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        if url.path() != "/" || !query.contains_key("state") {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
            continue;
        }
        let result = if query.get("state").map(String::as_str) != Some(state) {
            Err("the answer didn't match this sign-in: try again".to_string())
        } else if let Some(code) = query.get("code") {
            Ok(code.clone())
        } else {
            Err(match query.get("error").map(String::as_str) {
                Some("access_denied") => "Google sign-in was cancelled".to_string(),
                Some(other) => format!("Google refused: {other}"),
                None => "Google's answer had no code".to_string(),
            })
        };
        let message = match &result {
            Ok(_) => "Questodian is connected to Google Drive. You can close this tab.",
            Err(_) => "Questodian couldn't connect to Google Drive. Close this tab and try again from Questodian.",
        };
        let page = format!(
            "<!doctype html><meta charset=utf-8><title>Questodian</title><body style=\"font:16px system-ui;padding:3em\"><p>{message}</p>"
        );
        let reply = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
            page.len()
        );
        let _ = stream.write_all(reply.as_bytes()).await;
        return result;
    }
}

/// Write a file only this user can read (on Unix; on Windows a user's settings folder already is).
fn write_private(path: &std::path::Path, text: &str) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut file = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
        file.write_all(text.as_bytes())
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, text)
    }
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

    #[tokio::test]
    async fn the_answer_is_taken_only_with_its_state() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let visit = |path: &'static str| async move {
            let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            s.write_all(format!("GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes()).await.unwrap();
            let mut out = String::new();
            let _ = s.read_to_string(&mut out).await;
            out
        };
        let waiting = tokio::spawn(async move { wait_for_code(&listener, "right").await });
        assert!(visit("/favicon.ico").await.starts_with("HTTP/1.1 404"));
        assert!(visit("/?state=right&code=abc").await.contains("is connected"));
        assert_eq!(waiting.await.unwrap(), Ok("abc".into()));

        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(async move { wait_for_code(&listener, "right").await });
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        s.write_all(b"GET /?state=wrong&code=abc HTTP/1.1\r\n\r\n").await.unwrap();
        assert!(waiting.await.unwrap().is_err(), "another page's answer is refused");
    }
}
