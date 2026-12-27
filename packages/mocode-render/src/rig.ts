import type { ChannelName, JointGroup } from '@mocode/parser';

export type Side = 'L' | 'R';

/**
 * Which way a bone points. Bones pointing UP the Y axis pitch forward on a
 * POSITIVE X rotation; bones hanging DOWN pitch forward on a NEGATIVE one.
 */
export type BoneAxis = 'up' | 'down' | 'forward';

export interface BoneSpec {
  readonly name: string;
  readonly parent: string | null;
  readonly offset: readonly [number, number, number];
  readonly axis: BoneAxis;
  /** Joint group driving this node's rotation, if any. */
  readonly group?: JointGroup;
  readonly side?: Side;
}

/** Segment lengths in metres. They sum to 1.75 m at the crown. */
export const RIG_DIMENSIONS = {
  hipHeight: 0.95,
  lumbar: 0.25,
  thorax: 0.25,
  cervical: 0.1,
  headToCrown: 0.2,
  shoulderHalfWidth: 0.19,
  shoulderDrop: 0.22,
  upperArm: 0.3,
  forearm: 0.27,
  hand: 0.18,
  hipHalfWidth: 0.09,
  thigh: 0.45,
  shin: 0.43,
  ankleHeight: 0.07,
  heelBack: 0.06,
  toeForward: 0.18
} as const;

const D = RIG_DIMENSIONS;

/** +X is the figure's LEFT: the figure faces +Z with Y up, right-handed. */
export function sideSign(side: Side): 1 | -1 {
  return side === 'L' ? 1 : -1;
}

function limb(side: Side): BoneSpec[] {
  const s = sideSign(side);
  return [
    { name: `shoulder.${side}`, parent: 'chest', offset: [s * D.shoulderHalfWidth, D.shoulderDrop, 0], axis: 'down', group: 'shoulders', side },
    { name: `elbow.${side}`, parent: `shoulder.${side}`, offset: [0, -D.upperArm, 0], axis: 'down', group: 'elbows', side },
    { name: `hand.${side}`, parent: `elbow.${side}`, offset: [0, -D.forearm, 0], axis: 'down', group: 'wrists', side },
    { name: `handTip.${side}`, parent: `hand.${side}`, offset: [0, -D.hand, 0], axis: 'down', side },
    { name: `hip.${side}`, parent: 'pelvis', offset: [s * D.hipHalfWidth, 0, 0], axis: 'down', group: 'hips', side },
    { name: `knee.${side}`, parent: `hip.${side}`, offset: [0, -D.thigh, 0], axis: 'down', group: 'knees', side },
    { name: `ankle.${side}`, parent: `knee.${side}`, offset: [0, -D.shin, 0], axis: 'down', side },
    { name: `foot.${side}`, parent: `ankle.${side}`, offset: [0, 0, 0], axis: 'forward', group: 'ankles', side },
    { name: `heel.${side}`, parent: `foot.${side}`, offset: [0, -D.ankleHeight, -D.heelBack], axis: 'forward', side },
    { name: `toe.${side}`, parent: `foot.${side}`, offset: [0, -D.ankleHeight, D.toeForward], axis: 'forward', side }
  ];
}

export const BONES: readonly BoneSpec[] = [
  { name: 'root', parent: null, offset: [0, 0, 0], axis: 'up', group: 'root' },
  { name: 'pelvis', parent: 'root', offset: [0, D.hipHeight, 0], axis: 'up' },
  { name: 'spine', parent: 'pelvis', offset: [0, 0, 0], axis: 'up', group: 'spine' },
  { name: 'chest', parent: 'spine', offset: [0, D.lumbar, 0], axis: 'up', group: 'chest' },
  { name: 'neck', parent: 'chest', offset: [0, D.thorax, 0], axis: 'up', group: 'neck' },
  { name: 'head', parent: 'neck', offset: [0, D.cervical, 0], axis: 'up' },
  { name: 'crown', parent: 'head', offset: [0, D.headToCrown, 0], axis: 'up' },
  ...limb('L'),
  ...limb('R')
];

