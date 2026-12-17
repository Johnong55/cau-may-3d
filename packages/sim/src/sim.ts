import { DEFAULT_GAME_CONFIG, type GameConfig } from './config/gameConfig.js';
import { SeededRng } from './math/prng.js';
import { clamp, clampMagnitudeXZ, vec3, ZERO_VEC3 } from './math/vec3.js';
import { stepBallPhysics } from './physics/ballPhysics.js';
import { computeBlockOutcome, computeHitOutcome } from './physics/hitModel.js';
import {
  applyPointScored,
  evaluateGroundContact,
  evaluatePlayerTouch,
  evaluatePositionFault,
  opponentOf,
} from './rules/rulesEngine.js';
import type {
  ActionState,
  BallState,
  FaultType,
  MatchMode,
  MatchPhase,
  PlayerInput,
  PlayerRole,
  PlayerState,
  SimEvent,
  SimState,
  TeamId,
} from './types.js';
import { createEmptyInput } from './types.js';

export interface CreateSimOptions {
  readonly seed: number;
  readonly mode: MatchMode;
  readonly config?: GameConfig;
}

const ROLES_BY_MODE: Readonly<Record<MatchMode, readonly PlayerRole[]>> = {
  '1v1': ['tekong'],
  '2v2': ['tekong', 'striker'],
  '3v3': ['tekong', 'feeder', 'striker'],
};

function spawnPositionForRole(
  team: TeamId,
  role: PlayerRole,
  config: GameConfig,
): PlayerState['pos'] {
  const sideSign = team === 'A' ? 1 : -1;
  const serviceZ = config.rules.serveFromBaseline
    ? config.court.halfLength - 0.15
    : config.court.halfLength - config.court.serviceCircleFromBaseline;
  const frontZ = 2.0;

  switch (role) {
    case 'tekong':
      return vec3(0, 0, sideSign * serviceZ);
    case 'feeder':
      return vec3(sideSign * -1.4, 0, sideSign * frontZ);
    case 'striker':
      return vec3(sideSign * 1.4, 0, sideSign * frontZ);
  }
}

function rotateRole(role: PlayerRole, mode: MatchMode): PlayerRole {
  if (mode === '1v1') {
    return 'tekong';
  }
  if (mode === '2v2') {
    return role === 'tekong' ? 'striker' : 'tekong';
  }
  if (role === 'tekong') {
    return 'striker';
  }
  if (role === 'striker') {
    return 'feeder';
  }
  return 'tekong';
}

function createTeamPlayers(team: TeamId, mode: MatchMode, config: GameConfig): PlayerState[] {
  const roles = ROLES_BY_MODE[mode];
  const facingYaw = team === 'A' ? Math.PI : 0;

  return roles.map((role, index) => ({
    id: `${team}_${role}`,
    team,
    role,
    isBot: !(team === 'A' && index === 0),
    pos: spawnPositionForRole(team, role, config),
    vel: ZERO_VEC3,
    facingYaw,
    grounded: true,
    actionState: 'idle',
    actionTimerSec: 0,
    diveCooldownSec: 0,
    hitCooldownTicks: 0,
    diveTimerSec: 0,
    diveDirX: 0,
    diveDirZ: 0,
    lastActionCharge: 0,
    swingBufferTicks: 0,
    bufferedAimX: 0,
    bufferedAimZ: 0,
    bufferedCharge: 0,
    bufferedTrap: false,
    ignoreNextRelease: false,
  }));
}

function restingServeBallPos(
  players: readonly PlayerState[],
  servingTeam: TeamId,
): PlayerState['pos'] {
  const server = players.find((p) => p.team === servingTeam && p.role === 'tekong');
  const sideSign = servingTeam === 'A' ? 1 : -1;
  if (!server) {
    return vec3(0, 1.05, sideSign * 4.0);
  }
  return vec3(server.pos.x, 1.05, server.pos.z - sideSign * 0.35);
}

