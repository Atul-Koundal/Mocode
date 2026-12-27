#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { correlation, max, maxReturnError, mean, min, trace, type Trace } from './checks.js';

interface Check {
  readonly label: string;
  readonly run: (t: Trace) => { ok: boolean; detail: string };
}

const STANDING_PELVIS = 0.95;
const EPS = 1e-6;
const f2 = (v: number): string => v.toFixed(2);

// ------------------------------------------------------------------ universal

const grounded: Check = {
  label: 'both soles rest on the floor throughout',
  run: (t) => {
    const worst = max(t.soleY.map(Math.abs));
    return { ok: worst < EPS, detail: `worst |sole y| = ${worst.toExponential(2)} m` };
  }
};

const poseRepeats: Check = {
  label: 'the pose repeats: it ends where it started, relative to the root',
  run: (t) => {
    const worst = maxReturnError(t);
    return { ok: worst < 1e-9, detail: `worst drift = ${worst.toExponential(2)} m` };
  }
};

const noErrors: Check = {
  label: 'parses without error diagnostics',
  run: (t) => ({ ok: t.diagnosticErrors === 0, detail: `${t.diagnosticErrors} error(s)` })
};

/**
 * A planted foot should stay flat. Foot pitch is the knee angle minus the hip
 * angle minus the dorsiflexion, so an author who bends the knees without the
 * matching ankle leaves the figure standing on its toes or heels.
 */
function feetFlat(maxDeg: number): Check {
  return {
    label: `feet stay flat: sole pitch under ${maxDeg}°`,
    run: (t) => {
      const worst = max(t.footPitchDeg);
      return { ok: worst < maxDeg, detail: `worst sole pitch = ${worst.toFixed(1)}°` };
    }
  };
}

/** The foot the figure stands on stays flat; the other may swing. */
function plantedFootFlat(maxDeg: number): Check {
  return {
    label: `the planted foot stays flat: sole pitch under ${maxDeg}°`,
    run: (t) => {
      const worst = max(t.plantedPitchDeg);
      return { ok: worst < maxDeg, detail: `worst planted-foot pitch = ${worst.toFixed(1)}°` };
    }
  };
}

/**
 * Foot skating: the ground speed of a sole contact that is on the floor and
 * vertically still. A foot that is leaving or landing is moving, not skating.
 */
function noSkate(meanMax: number, peakMax: number): Check {
  return {
    label: `planted feet do not skate: mean under ${meanMax} m/s, peak under ${peakMax} m/s`,
    run: (t) => {
      const m = mean(t.skate);
      const p = max(t.skate);
      return { ok: m < meanMax && p < peakMax, detail: `mean ${m.toFixed(3)} m/s, peak ${p.toFixed(3)} m/s` };
    }
  };
}

// ------------------------------------------------------------ per-movement

function pelvisDrops(fraction: number): Check {
  return {
    label: `pelvis drops below ${Math.round(fraction * 100)}% of standing height`,
    run: (t) => {
      const lowest = min(t.pelvisY);
      return { ok: lowest < fraction * STANDING_PELVIS, detail: `lowest pelvis = ${lowest.toFixed(3)} m (standing ${STANDING_PELVIS} m)` };
    }
  };
}

function torsoPitchAbove(deg: number): Check {
  return {
    label: `torso pitches past ${deg}°`,
    run: (t) => {
      const peak = max(t.torsoPitchDeg);
      return { ok: peak > deg, detail: `peak pitch = ${peak.toFixed(1)}°` };
    }
  };
}

function torsoPitchUnder(deg: number): Check {
  return {
    label: `torso stays within ${deg}° of upright`,
    run: (t) => {
      const peak = max(t.torsoPitchDeg);
      return { ok: peak < deg, detail: `peak pitch = ${peak.toFixed(1)}°` };
    }
  };
}

function kneeTravelUnder(metres: number): Check {
  return {
    label: `knee travel stays under ${Math.round(metres * 100)} cm`,
    run: (t) => {
      const peak = max(t.kneeTravel);
      return { ok: peak < metres, detail: `peak travel = ${(peak * 100).toFixed(1)} cm` };
    }
  };
}

