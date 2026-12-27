import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasErrors, parse, sampleAt, totalDuration, JOINT_GROUPS, channelsOf, isSidedGroup, type JointGroup } from '@mocode/parser';
import { createSkeleton, poseSkeleton, worldPosition } from '@mocode/render';
import {
  appendResetStep,
  duplicateStep,
  groupForBone,
  mirrorStep,
  removeChannel,
  setChannel,
  sliderSpecs,
  stepBlocks,
  stepEndTimes,
  valueAtStepEnd
} from '@mocode/edit';

const DOC = `# a squat, annotated
mocode exercise "Squat"
rig humanoid

step "Down" 1.6s settle:   # going down
  spine: flex 20
  hips: flex 80, abduct 5
  knees: flex 92
  ground-lock: feet
  cue "Sit back"

# the way back up
step "Up" 1.2s drive:
  hips: flex 0
  knees: flex 0
  ground-lock: feet

repeat 4
`;

const targets = (src: string, i: number) => parse(src).steps[i]!.targets;
const lines = (src: string) => src.split('\n');
const changedLines = (a: string, b: string): number[] => {
  const x = lines(a);
  const y = lines(b);
  const out: number[] = [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) out.push(i);
  return out;
};

describe('structure', () => {
  it('finds each step block, ignoring the comment that precedes the next step', () => {
    const blocks = stepBlocks(DOC);
    expect(blocks.map((b) => b.name)).toEqual(['Down', 'Up']);
    expect(lines(DOC)[blocks[0]!.end]).toContain('cue "Sit back"');
    expect(lines(DOC)[blocks[1]!.end]).toContain('ground-lock');
  });

  it('computes step end times', () => {
    expect(stepEndTimes(parse(DOC))).toEqual([1.6, 2.8]);
  });
});

