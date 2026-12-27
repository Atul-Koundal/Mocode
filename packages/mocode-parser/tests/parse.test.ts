import { describe, expect, it } from 'vitest';
import { parse, JOINTS, allChannelKeys, editDistance, didYouMean, stripComment, DIAGNOSTIC_CODES, LANGUAGE_VERSION } from '@mocode/parser';

const codes = (source: string): string[] => parse(source).diagnostics.map((d) => d.code);
const HEAD = 'mocode exercise "T"\n';
const step = (body: string): string => `${HEAD}step "S" 1s flow:\n${body}\n`;

describe('structure', () => {
  it('reads the header', () => {
    const doc = parse('mocode exercise "Body-weight squat"\nrig humanoid\npose start = standing\nstep "A" 1s:\n  knees: flex 10\n');
    expect(doc.kind).toBe('exercise');
    expect(doc.title).toBe('Body-weight squat');
    expect(doc.rig).toBe('humanoid');
    expect(doc.startPose).toBe('standing');
  });

  it('collects steps in order with names', () => {
    const doc = parse(`${HEAD}step "One" 1s:\n  knees: flex 10\nstep "Two" 2s:\n  knees: flex 20\n`);
    expect(doc.steps.map((s) => s.name)).toEqual(['One', 'Two']);
  });

  it('records durations in seconds', () => {
    const doc = parse(`${HEAD}step "One" 1.6s settle:\n  knees: flex 10\n`);
    expect(doc.steps[0]?.durationSeconds).toBeCloseTo(1.6);
  });

  it('defaults timing to flow', () => {
    expect(parse(step('  knees: flex 10')).steps[0]?.timing).toBe('flow');
  });

  it('reads every timing curve', () => {
    for (const timing of ['settle', 'drive', 'flow', 'snap', 'linear']) {
      const doc = parse(`${HEAD}step "S" 1s ${timing}:\n  knees: flex 10\n`);
      expect(doc.steps[0]?.timing).toBe(timing);
    }
  });

  it('defaults repeat to 1 and reads an explicit count', () => {
    expect(parse(step('  knees: flex 10')).repeat).toBe(1);
    expect(parse(`${step('  knees: flex 10')}repeat 8\n`).repeat).toBe(8);
  });

  it('stores absolute targets keyed by group.channel', () => {
    const doc = parse(step('  knees: flex 30\n  hips: flex 40'));
    expect(doc.steps[0]?.targets).toEqual({ 'knees.flex': 30, 'hips.flex': 40 });
  });

  it('accepts several channels on one line', () => {
    const doc = parse(step('  hips: flex 40, abduct 10'));
    expect(doc.steps[0]?.targets).toEqual({ 'hips.flex': 40, 'hips.abduct': 10 });
  });

  it('attaches cues to their step', () => {
    const doc = parse(step('  knees: flex 10\n  cue "Sit back"\n  cue "Chest tall"'));
    expect(doc.steps[0]?.cues).toEqual(['Sit back', 'Chest tall']);
  });

  it('reads ground-lock, defaulting to none', () => {
    expect(parse(step('  knees: flex 10')).steps[0]?.groundLock).toBe('none');
    expect(parse(step('  ground-lock: feet')).steps[0]?.groundLock).toBe('feet');
    expect(parse(step('  ground-lock: pin')).steps[0]?.groundLock).toBe('pin');
    expect(parse(step('  ground-lock: none')).steps[0]?.groundLock).toBe('none');
  });

  it('ignores comments and blank lines', () => {
    const doc = parse(`# a comment\n${HEAD}\n# another\nstep "S" 1s:\n  knees: flex 10 # trailing\n`);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.steps[0]?.targets['knees.flex']).toBe(10);
  });

  it('does not treat a # inside a string as a comment', () => {
    expect(stripComment('cue "hash # inside"')).toBe('cue "hash # inside"');
    const doc = parse(step('  cue "hash # inside"'));
    expect(doc.steps[0]?.cues).toEqual(['hash # inside']);
  });

  it('tolerates CRLF line endings', () => {
    const doc = parse(`${HEAD}step "S" 1s:\r\n  knees: flex 10\r\n`.replace(/\n/g, '\r\n'));
    expect(doc.diagnostics).toEqual([]);
  });
});