function handsAbove(metres: number): Check {
  return {
    label: `hands reach above ${metres} m`,
    run: (t) => {
      const peak = max(t.handY);
      return { ok: peak > metres, detail: `peak hand height = ${peak.toFixed(3)} m` };
    }
  };
}

/** Left and right take turns: each side must peak while the other is low, and both orders must occur. */
function alternates(series: (t: Trace) => [number[], number[]], label: string, peak: number, rest: number): Check {
  return {
    label,
    run: (t) => {
      const [a, b] = series(t);
      let leftOnly = false;
      let rightOnly = false;
      for (let i = 0; i < a.length; i++) {
        const l = a[i] ?? 0;
        const r = b[i] ?? 0;
        if (l > peak && r < rest) leftOnly = true;
        if (r > peak && l < rest) rightOnly = true;
      }
      return { ok: leftOnly && rightOnly, detail: `left-only=${leftOnly}, right-only=${rightOnly}` };
    }
  };
}

/** A bone's coordinate in the pelvis's frame (so root travel does not count): 'x' | 'y' | 'z'. */
const rel = (t: Trace, bone: string, axis: 'x' | 'y' | 'z'): number[] =>
  t.pos(bone).map((p, i) => p[axis] - (axis === 'y' ? 0 : t.pos('pelvis')[i]![axis]));

function travels(minM: number, maxM: number): Check {
  return {
    label: `the root travels ${minM}–${maxM} m`,
    run: (t) => {
      const d = t.rootPos[t.rootPos.length - 1]!.distanceTo(t.rootPos[0]!);
      return { ok: d >= minM && d <= maxM, detail: `travels ${d.toFixed(3)} m in ${t.duration.toFixed(2)} s (${(d / t.duration).toFixed(2)} m/s)` };
    }
  };
}

function bobBetween(minM: number, maxM: number): Check {
  return {
    label: `the pelvis bobs ${Math.round(minM * 100)}–${Math.round(maxM * 100)} cm`,
    run: (t) => {
      const span = max(t.pelvisY) - min(t.pelvisY);
      return { ok: span >= minM && span <= maxM, detail: `bob = ${(span * 100).toFixed(1)} cm` };
    }
  };
}

function pelvisSmooth(maxPerFrame: number): Check {
  return {
    label: `the pelvis never jumps: under ${maxPerFrame * 100} cm per frame at 60 Hz`,
    run: (t) => {
      let worst = 0;
      for (let i = 1; i < t.pelvisY.length; i++) worst = Math.max(worst, Math.abs(t.pelvisY[i]! - t.pelvisY[i - 1]!));
      return { ok: worst < maxPerFrame, detail: `worst step = ${(worst * 100).toFixed(2)} cm` };
    }
  };
}

const armsOpposeLegs: Check = {
  label: 'each arm swings against the leg on its own side (correlation below -0.6)',
  run: (t) => {
    const l = correlation(rel(t, 'handTip.L', 'z'), rel(t, 'ankle.L', 'z'));
    const r = correlation(rel(t, 'handTip.R', 'z'), rel(t, 'ankle.R', 'z'));
    return { ok: l < -0.6 && r < -0.6, detail: `left ${f2(l)}, right ${f2(r)}` };
  }
};

const legsAlternate: Check = {
  label: 'the legs alternate: left and right ankles swing in anti-phase (correlation below -0.8)',
  run: (t) => {
    const c = correlation(rel(t, 'ankle.L', 'z'), rel(t, 'ankle.R', 'z'));
    return { ok: c < -0.8, detail: `correlation ${f2(c)}` };
  }
};

function handsReachForward(minM: number): Check {
  return alternates(
    (t) => [rel(t, 'handTip.L', 'z'), rel(t, 'handTip.R', 'z')],
    `each hand reaches ${minM} m in front of the pelvis while the other stays back`,
    minM,
    0.45
  );
}

function footRises(side: 'L' | 'R', minM: number): Check {
  return {
    label: `the ${side === 'R' ? 'right' : 'left'} foot rises above ${minM} m`,
    run: (t) => {
      const peak = max(t.pos(`ankle.${side}`).map((p) => p.y));
      return { ok: peak > minM, detail: `peak ankle height = ${peak.toFixed(3)} m` };
    }
  };
}