export const SOLE_POINTS: readonly string[] = ['heel.L', 'toe.L', 'heel.R', 'toe.R'];

/** Half the shoe width in metres. Also the lateral extent of the sole contacts. */
export const FOOT_HALF_WIDTH = 0.045;

export interface SoleContact {
  readonly bone: string;
  /** Position in the bone's local space, metres. */
  readonly offset: readonly [number, number, number];
}

/**
 * Points that may touch the floor: the four corners of each sole. Ground lock
 * rests the lowest of these on y = 0, so a foot that rolls with an abducted leg
 * stands on its edge instead of sinking into the floor.
 */
export const SOLE_CONTACTS: readonly SoleContact[] = (['L', 'R'] as const).flatMap((side) =>
  ([-1, 1] as const).flatMap((x) =>
    ([-D.heelBack, D.toeForward] as const).map(
      (z): SoleContact => ({ bone: `foot.${side}`, offset: [x * FOOT_HALF_WIDTH, -D.ankleHeight, z] })
    )
  )
);

/** Bone pairs that must mirror when no asymmetric channel is set. */
export const MIRROR_PAIRS: readonly (readonly [string, string])[] = [
  ['shoulder.L', 'shoulder.R'],
  ['elbow.L', 'elbow.R'],
  ['hand.L', 'hand.R'],
  ['handTip.L', 'handTip.R'],
  ['hip.L', 'hip.R'],
  ['knee.L', 'knee.R'],
  ['ankle.L', 'ankle.R'],
  ['heel.L', 'heel.R'],
  ['toe.L', 'toe.R']
];

export const STANDING_CROWN_HEIGHT =
  D.hipHeight + D.lumbar + D.thorax + D.cervical + D.headToCrown;

export interface EulerXYZ {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * Map channel values (degrees) onto a node's Euler rotation (radians).
 *
 * Sign convention:
 *  - up bones pitch forward on +X, down bones on -X;
 *  - knee flexion is the exception: +X, swinging the shin backward;
 *  - abduction is Z, mirrored between left and right;
 *  - the root yaws about Y (its travel is translation, applied in applyPose).
 */
export function rotationFor(
  spec: BoneSpec,
  read: (group: JointGroup, channel: ChannelName) => number
): EulerXYZ {
  if (spec.group === undefined) return { x: 0, y: 0, z: 0 };
  const group = spec.group;
  const s = spec.side === undefined ? 1 : sideSign(spec.side);

  switch (group) {
    case 'spine':
    case 'chest':
    case 'neck':
      return { x: rad(read(group, 'flex')), y: rad(read(group, 'rotate')), z: 0 };
    case 'shoulders':
      return { x: -rad(read(group, 'flex')), y: 0, z: s * rad(read(group, 'abduct')) };
    case 'elbows':
      return { x: -rad(read(group, 'flex')), y: 0, z: 0 };
    case 'wrists':
      // A hanging bone, like the elbow: flexion carries the fingertips forward.
      return { x: -rad(read(group, 'flex')), y: 0, z: s * rad(read(group, 'abduct')) };
    case 'root':
      // Yaw about +Y. Positive turns the figure to its left (+Z toward +X).
      return { x: 0, y: rad(read(group, 'turn')), z: 0 };
    case 'hips':
      return { x: -rad(read(group, 'flex')), y: 0, z: s * rad(read(group, 'abduct')) };
    case 'knees':
      return { x: rad(read(group, 'flex')), y: 0, z: 0 };
    case 'ankles':
      return { x: -rad(read(group, 'dorsiflex')), y: 0, z: 0 };
    default:
      return { x: 0, y: 0, z: 0 };
  }
}

/** Neutral-pose world position of every bone: the sum of offsets down the hierarchy. */
export function neutralPositions(): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  for (const bone of BONES) {
    const parent = bone.parent === null ? ([0, 0, 0] as [number, number, number]) : out.get(bone.parent)!;
    out.set(bone.name, [parent[0] + bone.offset[0], parent[1] + bone.offset[1], parent[2] + bone.offset[2]]);
  }
  return out;
}