export function createInitialSimState(options: CreateSimOptions): SimState {
  const config = options.config ?? DEFAULT_GAME_CONFIG;
  const rng = new SeededRng(options.seed);
  const players = [
    ...createTeamPlayers('A', options.mode, config),
    ...createTeamPlayers('B', options.mode, config),
  ];

  return {
    tick: 0,
    mode: options.mode,
    phase: 'PRE_SERVE',
    rngState: rng.getState(),
    players,
    ball: {
      pos: restingServeBallPos(players, 'A'),
      vel: ZERO_VEC3,
      spin: ZERO_VEC3,
      inPlay: false,
      lastTouchTeam: null,
      lastTouchPlayerId: null,
      touchedNetThisFlight: false,
      sideOnLastHit: null,
      isPowerShot: false,
    },
    score: {
      pointsA: 0,
      pointsB: 0,
      setsA: 0,
      setsB: 0,
      currentSet: 1,
      servingTeam: 'A',
      servesRemainingInTurn: config.rules.servesPerRotation,
      winner: null,
    },
    rally: {
      touchCount: 0,
      touchingTeam: null,
      lastTouchPlayerId: null,
      phaseTimerTicks: 0,
      lastFault: null,
      lastPointWinner: null,
      lastHitTiming: null,
      lastHitBodyPart: null,
      serveTossPlayerId: null,
      rallyNumber: 1,
    },
  };
}

