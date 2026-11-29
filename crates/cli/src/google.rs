//! Signing in to Google for sync when the app is served by `questodian serve`: the same routes as
//! the desktop app's (`/desktop/google/…`, questodian-google), and the same sign-in (signing in
//! with one signs in the other).
//!
//! The server can be open to the network (`--host 0.0.0.0`, for players' devices), and these
//! routes hand out a Google access token, so they answer only a browser on this computer that
//! reached the app as `localhost` (not by a name another site could point at this computer), and
//! only the app's own page: anything else gets 403.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use questodian_google::Google;

/// The routes, with the sign-in kept as the desktop app keeps it
/// (`Google::new(questodian_google::config_dir())`).
pub fn routes(google: Google) -> Router {
    let google = Arc::new(google);
    Router::new().route("/desktop/google", any(root)).route("/desktop/google/{*rest}", any(rest)).with_state(google)
}

async fn root(
    state: State<Arc<Google>>,
    peer: ConnectInfo<SocketAddr>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    handle(state, peer, method, headers, String::new()).await
}

async fn rest(
    state: State<Arc<Google>>,
    peer: ConnectInfo<SocketAddr>,
    method: Method,
    headers: HeaderMap,
    Path(rest): Path<String>,
) -> Response {
    handle(state, peer, method, headers, format!("/{rest}")).await
}

async fn handle(
    State(google): State<Arc<Google>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    method: Method,
    headers: HeaderMap,
    rest: String,
) -> Response {
    if !from_this_computer(peer, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let open = |url: String| crate::open_browser(&url).map_err(|e| format!("couldn't open your browser: {e}"));
    match questodian_google::answer(&google, method.as_str(), &rest, open).await {
        Some(answer) => (
            StatusCode::from_u16(answer.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            [(header::CONTENT_TYPE, "application/json")],
            answer.body.to_string(),
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// A request from a browser on this computer, to `localhost` (or 127.0.0.1, [::1]), from the
/// app's own page if it says where it's from.
fn from_this_computer(peer: SocketAddr, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|v| v.to_str().ok());
    let Some(host) = text(header::HOST) else { return false };
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.chars().all(|c| c.is_ascii_digit()) => name,
        _ => host,
    };
    let local_name = matches!(name, "localhost" | "127.0.0.1" | "[::1]");
    let own_page = text(header::ORIGIN).is_none_or(|origin| origin == format!("http://{host}"));
    // An IPv4 browser reaching a server listening on IPv6 (`--host ::`) shows as ::ffff:127.0.0.1.
    peer.ip().to_canonical().is_loopback() && local_name && own_page
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(host: &str, origin: Option<&str>) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(header::HOST, host.parse().unwrap());
        if let Some(origin) = origin {
            h.insert(header::ORIGIN, origin.parse().unwrap());
        }
        h
    }

    #[test]
    fn only_this_computers_own_page_is_answered() {
        let here: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let elsewhere: SocketAddr = "192.168.1.20:50000".parse().unwrap();
        assert!(from_this_computer(here, &headers("localhost:8765", None)));
        assert!(from_this_computer(here, &headers("127.0.0.1:8765", Some("http://127.0.0.1:8765"))));
        assert!(from_this_computer("[::1]:5".parse().unwrap(), &headers("[::1]:8765", None)));
        // Another device on the network (the server open to players).
        assert!(!from_this_computer(elsewhere, &headers("localhost:8765", None)));
        assert!(!from_this_computer(here, &headers("192.168.1.5:8765", None)));
        // A site's name pointed at this computer (DNS rebinding), or another site's page.
        assert!(!from_this_computer(here, &headers("evil.example:8765", None)));
        assert!(!from_this_computer(here, &headers("localhost:8765", Some("https://evil.example"))));
        assert!(!from_this_computer(here, &headers("localhost:8765", Some("http://localhost:9999"))));
        assert!(!from_this_computer(here, &headers("localhost:8765", Some("null"))));
        assert!(!from_this_computer(here, &headers("localhost.:8765", None)));
        // No Host at all (HTTP/1.0).
        assert!(!from_this_computer(here, &HeaderMap::new()));
        // Port 80, and a browser on IPv4 reaching a server listening on IPv6.
        assert!(from_this_computer(here, &headers("localhost", Some("http://localhost"))));
        assert!(from_this_computer("[::ffff:127.0.0.1]:5".parse().unwrap(), &headers("localhost:8765", None)));
    }

    /// The routes served as `serve` serves them, with the caller's address passed on, asked over
    /// HTTP: from this computer by name, and under another name. The sign-in is kept only in a
    /// scratch folder, so a real one on this computer isn't read.
    #[tokio::test]
    async fn the_routes_answer_this_computer_only() {
        let dir = tempfile::tempdir().unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let service =
            routes(Google::file_only(dir.path().to_path_buf())).into_make_service_with_connect_info::<SocketAddr>();
        tokio::spawn(async move { axum::serve(listener, service).await });
        let ask = |path: &'static str, host: String| async move {
            use tokio::io::{AsyncReadExt, AsyncWriteExt};
            let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
            stream.write_all(request.as_bytes()).await.unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).await.unwrap();
            answer
        };
        let here = ask("/desktop/google", format!("localhost:{port}")).await;
        assert!(here.starts_with("HTTP/1.1 200"), "{here}");
        assert!(here.contains("\"connected\":false"), "{here}");
        let token = ask("/desktop/google/token", format!("localhost:{port}")).await;
        assert!(token.starts_with("HTTP/1.1 401"), "not signed in: {token}");
        assert!(ask("/desktop/google/nope", format!("localhost:{port}")).await.starts_with("HTTP/1.1 404"));
        let elsewhere = ask("/desktop/google/token", format!("evil.example:{port}")).await;
        assert!(elsewhere.starts_with("HTTP/1.1 403"), "{elsewhere}");
    }
}
