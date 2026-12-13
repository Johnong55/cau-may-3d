import * as THREE from 'three';

export type AnimationClipName =
  | 'idle'
  | 'run'
  | 'strafe_left'
  | 'strafe_right'
  | 'jump'
  | 'block'
  | 'receive_foot'
  | 'receive_knee'
  | 'receive_chest'
  | 'receive_head'
  | 'set'
  | 'serve_toss'
  | 'serve_kick'
  | 'spike_bicycle'
  | 'spike_roll'
  | 'dive'
  | 'celebrate'
  | 'lose';

export const ANIMATION_CONTACT_TIMES: Readonly<Partial<Record<AnimationClipName, number>>> = {
  receive_foot: 0.4,
  receive_knee: 0.4,
  receive_chest: 0.36,
  receive_head: 0.38,
  set: 0.4,
  serve_kick: 0.44,
  spike_bicycle: 0.46,
  spike_roll: 0.46,
  block: 0.34,
  dive: 0.38,
};

function quatTrack(
  jointName: string,
  times: readonly number[],
  eulers: readonly [number, number, number][],
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${jointName}.quaternion`, [...times], values);
}

function posTrack(
  jointName: string,
  times: readonly number[],
  positions: readonly [number, number, number][],
): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const [x, y, z] of positions) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${jointName}.position`, [...times], values);
}

export function createCharacterAnimationClips(): Readonly<
  Record<AnimationClipName, THREE.AnimationClip>