describe('synonyms and clamping', () => {
  it('treats extend as negative flex', () => {
    expect(parse(step('  spine: extend 20')).steps[0]?.targets['spine.flex']).toBe(-20);
  });

  it('treats adduct as negative abduct', () => {
    expect(parse(step('  shoulders: adduct 20')).steps[0]?.targets['shoulders.abduct']).toBe(-20);
  });

  it('treats plantarflex as negative dorsiflex', () => {
    expect(parse(step('  ankles: plantarflex 30')).steps[0]?.targets['ankles.dorsiflex']).toBe(-30);
  });

  it('clamps an out-of-range angle instead of rejecting it', () => {
    const doc = parse(step('  knees: flex 200'));
    expect(doc.steps[0]?.targets['knees.flex']).toBe(150);
    expect(doc.diagnostics[0]?.code).toBe('out-of-range');
    expect(doc.diagnostics[0]?.severity).toBe('warning');
  });

  it('names the range in the out-of-range warning', () => {
    expect(parse(step('  knees: flex 200')).diagnostics[0]?.message).toContain('150');
  });

  it('clamps at the low end too', () => {
    expect(parse(step('  spine: extend 90')).steps[0]?.targets['spine.flex']).toBe(-30);
  });

  it('accepts the exact range endpoints without warning', () => {
    expect(codes(step('  hips: flex 130'))).toEqual([]);
    expect(codes(step('  hips: extend 25'))).toEqual([]);
  });

  it('accepts decimals and explicit signs', () => {
    expect(parse(step('  knees: flex 12.5')).steps[0]?.targets['knees.flex']).toBe(12.5);
    expect(parse(step('  spine: flex -10')).steps[0]?.targets['spine.flex']).toBe(-10);
  });

  it('never blanks the render on a typo: the step survives', () => {
    const doc = parse(step('  knees: flex 200\n  hips: flex 40'));
    expect(doc.steps).toHaveLength(1);
    expect(doc.steps[0]?.targets['hips.flex']).toBe(40);
  });
});

describe('diagnostics', () => {
  it('reports unknown-group with a did-you-mean hint', () => {
    const doc = parse(step('  kness: flex 10'));
    expect(doc.diagnostics[0]?.code).toBe('unknown-group');
    expect(doc.diagnostics[0]?.message).toContain('knees');
  });

  it('reports unknown-action with a did-you-mean hint', () => {
    const doc = parse(step('  knees: flexx 10'));
    expect(doc.diagnostics[0]?.code).toBe('unknown-action');
    expect(doc.diagnostics[0]?.message).toContain('flex');
  });

  it('reports unknown-action for a channel the group does not have', () => {
    expect(codes(step('  knees: rotate 10'))).toEqual(['unknown-action']);
  });

  it('reports outside-step for a joint line before any step', () => {
    expect(codes(`${HEAD}knees: flex 10\n`)).toContain('outside-step');
  });

  it('reports outside-step for a stray cue', () => {
    expect(codes(`${HEAD}cue "hello"\n`)).toContain('outside-step');
  });

  it('reports outside-step for a stray ground-lock', () => {
    expect(codes(`${HEAD}ground-lock: feet\n`)).toContain('outside-step');
  });

  it('reports no-steps for an empty document', () => {
    expect(codes(HEAD)).toEqual(['no-steps']);
  });

  it('reports missing-header', () => {
    expect(codes('step "S" 1s:\n  knees: flex 10\n')).toEqual(['missing-header']);
  });

  it('reports unknown-timing with a hint', () => {
    const doc = parse(`${HEAD}step "S" 1s setle:\n  knees: flex 10\n`);
    expect(doc.diagnostics[0]?.code).toBe('unknown-timing');
    expect(doc.diagnostics[0]?.message).toContain('settle');
    expect(doc.steps[0]?.timing).toBe('flow');
  });

  it('reports duplicate-channel as a warning and keeps the last value', () => {
    const doc = parse(step('  knees: flex 10\n  knees: flex 40'));
    expect(doc.diagnostics[0]?.code).toBe('duplicate-channel');
    expect(doc.steps[0]?.targets['knees.flex']).toBe(40);
  });

  it('reports bad-duration', () => {
    expect(codes(`${HEAD}step "S" soon:\n  knees: flex 10\n`)).toContain('bad-duration');
  });

  it('accepts a zero-length step: it sets its pose instantly', () => {
    const doc = parse(`${HEAD}step "Contact" 0s:\n  knees: flex 10\n`);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.steps[0]?.durationSeconds).toBe(0);
  });

  it('still reports bad-duration for a missing or malformed duration', () => {
    expect(codes(`${HEAD}step "S" -1s:\n  knees: flex 10\n`)).toContain('bad-duration');
    expect(codes(`${HEAD}step "S" s:\n  knees: flex 10\n`)).toContain('bad-duration');
    expect(codes(`${HEAD}step "S":\n  knees: flex 10\n`)).toContain('bad-duration');
  });

  it('reports bad-step when the name is missing', () => {
    expect(codes(`${HEAD}step 1s:\n  knees: flex 10\n`)).toContain('bad-step');
  });

  it('reports bad-repeat', () => {
    expect(codes(`${step('  knees: flex 10')}repeat lots\n`)).toEqual(['bad-repeat']);
    expect(codes(`${step('  knees: flex 10')}repeat 0\n`)).toEqual(['bad-repeat']);
  });

  it('reports bad-ground-lock', () => {
    expect(codes(step('  ground-lock: hands'))).toEqual(['bad-ground-lock']);
  });

  it('reports missing-value', () => {
    expect(codes(step('  knees: flex'))).toEqual(['missing-value']);
    expect(codes(step('  knees:'))).toEqual(['missing-value']);
  });

  it('reports bad-number', () => {
    expect(codes(step('  knees: flex ninety'))).toEqual(['bad-number']);
  });

  it('reports unterminated-string', () => {
    expect(codes(`${HEAD}step "S 1s:\n`)).toContain('unterminated-string');
  });

  it('reports unknown-directive', () => {
    expect(codes(`${HEAD}wiggle everything\nstep "S" 1s:\n  knees: flex 10\n`)).toContain('unknown-directive');
  });

  it('reports bad-header shapes', () => {
    expect(codes('mocode exercise\nstep "S" 1s:\n  knees: flex 10\n')).toContain('bad-header');
    expect(codes(`${step('  knees: flex 10')}rig\n`)).toContain('bad-header');
    expect(codes(`${step('  knees: flex 10')}pose end = x\n`)).toContain('bad-header');
  });

  it('gives accurate line and column for a joint error', () => {
    const doc = parse(`${HEAD}step "S" 1s:\n  kness: flex 10\n`);
    expect(doc.diagnostics[0]?.line).toBe(3);
    expect(doc.diagnostics[0]?.column).toBe(3);
  });

  it('points the column at the offending value', () => {
    const doc = parse(`${HEAD}step "S" 1s:\n  knees: flex 200\n`);
    const d = doc.diagnostics[0];
    expect(d?.line).toBe(3);
    expect(d?.column).toBe(15);
  });

  it('points the column at the second channel on a shared line', () => {
    const doc = parse(`${HEAD}step "S" 1s:\n  hips: flex 10, abduq 5\n`);
    expect(doc.diagnostics[0]?.column).toBe(18);
  });
});

