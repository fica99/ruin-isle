# Профиль работы: Ruin Isle

Факты и правила этого проекта для скиллов `orchestrate`, `review-agent` и `github-create-pr`.
Читать вместе с `README.md` и `docs/decisions.md`.

## Scope, branches and PRs

- Repo: `fica99/ruin-isle`; default base: `main`.
- Branch naming: `<area>/<slug>`, for example `game/pause-menu`.
- PR creation: `gh pr create --base main`; titles are short and plain, in English.
- PRs stay drafts until the checks below pass. Merging needs the user's word.
- Early stage: no compatibility layer is required.
- The author's wishes go into `docs/wishes.md`, decisions into `docs/decisions.md`, every version shown to the author into `docs/history.md`, in their own words.

## Verification by changed surface

| Surface | Build / evidence |
| --- | --- |
| Game (`src/`, `public/`, `test/`, `tools/`) | `npm ci && npm test && npm run build`, then `uv run --no-project --with playwright python check.py`; frames looked at on desktop and phone size, no console errors |
| Speed | Frame time on this computer and on the user's Mac (Apple M1) |
| Docs only | Read the result. Runtime smoke not applicable |

Clean state: a fresh browser context. There is no sign-in. CI: `.github/workflows/pages.yml` runs the tests and the build on every game change in `main` and publishes `dist/` to https://fica99.github.io/ruin-isle/, with the two earlier games under `/demos/<name>/`. The repository is public: no private data in files or commits.

## Lanes and consent

- Concurrent lanes: 2. Live runs use the built `dist/`. Pick a free port for each.
- Needs the user's explicit word: merge, deploy, publication, any spending.
- Reports and evidence: `.local/` (ignored).

## Provider policy

- Counterpart for a Claude Code driver: `codex`, the newest Sol model this account offers, effort `high`. On 2026-12-16 that was `gpt-6.2-sol`.
