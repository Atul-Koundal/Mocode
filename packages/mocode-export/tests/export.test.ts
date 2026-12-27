import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, sampleAt } from '@mocode/parser';
import { BONES, createSkeleton, poseSkeleton, worldPosition } from '@mocode/render';
import { jointOrder, sampleMotion, toBVH, toJSON } from '@mocode/export';

const SQUAT = `mocode exercise "Squat"
step "Down" 2s linear:
  spine: flex 20
  hips: flex 80
  knees: flex 92
  ankles: dorsiflex 12
  ground-lock: feet
step "Up" 1s linear:
  spine: flex 0
  hips: flex 0
  knees: flex 0
  ankles: dorsiflex 0
  ground-lock: feet
`;
const ASYM = `mocode exercise "March"
step "L" 1s linear:
  left.hips: flex 80
  left.knees: flex 80
  ground-lock: feet
`;

describe('motion sampling', () => {
  it('produces floor(duration * fps) + 1 frames', () => {
    expect(sampleMotion(parse(SQUAT), 30).frames).toHaveLength(91);
    expect(sampleMotion(parse(SQUAT), 10).frames).toHaveLength(31);
  });

  it('starts neutral on the floor', () => {
    const first = sampleMotion(parse(SQUAT), 30).frames[0]!;
    expect(first.root).toEqual([0, 0, 0]);
    for (const r of first.rotations) expect(r).toEqual([0, 0, 0]);
  });

  it('falls back to 30 fps for a nonsense rate', () => {
    expect(sampleMotion(parse(SQUAT), Number.NaN).fps).toBe(30);
    expect(sampleMotion(parse(SQUAT), -5).fps).toBe(30);
  });

  it('survives a document with no steps', () => {
    const motion = sampleMotion(parse('mocode exercise "x"'), 30);
    expect(motion.frames).toHaveLength(1);
  });

  it('records the target knee angle at the end of the step', () => {
    const motion = sampleMotion(parse(SQUAT), 30);
    const kneeIndex = motion.joints.indexOf('knee.L');
    expect(motion.frames[60]!.rotations[kneeIndex]![0]).toBeCloseTo(92, 3);
    expect(motion.frames[90]!.rotations[kneeIndex]![0]).toBeCloseTo(0, 3);
  });

  it('exports per-side motion asymmetrically', () => {
    const motion = sampleMotion(parse(ASYM), 30);
    const last = motion.frames[motion.frames.length - 1]!;
    expect(last.rotations[motion.joints.indexOf('knee.L')]![0]).toBeCloseTo(80, 3);
    expect(last.rotations[motion.joints.indexOf('knee.R')]![0]).toBe(0);
  });

  it('lowers the exported root when the squat descends (ground lock is in the data)', () => {
    const motion = sampleMotion(parse(SQUAT), 30);
    const ys = motion.frames.map((f) => f.root[1]);
    expect(Math.min(...ys)).toBeLessThan(-0.3);
    expect(ys[0]).toBe(0);
  });
});

describe('JSON', () => {
  it('is valid JSON with the declared shape', () => {
    const data = JSON.parse(toJSON(sampleMotion(parse(SQUAT), 30)));
    expect(data.format).toBe('mocode-motion');
    expect(data.joints).toEqual(jointOrder());
    expect(data.frames).toHaveLength(91);
    expect(data.frames[0].rotations).toHaveLength(data.joints.length);
  });
});