> {
  const idle = new THREE.AnimationClip('idle', 1.2, [
    posTrack(
      'Hips',
      [0, 0.6, 1.2],
      [
        [0, 0.7, 0],
        [0, 0.688, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.6, 1.2],
      [
        [0.02, 0, 0],
        [0.04, 0, 0],
        [0.02, 0, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.6, 1.2],
      [
        [0.05, 0, 0],
        [0.09, 0, 0],
        [0.05, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.6, 1.2],
      [
        [-0.04, 0, -0.02],
        [-0.08, 0, -0.03],
        [-0.04, 0, -0.02],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.6, 1.2],
      [
        [-0.04, 0, 0.02],
        [-0.08, 0, 0.03],
        [-0.04, 0, 0.02],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.6, 1.2],
      [
        [0.08, 0, 0],
        [0.16, 0, 0],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.6, 1.2],
      [
        [0.08, 0, 0],
        [0.16, 0, 0],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.6, 1.2],
      [
        [0.16, 0, -0.18],
        [0.22, 0, -0.22],
        [0.16, 0, -0.18],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.6, 1.2],
      [
        [0.16, 0, 0.18],
        [0.22, 0, 0.22],
        [0.16, 0, 0.18],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.6, 1.2],
      [
        [-0.45, 0, 0],
        [-0.52, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.6, 1.2],
      [
        [-0.45, 0, 0],
        [-0.52, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  const run = new THREE.AnimationClip('run', 0.46, [
    posTrack(
      'Hips',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [0, 0.66, 0],
        [0, 0.76, 0],
        [0, 0.66, 0],
        [0, 0.76, 0],
        [0, 0.66, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [0.08, -0.14, 0],
        [0.04, 0, 0],
        [0.08, 0.14, 0],
        [0.04, 0, 0],
        [0.08, -0.14, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.23, 0.46],
      [
        [0.24, 0.12, 0],
        [0.24, -0.12, 0],
        [0.24, 0.12, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [-0.85, 0, -0.05],
        [0.05, 0, -0.05],
        [0.72, 0, -0.05],
        [-0.35, 0, -0.05],
        [-0.85, 0, -0.05],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [0.72, 0, 0.05],
        [-0.35, 0, 0.05],
        [-0.85, 0, 0.05],
        [0.05, 0, 0.05],
        [0.72, 0, 0.05],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [0.32, 0, 0],
        [0.85, 0, 0],
        [1.15, 0, 0],
        [0.65, 0, 0],
        [0.32, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.115, 0.23, 0.345, 0.46],
      [
        [1.15, 0, 0],
        [0.65, 0, 0],
        [0.32, 0, 0],
        [0.85, 0, 0],
        [1.15, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.23, 0.46],
      [
        [0.72, 0, -0.26],
        [-0.72, 0, -0.26],
        [0.72, 0, -0.26],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.23, 0.46],
      [
        [-0.72, 0, 0.26],
        [0.72, 0, 0.26],
        [-0.72, 0, 0.26],
      ],
    ),
  ]);

  const strafeLeft = new THREE.AnimationClip('strafe_left', 0.44, [
    posTrack(
      'Hips',
      [0, 0.22, 0.44],
      [
        [0, 0.65, 0],
        [0, 0.74, 0],
        [0, 0.65, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.22, 0.44],
      [
        [0.16, 0, 0.18],
        [0.2, 0, 0.05],
        [0.16, 0, 0.18],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.22, 0.44],
      [
        [-0.25, 0, -0.58],
        [-0.18, 0, -0.12],
        [-0.25, 0, -0.58],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.22, 0.44],
      [
        [-0.18, 0, 0.14],
        [-0.25, 0, 0.48],
        [-0.18, 0, 0.14],
      ],
    ),
  ]);

  const strafeRight = new THREE.AnimationClip('strafe_right', 0.44, [
    posTrack(
      'Hips',
      [0, 0.22, 0.44],
      [
        [0, 0.65, 0],
        [0, 0.74, 0],
        [0, 0.65, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.22, 0.44],
      [
        [0.16, 0, -0.18],
        [0.2, 0, -0.05],
        [0.16, 0, -0.18],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.22, 0.44],
      [
        [-0.18, 0, -0.14],
        [-0.25, 0, -0.48],
        [-0.18, 0, -0.14],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.22, 0.44],
      [
        [-0.25, 0, 0.58],
        [-0.18, 0, 0.12],
        [-0.25, 0, 0.58],
      ],
    ),
  ]);

  const jump = new THREE.AnimationClip('jump', 0.5, [
    posTrack(
      'Hips',
      [0, 0.25, 0.5],
      [
        [0, 0.75, 0],
        [0, 0.8, 0],
        [0, 0.75, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.5],
      [
        [-0.65, 0, -0.12],
        [-0.65, 0, -0.12],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.5],
      [
        [1.05, 0, 0],
        [1.05, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.5],
      [
        [-0.55, 0, 0.12],
        [-0.55, 0, 0.12],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.5],
      [
        [0.95, 0, 0],
        [0.95, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.5],
      [
        [-1.05, 0, -0.55],
        [-1.05, 0, -0.55],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.5],
      [
        [-1.05, 0, 0.55],
        [-1.05, 0, 0.55],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.5],
      [
        [-0.55, 0, 0],
        [-0.55, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.5],
      [
        [-0.55, 0, 0],
        [-0.55, 0, 0],
      ],
    ),
  ]);

  // Authentic inside-foot instep control ("Sepak Sila" / tâng má trong)
  const receiveFoot = new THREE.AnimationClip('receive_foot', 0.4, [
    posTrack(
      'Hips',
      [0, 0.16, 0.28, 0.4],
      [
        [0, 0.68, 0],
        [0, 0.61, 0],
        [0, 0.69, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.16, 0.4],
      [
        [0.12, 0, 0],
        [0.06, -0.22, -0.18],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.16, 0.4],
      [
        [-0.25, 0, -0.1],
        [-0.48, 0, -0.16],
        [-0.2, 0, -0.1],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.16, 0.4],
      [
        [0.42, 0, 0],
        [0.8, 0, 0],
        [0.35, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.16, 0.28, 0.4],
      [
        [-0.2, 0, 0.1],
        [-0.92, 0.55, 0.78],
        [-0.58, 0.28, 0.42],
        [-0.18, 0, 0.1],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.16, 0.28, 0.4],
      [
        [0.45, 0, 0],
        [1.18, -0.42, 0],
        [0.72, -0.18, 0],
        [0.32, 0, 0],
      ],
    ),
    quatTrack(
      'RightFoot',
      [0, 0.16, 0.4],
      [
        [0, 0, 0],
        [0.15, 0.62, -0.45],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.16, 0.4],
      [
        [0, 0, -0.4],
        [0.12, 0, -0.95],
        [0.2, 0, -0.28],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.16, 0.4],
      [
        [0, 0, 0.4],
        [-0.22, 0, 0.88],
        [0.2, 0, 0.28],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.16, 0.4],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.16, 0.4],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  // Flat horizontal thigh trap ("Paha") with spring loft on release
  const receiveKnee = new THREE.AnimationClip('receive_knee', 0.38, [
    posTrack(
      'Hips',
      [0, 0.15, 0.26, 0.38],
      [
        [0, 0.68, 0],
        [0, 0.64, 0],
        [0, 0.74, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.15, 0.26, 0.38],
      [
        [-0.25, 0, 0],
        [-1.52, 0, 0.1],
        [-1.18, 0, 0.06],
        [-0.18, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.15, 0.26, 0.38],
      [
        [0.45, 0, 0],
        [1.58, 0, 0],
        [1.25, 0, 0],
        [0.3, 0, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.15, 0.38],
      [
        [0.08, 0, 0],
        [-0.22, 0, 0],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.15, 0.38],
      [
        [-0.45, 0, 0],
        [-0.75, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.15, 0.38],
      [
        [-0.45, 0, 0],
        [-0.75, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  // Authentic chest trap ("Dada"): eccentric squat dip + thoracic hyperextension + arms thrown wide behind back
  const receiveChest = new THREE.AnimationClip('receive_chest', 0.44, [
    posTrack(
      'Hips',
      [0, 0.14, 0.26, 0.44],
      [
        [0, 0.68, 0],
        [0, 0.58, 0],
        [0, 0.72, 0],
        [0, 0.69, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.14, 0.26, 0.44],
      [
        [0.14, 0, 0],
        [-0.52, 0, 0],
        [-0.18, 0, 0],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.14, 0.44],
      [
        [-0.22, 0, -0.14],
        [-0.58, 0, -0.18],
        [-0.22, 0, -0.14],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.14, 0.44],
      [
        [-0.22, 0, 0.14],
        [-0.58, 0, 0.18],
        [-0.22, 0, 0.14],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.14, 0.44],
      [
        [0.42, 0, 0],
        [0.95, 0, 0],
        [0.42, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.14, 0.44],
      [
        [0.42, 0, 0],
        [0.95, 0, 0],
        [0.42, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.14, 0.44],
      [
        [0, 0, -0.35],
        [0.52, 0, -0.95],
        [0.2, 0, -0.28],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.14, 0.44],
      [
        [0, 0, 0.35],
        [0.52, 0, 0.95],
        [0.2, 0, 0.28],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.14, 0.44],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.14, 0.44],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  const receiveHead = new THREE.AnimationClip('receive_head', 0.36, [
    posTrack(
      'Hips',
      [0, 0.13, 0.36],
      [
        [0, 0.68, 0],
        [0, 0.78, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.13, 0.36],
      [
        [0.28, 0, 0],
        [-0.32, 0, 0],
        [0.08, 0, 0],
      ],
    ),
    quatTrack(
      'Head',
      [0, 0.13, 0.36],
      [
        [0.28, 0, 0],
        [-0.5, 0, 0],
        [0, 0, 0],
      ],
    ),
  ]);

  // Smooth Sepak Sila setup loft ("Umpan")
  const set = new THREE.AnimationClip('set', 0.4, [
    posTrack(
      'Hips',
      [0, 0.16, 0.4],
      [
        [0, 0.62, 0],
        [0, 0.79, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.16, 0.4],
      [
        [-0.2, 0, 0.1],
        [-1.25, 0.45, 0.52],
        [-0.18, 0, 0.1],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.16, 0.4],
      [
        [0.42, 0, 0],
        [1.12, -0.25, 0],
        [0.3, 0, 0],
      ],
    ),
    quatTrack(
      'RightFoot',
      [0, 0.16, 0.4],
      [
        [0, 0, 0],
        [0.15, 0.55, -0.35],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.16, 0.4],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.16, 0.4],
      [
        [-0.45, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  // Baseline self-toss windup: staggered stance, right leg coiled back, left hand scoops ball cleanly up
  const serveToss = new THREE.AnimationClip('serve_toss', 0.4, [
    posTrack(
      'Hips',
      [0, 0.2, 0.4],
      [
        [0, 0.67, 0],
        [0, 0.72, 0],
        [0, 0.69, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.2, 0.4],
      [
        [0.16, 0.18, 0.05],
        [-0.12, 0.08, -0.06],
        [-0.08, 0.15, -0.1],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.2, 0.4],
      [
        [0.24, 0, 0.14],
        [0.36, 0, 0.18],
        [0.32, 0, 0.2],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.2, 0.4],
      [
        [0.45, 0, 0],
        [0.65, 0, 0],
        [0.62, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.2, 0.4],
      [
        [0.45, 0, -0.2],
        [-1.42, 0.15, -0.24],
        [-0.95, 0.1, -0.32],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.2, 0.4],
      [
        [-0.85, 0, 0],
        [-0.22, 0, 0],
        [-0.42, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.4],
      [
        [-0.55, 0, 0],
        [-0.6, 0, 0],
      ],
    ),
  ]);

  // Authentic ASIAD Baseline Leaning Side-Whip Serve ("Phát cầu cuối sân đá nghiêng" / Servis Kuda)
  const serveKick = new THREE.AnimationClip('serve_kick', 0.56, [
    posTrack(
      'Hips',
      [0, 0.13, 0.24, 0.4, 0.56],
      [
        [0, 0.67, 0],
        [0, 0.65, 0],
        [0, 0.7, 0],
        [0, 0.69, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.13, 0.24, 0.4, 0.56],
      [
        [0.05, 0, 0],
        [0.08, -0.2, -0.36],
        [0.04, -0.28, -0.44],
        [0.04, -0.1, -0.14],
        [0.02, 0, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.13, 0.24, 0.4, 0.56],
      [
        [0.08, 0.18, 0],
        [-0.22, -0.45, -0.58],
        [-0.32, -0.58, -0.68],
        [-0.08, -0.12, -0.2],
        [0.06, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.13, 0.24, 0.56],
      [
        [-0.14, 0, -0.06],
        [-0.26, 0, -0.14],
        [-0.28, 0, -0.12],
        [-0.06, 0, -0.03],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.13, 0.24, 0.56],
      [
        [0.24, 0, 0],
        [0.54, 0, 0],
        [0.5, 0, 0],
        [0.12, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.13, 0.24, 0.4, 0.56],
      [
        [0.42, 0, 0.24],
        [-1.18, -0.28, 0.85],
        [-1.85, -0.45, 0.94],
        [-0.55, 0, 0.18],
        [-0.08, 0, 0.03],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.13, 0.24, 0.4, 0.56],
      [
        [1.05, 0, 0],
        [0.4, 0, 0],
        [0.06, 0, 0],
        [0.35, 0, 0],
        [0.12, 0, 0],
      ],
    ),
    quatTrack(
      'RightFoot',
      [0, 0.24, 0.56],
      [
        [0, 0, 0],
        [0.38, 0.22, -0.25],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.13, 0.24, 0.56],
      [
        [-0.2, 0, -0.35],
        [0.18, 0, -1.15],
        [0.28, 0, -1.32],
        [0.18, 0, -0.2],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.24, 0.56],
      [
        [-0.45, 0, 0],
        [-0.35, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.13, 0.24, 0.56],
      [
        [0.1, 0, 0.3],
        [0.45, 0, 0.95],
        [0.65, 0, 1.15],
        [0.18, 0, 0.2],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.24, 0.56],
      [
        [-0.45, 0, 0],
        [-0.55, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  // True 5-keyframe aerial Sunback scissor bicycle kick over same shoulder
  const spikeBicycle = new THREE.AnimationClip('spike_bicycle', 0.6, [
    posTrack(
      'Hips',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [0, 0.72, 0],
        [0, 0.94, 0],
        [0, 1.02, 0],
        [0, 0.84, 0],
        [0, 0.68, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [-0.45, 0.12, -0.08],
        [-1.45, 0.28, -0.22],
        [-2.35, 0.38, -0.28],
        [-1.15, 0.16, -0.12],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [-0.1, 0, 0],
        [-0.38, 0.18, -0.16],
        [-0.52, 0.28, -0.24],
        [-0.22, 0.1, 0],
        [0.06, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [-0.85, 0, 0.12],
        [-0.28, 0, 0.14],
        [-2.05, 0.12, 0.22],
        [-0.78, 0, 0.1],
        [-0.18, 0, 0.04],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [1.3, 0, 0],
        [0.85, 0, 0],
        [0.06, 0, 0],
        [0.65, 0, 0],
        [0.36, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [-1.2, 0, -0.1],
        [-1.55, 0, -0.12],
        [0.52, 0, -0.1],
        [-0.38, 0, -0.08],
        [-0.18, 0, -0.04],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.28, 0.6],
      [
        [0.9, 0, 0],
        [0.4, 0, 0],
        [0.36, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.28, 0.6],
      [
        [-0.55, 0, -0.55],
        [-1.1, 0, -0.95],
        [0.18, 0, -0.2],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.28, 0.6],
      [
        [-0.55, 0, 0.55],
        [-1.1, 0, 0.95],
        [0.18, 0, 0.2],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.28, 0.6],
      [
        [-0.5, 0, 0],
        [-0.75, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.28, 0.6],
      [
        [-0.5, 0, 0],
        [-0.75, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  // True 5-keyframe acrobatic Roll Spike ("Rol Cadang") somersault over opposite shoulder
  const spikeRoll = new THREE.AnimationClip('spike_roll', 0.6, [
    posTrack(
      'Hips',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [0, 0.72, 0],
        [0, 0.92, 0],
        [0, 1.0, 0],
        [0, 0.84, 0],
        [0, 0.68, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [0, 0.35, 0.48],
        [-0.88, 0.85, 1.48],
        [-1.55, 1.25, 2.38],
        [-0.55, 0.45, 0.88],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [-0.52, 0, 0.2],
        [-1.18, 0.18, 0.35],
        [-1.92, 0.3, 0.52],
        [-0.68, 0.1, 0.2],
        [-0.18, 0, 0.04],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.14, 0.28, 0.45, 0.6],
      [
        [0.95, 0, 0],
        [0.45, 0, 0],
        [0.06, 0, 0],
        [0.5, 0, 0],
        [0.36, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.14, 0.28, 0.6],
      [
        [-0.45, 0, -0.1],
        [-1.05, 0, -0.12],
        [-0.95, 0, -0.1],
        [-0.18, 0, -0.04],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.28, 0.6],
      [
        [0.95, 0, 0],
        [1.25, 0, 0],
        [0.36, 0, 0],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.28, 0.6],
      [
        [-0.55, 0, 0],
        [-0.85, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.28, 0.6],
      [
        [-0.55, 0, 0],
        [-0.85, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  const dive = new THREE.AnimationClip('dive', 0.48, [
    posTrack(
      'Hips',
      [0, 0.18, 0.48],
      [
        [0, 0.55, 0],
        [0, 0.34, 0],
        [0, 0.54, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.18, 0.48],
      [
        [0.68, 0, 0],
        [1.18, 0, 0],
        [0.4, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.18, 0.48],
      [
        [-0.4, 0, 0.08],
        [-1.35, 0, 0.16],
        [-0.18, 0, 0.04],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.18, 0.48],
      [
        [0.5, 0, 0],
        [0.12, 0, 0],
        [0.25, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.18, 0.48],
      [
        [-0.45, 0, -0.5],
        [-0.8, 0, -0.82],
        [-0.25, 0, -0.35],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.18, 0.48],
      [
        [-0.45, 0, 0.5],
        [-0.8, 0, 0.82],
        [-0.25, 0, 0.35],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.18, 0.48],
      [
        [-0.4, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.18, 0.48],
      [
        [-0.4, 0, 0],
        [-0.65, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  const celebrate = new THREE.AnimationClip('celebrate', 0.8, [
    posTrack(
      'Hips',
      [0, 0.2, 0.4, 0.6, 0.8],
      [
        [0, 0.72, 0],
        [0, 0.98, 0],
        [0, 0.72, 0],
        [0, 0.98, 0],
        [0, 0.72, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.4, 0.8],
      [
        [0, 0, -2.55],
        [0, 0, -2.1],
        [0, 0, -2.55],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.4, 0.8],
      [
        [0, 0, 2.55],
        [0, 0, 2.1],
        [0, 0, 2.55],
      ],
    ),
  ]);

  const lose = new THREE.AnimationClip('lose', 0.9, [
    posTrack(
      'Hips',
      [0, 0.45, 0.9],
      [
        [0, 0.72, 0],
        [0, 0.62, 0],
        [0, 0.64, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.45, 0.9],
      [
        [0.1, 0, 0],
        [0.45, 0, 0],
        [0.42, 0, 0],
      ],
    ),
    quatTrack(
      'Head',
      [0, 0.45, 0.9],
      [
        [0, 0, 0],
        [0.35, 0, 0],
        [0.32, 0, 0],
      ],
    ),
  ]);

  // Authentic vertical high-leg Sepak Takraw aerial net block ("Chắn bóng giơ chân", arms tucked to chest)
  const block = new THREE.AnimationClip('block', 0.48, [
    posTrack(
      'Hips',
      [0, 0.16, 0.32, 0.48],
      [
        [0, 0.74, 0],
        [0, 0.9, 0],
        [0, 0.85, 0],
        [0, 0.7, 0],
      ],
    ),
    quatTrack(
      'Hips',
      [0, 0.16, 0.32, 0.48],
      [
        [0, 0.2, 0],
        [-0.08, 0.52, 0],
        [-0.05, 0.42, 0],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'Spine',
      [0, 0.16, 0.32, 0.48],
      [
        [0.08, 0.15, 0],
        [-0.24, 0.38, -0.22],
        [-0.14, 0.3, -0.14],
        [0.05, 0, 0],
      ],
    ),
    quatTrack(
      'RightUpperLeg',
      [0, 0.16, 0.32, 0.48],
      [
        [-0.55, 0.1, 0.12],
        [-2.18, 0.32, 0.34],
        [-2.05, 0.28, 0.28],
        [-0.1, 0, 0.03],
      ],
    ),
    quatTrack(
      'RightLowerLeg',
      [0, 0.16, 0.32, 0.48],
      [
        [0.65, 0, 0],
        [0.14, 0, 0],
        [0.18, 0, 0],
        [0.12, 0, 0],
      ],
    ),
    quatTrack(
      'RightFoot',
      [0, 0.16, 0.48],
      [
        [0, 0, 0],
        [0.45, 0.15, 0],
        [0, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperLeg',
      [0, 0.16, 0.48],
      [
        [-0.4, 0, -0.08],
        [-0.82, 0, -0.15],
        [-0.1, 0, -0.03],
      ],
    ),
    quatTrack(
      'LeftLowerLeg',
      [0, 0.16, 0.48],
      [
        [0.7, 0, 0],
        [1.38, 0, 0],
        [0.14, 0, 0],
      ],
    ),
    quatTrack(
      'LeftUpperArm',
      [0, 0.16, 0.48],
      [
        [0.2, 0, -0.16],
        [0.38, 0, -0.08],
        [0.16, 0, -0.18],
      ],
    ),
    quatTrack(
      'RightUpperArm',
      [0, 0.16, 0.48],
      [
        [0.2, 0, 0.16],
        [0.38, 0, 0.08],
        [0.16, 0, 0.18],
      ],
    ),
    quatTrack(
      'LeftLowerArm',
      [0, 0.16, 0.48],
      [
        [-0.6, 0, 0],
        [-1.25, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
    quatTrack(
      'RightLowerArm',
      [0, 0.16, 0.48],
      [
        [-0.6, 0, 0],
        [-1.25, 0, 0],
        [-0.45, 0, 0],
      ],
    ),
  ]);

  return {
    idle,
    run,
    strafe_left: strafeLeft,
    strafe_right: strafeRight,
    jump,
    block,
    receive_foot: receiveFoot,
    receive_knee: receiveKnee,
    receive_chest: receiveChest,
    receive_head: receiveHead,
    set,
    serve_toss: serveToss,
    serve_kick: serveKick,
    spike_bicycle: spikeBicycle,
    spike_roll: spikeRoll,
    dive,
    celebrate,
    lose,
  };
}
