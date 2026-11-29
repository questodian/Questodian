fn main() {
    // The desktop Google client's secret, for signing in to sync (src/google.rs): from the
    // environment (release builds: a GitHub Actions secret), else from a `.google-desktop-secret`
    // file at the top of the repository (git ignores it). Without it the app can't sign in.
    println!("cargo:rerun-if-env-changed=QUESTODIAN_GOOGLE_DESKTOP_SECRET");
    println!("cargo:rerun-if-changed=../.google-desktop-secret");
    let from_env = std::env::var("QUESTODIAN_GOOGLE_DESKTOP_SECRET").is_ok_and(|s| !s.trim().is_empty());
    if !from_env && let Ok(secret) = std::fs::read_to_string("../.google-desktop-secret") {
        println!("cargo:rustc-env=QUESTODIAN_GOOGLE_DESKTOP_SECRET={}", secret.trim());
    }
    tauri_build::build()
}
