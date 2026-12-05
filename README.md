<div align="center">

<img src="web/public/icon.svg" width="112" alt="">

# ✨ Glimmerfall

**English** · [Русский](README.ru.md)

**Gather the glow** — an endless match-3 where one lucky move lights up the whole board.

# [▶️ PLAY — games.vslav.dev/glimmerfall](https://games.vslav.dev/glimmerfall/)

Right in your browser · no sign-up · works offline · in Russian for now

</div>

---

Swap two pieces and off it goes: a line clips a bomb, the bomb wakes a rainbow, ice cracks, crates burst into splinters, and the game runs out of ways to cheer. “Just one more level” — and suddenly it's your hundredth.

- 💥 **Explosive combos** — lines, bombs and rainbows that you can cross with each other.
- ♾️ **Levels never end** — boards of every shape: heart, donut, cave, hourglass…
- 🧊 **New twists along the way** — ice, crates, chains, and pearls to bring down to the bottom.
- 🌠 **Boosters** — a falling star, a meteor and a supernova for when the board fights back.
- 🎯 **Difficulty that fits you** — the game adapts, and you can always make it easier or harder.
- 🏆 **Plenty to chase** — milestones, achievements, a board atlas and a 30-day leaderboard.

📱 Tip: add it to your home screen and it opens like a regular app.

---

## 🛠 Under the hood

TypeScript · PixiJS · Vite · Capacitor (Android, iOS) · Go + SQLite

| Folder | Contents |
|---|---|
| `web/` | the game |
| `server/` | leaderboard and telemetry |
| `deploy/` | server rollout scripts |
| `plans/` | design docs and decision history (in Russian) |

Run locally (Node 24):

```bash
cd web && npm ci && npm start
```

Checks:

```bash
cd web && npm run typecheck && npm run lint && npm test
```

```bash
cd server && go vet ./... && go test ./...
```

Push to `release`, and GitHub Actions checks and ships the new version on its own.