describe('setChannel', () => {
  it('edits an existing value in place and touches nothing else', () => {
    const out = setChannel(DOC, 0, { group: 'knees', channel: 'flex' }, 100);
    expect(targets(out, 0)['knees.flex']).toBe(100);
    expect(changedLines(DOC, out)).toHaveLength(1);
    expect(out).toContain('knees: flex 100');
  });

  it('keeps comments and the other channels on a shared line', () => {
    const out = setChannel(DOC, 0, { group: 'hips', channel: 'abduct' }, 12);
    expect(targets(out, 0)).toMatchObject({ 'hips.flex': 80, 'hips.abduct': 12 });
    const out2 = setChannel(DOC, 0, { group: 'hips', channel: 'flex' }, 70);
    expect(targets(out2, 0)).toMatchObject({ 'hips.flex': 70, 'hips.abduct': 5 });
    expect(out).toContain('# going down');
  });

  it('adds a channel that the step does not set, after the last joint line', () => {
    const out = setChannel(DOC, 0, { group: 'ankles', channel: 'dorsiflex' }, 12);
    expect(targets(out, 0)['ankles.dorsiflex']).toBe(12);
    const ls = lines(out);
    expect(ls.indexOf('  ankles: dorsiflex 12')).toBe(ls.indexOf('  knees: flex 92') + 1);
  });

  it('adds a second channel to an existing line for the same group', () => {
    const out = setChannel(DOC, 0, { group: 'spine', channel: 'rotate' }, 10);
    expect(out).toContain('spine: flex 20, rotate 10');
  });

  it('clamps into the range and says nothing else changed', () => {
    const out = setChannel(DOC, 0, { group: 'knees', channel: 'flex' }, 999);
    expect(targets(out, 0)['knees.flex']).toBe(150);
    expect(parse(out).diagnostics).toEqual([]);
  });

  it('formats cleanly: no float noise', () => {
    const out = setChannel(DOC, 0, { group: 'knees', channel: 'flex' }, 12.30000000004);
    expect(out).toContain('knees: flex 12.3');
  });

  it('writes a per-side channel under its prefix', () => {
    const out = setChannel(DOC, 1, { group: 'knees', channel: 'flex', side: 'L' }, 40);
    expect(targets(out, 1)['knees.flex.L']).toBe(40);
    expect(out).toContain('left.knees: flex 40');
  });

  it('a per-side edit is not overridden by a symmetric line that comes after it', () => {
    const src = `mocode exercise "x"\nstep "a" 1s:\n  left.knees: flex 10\n  knees: flex 50\n`;
    const out = setChannel(src, 0, { group: 'knees', channel: 'flex', side: 'L' }, 30);
    const end = sampleAt(parse(out), 1).channels;
    expect(end['knees.flex.L']).toBeCloseTo(30, 9);
    expect(end['knees.flex.R']).toBeCloseTo(50, 9);
  });

  it('a per-side edit added after a symmetric line wins over it', () => {
    const src = `mocode exercise "x"\nstep "a" 1s:\n  knees: flex 50\n  hips: flex 10\n`;
    const out = setChannel(src, 0, { group: 'knees', channel: 'flex', side: 'R' }, 20);
    const end = sampleAt(parse(out), 1).channels;
    expect(end['knees.flex.R']).toBeCloseTo(20, 9);
    expect(end['knees.flex.L']).toBeCloseTo(50, 9);
  });

  it('a symmetric edit replaces earlier per-side settings of that channel', () => {
    const src = `mocode exercise "x"\nstep "a" 1s:\n  left.knees: flex 10\n  right.knees: flex 20\n`;
    const out = setChannel(src, 0, { group: 'knees', channel: 'flex' }, 60);
    const end = sampleAt(parse(out), 1).channels;
    expect(end['knees.flex.L']).toBeCloseTo(60, 9);
    expect(end['knees.flex.R']).toBeCloseTo(60, 9);
    expect(out).not.toContain('left.');
    expect(out).not.toContain('right.');
  });

  it('writes root travel with its own words', () => {
    const out = setChannel(DOC, 1, { group: 'root', channel: 'forward' }, 1.5);
    expect(targets(out, 1)['root.forward']).toBe(1.5);
    const out2 = setChannel(DOC, 1, { group: 'root', channel: 'side' }, -0.4);
    expect(targets(out2, 1)['root.side']).toBe(-0.4);
  });

  it('ignores edits it cannot make, and returns the source untouched', () => {
    expect(setChannel(DOC, 9, { group: 'knees', channel: 'flex' }, 10)).toBe(DOC);
    expect(setChannel(DOC, -1, { group: 'knees', channel: 'flex' }, 10)).toBe(DOC);
    expect(setChannel(DOC, 0, { group: 'knees', channel: 'flex' }, Number.NaN)).toBe(DOC);
    expect(setChannel(DOC, 0, { group: 'spine', channel: 'flex', side: 'L' }, 10)).toBe(DOC);
    expect(setChannel(DOC, 0, { group: 'knees', channel: 'rotate' as never }, 10)).toBe(DOC);
  });

  it('preserves CRLF line endings', () => {
    const crlf = DOC.replace(/\n/g, '\r\n');
    const out = setChannel(crlf, 0, { group: 'knees', channel: 'flex' }, 100);
    expect(out.includes('\r\n')).toBe(true);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    expect(targets(out, 0)['knees.flex']).toBe(100);
  });
});

describe('removeChannel', () => {
  it('removes a channel and keeps its line mates', () => {
    const out = removeChannel(DOC, 0, { group: 'hips', channel: 'abduct' });
    expect(targets(out, 0)['hips.abduct']).toBeUndefined();
    expect(targets(out, 0)['hips.flex']).toBe(80);
  });

  it('drops a line that is left empty', () => {
    const out = removeChannel(DOC, 0, { group: 'knees', channel: 'flex' });
    const first = stepBlocks(out)[0]!;
    expect(lines(out).slice(first.start, first.end + 1).join('\n')).not.toContain('knees:');
    expect(lines(out).filter((l) => l.includes('knees:'))).toHaveLength(1); // the second step keeps its own
    expect(lines(out).length).toBe(lines(DOC).length - 1);
  });

  it('leaves other steps alone', () => {
    const out = removeChannel(DOC, 0, { group: 'knees', channel: 'flex' });
    expect(targets(out, 1)['knees.flex']).toBe(0);
  });
});

