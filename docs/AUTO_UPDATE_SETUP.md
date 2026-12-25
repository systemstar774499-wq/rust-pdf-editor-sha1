# Setting up signed GitHub Releases updates

## 1. Generate and protect a signing key

Run this once on a trusted development machine. Keep the private key and password in a password manager or other protected storage. Do not commit the private key file.

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.tauri" | Out-Null
npm run tauri -- signer generate -w "$env:USERPROFILE\.tauri\rust-pdf-editor.key"
```

The command prints a public key and prompts for a key password. Copy the public key into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. Add two GitHub repository Actions secrets:

- `TAURI_SIGNING_PRIVATE_KEY`: the complete contents of the generated private key file.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password used during generation (it may be empty if a password was intentionally not set).

Do not put either secret into source files, workflow literals, release notes, or logs. The workflow uses GitHub's built-in `GITHUB_TOKEN`; no personal access token is needed.

## 2. Prepare a release

Update the same semantic version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`. Commit the changes and push a matching tag such as `v0.2.0`. The `Windows signed release` workflow checks the public key, private-key secret, and version match before it builds.

The workflow runs `npm ci`, frontend build, locked Cargo check/tests, and a signed Tauri build. `createUpdaterArtifacts` is enabled only for this workflow; the build fails if its private signing key is missing. The action uploads updater signatures and generates `latest.json` from the signed NSIS artifact, with `uploadPlainBinary` disabled. It creates a **draft** GitHub Release. Review that `latest.json` contains the expected NSIS URL and literal signature content, then publish the release manually. MSI remains available as a manual installer and has its own signature asset.

## 3. First release and local development

Install the first updater-enabled release manually on existing installations. Older builds cannot fetch updates because they do not include this updater integration.

Without a public key, the app still opens and works normally. Its manual update action reports that update signing is not configured, and startup does not make a request. Local `npm run tauri build` remains unsigned by the updater because `createUpdaterArtifacts` is false in the normal config. Only the release workflow passes `src-tauri/tauri.release.conf.json`, which enables artifact signing and therefore requires the private-key secrets.

## 4. Change the update endpoint

The configured endpoint is:

```text
https://github.com/systemstar774499-wq/rust-pdf-editor-sha1/releases/latest/download/latest.json
```

If the repository is renamed or moved, update the endpoint in `src-tauri/tauri.conf.json` before creating the next signed release. Keep the public key stable for existing clients. Rotating it requires a migration plan because clients trust the public key compiled into their installed version.