describe('BVH structure', () => {
  const bvh = toBVH(sampleMotion(parse(SQUAT), 30));
  const lines = bvh.trim().split('\n');

  it('opens with HIERARCHY and has a MOTION section', () => {
    expect(lines[0]).toBe('HIERARCHY');
    expect(lines).toContain('MOTION');
  });

  it('has balanced braces', () => {
    const opens = (bvh.match(/\{/g) ?? []).length;
    const closes = (bvh.match(/\}/g) ?? []).length;
    expect(opens).toBe(closes);
  });

  it('declares one End Site per leaf bone', () => {
    const leaves = BONES.filter((b) => !BONES.some((c) => c.parent === b.name));
    expect((bvh.match(/End Site/g) ?? []).length).toBe(leaves.length);
    expect(leaves).toHaveLength(7);
  });

  it('declares the frame count and every frame has the right number of values', () => {
    const joints = jointOrder().length;
    const expected = 6 + 3 * (joints - 1);
    const motionAt = lines.indexOf('MOTION');
    expect(lines[motionAt + 1]).toBe('Frames: 91');
    const rows = lines.slice(motionAt + 3);
    expect(rows).toHaveLength(91);
    for (const row of rows) expect(row.split(' ')).toHaveLength(expected);
  });

  it('writes offsets in centimetres', () => {
    expect(bvh).toContain('OFFSET 0 95 0');
    expect(bvh).toContain('OFFSET 9 0 0');
  });
});

/** Independent forward kinematics straight from the BVH text, no Three.js. */
type Mat = number[][];
const mul = (a: Mat, b: Mat): Mat => a.map((_, i) => b[0]!.map((_, j) => a[i]!.reduce((s, _, k) => s + a[i]![k]! * b[k]![j]!, 0)));
const rad = (d: number) => (d * Math.PI) / 180;
const rx = (d: number): Mat => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [[1,0,0,0],[0,c,-s,0],[0,s,c,0],[0,0,0,1]]; };
const ry = (d: number): Mat => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [[c,0,s,0],[0,1,0,0],[-s,0,c,0],[0,0,0,1]]; };
const rz = (d: number): Mat => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [[c,-s,0,0],[s,c,0,0],[0,0,1,0],[0,0,0,1]]; };
const tr = (x: number, y: number, z: number): Mat => [[1,0,0,x],[0,1,0,y],[0,0,1,z],[0,0,0,1]];

function bvhEndSites(text: string, frameIndex: number): [number, number, number][] {
  const lines = text.trim().split('\n').map((l) => l.trim());
  const motionAt = lines.indexOf('MOTION');
  const values = lines[motionAt + 3 + frameIndex]!.split(' ').map(Number);
  let cursor = 0;
  const out: [number, number, number][] = [];
  let i = 1;

  const parseJoint = (parent: Mat, isRoot: boolean): void => {
    i += 2; // name line, "{"
    const offset = lines[i++]!.split(/\s+/).slice(1).map(Number) as [number, number, number];
    const channelLine = lines[i++]!.split(/\s+/);
    const n = Number(channelLine[1]);
    const vals = values.slice(cursor, cursor + n);
    cursor += n;
    let m = mul(parent, tr(...offset));
    if (isRoot) m = mul(m, tr(vals[0]!, vals[1]!, vals[2]!));
    const r = isRoot ? vals.slice(3) : vals;
    // BVH: matrices multiply in the order the channels are listed.
    m = mul(mul(mul(m, rx(r[0]!)), ry(r[1]!)), rz(r[2]!));
    while (lines[i] !== '}') {
      if (lines[i] === 'End Site') {
        i += 2;
        const o = lines[i++]!.split(/\s+/).slice(1).map(Number) as [number, number, number];
        out.push([m[0]![0]! * 0 + mul(m, tr(...o))[0]![3]!, mul(m, tr(...o))[1]![3]!, mul(m, tr(...o))[2]![3]!]);
        i += 1; // "}"
      } else {
        parseJoint(m, false);
      }
    }
    i += 1; // closing brace
  };
  const identity: Mat = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]];
  parseJoint(identity, true);
  return out;
}