describe('per-side channels', () => {
  it('stores a left line under the .L key', () => {
    expect(parse(step('  left.knees: flex 40')).steps[0]?.targets).toEqual({ 'knees.flex.L': 40 });
  });

  it('stores a right line under the .R key', () => {
    expect(parse(step('  right.hips: abduct 20')).steps[0]?.targets).toEqual({ 'hips.abduct.R': 20 });
  });

  it('accepts every sided group', () => {
    for (const group of ['shoulders', 'elbows', 'hips', 'knees', 'ankles']) {
      const channel = group === 'ankles' ? 'dorsiflex' : 'flex';
      expect(codes(step(`  left.${group}: ${channel} 5`))).toEqual([]);
    }
  });

  it('reports bad-side for a midline group', () => {
    for (const group of ['spine', 'chest', 'neck']) {
      expect(codes(step(`  left.${group}: flex 5`))).toEqual(['bad-side']);
    }
  });

  it('clamps a per-side angle into the same range and warns', () => {
    const doc = parse(step('  right.knees: flex 200'));
    expect(doc.steps[0]?.targets['knees.flex.R']).toBe(150);
    expect(doc.diagnostics[0]?.code).toBe('out-of-range');
  });

  it('keeps synonyms working per side', () => {
    expect(parse(step('  left.hips: extend 10')).steps[0]?.targets['hips.flex.L']).toBe(-10);
  });

  it('treats left and right of one channel as separate, so no duplicate warning', () => {
    expect(codes(step('  left.knees: flex 10\n  right.knees: flex 20'))).toEqual([]);
  });

  it('still warns on a duplicate of the same side', () => {
    expect(codes(step('  left.knees: flex 10\n  left.knees: flex 20'))).toEqual(['duplicate-channel']);
  });

  it('hints an unknown group after a side prefix, with the column past the prefix', () => {
    const doc = parse(`${HEAD}step "S" 1s:\n  left.kness: flex 10\n`);
    expect(doc.diagnostics[0]?.code).toBe('unknown-group');
    expect(doc.diagnostics[0]?.message).toContain('knees');
    expect(doc.diagnostics[0]?.column).toBe(8);
  });

  it('does not treat other prefixes as sides', () => {
    expect(codes(step('  up.knees: flex 10'))).toContain('unknown-directive');
  });
});

