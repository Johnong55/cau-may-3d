# Cầu Mây 3D

Cross-platform 3D arcade **sepak takraw** browser game built with TypeScript, Three.js, a pure deterministic simulation core, Bot AI, PWA offline support, and an authoritative Node.js multiplayer server.

## Workspace Layout

- `packages/sim` (`@caumay/sim`): Pure deterministic 60 Hz simulation, rules engine, ballistic physics, and Bot AI. Zero DOM, Three.js, or Node.js dependencies.
- `apps/client` (`@caumay/client`): Vite + Three.js renderer, input handling (PC + mobile landscape), spatial audio, PWA, and UI overlays.
- `apps/server` (`@caumay/server`): Authoritative Node.js + WebSocket (`ws`) server running `@caumay/sim` for online rooms & matchmaking.
- `docs/architecture.md`: Detailed system architecture, coordinate system, AI layers, and netcode ADR.
- `docs/CHANGELOG.md`: Development journal / changelog of gameplay, camera, and bugfix updates.

## Controls (Target Design)

- **PC**: `WASD` / Arrow keys to move, Mouse cursor to aim, `Left Click` (hold for oscillating **Green-Zone** Power Kick) / release to kick, `Right Click` / `Shift` for Cushion Trap, `Space` to jump / net block, `E` to dive/save (required to defend Power Kicks), `V` to toggle High/Action camera POV, `Scroll Wheel` to zoom in Action POV, `M` to mute audio, `F3` for debug overlay.
- **Mobile (Landscape)**: Left virtual joystick, right Kick-Aim Skill Stick (`SET` down, hold for Green-Zone Power Kick), `TRAP` / `JUMP` / `DIVE` buttons (`44px+`).

## Getting Started

```bash
npm install
npm run build
```

### Run Locally

- **Client (Vite)**: `npm run dev` (opens `http://localhost:5173`)
- **Server (Node + ws)**: `npm run dev:server` (listens on `http://localhost:2567`, health endpoint at `/health`)
- **Online Multiplayer**: Click **`ONLINE`** in the top-left HUD to start **Quick Match**, **Create Room** (6-char invite code), or **Join Room** against your running server.
- **Docker Server**: `docker compose up --build` (exposes authoritative WebSocket server on port `2567` with `/health` check)

### Verification Commands

- `npm run build` — build `@caumay/sim`, `@caumay/client`, and `@caumay/server`
- `npm run typecheck` — strict TypeScript check across all workspaces
- `npm run lint` — ESLint + simulation isolation checks
- `npm test` — Vitest unit & server test suites
- `npm run benchmark:bots -- --suite --matches 1000` — headless Bot AI benchmark harness
- `npm run format:check` — Prettier formatting check

## Milestone Roadmap

- [x] **M0**: Repo, tooling, architecture, deterministic sim skeleton (`@caumay/sim`, client & server shells)
- [x] **M1**: Court, deterministic ball physics, `RulesEngine`, playable 1v1 placeholder capsules
- [x] **M2**: Stylized 3D characters, animation state machine, Two-Bone IK contact, camera, VFX, WebAudio
- [x] **M3**: 4-layer Bot AI, Easy–Pro difficulties, headless 1,000+ match benchmark harness
- [x] **M4**: Mobile touch controls, PWA offline support, adaptive performance scaling
- [x] **M5**: Authoritative online server, client prediction/reconciliation, ~100ms interpolation, rooms, Docker
- [ ] **M6**: Deterministic replay system, practice drills, customization, 3v3 tuning, vi/en polish
