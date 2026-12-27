/** Joint group / channel table. This table is the language definition. */

export interface Range {
  readonly min: number;
  readonly max: number;
}

export type JointGroup =
  | 'spine'
  | 'chest'
  | 'neck'
  | 'shoulders'
  | 'elbows'
  | 'wrists'
  | 'hips'
  | 'knees'
  | 'ankles'
  | 'root';

export type ChannelName = 'flex' | 'rotate' | 'abduct' | 'dorsiflex' | 'forward' | 'side' | 'turn';

/** Joint channels are degrees; the root's travel channels are metres. */
export const CHANNEL_UNITS: Readonly<Record<ChannelName, '°' | ' m'>> = {
  flex: '°',
  rotate: '°',
  abduct: '°',
  dorsiflex: '°',
  turn: '°',
  forward: ' m',
  side: ' m'
};

export function unitOf(channel: ChannelName): '°' | ' m' {
  return CHANNEL_UNITS[channel];
}

const r = (min: number, max: number): Range => ({ min, max });

export const JOINTS: Readonly<Record<JointGroup, Readonly<Partial<Record<ChannelName, Range>>>>> = {
  spine: { flex: r(-30, 90), rotate: r(-45, 45) },
  chest: { flex: r(-20, 40), rotate: r(-35, 35) },
  neck: { flex: r(-50, 50), rotate: r(-70, 70) },
  shoulders: { flex: r(-60, 180), abduct: r(-30, 180) },
  elbows: { flex: r(0, 150) },
  wrists: { flex: r(-70, 80), abduct: r(-20, 30) },
  hips: { flex: r(-25, 130), abduct: r(-15, 45) },
  knees: { flex: r(0, 150) },
  ankles: { dorsiflex: r(-45, 30) },
  // Whole-body travel, in world axes: forward is +Z, side is +X (the figure's left at turn 0),
  // turn is yaw about +Y (positive turns the figure to its left). Metres and degrees.
  root: { forward: r(-50, 50), side: r(-50, 50), turn: r(-720, 720) }
};

export const JOINT_GROUPS = Object.keys(JOINTS) as JointGroup[];

export function isJointGroup(name: string): name is JointGroup {
  return Object.prototype.hasOwnProperty.call(JOINTS, name);
}

/** Actions authors may write. Negative synonyms map to the same channel with sign -1. */
export const ACTIONS: Readonly<Record<string, { channel: ChannelName; sign: 1 | -1 }>> = {
  flex: { channel: 'flex', sign: 1 },
  extend: { channel: 'flex', sign: -1 },
  rotate: { channel: 'rotate', sign: 1 },
  abduct: { channel: 'abduct', sign: 1 },
  adduct: { channel: 'abduct', sign: -1 },
  dorsiflex: { channel: 'dorsiflex', sign: 1 },
  plantarflex: { channel: 'dorsiflex', sign: -1 },
  forward: { channel: 'forward', sign: 1 },
  backward: { channel: 'forward', sign: -1 },
  left: { channel: 'side', sign: 1 },
  right: { channel: 'side', sign: -1 },
  turn: { channel: 'turn', sign: 1 }
};

/** The action word an editor writes for a channel. */
export const CANONICAL_ACTION: Readonly<Record<ChannelName, string>> = {
  flex: 'flex',
  rotate: 'rotate',
  abduct: 'abduct',
  dorsiflex: 'dorsiflex',
  forward: 'forward',
  side: 'left',
  turn: 'turn'
};

export const ACTION_NAMES = Object.keys(ACTIONS);

/** A fully-qualified channel key, e.g. "knees.flex". */
export type ChannelKey = string;

export function channelKey(group: JointGroup, channel: ChannelName): ChannelKey {
  return `${group}.${channel}`;
}

export function allChannelKeys(): ChannelKey[] {
  const keys: ChannelKey[] = [];
  for (const group of JOINT_GROUPS) {
    for (const channel of Object.keys(JOINTS[group]) as ChannelName[]) {
      keys.push(channelKey(group, channel));
    }
  }
  return keys;
}

export function rangeOf(group: JointGroup, channel: ChannelName): Range | undefined {
  return JOINTS[group][channel];
}

export function channelsOf(group: JointGroup): ChannelName[] {
  return Object.keys(JOINTS[group]) as ChannelName[];
}

/** Action names that are legal on a given group (including negative synonyms). */
export function actionsOf(group: JointGroup): string[] {
  const channels = new Set<string>(channelsOf(group));
  return ACTION_NAMES.filter((a) => channels.has(ACTIONS[a]!.channel));
}

/** Groups that exist on both sides of the body and so accept `left.` / `right.` prefixes. */
export const SIDED_GROUPS: readonly JointGroup[] = ['shoulders', 'elbows', 'wrists', 'hips', 'knees', 'ankles'];

export type BodySide = 'L' | 'R';

export function isSidedGroup(group: JointGroup): boolean {
  return SIDED_GROUPS.includes(group);
}

/** Per-side channel keys, e.g. "knees.flex.L". Absolute values for that side only. */
export function sideChannelKeys(): ChannelKey[] {
  const keys: ChannelKey[] = [];
  for (const group of SIDED_GROUPS) {
    for (const channel of Object.keys(JOINTS[group]) as ChannelName[]) {
      keys.push(`${channelKey(group, channel)}.L`, `${channelKey(group, channel)}.R`);
    }
  }
  return keys;
}

export function sideKey(base: ChannelKey, side: BodySide): ChannelKey {
  return `${base}.${side}`;
}