const handsReachFloor: Check = {
  label: 'both hands come down to the floor (under 0.35 m)',
  run: (t) => {
    const lowest = min(t.handLY.map((l, i) => Math.max(l, t.handRY[i]!)));
    return { ok: lowest < 0.35, detail: `lowest both-hands height = ${lowest.toFixed(3)} m` };
  }
};

const endsCarrying: Check = {
  label: 'it ends carrying: both hands 0.9–1.5 m high and in front of the chest',
  run: (t) => {
    const i = t.times.length - 1;
    const ys = [t.handLY[i]!, t.handRY[i]!];
    const zs = [rel(t, 'handTip.L', 'z')[i]!, rel(t, 'handTip.R', 'z')[i]!];
    const ok = ys.every((y) => y > 0.9 && y < 1.5) && zs.every((z) => z > 0.2);
    return { ok, detail: `hands y ${ys.map(f2).join(', ')} m, forward ${zs.map(f2).join(', ')} m` };
  }
};

const holdsGuard: Check = {
  label: 'both hands are held at face height (1.45–1.85 m), in front of the head',
  run: (t) => {
    const lz = rel(t, 'handTip.L', 'z');
    const rz = rel(t, 'handTip.R', 'z');
    let best = 0;
    for (let i = 0; i < t.times.length; i++) {
      const ok = [t.handLY[i]!, t.handRY[i]!].every((y) => y > 1.45 && y < 1.85) && lz[i]! > 0.1 && rz[i]! > 0.1;
      if (ok) best++;
    }
    return { ok: best > 20, detail: `${best} of ${t.times.length} frames in guard` };
  }
};

const throwArc: Check = {
  label: 'the throwing hand cocks back (behind the pelvis), then goes forward and over the head',
  run: (t) => {
    const z = rel(t, 'handTip.R', 'z');
    const y = t.handRY;
    const back = min(z);
    const fwd = max(z);
    const top = max(y);
    return { ok: back < -0.05 && fwd > 0.4 && top > 1.8, detail: `back ${f2(back)} m, forward ${f2(fwd)} m, peak ${f2(top)} m` };
  }
};

const waves: Check = {
  label: 'the hand is raised above the head and sweeps side to side (0.2 m or more)',
  run: (t) => {
    const high = t.pos('handTip.R').map((p, i) => ({ p, i })).filter(({ p }) => p.y > 1.7);
    const xs = high.map(({ p }) => p.x);
    const span = xs.length === 0 ? 0 : max(xs) - min(xs);
    return { ok: high.length > 10 && span >= 0.2, detail: `${high.length} frames above 1.7 m, sweep ${span.toFixed(3)} m` };
  }
};

function headMoves(yawDeg: number, pitchDeg: number): Check {
  return {
    label: `the head turns through ${yawDeg}° and nods through ${pitchDeg}°`,
    run: (t) => {
      const yaw = max(t.headYawDeg) - min(t.headYawDeg);
      const pitch = max(t.headPitchDeg) - min(t.headPitchDeg);
      return { ok: yaw >= yawDeg && pitch >= pitchDeg, detail: `yaw ${yaw.toFixed(0)}°, pitch ${pitch.toFixed(0)}°` };
    }
  };
}

function onlyTheNeckMoves(): Check {
  return {
    label: 'only the head moves: the pelvis and hands stay put (under 1 cm)',
    run: (t) => {
      const drift = Math.max(
        ...['pelvis', 'handTip.L', 'handTip.R', 'knee.L', 'toe.R'].map((n) => max(t.pos(n).map((p) => p.distanceTo(t.pos(n)[0]!))))
      );
      return { ok: drift < 0.01, detail: `largest drift = ${(drift * 100).toFixed(2)} cm` };
    }
  };
}

function breathesAlittle(minM: number, maxM: number): Check {
  return {
    label: `it breathes but stays put: the crown moves ${minM * 100}–${maxM * 100} cm`,
    run: (t) => {
      const crown = t.pos('crown');
      const d = max(crown.map((p) => p.distanceTo(crown[0]!)));
      return { ok: d >= minM && d <= maxM, detail: `crown travel = ${(d * 100).toFixed(2)} cm` };
    }
  };
}

