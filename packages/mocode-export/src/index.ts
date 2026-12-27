import { sampleAt, totalDuration, type MocodeDocument } from '@mocode/parser';
import { BONES, createSkeleton, poseSkeleton, type Skeleton } from '@mocode/render';
import { keyTimes } from './time.js';

/**
 * Motion export. Frames come from the same sampler and the same forward
 * kinematics the viewer uses, so an exported file is what you saw on screen.
 * Angles are degrees; BVH lengths are centimetres, JSON lengths are metres.
 */

export interface MotionFrame {
  readonly time: number;
  /** Root translation in metres, after ground lock. */
  readonly root: readonly [number, number, number];
  /** Euler XYZ rotation in degrees for each entry of `joints`, in order. */
  readonly rotations: readonly (readonly [number, number, number])[];
}

export interface Motion {
  readonly title: string;
  readonly fps: number;
  readonly duration: number;
  readonly joints: readonly string[];
  readonly frames: readonly MotionFrame[];
}

export { toGLB, boneNodeName, type GlbOptions } from './glb.js';
export { unityBundle, slugOf, type BundleOptions } from './bundle.js';
export { zipStore, crc32, type ZipEntry } from './zip.js';

const DEG = 180 / Math.PI;
const round = (v: number, places = 5): number => {
  const f = 10 ** places;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
};

const childrenOf = (name: string) => BONES.filter((b) => b.parent === name);
const isLeaf = (name: string): boolean => childrenOf(name).length === 0;

/** Non-leaf bones in depth-first order. Leaves become BVH End Sites. */
export function jointOrder(): string[] {
  const out: string[] = [];
  const walk = (name: string): void => {
    if (isLeaf(name)) return;
    out.push(name);
    for (const child of childrenOf(name)) walk(child.name);
  };
  walk('root');
  return out;
}

export function sampleMotion(doc: MocodeDocument, fps = 30): Motion {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const duration = totalDuration(doc);
  const grid = keyTimes(duration, safeFps);
  const joints = jointOrder();
  const skeleton: Skeleton = createSkeleton();
  const frames: MotionFrame[] = [];

  for (const time of grid) {
    const sample = sampleAt(doc, time);
    poseSkeleton(skeleton, sample.channels, sample.groundLock);
    const root = skeleton.root.position;
    const rotations = joints.map((name) => {
      const r = skeleton.nodes.get(name)!.rotation;
      return [round(r.x * DEG), round(r.y * DEG), round(r.z * DEG)] as const;
    });
    frames.push({ time: round(time, 6), root: [round(root.x), round(root.y), round(root.z)], rotations });
  }
  return { title: doc.title, fps: safeFps, duration, joints, frames };
}

export function toJSON(motion: Motion): string {
  return JSON.stringify(
    {
      format: 'mocode-motion',
      version: 1,
      title: motion.title,
      fps: motion.fps,
      duration: motion.duration,
      units: { length: 'm', angle: 'deg' },
      rotationOrder: 'XYZ',
      joints: motion.joints,
      frames: motion.frames.map((f) => ({ t: f.time, root: f.root, rotations: f.rotations }))
    },
    null,
    1
  );
}

const cm = (v: number): string => String(round(v * 100, 4));

export function toBVH(motion: Motion): string {
  const lines: string[] = ['HIERARCHY'];

  const emit = (name: string, depth: number): void => {
    const spec = BONES.find((b) => b.name === name)!;
    const pad = '  '.repeat(depth);
    const root = name === 'root';
    lines.push(`${pad}${root ? 'ROOT' : 'JOINT'} ${name}`, `${pad}{`);
    lines.push(`${pad}  OFFSET ${spec.offset.map((v) => cm(v)).join(' ')}`);
    lines.push(
      `${pad}  CHANNELS ${root ? '6 Xposition Yposition Zposition' : '3'} Xrotation Yrotation Zrotation`
    );
    for (const child of childrenOf(name)) {
      if (isLeaf(child.name)) {
        lines.push(`${pad}  End Site`, `${pad}  {`, `${pad}    OFFSET ${child.offset.map((v) => cm(v)).join(' ')}`, `${pad}  }`);
      } else {
        emit(child.name, depth + 1);
      }
    }
    lines.push(`${pad}}`);
  };
  emit('root', 0);

  lines.push('MOTION', `Frames: ${motion.frames.length}`, `Frame Time: ${round(1 / motion.fps, 6)}`);
  for (const frame of motion.frames) {
    const values: number[] = [round(frame.root[0] * 100, 4), round(frame.root[1] * 100, 4), round(frame.root[2] * 100, 4)];
    for (const [x, y, z] of frame.rotations) values.push(x, y, z);
    lines.push(values.join(' '));
  }
  return `${lines.join('\n')}\n`;
}
