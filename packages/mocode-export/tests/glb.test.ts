import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import validator from 'gltf-validator';
import { AnimationMixer, LoopOnce, PropertyBinding, SkinnedMesh, Vector3, type AnimationClip, type Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parse, sampleAt, totalDuration } from '@mocode/parser';
import { BONES, buildMrMo, createSkeleton, poseSkeleton, triangleCount, worldPosition } from '@mocode/render';
import { boneNodeName, toGLB } from '@mocode/export';

const example = (name: string) => parse(readFileSync(new URL(`../../../spec/examples/${name}.mocode`, import.meta.url), 'utf8'));
const SQUAT = example('squat');
const LIBRARY = readdirSync(new URL('../../../spec/examples/', import.meta.url))
  .filter((f) => f.endsWith('.mocode'))
  .map((f) => f.replace(/\.mocode$/, ''));

async function load(bytes: Uint8Array): Promise<GLTF> {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(copy, '');
}

async function validate(bytes: Uint8Array) {
  const report = await validator.validateBytes(new Uint8Array(bytes));
  return report.issues;
}

/** Play a clip once and hold its last pose: a looping action would wrap t == duration back to 0. */
function player(gltf: GLTF): AnimationMixer {
  const mixer = new AnimationMixer(gltf.scene);
  const action = mixer.clipAction(gltf.animations[0] as AnimationClip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  return mixer;
}

const nodeName = (bone: string): string => PropertyBinding.sanitizeNodeName(boneNodeName(bone));
const find = (root: Object3D, bone: string): Object3D => root.getObjectByName(nodeName(bone))!;

describe('GLB container', () => {
  it('starts with the glTF magic and declares its own length', () => {
    const bytes = toGLB(SQUAT);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(bytes.byteLength);
    expect(bytes.byteLength % 4).toBe(0);
  });

  it('passes the Khronos glTF validator with no errors, warnings or infos', async () => {
    for (const name of LIBRARY) {
      const issues = await validate(toGLB(example(name)));
      expect({ name, errors: issues.numErrors, warnings: issues.numWarnings, infos: issues.numInfos }).toEqual({
        name,
        errors: 0,
        warnings: 0,
        infos: 0
      });
    }
  });

  it('is valid without the mesh (skeleton and clip only)', async () => {
    const issues = await validate(toGLB(SQUAT, { mesh: false }));
    expect(issues.numErrors).toBe(0);
  });

  it('is valid for a document with no steps', async () => {
    const issues = await validate(toGLB(parse('mocode exercise "empty"')));
    expect(issues.numErrors).toBe(0);
  });

  it('is deterministic: the same document gives the same bytes', () => {
    expect(Buffer.from(toGLB(SQUAT)).equals(Buffer.from(toGLB(SQUAT)))).toBe(true);
  });

  it('stays small: a squat cycle is under 200 KB', () => {
    expect(toGLB(SQUAT).byteLength).toBeLessThan(200_000);
  });
});

describe('GLB contents, read back by Three.js GLTFLoader', () => {
  it('has the rig\u2019s skeleton: same bones, same hierarchy', async () => {
    const gltf = await load(toGLB(SQUAT));
    for (const bone of BONES) {
      const node = find(gltf.scene, bone.name);
      expect(node, bone.name).toBeDefined();
      if (bone.parent !== null) expect(node.parent?.name).toBe(nodeName(bone.parent));
    }
  });

  it('has one skinned mesh bound to every bone, five materials, and Mr MO\u2019s triangle count', async () => {
    const gltf = await load(toGLB(SQUAT));
    const skinned: SkinnedMesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) skinned.push(o as SkinnedMesh);
    });
    expect(skinned).toHaveLength(5); // three.js splits a multi-primitive mesh into one object per material
    expect(skinned[0]!.skeleton.bones).toHaveLength(BONES.length);
    const triangles = skinned.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
    expect(triangles).toBe(triangleCount(buildMrMo()));
  });

  it('carries one animation named after the document, one cycle long', async () => {
    const gltf = await load(toGLB(SQUAT));
    expect(gltf.animations).toHaveLength(1);
    expect(gltf.animations[0]!.name).toBe('Body-weight squat');
    expect(gltf.animations[0]!.duration).toBeCloseTo(2.8, 4);
  });

  it('expands repeat only when asked', async () => {
    const once = await load(toGLB(SQUAT));
    const all = await load(toGLB(SQUAT, { expandRepeat: true }));
    expect(all.animations[0]!.duration).toBeCloseTo(once.animations[0]!.duration * SQUAT.repeat, 3);
    expect(totalDuration(SQUAT)).toBeCloseTo(all.animations[0]!.duration, 3);
  });

  it('omits channels for bones that never leave the bind pose', async () => {
    const gltf = await load(toGLB(example('lateral-raise')));
    const tracked = new Set(gltf.animations[0]!.tracks.map((t) => t.name.split('.')[0]));
    expect(tracked.has(nodeName('shoulder.L'))).toBe(true);
    expect(tracked.has(nodeName('knee.L'))).toBe(false);
    expect(tracked.has(nodeName('neck'))).toBe(false);
  });

  it('keeps consecutive quaternion keys in one hemisphere', async () => {
    const gltf = await load(toGLB(example('jumping-jacks')));
    for (const track of gltf.animations[0]!.tracks.filter((t) => t.name.endsWith('.quaternion'))) {
      const v = track.values;
      for (let i = 4; i < v.length; i += 4) {
        expect(v[i - 4]! * v[i]! + v[i - 3]! * v[i + 1]! + v[i - 2]! * v[i + 2]! + v[i - 1]! * v[i + 3]!).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('writes the key times at the requested frame rate and ends exactly on the duration', async () => {
    const gltf = await load(toGLB(SQUAT, { fps: 10 }));
    const times = gltf.animations[0]!.tracks[0]!.times;
    expect(times[0]).toBe(0);
    expect(times[1]).toBeCloseTo(0.1, 6);
    expect(times[times.length - 1]).toBeCloseTo(2.8, 6);
  });
});

describe('the exported animation reproduces the live skeleton', () => {
  // The decisive test: play the file back through Three's own animation system
  // and compare every bone against forward kinematics of the same document.
  for (const name of ['squat', 'deadlift', 'jumping-jacks', 'single-arm-raise', 'march-in-place', 'walk-cycle', 'front-kick', 'pick-up', 'throw-overhand', 'wave']) {
    it(`matches forward kinematics for every bone through ${name}`, async () => {
      const doc = example(name);
      const gltf = await load(toGLB(doc, { fps: 30 }));
      const mixer = player(gltf);
      const single = { ...doc, repeat: 1 };
      const live = createSkeleton();
      const duration = totalDuration(single);

      for (const fraction of [0, 0.13, 0.31, 0.5, 0.77, 1]) {
        const t = Math.round(fraction * duration * 30) / 30; // on a keyframe
        mixer.setTime(t);
        gltf.scene.updateMatrixWorld(true);
        const sample = sampleAt(single, t);
        poseSkeleton(live, sample.channels, sample.groundLock);
        for (const bone of BONES) {
          const a = find(gltf.scene, bone.name).getWorldPosition(new Vector3());
          const b = worldPosition(live, bone.name);
          expect(a.x).toBeCloseTo(b.x, 4);
          expect(a.y).toBeCloseTo(b.y, 4);
          expect(a.z).toBeCloseTo(b.z, 4);
        }
      }
    });
  }

  it('keeps Mr MO\u2019s lowest vertex on the floor at every keyframe of the squat, read from the file', async () => {
    const gltf = await load(toGLB(SQUAT));
    const mixer = player(gltf);
    const skinned: SkinnedMesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) skinned.push(o as SkinnedMesh);
    });
    const p = new Vector3();
    for (let i = 0; i <= 28; i++) {
      mixer.setTime((i / 28) * 2.8);
      gltf.scene.updateMatrixWorld(true);
      let lowest = Number.POSITIVE_INFINITY;
      for (const mesh of skinned) {
        mesh.skeleton.update();
        const count = mesh.geometry.getAttribute('position').count;
        for (let v = 0; v < count; v++) {
          mesh.getVertexPosition(v, p);
          p.applyMatrix4(mesh.matrixWorld);
          lowest = Math.min(lowest, p.y);
        }
      }
      expect(Math.abs(lowest)).toBeLessThan(1e-3); // float32 keyframes + float32 vertices
    }
  });
});

