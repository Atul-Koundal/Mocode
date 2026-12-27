import { describe, expect, it } from 'vitest';
import { ease, neutralPose, parse, sampleAt, sideChannelKeys, totalDuration, TIMINGS } from '@mocode/parser';

const DOC = parse(`mocode exercise "Squat"
step "Down" 2s linear:
  knees: flex 100
  hips: flex 80
  ground-lock: feet
  cue "Sit back"
step "Up" 1s linear:
  knees: flex 0
  ground-lock: feet
`);

describe('sampler', () => {
  it('starts from the neutral pose', () => {
    const sample = sampleAt(DOC, 0);
    for (const value of Object.values(sample.channels)) expect(value).toBe(0);
  });

  it('exposes every channel, not just the authored ones', () => {
    const keys = Object.keys(sampleAt(DOC, 0).channels).sort();
    expect(keys).toEqual([...Object.keys(neutralPose()), ...sideChannelKeys()].sort());
  });

  it('reaches the target at the end of a step', () => {
    expect(sampleAt(DOC, 2).channels['knees.flex']).toBeCloseTo(100, 9);
  });

  it('interpolates linearly through a linear step', () => {
    expect(sampleAt(DOC, 1).channels['knees.flex']).toBeCloseTo(50, 9);
    expect(sampleAt(DOC, 0.5).channels['knees.flex']).toBeCloseTo(25, 9);
  });

  it('carries unmentioned channels forward', () => {
    expect(sampleAt(DOC, 2.5).channels['hips.flex']).toBeCloseTo(80, 9);
    expect(sampleAt(DOC, 3).channels['hips.flex']).toBeCloseTo(80, 9);
  });

  it('interpolates the second step from the first step end value', () => {
    expect(sampleAt(DOC, 2.5).channels['knees.flex']).toBeCloseTo(50, 9);
  });

  it('clamps times before the start and after the end', () => {
    expect(sampleAt(DOC, -10).channels['knees.flex']).toBe(0);
    expect(sampleAt(DOC, 999).channels['knees.flex']).toBeCloseTo(0, 9);
    expect(sampleAt(DOC, 999).channels['hips.flex']).toBeCloseTo(80, 9);
  });

  it('survives a non-finite time', () => {
    expect(() => sampleAt(DOC, Number.NaN)).not.toThrow();
    expect(sampleAt(DOC, Number.NaN).channels['knees.flex']).toBe(0);
  });

  it('reports the active step and its cues', () => {
    expect(sampleAt(DOC, 1).stepName).toBe('Down');
    expect(sampleAt(DOC, 1).cues).toEqual(['Sit back']);
    expect(sampleAt(DOC, 2.5).stepName).toBe('Up');
  });

  it('reports ground lock from the active step', () => {
    expect(sampleAt(DOC, 1).groundLock).toBe('feet');
  });

  it('multiplies the timeline by repeat', () => {
    const doc = parse(`mocode exercise "x"\nstep "a" 2s:\n  knees: flex 10\nrepeat 4\n`);
    expect(totalDuration(doc)).toBeCloseTo(8);
  });

  it('replays each repetition', () => {
    const doc = parse(`mocode exercise "x"\nstep "a" 1s linear:\n  knees: flex 10\nstep "b" 1s linear:\n  knees: flex 0\nrepeat 2\n`);
    expect(sampleAt(doc, 2.5).channels['knees.flex']).toBeCloseTo(5, 9);
  });

  it('returns a neutral sample for a document with no steps', () => {
    const empty = parse('mocode exercise "x"');
    expect(sampleAt(empty, 1).stepIndex).toBe(-1);
    expect(sampleAt(empty, 1).channels['knees.flex']).toBe(0);
  });
});

