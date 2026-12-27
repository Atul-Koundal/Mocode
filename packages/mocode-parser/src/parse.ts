import {
  ACTIONS,
  actionsOf,
  channelKey,
  isJointGroup,
  isSidedGroup,
  sideKey,
  JOINT_GROUPS,
  rangeOf,
  unitOf,
  type ChannelName,
  type JointGroup
} from './joints.js';
import { hint, type Diagnostic, type DiagnosticCode, type Severity } from './diagnostics.js';
import { DEFAULT_TIMING, TIMINGS, type GroundLock, type MocodeDocument, type Step, type Timing } from './ir.js';

interface MutableStep {
  name: string;
  durationSeconds: number;
  timing: Timing;
  targets: Record<string, number>;
  cues: string[];
  groundLock: GroundLock;
  line: number;
}

const STEP_RE = /^step\s+"([^"]*)"\s*(.*)$/;
const HEADER_RE = /^mocode\s+([A-Za-z][\w-]*)\s+"([^"]*)"\s*$/;

function isTiming(word: string): word is Timing {
  return (TIMINGS as readonly string[]).includes(word);
}

/** Strip a `#` comment that is not inside a double-quoted string. */
export function stripComment(line: string): string {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inString = !inString;
    else if (ch === '#' && !inString) return line.slice(0, i);
  }
  return line;
}

/**
 * Parse a .mocode document. This function never throws: everything unreadable
 * becomes a diagnostic carrying a line, a column and a stable code.
 */
