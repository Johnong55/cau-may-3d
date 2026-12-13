# Cầu Mây 3D — Architecture

## 1. Monorepo Boundaries & Guardrails

The project uses npm workspaces split into three packages:

1. `packages/sim` (`@caumay/sim`)
   - Pure TypeScript compiled with `lib: ["ES2022"]` (no `DOM`).
   - ESLint enforces zero imports of `three`, `howler`, `ws`, or `node:*`, zero browser globals (`window`, `document`, `performance`), and bans `Math.random()` in favor of `SeededRng`.
   - Runs identically in the browser main thread (offline/local prediction), browser Web Workers, headless Node.js benchmarks, and the authoritative multiplayer server.
2. `apps/client` (`@caumay/client`)
   - Consumes `@caumay/sim` state snapshots and events to render interpolated 3D visuals with Three.js, drive animations/IK, play WebAudio, and collect normalized `PlayerInput` frames from keyboard/mouse, touch, or gamepad.
3. `apps/server` (`@caumay/server`)
   - Runs `@caumay/sim` authoritatively at 60 Hz per room, validates/rate-limits client `PlayerInput` frames, applies bounded lag compensation, and broadcasts compact snapshots over WebSockets (`ws`).

## 2. Coordinate System & Court Standard

Right-handed Y-up coordinate system (1 unit = 1 meter, matching Three.js 1:1):

- **X-axis (Width)**: `[-3.05, +3.05]` m (`6.10` m total court width).
- **Y-axis (Height)**: Ground at `0.0` m; net bottom at `0.82` m; net top at `1.52` m (configurable alt `1.42` m).
- **Z-axis (Length)**: `[-6.70, +6.70]` m (`13.40` m total court length). Centre line and net plane sit at `Z = 0`.
  - **Team A (Near)**: `Z ∈ (0, +6.70]`
  - **Team B (Far)**: `Z ∈ [-6.70, 0)`
- **Service Circles**: Radius `0.30` m centered at `(0, 0, ±4.25)` m (`2.45` m from baselines).
- **Feeder Quarter Circles**: Radius `0.90` m at `(±3.05, 0, 0)` on each team's half.

## 3. Fixed-Timestep Loop & Render Interpolation

- `packages/sim` advances strictly in `fixedDt = 1 / 60` s (`60 Hz`) steps via `stepSimulation(prevState, inputs, config) -> { state, events }`.
- `SeededRng` (Mulberry32) state is stored directly inside `SimState.rngState` so any serialized state or replay seed reproduces bit-identical trajectories (`hashSimState`).
- The client accumulates `requestAnimationFrame` delta time (clamped to `0.1` s max to prevent spiral of death), steps the simulation 0..N times, and renders interpolated transforms at `alpha = accumulator / fixedDt` for smooth visuals on 60/120/144 Hz displays.

## 4. Ball Physics Rationale (Custom Deterministic vs Rapier WASM)

Sepak takraw simulates a single rattan ball interacting with analytic court planes, net tape/mesh/posts, and player hit volumes. Choosing custom analytic + discrete 60 Hz physics in `packages/sim` over Rapier WASM guarantees:

- Zero cross-platform floating-point/WASM memory divergence between browser and Node.js.
- Instant JSON/binary serialization of `SimState` without marshalling WASM heap snapshots.
- High-throughput headless simulation (thousands of bot-vs-bot matches in seconds for M3 tuning).

## 5. Bot AI Architecture (Planned M3)

Bots operate exclusively through the same `PlayerInput` interface as human players (no teleporting or reading hidden intent):

1. **Perception**: Reaction delay queue + Gaussian ball estimate noise scaled by difficulty.
2. **Prediction**: Analytic trajectory rollout including air drag, Magnus, and net collision to find intercept point/time and real reachability.
3. **Decision**: Role-aware utility evaluator (`tekong`, `feeder`, `striker`), `"mine"` call coordination, set vs direct attack, and target selection away from blockers.
4. **Action**: Smooth steering (arrive + teammate separation), apex-timed jump/spike triggers, and human-like charge/timing variance.

## 6. Netcode ADR (M5 Implemented)

**Decision**: Authoritative Node.js + `ws` server with client-side local prediction/reconciliation (`ClientNetReconciler`), ~100 ms remote player interpolation buffer, and bounded lag compensation (`<= 150 ms` / 9 server ticks at 60 Hz) on ball contact resolution.

**Implemented Guarantees**:

- **Wire Protocol** (`packages/sim/src/net/protocol.ts`): Typed `quick_match`, `create_room`, `join_room`, `reconnect`, `input`, `ping`, and `leave_room` client messages; `hello`, `room_joined`, `snapshot` (20 Hz + immediate impact broadcasts), `pong`, and `error` server messages.
- **Validation & Rate-Limiting** (`apps/server/src/inputValidation.ts`): Enforces monotonic input sequence numbers (`seq > lastAcceptedSeq`), clamps movement/aim/charge ranges, and bounds client input rates via a sliding 1-second window (`maxInputsPerSecond = 90`).
- **Room Management & Reconnect** (`apps/server/src/roomManager.ts`, `apps/server/src/gameRoom.ts`): Supports Quick Match and 6-char private room codes; disconnected slots immediately fall back to `RuleBasedBotPolicy` AI control so matches never freeze while reserving a `20 s` reconnect-token grace window.
- **Docker Deployment** (`Dockerfile`, `docker-compose.yml`): Multi-stage Node 22 Alpine container running `@caumay/server` on port `2567` with `/health` check.

**Why over Lockstep**: Lockstep waits for every client input every tick; a single jittery mobile player stalls a 3v3 match and exposes full game state to cheating.

**Why over Pure Rollback**: Rollback in 3v3 browser games over mobile WebSockets causes 6-way peer complexity, frequent mid-air ball contact mispredictions (jarring ball snaps), and extra CPU load from multi-tick resimulation on phones.
