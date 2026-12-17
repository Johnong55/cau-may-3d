import './style.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { registerSW } from 'virtual:pwa-register';
import {
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  evaluatePowerBarZone,
  evaluateStrikeReadiness,
  hashSimState,
  predictBallLanding,
  RuleBasedBotPolicy,
  stepSimulation,
  type BotDifficulty,
  type MatchMode,
  type PlayerInput,
  type PlayerRole,
  type SimEvent,
  type SimState,
} from '@caumay/sim';
import { SoundEngine } from './audio/soundEngine.js';
import { ProfileStore } from './auth/profileStore.js';
import { GamepadInput } from './input/gamepadInput.js';
import { triggerHaptic } from './input/haptics.js';
import { KeyboardMouseInput } from './input/keyboardMouseInput.js';
import { TouchInputController } from './input/touchInput.js';
import {
  cloneTouchHudLayout,
  loadTouchHudLayout,
  resetTouchHudLayout,
  saveTouchHudLayout,
  sanitizeControlLayout,
  type TouchControlId,
  type TouchHudLayout,
} from './input/touchLayoutStore.js';
import { OnlineGameClient } from './net/onlineClient.js';
import { ClientNetReconciler } from './net/reconciler.js';
import { BallEffects } from './render/ballEffects.js';
import { BroadcastCameraController } from './render/cameraController.js';
import { ANIMATION_CONTACT_TIMES } from './render/character/animationClips.js';
import { selectAnimationClipName } from './render/character/animationStateMachine.js';
import {
  loadCharacterVisual,
  type LoadedCharacterVisual,
} from './render/character/characterLoader.js';
import { createCourtGroup } from './render/courtMesh.js';
import {
  createAimReticle,
  createLocalPlayerMarker,
  createServeGuideVisual,
} from './render/entityMeshes.js';
import { AdaptiveResolutionScaler, type GraphicsPreset } from './render/performanceManager.js';
import { TEAM_A_PALETTE, TEAM_B_PALETTE } from './render/toonMaterials.js';
import { InstancedVfxSystem } from './render/vfxSystem.js';

registerSW({ immediate: true });

const canvas = document.getElementById('game-canvas');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game-canvas element');
}

const elPtsA = document.getElementById('pts-a');
const elPtsB = document.getElementById('pts-b');
const elSetsA = document.getElementById('sets-a');
const elSetsB = document.getElementById('sets-b');
const elServeDotA = document.getElementById('serve-dot-a');
const elServeDotB = document.getElementById('serve-dot-b');
const elSetLabel = document.getElementById('set-label');
const elTouchLabel = document.getElementById('touch-label');
const elBanner = document.getElementById('banner');
const elChargeWrap = document.getElementById('charge-wrap');
const elChargeLabel = document.getElementById('charge-label');
const elChargeFill = document.getElementById('charge-fill');
const elChargeGreenZone = document.getElementById('charge-green-zone');
const elChargeOverZone = document.getElementById('charge-over-zone');
const elChargeNeedle = document.getElementById('charge-needle');
const elBtnDive = document.getElementById('btn-dive');
const elTeamNameA = document.getElementById('team-name-a');
const elTeamNameB = document.getElementById('team-name-b');
const elOnlineBtn = document.getElementById('online-btn');
const elOnlinePill = document.getElementById('online-pill');
const elOnlineModal = document.getElementById('online-modal');
const elOnlineCloseBtn = document.getElementById('online-close-btn');
const elOnlineStatusText = document.getElementById('online-status-text');
const elOnlineWsUrl = document.getElementById('online-ws-url') as HTMLInputElement | null;
const elOnlineQuickBtn = document.getElementById('online-quick-btn');
const elOnlineCreateBtn = document.getElementById('online-create-btn');
const elOnlineRoomCode = document.getElementById('online-room-code') as HTMLInputElement | null;
const elOnlineJoinBtn = document.getElementById('online-join-btn');
const elOnlineRoomInfo = document.getElementById('online-room-info');
const elOnlineRoomBadge = document.getElementById('online-room-badge');
const elOnlineCopyBtn = document.getElementById('online-copy-btn');
const elOnlineLeaveBtn = document.getElementById('online-leave-btn');
const elProposalModal = document.getElementById('proposal-modal');
const elProposalTitle = document.getElementById('proposal-title');
const elProposalDesc = document.getElementById('proposal-desc');
const elProposalAcceptBtn = document.getElementById(
  'proposal-accept-btn',
) as HTMLButtonElement | null;
const elProposalDeclineBtn = document.getElementById(
  'proposal-decline-btn',
) as HTMLButtonElement | null;
const elDebugOverlay = document.getElementById('debug-overlay');
const elMuteBtn = document.getElementById('mute-btn');
const elCamBtn = document.getElementById('cam-btn');
const elRestartBtn = document.getElementById('restart-btn');
const elFsBtn = document.getElementById('fs-btn');
const elMobileFsBtn = document.getElementById('mobile-fs-btn');
const elEditHudBtn = document.getElementById('edit-hud-btn');
const elHudEditorBar = document.getElementById('hud-editor-bar');
const elHudEditTarget = document.getElementById('hud-edit-target');
const elHudScaleSlider = document.getElementById('hud-scale-slider') as HTMLInputElement | null;
const elHudScaleVal = document.getElementById('hud-scale-val');
const elHudSaveBtn = document.getElementById('hud-save-btn');
const elHudResetBtn = document.getElementById('hud-reset-btn');
const elHudCancelBtn = document.getElementById('hud-cancel-btn');
const elMobileControls = document.getElementById('mobile-controls');
const elTouchJoystick = document.getElementById('touch-joystick');
const elTouchKick = document.getElementById('btn-kick');
const elTouchJump = document.getElementById('btn-jump');
const elTouchTrap = document.getElementById('btn-trap');
const elTouchDive = document.getElementById('btn-dive');
const elHomeBtn = document.getElementById('home-btn');
const elLandingScreen = document.getElementById('landing-screen');
const elLandingInstallBtn = document.getElementById('landing-install-btn');
const elLandingProfileName = document.getElementById('landing-profile-name');
const elLandingProfileStats = document.getElementById('landing-profile-stats');
const elLandingLoginBtn = document.getElementById('landing-login-btn');
const elLandingPlayBtn = document.getElementById('landing-play-btn');
const elLandingGuestBtn = document.getElementById('landing-guest-btn');
const elLandingOnlineBtn = document.getElementById('landing-online-btn');
const elAuthModal = document.getElementById('auth-modal');
const elAuthCloseBtn = document.getElementById('auth-close-btn');
const elAuthTabLogin = document.getElementById('auth-tab-login');
const elAuthTabRegister = document.getElementById('auth-tab-register');
const elAuthError = document.getElementById('auth-error');
const elAuthUsername = document.getElementById('auth-username') as HTMLInputElement | null;
const elAuthPassword = document.getElementById('auth-password') as HTMLInputElement | null;
const elAuthSubmitBtn = document.getElementById('auth-submit-btn');
const elAuthGuestBtn = document.getElementById('auth-guest-btn');
const elAuthLoggedRow = document.getElementById('auth-logged-row');
const elAuthLoggedName = document.getElementById('auth-logged-name');
const elAuthLogoutBtn = document.getElementById('auth-logout-btn');
const elGameplayHudEls = [
  document.querySelector('.top-left-wrap'),
  document.getElementById('scoreboard'),
  document.getElementById('banner'),
  document.getElementById('mobile-fs-btn'),
  document.querySelector('.controls-legend'),
  document.getElementById('mobile-controls'),
];
const elModeSelect = document.getElementById('mode-select') as HTMLSelectElement | null;
const elDiffSelect = document.getElementById('diff-select') as HTMLSelectElement | null;
const elGfxSelect = document.getElementById('gfx-select') as HTMLSelectElement | null;
const elMenuToggle = document.getElementById('menu-toggle-btn');
const elTopLeftBar = document.getElementById('top-left-bar');

const config = DEFAULT_GAME_CONFIG;

if (elChargeGreenZone) {
  elChargeGreenZone.style.left = `${(config.hitModel.powerGreenMin * 100).toFixed(1)}%`;
  elChargeGreenZone.style.width = `${((config.hitModel.powerGreenMax - config.hitModel.powerGreenMin) * 100).toFixed(1)}%`;
}
if (elChargeOverZone) {
  elChargeOverZone.style.left = `${(config.hitModel.powerGreenMax * 100).toFixed(1)}%`;
  elChargeOverZone.style.width = `${((1 - config.hitModel.powerGreenMax) * 100).toFixed(1)}%`;
}

