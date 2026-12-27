import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { BONES, FOOT_HALF_WIDTH, RIG_DIMENSIONS as D } from './rig.js';
import { nodeOf, type Skeleton } from './skeleton.js';

/**
 * Mr MO — the mocode character: a minimal, flat-shaded low-poly athlete.
 *
 * He is built from the rig's own dimensions, in the neutral pose, so his
 * geometry cannot drift from the skeleton. Every part is rigidly bound to one
 * bone. Adjacent parts overlap a little across each joint so no crack opens
 * when it bends; there is no smooth skinning in 0.3.
 */

export type MoMaterial = 'skin' | 'shirt' | 'shorts' | 'shoes' | 'trim';

export interface MoPart {
  readonly name: string;
  /** The bone this part is rigidly bound to. */
  readonly bone: string;
  readonly material: MoMaterial;
  /** Non-indexed triangles, x y z per vertex, world space in the neutral pose, metres. */
  readonly positions: Float32Array;
  /** One flat normal per vertex, same layout as `positions`. */
  readonly normals: Float32Array;
}

export type Palette = Readonly<Record<MoMaterial, number>>;

export const DEFAULT_PALETTE: Palette = {
  skin: 0xd8a47f,
  shirt: 0x1fb5a8,
  shorts: 0x1d2a44,
  shoes: 0xff7a2f,
  trim: 0xf4f4f0
};

export interface MrMoData {
  readonly parts: readonly MoPart[];
  readonly palette: Palette;
}

export interface MrMoOptions {
  readonly palette?: Partial<Palette>;
}

type V3 = [number, number, number];
type Tri = [V3, V3, V3];

// ---------------------------------------------------------------- geometry kit

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];

function ellipse(cx: number, y: number, cz: number, rx: number, rz: number, n: number, phase = 0): V3[] {
  const ring: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz]);
  }
  return ring;
}

function rect(cx: number, y: number, cz: number, hx: number, hz: number): V3[] {
  return [
    [cx - hx, y, cz - hz],
    [cx + hx, y, cz - hz],
    [cx + hx, y, cz + hz],
    [cx - hx, y, cz + hz]
  ];
}

/** Connect consecutive rings with quads and close both ends with a fan. */
function loft(rings: V3[][]): Tri[] {
  const tris: Tri[] = [];
  const n = rings[0]!.length;
  for (let k = 0; k < rings.length - 1; k++) {
    const lower = rings[k]!;
    const upper = rings[k + 1]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tris.push([lower[i]!, lower[j]!, upper[j]!], [lower[i]!, upper[j]!, upper[i]!]);
    }
  }
  for (const ring of [rings[0]!, rings[rings.length - 1]!]) {
    const c: V3 = [0, 0, 0];
    for (const p of ring) {
      c[0] += p[0] / n;
      c[1] += p[1] / n;
      c[2] += p[2] / n;
    }
    for (let i = 0; i < n; i++) tris.push([ring[i]!, ring[(i + 1) % n]!, c]);
  }
  return tris;
}

/** A low-poly ellipsoid from a subdivided icosahedron. */
function icosphere(center: V3, rx: number, ry: number, rz: number, detail: number): Tri[] {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts: V3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]
  ];
  const norm = (v: V3): V3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  verts = verts.map(norm);
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
  ];
  for (let d = 0; d < detail; d++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const va = verts[a]!;
      const vb = verts[b]!;
      verts.push(norm([(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2]));
      cache.set(key, verts.length - 1);
      return verts.length - 1;
    };
    const next: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  const place = (v: V3): V3 => [center[0] + v[0] * rx, center[1] + v[1] * ry, center[2] + v[2] * rz];
  return faces.map(([a, b, c]) => [place(verts[a]!), place(verts[b]!), place(verts[c]!)]);
}