describe('BVH rotation convention', () => {
  it('reproduces the live skeleton: every End Site matches forward kinematics', () => {
    const doc = parse(`${SQUAT}`);
    const motion = sampleMotion(doc, 30);
    const bvh = toBVH(motion);
    const skeleton = createSkeleton();
    const leafOrder: string[] = [];
    const walk = (name: string): void => {
      const kids = BONES.filter((b) => b.parent === name);
      if (kids.length === 0) leafOrder.push(name);
      for (const k of kids) walk(k.name);
    };
    walk('root');

    for (const frame of [0, 20, 45, 60, 75, 90]) {
      const sample = sampleAt(doc, motion.frames[frame]!.time);
      poseSkeleton(skeleton, sample.channels, sample.groundLock);
      const sites = bvhEndSites(bvh, frame);
      expect(sites).toHaveLength(leafOrder.length);
      sites.forEach((site, k) => {
        const live = worldPosition(skeleton, leafOrder[k]!);
        expect(site[0]).toBeCloseTo(live.x * 100, 2);
        expect(site[1]).toBeCloseTo(live.y * 100, 2);
        expect(site[2]).toBeCloseTo(live.z * 100, 2);
      });
    }
  });

  it('also holds for an asymmetric pose with torso rotation', () => {
    const doc = parse(`mocode exercise "x"
step "a" 1s linear:
  left.shoulders: flex 70, abduct 40
  right.hips: flex 50, abduct 20
  spine: rotate 30, flex 15
  neck: rotate -40
  ground-lock: feet
`);
    const motion = sampleMotion(doc, 30);
    const bvh = toBVH(motion);
    const skeleton = createSkeleton();
    poseSkeleton(skeleton, sampleAt(doc, 1).channels, 'feet');
    const sites = bvhEndSites(bvh, 30);
    const crown = sites[0]!;
    const live = worldPosition(skeleton, 'crown');
    expect(crown[0]).toBeCloseTo(live.x * 100, 2);
    expect(crown[1]).toBeCloseTo(live.y * 100, 2);
    expect(crown[2]).toBeCloseTo(live.z * 100, 2);
  });
});

describe('root travel in JSON and BVH', () => {
  const walk = parse(readFileSync(new URL('../../../spec/examples/walk-cycle.mocode', import.meta.url), 'utf8'));
  const motion = sampleMotion(walk, 30);

  it('ends exactly on the clip\u2019s duration even when that falls between frames', () => {
    // 1.08 s at 30 fps: the grid stops at 1.0667 s, so the exact end is added.
    expect(motion.frames[motion.frames.length - 1]!.time).toBeCloseTo(1.08, 6);
    expect(motion.frames).toHaveLength(34);
  });

  it('JSON root travels with the figure and opens on the contact pose', () => {
    expect(motion.frames[0]!.root[2]).toBeCloseTo(0, 6);
    expect(motion.frames[motion.frames.length - 1]!.root[2]).toBeCloseTo(1.387, 2);
    const hip = motion.frames[0]!.rotations[motion.joints.indexOf('hip.L')]![0];
    expect(Math.abs(hip)).toBeGreaterThan(15); // not neutral at frame zero
  });

  it('BVH root position channels carry the travel, in centimetres', () => {
    const bvh = toBVH(motion);
    const lines = bvh.trim().split('\n');
    const rows = lines.slice(lines.indexOf('MOTION') + 3).map((r) => r.split(' ').map(Number));
    expect(rows[0]![2]).toBeCloseTo(0, 3);
    expect(rows[rows.length - 1]![2]).toBeCloseTo(138.7, 0);
  });

  it('BVH reproduces forward kinematics through a travelling, turning clip', () => {
    const doc = parse(`mocode exercise "x"
step "a" 1s linear:
  root: forward 1.2, left 0.4, turn 70
  hips: flex 30
  left.shoulders: abduct 50
  ground-lock: pin
`);
    const m = sampleMotion(doc, 30);
    const bvh = toBVH(m);
    const skeleton = createSkeleton();
    poseSkeleton(skeleton, sampleAt(doc, 1).channels, 'pin');
    const leafOrder: string[] = [];
    const walkBones = (name: string): void => {
      const kids = BONES.filter((b) => b.parent === name);
      if (kids.length === 0) leafOrder.push(name);
      for (const k of kids) walkBones(k.name);
    };
    walkBones('root');
    const sites = bvhEndSites(bvh, 30);
    sites.forEach((site, k) => {
      const live = worldPosition(skeleton, leafOrder[k]!);
      expect(site[0]).toBeCloseTo(live.x * 100, 2);
      expect(site[1]).toBeCloseTo(live.y * 100, 2);
      expect(site[2]).toBeCloseTo(live.z * 100, 2);
    });
  });
});
