import { allChannelKeys, isJointGroup, isSidedGroup, sideChannelKeys, type ChannelKey } from './joints.js';
import type { GroundLock, MocodeDocument, Step, Timing } from './ir.js';

/** Normalised easing curves. Every one maps [0,1] -> [0,1] monotonically. */
export function ease(timing: Timing, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  switch (timing) {
    case 'linear':
      return x;
    case 'settle': // decelerate in
      return 1 - (1 - x) * (1 - x);
    case 'drive': // accelerate out
      return x * x;
    case 'snap': // arrive fast, then hold
      return 1 - Math.pow(1 - x, 5);
    case 'flow':
    default:
      return x * x * (3 - 2 * x);
  }
}

export interface Sample {
  /** Absolute channel values in degrees: every symmetric channel plus per-side ".L" / ".R" keys. */
  readonly channels: Readonly<Record<ChannelKey, number>>;
  readonly groundLock: GroundLock;
  /** Index into the expanded (repeat-flattened) step list, or -1 if there are no steps. */
  readonly stepIndex: number;
  readonly stepName: string;
  readonly cues: readonly string[];
}

/** The neutral pose: every symmetric channel at zero. */
export function neutralPose(): Record<ChannelKey, number> {
  const pose: Record<ChannelKey, number> = {};
  for (const key of allChannelKeys()) pose[key] = 0;
  return pose;
}

/** Sampler state: symmetric channels plus the per-side channels, all zero. */
function startState(): Record<ChannelKey, number> {
  const state = neutralPose();
  for (const key of sideChannelKeys()) state[key] = 0;
  return state;
}

/**
 * A symmetric target ("knees.flex") drives both sides; a per-side target
 * ("knees.flex.L") drives one. Later lines in a step win over earlier ones.
 */
export function resolveTargets(targets: Readonly<Record<ChannelKey, number>>): Record<ChannelKey, number> {
  const out: Record<ChannelKey, number> = {};
  for (const [key, value] of Object.entries(targets)) {
    out[key] = value;
    const group = key.split('.')[0] ?? '';
    const isSideKey = /\.[LR]$/.test(key);
    if (!isSideKey && isJointGroup(group) && isSidedGroup(group)) {
      out[`${key}.L`] = value;
      out[`${key}.R`] = value;
    }
  }
  return out;
}

/** Steps flattened across `repeat`. */
export function expandSteps(doc: MocodeDocument): Step[] {
  const out: Step[] = [];
  const repeat = Math.max(1, Math.floor(doc.repeat));
  for (let i = 0; i < repeat; i++) out.push(...doc.steps);
  return out;
}

/** Total playback duration in seconds, including repeats. */
export function totalDuration(doc: MocodeDocument): number {
  return expandSteps(doc).reduce((sum, step) => sum + step.durationSeconds, 0);
}

/**
 * Sample the document at an absolute time in seconds. Times outside the
 * timeline are clamped to its ends.
 */
export function sampleAt(doc: MocodeDocument, timeSeconds: number): Sample {
  const steps = expandSteps(doc);
  const channels = startState();
  if (steps.length === 0) {
    return { channels, groundLock: 'none', stepIndex: -1, stepName: '', cues: [] };
  }

  const total = steps.reduce((sum, s) => sum + s.durationSeconds, 0);
  const t = Number.isFinite(timeSeconds) ? Math.min(total, Math.max(0, timeSeconds)) : 0;

  let elapsed = 0;
  let index = 0;
  for (; index < steps.length; index++) {
    const step = steps[index]!;
    if (t <= elapsed + step.durationSeconds || index === steps.length - 1) break;
    // Completed step: its targets become the held state.
    Object.assign(channels, resolveTargets(step.targets));
    elapsed += step.durationSeconds;
  }

  const step = steps[Math.min(index, steps.length - 1)]!;
  const local = step.durationSeconds > 0 ? (t - elapsed) / step.durationSeconds : 1;
  const k = ease(step.timing, local);

  for (const [key, target] of Object.entries(resolveTargets(step.targets))) {
    const from = channels[key] ?? 0;
    channels[key] = from + (target - from) * k;
  }

  return {
    channels,
    groundLock: step.groundLock,
    stepIndex: Math.min(index, steps.length - 1),
    stepName: step.name,
    cues: step.cues
  };
}