describe('mirrorStep', () => {
  const ARM = `mocode exercise "x"
step "Raise left" 1s linear:
  left.shoulders: abduct 150
  left.elbows: flex 10
  spine: rotate 20, flex 5
  root: left 0.3, turn 30
  hips: flex 10
`;

  it('swaps the sides of per-side lines', () => {
    const t = targets(mirrorStep(ARM, 0), 0);
    expect(t['shoulders.abduct.R']).toBe(150);
    expect(t['elbows.flex.R']).toBe(10);
    expect(t['shoulders.abduct.L']).toBeUndefined();
  });

  it('flips twists and sideways travel, and nothing else', () => {
    const t = targets(mirrorStep(ARM, 0), 0);
    expect(t['spine.rotate']).toBe(-20);
    expect(t['root.side']).toBe(-0.3);
    expect(t['root.turn']).toBe(-30);
    expect(t['spine.flex']).toBe(5);
    expect(t['hips.flex']).toBe(10);
  });

  it('is its own inverse', () => {
    expect(mirrorStep(mirrorStep(ARM, 0), 0)).toBe(ARM);
  });

  it('mirrors the figure: the mirrored pose is the reflection of the original', () => {
    const reflect = (src: string) => {
      const doc = parse(src);
      const sk = createSkeleton();
      poseSkeleton(sk, sampleAt(doc, totalDuration(doc)).channels, 'feet');
      return sk;
    };
    // Without root travel the reflection is exact.
    const SIMPLE = `mocode exercise "x"\nstep "a" 1s linear:\n  left.shoulders: abduct 120, flex 30\n  spine: rotate 25\n  right.knees: flex 40\n`;
    const p = reflect(SIMPLE);
    const q = reflect(mirrorStep(SIMPLE, 0));
    for (const bone of ['shoulder', 'elbow', 'hand', 'handTip', 'hip', 'knee', 'ankle', 'toe']) {
      const l = worldPosition(p, `${bone}.L`);
      const r = worldPosition(q, `${bone}.R`);
      expect(r.x).toBeCloseTo(-l.x, 6);
      expect(r.y).toBeCloseTo(l.y, 6);
      expect(r.z).toBeCloseTo(l.z, 6);
    }
    for (const bone of ['crown', 'neck', 'pelvis', 'chest']) {
      const m = worldPosition(p, bone);
      const n = worldPosition(q, bone);
      expect(n.x).toBeCloseTo(-m.x, 6);
      expect(n.y).toBeCloseTo(m.y, 6);
      expect(n.z).toBeCloseTo(m.z, 6);
    }
  });

  it('only changes lines inside the chosen step', () => {
    const two = `${ARM}step "Other" 1s:\n  left.knees: flex 20\n`;
    const out = mirrorStep(two, 0);
    expect(lines(out).slice(-2)).toEqual(lines(two).slice(-2));
  });
});

