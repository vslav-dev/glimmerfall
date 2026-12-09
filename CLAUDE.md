# Glimmerfall — project instructions

## Version bumps

Overrides the global rule's level choice. Major is the game's generation: 0 now, 1 at release, never 2 — a second major would be a separate game.

- **Patch** — the default for every commit: fixes, tweaks, polish, small features.
- **Minor** — only for substantial changes: a breaking change (save format, level generation, scoring) or a big new feature.
- **Major** — never touched.

## Commits

Commit and push every finished change on `release` without asking, even though a push there deploys the game. Skip it only when told not to commit or push.
