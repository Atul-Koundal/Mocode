import { Object3D, Vector3 } from 'three';
import {
  channelKey,
  type ChannelKey,
  type ChannelName,
  type GroundLock,
  type JointGroup
} from '@mocode/parser';
import { BONES, neutralPositions, rotationFor, SOLE_CONTACTS, SOLE_POINTS, type BoneSpec } from './rig.js';

export interface Skeleton {
  readonly root: Object3D;
  readonly nodes: ReadonlyMap<string, Object3D>;
  readonly specs: ReadonlyMap<string, BoneSpec>;
}

export function createSkeleton(): Skeleton {
  const nodes = new Map<string, Object3D>();
  const specs = new Map<string, BoneSpec>();
  for (const spec of BONES) {
    const node = new Object3D();
    node.name = spec.name;
    node.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
    if (spec.parent !== null) {
      const parent = nodes.get(spec.parent);
      if (parent === undefined) throw new Error(`Bone "${spec.name}" references missing parent "${spec.parent}".`);
      parent.add(node);
    }
    nodes.set(spec.name, node);
    specs.set(spec.name, spec);
  }
  const root = nodes.get('root');
  if (root === undefined) throw new Error('Rig has no root bone.');
  return { root, nodes, specs };
}

export function nodeOf(skeleton: Skeleton, name: string): Object3D {
  const node = skeleton.nodes.get(name);
  if (node === undefined) throw new Error(`Unknown bone "${name}".`);
  return node;
}

/** World-space position of a bone. Call after posing. */
export function worldPosition(skeleton: Skeleton, name: string): Vector3 {
  return nodeOf(skeleton, name).getWorldPosition(new Vector3());
}

/** Apply absolute channel angles (degrees) to the skeleton. Pure forward kinematics. */
export function applyPose(skeleton: Skeleton, channels: Readonly<Record<ChannelKey, number>>): void {
  for (const [name, node] of skeleton.nodes) {
    const spec = skeleton.specs.get(name);
    if (spec === undefined) continue;
    // A per-side key ("knees.flex.L") wins over the symmetric key when present.
    const read = (group: JointGroup, channel: ChannelName): number => {
      const base = channelKey(group, channel);
      if (spec.side !== undefined) {
        const sided = channels[`${base}.${spec.side}`];
        if (sided !== undefined) return sided;
      }
      return channels[base] ?? 0;
    };
    const rotation = rotationFor(spec, read);
    node.rotation.set(rotation.x, rotation.y, rotation.z, 'XYZ');
  }
  // Root travel is in world axes; ground lock then adjusts Y only.
  skeleton.root.position.set(channels['root.side'] ?? 0, 0, channels['root.forward'] ?? 0);
  skeleton.root.updateMatrixWorld(true);
}

/** Lowest sole point in world space: the heel/toe centre points and every sole corner. */
export function lowestSole(skeleton: Skeleton): number {
  let lowest = Number.POSITIVE_INFINITY;
  for (const name of SOLE_POINTS) {
    lowest = Math.min(lowest, worldPosition(skeleton, name).y);
  }
  const point = new Vector3();
  for (const contact of SOLE_CONTACTS) {
    point.set(contact.offset[0], contact.offset[1], contact.offset[2]);
    nodeOf(skeleton, contact.bone).localToWorld(point);
    lowest = Math.min(lowest, point.y);
  }
  return lowest;
}

/** Within this height a foot counts as fully planted; above it the pin lets go, smoothly. */
const PIN_RELEASE = 0.003;

const smoothstep = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Where each sole's centre stands in the neutral pose, root at the origin: x = ±0.09, z = 0.06. */
function neutralFootCentre(side: 'L' | 'R'): [number, number] {
  const foot = neutralPositions().get(`foot.${side}`)!;
  const mine = SOLE_CONTACTS.filter((c) => c.bone === `foot.${side}`);
  const z = mine.reduce((sum, c) => sum + c.offset[2], 0) / mine.length;
  const x = mine.reduce((sum, c) => sum + c.offset[0], 0) / mine.length;
  return [foot[0] + x, foot[2] + z];
}

/**
 * Pin the planted feet: translate the root horizontally so each planted foot stands
 * where it stood in the neutral pose (plus any root travel and turn the author set).
 * Feet blend by how close to the floor they are, so lifting a foot never makes the
 * figure jump. Still a translation, not a solver.
 */
function pinFeet(skeleton: Skeleton): void {
  const root = skeleton.root;
  const yaw = root.rotation.y;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const point = new Vector3();

  let sx = 0;
  let sz = 0;
  let total = 0;
  for (const side of ['L', 'R'] as const) {
    const contacts = SOLE_CONTACTS.filter((c) => c.bone === `foot.${side}`);
    let lowest = Number.POSITIVE_INFINITY;
    let cx = 0;
    let cz = 0;
    for (const contact of contacts) {
      point.set(contact.offset[0], contact.offset[1], contact.offset[2]);
      nodeOf(skeleton, contact.bone).localToWorld(point);
      lowest = Math.min(lowest, point.y);
      cx += point.x / contacts.length;
      cz += point.z / contacts.length;
    }
    const weight = 1 - smoothstep(lowest / PIN_RELEASE);
    const [lx, lz] = neutralFootCentre(side);
    // The neutral foot centre, carried by the author's root travel and yaw.
    const rx = root.position.x + lx * cos + lz * sin;
    const rz = root.position.z - lx * sin + lz * cos;
    sx += (rx - cx) * weight;
    sz += (rz - cz) * weight;
    total += weight;
  }
  if (total <= 0) return;
  root.position.x += sx / total;
  root.position.z += sz / total;
  root.updateMatrixWorld(true);
}

/**
 * Ground lock: translate the whole root so the lowest sole rests at floor level
 * (`feet`), and with `pin` also keep the planted foot where it stood. A translation,
 * not a solver.
 */
export function applyGroundLock(skeleton: Skeleton, mode: GroundLock): void {
  if (mode === 'none') return;
  const lowest = lowestSole(skeleton);
  if (!Number.isFinite(lowest)) return;
  skeleton.root.position.y -= lowest;
  skeleton.root.updateMatrixWorld(true);
  if (mode === 'pin') pinFeet(skeleton);
}

export function poseSkeleton(
  skeleton: Skeleton,
  channels: Readonly<Record<ChannelKey, number>>,
  groundLock: GroundLock = 'feet'
): Skeleton {
  applyPose(skeleton, channels);
  applyGroundLock(skeleton, groundLock);
  return skeleton;
}