describe('duplicateStep', () => {
  it('copies a step right after itself, with a new name and its cues', () => {
    const out = duplicateStep(DOC, 0);
    const doc = parse(out);
    expect(doc.steps.map((s) => s.name)).toEqual(['Down', 'Down (copy)', 'Up']);
    expect(doc.steps[1]!.cues).toEqual(['Sit back']);
    expect(doc.steps[1]!.targets).toEqual(doc.steps[0]!.targets);
    expect(doc.diagnostics).toEqual([]);
  });

  it('can copy mirrored, and name the copy', () => {
    const src = `mocode exercise "x"\nstep "L" 1s:\n  left.knees: flex 40\n`;
    const out = duplicateStep(src, 0, { mirror: true, name: 'R' });
    const doc = parse(out);
    expect(doc.steps[1]!.name).toBe('R');
    expect(doc.steps[1]!.targets).toEqual({ 'knees.flex.R': 40 });
  });

  it('keeps comments before the next step where they were', () => {
    const out = duplicateStep(DOC, 0);
    expect(out.indexOf('# the way back up')).toBeGreaterThan(out.indexOf('"Down (copy)"'));
  });

  it('never leaves a quote in a step name', () => {
    expect(parse(duplicateStep(DOC, 0, { name: 'say "hi"' })).diagnostics).toEqual([]);
  });
});

describe('appendResetStep', () => {
  it('appends a step that returns the figure to neutral, before repeat', () => {
    const out = appendResetStep(DOC);
    const doc = parse(out);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.steps.map((s) => s.name)).toEqual(['Down', 'Up', 'Return to standing']);
    expect(out.indexOf('Return to standing')).toBeLessThan(out.indexOf('repeat 4'));
  });

  it('actually ends standing, per side too', () => {
    const src = `mocode exercise "x"
step "a" 1s linear:
  left.shoulders: abduct 120
  knees: flex 40
  root: forward 2
  wrists: flex 30
  ground-lock: feet
`;
    const doc = parse(appendResetStep(src));
    const end = sampleAt({ ...doc, repeat: 1 }, totalDuration({ ...doc, repeat: 1 })).channels;
    for (const [key, value] of Object.entries(end)) expect(Math.abs(value), key).toBeLessThan(1e-9);
  });

  it('writes a symmetric line when both sides match, per-side lines when they differ', () => {
    const src = `mocode exercise "x"\nstep "a" 1s:\n  left.knees: flex 40\n  right.knees: flex 40\n  left.hips: flex 30\n`;
    const out = appendResetStep(src);
    expect(out).toContain('  knees: flex 0');
    expect(out).toContain('  left.hips: flex 0');
    expect(out).not.toContain('right.hips');
  });

  it('does nothing when the figure already ends standing', () => {
    expect(appendResetStep(`mocode exercise "x"\nstep "a" 1s:\n  knees: flex 0\n`)).toBe(`mocode exercise "x"\nstep "a" 1s:\n  knees: flex 0\n`);
  });

  it('honours a name and a duration', () => {
    const out = appendResetStep(DOC, { name: 'Stand', seconds: 2 });
    expect(parse(out).steps[2]!.name).toBe('Stand');
    expect(parse(out).steps[2]!.durationSeconds).toBe(2);
  });
});

describe('sliders', () => {
  it('offers one slider per channel, in the channel\u2019s own range and unit', () => {
    const knees = sliderSpecs('knees');
    expect(knees).toHaveLength(1);
    expect(knees[0]).toMatchObject({ channel: 'flex', min: 0, max: 150, unit: '°' });
    const root = sliderSpecs('root');
    expect(root.map((s) => s.channel)).toEqual(['forward', 'side', 'turn']);
    expect(root[0]).toMatchObject({ unit: ' m', step: 0.01 });
    expect(root[2]).toMatchObject({ unit: '°' });
  });

  it('has a slider for every channel of every group', () => {
    for (const g of JOINT_GROUPS) expect(sliderSpecs(g).map((s) => s.channel)).toEqual(channelsOf(g));
  });

  it('reads the value a step ends on, including values carried from earlier steps', () => {
    expect(valueAtStepEnd(DOC, 0, { group: 'knees', channel: 'flex' })).toBeCloseTo(92, 9);
    expect(valueAtStepEnd(DOC, 1, { group: 'knees', channel: 'flex' })).toBeCloseTo(0, 9);
    expect(valueAtStepEnd(DOC, 1, { group: 'spine', channel: 'flex' })).toBeCloseTo(20, 9); // carried
    expect(valueAtStepEnd(DOC, 5, { group: 'knees', channel: 'flex' })).toBe(0);
  });

  it('reads a per-side value', () => {
    const src = `mocode exercise "x"\nstep "a" 1s:\n  left.knees: flex 40\n`;
    expect(valueAtStepEnd(src, 0, { group: 'knees', channel: 'flex', side: 'L' })).toBeCloseTo(40, 9);
    expect(valueAtStepEnd(src, 0, { group: 'knees', channel: 'flex', side: 'R' })).toBe(0);
  });
});