const isTouchLikely =
  (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
  (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

const GFX_STORAGE_KEY = 'caumay-gfx-preset';
function loadInitialPreset(): GraphicsPreset {
  try {
    const saved = window.localStorage.getItem(GFX_STORAGE_KEY);
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return isTouchLikely ? 'medium' : 'high';
}

let currentPreset: GraphicsPreset = loadInitialPreset();
if (elGfxSelect) {
  elGfxSelect.value = currentPreset;
}

const perfScaler = new AdaptiveResolutionScaler(currentPreset, window.devicePixelRatio || 1);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: currentPreset !== 'low',
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(perfScaler.getCurrentDpr());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = perfScaler.getSettings().shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const gl = renderer.getContext();
const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
const glRendererStr = String(
  dbgExt ? gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
);
const isSoftwareWebGL = /SwiftShader|llvmpipe|Software/i.test(glRendererStr);
if (isSoftwareWebGL) {
  currentPreset = 'low';
  if (elGfxSelect) {
    elGfxSelect.value = 'low';
  }
  const lowDpr = perfScaler.setPreset('low', window.devicePixelRatio || 1);
  renderer.setPixelRatio(lowDpr);
  renderer.shadowMap.enabled = false;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1320);
scene.fog = new THREE.Fog(0x0b1320, 28, 78);

if (currentPreset !== 'low' && !isSoftwareWebGL) {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  } catch {
    // Fallback gracefully if PMREM is unavailable
  }
}

const camera = new THREE.PerspectiveCamera(46.5, window.innerWidth / window.innerHeight, 0.08, 100);
scene.add(camera);
const cameraController = new BroadcastCameraController(camera);

const hemiLight = new THREE.HemisphereLight(0x94a3b8, 0x1e293b, 0.42);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff8eb, 1.48);
sunLight.position.set(7, 13, 8);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(
  perfScaler.getSettings().shadowMapSize,
  perfScaler.getSettings().shadowMapSize,
);
sunLight.shadow.bias = -0.0002;
sunLight.shadow.normalBias = 0.02;
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 36;
sunLight.shadow.camera.left = -10;
sunLight.shadow.camera.right = 10;
sunLight.shadow.camera.top = 12;
sunLight.shadow.camera.bottom = -12;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.35);
fillLight.position.set(-8, 6, -3);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xfde68a, 0.45);
rimLight.position.set(0, 7, -11);
scene.add(rimLight);

const courtVisual = createCourtGroup(config);
scene.add(courtVisual.group);

const ballEffects = new BallEffects(config);
ballEffects.setMaxTrailPoints(perfScaler.getSettings().trailSegments);
scene.add(ballEffects.group);

const vfx = new InstancedVfxSystem();
vfx.setQualityScale(perfScaler.getSettings().vfxScale);
scene.add(vfx.mesh);

const aimReticle = createAimReticle();
scene.add(aimReticle.group);

const localPlayerMarker = createLocalPlayerMarker();
scene.add(localPlayerMarker.group);

const serveGuide = createServeGuideVisual(config);
scene.add(serveGuide.line);

const sound = new SoundEngine();

function applyGraphicsPreset(preset: GraphicsPreset): void {
  currentPreset = preset;
  const dpr = perfScaler.setPreset(preset, window.devicePixelRatio || 1);
  const settings = perfScaler.getSettings();
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = settings.shadows;
  sunLight.shadow.mapSize.set(settings.shadowMapSize, settings.shadowMapSize);
  sunLight.shadow.map?.dispose();
  sunLight.shadow.map = null;
  ballEffects.setMaxTrailPoints(settings.trailSegments);
  vfx.setQualityScale(settings.vfxScale);
  try {
    window.localStorage.setItem(GFX_STORAGE_KEY, preset);
  } catch {
    // Ignore storage errors
  }
}

elMenuToggle?.addEventListener('click', () => {
  const isOpen = elTopLeftBar?.classList.toggle('open') ?? false;
  elMenuToggle.setAttribute('aria-expanded', String(isOpen));
});

function closeCompactMenu(): void {
  elTopLeftBar?.classList.remove('open');
  elMenuToggle?.setAttribute('aria-expanded', 'false');
}

elGfxSelect?.addEventListener('change', () => {
  const val = elGfxSelect.value as GraphicsPreset;
  if (val === 'low' || val === 'medium' || val === 'high') {
    applyGraphicsPreset(val);
  }
  elGfxSelect.blur();
  closeCompactMenu();
});

const playerVisuals = new Map<string, LoadedCharacterVisual>();
const prevGrounded = new Map<string, boolean>();
const pendingSpawning = new Set<string>();

let debugVisible = false;
let inLanding = true;
let matchSeed = 2026;
let currentMode: MatchMode = '3v3';
let botSetting: BotDifficulty | 'adaptive' = 'medium';
let botPolicy = new RuleBasedBotPolicy('pro', matchSeed);
let prevState: SimState = createInitialSimState({ seed: matchSeed, mode: '3v3', config });
let currState: SimState = prevState;
let inputSeq = 0;
let bannerText = 'YOUR SERVE — CLICK TO TOSS';
let bannerTimerSec = 0;
let lastServeHighToss = false;
let activeInputLabel = isTouchLikely ? 'Touch' : 'KB+Mouse';
const profileStore = new ProfileStore();

function syncProfileUi(): void {
  const prof = profileStore.getActiveProfile();
  if (elLandingProfileName) {
    elLandingProfileName.textContent = prof.isGuest ? `${prof.username} (Guest)` : prof.username;
  }
  if (elLandingProfileStats) {
    elLandingProfileStats.textContent = `${prof.wins}W - ${prof.losses}L`;
  }
  if (elLandingLoginBtn) {
    elLandingLoginBtn.textContent = prof.isGuest ? 'Sign In / Account' : prof.username;
  }
  if (elAuthLoggedRow && elAuthLoggedName) {
    elAuthLoggedRow.classList.toggle('hidden', prof.isGuest);
    elAuthLoggedName.textContent = `Signed in: ${prof.username}`;
  }
}

syncProfileUi();
cameraController.setAttractMode(true);

function startAttractExhibition(): void {
  matchSeed += 1;
  botPolicy = new RuleBasedBotPolicy('pro', matchSeed + 505);
  prevState = createInitialSimState({ seed: matchSeed, mode: '3v3', config });
  currState = prevState;
  prevGrounded.clear();
  ballEffects.resetTrail(
    new THREE.Vector3(currState.ball.pos.x, currState.ball.pos.y, currState.ball.pos.z),
  );
  ballEffects.setSuperShot(false);
  courtVisual.signalReferee('play', null, 0, 0, 0, 0);
  syncPlayerVisuals(currState);
  lastServeHighToss = false;
}

function setGameplayHudVisible(visible: boolean): void {
  for (const el of elGameplayHudEls) {
    el?.classList.toggle('hud-gameplay-hidden', !visible);
  }
  elLandingScreen?.classList.toggle('hidden', visible);
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  deferredInstallPrompt = ev as BeforeInstallPromptEvent;
  elLandingInstallBtn?.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  elLandingInstallBtn?.classList.add('hidden');
});

elLandingInstallBtn?.addEventListener('click', () => {
  if (!deferredInstallPrompt) return;
  void deferredInstallPrompt.prompt();
  void deferredInstallPrompt.userChoice.then(() => {
    deferredInstallPrompt = null;
    elLandingInstallBtn.classList.add('hidden');
  });
});

function requestImmersiveFullscreen(): void {
  const docEl = document.documentElement;
  if (!document.fullscreenElement && typeof docEl.requestFullscreen === 'function') {
    void docEl
      .requestFullscreen()
      .then(() => {
        const ori = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
        return ori?.lock?.('landscape');
      })
      .catch(() => {
        // Ignore fullscreen/orientation lock errors on unsupported browsers
      });
  }
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => undefined);
  } else {
    requestImmersiveFullscreen();
  }
}

function enterGame(opts: { asGuest?: boolean; openOnline?: boolean } = {}): void {
  if (isTouchLikely || touchInput.isActive()) {
    requestImmersiveFullscreen();
  }
  if (opts.asGuest) {
    profileStore.playAsGuest();
    syncProfileUi();
  }
  inLanding = false;
  cameraController.setAttractMode(false);
  setGameplayHudVisible(true);
  if (elModeSelect) elModeSelect.value = currentMode;
  if (elDiffSelect) elDiffSelect.value = botSetting;
  syncTeamScoreLabels(false);
  restartMatch();
  if (opts.openOnline) {
    elOnlineModal?.classList.remove('hidden');
  }
}

function returnToLanding(): void {
  if (onlineClient.isInRoom()) {
    onlineClient.disconnect();
  }
  elOnlineModal?.classList.add('hidden');
  inLanding = true;
  cameraController.setLocalTeam('A');
  cameraController.setAttractMode(true);
  setGameplayHudVisible(false);
  syncProfileUi();
  startAttractExhibition();
}

function rebuildBotPolicy(): void {
  const baseDiff: BotDifficulty = botSetting === 'adaptive' ? 'medium' : botSetting;
  botPolicy = new RuleBasedBotPolicy(baseDiff, matchSeed + 101, {
    adaptive: botSetting === 'adaptive',
  });
}

function restartMatch(): void {
  if (onlineClient.isInRoom()) {
    onlineClient.disconnect();
  }
  lastKnownHumanRole = null;
  matchSeed += 1;
  rebuildBotPolicy();
  prevState = createInitialSimState({ seed: matchSeed, mode: currentMode, config });
  currState = prevState;
  prevGrounded.clear();
  ballEffects.resetTrail(
    new THREE.Vector3(currState.ball.pos.x, currState.ball.pos.y, currState.ball.pos.z),
  );
  ballEffects.setSuperShot(false);
  courtVisual.signalReferee('play', null, 0, 0, 0, 0);
  syncPlayerVisuals(currState);
  bannerText = `${currentMode.toUpperCase()} (${botSetting.toUpperCase()}) — ${touchInput.isActive() ? 'TAP KICK TO TOSS' : 'CLICK TO TOSS'}`;
  bannerTimerSec = 2.0;
  lastServeHighToss = false;
}

