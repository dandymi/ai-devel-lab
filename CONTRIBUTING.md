# Contributing to ai-devel-lab

Thanks for your interest.

## How to propose a change

1. Open an issue (bug or feature) using the templates in `.github/ISSUE_TEMPLATE/`.
2. Create a branch: `git checkout -b feat/feature-name` or `fix/bug-name`.
3. Keep changes consistent with the project's principles:
   - nothing hard-coded: everything in `.env` (see `config/config.example.env`);
   - bash 3.2 compatible (macOS), Linux and Git Bash/WSL;
   - no secrets in the repo.
4. Verify locally:

   ```bash
   bash -n scripts/*.sh
   shellcheck scripts/*.sh        # if installed
   ./bin/ai-devel-lab --help
   python3 -m json.tool config/lab-state.json
   ```
5. Update `CHANGELOG.md` (Unreleased section) and the documentation in `docs/` if behavior changes.
6. Open a Pull Request filling in the template.

## Style

- Commits in Conventional Commits format (`feat:`, `fix:`, `docs:`, `chore:`…).
- Italian or English are both fine; keep the language consistent within the file you touch.
- One commit = one logical change.

## License

By contributing you agree that your contribution will be distributed under the MIT license (see `LICENSE`).
