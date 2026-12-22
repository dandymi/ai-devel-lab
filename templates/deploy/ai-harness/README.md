# AI harness project template (agents/tools/evals)

- `ci.yml`: Python 3.12, ruff, pytest; smoke eval if `scripts/eval_smoke.py` exists
  with `LLM_BASE_URL`/`LLM_API_KEY` from secrets; image build/push.
- `Dockerfile`: `python:3.12-slim`, entrypoint `python -m harness`, model via `LLM_BASE_URL`.
- In the lab: `LLM_BASE_URL=http://litellm:3050/v1` (`agents`/`devel` network) — the LiteLLM
  virtual key lives in the repo secrets, not in the image.
- Tests: keep deterministic unit tests (pytest, LLM client mock) separate from evals with real calls
  (labeled run, e.g. `scripts/eval_smoke.py`), so CI does not depend on providers.
- Larger evals: scheduled job (cron) or manual dispatch, with quality thresholds in the report.
