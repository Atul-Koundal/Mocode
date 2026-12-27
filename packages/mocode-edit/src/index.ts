import {
  ACTIONS,
  CANONICAL_ACTION,
  JOINT_GROUPS,
  channelKey,
  channelsOf,
  isJointGroup,
  isSidedGroup,
  parse,
  rangeOf,
  sampleAt,
  stripComment,
  totalDuration,
  unitOf,
  type BodySide,
  type ChannelName,
  type JointGroup,
  type MocodeDocument
} from '@mocode/parser';

/**
 * Text-preserving edits for .mocode source. A visual editor (sliders, mirror,
 * duplicate) can change a movement without the author losing their comments,
 * spacing or ordering: every function here takes source and returns source,
 * touches only the lines it must, and never throws. An edit that cannot be
 * made (no such step, nothing to change) returns the source unchanged.
 */

// ------------------------------------------------------------------ structure

export interface StepBlock {
  readonly index: number;
  readonly name: string;
  /** 0-based line index of the `step` line. */
  readonly start: number;
  /** 0-based index of the last content line of the step. */
  readonly end: number;
}

const TOP_LEVEL = /^(step|repeat|mocode|rig|pose)\b/;
const JOINT_LINE = /^(\s*)(?:(left|right)\.)?([A-Za-z][\w-]*)\s*:\s*(.*?)\s*$/;

function firstWord(line: string): string {
  return stripComment(line).trim().split(/[\s:]+/, 1)[0] ?? '';
}

const isBlankOrComment = (line: string): boolean => stripComment(line).trim() === '';

/** Where each step starts and ends in the source. */
export function stepBlocks(source: string): StepBlock[] {
  const lines = source.split(/\r\n|\r|\n/);
  const blocks: StepBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const code = stripComment(lines[i] ?? '').trim();
    const m = /^step\s+"([^"]*)"/.exec(code);
    if (m === null) continue;
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (isBlankOrComment(lines[j] ?? '')) continue;
      if (TOP_LEVEL.test(stripComment(lines[j] ?? '').trim())) break;
      end = j;
    }
    blocks.push({ index: blocks.length, name: m[1]!, start: i, end });
  }
  return blocks;
}

/** Time in seconds at which each step ends, within the first cycle. */
export function stepEndTimes(doc: MocodeDocument): number[] {
  const out: number[] = [];
  let t = 0;
  for (const step of doc.steps) {
    t += step.durationSeconds;
    out.push(t);
  }
  return out;
}

// ----------------------------------------------------------- joint-line model

interface Part {
  action: string;
  value: string;
}

interface JointLine {
  /** Index into the working line array. */
  at: number;
  indent: string;
  side: 'left' | 'right' | undefined;
  group: JointGroup;
  parts: Part[];
  comment: string;
}

function parseJointLine(raw: string, at: number): JointLine | undefined {
  const code = stripComment(raw);
  const m = JOINT_LINE.exec(code);
  if (m === null) return undefined;
  const group = m[3]!;
  if (!isJointGroup(group)) return undefined;
  const parts: Part[] = [];
  for (const piece of m[4]!.split(',')) {
    const tokens = piece.trim().split(/\s+/);
    if (tokens[0] === undefined || tokens[0] === '') continue;
    parts.push({ action: tokens[0], value: tokens[1] ?? '' });
  }
  return { at, indent: m[1]!, side: m[2] as 'left' | 'right' | undefined, group, parts, comment: raw.slice(code.length) };
}

function render(line: JointLine): string {
  const prefix = line.side === undefined ? '' : `${line.side}.`;
  const body = line.parts.map((p) => (p.value === '' ? p.action : `${p.action} ${p.value}`)).join(', ');
  const comment = line.comment === '' ? '' : ` ${line.comment.trimStart()}`;
  return `${line.indent}${prefix}${line.group}: ${body}${comment}`;
}

function channelOf(part: Part): ChannelName | undefined {
  return Object.prototype.hasOwnProperty.call(ACTIONS, part.action) ? ACTIONS[part.action]!.channel : undefined;
}

