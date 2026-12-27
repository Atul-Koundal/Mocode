import { Object3D, Vector3 } from 'three';
import {
  channelKey,
  type ChannelKey,
  type ChannelName,
  type GroundLock,
  type JointGroup
} from '@mocode/parser';
import { BONES, rotationFor, SOLE_CONTACTS, SOLE_POINTS, type BoneSpec } from './rig.js';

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
  skeleton.root.position.y = 0;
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

/**
 * Ground lock: translate the whole root so the lowest sole rests at floor level.
 * A translation, not a solver.
 */
export function applyGroundLock(skeleton: Skeleton, mode: GroundLock): void {
  if (mode !== 'feet') return;
  const lowest = lowestSole(skeleton);
  if (!Number.isFinite(lowest)) return;
  skeleton.root.position.y -= lowest;
  skeleton.root.updateMatrixWorld(true);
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
