import { sampleAt, totalDuration, type MocodeDocument } from '@mocode/parser';
import {
  BONES,
  buildMrMo,
  createSkeleton,
  neutralPositions,
  poseSkeleton,
  type MoMaterial,
  type Palette
} from '@mocode/render';

/**
 * glTF 2.0 binary export: Mr MO, his skeleton and one animation clip in a
 * single .glb. Right-handed, Y-up, +Z forward, metres — glTF's own convention,
 * and exactly the rig's, so no axis conversion happens here. Engines that use
 * a different handedness (Unity) convert on import.
 *
 * Bone nodes keep the rig's names with "." replaced by "_" (`shoulder.L` is
 * `shoulder_L`), because dots are reserved in several engines' animation paths.
 */

export interface GlbOptions {
  /** Keyframes per second. Default 30. */
  readonly fps?: number;
  /** Include Mr MO's skinned mesh. Default true; false exports skeleton + clip only. */
  readonly mesh?: boolean;
  /** Export one cycle of the movement (default) and let the engine loop it, or every `repeat`. */
  readonly expandRepeat?: boolean;
  readonly palette?: Partial<Palette>;
}

export const boneNodeName = (bone: string): string => bone.replace(/\./g, '_');

const FLOAT = 5126;
const UNSIGNED_BYTE = 5121;
const ARRAY_BUFFER = 34962;

interface Accessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4';
  min?: number[];
  max?: number[];
}

class Builder {
  private chunks: Uint8Array[] = [];
  private length = 0;
  readonly bufferViews: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[] = [];
  readonly accessors: Accessor[] = [];

  view(data: ArrayBufferView, target?: number): number {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(new Uint8Array(pad));
      this.length += pad;
    }
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, ...(target === undefined ? {} : { target }) });
    this.chunks.push(bytes);
    this.length += bytes.byteLength;
    return this.bufferViews.length - 1;
  }

  accessor(a: Accessor): number {
    this.accessors.push(a);
    return this.accessors.length - 1;
  }

  binary(): Uint8Array {
    const pad = (4 - (this.length % 4)) % 4;
    const out = new Uint8Array(this.length + pad);
    let at = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, at);
      at += chunk.byteLength;
    }
    return out;
  }
}

function minMax(data: Float32Array, stride: number): { min: number[]; max: number[] } {
  const min = new Array<number>(stride).fill(Number.POSITIVE_INFINITY);
  const max = new Array<number>(stride).fill(Number.NEGATIVE_INFINITY);
  for (let i = 0; i < data.length; i += stride) {
    for (let k = 0; k < stride; k++) {
      min[k] = Math.min(min[k]!, data[i + k]!);
      max[k] = Math.max(max[k]!, data[i + k]!);
    }
  }
  return { min, max };
}

/** sRGB hex -> linear factor, because glTF base colours are linear. */
function linear(hex: number): [number, number, number, number] {
  const f = (v: number): number => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255), 1];
}

const MATERIAL_ORDER: MoMaterial[] = ['skin', 'shirt', 'shorts', 'shoes', 'trim'];

/** Key times for `duration` at `fps`: every frame, plus the exact end. */
function keyTimes(duration: number, fps: number): number[] {
  const times: number[] = [];
  const whole = Math.floor(duration * fps + 1e-9);
  for (let i = 0; i <= whole; i++) times.push(i / fps);
  if (duration - times[times.length - 1]! > 1e-9) times.push(duration);
  return times;
}

