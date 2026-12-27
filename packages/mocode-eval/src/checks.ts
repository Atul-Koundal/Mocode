import { hasErrors, parse, sampleAt, totalDuration } from '@mocode/parser';
import { createSkeleton, poseSkeleton, lowestSole, worldPosition } from '@mocode/render';
import { Vector3 } from 'three';

export interface Trace {
  readonly times: number[];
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
  readonly first: Vector3[];
  readonly last: Vector3[];
  readonly duration: number;
  readonly diagnosticErrors: number;
}

const TRACKED = ['crown', 'pelvis', 'handTip.L', 'handTip.R', 'toe.L', 'toe.R'] as const;

/** Sample a document at 60 Hz through forward kinematics and record geometry. */
export function trace(source: string): Trace {
  const doc = parse(source);
  const skeleton = createSkeleton();
  const duration = totalDuration(doc);
  const steps = Math.max(1, Math.round(duration * 60));

  const times: number[] = [];
  const soleY: number[] = [];
  const pelvisY: number[] = [];
  const torsoPitchDeg: number[] = [];
  const kneeTravel: number[] = [];
  const handY: number[] = [];
  const handLY: number[] = [];
  const handRY: number[] = [];
  const kneeLY: number[] = [];
  const kneeRY: number[] = [];
  const footPitchDeg: number[] = [];
  let first: Vector3[] = [];
  let last: Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    const sample = sampleAt(doc, t);
    poseSkeleton(skeleton, sample.channels, sample.groundLock);

    times.push(t);
    soleY.push(lowestSole(skeleton));
    pelvisY.push(worldPosition(skeleton, 'pelvis').y);

    const pelvis = worldPosition(skeleton, 'pelvis');
    const neck = worldPosition(skeleton, 'neck');
    const torso = neck.clone().sub(pelvis);
    torsoPitchDeg.push((torso.angleTo(new Vector3(0, 1, 0)) * 180) / Math.PI);

    let travel = 0;
    for (const side of ['L', 'R'] as const) {
      const knee = worldPosition(skeleton, `knee.${side}`);
      const ankle = worldPosition(skeleton, `ankle.${side}`);
      travel = Math.max(travel, Math.hypot(knee.x - ankle.x, knee.z - ankle.z));
    }
    kneeTravel.push(travel);
    const handL = worldPosition(skeleton, 'handTip.L').y;
    const handR = worldPosition(skeleton, 'handTip.R').y;
    handY.push(Math.max(handL, handR));
    handLY.push(handL);
    handRY.push(handR);
    kneeLY.push(worldPosition(skeleton, 'knee.L').y);
    kneeRY.push(worldPosition(skeleton, 'knee.R').y);
    let pitch = 0;
    for (const side of ['L', 'R'] as const) {
      const heel = worldPosition(skeleton, `heel.${side}`);
      const toe = worldPosition(skeleton, `toe.${side}`);
      pitch = Math.max(pitch, Math.abs((Math.atan2(toe.y - heel.y, Math.hypot(toe.x - heel.x, toe.z - heel.z)) * 180) / Math.PI));
    }
    footPitchDeg.push(pitch);

    const snapshot = TRACKED.map((name) => worldPosition(skeleton, name));
    if (i === 0) first = snapshot;
    if (i === steps) last = snapshot;
  }

  return {
    times,
    soleY,
    pelvisY,
    torsoPitchDeg,
    kneeTravel,
    handY,
    handLY,
    handRY,
    kneeLY,
    kneeRY,
    footPitchDeg,
    first,
    last,
    duration,
    diagnosticErrors: hasErrors(doc) ? doc.diagnostics.filter((d) => d.severity === 'error').length : 0
  };
}

export const max = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
export const min = (values: readonly number[]): number => values.reduce((a, b) => Math.min(a, b), Infinity);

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
