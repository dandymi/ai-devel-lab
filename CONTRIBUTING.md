# Contributing a ai-devel-lab

Grazie per l'interesse.

## Come proporre una modifica

1. Apri una issue (bug o feature) usando i template in `.github/ISSUE_TEMPLATE/`.
2. Crea un branch: `git checkout -b feat/nome-feature` oppure `fix/nome-bug`.
3. Mantieni le modifiche coerenti con i principi del progetto:
   - nulla hard-coded: tutto in `.env` (vedi `config/config.example.env`);
   - bash 3.2 compatibile (macOS), Linux e Git Bash/WSL;
   - niente segreti nel repo.
4. Verifica in locale:

   ```bash
   bash -n scripts/*.sh
   shellcheck scripts/*.sh        # se installato
   ./bin/ai-devel-lab --help
   python3 -m json.tool config/lab-state.json
   ```
5. Aggiorna `CHANGELOG.md` (sezione Unreleased) e la documentazione in `docs/` se cambia il comportamento.
6. Apri una Pull Request compilando il template.

## Stile

- Commit in formato Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`…).
- Italiano o inglese vanno bene; mantieni lingua coerente nel file toccato.
- Un commit = una modifica logica.

## Licenza

Contribuendo accetti che il tuo contributo sia distribuito con licenza MIT (vedi `LICENSE`).
