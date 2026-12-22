# Python template (FastAPI)

- `ci.yml`: set up Python 3.12 → ruff → pytest → image build/push.
- `Dockerfile`: `python:3.12-slim` + uvicorn (adjust module `app.main:app`).
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- With `uv`/`pyproject.toml` replace the pip lines with `uv sync` + `uv run pytest`.
