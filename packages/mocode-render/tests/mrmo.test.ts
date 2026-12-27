import { describe, expect, it } from 'vitest';
import { parse, sampleAt, totalDuration } from '@mocode/parser';
import {
  attachMrMo,
  BONES,
  buildMrMo,
  createSkeleton,
  DEFAULT_PALETTE,
  neutralPositions,
  poseSkeleton,
  SOLE_CONTACTS,
  triangleCount,
  worldPosition,
  type MoPart
} from '@mocode/render';
import { Vector3, type Mesh } from 'three';

const mo = buildMrMo();

function vertices(part: MoPart): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < part.positions.length; i += 3) out.push([part.positions[i]!, part.positions[i + 1]!, part.positions[i + 2]!]);
  return out;
}

describe('Mr MO geometry', () => {
  it('binds every part to a bone that exists in the rig', () => {
    const names = new Set(BONES.map((b) => b.name));
    for (const part of mo.parts) expect(names.has(part.bone)).toBe(true);
  });

  it('has unique part names', () => {
    expect(new Set(mo.parts.map((p) => p.name)).size).toBe(mo.parts.length);
  });

  it('is low-poly: a few hundred triangles at most', () => {
    expect(triangleCount(mo)).toBeGreaterThan(200);
    expect(triangleCount(mo)).toBeLessThan(1500);
  });

  it('uses every material in the palette', () => {
    expect(new Set(mo.parts.map((p) => p.material))).toEqual(new Set(Object.keys(DEFAULT_PALETTE)));
  });

  it('has finite vertices and unit flat normals', () => {
    for (const part of mo.parts) {
      expect(part.positions.length % 9).toBe(0);
      expect(part.normals.length).toBe(part.positions.length);
      for (const v of part.positions) expect(Number.isFinite(v)).toBe(true);
      for (let i = 0; i < part.normals.length; i += 3) {
        expect(Math.hypot(part.normals[i]!, part.normals[i + 1]!, part.normals[i + 2]!)).toBeCloseTo(1, 5);
      }
    }
  });

  it('faces every triangle outward', () => {
    for (const part of mo.parts) {
      const vs = vertices(part);
      const c = [0, 0, 0];
      for (const v of vs) for (let k = 0; k < 3; k++) c[k]! += v[k]! / vs.length;
      for (let t = 0; t < vs.length; t += 3) {
        const cx = (vs[t]![0] + vs[t + 1]![0] + vs[t + 2]![0]) / 3 - c[0]!;
        const cy = (vs[t]![1] + vs[t + 1]![1] + vs[t + 2]![1]) / 3 - c[1]!;
        const cz = (vs[t]![2] + vs[t + 1]![2] + vs[t + 2]![2]) / 3 - c[2]!;
        const n = part.normals.slice(t * 3, t * 3 + 3);
        expect(n[0]! * cx + n[1]! * cy + n[2]! * cz).toBeGreaterThan(0);
      }
    }
  });

  it('is the rig\u2019s height: floor to crown', () => {
    const ys = mo.parts.flatMap(vertices).map((v) => v[1]);
    expect(Math.min(...ys)).toBeCloseTo(0, 9);
    expect(Math.max(...ys)).toBeGreaterThan(1.7);
    expect(Math.max(...ys)).toBeLessThan(1.76);
  });

  it('is left/right symmetric: every L part mirrors its R part', () => {
    for (const part of mo.parts.filter((p) => p.name.endsWith('.L'))) {
      const twin = mo.parts.find((p) => p.name === part.name.replace(/\.L$/, '.R'))!;
      expect(twin).toBeDefined();
      const key = (v: number[]) => v.map((x) => x.toFixed(6)).join(',');
      const left = new Set(vertices(part).map((v) => key([-v[0], v[1], v[2]])));
      const right = new Set(vertices(twin).map((v) => key(v)));
      expect(left).toEqual(right);
    }
  });

  it('keeps the midline parts centred on x = 0', () => {
    for (const name of ['pelvis', 'abdomen', 'chest', 'neck']) {
      const vs = vertices(mo.parts.find((p) => p.name === name)!);
      expect(Math.min(...vs.map((v) => v[0]))).toBeCloseTo(-Math.max(...vs.map((v) => v[0])), 6);
    }
  });

  it('puts the sole bottom exactly on the rig\u2019s sole contacts', () => {
    const at = neutralPositions();
    for (const contact of SOLE_CONTACTS) {
      const foot = at.get(contact.bone)!;
      const sole = vertices(mo.parts.find((p) => p.name === `sole.${contact.bone.slice(-1)}`)!);
      const target = [foot[0] + contact.offset[0], foot[1] + contact.offset[1], foot[2] + contact.offset[2]];
      expect(sole.some((v) => v.every((c, k) => Math.abs(c - target[k]!) < 1e-6))).toBe(true);
    }
  });

  it('accepts a palette override without touching the rest', () => {
    const custom = buildMrMo({ palette: { shirt: 0xff0000 } });
    expect(custom.palette.shirt).toBe(0xff0000);
    expect(custom.palette.skin).toBe(DEFAULT_PALETTE.skin);
  });
});

describe('Mr MO on the skeleton', () => {
  function worldVertices(skeleton: ReturnType<typeof createSkeleton>, meshes: Mesh[]): Vector3[] {
    const out: Vector3[] = [];
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) out.push(mesh.localToWorld(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i))));
    }
    return out;
  }

  it('reproduces the neutral geometry when attached and posed neutral', () => {
    const skeleton = createSkeleton();
    const meshes = attachMrMo(skeleton, mo);
    poseSkeleton(skeleton, {}, 'feet');
    const ours = worldVertices(skeleton, meshes);
    const expected = mo.parts.flatMap(vertices);
    expect(ours).toHaveLength(expected.length);
    ours.forEach((v, i) => {
      expect(v.x).toBeCloseTo(expected[i]![0], 5);
      expect(v.y).toBeCloseTo(expected[i]![1], 5);
      expect(v.z).toBeCloseTo(expected[i]![2], 5);
    });
  });

  // The invariant that makes ground lock honest for a solid body: through every
  // example, the lowest point of the mesh sits on the floor. Not above it, and
  // not through it.
  for (const file of ['squat', 'deadlift', 'jumping-jacks', 'single-arm-raise', 'march-in-place', 'walk-cycle', 'front-kick', 'pick-up', 'throw-overhand']) {
    it(`never sinks into or floats off the floor during ${file}`, async () => {
      const { readFileSync } = await import('node:fs');
      const source = readFileSync(new URL(`../../../spec/examples/${file}.mocode`, import.meta.url), 'utf8');
      const doc = parse(source);
      const skeleton = createSkeleton();
      const meshes = attachMrMo(skeleton, mo);
      const duration = totalDuration(doc);
      for (let i = 0; i <= 120; i++) {
        const sample = sampleAt(doc, (i / 120) * duration);
        poseSkeleton(skeleton, sample.channels, sample.groundLock);
        const lowest = Math.min(...worldVertices(skeleton, meshes).map((v) => v.y));
        expect(Math.abs(lowest)).toBeLessThan(1e-5);
      }
    });
  }

  it('keeps the head above the shoulders in a squat', () => {
    const doc = parse(`mocode exercise "x"\nstep "a" 1s linear:\n  hips: flex 80\n  knees: flex 92\n  ground-lock: feet\n`);
    const skeleton = createSkeleton();
    poseSkeleton(skeleton, sampleAt(doc, 1).channels, 'feet');
    expect(worldPosition(skeleton, 'crown').y).toBeGreaterThan(worldPosition(skeleton, 'shoulder.L').y);
  });
});