export function formatNumber(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function lineBreak(source: string): string {
  return source.includes('\r\n') ? '\r\n' : '\n';
}

interface Working {
  lines: string[];
  eol: string;
  block: StepBlock;
}

function open(source: string, stepIndex: number): Working | undefined {
  const block = stepBlocks(source)[stepIndex];
  if (block === undefined) return undefined;
  return { lines: source.split(/\r\n|\r|\n/), eol: lineBreak(source), block };
}

function jointLines(w: Working): JointLine[] {
  const out: JointLine[] = [];
  for (let i = w.block.start + 1; i <= w.block.end && i < w.lines.length; i++) {
    const parsed = parseJointLine(w.lines[i]!, i);
    if (parsed !== undefined) out.push(parsed);
  }
  return out;
}

// ------------------------------------------------------------------- setting

export interface ChannelRef {
  readonly group: JointGroup;
  readonly channel: ChannelName;
  /** Which side. Omit for "both" (or for a midline group). */
  readonly side?: BodySide;
}

/**
 * Set one channel's absolute target in a step. The value is clamped into the
 * channel's range. Edits in place when it can; if a later line in the step would
 * override the edit, the old part is removed and a fresh line is appended, so the
 * value you set is the value that plays.
 */
export function setChannel(source: string, stepIndex: number, ref: ChannelRef, value: number): string {
  const range = rangeOf(ref.group, ref.channel);
  const w = open(source, stepIndex);
  if (w === undefined || range === undefined || !Number.isFinite(value)) return source;
  if (ref.side !== undefined && !isSidedGroup(ref.group)) return source;

  const v = formatNumber(Math.min(range.max, Math.max(range.min, value)));
  const action = CANONICAL_ACTION[ref.channel];
  const sideWord: 'left' | 'right' | undefined = ref.side === undefined ? undefined : ref.side === 'L' ? 'left' : 'right';

  const lines = jointLines(w);

  // Every existing setting of this channel, in the order the sampler applies them.
  interface Hit {
    line: JointLine;
    part: Part;
    order: number;
  }
  const hits: Hit[] = [];
  let order = 0;
  for (const line of lines) {
    for (const part of line.parts) {
      if (line.group === ref.group && channelOf(part) === ref.channel) hits.push({ line, part, order });
      order++;
    }
  }
  const lastOf = (side: 'left' | 'right' | undefined): Hit | undefined => hits.filter((h) => h.line.side === side).pop();

  // Later lines win, so the edit has to land where nothing after it overrides it.
  const removed = new Set<Part>();
  let target: Hit | undefined;
  if (sideWord === undefined) {
    // "Both sides" replaces every per-side setting of this channel in the step.
    for (const h of hits) if (h.line.side !== undefined) removed.add(h.part);
    target = lastOf(undefined);
  } else {
    const mine = lastOf(sideWord);
    const overridden = mine !== undefined && hits.some((h) => h.line.side === undefined && h.order > mine.order);
    if (mine !== undefined && !overridden) target = mine;
    else if (mine !== undefined) removed.add(mine.part);
  }

  const touched = new Set<JointLine>();
  let appendLine = false;
  if (target !== undefined) {
    target.part.action = action;
    target.part.value = v;
    touched.add(target.line);
  } else if (sideWord !== undefined && hits.some((h) => h.line.side === undefined)) {
    // A symmetric setting of this channel exists: the new per-side part must come after it.
    appendLine = true;
  } else {
    const host = lines.find((l) => l.group === ref.group && l.side === sideWord);
    if (host !== undefined) {
      host.parts.push({ action, value: v });
      touched.add(host);
    } else {
      appendLine = true;
    }
  }
  for (const line of lines) if (line.parts.some((p) => removed.has(p))) touched.add(line);

  const result = [...w.lines];
  const drop = new Set<number>();
  for (const line of touched) {
    line.parts = line.parts.filter((p) => !removed.has(p));
    if (line.parts.length === 0) drop.add(line.at);
    else result[line.at] = render(line);
  }

  const last = lines[lines.length - 1];
  const insertAfter = last === undefined ? w.block.start : last.at;
  const indent = lines[0]?.indent ?? '  ';
  const out: string[] = [];
  result.forEach((l, i) => {
    if (!drop.has(i)) out.push(l);
    if (i === insertAfter && appendLine) {
      out.push(`${indent}${sideWord === undefined ? '' : `${sideWord}.`}${ref.group}: ${action} ${v}`);
    }
  });
  return out.join(w.eol);
}

/** Remove a channel from a step (a symmetric removal also removes its per-side settings). */
export function removeChannel(source: string, stepIndex: number, ref: ChannelRef): string {
  const w = open(source, stepIndex);
  if (w === undefined) return source;
  const sideWord = ref.side === undefined ? undefined : ref.side === 'L' ? 'left' : 'right';
  const result = [...w.lines];
  const drop = new Set<number>();
  for (const line of jointLines(w)) {
    if (line.group !== ref.group) continue;
    if (sideWord !== undefined && line.side !== sideWord) continue;
    const kept = line.parts.filter((p) => channelOf(p) !== ref.channel);
    if (kept.length === line.parts.length) continue;
    line.parts = kept;
    if (kept.length === 0) drop.add(line.at);
    else result[line.at] = render(line);
  }
  return result.filter((_, i) => !drop.has(i)).join(w.eol);
}

// -------------------------------------------------------------------- mirror

/** Channels whose sign flips when a pose is mirrored left-to-right. */
function flipsOnMirror(group: JointGroup, channel: ChannelName, sided: boolean): boolean {
  if (sided) return false; // a per-side value is already relative to its own side
  return channel === 'rotate' || channel === 'turn' || channel === 'side';
}

function mirrorLines(lines: string[]): string[] {
  return lines.map((raw, at) => {
    const line = parseJointLine(raw, at);
    if (line === undefined) return raw;
    const swapped = line.side === undefined ? undefined : line.side === 'left' ? 'right' : 'left';
    line.side = swapped;
    for (const part of line.parts) {
      const channel = channelOf(part);
      if (channel === undefined || part.value === '' || !Number.isFinite(Number(part.value))) continue;
      if (flipsOnMirror(line.group, channel, swapped !== undefined)) part.value = formatNumber(-Number(part.value));
    }
    return render(line);
  });
}

/** Mirror a step left-to-right in place: per-side settings swap sides; midline twists and sideways travel flip sign. */
export function mirrorStep(source: string, stepIndex: number): string {
  const w = open(source, stepIndex);
  if (w === undefined) return source;
  const body = mirrorLines(w.lines.slice(w.block.start + 1, w.block.end + 1));
  return [...w.lines.slice(0, w.block.start + 1), ...body, ...w.lines.slice(w.block.end + 1)].join(w.eol);
}

// ----------------------------------------------------------------- duplicate

export interface DuplicateOptions {
  readonly mirror?: boolean;
  readonly name?: string;
}

/** Copy a step to just after itself, optionally mirrored. */
export function duplicateStep(source: string, stepIndex: number, options: DuplicateOptions = {}): string {
  const w = open(source, stepIndex);
  if (w === undefined) return source;
  const block = w.lines.slice(w.block.start, w.block.end + 1);
  const name = options.name ?? `${w.block.name}${options.mirror === true ? ' (mirrored)' : ' (copy)'}`;
  const header = block[0]!.replace(/step\s+"[^"]*"/, `step "${name.replace(/"/g, "'")}"`);
  const body = options.mirror === true ? mirrorLines(block.slice(1)) : block.slice(1);
  return [...w.lines.slice(0, w.block.end + 1), '', header, ...body, ...w.lines.slice(w.block.end + 1)].join(w.eol);
}

// --------------------------------------------------------------------- reset

export interface ResetOptions {
  readonly name?: string;
  readonly seconds?: number;
}

/**
 * Append a step that returns every channel still away from neutral to zero, so a
 * movement ends standing. Inserted before `repeat`, or at the end. Returns the
 * source unchanged when the figure already ends neutral.
 */
export function appendResetStep(source: string, options: ResetOptions = {}): string {
  const doc = parse(source);
  const once = { ...doc, repeat: 1 };
  const end = sampleAt(once, totalDuration(once)).channels;
  const near = (k: string): boolean => Math.abs(end[k] ?? 0) < 1e-6;

  const rows: string[] = [];
  for (const group of JOINT_GROUPS) {
    const channels = channelsOf(group);
    if (isSidedGroup(group)) {
      const both: ChannelName[] = [];
      const left: ChannelName[] = [];
      const right: ChannelName[] = [];
      for (const ch of channels) {
        const base = channelKey(group, ch);
        const l = end[`${base}.L`] ?? 0;
        const r = end[`${base}.R`] ?? 0;
        if (Math.abs(l) < 1e-6 && Math.abs(r) < 1e-6) continue;
        if (Math.abs(l - r) < 1e-6) both.push(ch);
        else {
          if (Math.abs(l) >= 1e-6) left.push(ch);
          if (Math.abs(r) >= 1e-6) right.push(ch);
        }
      }
      const emit = (prefix: string, list: ChannelName[]): void => {
        if (list.length > 0) rows.push(`  ${prefix}${group}: ${list.map((c) => `${CANONICAL_ACTION[c]} 0`).join(', ')}`);
      };
      emit('', both);
      emit('left.', left);
      emit('right.', right);
    } else {
      const list = channels.filter((c) => !near(channelKey(group, c)));
      if (list.length > 0) rows.push(`  ${group}: ${list.map((c) => `${CANONICAL_ACTION[c]} 0`).join(', ')}`);
    }
  }
  if (rows.length === 0) return source;

  const seconds = options.seconds ?? 1;
  const step = [`step "${options.name ?? 'Return to standing'}" ${formatNumber(seconds)}s flow:`, ...rows, '  ground-lock: feet'];

  const eol = lineBreak(source);
  const lines = source.split(/\r\n|\r|\n/);
  let at = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^repeat\b/.test(stripComment(lines[i] ?? '').trim())) {
      at = i;
      break;
    }
  }
  if (at === lines.length) {
    while (at > 0 && lines[at - 1]!.trim() === '') at--; // insert before trailing blank lines
  }
  const before = lines.slice(0, at);
  const after = lines.slice(at);
  const gap = before.length > 0 && before[before.length - 1]!.trim() !== '' ? [''] : [];
  const tail = after.length > 0 && after[0]!.trim() !== '' ? [''] : [];
  return [...before, ...gap, ...step, ...tail, ...after].join(eol);
}

// ------------------------------------------------------------------- sliders

export interface SliderSpec {
  readonly group: JointGroup;
  readonly channel: ChannelName;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: '°' | ' m';
}

/** What a slider panel needs to show for a joint group. */
export function sliderSpecs(group: JointGroup): SliderSpec[] {
  return channelsOf(group).map((channel) => {
    const range = rangeOf(group, channel)!;
    const unit = unitOf(channel);
    return { group, channel, label: channel, min: range.min, max: range.max, step: unit === ' m' ? 0.01 : 0.5, unit };
  });
}

/** The value a channel holds at the end of a step: what a slider should show. */
export function valueAtStepEnd(source: string, stepIndex: number, ref: ChannelRef): number {
  const doc = parse(source);
  const ends = stepEndTimes(doc);
  const t = ends[stepIndex];
  if (t === undefined) return 0;
  const key = channelKey(ref.group, ref.channel);
  const channels = sampleAt({ ...doc, repeat: 1 }, t).channels;
  return channels[ref.side === undefined ? key : `${key}.${ref.side}`] ?? 0;
}

/** Which joint group (and side) a bone belongs to, for click-to-select. */
export function groupForBone(bone: string): { group: JointGroup; side?: BodySide } | undefined {
  const [name, side] = bone.split('.');
  const s = side === 'L' || side === 'R' ? side : undefined;
  const table: Record<string, JointGroup> = {
    root: 'root',
    pelvis: 'spine',
    spine: 'spine',
    chest: 'chest',
    neck: 'neck',
    head: 'neck',
    crown: 'neck',
    shoulder: 'shoulders',
    elbow: 'elbows',
    hand: 'wrists',
    handTip: 'wrists',
    hip: 'hips',
    knee: 'knees',
    ankle: 'ankles',
    foot: 'ankles',
    heel: 'ankles',
    toe: 'ankles'
  };
  const group = name === undefined ? undefined : table[name];
  if (group === undefined) return undefined;
  return s !== undefined && isSidedGroup(group) ? { group, side: s } : { group };
}