export function toGLB(doc: MocodeDocument, options: GlbOptions = {}): Uint8Array {
  const fps = Number.isFinite(options.fps) && (options.fps ?? 0) > 0 ? options.fps! : 30;
  const withMesh = options.mesh !== false;
  const clipDoc: MocodeDocument = options.expandRepeat === true ? doc : { ...doc, repeat: 1 };
  const duration = totalDuration(clipDoc);
  const times = keyTimes(duration, fps);

  const b = new Builder();
  const boneIndex = new Map(BONES.map((bone, i) => [bone.name, i]));

  // ---- nodes: the skeleton, then (optionally) the skinned mesh node
  const nodes: Record<string, unknown>[] = BONES.map((bone) => {
    const children = BONES.filter((c) => c.parent === bone.name).map((c) => boneIndex.get(c.name)!);
    const node: Record<string, unknown> = { name: boneNodeName(bone.name) };
    if (bone.offset.some((v) => v !== 0)) node['translation'] = [...bone.offset];
    if (children.length > 0) node['children'] = children;
    return node;
  });

  const gltf: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'mocode 0.3' },
    scene: 0,
    scenes: [{ name: 'MrMo', nodes: [0] }],
    nodes
  };

  // ---- Mr MO: one primitive per material, every vertex rigidly weighted to one bone
  if (withMesh) {
    const mo = buildMrMo(options.palette === undefined ? {} : { palette: options.palette });
    const primitives: Record<string, unknown>[] = [];
    const materials: Record<string, unknown>[] = [];

    for (const material of MATERIAL_ORDER) {
      const parts = mo.parts.filter((p) => p.material === material);
      const vertexCount = parts.reduce((n, p) => n + p.positions.length / 3, 0);
      if (vertexCount === 0) continue;

      const positions = new Float32Array(vertexCount * 3);
      const normals = new Float32Array(vertexCount * 3);
      const joints = new Uint8Array(vertexCount * 4);
      const weights = new Float32Array(vertexCount * 4);
      let at = 0;
      for (const part of parts) {
        const n = part.positions.length / 3;
        positions.set(part.positions, at * 3);
        normals.set(part.normals, at * 3);
        const joint = boneIndex.get(part.bone)!;
        for (let v = 0; v < n; v++) {
          joints[(at + v) * 4] = joint;
          weights[(at + v) * 4] = 1;
        }
        at += n;
      }

      const { min, max } = minMax(positions, 3);
      const attributes = {
        POSITION: b.accessor({ bufferView: b.view(positions, ARRAY_BUFFER), componentType: FLOAT, count: vertexCount, type: 'VEC3', min, max }),
        NORMAL: b.accessor({ bufferView: b.view(normals, ARRAY_BUFFER), componentType: FLOAT, count: vertexCount, type: 'VEC3' }),
        JOINTS_0: b.accessor({ bufferView: b.view(joints, ARRAY_BUFFER), componentType: UNSIGNED_BYTE, count: vertexCount, type: 'VEC4' }),
        WEIGHTS_0: b.accessor({ bufferView: b.view(weights, ARRAY_BUFFER), componentType: FLOAT, count: vertexCount, type: 'VEC4' })
      };
      materials.push({
        name: `mo_${material}`,
        pbrMetallicRoughness: { baseColorFactor: linear(mo.palette[material]), metallicFactor: 0, roughnessFactor: 0.85 }
      });
      primitives.push({ attributes, material: materials.length - 1, mode: 4 });
    }

    // Bind pose = neutral pose with identity rotations: each inverse bind matrix is a translation by -position.
    const at = neutralPositions();
    const inverse = new Float32Array(BONES.length * 16);
    BONES.forEach((bone, i) => {
      const [x, y, z] = at.get(bone.name)!;
      inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1], i * 16);
    });
    const ibm = b.accessor({ bufferView: b.view(inverse), componentType: FLOAT, count: BONES.length, type: 'MAT4' });

    nodes.push({ name: 'MrMo', mesh: 0, skin: 0 });
    (gltf['scenes'] as { nodes: number[] }[])[0]!.nodes.push(nodes.length - 1);
    gltf['meshes'] = [{ name: 'MrMo', primitives }];
    gltf['materials'] = materials;
    gltf['skins'] = [{ name: 'MrMoSkin', skeleton: 0, joints: BONES.map((_, i) => i), inverseBindMatrices: ibm }];
  }

  // ---- animation: sample the real sampler through the real forward kinematics
  const skeleton = createSkeleton();
  const quats: Float32Array[] = BONES.map(() => new Float32Array(times.length * 4));
  const rootPositions = new Float32Array(times.length * 3);
  times.forEach((time, f) => {
    const sample = sampleAt(clipDoc, time);
    poseSkeleton(skeleton, sample.channels, sample.groundLock);
    BONES.forEach((bone, i) => {
      const q = skeleton.nodes.get(bone.name)!.quaternion;
      const track = quats[i]!;
      let [x, y, z, w] = [q.x, q.y, q.z, q.w];
      // Keep consecutive keys in the same hemisphere so interpolation takes the short way.
      if (f > 0) {
        const dot = track[(f - 1) * 4]! * x + track[(f - 1) * 4 + 1]! * y + track[(f - 1) * 4 + 2]! * z + track[(f - 1) * 4 + 3]! * w;
        if (dot < 0) [x, y, z, w] = [-x, -y, -z, -w];
      }
      track.set([x, y, z, w], f * 4);
    });
    const p = skeleton.root.position;
    rootPositions.set([p.x, p.y, p.z], f * 3);
  });

  const timesData = new Float32Array(times);
  const input = b.accessor({
    bufferView: b.view(timesData),
    componentType: FLOAT,
    count: times.length,
    type: 'SCALAR',
    min: [timesData[0]!],
    max: [timesData[timesData.length - 1]!]
  });

  const samplers: Record<string, unknown>[] = [];
  const channels: Record<string, unknown>[] = [];
  const channel = (node: number, path: 'rotation' | 'translation', data: Float32Array, type: 'VEC4' | 'VEC3'): void => {
    const output = b.accessor({ bufferView: b.view(data), componentType: FLOAT, count: times.length, type });
    samplers.push({ input, output, interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node, path } });
  };

  const isIdentity = (q: Float32Array): boolean => {
    for (let i = 0; i < q.length; i += 4) {
      if (Math.abs(q[i]!) > 1e-6 || Math.abs(q[i + 1]!) > 1e-6 || Math.abs(q[i + 2]!) > 1e-6 || Math.abs(Math.abs(q[i + 3]!) - 1) > 1e-6) return false;
    }
    return true;
  };
  BONES.forEach((_, i) => {
    // Bones that never leave the bind pose get no channel: the clip stays small.
    if (!isIdentity(quats[i]!)) channel(i, 'rotation', quats[i]!, 'VEC4');
  });
  if (rootPositions.some((v) => Math.abs(v) > 1e-9)) channel(0, 'translation', rootPositions, 'VEC3');
  if (channels.length === 0) channel(0, 'rotation', quats[0]!, 'VEC4'); // glTF forbids an empty animation

  gltf['animations'] = [{ name: doc.title === '' ? 'mocode' : doc.title, samplers, channels }];
  gltf['accessors'] = b.accessors;
  gltf['bufferViews'] = b.bufferViews;

  // ---- container
  const bin = b.binary();
  gltf['buffers'] = [{ byteLength: bin.byteLength }];
  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (json.byteLength % 4)) % 4;
  const jsonLength = json.byteLength + jsonPad;
  const total = 12 + 8 + jsonLength + 8 + bin.byteLength;

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(json, 20);
  out.fill(0x20, 20 + json.byteLength, 20 + jsonLength);
  const binAt = 20 + jsonLength;
  view.setUint32(binAt, bin.byteLength, true);
  view.setUint32(binAt + 4, 0x004e4942, true); // "BIN\0"
  out.set(bin, binAt + 8);
  return out;
}