elModeSelect?.addEventListener('change', () => {
  const val = elModeSelect.value as MatchMode;
  if (val === '1v1' || val === '2v2' || val === '3v3') {
    if (onlineClient.isInRoom()) {
      elModeSelect.value = currentMode;
      if (val !== currentMode) {
        onlineClient.proposeMatchChange('change_mode', val);
      }
    } else {
      currentMode = val;
      restartMatch();
    }
  }
  elModeSelect.blur();
  closeCompactMenu();
});

elDiffSelect?.addEventListener('change', () => {
  const val = elDiffSelect.value as BotDifficulty | 'adaptive';
  if (onlineClient.isInRoom()) {
    elDiffSelect.value = botSetting;
    bannerText = 'ONLINE MATCH — KHÔNG THỂ ĐỔI ĐỘ KHÓ BOT';
    bannerTimerSec = 1.6;
  } else {
    botSetting = val;
    restartMatch();
  }
  elDiffSelect.blur();
  closeCompactMenu();
});

function syncMuteUi(): void {
  if (!elMuteBtn) return;
  const muted = sound.isMuted();
  elMuteBtn.textContent = muted ? 'SFX OFF' : 'SFX ON';
  elMuteBtn.classList.toggle('muted', muted);
}

elMuteBtn?.addEventListener('click', () => {
  sound.unlock();
  sound.toggleMute();
  syncMuteUi();
});

elRestartBtn?.addEventListener('click', () => {
  if (onlineClient.isInRoom()) {
    onlineClient.proposeMatchChange('restart', currentMode);
  } else {
    restartMatch();
  }
  closeCompactMenu();
});

elHomeBtn?.addEventListener('click', () => {
  returnToLanding();
  closeCompactMenu();
});

elFsBtn?.addEventListener('click', () => {
  toggleFullscreen();
  closeCompactMenu();
});

elMobileFsBtn?.addEventListener('click', () => {
  toggleFullscreen();
});

let authMode: 'login' | 'register' = 'login';
function syncAuthModalMode(mode: 'login' | 'register'): void {
  authMode = mode;
  elAuthTabLogin?.classList.toggle('active', mode === 'login');
  elAuthTabRegister?.classList.toggle('active', mode === 'register');
  if (elAuthSubmitBtn) {
    elAuthSubmitBtn.textContent = mode === 'login' ? 'Sign In' : 'Create Account';
  }
  elAuthError?.classList.add('hidden');
}

elLandingLoginBtn?.addEventListener('click', () => {
  syncAuthModalMode('login');
  elAuthModal?.classList.remove('hidden');
});
elAuthCloseBtn?.addEventListener('click', () => elAuthModal?.classList.add('hidden'));
elAuthTabLogin?.addEventListener('click', () => syncAuthModalMode('login'));
elAuthTabRegister?.addEventListener('click', () => syncAuthModalMode('register'));
elAuthGuestBtn?.addEventListener('click', () => {
  profileStore.playAsGuest();
  syncProfileUi();
  elAuthModal?.classList.add('hidden');
});
elAuthLogoutBtn?.addEventListener('click', () => {
  profileStore.logoutToGuest();
  syncProfileUi();
  elAuthModal?.classList.add('hidden');
});