describe('click-to-select', () => {
  it('maps bones to their group and side', () => {
    expect(groupForBone('knee.L')).toEqual({ group: 'knees', side: 'L' });
    expect(groupForBone('shoulder.R')).toEqual({ group: 'shoulders', side: 'R' });
    expect(groupForBone('hand.L')).toEqual({ group: 'wrists', side: 'L' });
    expect(groupForBone('head')).toEqual({ group: 'neck' });
    expect(groupForBone('pelvis')).toEqual({ group: 'spine' });
    expect(groupForBone('root')).toEqual({ group: 'root' });
    expect(groupForBone('nonsense')).toBeUndefined();
  });
});

describe('robustness', () => {
  const EXAMPLES = ['squat', 'deadlift', 'single-arm-raise', 'march-in-place', 'jumping-jacks', 'lateral-raise'];

  it('survives hundreds of random edits without throwing or introducing an error', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;

    for (const name of EXAMPLES) {
      let src = readFileSync(new URL(`../../../spec/examples/${name}.mocode`, import.meta.url), 'utf8');
      expect(hasErrors(parse(src))).toBe(false);
      for (let i = 0; i < 150; i++) {
        const steps = parse(src).steps.length;
        const step = Math.floor(rnd() * (steps + 1)); // sometimes out of range on purpose
        const group = pick(JOINT_GROUPS) as JointGroup;
        const channel = pick(channelsOf(group));
        const side = isSidedGroup(group) && rnd() < 0.5 ? pick(['L', 'R'] as const) : undefined;
        const ref = { group, channel, ...(side === undefined ? {} : { side }) };
        const op = Math.floor(rnd() * 6);
        const before = src;
        if (op <= 2) src = setChannel(src, step, ref, (rnd() - 0.3) * 200);
        else if (op === 3) src = removeChannel(src, step, ref);
        else if (op === 4) src = mirrorStep(src, step);
        else src = rnd() < 0.5 ? duplicateStep(src, step, { mirror: rnd() < 0.5 }) : appendResetStep(src);
        const doc = parse(src);
        expect(hasErrors(doc), `${name} op ${op}\n${before}\n---\n${src}`).toBe(false);
        // Edits clamp, so a clamp warning can never be produced by an edit.
        expect(doc.diagnostics.filter((d) => d.code === 'out-of-range')).toEqual([]);
        if (doc.steps.length > 40) src = before; // keep documents bounded
      }
    }
  });

  it('setChannel round-trips: the parser reads back exactly what was set', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 300; i++) {
      const group = JOINT_GROUPS[Math.floor(rnd() * JOINT_GROUPS.length)]!;
      const channel = channelsOf(group)[Math.floor(rnd() * channelsOf(group).length)]!;
      const side = isSidedGroup(group) && rnd() < 0.5 ? (rnd() < 0.5 ? 'L' : 'R') : undefined;
      const value = Math.round((rnd() * 100 - 20) * 10) / 10;
      const out = setChannel(DOC, Math.floor(rnd() * 2), { group, channel, ...(side === undefined ? {} : { side }) }, value);
      expect(hasErrors(parse(out))).toBe(false);
    }
    const out = setChannel(DOC, 1, { group: 'elbows', channel: 'flex' }, 33.5);
    expect(valueAtStepEnd(out, 1, { group: 'elbows', channel: 'flex' })).toBeCloseTo(33.5, 9);
  });
});
