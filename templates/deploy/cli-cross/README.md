# Template CLI multipiattaforma (Go, alternativa: Rust + cargo-dist / goreleaser)

- `ci.yml`: test; matrice di build Linux/macOS/Windows (amd64+arm64) con `CGO_ENABLED=0`;
  checksum sha256 per artefatto; su tag `v*` pubblica gli asset con `softprops/action-gh-release`.
- Adatta il path del `main` (`.` = pacchetto radice) e il binario di output.
- `goreleaser` è l'alternativa consigliata per Homebrew tap, Docker e changelog: basta un job che invochi `goreleaser release --clean` con `GITHUB_TOKEN`.
- Per una CLI in Python: usa `pyinstaller`/`shiv` e una matrice in `build` allo stesso modo.
