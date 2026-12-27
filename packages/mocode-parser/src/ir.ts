import type { ChannelKey } from './joints.js';
import type { Diagnostic } from './diagnostics.js';

export const TIMINGS = ['settle', 'drive', 'flow', 'snap', 'linear'] as const;
export type Timing = (typeof TIMINGS)[number];
export const DEFAULT_TIMING: Timing = 'flow';

/** `feet`: rest the lowest sole on the floor. `pin`: also keep the planted foot where it stood. `none`: leave the figure where kinematics put it. */
export type GroundLock = 'feet' | 'pin' | 'none';

/** Absolute channel targets, in degrees, keyed by "group.channel". */
export type Pose = Readonly<Record<ChannelKey, number>>;

export interface Step {
  readonly name: string;
  readonly durationSeconds: number;
  readonly timing: Timing;
  /** Only the channels this step changes. Everything else holds. */
  readonly targets: Pose;
  readonly cues: readonly string[];
  readonly groundLock: GroundLock;
  readonly line: number;
}

export interface MocodeDocument {
  readonly kind: string;
  readonly title: string;
  readonly rig: string;
  readonly startPose: string;
  readonly repeat: number;
  readonly steps: readonly Step[];
  readonly diagnostics: readonly Diagnostic[];
}

export function hasErrors(doc: MocodeDocument): boolean {
  return doc.diagnostics.some((d) => d.severity === 'error');
}
