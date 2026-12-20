# Clawtzy

## Pokémon fan adaptation

This unofficial fan adaptation is based on [Claw Machine 3D](https://github.com/neciszhang/claw3d) by Necis, whose MIT license is preserved in `LICENSE`. All 1,025 species can be drawn. The [official Cobblemon 1.8.4F release](https://modrinth.com/mod/cobblemon/version/PdOzYHKU) supplies 905 species models. The [Cobblemon team's art repository](https://gitlab.com/cable-mc/cobblemon-assets) supplies Yveltal and Buzzwole. Community addons supply 52 more species, including Kyogre, Groudon, Dialga and Arceus. The other 66 species use the mod's Substitute doll. The Pokédex plays supported idle tracks and honors the system's reduced-motion setting.

Original assets and notices are preserved under `public/cobblemon/`. The [Cobblemon asset license](https://gitlab.com/cable-mc/cobblemon-assets/-/blob/master/LICENSE) applies to its release and art repository files. The [addon credits](public/cobblemon/addons/sources.json) list the creators, pinned releases, and separate Creative Commons licenses for assets in `public/cobblemon/addons/`. For a fresh catalogue extraction, run `python scripts/import_cobblemon.py`, or pass `--jar PATH` to reuse the pinned download.

A fully client-side 3D claw machine game built with **React 19 + Three.js + Rapier physics**. Aim with the joystick and minimap, drop the claw, and pray your grip holds — the toy can slip mid-carry just like a real arcade machine. Coins, toy collection, achievements, and progress all persist locally; no server required.

## Live Preview

[Play Clawtzy on GitHub Pages](https://eddiericobom.github.io/Clawtzy/)

## Gameplay

- **Insert a coin** (1 🪙 per grab), move the claw with the joystick / WASD / arrow keys, press **START**
- The three-prong claw slows against a stable grip. Each prize keeps its weight and collisions while it is carried.
- An off-center or crowded grip can lose individual prizes. Every Pokémon that drops into the chute counts.
- Two consecutive slips give the next grip stronger assistance.
- Wins pay back 1 🪙 and rarity-based ⭐ stars; check the album for collection and achievements

## Features

### Core experience
- Real rigid-body simulation (Rapier): toy collision, stacking, swinging, slipping
- Aim assist and minimap mark the likely target and distinguish centered and edge grabs
- Slip reasons surfaced to the player: off-center grab / moved too fast / weak grip
- Catch / slip / drop-in feedback: claw jolt & bite pause, camera shake & callouts, coin fly-in
- Fast failure recovery: accelerated recall on a miss, skip button, shortened coin animation on replays

### Content & progression (all localStorage, no backend)
- **1,025 Pokémon species** available in the draw
- **Pokédex** with search, capture counts, and a rotatable 3D viewer
- Capture goals, multi-grab reveals, and Pokédex backup export and import
- **9 achievements** (first catch, one-shot, 3-streak, lucky roll, no-minimap win…)
- Persistent coin wallet with **daily login bonus**, win rewards, and bankruptcy relief
- Local stats: attempts, wins, fastest time, recent rounds

### Controls & camera
- Virtual joystick (fixed or **follow-finger** mode), keyboard, left-handed layout
- Four-way camera snap + one-tap **front / side / top** presets
- Auto cinematic camera (coin close-up, carry follow) — can be disabled
- Precision slowdown near catchable toys (toggleable)
- Machine **shake** (once per game) to loosen stuck toys

### Extras
- **Photo mode**: hide the UI, frame your shot, export PNG
- **Share card**: canvas-rendered result card download
- Real-time top-down minimap, onboarding tutorial, zh/en i18n
- Auto-pause in background tabs; coin refund if the page closes mid-grab

### Performance
- Toys rendered via `instancedMesh` (per-instance color) — 4 draw calls for all toys
- Expensive shaders (aurora dome, raymarched nebula floor) render into small offscreen targets at reduced refresh rates
- Minimap second pass throttled to every 3rd frame and blitted from a cached texture
- Shadow map freezing when the scene is static, 4 lights total, quality tiers (High / Smooth)
- Vendor chunk splitting (three / rapier / react) for long-term caching

## Tech Stack

| Category | Technology | Version |
| --- | --- | --- |
| UI framework | React + React DOM | ^19.2 |
| 3D rendering | Three.js | ^0.185 |
| React 3D bindings | @react-three/fiber | ^9.7 |
| Physics | @react-three/rapier (Rapier) | ^2.2 |
| 3D helpers | @react-three/drei | ^10.7 |
| State | Zustand | ^5.0 |
| Build | Vite | ^5.4 |
| Types | TypeScript | ^5.6 |

## Getting Started

```bash
# Node.js >= 18
npm install
npm run dev        # dev server (LAN access enabled)
npm run typecheck  # tsc -b
npm run build      # production build to dist/
npm run preview    # preview the dist build
```

## Deployment

Pushing to `main` runs the checks and publishes to GitHub Pages. The workflow reads the URL path from Pages. A local production build uses `/Clawtzy/` by default.

The Pokédex is saved in each browser for the address where you play. To move your collection from localhost to GitHub Pages, export your backup from the local Pokédex and import it on the live site.

## Project Structure

```
src/
├── config/gameConfig.ts   # All tunables: physics, claw, grip/slip, toy types, timing, storage keys
├── store/
│   ├── gameStore.ts       # Zustand store: game state machine, wallet, progress, achievements
│   ├── refs.ts            # Per-frame hot data (claw position, phases) bypassing React state
│   └── persistence.ts     # localStorage helpers
├── game/                  # 3D scene: Machine, Claw, Toys (instanced), GrabController,
│                          # CameraRig, MinimapRenderer, Stage (shaders), AimAssist
├── ui/                    # HUD, joystick, modals, settings, album, photo bar
├── audio/soundManager.ts  # WebAudio synth SFX + music loop
├── i18n/                  # zh / en dictionaries
└── utils/                 # capability detection, share card renderer
```

## Tuning

Difficulty and feel are data-driven in `src/config/gameConfig.ts`:

- `GRIP` — slip probability model (base, eccentricity weight, swing hazard, pity threshold)
- `TOY_TYPES` — rarity table: spawn weight, scale, density, slip factor, star reward
- `TIMING` — every phase duration of the grab cycle
- `DIFFICULTY` — claw speed, sensor radius, toy layout per difficulty

## License

MIT