function stepPlayer(
  player: PlayerState,
  input: PlayerInput,
  ball: BallState,
  phase: MatchPhase,
  servingTeam: TeamId,
  config: GameConfig,
): PlayerState {
  const dt = config.physics.fixedDt;
  const moveInputMag = Math.hypot(input.moveX, input.moveZ);
  const normX = moveInputMag > 1 ? input.moveX / moveInputMag : input.moveX;
  const normZ = moveInputMag > 1 ? input.moveZ / moveInputMag : input.moveZ;

  let diveTimerSec = Math.max(0, player.diveTimerSec - dt);
  let diveCooldownSec = Math.max(0, player.diveCooldownSec - dt);
  let diveDirX = player.diveDirX;
  let diveDirZ = player.diveDirZ;

  let vx = player.vel.x;
  let vy = player.vel.y;
  let vz = player.vel.z;
  let grounded = player.grounded;

  const canControl = phase !== 'POINT_OVER' && phase !== 'SET_OVER' && phase !== 'MATCH_OVER';
  const playerSideSign = player.team === 'A' ? 1 : -1;

  if (canControl && input.divePressed && diveCooldownSec <= 0 && grounded && diveTimerSec <= 0) {
    const dirLen = Math.hypot(normX, normZ);
    const toBallX = ball.pos.x - player.pos.x;
    const toBallZ = ball.pos.z - player.pos.z;
    const toBallDist = Math.hypot(toBallX, toBallZ);
    const ballApproach =
      ball.inPlay && toBallDist > 0.12 && toBallDist <= 5.2 && ball.pos.z * playerSideSign > -0.8;

    if (ballApproach) {
      const bx = toBallX / toBallDist;
      const bz = toBallZ / toBallDist;
      if (dirLen > 0.1) {
        const mx = normX / dirLen;
        const mz = normZ / dirLen;
        const blendX = bx * 0.65 + mx * 0.35;
        const blendZ = bz * 0.65 + mz * 0.35;
        const bLen = Math.hypot(blendX, blendZ) || 1;
        diveDirX = blendX / bLen;
        diveDirZ = blendZ / bLen;
      } else {
        diveDirX = bx;
        diveDirZ = bz;
      }
    } else if (dirLen > 0.1) {
      diveDirX = normX / dirLen;
      diveDirZ = normZ / dirLen;
    } else {
      const aimDx = input.aimX - player.pos.x;
      const aimDz = input.aimZ - player.pos.z;
      const aimLen = Math.hypot(aimDx, aimDz);
      diveDirX = aimLen > 0.1 ? aimDx / aimLen : 0;
      diveDirZ = aimLen > 0.1 ? aimDz / aimLen : player.team === 'A' ? -1 : 1;
    }
    diveTimerSec = config.player.diveDurationSec;
    diveCooldownSec = config.player.diveCooldownSec;
    vx = diveDirX * config.player.diveSpeed;
    vz = diveDirZ * config.player.diveSpeed;
    vy = 2.0;
    grounded = false;
  } else if (diveTimerSec > 0) {
    vx = diveDirX * config.player.diveSpeed * 0.92;
    vz = diveDirZ * config.player.diveSpeed * 0.92;
  } else {
    const effMoveX = canControl ? normX : 0;
    const effMoveZ = canControl ? normZ : 0;
    const targetVx = effMoveX * config.player.moveSpeed;
    const targetVz = effMoveZ * config.player.moveSpeed;
    const hasMoveInput = Math.abs(effMoveX) > 1e-3 || Math.abs(effMoveZ) > 1e-3;
    const rate = hasMoveInput ? config.player.accel : config.player.decel;
    const maxDelta = rate * dt;
    vx += clamp(targetVx - vx, -maxDelta, maxDelta);
    vz += clamp(targetVz - vz, -maxDelta, maxDelta);

    if (canControl && input.jumpPressed && grounded) {
      vy = config.player.jumpVelocity;
      grounded = false;
      if (ball.inPlay && ball.pos.z * playerSideSign > -0.6 && ball.pos.y >= 0.95) {
        const toBallX = ball.pos.x - player.pos.x;
        const toBallZ = ball.pos.z - player.pos.z;
        const distXZ = Math.hypot(toBallX, toBallZ);
        if (distXZ > 0.18 && distXZ <= 2.4) {
          const pull = Math.min(2.6, distXZ * 1.45);
          vx = vx * 0.55 + (toBallX / distXZ) * pull;
          vz = vz * 0.55 + (toBallZ / distXZ) * pull;
        }
      }
    }

    if (
      canControl &&
      grounded &&
      diveTimerSec <= 0 &&
      ball.inPlay &&
      (input.actionReleased || input.trapPressed)
    ) {
      const toBallX = ball.pos.x - player.pos.x;
      const toBallZ = ball.pos.z - player.pos.z;
      const distXZ = Math.hypot(toBallX, toBallZ);
      if (ball.pos.z * playerSideSign > -0.4 && distXZ > 0.3 && distXZ <= 2.1) {
        const lunge = 1.8;
        vx = vx * 0.45 + (toBallX / distXZ) * lunge;
        vz = vz * 0.45 + (toBallZ / distXZ) * lunge;
      }
    }
  }

  const volleyHangActive =
    !grounded &&
    diveTimerSec <= 0 &&
    ball.inPlay &&
    vy < 0.9 &&
    vy > -2.2 &&
    ball.pos.y >= config.hitModel.spikeMinBallHeightM &&
    Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) <=
      config.player.reachRadius + config.hitModel.aerialReachBonusM + 0.5;

  if (volleyHangActive) {
    const toBallX = ball.pos.x - player.pos.x;
    const toBallZ = ball.pos.z - player.pos.z;
    const distXZ = Math.hypot(toBallX, toBallZ);
    if (distXZ > 0.15 && distXZ <= 2.1) {
      const drift = 2.4 * dt;
      vx += (toBallX / distXZ) * drift;
      vz += (toBallZ / distXZ) * drift;
    }
  }

  vy -= config.physics.gravity * (volleyHangActive ? config.player.volleyHangGravityScale : 1) * dt;

  const clampedHoriz = clampMagnitudeXZ(vec3(vx, vy, vz), config.player.diveSpeed);
  let nextX = player.pos.x + clampedHoriz.x * dt;
  let nextY = player.pos.y + clampedHoriz.y * dt;
  let nextZ = player.pos.z + clampedHoriz.z * dt;

  if (nextY <= 0) {
    nextY = 0;
    vy = 0;
    grounded = true;
  }

  const maxCourtX = config.court.halfWidth + config.court.freeZoneMargin;
  const maxCourtZ = config.court.halfLength + config.court.freeZoneMargin;
  const netBuffer = config.player.capsuleRadius + config.player.centreLineBuffer;

  nextX = clamp(nextX, -maxCourtX, maxCourtX);
  if (player.team === 'A') {
    nextZ = clamp(nextZ, netBuffer, maxCourtZ);
  } else {
    nextZ = clamp(nextZ, -maxCourtZ, -netBuffer);
  }

  // Keep the serving tekong anchored in the baseline strip (or classic service circle) during PRE_SERVE
  if (phase === 'PRE_SERVE' && player.team === servingTeam && player.role === 'tekong') {
    const sideSign = player.team === 'A' ? 1 : -1;
    if (config.rules.serveFromBaseline) {
      const baselineZ = sideSign * (config.court.halfLength - 0.15);
      nextX = clamp(nextX, -(config.court.halfWidth - 0.3), config.court.halfWidth - 0.3);
      nextZ = clamp(nextZ, baselineZ - 0.55, baselineZ + 0.55);
    } else {
      const circleZ = sideSign * (config.court.halfLength - config.court.serviceCircleFromBaseline);
      const dx = nextX;
      const dz = nextZ - circleZ;
      const dist = Math.hypot(dx, dz);
      const maxR = config.court.serviceCircleRadius;
      if (dist > maxR && dist > 1e-6) {
        nextX = (dx / dist) * maxR;
        nextZ = circleZ + (dz / dist) * maxR;
      }
    }
  }

  const nextActionTimer = Math.max(0, player.actionTimerSec - dt);
  const speedXZ = Math.hypot(clampedHoriz.x, clampedHoriz.z);
  const jumpBlockingAtNet =
    phase === 'RALLY' &&
    !grounded &&
    diveTimerSec <= 0 &&
    ball.inPlay &&
    ball.lastTouchTeam !== null &&
    ball.lastTouchTeam !== player.team &&
    Math.abs(nextZ) <= config.hitModel.blockNetZoneZ &&
    ball.vel.z * playerSideSign > 0.25;

  let actionState: ActionState = player.actionState;
  if (diveTimerSec > 0) {
    actionState = 'dive';
  } else if (nextActionTimer <= 0) {
    if (phase === 'POINT_OVER' || phase === 'SET_OVER' || phase === 'MATCH_OVER') {
      actionState = 'idle';
    } else if (!grounded) {
      actionState = jumpBlockingAtNet ? 'block' : 'jump';
    } else if (speedXZ > 0.15) {
      actionState = 'run';
    } else {
      actionState = 'idle';
    }
  }

  let facingYaw = player.facingYaw;
  if (speedXZ > 0.3) {
    facingYaw = Math.atan2(clampedHoriz.x, clampedHoriz.z);
  } else {
    facingYaw = player.team === 'A' ? Math.PI : 0;
  }

  let ignoreNextRelease = player.ignoreNextRelease;
  const effectiveRelease = !ignoreNextRelease && input.actionReleased;
  if (ignoreNextRelease) {
    if (input.actionReleased || !input.actionHeld || input.actionPressed) {
      ignoreNextRelease = false;
    }
  }

  let swingBufferTicks = Math.max(0, player.swingBufferTicks - 1);
  let bufferedAimX = player.bufferedAimX;
  let bufferedAimZ = player.bufferedAimZ;
  let bufferedCharge = player.bufferedCharge;
  let bufferedTrap = player.bufferedTrap;

  // Release-edge trigger for held charges (human), single-tick press for bots/automated inputs
  const hitTrigger =
    (input.actionPressed && !input.actionHeld) || effectiveRelease || input.trapPressed;
  const canBufferSwing = phase === 'SERVE_TOSS' || phase === 'RALLY';
  if (canBufferSwing && hitTrigger) {
    swingBufferTicks = config.hitModel.swingBufferTicks;
    bufferedAimX = input.aimX;
    bufferedAimZ = input.aimZ;
    bufferedCharge = input.actionCharge;
    bufferedTrap = input.trapPressed;
  } else if (swingBufferTicks > 0 && input.actionHeld && !ignoreNextRelease) {
    bufferedAimX = input.aimX;
    bufferedAimZ = input.aimZ;
    bufferedCharge = Math.max(bufferedCharge, input.actionCharge);
  } else if (swingBufferTicks === 0) {
    bufferedTrap = false;
  }

  return {
    ...player,
    pos: vec3(nextX, nextY, nextZ),
    vel: vec3(clampedHoriz.x, vy, clampedHoriz.z),
    facingYaw,
    grounded,
    actionState,
    actionTimerSec: nextActionTimer,
    diveCooldownSec,
    hitCooldownTicks: Math.max(0, player.hitCooldownTicks - 1),
    diveTimerSec,
    diveDirX,
    diveDirZ,
    lastActionCharge: input.actionHeld ? input.actionCharge : player.lastActionCharge,
    swingBufferTicks,
    bufferedAimX,
    bufferedAimZ,
    bufferedCharge,
    bufferedTrap,
    ignoreNextRelease,
  };
}

