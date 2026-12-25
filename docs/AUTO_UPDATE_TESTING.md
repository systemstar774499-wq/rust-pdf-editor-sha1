# Automatic update verification

## Automated checks

Run from the repository root:

```powershell
npm ci
npm run build
node --experimental-strip-types --test tests/updateProtection.test.mjs
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml --no-fail-fast
npm run tauri build
```

The signed GitHub workflow additionally builds with `src-tauri/tauri.release.conf.json`. That release build requires the configured real public key and GitHub signing secrets.

## Manual scenarios

| Scenario | Expected result |
| --- | --- |
| Start the app with an empty public key | The PDF editor opens normally. No background network check is made. Manual check explains that signing is not configured. |
| Manual check against a configured HTTPS endpoint with no newer release | The dialog reports that the current version is installed. |
| A signed newer release is available | The dialog shows current/new versions, release notes/date, and the download action. |
| Download a valid update | Progress and byte counts advance; completion asks for explicit install confirmation. |
| Click install while a PDF has unsaved changes | Installation is disabled and the dialog asks the user to save or discard changes. The Rust history state is checked again immediately before installation. |
| Save a changed PDF, then install | Installation remains blocked until the save promise finishes; after success the Rust history state is clean and installation can be confirmed. |
| Attempt to install while a clean PDF save is in progress | The save-operation guard disables installation until the save has completed. |
| Close a clean document while an update is downloaded | Installation remains blocked until document history cleanup and PDF close complete. |
| Cancel a close prompt for a changed document | The document remains open and dirty; installation stays blocked. |
| Discard changes and close the document | The close operation blocks installation until it completes; after close, installation can be confirmed. |
| Save/discard changes and install | The signed installer starts and restarts the application according to the Windows installer setting. |
| Network unavailable, invalid manifest, or wrong signature | A readable error is shown; no installation occurs and the current app remains usable. |
| Change only `version` in `latest.json` without rebuilding the artifact | With `requireSignedVersion: true`, the trusted version in the artifact signature must match; the altered announcement is rejected. |
| Close the update dialog after download | The downloaded update remains available from the header; it is not installed until confirmed. |
| Push a release tag with a missing secret, public key, or version mismatch | Workflow preflight fails before signed release assets are created. |

The plugin does not expose cancellation for a download already in progress. Test interruptions by disconnecting the network or stopping the process; the app must report the failed download and remain usable.

