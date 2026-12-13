import * as THREE from 'three';

export interface CharacterPalette {
  readonly jerseyPrimary: string;
  readonly jerseyTrim: string;
  readonly shorts: number;
  readonly skin: number;
  readonly hair: number;
  readonly headband: number;
  readonly shoePrimary: number;
  readonly number: string;
}

export const TEAM_A_PALETTE: CharacterPalette = {
  jerseyPrimary: '#0fb5b8',
  jerseyTrim: '#ffe066',
  shorts: 0x16324f,
  skin: 0xffd4b8,
  hair: 0x2b213a,
  headband: 0xffe066,
  shoePrimary: 0x22d3ee,
  number: '07',
};

export const TEAM_B_PALETTE: CharacterPalette = {
  jerseyPrimary: '#ff6b57',
  jerseyTrim: '#fff6ec',
  shorts: 0x2d1e40,
  skin: 0xf3be96,
  hair: 0x3e2723,
  headband: 0xfff6ec,
  shoePrimary: 0xff8a65,
  number: '09',
};

let cachedGradientMap: THREE.DataTexture | null = null;

export function getToonGradientMap(): THREE.DataTexture {
  if (cachedGradientMap) {
    return cachedGradientMap;
  }
  const colors = new Uint8Array([105, 190, 255]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedGradientMap = tex;
  return tex;
}

export function createPuffyMaterial(
  color: number | string,
  options?: {
    readonly map?: THREE.Texture;
    readonly transparent?: boolean;
    readonly opacity?: number;
    readonly roughness?: number;
    readonly clearcoat?: number;
    readonly sheen?: number;
  },
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: options?.roughness ?? 0.44,
    metalness: 0.02,
    clearcoat: options?.clearcoat ?? 0.38,
    clearcoatRoughness: 0.48,
    sheen: options?.sheen ?? 0.35,
    sheenColor: new THREE.Color(0xffffff),
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
  });
  if (options?.map) {
    mat.map = options.map;
  }
  return mat;
}

export function createToonMaterial(
  color: number | string,
  options?: {
    readonly map?: THREE.Texture;
    readonly transparent?: boolean;
    readonly opacity?: number;
  },
): THREE.MeshPhysicalMaterial {
  return createPuffyMaterial(color, options);
}

export function createOutlineMesh(
  geometry: THREE.BufferGeometry,
  thicknessScale = 1.045,
  color = 0x1e293b,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.25,
  });
  const outline = new THREE.Mesh(geometry, mat);
  outline.scale.setScalar(thicknessScale);
  return outline;
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
    grad.addColorStop(0.6, 'rgba(15, 23, 42, 0.18)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createJerseyNumberTexture(
  baseHex: string,
  trimHex: string,
  numberText: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = trimHex;
    ctx.fillRect(0, 0, 256, 26);
    ctx.fillRect(112, 0, 32, 256);

    ctx.fillStyle = baseHex;
    ctx.beginPath();
    ctx.arc(128, 134, 60, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#16324f';
    ctx.lineWidth = 7;
    ctx.font = '900 70px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText(numberText, 128, 136);
    ctx.fillText(numberText, 128, 136);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