elAuthSubmitBtn?.addEventListener('click', async () => {
  const username = elAuthUsername?.value ?? '';
  const password = elAuthPassword?.value ?? '';
  const localRes =
    authMode === 'login'
      ? profileStore.loginLocal(username, password)
      : profileStore.registerLocal(username, password);
  if (localRes.ok) {
    syncProfileUi();
    syncTeamScoreLabels(onlineClient.isInRoom());
    elAuthModal?.classList.add('hidden');
    return;
  }

  // Fallback to backend auth API when online server is running on same host or configured WS host
  try {
    const baseHttp = (elOnlineWsUrl?.value || `http://${window.location.hostname}:2567`)
      .replace(/^wss:/, 'https:')
      .replace(/^ws:/, 'http:')
      .replace(/\/+$/, '');
    const res = await fetch(`${baseHttp}/api/auth/${authMode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (res.ok) {
      const data = (await res.json()) as { username: string };
      profileStore.setAuthenticatedAccount(data.username);
      syncProfileUi();
      syncTeamScoreLabels(onlineClient.isInRoom());
      elAuthModal?.classList.add('hidden');
      return;
    }
    const errBody = (await res.json()) as { error?: string };
    if (elAuthError) {
      elAuthError.textContent = errBody.error ?? localRes.error;
      elAuthError.classList.remove('hidden');
    }
  } catch {
    if (elAuthError) {
      elAuthError.textContent = localRes.error;
      elAuthError.classList.remove('hidden');
    }
  }
});

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-landing-mode]')) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.landingMode as MatchMode;
    if (mode === '1v1' || mode === '2v2' || mode === '3v3') {
      currentMode = mode;
      for (const b of document.querySelectorAll('[data-landing-mode]')) {
        b.classList.toggle('active', b === btn);
      }
    }
  });
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-landing-diff]')) {
  btn.addEventListener('click', () => {
    const diff = btn.dataset.landingDiff as BotDifficulty;
    if (diff === 'easy' || diff === 'medium' || diff === 'hard' || diff === 'pro') {
      botSetting = diff;
      for (const b of document.querySelectorAll('[data-landing-diff]')) {
        b.classList.toggle('active', b === btn);
      }
    }
  });
}

elLandingPlayBtn?.addEventListener('click', () => enterGame({ asGuest: false }));
elLandingGuestBtn?.addEventListener('click', () => enterGame({ asGuest: true }));
elLandingOnlineBtn?.addEventListener('click', () =>
  enterGame({ asGuest: false, openOnline: true }),
);

function toggleCameraMode(): void {
  const next = cameraController.toggleMode();
  const isAction = next === 'fps';
  if (elCamBtn) {
    elCamBtn.textContent = isAction ? 'CAM: ACTION' : 'CAM: HIGH';
    elCamBtn.classList.toggle('fps-active', isAction);
  }
  bannerText = isAction
    ? 'ACTION FOLLOW POV — SCROLL TO ZOOM • V TO SWITCH'
    : 'OVERHEAD BROADCAST POV (HIGH)';
  bannerTimerSec = 1.6;
}

elCamBtn?.addEventListener('click', () => {
  toggleCameraMode();
  closeCompactMenu();
});

window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
window.addEventListener('keydown', () => sound.unlock(), { once: true });

function syncPlayerVisuals(state: SimState): void {
  const activeIds = new Set(state.players.map((p) => p.id));
  for (const [id, vis] of playerVisuals.entries()) {
    if (!activeIds.has(id)) {
      scene.remove(vis.rig.root);
      playerVisuals.delete(id);
    }
  }
  for (const p of state.players) {
    if (!playerVisuals.has(p.id) && !pendingSpawning.has(p.id)) {
      pendingSpawning.add(p.id);
      const basePalette = p.team === 'A' ? TEAM_A_PALETTE : TEAM_B_PALETTE;
      const num = p.role === 'tekong' ? '07' : p.role === 'feeder' ? '03' : '11';
      const glbUrl = p.team === 'A' ? '/models/player_a.glb' : '/models/player_b.glb';
      void loadCharacterVisual({ ...basePalette, number: num }, glbUrl, p.role, p.team, {
        maxTextureSize:
          isSoftwareWebGL || currentPreset === 'low' ? 512 : isTouchLikely ? 512 : 1024,
        simplifiedMaterial: isSoftwareWebGL || currentPreset === 'low',
        castMeshShadow: !isSoftwareWebGL && currentPreset !== 'low',
        recolorForTeamB: false,
      }).then((vis) => {
        pendingSpawning.delete(p.id);
        if (!currState.players.some((cp) => cp.id === p.id)) {
          return;
        }
        scene.add(vis.rig.root);
        playerVisuals.set(p.id, vis);
      });
    }
  }
}

syncPlayerVisuals(currState);

const kbInput = new KeyboardMouseInput(
  canvas,
  camera,
  config,
  () => {
    debugVisible = !debugVisible;
    elDebugOverlay?.classList.toggle('hidden', !debugVisible);
  },
  () => {
    sound.unlock();
    sound.toggleMute();
    syncMuteUi();
  },
  () => {
    toggleCameraMode();
  },
  (delta) => {
    if (!inLanding) {
      cameraController.adjustZoom(delta);
    }
  },
);

const touchInput = new TouchInputController(config);
let touchHudLayout: TouchHudLayout = loadTouchHudLayout();
touchInput.applyHudLayout(touchHudLayout);

let hudEditing = false;
let hudControlsWereHidden = false;
let draftHudLayout: TouchHudLayout = cloneTouchHudLayout(touchHudLayout);
let selectedHudControl: TouchControlId = 'trap';
let hudDragPointerId: number | null = null;
let hudDragStartX = 0;
let hudDragStartY = 0;
let hudDragOrigDx = 0;
let hudDragOrigDy = 0;

const HUD_CONTROL_ELEMENTS: ReadonlyArray<readonly [TouchControlId, string, HTMLElement | null]> = [
  ['joystick', 'JOYSTICK', elTouchJoystick],
  ['kick', 'KICK', elTouchKick],
  ['jump', 'JUMP', elTouchJump],
  ['trap', 'TRAP', elTouchTrap],
  ['dive', 'DIVE', elTouchDive],
];

function selectHudControl(id: TouchControlId): void {
  selectedHudControl = id;
  for (const [ctrlId, label, el] of HUD_CONTROL_ELEMENTS) {
    el?.classList.toggle('hud-edit-selected', ctrlId === id);
    if (ctrlId === id && elHudEditTarget) {
      elHudEditTarget.textContent = `KÉO NÚT: ${label}`;
    }
  }
  const cur = draftHudLayout[id];
  if (elHudScaleSlider) {
    elHudScaleSlider.value = cur.scale.toFixed(2);
  }
  if (elHudScaleVal) {
    elHudScaleVal.textContent = `${Math.round(cur.scale * 100)}%`;
  }
}

function setHudEditMode(enabled: boolean): void {
  hudEditing = enabled;
  hudDragPointerId = null;
  touchInput.setEditMode(enabled);
  elMobileControls?.classList.toggle('editing', enabled);
  elHudEditorBar?.classList.toggle('hidden', !enabled);

  if (enabled) {
    hudControlsWereHidden = elMobileControls?.classList.contains('hidden') ?? false;
    elMobileControls?.classList.remove('hidden');
    draftHudLayout = cloneTouchHudLayout(touchHudLayout);
    touchInput.applyHudLayout(draftHudLayout);
    selectHudControl('trap');
  } else {
    for (const [, , el] of HUD_CONTROL_ELEMENTS) {
      el?.classList.remove('hud-edit-selected');
    }
    if (hudControlsWereHidden && !touchInput.isActive()) {
      elMobileControls?.classList.add('hidden');
    }
  }
}

elEditHudBtn?.addEventListener('click', () => {
  setHudEditMode(!hudEditing);
  closeCompactMenu();
});

for (const [ctrlId, , el] of HUD_CONTROL_ELEMENTS) {
  el?.addEventListener('pointerdown', (ev) => {
    if (!hudEditing) {
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    selectHudControl(ctrlId);
    hudDragPointerId = ev.pointerId;
    hudDragStartX = ev.clientX;
    hudDragStartY = ev.clientY;
    hudDragOrigDx = draftHudLayout[ctrlId].dx;
    hudDragOrigDy = draftHudLayout[ctrlId].dy;
  });
}

window.addEventListener('pointermove', (ev) => {
  if (!hudEditing || ev.pointerId !== hudDragPointerId) {
    return;
  }
  const cur = draftHudLayout[selectedHudControl];
  draftHudLayout[selectedHudControl] = sanitizeControlLayout({
    dx: hudDragOrigDx + (ev.clientX - hudDragStartX),
    dy: hudDragOrigDy + (ev.clientY - hudDragStartY),
    scale: cur.scale,
  });
  touchInput.applyHudLayout(draftHudLayout);
});

window.addEventListener('pointerup', (ev) => {
  if (ev.pointerId === hudDragPointerId) {
    hudDragPointerId = null;
  }
});

window.addEventListener('pointercancel', (ev) => {
  if (ev.pointerId === hudDragPointerId) {
    hudDragPointerId = null;
  }
});

elHudScaleSlider?.addEventListener('input', () => {
  if (!hudEditing) {
    return;
  }
  const val = Number.parseFloat(elHudScaleSlider.value);
  const cur = draftHudLayout[selectedHudControl];
  draftHudLayout[selectedHudControl] = sanitizeControlLayout({
    dx: cur.dx,
    dy: cur.dy,
    scale: val,
  });
  if (elHudScaleVal) {
    elHudScaleVal.textContent = `${Math.round(draftHudLayout[selectedHudControl].scale * 100)}%`;
  }
  touchInput.applyHudLayout(draftHudLayout);
});

elHudSaveBtn?.addEventListener('click', () => {
  touchHudLayout = saveTouchHudLayout(draftHudLayout);
  touchInput.applyHudLayout(touchHudLayout);
  setHudEditMode(false);
  bannerText = 'ĐÃ LƯU BỐ CỤC NÚT CẢM ỨNG!';
  bannerTimerSec = 1.8;
});

elHudResetBtn?.addEventListener('click', () => {
  draftHudLayout = resetTouchHudLayout();
  touchHudLayout = cloneTouchHudLayout(draftHudLayout);
  touchInput.applyHudLayout(draftHudLayout);
  selectHudControl(selectedHudControl);
  bannerText = 'ĐÃ ĐẶT LẠI VỊ TRÍ NÚT MẶC ĐỊNH';
  bannerTimerSec = 1.6;
});

elHudCancelBtn?.addEventListener('click', () => {
  touchInput.applyHudLayout(touchHudLayout);
  setHudEditMode(false);
});

const gamepadInput = new GamepadInput();
const netReconciler = new ClientNetReconciler();
let localTeam: 'A' | 'B' = 'A';
let lastOnlineEventTick = -1;

const devPorts = new Set(['5173', '5175', '4173']);
const defaultWsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const defaultWsHost = window.location.hostname || 'localhost';
if (elOnlineWsUrl && !elOnlineWsUrl.value) {
  elOnlineWsUrl.value = devPorts.has(window.location.port)
    ? `${defaultWsProto}//${defaultWsHost}:2567`
    : `${defaultWsProto}//${window.location.host}`;
}

function setLocalControlledTeam(team: 'A' | 'B'): void {
  localTeam = team;
  cameraController.setLocalTeam(team);
  kbInput.setLocalTeam(team);
  touchInput.setLocalTeam(team);
}

function syncTeamScoreLabels(isOnline: boolean): void {
  const playerTag = profileStore.getActiveProfile().username.slice(0, 10).toUpperCase();
  if (!isOnline) {
    if (elTeamNameA) elTeamNameA.textContent = `${playerTag} (A)`;
    if (elTeamNameB) elTeamNameB.textContent = 'BOT (B)';
    return;
  }
  if (elTeamNameA) elTeamNameA.textContent = localTeam === 'A' ? `${playerTag} (A)` : 'OPP (A)';
  if (elTeamNameB) elTeamNameB.textContent = localTeam === 'B' ? `${playerTag} (B)` : 'OPP (B)';
}

let activeProposalId: string | null = null;
let lastKnownHumanRole: PlayerRole | null = null;

function hideProposalModal(): void {
  activeProposalId = null;
  elProposalModal?.classList.add('hidden');
}

const onlineClient = new OnlineGameClient({
  onStatusChange(status, message) {
    const isOnline = status === 'in_room';
    elOnlineBtn?.classList.toggle('online-active', isOnline);
    if (elOnlineStatusText) {
      elOnlineStatusText.textContent =
        message ??
        (isOnline ? `In Room ${onlineClient.getRoomCode()}` : 'Offline (Playing vs Bots)');
    }
    if (elOnlineRoomInfo && elOnlineRoomBadge) {
      elOnlineRoomInfo.classList.toggle('hidden', !isOnline);
      elOnlineRoomBadge.textContent = `ROOM: ${onlineClient.getRoomCode()} (${onlineClient.getTeam()})`;
    }
    if (status === 'offline') {
      hideProposalModal();
      setLocalControlledTeam('A');
      syncTeamScoreLabels(false);
      elOnlinePill?.classList.add('hidden');
    }
  },
  onRoomJoined(msg) {
    hideProposalModal();
    lastKnownHumanRole = null;
    currentMode = msg.mode;
    if (elModeSelect) {
      elModeSelect.value = msg.mode;
    }
    lastOnlineEventTick = msg.snapshot.tick;
    setLocalControlledTeam(msg.team);
    syncTeamScoreLabels(true);
    netReconciler.initFromSnapshot(msg.snapshot, msg.slotPlayerId, performance.now());
    prevState = msg.snapshot;
    currState = msg.snapshot;
    prevGrounded.clear();
    ballEffects.resetTrail(
      new THREE.Vector3(msg.snapshot.ball.pos.x, msg.snapshot.ball.pos.y, msg.snapshot.ball.pos.z),
    );
    ballEffects.setSuperShot(msg.snapshot.ball.isPowerShot);
    syncPlayerVisuals(msg.snapshot);
    bannerText = `ROOM ${msg.roomCode} (${msg.mode.toUpperCase()}) — TEAM ${msg.team}`;
    bannerTimerSec = 2.0;
    elOnlineModal?.classList.add('hidden');
  },
  onMatchChangeProposed(proposal) {
    activeProposalId = proposal.proposalId;
    const isRequester = proposal.requestedByPlayerId === onlineClient.getSlotPlayerId();
    const actionLabel =
      proposal.kind === 'change_mode'
        ? `Đổi sang chế độ ${proposal.mode.toUpperCase()} & đấu lại`
        : `Đấu lại trận (${proposal.mode.toUpperCase()})`;
    if (elProposalTitle) {
      elProposalTitle.textContent = isRequester ? 'ĐANG CHỜ ĐỐI THỦ...' : 'ĐỀ NGHỊ TRẬN ĐẤU MỚI';
    }
    if (elProposalDesc) {
      elProposalDesc.textContent = isRequester
        ? `Bạn đã gửi yêu cầu: ${actionLabel}. Đang chờ đối thủ xác nhận...`
        : `Team ${proposal.requestedByTeam} muốn: ${actionLabel}. Bạn có đồng ý không?`;
    }
    if (elProposalAcceptBtn) {
      elProposalAcceptBtn.classList.toggle('hidden', isRequester);
      elProposalAcceptBtn.disabled = isRequester;
    }
    if (elProposalDeclineBtn) {
      elProposalDeclineBtn.textContent = isRequester ? 'Hủy yêu cầu' : 'Từ chối';
    }
    elProposalModal?.classList.remove('hidden');
  },
  onMatchChangeResolved(res) {
    hideProposalModal();
    if (res.accepted) {
      bannerText =
        res.kind === 'change_mode'
          ? `ĐÃ ĐỔI SANG ${res.mode.toUpperCase()} — TRẬN MỚI BẮT ĐẦU!`
          : 'HAI BÊN ĐỒNG Ý — ĐẤU LẠI TỪ ĐẦU!';
    } else {
      bannerText = 'YÊU CẦU ĐỔI / ĐẤU LẠI ĐÃ BỊ TỪ CHỐI';
    }
    bannerTimerSec = 2.0;
  },
  onSnapshot(msg) {
    netReconciler.onServerSnapshot(
      msg.state,
      msg.lastProcessedSeq,
      msg.serverTimeMs,
      performance.now(),
      config,
    );
    currState = msg.state;
    prevState = msg.state;
    syncPlayerVisuals(msg.state);
    const freshEvents = msg.events.filter((ev) => ev.tick > lastOnlineEventTick);
    if (freshEvents.length > 0) {
      lastOnlineEventTick = msg.tick;
      handleSimEvents(freshEvents, msg.state);
    }
  },
  onError(message) {
    if (elOnlineStatusText) {
      elOnlineStatusText.textContent = `Error: ${message}`;
    }
    bannerText = `NET ERROR: ${message}`;
    bannerTimerSec = 2.2;
  },
});

elOnlineBtn?.addEventListener('click', () => {
  elOnlineModal?.classList.toggle('hidden');
  closeCompactMenu();
});

elOnlineCloseBtn?.addEventListener('click', () => {
  elOnlineModal?.classList.add('hidden');
});

elOnlineQuickBtn?.addEventListener('click', () => {
  const url = elOnlineWsUrl?.value.trim() || `${defaultWsProto}//${defaultWsHost}:2567`;
  const diff = botSetting === 'adaptive' ? 'medium' : botSetting;
  onlineClient.quickMatch(url, currentMode, diff);
});

elOnlineCreateBtn?.addEventListener('click', () => {
  const url = elOnlineWsUrl?.value.trim() || `${defaultWsProto}//${defaultWsHost}:2567`;
  const diff = botSetting === 'adaptive' ? 'medium' : botSetting;
  onlineClient.createRoom(url, currentMode, diff);
});

elOnlineJoinBtn?.addEventListener('click', () => {
  const url = elOnlineWsUrl?.value.trim() || `${defaultWsProto}//${defaultWsHost}:2567`;
  const code = elOnlineRoomCode?.value.trim() ?? '';
  onlineClient.joinRoom(url, code);
});

elOnlineCopyBtn?.addEventListener('click', () => {
  const code = onlineClient.getRoomCode();
  if (code && navigator.clipboard) {
    void navigator.clipboard.writeText(code);
    if (elOnlineCopyBtn) {
      elOnlineCopyBtn.textContent = 'Copied!';
      window.setTimeout(() => {
        if (elOnlineCopyBtn) elOnlineCopyBtn.textContent = 'Copy Code';
      }, 1200);
    }
  }
});

elOnlineLeaveBtn?.addEventListener('click', () => {
  hideProposalModal();
  onlineClient.disconnect();
  restartMatch();
  elOnlineModal?.classList.add('hidden');
});

elProposalAcceptBtn?.addEventListener('click', () => {
  if (activeProposalId) {
    onlineClient.respondMatchChange(activeProposalId, true);
    hideProposalModal();
  }
});

elProposalDeclineBtn?.addEventListener('click', () => {
  if (activeProposalId) {
    onlineClient.respondMatchChange(activeProposalId, false);
    hideProposalModal();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const tmpContactPos = new THREE.Vector3();
const tmpNetPos = new THREE.Vector3();
const tmpGroundPos = new THREE.Vector3();
let lastGroundInBounds: boolean | null = null;

function handleSimEvents(events: readonly SimEvent[], stateAfter: SimState): void {
  for (const ev of events) {
    if (ev.type === 'SERVE_TOSSED') {
      lastGroundInBounds = null;
      lastServeHighToss = ev.highToss;
      const server = stateAfter.players.find((p) => p.team === ev.team && p.role === 'tekong');
      if (server) {
        playerVisuals.get(server.id)?.animator.playState('serve_toss', 0.05);
      }
    } else if (ev.type === 'BALL_HIT') {
      const hitter = stateAfter.players.find((p) => p.id === ev.playerId);
      const quality = ev.timing.toUpperCase();
      const isJumpServe = ev.actionType === 'serve' && hitter && !hitter.grounded;
      if (ev.superKick) {
        bannerText = isJumpServe ? '🔥 JUMP VOLLEY POWER SERVE!' : '🔥 POWER KICK!';
      } else if (isJumpServe) {
        bannerText = `${quality} JUMP VOLLEY SERVE!`;
      } else if (ev.actionType === 'block') {
        bannerText = 'MONSTER BLOCK! (CHẮN BÓNG!)';
      } else if (ev.actionType === 'dive') {
        bannerText = 'CLUTCH DIVE SAVE! (CỨU CẦU!)';
      } else if (ev.actionType === 'spike' && hitter) {
        const spikeName = hitter.actionState === 'spike_bicycle' ? 'SUNBACK SPIKE!' : 'ROLL SPIKE!';
        bannerText = `${quality} ${spikeName}`;
      } else if (
        ev.bodyPart === 'chest' &&
        (ev.actionType === 'receive' || ev.actionType === 'set')
      ) {
        bannerText = `${quality} CHEST TRAP! (ĐỠ NGỰC)`;
      } else {
        bannerText = `${quality} ${ev.actionType.toUpperCase()} (${ev.bodyPart.toUpperCase()})`;
      }
      bannerTimerSec = 1.1;

      tmpContactPos.set(stateAfter.ball.pos.x, stateAfter.ball.pos.y, stateAfter.ball.pos.z);
      const isSpike = ev.actionType === 'spike';
      const isBlock = ev.actionType === 'block';

      ballEffects.setSuperShot(ev.superKick);
      ballEffects.triggerSquash(ev.superKick || isSpike || isBlock ? 0.44 : 0.28);
      vfx.emitHitBurst(tmpContactPos, ev.timing, ev.superKick || isSpike || isBlock);
      if (ev.superKick) {
        vfx.emitHitBurst(tmpContactPos, 'perfect', true);
      }
      if (!inLanding) {
        sound.playHit(tmpContactPos.x, ev.actionType, ev.timing, ev.superKick);
      }

      const localSlotId = onlineClient.isInRoom() ? onlineClient.getSlotPlayerId() : 'A_tekong';
      if (
        !inLanding &&
        (ev.playerId === localSlotId || (!onlineClient.isInRoom() && hitter && !hitter.isBot))
      ) {
        triggerHaptic(
          ev.superKick || isSpike || isBlock
            ? 'spike'
            : ev.timing === 'perfect'
              ? 'perfect'
              : 'hit',
        );
      }

      if (!inLanding) {
        if (ev.superKick) {
          cameraController.addShake(0.58);
          cameraController.triggerHitStop(0.052);
          cameraController.triggerSlowMo(0.55, 0.14);
        } else if (isSpike || isBlock) {
          cameraController.addShake(isBlock ? 0.42 : 0.45);
          cameraController.triggerHitStop(0.042);
          cameraController.triggerSlowMo(0.45, 0.2);
        } else if (ev.timing === 'perfect') {
          cameraController.addShake(0.18);
        }
      }

      const hitterForAnim = hitter;
      const vis = playerVisuals.get(ev.playerId);
      if (hitterForAnim && vis) {
        const clipName = selectAnimationClipName(hitterForAnim, ev.bodyPart);
        vis.rig.setMood('focus');
        if (
          ev.superKick ||
          isSpike ||
          isBlock ||
          ev.actionType === 'serve' ||
          ev.timing === 'perfect'
        ) {
          vis.rig.triggerFootFlash(
            ev.superKick ? 0xff3b30 : isBlock ? 0x38bdf8 : isSpike ? 0xf97316 : 0xfacc15,
          );
        }
        const contactNorm = ANIMATION_CONTACT_TIMES[clipName] ?? 0.38;
        const startOffsetNorm = Math.max(0.06, contactNorm - 0.07);
        vis.animator.triggerStrike(
          clipName,
          ev.bodyPart,
          tmpContactPos,
          () => {
            // Contact-frame animation event hook
          },
          startOffsetNorm,
        );
      }
    } else if (ev.type === 'NET_CONTACT') {
      tmpNetPos.set(ev.pos.x, ev.pos.y, ev.pos.z);
      vfx.emitNetSpark(tmpNetPos, ev.tape);
      courtVisual.triggerNetImpact(ev.pos.x, ev.pos.y, stateAfter.ball.vel.z);
      if (!inLanding) {
        sound.playNet(ev.pos.x, ev.tape);
        cameraController.addShake(ev.tape ? 0.22 : 0.1);
      }
    } else if (ev.type === 'BALL_GROUND') {
      lastGroundInBounds = ev.inBounds;
      ballEffects.setSuperShot(false);
      tmpGroundPos.set(ev.pos.x, 0.05, ev.pos.z);
      vfx.emitDustPuff(tmpGroundPos, 10);
      if (!inLanding) {
        sound.playBounce(ev.pos.x);
      }
      ballEffects.triggerSquash(0.32);
    } else if (ev.type === 'FAULT') {
      if (ev.fault === 'BALL_OUT') {
        lastGroundInBounds = false;
      }
      bannerText = `${ev.fault.replace(/_/g, ' ')} — TEAM ${ev.offendingTeam}`;
      bannerTimerSec = 1.5;
      if (!inLanding) {
        sound.playWhistle(true);
      }
    } else if (ev.type === 'POINT_SCORED') {
      const refCall =
        lastGroundInBounds === false
          ? 'out'
          : stateAfter.rally.lastFault !== null && stateAfter.rally.lastFault !== 'BALL_OUT'
            ? 'fault'
            : 'in';
      courtVisual.signalReferee(
        refCall,
        ev.scoringTeam,
        ev.pointsA,
        ev.pointsB,
        stateAfter.score.setsA,
        stateAfter.score.setsB,
      );
      const callBadge = refCall === 'out' ? '✕ OUT' : refCall === 'fault' ? '! FAULT' : '✓ IN';
      bannerText = `${callBadge} — POINT TEAM ${ev.scoringTeam}! (${ev.pointsA} - ${ev.pointsB})`;
      lastGroundInBounds = null;
      bannerTimerSec = 1.6;
      if (!inLanding) {
        sound.playWhistle(false);
        sound.playCheer(false);
      }
      courtVisual.triggerCrowdCheer(1.6);
      for (const p of stateAfter.players) {
        playerVisuals.get(p.id)?.rig.setMood(p.team === ev.scoringTeam ? 'happy' : 'sad');
      }
    } else if (ev.type === 'SET_WON') {
      bannerText = `SET ${ev.setNumber} WON BY TEAM ${ev.winningTeam}!`;
      bannerTimerSec = 2.4;
      if (!inLanding) {
        sound.playCheer(true);
      }
      courtVisual.triggerCrowdCheer(2.6);
    } else if (ev.type === 'MATCH_WON') {
      if (inLanding) {
        startAttractExhibition();
        return;
      }
      profileStore.recordMatchResult(ev.winningTeam === localTeam);
      syncProfileUi();
      bannerText = `TEAM ${ev.winningTeam} WINS THE MATCH! CLICK RESTART TO PLAY AGAIN`;
      bannerTimerSec = 999;
      sound.playCheer(true);
      courtVisual.triggerCrowdCheer(4.0);
    }
  }
}

function getMergedAimPreview(): {
  readonly x: number;
  readonly z: number;
  readonly charge: number;
  readonly isOwnHalf: boolean;
  readonly charging: boolean;
} {
  if (touchInput.isActive() && (touchInput.hasAimOverride() || touchInput.hasMovementOrAction())) {
    return touchInput.getAimPreview();
  }
  return kbInput.getAimPreview();
}

function consumeHumanInput(tick: number, seq: number): PlayerInput {
  const gp = gamepadInput.poll(tick, seq, config);
  const tIn = touchInput.consumeFrameInput(tick, seq);
  const kIn = kbInput.consumeFrameInput(tick, seq);

  if (gp) {
    activeInputLabel = 'Gamepad';
    return gp;
  }

  const touchUsed =
    touchInput.isActive() &&
    (Math.hypot(tIn.moveX, tIn.moveZ) > 0.05 ||
      tIn.actionPressed ||
      tIn.actionHeld ||
      tIn.actionReleased ||
      tIn.jumpPressed ||
      tIn.divePressed ||
      tIn.trapPressed);

  if (touchUsed) {
    activeInputLabel = 'Touch';
    if (tIn.divePressed) {
      triggerHaptic('dive');
    }
    return tIn;
  }

  if (touchInput.isActive() && touchInput.hasAimOverride()) {
    return {
      ...kIn,
      aimX: tIn.aimX,
      aimZ: tIn.aimZ,
    };
  }

  if (
    Math.hypot(kIn.moveX, kIn.moveZ) > 0.05 ||
    kIn.actionPressed ||
    kIn.jumpPressed ||
    kIn.trapPressed
  ) {
    activeInputLabel = 'KB+Mouse';
  }
  return kIn;
}

function updateHud(state: SimState, fps: number, frameMs: number): void {
  if (elPtsA) elPtsA.textContent = String(state.score.pointsA);
  if (elPtsB) elPtsB.textContent = String(state.score.pointsB);
  if (elSetsA) elSetsA.textContent = String(state.score.setsA);
  if (elSetsB) elSetsB.textContent = String(state.score.setsB);
  if (elSetLabel) elSetLabel.textContent = `SET ${state.score.currentSet}`;

  const localSlotId = onlineClient.isInRoom() ? onlineClient.getSlotPlayerId() : 'A_tekong';
  const humanState = state.players.find((p) => p.id === localSlotId);

  if (!inLanding && state.mode !== '1v1' && humanState) {
    if (lastKnownHumanRole !== null && lastKnownHumanRole !== humanState.role) {
      if (humanState.role === 'striker') {
        bannerText = '🔄 XOAY VỊ TRÍ: CHỦ CÔNG (STRIKER) — LÊN LƯỚI ĐẬP BÓNG!';
      } else if (humanState.role === 'feeder') {
        bannerText = '🔄 XOAY VỊ TRÍ: CHUYỀN HAI (FEEDER) — LƯỚI TRÁI!';
      } else {
        bannerText = '🔄 XOAY VỊ TRÍ: PHÁT BÓNG (TEKONG)!';
      }
      bannerTimerSec = 2.4;
    }
    lastKnownHumanRole = humanState.role;
  } else if (inLanding || state.mode === '1v1') {
    lastKnownHumanRole = null;
  }

  if (elTouchLabel) {
    const t = state.rally.touchCount;
    const maxT = config.rules.maxTouchesPerSide;
    const roleTag = state.mode !== '1v1' && humanState ? ` • ${humanState.role.toUpperCase()}` : '';
    elTouchLabel.textContent =
      t >= maxT && state.rally.touchingTeam === localTeam
        ? `TOUCH ${t}/${maxT} SEND!${roleTag}`
        : `TOUCH ${t}/${maxT}${roleTag}`;
    elTouchLabel.classList.toggle('warn', t === 2 && state.rally.touchingTeam === localTeam);
    elTouchLabel.classList.toggle('final', t >= maxT && state.rally.touchingTeam === localTeam);
  }

  elServeDotA?.classList.toggle('active', state.score.servingTeam === 'A');
  elServeDotB?.classList.toggle('active', state.score.servingTeam === 'B');

  const isOnline = onlineClient.isInRoom();
  if (elOnlinePill) {
    if (isOnline) {
      const ping = onlineClient.getPingMs();
      elOnlinePill.textContent = `ONLINE • ${onlineClient.getRoomCode()} • ${ping > 0 ? `${ping} ms` : '... ms'} • TEAM ${localTeam}`;
      elOnlinePill.classList.remove('hidden');
    } else {
      elOnlinePill.classList.add('hidden');
    }
  }

  const touchMode = touchInput.isActive();
  const oppTeam: 'A' | 'B' = localTeam === 'A' ? 'B' : 'A';
  const incomingEnemyPower =
    state.phase === 'RALLY' &&
    state.ball.inPlay &&
    state.ball.isPowerShot &&
    state.ball.lastTouchTeam === oppTeam;
  elBtnDive?.classList.toggle('urgent', incomingEnemyPower);

  const isHumanServer = !humanState || humanState.role === 'tekong';
  if (elBanner) {
    if (incomingEnemyPower) {
      elBanner.textContent = touchMode
        ? '🔥 POWER KICK! TAP DIVE TO SAVE!'
        : '🔥 POWER KICK! PRESS E TO DIVE SAVE!';
      elBanner.classList.remove('hidden');
    } else if (
      state.phase === 'PRE_SERVE' &&
      state.score.servingTeam === localTeam &&
      bannerTimerSec <= 0
    ) {
      if (!isHumanServer) {
        elBanner.textContent = 'ĐỒNG ĐỘI PHÁT BÓNG — SẴN SÀNG TẤN CÔNG LƯỚI!';
      } else {
        elBanner.textContent = touchMode
          ? 'YOUR SERVE — TAP KICK TO TOSS'
          : 'YOUR SERVE — CLICK TO TOSS';
      }
      elBanner.classList.remove('hidden');
    } else if (state.phase === 'SERVE_TOSS' && state.score.servingTeam === localTeam) {
      if (!isHumanServer) {
        elBanner.textContent = 'ĐỒNG ĐỘI ĐANG PHÁT — VÀO VỊ TRÍ LƯỚI!';
      } else if (lastServeHighToss) {
        elBanner.textContent = touchMode
          ? '⚡ HIGH TOSS — JUMP + HOLD KICK!'
          : '⚡ HIGH TOSS — SPACE + HOLD CLICK TO VOLLEY!';
      } else {
        elBanner.textContent = touchMode
          ? 'LOW TOSS — STAND & KICK!'
          : 'LOW TOSS — STAND & CLICK TO SERVE!';
      }
      elBanner.classList.remove('hidden');
    } else if (bannerTimerSec > 0) {
      elBanner.textContent = bannerText;
      elBanner.classList.remove('hidden');
    } else {
      elBanner.classList.add('hidden');
    }
  }

  const aim = getMergedAimPreview();
  const zone = evaluatePowerBarZone(aim.charge, config);
  const canShowPowerBar =
    !inLanding &&
    (state.phase === 'SERVE_TOSS' || state.phase === 'RALLY') &&
    !humanState?.ignoreNextRelease;
  const isGreenReady = !aim.isOwnHalf && aim.charging && zone === 'green';
  const isOverCharged = !aim.isOwnHalf && aim.charging && zone === 'over';
  if (elChargeWrap && elChargeFill) {
    if (canShowPowerBar && (aim.charging || aim.charge > 0.01)) {
      const pct = Math.max(0, Math.min(100, aim.charge * 100));
      elChargeWrap.classList.remove('hidden');
      elChargeWrap.classList.toggle('green-zone', isGreenReady);
      elChargeWrap.classList.toggle('over-zone', isOverCharged);
      if (elChargeLabel) {
        if (aim.isOwnHalf) {
          elChargeLabel.textContent = 'SET';
        } else if (isGreenReady) {
          elChargeLabel.textContent = '⚡ GREEN — RELEASE!';
        } else if (isOverCharged) {
          elChargeLabel.textContent = 'OVER!';
        } else if (state.phase === 'SERVE_TOSS' && humanState && !humanState.grounded) {
          elChargeLabel.textContent = 'VOLLEY → GREEN';
        } else {
          elChargeLabel.textContent = 'HOLD → GREEN';
        }
      }
      elChargeFill.style.width = `${pct.toFixed(1)}%`;
      if (elChargeNeedle) {
        elChargeNeedle.style.left = `${pct.toFixed(1)}%`;
      }
    } else {
      elChargeWrap.classList.add('hidden');
      elChargeWrap.classList.remove('green-zone', 'over-zone');
    }
  }

  if (debugVisible && elDebugOverlay) {
    const hash = hashSimState(state);
    const humanVis = playerVisuals.get('A_tekong');
    const clipName = humanVis ? humanVis.animator.getCurrentClip() : '-';
    const botDebug = botPolicy.getDebugInfo('B_tekong');
    const botLine = botDebug
      ? `Bot B_tekong: intent=${botDebug.intent}, mine=${botDebug.calledMine}, eta=${botDebug.interceptTimeSec !== null ? botDebug.interceptTimeSec.toFixed(2) + 's' : '-'}, diff=${botDebug.difficulty}`
      : 'Bot B_tekong: -';
    const tierLabel = perfScaler.isFallback30Fps() ? '30fps-fallback' : '60fps-target';
    elDebugOverlay.textContent = [
      `FPS: ${fps} (${frameMs.toFixed(1)} ms, EMA ${perfScaler.getEmaFrameMs().toFixed(1)} ms)`,
      `GFX: ${currentPreset} | DPR: ${perfScaler.getCurrentDpr().toFixed(2)} | ${tierLabel}`,
      `Mode: ${state.mode} | Net: ${onlineClient.isInRoom() ? `${onlineClient.getRoomCode()} (${onlineClient.getPingMs()}ms, pend=${netReconciler.getPendingInputCount()})` : 'Offline'} | Cam: ${cameraController.getMode() === 'fps' ? `ACTION(${cameraController.getFollowZoom().toFixed(2)}x)` : `HIGH(${cameraController.getTpsZoom().toFixed(2)}x)`} | Input: ${activeInputLabel} | Tick: ${state.tick} | Hash: ${hash}`,
      `Phase: ${state.phase} | Server: ${state.score.servingTeam} (${state.score.servesRemainingInTurn})`,
      `Ball Pos: (${state.ball.pos.x.toFixed(2)}, ${state.ball.pos.y.toFixed(2)}, ${state.ball.pos.z.toFixed(2)})`,
      `Ball Vel: (${state.ball.vel.x.toFixed(2)}, ${state.ball.vel.y.toFixed(2)}, ${state.ball.vel.z.toFixed(2)})`,
      `Touches: ${state.rally.touchCount} (${state.rally.touchingTeam ?? '-'}) | Aim: ${aim.isOwnHalf ? 'SELF-SET' : 'ATTACK'}`,
      `Last Hit: ${state.rally.lastHitTiming ?? '-'} / ${state.rally.lastHitBodyPart ?? '-'} | Anim: ${clipName}`,
      botLine,
    ].join('\n');
  }
}

function lerpAngle(from: number, to: number, t: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

const FIXED_DT = config.physics.fixedDt;
let accumulator = 0;
let lastTimeMs = performance.now();
let fpsFrames = 0;
let fpsLastSampleMs = lastTimeMs;
let currentFps = 0;
let latestFrameMs = 16.7;

const tmpBallPos = new THREE.Vector3();
const tmpBallVel = new THREE.Vector3();
const tmpLandingPos = new THREE.Vector3();
const tmpHumanPos = new THREE.Vector3();
const tmpDustPos = new THREE.Vector3();
const tmpChargeProj = new THREE.Vector3();

let cachedLandingKey = '';
let cachedLandingVelX = 0;
let cachedLandingVelY = 0;
let cachedLandingVelZ = 0;
let hasCachedLanding = false;
const cachedLandingPos = new THREE.Vector3();

function positionChargeBar(humanPos: THREE.Vector3 | null): void {
  if (!elChargeWrap || elChargeWrap.classList.contains('hidden')) {
    return;
  }
  if (!humanPos) {
    elChargeWrap.style.left = '50%';
    elChargeWrap.style.top = '36%';
    elChargeWrap.style.transform = 'translate(-50%, -50%)';
    return;
  }

  camera.updateMatrixWorld();
  tmpChargeProj.set(humanPos.x, humanPos.y + 1.82, humanPos.z).project(camera);
  if (tmpChargeProj.z > 1) {
    elChargeWrap.style.left = '50%';
    elChargeWrap.style.top = '36%';
    elChargeWrap.style.transform = 'translate(-50%, -50%)';
    return;
  }

  const rawX = (tmpChargeProj.x * 0.5 + 0.5) * window.innerWidth;
  const rawY = (-tmpChargeProj.y * 0.5 + 0.5) * window.innerHeight;
  const sx = Math.max(96, Math.min(Math.max(96, window.innerWidth - 96), rawX));
  const sy = Math.max(96, Math.min(Math.max(96, window.innerHeight - 48), rawY));
  elChargeWrap.style.left = `${sx.toFixed(1)}px`;
  elChargeWrap.style.top = `${sy.toFixed(1)}px`;
  elChargeWrap.style.transform = 'translate(-50%, -100%)';
}

function animate(nowMs: number): void {
  requestAnimationFrame(animate);

  const rawDtMs = nowMs - lastTimeMs;
  latestFrameMs = rawDtMs;
  const realFrameDt = Math.min(rawDtMs / 1000, 0.1);
  lastTimeMs = nowMs;

  const scalerUpdate = perfScaler.update(rawDtMs);
  if (scalerUpdate.dprChanged) {
    renderer.setPixelRatio(scalerUpdate.currentDpr);
  }
  if (renderer.shadowMap.enabled !== scalerUpdate.shadowsRecommended) {
    renderer.shadowMap.enabled = scalerUpdate.shadowsRecommended;
  }

  const isOnline = onlineClient.isInRoom();
  const timeScale = isOnline ? 1 : cameraController.consumeSimTimeScale(realFrameDt);
  const scaledSimDt = realFrameDt * timeScale;
  accumulator += scaledSimDt;
  bannerTimerSec = Math.max(0, bannerTimerSec - realFrameDt);

  while (accumulator >= FIXED_DT) {
    if (isOnline) {
      const nextTick = netReconciler.getLatestAuthoritativeTick() + 1;
      inputSeq += 1;
      const input = consumeHumanInput(nextTick, inputSeq);
      onlineClient.sendInput(input, netReconciler.getLatestAuthoritativeTick());
      netReconciler.recordAndPredictInput(input, config);
      accumulator -= FIXED_DT;
      continue;
    }

    const nextTick = currState.tick + 1;
    inputSeq += 1;

    const inputs: Record<string, PlayerInput> = {};
    for (const p of currState.players) {
      if (inLanding || p.isBot) {
        inputs[p.id] = botPolicy.computeInput(currState, p.id, config);
      } else {
        inputs[p.id] = consumeHumanInput(nextTick, inputSeq);
      }
    }

    prevState = currState;
    const step = stepSimulation(currState, inputs, config);
    currState = step.state;
    handleSimEvents(step.events, currState);

    for (const p of currState.players) {
      const wasGrounded = prevGrounded.get(p.id) ?? true;
      if (wasGrounded && !p.grounded) {
        tmpDustPos.set(p.pos.x, 0.04, p.pos.z);
        vfx.emitDustPuff(tmpDustPos, 6);
        if (!inLanding) {
          sound.playJump(p.pos.x);
        }
        playerVisuals.get(p.id)?.rig.triggerJumpStretch();
      } else if (!wasGrounded && p.grounded) {
        tmpDustPos.set(p.pos.x, 0.04, p.pos.z);
        vfx.emitDustPuff(tmpDustPos, 7);
        if (!inLanding) {
          sound.playLand(p.pos.x);
        }
        playerVisuals.get(p.id)?.rig.triggerLandingSquash(0.24);
        if (!p.isBot && !inLanding) {
          cameraController.triggerLandingDip(0.11);
        }
      }
      prevGrounded.set(p.id, p.grounded);
    }

    accumulator -= FIXED_DT;
  }

  const alpha = accumulator / FIXED_DT;
  const sampledNet = isOnline ? netReconciler.sampleRenderState(nowMs, realFrameDt, config) : null;

  if (sampledNet) {
    tmpBallPos.set(sampledNet.ballPos.x, sampledNet.ballPos.y, sampledNet.ballPos.z);
  } else {
    const bx = prevState.ball.pos.x + (currState.ball.pos.x - prevState.ball.pos.x) * alpha;
    const by = prevState.ball.pos.y + (currState.ball.pos.y - prevState.ball.pos.y) * alpha;
    const bz = prevState.ball.pos.z + (currState.ball.pos.z - prevState.ball.pos.z) * alpha;
    tmpBallPos.set(bx, by, bz);
  }
  tmpBallVel.set(currState.ball.vel.x, currState.ball.vel.y, currState.ball.vel.z);

  let hasHuman = false;
  const isFpsMode = cameraController.getMode() === 'fps';
  const localSlotId = isOnline ? onlineClient.getSlotPlayerId() : 'A_tekong';
  for (const currPlayer of currState.players) {
    const prevPlayer = prevState.players.find((p) => p.id === currPlayer.id) ?? currPlayer;
    const netPose = sampledNet?.players.find((np) => np.id === currPlayer.id);
    const px = netPose
      ? netPose.pos.x
      : prevPlayer.pos.x + (currPlayer.pos.x - prevPlayer.pos.x) * alpha;
    const py = netPose
      ? netPose.pos.y
      : prevPlayer.pos.y + (currPlayer.pos.y - prevPlayer.pos.y) * alpha;
    const pz = netPose
      ? netPose.pos.z
      : prevPlayer.pos.z + (currPlayer.pos.z - prevPlayer.pos.z) * alpha;
    const animPlayer = netPose ? netPose.player : currPlayer;

    const isLocalControlled = isOnline ? currPlayer.id === localSlotId : !currPlayer.isBot;
    if (isLocalControlled) {
      tmpHumanPos.set(px, py, pz);
      hasHuman = true;
    }

    const vis = playerVisuals.get(currPlayer.id);
    if (vis) {
      vis.rig.root.visible = true;
      vis.rig.root.position.set(px, py, pz);
      const targetYaw = netPose ? netPose.facingYaw : currPlayer.facingYaw;
      vis.rig.root.rotation.y = lerpAngle(
        vis.rig.root.rotation.y,
        targetYaw,
        1 - Math.exp(-16 * realFrameDt),
      );

      const speedXZ = Math.hypot(animPlayer.vel.x, animPlayer.vel.z);
      const sideTilt = speedXZ > 0.4 ? Math.max(-0.1, Math.min(0.1, -animPlayer.vel.x * 0.018)) : 0;
      vis.rig.root.rotation.z +=
        (sideTilt - vis.rig.root.rotation.z) * (1 - Math.exp(-12 * realFrameDt));

      vis.rig.shadow.position.set(0, -py + 0.009, 0);
      vis.rig.shadow.scale.setScalar(Math.max(0.45, 1 - py * 0.24));

      const targetClip = selectAnimationClipName(animPlayer, currState.rally.lastHitBodyPart);
      if (!vis.animator.getActiveStrike()) {
        vis.animator.playState(targetClip);
      }
      vis.animator.update(scaledSimDt);
      vis.animator.updateProceduralOverlay(scaledSimDt, animPlayer, vis.rig.joints);
      vis.rig.updateSecondaryMotion(realFrameDt, speedXZ, animPlayer.vel.y);
      const activeClip = vis.animator.getCurrentClip();
      const enableHeadLook =
        activeClip !== 'receive_head' &&
        currPlayer.actionState !== 'spike_bicycle' &&
        currPlayer.actionState !== 'spike_roll' &&
        currPlayer.actionState !== 'dive';
      vis.rig.lookAtBall(tmpBallPos, realFrameDt, enableHeadLook);
      vis.rig.syncPose?.();

      const strike = vis.animator.getActiveStrike();
      if (strike) {
        vis.rig.applyContactIK(strike.bodyPart, strike.contactWorldPos, strike.ikWeight);
      }
    }
  }

  let landingPos: THREE.Vector3 | null = null;
  if (currState.ball.inPlay && currState.phase === 'RALLY') {
    const b = currState.ball;
    const nextKey = `${b.lastTouchPlayerId ?? ''}:${currState.rally.touchCount}:${b.touchedNetThisFlight ? 1 : 0}:${b.isPowerShot ? 1 : 0}`;
    const dv =
      Math.abs(b.vel.x - cachedLandingVelX) +
      Math.abs(b.vel.y - cachedLandingVelY) +
      Math.abs(b.vel.z - cachedLandingVelZ);
    if (!hasCachedLanding || nextKey !== cachedLandingKey || dv > 0.35) {
      const pred = predictBallLanding(b.pos, b.vel, b.spin, config, 180, b.isPowerShot);
      cachedLandingPos.set(pred.pos.x, 0.015, pred.pos.z);
      cachedLandingKey = nextKey;
      cachedLandingVelX = b.vel.x;
      cachedLandingVelY = b.vel.y;
      cachedLandingVelZ = b.vel.z;
      hasCachedLanding = true;
    }
    tmpLandingPos.copy(cachedLandingPos);
    landingPos = tmpLandingPos;
  } else {
    hasCachedLanding = false;
  }

  const humanPlayer = currState.players.find((p) => p.id === localSlotId);
  const strikeReadiness =
    humanPlayer && (currState.phase === 'RALLY' || currState.phase === 'SERVE_TOSS')
      ? evaluateStrikeReadiness(humanPlayer, currState.ball, config)
      : 'none';

  ballEffects.update(
    realFrameDt,
    tmpBallPos,
    tmpBallVel,
    currState.ball.inPlay,
    camera,
    landingPos,
    strikeReadiness,
  );
  vfx.update(realFrameDt);
  courtVisual.update(realFrameDt);

  const aim = getMergedAimPreview();
  const isSuperReady =
    !aim.isOwnHalf && aim.charging && evaluatePowerBarZone(aim.charge, config) === 'green';
  aimReticle.update(
    aim.x,
    aim.z,
    aim.charge,
    !inLanding && currState.phase !== 'MATCH_OVER',
    aim.isOwnHalf,
    isSuperReady,
  );
  const showServeGuide =
    !inLanding &&
    (currState.phase === 'PRE_SERVE' || currState.phase === 'SERVE_TOSS') &&
    currState.score.servingTeam === localTeam &&
    humanPlayer?.role === 'tekong';
  const oppSign = localTeam === 'A' ? -1 : 1;
  const guideToZ = aim.z * oppSign > 0.4 ? aim.z : oppSign * 3.8;
  serveGuide.update(
    tmpBallPos.x,
    Math.max(tmpBallPos.y, 1.08),
    tmpBallPos.z,
    aim.x,
    guideToZ,
    aim.charge,
    isSuperReady,
    showServeGuide,
  );
  localPlayerMarker.update(
    realFrameDt,
    tmpHumanPos.x,
    tmpHumanPos.y,
    tmpHumanPos.z,
    localTeam === 'A' ? 1 : -1,
    !inLanding && hasHuman,
    !isFpsMode && !aim.charging,
    landingPos ?? (currState.ball.inPlay ? tmpBallPos : null),
  );

  const humanSpeedXZ = humanPlayer ? Math.hypot(humanPlayer.vel.x, humanPlayer.vel.z) : 0;
  cameraController.update(
    realFrameDt,
    tmpBallPos,
    tmpBallVel.length(),
    hasHuman ? tmpHumanPos : null,
    humanPlayer
      ? {
          actionState: humanPlayer.actionState,
          speedXZ: humanSpeedXZ,
          aimX: aim.x,
        }
      : undefined,
  );

  renderer.render(scene, camera);

  fpsFrames += 1;
  if (nowMs - fpsLastSampleMs >= 250) {
    currentFps = Math.round((fpsFrames * 1000) / (nowMs - fpsLastSampleMs));
    fpsFrames = 0;
    fpsLastSampleMs = nowMs;
  }

  updateHud(currState, currentFps, latestFrameMs);
  positionChargeBar(hasHuman ? tmpHumanPos : null);
}

requestAnimationFrame(animate);
