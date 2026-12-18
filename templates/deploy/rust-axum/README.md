# Template Rust (Axum)

- `ci.yml`: fmt check, clippy `-D warnings`, `cargo test`, build/push immagine.
- `Dockerfile`: builder `rust:1-slim-bookworm` → runtime `debian:bookworm-slim` (adegua binario `app`).
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
