# Rust template (Axum)

- `ci.yml`: fmt check, clippy `-D warnings`, `cargo test`, image build/push.
- `Dockerfile`: builder `rust:1-slim-bookworm` → runtime `debian:bookworm-slim` (adjust `app` binary).
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