describe('easing', () => {
  it('pins both endpoints for every curve', () => {
    for (const timing of TIMINGS) {
      expect(ease(timing, 0)).toBeCloseTo(0, 12);
      expect(ease(timing, 1)).toBeCloseTo(1, 12);
    }
  });

  it('stays inside [0,1] for every curve', () => {
    for (const timing of TIMINGS) {
      for (let t = 0; t <= 1.0001; t += 0.01) {
        const value = ease(timing, t);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is monotonic', () => {
    for (const timing of TIMINGS) {
      let previous = -1;
      for (let t = 0; t <= 1.0001; t += 0.01) {
        const value = ease(timing, t);
        expect(value).toBeGreaterThanOrEqual(previous - 1e-12);
        previous = value;
      }
    }
  });

  it('decelerates into a settle and accelerates out of a drive', () => {
    expect(ease('settle', 0.5)).toBeGreaterThan(0.5);
    expect(ease('drive', 0.5)).toBeLessThan(0.5);
    expect(ease('snap', 0.5)).toBeGreaterThan(ease('settle', 0.5));
    expect(ease('linear', 0.5)).toBe(0.5);
  });

  it('keeps eased values between the step endpoints', () => {
    const doc = parse(`mocode exercise "x"\nstep "a" 1s snap:\n  knees: flex 40\n`);
    for (let t = 0; t <= 1; t += 0.05) {
      const value = doc.steps.length > 0 ? sampleAt(doc, t).channels['knees.flex'] ?? 0 : 0;
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(40);
    }
  });
});

describe('zero-length steps', () => {
  const doc = parse(`mocode exercise "x"
step "Contact" 0s:
  knees: flex 40
  root: forward 1
step "Move" 2s linear:
  knees: flex 80
  root: forward 3
`);

  it('applies its whole pose at time zero, with no lead-in from neutral', () => {
    const c = sampleAt(doc, 0).channels;
    expect(c['knees.flex']).toBeCloseTo(40, 9);
    expect(c['root.forward']).toBeCloseTo(1, 9);
  });

  it('adds no time to the clip, and the next step starts from the instant pose', () => {
    expect(totalDuration(doc)).toBe(2);
    expect(sampleAt(doc, 1).channels['knees.flex']).toBeCloseTo(60, 9);
    expect(sampleAt(doc, 2).channels['knees.flex']).toBeCloseTo(80, 9);
  });

  it('reports the instant step as the active one at time zero', () => {
    expect(sampleAt(doc, 0).stepName).toBe('Contact');
    expect(sampleAt(doc, 0.5).stepName).toBe('Move');
  });

  it('survives a document of nothing but instant steps', () => {
    const only = parse(`mocode exercise "x"\nstep "a" 0s:\n  knees: flex 30\n`);
    expect(totalDuration(only)).toBe(0);
    expect(sampleAt(only, 0).channels['knees.flex']).toBeCloseTo(30, 9);
    expect(sampleAt(only, 5).channels['knees.flex']).toBeCloseTo(30, 9);
  });

  it('repeats the instant pose at the start of every cycle', () => {
    const looped = parse(`mocode exercise "x"\nstep "a" 0s:\n  knees: flex 30\nstep "b" 1s linear:\n  knees: flex 90\nrepeat 2\n`);
    expect(sampleAt(looped, 1).channels['knees.flex']).toBeCloseTo(90, 9);
    expect(sampleAt(looped, 1.5).channels['knees.flex']).toBeCloseTo(60, 9); // restarts at 30, halfway to 90
  });
});

describe('root travel sampling', () => {
  const doc = parse(`mocode exercise "x"
step "a" 2s linear:
  root: forward 2, left 1, turn 90
step "b" 1s linear:
  root: forward 3
`);

  it('interpolates travel in metres and turn in degrees', () => {
    const mid = sampleAt(doc, 1).channels;
    expect(mid['root.forward']).toBeCloseTo(1, 9);
    expect(mid['root.side']).toBeCloseTo(0.5, 9);
    expect(mid['root.turn']).toBeCloseTo(45, 9);
  });

  it('holds channels a later step does not mention', () => {
    const end = sampleAt(doc, 3).channels;
    expect(end['root.forward']).toBeCloseTo(3, 9);
    expect(end['root.side']).toBeCloseTo(1, 9);
    expect(end['root.turn']).toBeCloseTo(90, 9);
  });

  it('applies a wrist per side like any sided group', () => {
    const d = parse(`mocode exercise "x"\nstep "a" 1s linear:\n  left.wrists: flex 60\n`);
    expect(sampleAt(d, 1).channels['wrists.flex.L']).toBeCloseTo(60, 9);
    expect(sampleAt(d, 1).channels['wrists.flex.R']).toBe(0);
  });
});

describe('per-side sampling', () => {
  const run = (body: string, t: number) =>
    sampleAt(parse(`mocode exercise "x"\nstep "a" 1s linear:\n${body}\n`), t).channels;

  it('a symmetric line drives both sides', () => {
    const c = run('  knees: flex 60', 1);
    expect(c['knees.flex.L']).toBeCloseTo(60, 9);
    expect(c['knees.flex.R']).toBeCloseTo(60, 9);
  });

  it('a left line drives only the left side', () => {
    const c = run('  left.knees: flex 60', 1);
    expect(c['knees.flex.L']).toBeCloseTo(60, 9);
    expect(c['knees.flex.R']).toBe(0);
  });

  it('a right line drives only the right side', () => {
    const c = run('  right.shoulders: abduct 90', 1);
    expect(c['shoulders.abduct.R']).toBeCloseTo(90, 9);
    expect(c['shoulders.abduct.L']).toBe(0);
  });

  it('interpolates a single side', () => {
    expect(run('  left.hips: flex 80', 0.5)['hips.flex.L']).toBeCloseTo(40, 9);
  });

  it('a later line wins over an earlier one', () => {
    const a = run('  knees: flex 50\n  left.knees: flex 20', 1);
    expect(a['knees.flex.L']).toBeCloseTo(20, 9);
    expect(a['knees.flex.R']).toBeCloseTo(50, 9);
    const b = run('  left.knees: flex 20\n  knees: flex 50', 1);
    expect(b['knees.flex.L']).toBeCloseTo(50, 9);
  });

  it('a later symmetric step resets both sides', () => {
    const doc = parse(`mocode exercise "x"
step "a" 1s linear:
  left.knees: flex 60
step "b" 1s linear:
  knees: flex 0
`);
    expect(sampleAt(doc, 1).channels['knees.flex.L']).toBeCloseTo(60, 9);
    expect(sampleAt(doc, 2).channels['knees.flex.L']).toBeCloseTo(0, 9);
    expect(sampleAt(doc, 2).channels['knees.flex.R']).toBeCloseTo(0, 9);
  });

  it('carries an untouched side forward across steps', () => {
    const doc = parse(`mocode exercise "x"
step "a" 1s linear:
  left.knees: flex 60
step "b" 1s linear:
  right.knees: flex 40
`);
    const end = sampleAt(doc, 2).channels;
    expect(end['knees.flex.L']).toBeCloseTo(60, 9);
    expect(end['knees.flex.R']).toBeCloseTo(40, 9);
  });
});
