# Automatic update architecture

## Components

- The React UI calls the official `@tauri-apps/plugin-updater` API. A startup check runs after a short delay, and the header has a manual **Check for updates** action.
- `src-tauri/src/lib.rs` registers the official updater plugin. The `updater_is_configured` command only reports whether a public key exists; it never exposes key material.
- `src-tauri/tauri.conf.json` contains the HTTPS GitHub Releases endpoint and the public signing key. The key is intentionally blank in this checkout, so update requests are disabled until the project owner configures signing.
- `src-tauri/tauri.release.conf.json` enables signed updater artifacts only for release builds. A normal local build does not require a private key.
- `.github/workflows/release.yml` runs on `v*` tags, verifies synchronized versions and signing configuration, builds/tests the app, then asks `tauri-apps/tauri-action` to create a draft Windows release with updater metadata.

## Trust and install flow

The updater manifest is fetched only over HTTPS. Tauri verifies each downloaded artifact against the configured public key before installation. `requireSignedVersion` is enabled so the app version in the manifest must also match the version bound into the artifact signature. The private key and its optional password belong in GitHub Actions secrets; they must never be committed or embedded in the app. The update dialog keeps download and installation separate: the user explicitly chooses to install after the download is complete. No update is installed automatically.

The dialog prevents installation while the open PDF has unsaved changes, a save is running, a mutation is pending, or the document is closing. The install handler also asks Rust for the document's dirty state immediately before installation and fails closed if that state cannot be read. The user can save or discard those changes and then reopen the downloaded update from the header. A failed check, download or signature verification is shown as an error and does not invoke installation.

The official plugin's JavaScript `download()` API has no abort signal. The UI therefore allows closing the dialog before download starts or after it finishes, and keeps the dialog open while a download is active. A network interruption is reported as a download error; a user-triggered mid-download cancellation is not currently available.

## Release format and bootstrap

The current workflow generates updater metadata for the NSIS installer (`updaterJsonPreferNsis: true`) and uploads the normal installer artifacts too. Publish the generated draft only after reviewing its assets and `latest.json`.

An already installed version that was built without the updater cannot update itself. The first signed release needs to be installed manually; later signed releases can update from it. Keep `tauri.conf.json`, `package.json` and `src-tauri/Cargo.toml` versions in sync and create a matching `v<version>` tag for each release.