function awardPointAndTransition(
  state: SimState,
  scoringTeam: TeamId,
  fault: FaultType | null,
  offendingTeam: TeamId | null,
  events: SimEvent[],
  config: GameConfig,
): SimState {
  if (fault !== null && offendingTeam !== null) {
    events.push({
      type: 'FAULT',
      tick: state.tick,
      fault,
      offendingTeam,
    });
  }

  const scoreUpdate = applyPointScored(state.score, scoringTeam, config);
  events.push({
    type: 'POINT_SCORED',
    tick: state.tick,
    scoringTeam,
    pointsA: scoreUpdate.score.pointsA,
    pointsB: scoreUpdate.score.pointsB,
  });

  if (scoreUpdate.setWonBy !== null) {
    events.push({
      type: 'SET_WON',
      tick: state.tick,
      winningTeam: scoreUpdate.setWonBy,
      setNumber: state.score.currentSet,
    });
  }

  if (scoreUpdate.matchWonBy !== null) {
    events.push({
      type: 'MATCH_WON',
      tick: state.tick,
      winningTeam: scoreUpdate.matchWonBy,
    });
  }

  const nextPhase: MatchPhase =
    scoreUpdate.matchWonBy !== null
      ? 'MATCH_OVER'
      : scoreUpdate.setWonBy !== null
        ? 'SET_OVER'
        : 'POINT_OVER';

  const pauseTicks =
    nextPhase === 'SET_OVER' ? config.rules.setPauseTicks : config.rules.pointPauseTicks;

  const shouldRotateRoles =
    state.mode !== '1v1' &&
    scoreUpdate.matchWonBy === null &&
    (scoreUpdate.score.servingTeam !== state.score.servingTeam || scoreUpdate.setWonBy !== null);

  const updatedPlayers = state.players.map((p) => ({
    ...p,
    role: shouldRotateRoles ? rotateRole(p.role, state.mode) : p.role,
    actionState: (p.team === scoringTeam ? 'celebrate' : 'lose') as ActionState,
    actionTimerSec: pauseTicks * config.physics.fixedDt,
  }));

  return {
    ...state,
    phase: nextPhase,
    players: updatedPlayers,
    score: scoreUpdate.score,
    rally: {
      ...state.rally,
      phaseTimerTicks: pauseTicks,
      lastFault: fault,
      lastPointWinner: scoringTeam,
    },
  };
}

