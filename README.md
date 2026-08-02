# ArcadeVerse

A premium offline arcade platform for Windows, built with Electron, HTML5 Canvas
and the Web Audio API. Thirty original games, 300 achievements, daily challenges,
an XP economy, cosmetics, leaderboards, seasonal events and a mod browser.

**Nothing is bundled but code.** Every sprite, particle, sound effect and music
track is generated at runtime — there is not a single image or audio asset in the
repository. The app icon is drawn by a script (`npm run icon`).

## Running it

```bash
npm install     # downloads Electron
npm start       # launch
npm run dev     # launch with DevTools and renderer logs in the terminal
```

## Packaging

```bash
npm run dist    # NSIS installer + portable .exe in dist/
npm run pack    # unpacked build only
```

Produces two ~78 MB files in `dist/`:

| File | What it is |
|---|---|
| `ArcadeVerse Setup 1.0.0.exe` | NSIS installer — choose the install directory, desktop shortcut |
| `ArcadeVerse 1.0.0.exe` | Portable — run it from anywhere, no install |

The builds are **not code-signed**, so Windows SmartScreen will warn on first
run (*More info → Run anyway*). Each release publishes `SHA256SUMS.txt` so a
download can be verified.

## Publishing

```powershell
pwsh tools/publish.ps1
```

One command: signs you in to GitHub if needed, creates the repository, pushes,
enables GitHub Pages for `website/`, and tags `v1.0.0` — which triggers the
release workflow that builds the Windows installer and attaches it to the
release. Pass `-RepoName`, `-Tag` or `-Visibility private` to change the
defaults.

Afterwards, every release is just:

```bash
git tag v1.1.0 && git push origin v1.1.0
```

### Website

`website/` is a static landing page deployed to GitHub Pages by
`.github/workflows/pages.yml`. It reads the latest release from the GitHub API
at runtime, so the download buttons, version, file sizes and download counts
update themselves with no rebuild.

## Web deployment (Railway)

`server/index.js` is a zero-dependency Node host that serves both halves of the
project from one process:

| Route | Serves |
|---|---|
| `/` | the landing page (`website/`) |
| `/play/` | **the arcade, playable in a browser** (`src/`) |
| `/healthz` | JSON healthcheck for the platform |

```bash
npm run serve            # http://localhost:3000
railway up --service arcadeverse   # deploy
```

The renderer degrades gracefully without the Electron preload bridge — saves go
to `localStorage`, captures download instead of writing to disk, and the mods
screen explains it needs the desktop app — so `src/` runs in a browser
unmodified. `nixpacks.toml` installs with `--omit=dev`, which skips the ~200 MB
Electron toolchain the server has no use for.

Live: <https://arcadeverse-production-529b.up.railway.app/>

## The games

| | | |
|---|---|---|
| Neon Serpent (snake) | Flap Rush | Maze Escape |
| Chomp Chase | Neon Breaker | Star Lancer |
| Belt Runner (asteroids) | Block Cascade | Frog Crossing |
| Volt Pong | Brick Crusher | Sky Hopper |
| Memory Match | Signal Sequence | Mine Grid |
| 2048 Fusion | Mole Mayhem | Colour Reflex |
| Neon Runner | Fruit Slice | Tank Battle |
| Dodge Storm | Zombie Survival | Tower Defense |
| Type Storm | Math Rush | Memory Path |
| Laser Dodge | Gravity Shift | Pixel Golf |

Each has between three and seven modes — 120+ distinct rule sets in total.

## Architecture

```
electron/
  main.js        main process: window, app:// protocol, IPC, save file, media
  preload.js     the entire renderer-facing API surface (contextBridge)
src/
  index.html     single page, strict CSP, no inline script
  css/           base · themes (10) · UI kit · screens · effects
  js/
    core/        bus, store, ticker, input, audio, background, fx, util
    data/        game registry, achievement catalogue, item catalogue
    systems/     progression, achievements, challenges, leaderboards,
                 rewards, runs
    engine/      game host, draw helpers, GIF encoder, recorder
    games/       one self-contained module per game
    screens/     one module per screen
    ui/          router, shared widgets, theme application
tools/
  make-icon.mjs  generates the app icon as a PNG with no dependencies
```

### Key design decisions

**One `requestAnimationFrame` loop.** `core/ticker.js` owns the only rAF callback
in the app. Input polling, the animated background, the active game, particles
and the FPS counter are all ordered subscribers on it. Adding a game does not add
a loop.

**Games are plain modules.** A game exports `config` and `create(api)`; the host
supplies a fixed logical canvas, scaled input, particles, audio, scoring, combo
tracking and the run/reward pipeline. Games never touch the save file, the DOM,
or the achievement system directly — they set scores and bump counters, and
`systems/runs.js` turns that into XP, coins, records, challenge progress and
achievements in one place.

**Security.** `contextIsolation` on, `nodeIntegration` off, a strict CSP, a
custom `app://` scheme so file paths can't escape `src/`, navigation and
`window.open` blocked, and a narrow preload API. Mods are data (a `mod.json`
manifest), never executed code.

**Determinism where it matters.** Daily challenges, daily puzzle modes, the spin
wheel and Brick Crusher's 100 campaign levels all derive from a seeded PRNG
(`mulberry32`), so they are identical for everyone on a given day without a
server.

## Save data

Progress is written to `%APPDATA%/ArcadeVerse/save.json` — atomically, with a
rolling `.bak`, debounced ~900 ms. Profile → Export/Import moves it between
machines.

## Notes and limits

- **Leaderboards are offline.** ArcadeVerse has no network code. "Global" and
  "Rivals" boards are a deterministic offline rival roster scaled to your own
  scores, and the UI says so. There is no online multiplayer or LAN play.
- **Mods are declarative.** A mod can supply theme variables, metadata and
  editor-format games. It cannot ship executable JavaScript — that would defeat
  the sandbox.
- **The game editor** builds simple block-logic games with a live preview and
  saves them to your profile; it is a toy builder, not a second engine.

## Controls

| Action | Default |
|---|---|
| Move | Arrows / WASD / left stick |
| Primary | Space / A |
| Secondary | K / Shift / X |
| Pause | Esc / Start |
| Restart · Hold | R |
| Screenshot | F2 |
| Record clip | F9 |
| Fullscreen | F11 |

Everything is rebindable in Settings → Controls, and controllers are detected
automatically.
