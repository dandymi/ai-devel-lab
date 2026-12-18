# Template progetto AI harness (agenti/tool/evals)

- `ci.yml`: Python 3.12, ruff, pytest; smoke eval se esiste `scripts/eval_smoke.py`
  con `LLM_BASE_URL`/`LLM_API_KEY` dai secrets; build/push immagine.
- `Dockerfile`: `python:3.12-slim`, entrypoint `python -m harness`, modello via `LLM_BASE_URL`.
- Nel lab: `LLM_BASE_URL=http://litellm:3050/v1` (rete `agents`/`devel`) — la chiave virtuale
  LiteLLM sta nei segreti del repo, non dell'immagine.
- Test: separa unit test deterministici (pytest, mock del client LLM) dagli eval con chiamate reali
  (run etichettato, es. `scripts/eval_smoke.py`), così la CI non dipende dai provider.
- Eval più estesi: job schedulato (cron) o dispatch manuale, con soglie di qualità nel report.
