import { hasErrors, parse, sampleAt, totalDuration } from '@mocode/parser';
import { BONES, SOLE_CONTACTS, createSkeleton, lowestSole, nodeOf, poseSkeleton, worldPosition } from '@mocode/render';
import { Vector3 } from 'three';

export interface Trace {
  readonly times: number[];
  readonly duration: number;
  readonly diagnosticErrors: number;
  /** World position of one bone per frame. */
  readonly pos: (name: string) => Vector3[];
  /** Root translation (x, z) and yaw, per frame. */
  readonly rootPos: Vector3[];
  readonly rootYaw: number[];
  readonly soleY: number[];
  readonly pelvisY: number[];
  readonly torsoPitchDeg: number[];
  readonly kneeTravel: number[];
  readonly handY: number[];
  readonly handLY: number[];
  readonly handRY: number[];
  readonly kneeLY: number[];
  readonly kneeRY: number[];
  /** Worst pitch of either sole against the floor, degrees. Roll is not pitch. */
  readonly footPitchDeg: number[];
  /** Pitch of whichever foot is the planted one (the lower), degrees. */
  readonly plantedPitchDeg: number[];
  /** Fastest ground-plane speed, m/s, of any sole contact that stays on the floor, vertically still, between two frames. */
  readonly skate: number[];
  /** Head yaw relative to the root heading, and pitch (positive looks down), degrees. */
  readonly headYawDeg: number[];
  readonly headPitchDeg: number[];
  /** Tracked points in the root's frame (travel and yaw removed), first and last frame. */
  readonly first: Vector3[];
  readonly last: Vector3[];
}

const TRACKED = ['crown', 'pelvis', 'handTip.L', 'handTip.R', 'toe.L', 'toe.R'] as const;
const GROUNDED = 0.005; // a contact within 5 mm of the floor is on it...
const STILL = 0.15; // ...and counts as planted only if it is vertically still (m/s): a foot leaving or landing is moving, not skating
const DEG = 180 / Math.PI;

