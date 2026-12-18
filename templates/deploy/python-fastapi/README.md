# Template Python (FastAPI)

- `ci.yml`: setup Python 3.12 → ruff → pytest → build/push immagine.
- `Dockerfile`: `python:3.12-slim` + uvicorn (adegua modulo `app.main:app`).
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- Con `uv`/`pyproject.toml` sostituisci le righe pip con `uv sync` + `uv run pytest`.
