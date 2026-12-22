# Electron template (desktop)

- `ci.yml`: `test` job on Linux, then `package` in a Linux/Windows/macOS matrix with
  `electron-builder --publish never` and upload of installers as artifacts.
- Does not produce a Docker image: distribution is via installer/artifact.
- Signing: on macOS/Windows set `CSC_LINK` and `CSC_KEY_PASSWORD` (and `APPLE_ID` for notarization);
  without certificates the installers come out unsigned.
- Gitea Actions with Linux-only runners: the `windows-latest`/`macos-latest` lines run only if
  you add runners on those platforms (in the lab, for now, the full matrix stays on GitHub).
- Security: set `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` in the `BrowserWindow`.