export function parse(source: string): MocodeDocument {
  const diagnostics: Diagnostic[] = [];
  const add = (code: DiagnosticCode, message: string, line: number, column: number, severity: Severity = 'error'): void => {
    diagnostics.push({ code, message, line, column, severity });
  };

  let kind = 'exercise';
  let title = '';
  let rig = 'humanoid';
  let startPose = 'standing';
  let repeat = 1;
  let sawHeader = false;
  const steps: MutableStep[] = [];

  try {
    const lines = source.split(/\r\n|\r|\n/);

    for (let index = 0; index < lines.length; index++) {
      const lineNo = index + 1;
      const raw = lines[index] ?? '';
      const noComment = stripComment(raw);
      const text = noComment.trim();
      if (text === '') continue;

      // Column of the first non-space character, 1-based.
      const indent = noComment.length - noComment.trimStart().length;
      const col = indent + 1;

      const quotes = (text.match(/"/g) ?? []).length;
      if (quotes % 2 === 1) {
        add('unterminated-string', 'Unterminated string literal.', lineNo, text.indexOf('"') + col);
        continue;
      }

      const current = steps.length > 0 ? steps[steps.length - 1]! : undefined;
      const firstWord = text.split(/[\s:]+/, 1)[0] ?? '';

      if (firstWord === 'mocode') {
        const m = HEADER_RE.exec(text);
        if (m === null) {
          add('bad-header', 'Expected: mocode <kind> "<title>".', lineNo, col);
        } else {
          kind = m[1]!;
          title = m[2]!;
          sawHeader = true;
        }
        continue;
      }

      if (firstWord === 'rig') {
        const m = /^rig\s+([A-Za-z][\w-]*)\s*$/.exec(text);
        if (m === null) add('bad-header', 'Expected: rig <name>.', lineNo, col);
        else rig = m[1]!;
        continue;
      }

      if (firstWord === 'pose') {
        const m = /^pose\s+start\s*=\s*([A-Za-z][\w-]*)\s*$/.exec(text);
        if (m === null) add('bad-header', 'Expected: pose start = <name>.', lineNo, col);
        else startPose = m[1]!;
        continue;
      }

      if (firstWord === 'repeat') {
        const m = /^repeat\s+(-?\d+)\s*$/.exec(text);
        if (m === null) {
          add('bad-repeat', 'Expected: repeat <n>, where n is a whole number.', lineNo, col);
        } else {
          const n = Number.parseInt(m[1]!, 10);
          if (n < 1) add('bad-repeat', `Repeat count must be at least 1, got ${n}.`, lineNo, col);
          else repeat = n;
        }
        continue;
      }

      if (firstWord === 'step') {
        const m = STEP_RE.exec(text);
        if (m === null) {
          add('bad-step', 'Expected: step "<name>" <seconds>s [timing]:', lineNo, col);
          continue;
        }
        const name = m[1]!;
        const rest = (m[2] ?? '').replace(/:\s*$/, '').trim();
        const words = rest === '' ? [] : rest.split(/\s+/);
        const durationWord = words[0];
        const durationCol = col + text.indexOf(rest === '' ? '"' : rest);
        let durationSeconds = 1;
        if (durationWord === undefined || !/^\d*\.?\d+s$/.test(durationWord)) {
          add('bad-duration', 'Expected a duration such as 1.6s.', lineNo, durationCol);
        } else {
          const value = Number.parseFloat(durationWord.slice(0, -1));
          if (!Number.isFinite(value) || value < 0) {
            add('bad-duration', 'Step duration must be zero or more.', lineNo, durationCol);
          } else {
            durationSeconds = value;
          }
        }
        let timing: Timing = DEFAULT_TIMING;
        const timingWord = words[1];
        if (timingWord !== undefined) {
          if (isTiming(timingWord)) {
            timing = timingWord;
          } else {
            add(
              'unknown-timing',
              `Unknown timing curve "${timingWord}"${hint(timingWord, TIMINGS)}`,
              lineNo,
              col + text.lastIndexOf(timingWord)
            );
          }
        }
        steps.push({ name, durationSeconds, timing, targets: {}, cues: [], groundLock: 'none', line: lineNo });
        continue;
      }

      if (firstWord === 'cue') {
        const m = /^cue\s+"([^"]*)"\s*$/.exec(text);
        if (current === undefined) {
          add('outside-step', 'A cue must appear inside a step.', lineNo, col);
          continue;
        }
        if (m === null) add('bad-header', 'Expected: cue "<text>".', lineNo, col);
        else current.cues.push(m[1]!);
        continue;
      }

      if (firstWord === 'ground-lock') {
        const m = /^ground-lock\s*:\s*(\S+)\s*$/.exec(text);
        if (current === undefined) {
          add('outside-step', 'A ground-lock must appear inside a step.', lineNo, col);
          continue;
        }
        if (m === null || (m[1] !== 'feet' && m[1] !== 'pin' && m[1] !== 'none')) {
          add('bad-ground-lock', 'Expected: ground-lock: feet | pin | none.', lineNo, col);
        } else {
          current.groundLock = m[1] as GroundLock;
        }
        continue;
      }

      // Joint line: "<group>: <action> <number>[, <action> <number>]"
      const jm = /^(?:(left|right)\.)?([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(text);
      if (jm === null) {
        add('unknown-directive', `Unrecognised line "${firstWord}".`, lineNo, col);
        continue;
      }
      const sideWord = jm[1] as 'left' | 'right' | undefined;
      const groupWord = jm[2]!;
      const body = jm[3]!.trim();
      const groupCol = col + (sideWord === undefined ? 0 : sideWord.length + 1);

      if (!isJointGroup(groupWord)) {
        add('unknown-group', `Unknown joint group "${groupWord}"${hint(groupWord, JOINT_GROUPS)}`, lineNo, groupCol);
        continue;
      }
      if (sideWord !== undefined && !isSidedGroup(groupWord)) {
        add('bad-side', `"${groupWord}" is a midline group and has no ${sideWord} side.`, lineNo, col);
        continue;
      }
      if (current === undefined) {
        add('outside-step', 'A joint line must appear inside a step.', lineNo, col);
        continue;
      }
      const group: JointGroup = groupWord;
      if (body === '') {
        add('missing-value', `No action given for "${group}".`, lineNo, col + text.length);
        continue;
      }

      for (const part of body.split(',')) {
        const trimmed = part.trim();
        if (trimmed === '') continue;
        const partCol = col + text.indexOf(trimmed);
        const tokens = trimmed.split(/\s+/);
        const actionWord = tokens[0]!;
        const valueWord = tokens[1];

        const action = Object.prototype.hasOwnProperty.call(ACTIONS, actionWord) ? ACTIONS[actionWord] : undefined;
        if (action === undefined) {
          add('unknown-action', `Unknown action "${actionWord}"${hint(actionWord, actionsOf(group))}`, lineNo, partCol);
          continue;
        }
        const channel: ChannelName = action.channel;
        const range = rangeOf(group, channel);
        if (range === undefined) {
          add(
            'unknown-action',
            `"${group}" has no "${actionWord}" channel${hint(actionWord, actionsOf(group))}`,
            lineNo,
            partCol
          );
          continue;
        }
        if (valueWord === undefined) {
          add('missing-value', `"${actionWord}" needs a value.`, lineNo, partCol + actionWord.length);
          continue;
        }
        if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(valueWord)) {
          add('bad-number', `"${valueWord}" is not a number.`, lineNo, partCol + trimmed.indexOf(valueWord));
          continue;
        }

        let value = Number.parseFloat(valueWord) * action.sign;
        const baseKey = channelKey(group, channel);
        const key = sideWord === undefined ? baseKey : sideKey(baseKey, sideWord === 'left' ? 'L' : 'R');
        if (Object.prototype.hasOwnProperty.call(current.targets, key)) {
          add('duplicate-channel', `"${key}" is set twice in this step.`, lineNo, partCol, 'warning');
        }
        if (value < range.min || value > range.max) {
          const clamped = Math.min(range.max, Math.max(range.min, value));
          add(
            'out-of-range',
            `${value}${unitOf(channel)} is outside the range for ${key} (${range.min}…${range.max}${unitOf(channel)}); clamped to ${clamped}${unitOf(channel)}.`,
            lineNo,
            partCol + trimmed.indexOf(valueWord),
            'warning'
          );
          value = clamped;
        }
        delete current.targets[key]; // keep line order: a later line wins over an earlier one
        current.targets[key] = value;
      }
    }

    if (!sawHeader) {
      add('missing-header', 'Missing header line: mocode <kind> "<title>".', 1, 1);
    }
    if (steps.length === 0) {
      add('no-steps', 'This document contains no steps, so nothing moves.', 1, 1);
    }
  } catch (error) {
    // The parser is contractually total: an internal fault is reported, not thrown.
    add('internal-error', `Internal parser error: ${String(error)}`, 1, 1);
  }

  const frozen: Step[] = steps.map((s) => ({
    name: s.name,
    durationSeconds: s.durationSeconds,
    timing: s.timing,
    targets: { ...s.targets },
    cues: [...s.cues],
    groundLock: s.groundLock,
    line: s.line
  }));

  return { kind, title, rig, startPose, repeat, steps: frozen, diagnostics };
}