// ------------------------------------------------------------------ the suite

const PLANTED = noSkate(0.01, 0.05); // fully planted clips: the feet do not move at all

const SUITE: { file: string; checks: Check[] }[] = [
  { file: 'squat.mocode', checks: [noErrors, grounded, feetFlat(3), pelvisDrops(0.75), kneeTravelUnder(0.12), PLANTED, poseRepeats] },
  { file: 'deadlift.mocode', checks: [noErrors, grounded, feetFlat(3), torsoPitchAbove(45), PLANTED, poseRepeats] },
  { file: 'lateral-raise.mocode', checks: [noErrors, grounded, feetFlat(3), handsAbove(0.95), poseRepeats] },
  { file: 'jumping-jacks.mocode', checks: [noErrors, grounded, handsAbove(1.6), poseRepeats] },
  {
    file: 'single-arm-raise.mocode',
    checks: [
      noErrors,
      grounded,
      feetFlat(3),
      alternates((t) => [t.handLY, t.handRY], 'one hand above 1.6 m while the other stays below 0.9 m, on both sides', 1.6, 0.9),
      poseRepeats
    ]
  },
  {
    file: 'march-in-place.mocode',
    checks: [
      noErrors,
      grounded,
      alternates((t) => [t.kneeLY, t.kneeRY], 'one knee above 0.7 m while the other stays below 0.55 m, on both sides', 0.7, 0.55),
      noSkate(0.02, 0.3),
      poseRepeats
    ]
  },
  {
    file: 'walk-cycle.mocode',
    checks: [
      noErrors,
      grounded,
      travels(1.2, 1.7),
      bobBetween(0.015, 0.06),
      pelvisSmooth(0.01),
      armsOpposeLegs,
      legsAlternate,
      noSkate(0.08, 0.8),
      poseRepeats
    ]
  },
  { file: 'idle-breathe.mocode', checks: [noErrors, grounded, feetFlat(3), breathesAlittle(0.002, 0.03), PLANTED, poseRepeats] },
  {
    file: 'punch-jab-cross.mocode',
    checks: [noErrors, grounded, feetFlat(3), handsReachForward(0.6), PLANTED, poseRepeats]
  },
  {
    file: 'front-kick.mocode',
    checks: [noErrors, grounded, plantedFootFlat(3), footRises('R', 0.8), torsoPitchUnder(20), noSkate(0.02, 0.3), poseRepeats]
  },
  { file: 'block-guard.mocode', checks: [noErrors, grounded, feetFlat(3), holdsGuard, PLANTED, poseRepeats] },
  { file: 'pick-up.mocode', checks: [noErrors, grounded, feetFlat(3), pelvisDrops(0.45), handsReachFloor, endsCarrying, PLANTED] },
  { file: 'throw-overhand.mocode', checks: [noErrors, grounded, feetFlat(3), throwArc, PLANTED, poseRepeats] },
  { file: 'wave.mocode', checks: [noErrors, grounded, feetFlat(3), waves, poseRepeats] },
  { file: 'cheer.mocode', checks: [noErrors, grounded, feetFlat(3), handsAbove(1.95), PLANTED, poseRepeats] },
  { file: 'nod-shake.mocode', checks: [noErrors, grounded, feetFlat(3), headMoves(60, 18), onlyTheNeckMoves(), poseRepeats] }
];

function main(): number {
  const here = dirname(fileURLToPath(import.meta.url));
  const examples = resolve(here, '../../../spec/examples');
  let failures = 0;
  let total = 0;

  for (const entry of SUITE) {
    const source = readFileSync(resolve(examples, entry.file), 'utf8');
    const t = trace(source);
    console.log(`\n${entry.file}  (${t.duration.toFixed(1)}s, ${t.times.length} samples @ 60 Hz)`);
    for (const check of entry.checks) {
      total++;
      const { ok, detail } = check.run(t);
      if (!ok) failures++;
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${check.label} — ${detail}`);
    }
  }

  console.log(`\n${total - failures}/${total} geometric invariants held.`);
  return failures === 0 ? 0 : 1;
}

process.exit(main());
