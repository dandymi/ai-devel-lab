# Cross-platform CLI template (Go, alternative: Rust + cargo-dist / goreleaser)

- `ci.yml`: test; Linux/macOS/Windows build matrix (amd64+arm64) with `CGO_ENABLED=0`;
  sha256 checksum per artifact; on `v*` tags publishes assets with `softprops/action-gh-release`.
- Adjust the `main` path (`.` = root package) and the output binary.
- `goreleaser` is the recommended alternative for Homebrew tap, Docker and changelog: just a job that invokes `goreleaser release --clean` with `GITHUB_TOKEN`.
- For a Python CLI: use `pyinstaller`/`shiv` and a matrix in `build` the same way.
