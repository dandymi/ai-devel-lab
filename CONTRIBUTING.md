# Contributing to devera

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
   ./bin/devera --help
   python3 -m json.tool config/lab-state.json
   ```
5. Update `CHANGELOG.md` (Unreleased section) and the documentation in `docs/` if behavior changes.
6. Open a Pull Request filling in the template.

## v2 monorepo (TypeScript)

The v2 code lives in `packages/*` and `apps/*`; the single gate before committing is:

```bash
pnpm install --frozen-lockfile
pnpm check          # build + tests + typecheck + lint
```

Layer rules (where logic belongs), dependency pinning and test layout are documented in
`docs/DEVELOPMENT.md`; the boundaries are enforced by `packages/core/test/boundaries.test.ts`.

## Style

- Commits in Conventional Commits format (`feat:`, `fix:`, `docs:`, `chore:`…).
- English is the project language for documentation, code, comments and commit messages; keep
  legacy files consistent within the file you touch.
- One commit = one logical change.

## License

By contributing you agree that your contribution will be distributed under the MIT license (see `LICENSE`).