describe('wrists and root', () => {
  it('reads wrist flexion and deviation, per side too', () => {
    expect(parse(step('  wrists: flex 40, abduct 10')).steps[0]?.targets).toEqual({ 'wrists.flex': 40, 'wrists.abduct': 10 });
    expect(parse(step('  left.wrists: extend 30')).steps[0]?.targets).toEqual({ 'wrists.flex.L': -30 });
  });

  it('clamps a wrist to its own range', () => {
    const doc = parse(step('  wrists: flex 120'));
    expect(doc.steps[0]?.targets['wrists.flex']).toBe(80);
    expect(doc.diagnostics[0]?.code).toBe('out-of-range');
  });

  it('reads root travel with forward / backward / left / right / turn', () => {
    expect(parse(step('  root: forward 1.4')).steps[0]?.targets).toEqual({ 'root.forward': 1.4 });
    expect(parse(step('  root: backward 0.5')).steps[0]?.targets).toEqual({ 'root.forward': -0.5 });
    expect(parse(step('  root: left 0.3')).steps[0]?.targets).toEqual({ 'root.side': 0.3 });
    expect(parse(step('  root: right 0.3')).steps[0]?.targets).toEqual({ 'root.side': -0.3 });
    expect(parse(step('  root: turn 90')).steps[0]?.targets).toEqual({ 'root.turn': 90 });
  });

  it('takes several root channels on one line', () => {
    expect(parse(step('  root: forward 1, left 0.2, turn 15')).steps[0]?.targets).toEqual({
      'root.forward': 1,
      'root.side': 0.2,
      'root.turn': 15
    });
  });

  it('reports the unit in a root clamp warning: metres, not degrees', () => {
    const d = parse(step('  root: forward 99')).diagnostics[0];
    expect(d?.code).toBe('out-of-range');
    expect(d?.message).toContain(' m');
    expect(d?.message).not.toContain('°');
  });

  it('keeps degrees for joints', () => {
    expect(parse(step('  knees: flex 200')).diagnostics[0]?.message).toContain('°');
  });

  it('gives the root no sides', () => {
    expect(codes(step('  left.root: forward 1'))).toEqual(['bad-side']);
  });

  it('does not offer joint actions on the root, nor travel actions on a joint', () => {
    expect(codes(step('  root: flex 10'))).toEqual(['unknown-action']);
    expect(codes(step('  knees: forward 10'))).toEqual(['unknown-action']);
  });

  it('hints a misspelt root action', () => {
    const d = parse(step('  root: forwad 1')).diagnostics[0];
    expect(d?.code).toBe('unknown-action');
    expect(d?.message).toContain('forward');
  });
});

describe('contract', () => {
  it('lists every diagnostic code once', () => {
    expect(new Set(DIAGNOSTIC_CODES).size).toBe(DIAGNOSTIC_CODES.length);
  });

  it('names its language version', () => {
    expect(LANGUAGE_VERSION).toBe('0.3');
  });
});

describe('totality', () => {
  const hostile = [
    '',
    '\u0000\u0001',
    'mocode',
    'step',
    'step "" 0s ::::',
    ':::',
    'knees:::flex:::10',
    '"""""',
    'repeat -3',
    'mocode exercise "x"\nstep "s" 1s:\n' + 'knees: flex 1\n'.repeat(500),
    '  '.repeat(10000),
    'spine: flex NaN',
    'spine: flex Infinity',
    'ground-lock:',
    'cue',
    '🦵: flex 10',
    'mocode exercise "x" extra "y"'
  ];

  for (const [index, source] of hostile.entries()) {
    it(`never throws on hostile input #${index}`, () => {
      expect(() => parse(source)).not.toThrow();
      const doc = parse(source);
      expect(Array.isArray(doc.diagnostics)).toBe(true);
      for (const d of doc.diagnostics) {
        expect(d.line).toBeGreaterThanOrEqual(1);
        expect(d.column).toBeGreaterThanOrEqual(1);
        expect(typeof d.code).toBe('string');
      }
    });
  }

  it('produces a usable document even when everything is wrong', () => {
    const doc = parse('nonsense\nmore nonsense');
    expect(doc.steps).toEqual([]);
    expect(doc.repeat).toBe(1);
  });
});

describe('joint table', () => {
  it('exposes ten groups', () => {
    expect(Object.keys(JOINTS)).toEqual([
      'spine', 'chest', 'neck', 'shoulders', 'elbows', 'wrists', 'hips', 'knees', 'ankles', 'root'
    ]);
  });

  it('lists every channel key', () => {
    expect(allChannelKeys()).toContain('ankles.dorsiflex');
    expect(allChannelKeys()).toHaveLength(18);
  });

  it('computes edit distance and suggestions', () => {
    expect(editDistance('kness', 'knees')).toBe(1);
    expect(didYouMean('kness', ['knees', 'hips'])).toBe('knees');
    expect(didYouMean('zzzzzzzz', ['knees'])).toBeUndefined();
  });
});