describe('root travel in the exported clip', () => {
  const WALK = example('walk-cycle');

  it('carries the root\u2019s translation: the file walks 1.39 m', async () => {
    const gltf = await load(toGLB(WALK));
    const mixer = player(gltf);
    const root = find(gltf.scene, 'root');
    mixer.setTime(0);
    const start = root.getWorldPosition(new Vector3());
    mixer.setTime(gltf.animations[0]!.duration);
    const end = root.getWorldPosition(new Vector3());
    expect(end.z - start.z).toBeCloseTo(1.387, 2);
    expect(Math.abs(end.x - start.x)).toBeLessThan(1e-4);
  });

  it('has a translation channel on the root and rotation channels on the legs', async () => {
    const gltf = await load(toGLB(WALK));
    const names = gltf.animations[0]!.tracks.map((t) => t.name);
    expect(names).toContain(`${nodeName('root')}.position`);
    expect(names).toContain(`${nodeName('hip.L')}.quaternion`);
    expect(names).toContain(`${nodeName('knee.R')}.quaternion`);
  });

  it('carries a turn as a rotation on the root', async () => {
    const doc = parse(`mocode exercise "turn"\nstep "a" 1s linear:\n  root: turn 90\n  ground-lock: feet\n`);
    const gltf = await load(toGLB(doc));
    const names = gltf.animations[0]!.tracks.map((t) => t.name);
    expect(names).toContain(`${nodeName('root')}.quaternion`);
    const mixer = player(gltf);
    mixer.setTime(1);
    gltf.scene.updateMatrixWorld(true);
    const toe = find(gltf.scene, 'toe.L').getWorldPosition(new Vector3());
    const heel = find(gltf.scene, 'heel.L').getWorldPosition(new Vector3());
    expect(toe.x - heel.x).toBeGreaterThan(0.2); // facing +X after a left turn
  });

  it('a clip that opens on a zero-length step starts on that pose at frame zero', async () => {
    const gltf = await load(toGLB(WALK));
    const mixer = player(gltf);
    mixer.setTime(0);
    gltf.scene.updateMatrixWorld(true);
    const live = createSkeleton();
    poseSkeleton(live, sampleAt(WALK, 0).channels, 'feet');
    for (const bone of ['hip.L', 'knee.R', 'ankle.L', 'handTip.R']) {
      const a = find(gltf.scene, bone).getWorldPosition(new Vector3());
      const b = worldPosition(live, bone);
      expect(a.distanceTo(b)).toBeLessThan(1e-4);
    }
    // and it is not the neutral pose
    expect(worldPosition(live, 'ankle.L').z).toBeGreaterThan(0.2);
  });
});