/** Sample a document at 60 Hz through forward kinematics and record geometry. */
export function trace(source: string): Trace {
  const doc = parse(source);
  const skeleton = createSkeleton();
  const duration = totalDuration(doc);
  const steps = Math.max(1, Math.round(duration * 60));

  const times: number[] = [];
  const bones = new Map<string, Vector3[]>(BONES.map((b) => [b.name, []]));
  const rootPos: Vector3[] = [];
  const rootYaw: number[] = [];
  const soleY: number[] = [];
  const footPitchDeg: number[] = [];
  const plantedPitchDeg: number[] = [];
  const headYawDeg: number[] = [];
  const headPitchDeg: number[] = [];
  const contacts: Vector3[][] = [];
  const relative: Vector3[][] = [];

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    const sample = sampleAt(doc, t);
    poseSkeleton(skeleton, sample.channels, sample.groundLock);

    times.push(t);
    soleY.push(lowestSole(skeleton));
    for (const bone of BONES) bones.get(bone.name)!.push(worldPosition(skeleton, bone.name));

    const root = skeleton.root;
    rootPos.push(new Vector3(root.position.x, 0, root.position.z));
    const yaw = root.rotation.y;
    rootYaw.push(yaw);

    // The root's frame: remove travel and yaw, keep height.
    const toRoot = (p: Vector3): Vector3 => {
      const q = new Vector3(p.x - root.position.x, p.y, p.z - root.position.z);
      const c = Math.cos(-yaw);
      const s = Math.sin(-yaw);
      return new Vector3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);
    };
    relative.push(TRACKED.map((name) => toRoot(bones.get(name)![i]!)));

    const frameContacts = SOLE_CONTACTS.map((c) => nodeOf(skeleton, c.bone).localToWorld(new Vector3(...c.offset)));
    contacts.push(frameContacts);

    // Foot pitch, from the heel-to-toe line.
    const pitchOf = (side: 'L' | 'R'): number => {
      const heel = bones.get(`heel.${side}`)![i]!;
      const toe = bones.get(`toe.${side}`)![i]!;
      return (Math.atan2(toe.y - heel.y, Math.hypot(toe.x - heel.x, toe.z - heel.z)) * 180) / Math.PI;
    };
    const lowestOf = (side: 'L' | 'R'): number =>
      Math.min(...SOLE_CONTACTS.map((c, k) => (c.bone === `foot.${side}` ? frameContacts[k]!.y : Infinity)));
    footPitchDeg.push(Math.max(Math.abs(pitchOf('L')), Math.abs(pitchOf('R'))));
    plantedPitchDeg.push(Math.abs(pitchOf(lowestOf('L') <= lowestOf('R') ? 'L' : 'R')));

    const dir = nodeOf(skeleton, 'head').getWorldDirection(new Vector3());
    headYawDeg.push(Math.atan2(dir.x, dir.z) * DEG - yaw * DEG);
    headPitchDeg.push(-Math.asin(Math.max(-1, Math.min(1, dir.y))) * DEG);
  }

  const get = (name: string): Vector3[] => {
    const v = bones.get(name);
    if (v === undefined) throw new Error(`Unknown bone "${name}".`);
    return v;
  };

  const skate: number[] = [];
  for (let i = 1; i < contacts.length; i++) {
    const dt = Math.max(1e-9, times[i]! - times[i - 1]!);
    let worst = 0;
    contacts[i]!.forEach((cur, k) => {
      const prev = contacts[i - 1]![k]!;
      const planted = prev.y < GROUNDED && cur.y < GROUNDED && Math.abs(cur.y - prev.y) / dt < STILL;
      if (planted) worst = Math.max(worst, Math.hypot(cur.x - prev.x, cur.z - prev.z) / dt);
    });
    skate.push(worst);
  }

  const torso = get('neck').map((neck, i) => neck.clone().sub(get('pelvis')[i]!));
  return {
    times,
    duration,
    diagnosticErrors: hasErrors(doc) ? doc.diagnostics.filter((d) => d.severity === 'error').length : 0,
    pos: get,
    rootPos,
    rootYaw,
    soleY,
    pelvisY: get('pelvis').map((p) => p.y),
    torsoPitchDeg: torso.map((v) => (v.angleTo(new Vector3(0, 1, 0)) * 180) / Math.PI),
    kneeTravel: get('knee.L').map((_, i) => {
      let travel = 0;
      for (const side of ['L', 'R'] as const) {
        const knee = get(`knee.${side}`)[i]!;
        const ankle = get(`ankle.${side}`)[i]!;
        travel = Math.max(travel, Math.hypot(knee.x - ankle.x, knee.z - ankle.z));
      }
      return travel;
    }),
    handY: get('handTip.L').map((l, i) => Math.max(l.y, get('handTip.R')[i]!.y)),
    handLY: get('handTip.L').map((p) => p.y),
    handRY: get('handTip.R').map((p) => p.y),
    kneeLY: get('knee.L').map((p) => p.y),
    kneeRY: get('knee.R').map((p) => p.y),
    footPitchDeg,
    plantedPitchDeg,
    skate,
    headYawDeg,
    headPitchDeg,
    first: relative[0] ?? [],
    last: relative[relative.length - 1] ?? []
  };
}

export const max = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
export const min = (values: readonly number[]): number => values.reduce((a, b) => Math.min(a, b), Infinity);
export const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);

/** Pearson correlation of two equal-length series. */
export function correlation(a: readonly number[], b: readonly number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

/** Worst distance any tracked point is from where it started, in the root's frame. */
export function maxReturnError(t: Trace): number {
  let worst = 0;
  for (let i = 0; i < t.first.length; i++) {
    const a = t.first[i];
    const b = t.last[i];
    if (a === undefined || b === undefined) continue;
    worst = Math.max(worst, a.distanceTo(b));
  }
  return worst;
}
