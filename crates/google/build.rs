fn main() {
    // The desktop Google client's secret, for signing in to sync (src/lib.rs): from the
    // environment (release builds: a GitHub Actions secret), else from a `.google-desktop-secret`
    // file at the top of the repository (git ignores it), or of the main checkout when building in
    // a git worktree. Without it the app builds and runs, but can't sign in.
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-env-changed=QUESTODIAN_GOOGLE_DESKTOP_SECRET");
    let from_env = std::env::var("QUESTODIAN_GOOGLE_DESKTOP_SECRET").ok().map(|s| s.trim().to_string());
    let secret = from_env.filter(|s| !s.is_empty()).or_else(|| {
        let top = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut places = vec![top];
        // A worktree's shared .git folder is in the main checkout.
        if let Ok(out) = std::process::Command::new("git").args(["rev-parse", "--git-common-dir"]).output()
            && let Some(common) = String::from_utf8(out.stdout).ok().map(|s| std::path::PathBuf::from(s.trim()))
            && let Some(main) = common.parent()
        {
            places.push(main.to_path_buf());
        }
        places.iter().find_map(|dir| {
            // Watched only if it's there (a missing one would rebuild every time). `make` passes
            // the file's contents in the environment, so adding it is noticed that way.
            let path = dir.join(".google-desktop-secret");
            if path.exists() {
                println!("cargo:rerun-if-changed={}", path.display());
            }
            std::fs::read_to_string(path).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
        })
    });
    if let Some(secret) = secret {
        println!("cargo:rustc-env=QUESTODIAN_GOOGLE_DESKTOP_SECRET={secret}");
    }
}