/** Flat normals, wound outward. Every part is convex, so "outward" is "away from the centroid". */
function finish(name: string, bone: string, material: MoMaterial, tris: Tri[]): MoPart {
  const c: V3 = [0, 0, 0];
  for (const tri of tris) for (const p of tri) for (let k = 0; k < 3; k++) c[k]! += p[k]! / (tris.length * 3);

  const positions: number[] = [];
  const normals: number[] = [];
  for (const [a, b0, c0] of tris) {
    let b = b0;
    let d = c0;
    let n = cross(sub(b, a), sub(d, a));
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-12) continue; // degenerate
    const centroid: V3 = [(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3];
    if (dot(n, sub(centroid, c)) < 0) {
      [b, d] = [d, b];
      n = cross(sub(b, a), sub(d, a));
    }
    const l = Math.hypot(n[0], n[1], n[2]);
    for (const p of [a, b, d]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0] / l, n[1] / l, n[2] / l);
    }
  }
  return { name, bone, material, positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

// ---------------------------------------------------------------- the character

/** Neutral-pose world position of every bone: the sum of offsets down the hierarchy. */
export function neutralPositions(): Map<string, V3> {
  const out = new Map<string, V3>();
  for (const bone of BONES) {
    const parent = bone.parent === null ? ([0, 0, 0] as V3) : out.get(bone.parent)!;
    out.set(bone.name, [parent[0] + bone.offset[0], parent[1] + bone.offset[1], parent[2] + bone.offset[2]]);
  }
  return out;
}

export function buildMrMo(options: MrMoOptions = {}): MrMoData {
  const at = neutralPositions();
  const p = (name: string): V3 => at.get(name)!;
  const parts: MoPart[] = [];
  const add = (name: string, bone: string, material: MoMaterial, tris: Tri[]): void => {
    parts.push(finish(name, bone, material, tris));
  };

  const hipY = p('pelvis')[1];
  const chestY = p('chest')[1];
  const neckY = p('neck')[1];
  const headY = p('head')[1];
  const crownY = p('crown')[1];
  const headCenterY = (headY + crownY) / 2;
  const headRy = (crownY - headY) / 2;

  // ---- midline
  add('pelvis', 'pelvis', 'shorts', loft([
    ellipse(0, hipY - 0.11, 0, 0.14, 0.1, 8),
    ellipse(0, hipY, 0, 0.165, 0.112, 8),
    ellipse(0, hipY + 0.08, 0, 0.152, 0.104, 8)
  ]));
  add('abdomen', 'spine', 'shirt', loft([
    ellipse(0, hipY - 0.03, 0, 0.135, 0.095, 8),
    ellipse(0, chestY + 0.03, 0, 0.15, 0.105, 8)
  ]));
  add('chest', 'chest', 'shirt', loft([
    ellipse(0, chestY - 0.03, 0, 0.15, 0.105, 8),
    ellipse(0, chestY + 0.12, 0, 0.19, 0.118, 8),
    ellipse(0, neckY + 0.01, 0, 0.21, 0.105, 8)
  ]));
  add('neck', 'neck', 'skin', loft([
    ellipse(0, neckY - 0.02, 0, 0.05, 0.05, 6),
    ellipse(0, headY + 0.01, 0, 0.042, 0.042, 6)
  ]));
  add('head', 'head', 'skin', icosphere([0, headCenterY, 0.005], 0.085, headRy, 0.095, 1));
  add('headband', 'head', 'trim', loft([
    ellipse(0, headCenterY + 0.03, 0.005, 0.09, 0.1, 10),
    ellipse(0, headCenterY + 0.06, 0.005, 0.088, 0.098, 10)
  ]));
  add('visor', 'head', 'shorts', loft([
    rect(0, headCenterY - 0.012, 0.09, 0.05, 0.016),
    rect(0, headCenterY + 0.018, 0.09, 0.05, 0.016)
  ]));

  // ---- both sides
  for (const side of ['L', 'R'] as const) {
    const shoulder = p(`shoulder.${side}`);
    const elbow = p(`elbow.${side}`);
    const hand = p(`hand.${side}`);
    const tip = p(`handTip.${side}`);
    const hip = p(`hip.${side}`);
    const knee = p(`knee.${side}`);
    const ankle = p(`ankle.${side}`);
    const sx = shoulder[0];
    const lx = hip[0];

    add(`shoulderCap.${side}`, `shoulder.${side}`, 'shirt', icosphere(shoulder, 0.062, 0.062, 0.062, 0));
    add(`sleeve.${side}`, `shoulder.${side}`, 'shirt', loft([
      ellipse(sx, shoulder[1] + 0.02, 0, 0.056, 0.056, 6),
      ellipse(sx, shoulder[1] - 0.13, 0, 0.052, 0.052, 6)
    ]));
    add(`upperArm.${side}`, `shoulder.${side}`, 'skin', loft([
      ellipse(sx, shoulder[1] - 0.1, 0, 0.044, 0.044, 6),
      ellipse(sx, elbow[1] + 0.01, 0, 0.036, 0.036, 6)
    ]));
    add(`elbow.${side}`, `elbow.${side}`, 'skin', icosphere(elbow, 0.039, 0.039, 0.039, 0));
    add(`forearm.${side}`, `elbow.${side}`, 'skin', loft([
      ellipse(sx, elbow[1], 0, 0.037, 0.037, 6),
      ellipse(sx, hand[1] + 0.01, 0, 0.028, 0.028, 6)
    ]));
    add(`hand.${side}`, `hand.${side}`, 'skin', loft([
      rect(sx, hand[1] + 0.015, 0, 0.027, 0.021),
      rect(sx, tip[1] + 0.025, 0, 0.022, 0.016)
    ]));

    add(`shortsLeg.${side}`, `hip.${side}`, 'shorts', loft([
      ellipse(lx, hip[1] - 0.04, 0, 0.082, 0.082, 6),
      ellipse(lx, hip[1] - 0.25, 0, 0.074, 0.074, 6)
    ]));
    add(`thigh.${side}`, `hip.${side}`, 'skin', loft([
      ellipse(lx, hip[1] - 0.1, 0, 0.068, 0.068, 6),
      ellipse(lx, knee[1] + 0.01, 0, 0.049, 0.049, 6)
    ]));
    add(`knee.${side}`, `knee.${side}`, 'skin', icosphere(knee, 0.05, 0.05, 0.05, 0));
    add(`shin.${side}`, `knee.${side}`, 'skin', loft([
      ellipse(lx, knee[1], 0, 0.048, 0.048, 6),
      ellipse(lx, ankle[1] + 0.13, 0, 0.036, 0.036, 6)
    ]));
    add(`sock.${side}`, `knee.${side}`, 'trim', loft([
      ellipse(lx, ankle[1] + 0.14, 0, 0.039, 0.039, 6),
      ellipse(lx, ankle[1] + 0.005, 0, 0.037, 0.037, 6)
    ]));

    // The sole's four bottom corners are exactly the rig's sole contacts, so a
    // planted foot rests on the floor to floating-point precision.
    const sole = FOOT_HALF_WIDTH;
    const zBack = -D.heelBack;
    const zFront = D.toeForward;
    const zMid = (zBack + zFront) / 2;
    const zHalf = (zFront - zBack) / 2;
    const floorY = ankle[1] - D.ankleHeight;
    add(`sole.${side}`, `foot.${side}`, 'trim', loft([
      rect(lx, floorY, zMid, sole, zHalf),
      rect(lx, floorY + 0.022, zMid, sole, zHalf)
    ]));
    add(`shoe.${side}`, `foot.${side}`, 'shoes', loft([
      rect(lx, floorY + 0.02, zMid, sole - 0.003, zHalf - 0.004),
      rect(lx, floorY + 0.05, zMid - 0.005, sole - 0.006, zHalf - 0.016),
      rect(lx, floorY + 0.09, zBack + 0.05, sole - 0.009, 0.05)
    ]));
  }

  return { parts, palette: { ...DEFAULT_PALETTE, ...options.palette } };
}

export function triangleCount(data: MrMoData): number {
  return data.parts.reduce((sum, part) => sum + part.positions.length / 9, 0);
}

/**
 * Attach Mr MO to a skeleton: every part becomes a mesh parented to its bone,
 * with vertices in that bone's local space. Returns the meshes.
 */
export function attachMrMo(skeleton: Skeleton, data: MrMoData = buildMrMo()): Mesh[] {
  const at = neutralPositions();
  const materials = new Map<MoMaterial, MeshStandardMaterial>();
  for (const key of Object.keys(data.palette) as MoMaterial[]) {
    materials.set(key, new MeshStandardMaterial({ color: data.palette[key], flatShading: true, roughness: 0.85 }));
  }
  const meshes: Mesh[] = [];
  for (const part of data.parts) {
    const origin = at.get(part.bone)!;
    const local = new Float32Array(part.positions.length);
    for (let i = 0; i < local.length; i += 3) {
      local[i] = part.positions[i]! - origin[0];
      local[i + 1] = part.positions[i + 1]! - origin[1];
      local[i + 2] = part.positions[i + 2]! - origin[2];
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(local, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(part.normals, 3));
    const mesh = new Mesh(geometry, materials.get(part.material));
    mesh.name = part.name;
    (nodeOf(skeleton, part.bone) as Object3D).add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}