function resetPlayersForServe(players: readonly PlayerState[], config: GameConfig): PlayerState[] {
  return players.map((p) => ({
    ...p,
    pos: spawnPositionForRole(p.team, p.role, config),
    vel: ZERO_VEC3,
    facingYaw: p.team === 'A' ? Math.PI : 0,
    grounded: true,
    actionState: 'idle',
    actionTimerSec: 0,
    diveCooldownSec: 0,
    hitCooldownTicks: 0,
    diveTimerSec: 0,
    diveDirX: 0,
    diveDirZ: 0,
    lastActionCharge: 0,
    swingBufferTicks: 0,
    bufferedAimX: 0,
    bufferedAimZ: 0,
    bufferedCharge: 0,
    bufferedTrap: false,
    ignoreNextRelease: false,
  }));
}

export function stepSimulation(
  prevState: SimState,
  inputs: Readonly<Record<string, PlayerInput>>,
  config: GameConfig = DEFAULT_GAME_CONFIG,
): { readonly state: SimState; readonly events: readonly SimEvent[] } {
  const nextTick = prevState.tick + 1;
  const rng = SeededRng.fromState(prevState.rngState);
  rng.nextUint32();

  const events: SimEvent[] = [{ type: 'TICK_STARTED', tick: nextTick }];

  if (prevState.phase === 'MATCH_OVER') {
    return {
      state: {
        ...prevState,
        tick: nextTick,
        rngState: rng.getState(),
      },
      events,
    };
  }

  let players = prevState.players.map((player) => {
    const input = inputs[player.id] ?? createEmptyInput(nextTick, 0);
    return stepPlayer(
      player,
      input,
      prevState.ball,
      prevState.phase,
      prevState.score.servingTeam,
      config,
    );
  });

  let ball = prevState.ball;
  let phase = prevState.phase;
  let rally = prevState.rally;
  const score = prevState.score;

  if (phase === 'PRE_SERVE') {
    const server = players.find((p) => p.team === score.servingTeam && p.role === 'tekong');
    const serverInput = server ? (inputs[server.id] ?? createEmptyInput(nextTick, 0)) : null;

    ball = {
      ...ball,
      pos: restingServeBallPos(players, score.servingTeam),
      vel: ZERO_VEC3,
      spin: ZERO_VEC3,
      inPlay: false,
      touchedNetThisFlight: false,
      isPowerShot: false,
    };

    if (server && serverInput && (serverInput.actionPressed || serverInput.actionReleased)) {
      const sideSign = server.team === 'A' ? 1 : -1;
      const highToss = rng.nextFloat() < config.hitModel.serveHighTossChance;
      const tossVelY = highToss
        ? config.hitModel.serveTossHighVelY + rng.nextRange(-0.12, 0.2)
        : config.hitModel.serveTossVelY + rng.nextRange(-0.08, 0.16);
      ball = {
        pos: vec3(
          server.pos.x + sideSign * 0.1,
          1.12,
          server.pos.z - sideSign * (highToss ? 0.44 : 0.38),
        ),
        vel: vec3(0, tossVelY, -sideSign * 0.16),
        spin: ZERO_VEC3,
        inPlay: true,
        lastTouchTeam: null,
        lastTouchPlayerId: null,
        touchedNetThisFlight: false,
        sideOnLastHit: server.team,
        isPowerShot: false,
      };
      phase = 'SERVE_TOSS';
      rally = {
        ...rally,
        touchCount: 0,
        touchingTeam: null,
        lastTouchPlayerId: null,
        phaseTimerTicks: 0,
        lastFault: null,
        lastPointWinner: null,
        serveTossPlayerId: server.id,
      };
      players = players.map((p) =>
        p.id === server.id
          ? {
              ...p,
              actionState: 'serve_toss',
              actionTimerSec: 0.38,
              hitCooldownTicks: 10,
              ignoreNextRelease: serverInput.actionHeld,
            }
          : p,
      );
      events.push({ type: 'SERVE_TOSSED', tick: nextTick, team: server.team, highToss });
    } else {
      rally = {
        ...rally,
        phaseTimerTicks: rally.phaseTimerTicks + 1,
      };
    }

    return {
      state: {
        ...prevState,
        tick: nextTick,
        phase,
        rngState: rng.getState(),
        players,
        ball,
        score,
        rally,
      },
      events,
    };
  }

  if (phase === 'POINT_OVER' || phase === 'SET_OVER') {
    const ballStep = stepBallPhysics(ball, config);
    ball = ballStep.ball;
    const remaining = rally.phaseTimerTicks - 1;

    if (remaining <= 0) {
      const resetPlayers = resetPlayersForServe(players, config);
      return {
        state: {
          ...prevState,
          tick: nextTick,
          phase: 'PRE_SERVE',
          rngState: rng.getState(),
          players: resetPlayers,
          ball: {
            pos: restingServeBallPos(resetPlayers, score.servingTeam),
            vel: ZERO_VEC3,
            spin: ZERO_VEC3,
            inPlay: false,
            lastTouchTeam: null,
            lastTouchPlayerId: null,
            touchedNetThisFlight: false,
            sideOnLastHit: null,
            isPowerShot: false,
          },
          score,
          rally: {
            touchCount: 0,
            touchingTeam: null,
            lastTouchPlayerId: null,
            phaseTimerTicks: 0,
            lastFault: null,
            lastPointWinner: null,
            lastHitTiming: null,
            lastHitBodyPart: null,
            serveTossPlayerId: null,
            rallyNumber: rally.rallyNumber + 1,
          },
        },
        events,
      };
    }

    return {
      state: {
        ...prevState,
        tick: nextTick,
        phase,
        rngState: rng.getState(),
        players,
        ball,
        score,
        rally: {
          ...rally,
          phaseTimerTicks: remaining,
        },
      },
      events,
    };
  }

  // SERVE_TOSS or RALLY: check position faults first
  for (const player of players) {
    const posFault = evaluatePositionFault(player, phase, score.servingTeam, config);
    if (posFault !== null) {
      const midState: SimState = {
        ...prevState,
        tick: nextTick,
        phase,
        rngState: rng.getState(),
        players,
        ball,
        score,
        rally,
      };
      return {
        state: awardPointAndTransition(
          midState,
          opponentOf(player.team),
          posFault,
          player.team,
          events,
          config,
        ),
        events,
      };
    }
  }

  // Check player hit attempts (including automatic net block and dive saves)
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    if (!player || player.hitCooldownTicks > 0) {
      continue;
    }
    if (phase === 'SERVE_TOSS' && player.id !== rally.serveTossPlayerId) {
      continue;
    }

    const input = inputs[player.id] ?? createEmptyInput(nextTick, 0);
    const prevPlayer = prevState.players[i];
    const wasIgnoringRelease = prevPlayer?.ignoreNextRelease ?? false;
    const playerSideSign = player.team === 'A' ? 1 : -1;
    // Prevent accidental rapid double-click from double-touching the player's own outgoing shot
    const isOwnFastOutgoing =
      ball.lastTouchPlayerId === player.id && ball.vel.z * playerSideSign < -2.0;

    let effectiveInput = input;
    let attempt =
      phase === 'RALLY' && !player.grounded && player.actionState !== 'dive'
        ? computeBlockOutcome(player, ball, rng, config)
        : null;

    if (!attempt && !isOwnFastOutgoing) {
      const isAutoDiveSave =
        phase === 'RALLY' &&
        player.actionState === 'dive' &&
        player.diveTimerSec > 0 &&
        ball.lastTouchPlayerId !== player.id;
      const isUrgentFloorRescue =
        input.actionPressed &&
        ball.pos.y < 0.48 &&
        ball.vel.y < -0.8 &&
        ball.lastTouchPlayerId !== player.id;
      const isUrgentServeSave =
        phase === 'SERVE_TOSS' &&
        player.id === rally.serveTossPlayerId &&
        input.actionPressed &&
        !wasIgnoringRelease &&
        ball.pos.y < 1.05 &&
        ball.vel.y < -0.4;
      const freshTrigger =
        (input.actionPressed && !input.actionHeld) ||
        (!wasIgnoringRelease && input.actionReleased) ||
        input.trapPressed ||
        isUrgentFloorRescue ||
        isUrgentServeSave;
      const wantsHit = freshTrigger || player.swingBufferTicks > 0 || isAutoDiveSave;
      if (!wantsHit) {
        continue;
      }

      effectiveInput =
        !freshTrigger && player.swingBufferTicks > 0
          ? {
              ...input,
              aimX: player.bufferedAimX,
              aimZ: player.bufferedAimZ,
              actionCharge: Math.max(input.actionCharge, player.bufferedCharge),
              trapPressed: input.trapPressed || player.bufferedTrap,
            }
          : input;

      attempt = computeHitOutcome(player, ball, effectiveInput, phase, rally, rng, config);
    }

    if (!attempt) {
      continue;
    }

    const touchEval = evaluatePlayerTouch(rally, player.id, player.team, attempt.bodyPart, config);
    if (!touchEval.legal) {
      const midState: SimState = {
        ...prevState,
        tick: nextTick,
        phase,
        rngState: rng.getState(),
        players,
        ball,
        score,
        rally,
      };
      return {
        state: awardPointAndTransition(
          midState,
          opponentOf(touchEval.offendingTeam),
          touchEval.fault,
          touchEval.offendingTeam,
          events,
          config,
        ),
        events,
      };
    }

    ball = {
      ...ball,
      vel: attempt.newBallVel,
      spin: attempt.newBallSpin,
      inPlay: true,
      lastTouchTeam: player.team,
      lastTouchPlayerId: player.id,
      touchedNetThisFlight: false,
      sideOnLastHit: player.team,
      isPowerShot: attempt.superKick,
    };

    const isJumpServe =
      attempt.actionType === 'serve' &&
      !player.grounded &&
      ball.pos.y >= config.hitModel.spikeMinBallHeightM;

    const hitPose: ActionState =
      attempt.actionType === 'block'
        ? 'block'
        : isJumpServe || attempt.actionType === 'spike'
          ? effectiveInput.moveZ * (player.team === 'A' ? 1 : -1) > 0.2 ||
            effectiveInput.actionCharge >= config.hitModel.powerGreenMin
            ? 'spike_bicycle'
            : 'spike_roll'
          : attempt.actionType === 'serve'
            ? 'serve_kick'
            : attempt.actionType === 'dive'
              ? 'dive'
              : attempt.actionType === 'set'
                ? 'set'
                : 'receive';

    const hitAnimSec =
      isJumpServe || attempt.actionType === 'spike'
        ? 0.58
        : attempt.actionType === 'serve'
          ? 0.54
          : attempt.actionType === 'block'
            ? 0.48
            : attempt.actionType === 'dive'
              ? 0.46
              : 0.4;

    players[i] = {
      ...player,
      actionState: hitPose,
      actionTimerSec: hitAnimSec,
      hitCooldownTicks: config.hitModel.hitCooldownTicks,
      swingBufferTicks: 0,
      bufferedTrap: false,
      ignoreNextRelease: false,
    };

    rally = {
      ...rally,
      touchCount: touchEval.touchCount,
      touchingTeam: player.team,
      lastTouchPlayerId: player.id,
      lastHitTiming: attempt.timing,
      lastHitBodyPart: attempt.bodyPart,
    };

    if (phase === 'SERVE_TOSS') {
      phase = 'RALLY';
    }

    events.push({
      type: 'BALL_HIT',
      tick: nextTick,
      playerId: player.id,
      team: player.team,
      bodyPart: attempt.bodyPart,
      timing: attempt.timing,
      targetPos: attempt.targetPos,
      actionType: attempt.actionType,
      superKick: attempt.superKick,
    });

    break;
  }

  // Step ball physics
  const ballStep = stepBallPhysics(ball, config);
  ball = ballStep.ball;

  if (ballStep.hitNet && ballStep.netHitPos) {
    events.push({
      type: 'NET_CONTACT',
      tick: nextTick,
      pos: ballStep.netHitPos,
      tape: ballStep.hitNetTape,
    });
  }

  if (ballStep.hitGround && ballStep.groundPos) {
    const groundEval = evaluateGroundContact(
      ball,
      ballStep.groundPos,
      phase,
      score.servingTeam,
      config,
    );
    events.push({
      type: 'BALL_GROUND',
      tick: nextTick,
      pos: ballStep.groundPos,
      inBounds: groundEval.inBounds,
    });

    const midState: SimState = {
      ...prevState,
      tick: nextTick,
      phase,
      rngState: rng.getState(),
      players,
      ball,
      score,
      rally,
    };
    return {
      state: awardPointAndTransition(
        midState,
        groundEval.scoringTeam,
        groundEval.fault,
        groundEval.offendingTeam,
        events,
        config,
      ),
      events,
    };
  }

  return {
    state: {
      ...prevState,
      tick: nextTick,
      phase,
      rngState: rng.getState(),
      players,
      ball,
      score,
      rally,
    },
    events,
  };
}

export function serializeSimState(state: SimState): string {
  return JSON.stringify(state);
}

export function deserializeSimState(raw: string): SimState {
  return JSON.parse(raw) as SimState;
}

/** Deterministic 32-bit FNV-1a checksum over canonical SimState JSON. */
export function hashSimState(state: SimState): string {
  const json = serializeSimState(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
