## Descrizione

<!-- Cosa cambia e perché -->

## Tipo di modifica

- [ ] bug fix
- [ ] nuova funzionalità
- [ ] documentazione
- [ ] refactoring / manutenzione

## Checklist

- [ ] `bash -n scripts/*.sh` passa
- [ ] `shellcheck scripts/*.sh` (se disponibile) senza nuovi errori
- [ ] `./bin/ai-devel-lab --help` funziona
- [ ] nessun segreto/valore hard-coded aggiunto (tutto in `.env`)
- [ ] `CHANGELOG.md` aggiornato (sezione Unreleased)
- [ ] documentazione aggiornata se cambia il comportamento
- [ ] compatibile Linux / macOS / Windows (Git Bash o WSL)
