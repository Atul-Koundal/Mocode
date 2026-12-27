#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { max, maxReturnError, min, trace, type Trace } from './checks.js';

interface Check {
  readonly label: string;
  readonly run: (t: Trace) => { ok: boolean; detail: string };
}

const STANDING_PELVIS = 0.95;
const EPS = 1e-6;

const grounded: Check = {
  label: 'both soles rest on the floor throughout',
  run: (t) => {
    const worst = max(t.soleY.map(Math.abs));
    return { ok: worst < EPS, detail: `worst |sole y| = ${worst.toExponential(2)} m` };
  }
};

const returnsHome: Check = {
  label: 'the movement ends where it started',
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

function pelvisDrops(fraction: number): Check {
  return {
    label: `pelvis drops below ${Math.round(fraction * 100)}% of standing height`,
    run: (t) => {
      const lowest = min(t.pelvisY);
      return {
        ok: lowest < fraction * STANDING_PELVIS,
        detail: `lowest pelvis = ${lowest.toFixed(3)} m (standing ${STANDING_PELVIS} m)`
      };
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

const SUITE: { file: string; checks: Check[] }[] = [
  { file: 'squat.mocode', checks: [noErrors, grounded, feetFlat(3), pelvisDrops(0.75), kneeTravelUnder(0.12), returnsHome] },
  { file: 'deadlift.mocode', checks: [noErrors, grounded, feetFlat(3), torsoPitchAbove(45), returnsHome] },
  { file: 'lateral-raise.mocode', checks: [noErrors, grounded, feetFlat(3), handsAbove(0.95), returnsHome] },
  { file: 'jumping-jacks.mocode', checks: [noErrors, grounded, feetFlat(3), handsAbove(1.6), returnsHome] },
  {
    file: 'single-arm-raise.mocode',
    checks: [
      noErrors,
      grounded,
      feetFlat(3),
      alternates((t) => [t.handLY, t.handRY], 'one hand above 1.6 m while the other stays below 0.9 m, on both sides', 1.6, 0.9),
      returnsHome
    ]
  },
  {
    file: 'march-in-place.mocode',
    checks: [
      noErrors,
      grounded,
      feetFlat(3),
      alternates((t) => [t.kneeLY, t.kneeRY], 'one knee above 0.7 m while the other stays below 0.55 m, on both sides', 0.7, 0.55),
      returnsHome
    ]
  }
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
