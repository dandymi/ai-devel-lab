# Template Electron (desktop)

- `ci.yml`: job `test` su Linux, poi `package` in matrice Linux/Windows/macOS con
  `electron-builder --publish never` e upload degli installer come artifact.
- Non produce un'immagine Docker: la distribuzione è per installer/artifact.
- Firma: su macOS/Windows imposta `CSC_LINK` e `CSC_KEY_PASSWORD` (e `APPLE_ID` per la notarization);
  senza certificati gli installer escono non firmati.
- Gitea Actions con runner solo Linux: le righe `windows-latest`/`macos-latest` girano solo se
  aggiungi runner su quelle piattaforme (nel lab, per ora, resta la matrice completa su GitHub).
- Sicurezza: imposta `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` nel `BrowserWindow`.
