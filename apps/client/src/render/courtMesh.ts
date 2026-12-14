import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GameConfig, TeamId } from '@caumay/sim';
import { createPuffyMaterial } from './toonMaterials.js';

export type RefereeCall = 'in' | 'out' | 'fault' | 'play';

export interface CourtVisual {
  readonly group: THREE.Group;
  setNetHeight(heightM: number): void;
  triggerCrowdCheer(durationSec?: number): void;
  triggerNetImpact(worldX: number, worldY: number, impulseZ: number): void;
  signalReferee(
    call: RefereeCall,
    scoringTeam: TeamId | null,
    pointsA: number,
    pointsB: number,
    setsA: number,
    setsB: number,
  ): void;
  update(dt: number): void;
}

function createNetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = 2;
    const step = 16;
    for (let x = 0; x <= canvas.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 3);
  return tex;
}

function createCourtSurfaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep matte ISTAF Championship Navy-Teal Taraflex (high contrast for golden ball)
    ctx.fillStyle = '#0e4a5e';
    ctx.fillRect(0, 0, 512, 1024);

    // Subtle matte synthetic court grain & tonal strips
    for (let y = 0; y < 1024; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(2,6,23,0.045)';
      ctx.fillRect(0, y, 512, 4);
    }

    // Subtle inlaid championship court emblem at center
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.12)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(256, 512, 82, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHardwoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#754629';
    ctx.fillRect(0, 0, 512, 512);

    const plankW = 64;
    const plankH = 32;
    const tones = ['#7d4b2d', '#6e4025', '#855133', '#734428'];
    for (let row = 0; row < 512 / plankH; row++) {
      const xOffset = (row % 2) * (plankW / 2);
      for (let col = -1; col < 512 / plankW + 1; col++) {
        const idx = Math.abs(row * 7 + col * 3) % tones.length;
        ctx.fillStyle = tones[idx] ?? '#754629';
        ctx.fillRect(col * plankW + xOffset, row * plankH, plankW - 1.5, plankH - 1.5);

        ctx.strokeStyle = 'rgba(25, 12, 5, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(col * plankW + xOffset, row * plankH + plankH * 0.45);
        ctx.lineTo(col * plankW + xOffset + plankW - 2, row * plankH + plankH * 0.45);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 6);
  return tex;
}

function createAntennaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = (y / 16) % 2 === 0 ? '#ef4444' : '#f8fafc';
      ctx.fillRect(0, y, 16, 16);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(0, 0, 512, 6);
    ctx.fillStyle = '#facc15';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CẦU MÂY 3D  •  CHAMPIONSHIP ARENA', 256, 36);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRefereeShirtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let x = 0; x < 128; x += 16) {
      ctx.fillStyle = (x / 16) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, 0, 16, 128);
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawScoreboardCanvas(
  ctx: CanvasRenderingContext2D,
  call: RefereeCall,
  scoringTeam: TeamId | null,
  pointsA: number,
  pointsB: number,
  setsA: number,
  setsB: number,
): void {
  // Brushed slate LED backing
  ctx.fillStyle = '#090f1a';
  ctx.fillRect(0, 0, 512, 128);

  // Outer bezel frame
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 120);

  // Team headers & numeric score
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('YOU (A)', 24, 38);

  ctx.fillStyle = '#fb923c';
  ctx.textAlign = 'right';
  ctx.fillText('BOT (B)', 488, 38);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${pointsA}   -   ${pointsB}`, 256, 48);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(`SETS: ${setsA} - ${setsB}`, 256, 74);

  // Bottom call status strip
  let stripColor = '#1e293b';
  let statusText = 'INDOOR ARENA • LIVE MATCH';
  let textColor = '#7dd3fc';

  const scorerLabel = scoringTeam === 'A' ? 'YOU (A)' : scoringTeam === 'B' ? 'BOT (B)' : '';
  if (call === 'in') {
    stripColor = '#064e3b';
    textColor = '#4ade80';
    statusText = `✓ IN  —  POINT ${scorerLabel}`;
  } else if (call === 'out') {
    stripColor = '#7f1d1d';
    textColor = '#fca5a5';
    statusText = `✕ OUT  —  POINT ${scorerLabel}`;
  } else if (call === 'fault') {
    stripColor = '#78350f';
    textColor = '#fde047';
    statusText = `! FAULT  —  POINT ${scorerLabel}`;
  }

  ctx.fillStyle = stripColor;
  ctx.fillRect(14, 84, 484, 34);
  ctx.fillStyle = textColor;
  ctx.font = '900 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(statusText, 256, 108);
}

function makeLineRect(width: number, depth: number, material: THREE.Material): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

interface CrowdMember {
  readonly x: number;
  readonly baseY: number;
  readonly z: number;
  readonly phase: number;
  readonly rotY: number;
}

export function createCourtGroup(config: GameConfig): CourtVisual {
  const group = new THREE.Group();
  const {
    length,
    width,
    halfLength,
    halfWidth,
    netHeight,
    netBottomHeight,
    netTapeThickness,
    netPostRadius,
    netPostOffsetX,
    serviceCircleRadius,
    serviceCircleFromBaseline,
    quarterCircleRadius,
    freeZoneMargin,
  } = config.court;

  // Indoor championship stadium hall shell (deep slate-navy architectural walls & rafters)
  const hallFloorMat = createPuffyMaterial(0x111a28, { roughness: 0.92, clearcoat: 0 });
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(72, 76), hallFloorMat);
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.y = -0.05;
  hallFloor.receiveShadow = true;
  group.add(hallFloor);

  const wallMat = createPuffyMaterial(0x162234, { roughness: 0.85, clearcoat: 0.05 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(44, 14, 0.8), wallMat);
  backWall.position.set(0, 6.5, -20.5);
  group.add(backWall);

  for (const xSign of [-1, 1]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 14, 42), wallMat);
    sideWall.position.set(xSign * 21.5, 6.5, -1);
    group.add(sideWall);
  }

  // Dark steel roof truss girders & overhead arena light fixtures
  const trussMat = createPuffyMaterial(0x0b121e, { roughness: 0.65, clearcoat: 0.2 });
  const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });
  for (const zBeam of [-15, -7.5, 0, 7.5]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(42, 0.35, 0.4), trussMat);
    beam.position.set(0, 11.2, zBeam);
    group.add(beam);

    for (const xLamp of [-6.5, 0, 6.5]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 0.45), fixtureMat);
      lamp.position.set(xLamp, 10.95, zBeam);
      group.add(lamp);
    }
  }

  // Warm Indoor Hardwood Parquet surround around court
  const outerMat = createPuffyMaterial(0xffffff, {
    map: createHardwoodTexture(),
    roughness: 0.72,
    clearcoat: 0.08,
  });
  const outerFloor = new THREE.Mesh(
    new RoundedBoxGeometry(
      width + freeZoneMargin * 2.4,
      0.08,
      length + freeZoneMargin * 2.4,
      4,
      0.04,
    ),
    outerMat,
  );
  outerFloor.position.y = -0.044;
  outerFloor.receiveShadow = true;
  group.add(outerFloor);

  // Inner matte ISTAF Navy-Teal Taraflex court mat (high ball contrast, zero glare)
  const innerGeo = new THREE.PlaneGeometry(width, length);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = createPuffyMaterial(0xffffff, {
    map: createCourtSurfaceTexture(),
    roughness: 0.85,
    clearcoat: 0.02,
  });
  const innerFloor = new THREE.Mesh(innerGeo, innerMat);
  innerFloor.position.y = 0.001;
  innerFloor.receiveShadow = true;
  group.add(innerFloor);

  // Sleek dark perimeter LED boards
  const bannerMat = createPuffyMaterial(0xffffff, {
    map: createBannerTexture(),
    roughness: 0.5,
    clearcoat: 0.1,
  });
  const sideBoardGeo = new RoundedBoxGeometry(0.24, 0.56, length + freeZoneMargin * 1.8, 4, 0.06);
  for (const xSign of [-1, 1]) {
    const board = new THREE.Mesh(sideBoardGeo, bannerMat);
    board.position.set(xSign * (halfWidth + freeZoneMargin * 1.05), 0.28, 0);
    board.receiveShadow = true;
    group.add(board);
  }
  const endBoardGeo = new RoundedBoxGeometry(width + freeZoneMargin * 2.1, 0.58, 0.24, 4, 0.06);
  const endBoard = new THREE.Mesh(endBoardGeo, bannerMat);
  endBoard.position.set(0, 0.29, -(halfLength + freeZoneMargin * 1.05));
  group.add(endBoard);

  // Dark tiered stadium grandstands & seated spectator crowd
  const tierMat = createPuffyMaterial(0x182538, { roughness: 0.78 });
  const seatMat = createPuffyMaterial(0x213148, { roughness: 0.78 });
  const crowdList: CrowdMember[] = [];

  for (let row = 0; row < 2; row++) {
    const yStep = 0.55 + row * 0.65;
    const zFar = -(halfLength + freeZoneMargin * 1.38 + row * 1.15);
    const farBleacher = new THREE.Mesh(new RoundedBoxGeometry(14.6, 0.52, 1.04, 4, 0.1), tierMat);
    farBleacher.position.set(0, yStep * 0.5, zFar);
    farBleacher.receiveShadow = true;
    group.add(farBleacher);

    for (let x = -5.6; x <= 5.6; x += 0.76) {
      crowdList.push({ x, baseY: yStep + 0.16, z: zFar, phase: x * 0.9 + row, rotY: 0 });
    }

    for (const xSign of [-1, 1]) {
      const xSide = xSign * (halfWidth + freeZoneMargin * 1.38 + row * 1.15);
      const sideBleacher = new THREE.Mesh(
        new RoundedBoxGeometry(1.04, 0.52, 16.6, 4, 0.1),
        seatMat,
      );
      sideBleacher.position.set(xSide, yStep * 0.5, 0);
      sideBleacher.receiveShadow = true;
      group.add(sideBleacher);

      for (let z = -6.4; z <= 5.4; z += 0.96) {
        crowdList.push({
          x: xSide,
          baseY: yStep + 0.16,
          z,
          phase: z * 0.8 + xSign + row,
          rotY: xSign > 0 ? -Math.PI / 2 : Math.PI / 2,
        });
      }
    }
  }

  // Seated spectator silhouettes in muted arena attire
  const crowdGeo = new THREE.CapsuleGeometry(0.16, 0.22, 6, 10);
  const crowdMat = createPuffyMaterial(0xffffff, { roughness: 0.65, clearcoat: 0.08 });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdList.length);
  const crowdColors = [0x475569, 0x3b82f6, 0xe11d48, 0xd97706, 0x059669, 0x64748b];
  const colorTmp = new THREE.Color();
  for (let i = 0; i < crowdList.length; i++) {
    colorTmp.setHex(crowdColors[i % crowdColors.length] ?? 0x475569);
    crowdMesh.setColorAt(i, colorTmp);
  }
  if (crowdMesh.instanceColor) {
    crowdMesh.instanceColor.needsUpdate = true;
  }
  group.add(crowdMesh);

  // Two tasteful warm-lit festive pines tucked in the far arena corners
  const trunkMat = createPuffyMaterial(0x5c3d2e, { roughness: 0.8 });
  const leafMat = createPuffyMaterial(0x1f513b, { roughness: 0.68, clearcoat: 0.05 });
  const ornamentGoldMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const ornamentRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  for (const [px, pz] of [
    [-9.6, -14.2],
    [9.6, -14.2],
  ] as const) {
    const pine = new THREE.Group();
    pine.position.set(px, 0, pz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.9, 10), trunkMat);
    trunk.position.y = 0.45;
    pine.add(trunk);
    for (const [yPos, rad, h] of [
      [1.15, 0.95, 1.1],
      [1.9, 0.72, 1.0],
      [2.55, 0.5, 0.9],
    ] as const) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 14), leafMat);
      cone.position.y = yPos;
      pine.add(cone);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), ornamentGoldMat);
    star.position.y = 3.12;
    pine.add(star);
    for (let o = 0; o < 4; o++) {
      const ang = (o * Math.PI) / 2 + px;
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 8, 8),
        o % 2 === 0 ? ornamentRedMat : ornamentGoldMat,
      );
      orb.position.set(Math.cos(ang) * 0.54, 1.45 + (o % 2) * 0.55, Math.sin(ang) * 0.54);
      pine.add(orb);
    }
    group.add(pine);
  }

  // Live 3D Stadium LED Scoreboard mounted above far grandstand
  const scoreboardCanvas = document.createElement('canvas');
  scoreboardCanvas.width = 512;
  scoreboardCanvas.height = 128;
  const scoreboardCtx = scoreboardCanvas.getContext('2d');
  if (scoreboardCtx) {
    drawScoreboardCanvas(scoreboardCtx, 'play', null, 0, 0, 0, 0);
  }
  const scoreboardTex = new THREE.CanvasTexture(scoreboardCanvas);
  scoreboardTex.colorSpace = THREE.SRGBColorSpace;

  const boardFrame = new THREE.Mesh(
    new RoundedBoxGeometry(6.8, 1.9, 0.35, 3, 0.08),
    createPuffyMaterial(0x0f172a, { roughness: 0.45, clearcoat: 0.3 }),
  );
  boardFrame.position.set(0, 3.35, -(halfLength + freeZoneMargin * 1.4 + 2.4));
  group.add(boardFrame);

  const boardScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.6),
    new THREE.MeshBasicMaterial({ map: scoreboardTex }),
  );
  boardScreen.position.set(0, 3.35, -(halfLength + freeZoneMargin * 1.4 + 2.21));
  group.add(boardScreen);

  // Metal Umpire Chair + Articulated 3D Referee
  const chairX = halfWidth + netPostOffsetX + 0.78;
  const metalMat = createPuffyMaterial(0x64748b, {
    roughness: 0.35,
    clearcoat: 0.4,
  });
  metalMat.metalness = 0.45;
  const chairGroup = new THREE.Group();
  chairGroup.position.set(chairX, 0, 0);
  for (const [lx, lz] of [
    [-0.24, -0.24],
    [0.24, -0.24],
    [-0.24, 0.24],
    [0.24, 0.24],
  ] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.55, 8), metalMat);
    leg.position.set(lx, 0.775, lz);
    leg.castShadow = true;
    chairGroup.add(leg);
  }
  for (const ry of [0.45, 0.88, 1.28]) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 8), metalMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, ry, -0.24);
    chairGroup.add(rung);
  }
  const seatBase = new THREE.Mesh(
    new RoundedBoxGeometry(0.58, 0.09, 0.56, 3, 0.025),
    createPuffyMaterial(0x1e293b, { roughness: 0.55 }),
  );
  seatBase.position.set(0, 1.56, 0);
  chairGroup.add(seatBase);

  const seatBack = new THREE.Mesh(
    new RoundedBoxGeometry(0.1, 0.44, 0.54, 3, 0.025),
    createPuffyMaterial(0x1e293b, { roughness: 0.55 }),
  );
  seatBack.position.set(0.24, 1.82, 0);
  chairGroup.add(seatBack);
  group.add(chairGroup);

  // Articulated 3D Referee seated on the umpire chair facing the net (-X)
  const refRoot = new THREE.Group();
  refRoot.position.set(chairX, 1.62, 0);
  refRoot.rotation.y = -Math.PI / 2;

  const refTrouserMat = createPuffyMaterial(0x0f172a, { roughness: 0.65 });
  const refShirtMat = createPuffyMaterial(0xffffff, {
    map: createRefereeShirtTexture(),
    roughness: 0.55,
  });
  const refSkinMat = createPuffyMaterial(0xffd7ba, { roughness: 0.5 });
  const refCapMat = createPuffyMaterial(0xf8fafc, { roughness: 0.45 });

  // Seated thighs + torso
  for (const side of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 4, 8), refTrouserMat);
    thigh.rotation.x = Math.PI / 2;
    thigh.position.set(side * 0.09, 0.06, 0.14);
    refRoot.add(thigh);
  }
  const refTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.28, 6, 12), refShirtMat);
  refTorso.position.set(0, 0.26, 0);
  refTorso.castShadow = true;
  refRoot.add(refTorso);

  const refHeadPivot = new THREE.Group();
  refHeadPivot.position.set(0, 0.52, 0);
  const refHead = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), refSkinMat);
  refHead.position.y = 0.08;
  refHeadPivot.add(refHead);
  const refCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.142, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    refCapMat,
  );
  refCap.position.y = 0.1;
  refHeadPivot.add(refCap);
  const refBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.02, 14), refCapMat);
  refBrim.position.set(0, 0.12, 0.09);
  refBrim.scale.set(0.85, 1, 0.7);
  refHeadPivot.add(refBrim);
  refRoot.add(refHeadPivot);

  const refLeftArm = new THREE.Group();
  refLeftArm.position.set(-0.2, 0.39, 0);
  const refLeftMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.3, 4, 10), refShirtMat);
  refLeftMesh.position.y = -0.16;
  refLeftArm.add(refLeftMesh);
  refRoot.add(refLeftArm);

  const refRightArm = new THREE.Group();
  refRightArm.position.set(0.2, 0.39, 0);
  const refRightMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.3, 4, 10), refShirtMat);
  refRightMesh.position.y = -0.16;
  refRightArm.add(refRightMesh);
  refRoot.add(refRightArm);
  group.add(refRoot);

  // Crisp matte-white court lines (0.04m wide)
  const lineW = 0.04;
  const lineY = 0.004;
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  for (const zSign of [-1, 1]) {
    const baseline = makeLineRect(width + lineW, lineW, lineMat);
    baseline.position.set(0, lineY, zSign * halfLength);
    group.add(baseline);
  }

  for (const xSign of [-1, 1]) {
    const sideline = makeLineRect(lineW, length + lineW, lineMat);
    sideline.position.set(xSign * halfWidth, lineY, 0);
    group.add(sideline);
  }

  const centreLine = makeLineRect(width, lineW * 0.75, lineMat);
  centreLine.position.set(0, lineY, 0);
  group.add(centreLine);

  const serviceZ = halfLength - serviceCircleFromBaseline;
  for (const zSign of [-1, 1]) {
    const ringGeo = new THREE.RingGeometry(serviceCircleRadius - lineW, serviceCircleRadius, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, lineMat);
    ring.position.set(0, lineY + 0.001, zSign * serviceZ);
    group.add(ring);
  }

  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      const startAngle =
        xSign > 0 ? (zSign > 0 ? Math.PI / 2 : Math.PI) : zSign > 0 ? 0 : (3 * Math.PI) / 2;
      const qGeo = new THREE.RingGeometry(
        quarterCircleRadius - lineW,
        quarterCircleRadius,
        24,
        1,
        startAngle,
        Math.PI / 2,
      );
      qGeo.rotateX(-Math.PI / 2);
      const qMesh = new THREE.Mesh(qGeo, lineMat);
      qMesh.position.set(xSign * halfWidth, lineY + 0.001, zSign * 0.02);
      group.add(qMesh);
    }
  }

  // Net posts & base weights
  const netSpan = width + netPostOffsetX * 2;
  const postMat = createPuffyMaterial(0x1e293b, { roughness: 0.4, clearcoat: 0.45 });
  const posts: THREE.Mesh[] = [];
  for (const xSign of [-1, 1]) {
    const postGeo = new THREE.CylinderGeometry(netPostRadius, netPostRadius, 1, 14);
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(xSign * (halfWidth + netPostOffsetX), 0.5, 0);
    post.castShadow = true;
    group.add(post);
    posts.push(post);

    const base = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), postMat);
    base.scale.set(1, 0.5, 1);
    base.position.set(xSign * (halfWidth + netPostOffsetX), 0.04, 0);
    group.add(base);
  }

  // Subdivided physical net mesh with spring-damper cloth wave simulation
  const netSegX = 24;
  const netSegY = 6;
  const netCols = netSegX + 1;
  const netRows = netSegY + 1;
  const netVertCount = netCols * netRows;
  const netMeshGeo = new THREE.PlaneGeometry(netSpan, 1, netSegX, netSegY);
  const netZOffset = new Float32Array(netVertCount);
  const netZVel = new Float32Array(netVertCount);
  const netPosAttr = netMeshGeo.getAttribute('position') as THREE.BufferAttribute;

  const netMeshMat = new THREE.MeshBasicMaterial({
    map: createNetTexture(),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const netMesh = new THREE.Mesh(netMeshGeo, netMeshMat);
  group.add(netMesh);

  let currentNetHeight = netHeight;
  let tapeZOffset = 0;
  let tapeZVel = 0;

  // Top & side net tapes
  const topTapeGeo = new RoundedBoxGeometry(netSpan, netTapeThickness, 0.03, 3, 0.012);
  const tapeMat = createPuffyMaterial(0xf8fafc, { roughness: 0.45 });
  const topTape = new THREE.Mesh(topTapeGeo, tapeMat);
  group.add(topTape);

  const sideTapes: THREE.Mesh[] = [];
  const antennas: THREE.Mesh[] = [];
  const antennaMat = new THREE.MeshBasicMaterial({ map: createAntennaTexture() });
  const antennaGeo = new THREE.CapsuleGeometry(0.013, 0.78, 4, 8);

  for (const xSign of [-1, 1]) {
    const stGeo = new RoundedBoxGeometry(0.042, 1, 0.024, 2, 0.008);
    const st = new THREE.Mesh(stGeo, tapeMat);
    st.position.x = xSign * halfWidth;
    group.add(st);
    sideTapes.push(st);

    const ant = new THREE.Mesh(antennaGeo, antennaMat);
    ant.position.set(xSign * halfWidth, netHeight + 0.35, 0);
    group.add(ant);
    antennas.push(ant);
  }

  function setNetHeight(heightM: number): void {
    currentNetHeight = heightM;
    const meshH = Math.max(0.2, heightM - netBottomHeight - netTapeThickness);
    const meshCenterY = netBottomHeight + meshH * 0.5;
    netMesh.scale.set(1, meshH, 1);
    netMesh.position.set(0, meshCenterY, 0);

    topTape.position.set(0, heightM - netTapeThickness * 0.5, 0);

    for (const post of posts) {
      const postH = heightM + 0.08;
      post.scale.set(1, postH, 1);
      post.position.y = postH * 0.5;
    }

    for (const st of sideTapes) {
      const stH = heightM - netBottomHeight;
      st.scale.set(1, stH, 1);
      st.position.y = netBottomHeight + stH * 0.5;
    }

    for (const ant of antennas) {
      ant.position.y = heightM + 0.36;
    }
  }

  setNetHeight(netHeight);

  let cheerTimer = 0;
  let idleTime = 0;
  let crowdUpdateAccum = 0;
  let refCall: RefereeCall = 'play';
  let refTimer = 0;
  let refPointSide: TeamId | null = null;
  const dummy = new THREE.Object3D();

  function signalReferee(
    call: RefereeCall,
    scoringTeam: TeamId | null,
    pointsA: number,
    pointsB: number,
    setsA: number,
    setsB: number,
  ): void {
    refCall = call;
    refPointSide = scoringTeam;
    refTimer = call === 'play' ? 0 : 1.5;

    if (scoreboardCtx) {
      drawScoreboardCanvas(scoreboardCtx, call, scoringTeam, pointsA, pointsB, setsA, setsB);
      scoreboardTex.needsUpdate = true;
    }
  }

  function updateRefereePose(dt: number): void {
    let targetLx = -0.1;
    let targetLz = -0.15;
    let targetRx = -0.1;
    let targetRz = 0.15;
    let targetHeadY = Math.sin(idleTime * 1.4) * 0.12;

    if (refTimer > 0) {
      refTimer = Math.max(0, refTimer - dt);
      const elapsed = 1.5 - refTimer;

      // Phase 1 (0..0.65s): clear IN / OUT / FAULT hand signal
      if (elapsed < 0.65) {
        if (refCall === 'in') {
          targetRx = -0.95; // Point sharply downward 45 deg toward court
          targetRz = 0.12;
          targetLx = -0.15;
        } else if (refCall === 'out') {
          targetRx = -2.95; // Both arms raised vertically for OUT
          targetLx = -2.95;
          targetRz = 0.25;
          targetLz = -0.25;
        } else if (refCall === 'fault') {
          targetLx = -2.1; // Left hand raised whistle/stop
          targetRx = -0.6;
        }
      } else {
        // Phase 2 (0.65..1.5s): extend arm horizontally toward scoring team (+Z is local -X when facing -X)
        const pointDir = refPointSide === 'A' ? -1 : 1;
        if (pointDir > 0) {
          targetRz = 1.45;
          targetRx = -0.1;
          targetHeadY = -0.35;
        } else {
          targetLz = -1.45;
          targetLx = -0.1;
          targetHeadY = 0.35;
        }
      }
      if (refTimer <= 0) {
        refCall = 'play';
      }
    }

    const lerp = 1 - Math.exp(-12 * dt);
    refLeftArm.rotation.x += (targetLx - refLeftArm.rotation.x) * lerp;
    refLeftArm.rotation.z += (targetLz - refLeftArm.rotation.z) * lerp;
    refRightArm.rotation.x += (targetRx - refRightArm.rotation.x) * lerp;
    refRightArm.rotation.z += (targetRz - refRightArm.rotation.z) * lerp;
    refHeadPivot.rotation.y += (targetHeadY - refHeadPivot.rotation.y) * lerp;
  }

  function triggerNetImpact(worldX: number, worldY: number, impulseZ: number): void {
    const clampedZ = Math.max(-1.0, Math.min(1.0, impulseZ * 0.14));
    const meshH = Math.max(0.2, currentNetHeight - netBottomHeight - netTapeThickness);
    const normX = (worldX / netSpan + 0.5) * netSegX;
    const normY = (1 - (worldY - netBottomHeight) / meshH) * netSegY;

    for (let r = 0; r < netRows; r++) {
      for (let c = 1; c < netCols - 1; c++) {
        const idx = r * netCols + c;
        const dist = Math.hypot(c - normX, r - normY);
        if (dist < 4.5) {
          const falloff = Math.exp(-dist * dist * 0.35);
          const edgeDamp = r === 0 || r === netRows - 1 ? 0.45 : 1.0;
          netZVel[idx] = (netZVel[idx] ?? 0) + clampedZ * 14.0 * falloff * edgeDamp;
        }
      }
    }
    if (worldY >= currentNetHeight - 0.18) {
      tapeZVel += clampedZ * 3.5;
    }
  }

  function stepNetCloth(dt: number): void {
    const stepDt = Math.min(dt, 0.033);
    let anyActive = Math.abs(tapeZOffset) > 1e-4 || Math.abs(tapeZVel) > 1e-4;

    if (anyActive) {
      tapeZVel += (-180 * tapeZOffset - 12 * tapeZVel) * stepDt;
      tapeZOffset = Math.max(-0.12, Math.min(0.12, tapeZOffset + tapeZVel * stepDt));
      topTape.position.z = tapeZOffset;
    }

    for (let r = 0; r < netRows; r++) {
      for (let c = 1; c < netCols - 1; c++) {
        const idx = r * netCols + c;
        const z = netZOffset[idx] ?? 0;
        const v = netZVel[idx] ?? 0;
        if (!anyActive && Math.abs(z) < 1e-4 && Math.abs(v) < 1e-4) {
          continue;
        }
        anyActive = true;
        const neighborAvg =
          ((netZOffset[idx - 1] ?? 0) +
            (netZOffset[idx + 1] ?? 0) +
            (r > 0 ? (netZOffset[idx - netCols] ?? 0) : 0) +
            (r < netRows - 1 ? (netZOffset[idx + netCols] ?? 0) : 0)) *
          0.25;

        const force = -145 * z + 48 * (neighborAvg - z) - 9.5 * v;
        const nextV = v + force * stepDt;
        const nextZ = Math.max(-0.28, Math.min(0.28, z + nextV * stepDt));
        netZVel[idx] = nextV;
        netZOffset[idx] = nextZ;
        netPosAttr.setZ(idx, nextZ);
      }
    }
    if (anyActive) {
      netPosAttr.needsUpdate = true;
    }
  }

  function updateCrowdMatrices(): void {
    const cheering = cheerTimer > 0;
    const freq = cheering ? 11.5 : 2.1;
    const amp = cheering ? 0.16 : 0.02;

    for (let i = 0; i < crowdList.length; i++) {
      const m = crowdList[i];
      if (!m) continue;
      const bounce = Math.abs(Math.sin(idleTime * freq + m.phase)) * amp;
      dummy.position.set(m.x, m.baseY + bounce, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.updateMatrix();
      crowdMesh.setMatrixAt(i, dummy.matrix);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
  }

  updateCrowdMatrices();

  return {
    group,
    setNetHeight,
    triggerCrowdCheer(durationSec = 1.6): void {
      cheerTimer = Math.max(cheerTimer, durationSec);
      crowdUpdateAccum = 1;
    },
    triggerNetImpact,
    signalReferee,
    update(dt: number): void {
      idleTime += dt;
      if (cheerTimer > 0) {
        cheerTimer = Math.max(0, cheerTimer - dt);
      }
      stepNetCloth(dt);
      updateRefereePose(dt);
      crowdUpdateAccum += dt;
      const crowdInterval = cheerTimer > 0 ? 0.066 : 0.33;
      if (crowdUpdateAccum >= crowdInterval) {
        crowdUpdateAccum = 0;
        updateCrowdMatrices();
      }
    },
  };
}
