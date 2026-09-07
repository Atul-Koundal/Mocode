# mocode

A text format for describing human movement, a parser that validates it against
joint ranges, and a Three.js renderer that animates it.

```
mocode exercise "Body-weight squat"
rig humanoid
pose start = standing

step "Descend" 1.6s settle:
  spine: flex 20
  hips: flex 80
  knees: flex 92
  ankles: dorsiflex 12
  ground-lock: feet
  cue "Sit the hips back, keep the chest tall"

step "Drive up" 1.2s drive:
  spine: flex 0
  hips: flex 0
  knees: flex 0
  ankles: dorsiflex 0

repeat 8
```

Angles are absolute targets, not deltas: a step states only the channels it
changes, and everything else holds its value. The full language is in
[`spec/SPEC.md`](spec/SPEC.md).

## Status

Version 0.1. The parser, sampler, rig and eval harness are complete and covered
by 125 tests; the playground is a working editor and viewport. The format is not
yet stable — diagnostic codes are, deliberately, so tools can rely on them.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Playground at `localhost:5173`, editing the parser hot-reloads it |
| `npm run typecheck` | `tsc -b` across every package, plus the test sources |
| `npm test` | Vitest, run against `src` — no build step needed |
| `npm run coverage` | The same run with V8 coverage |
| `npm run eval` | Geometric invariants over every spec example, non-zero on failure |
| `npm run build` | Package declarations plus the playground bundle |
| `npm run clean` | Remove build output |

## Packages

| Package | Role |
| --- | --- |
| [`packages/mocode-parser`](packages/mocode-parser) | Text → validated IR, plus `sampleAt()`. Zero dependencies. |
| [`packages/mocode-render`](packages/mocode-render) | Skeleton, forward kinematics, ground lock, viewer. |
| `packages/mocode-share` | Documents → URL-safe share tokens. No server, no storage. |
| `packages/mocode-eval` | Headless geometric checks with a CLI. Private. |
| `playground` | Vite app: editor, 3D viewport, diagnostics, timeline. |

The dependency arrow points one way. `mocode-render` imports `mocode-parser`,
never the reverse. The parser has no Three.js, no DOM, and no dependencies at
all — it is plain TypeScript over strings and numbers.

## How it stays honest

A movement format is easy to fake. Text goes in, a figure moves, and it looks
about right. These are the things that stop "about right" from being the standard:

- **The parser never throws.** Every unreadable line becomes a diagnostic with a
  line, a column and a stable code. Tests match codes, not prose.
- **Bad angles are clamped, not rejected.** `knees: flex 200` renders at 150° with
  a warning. A typo in one channel must not blank the whole render.
- **Anatomical direction tests.** A separate test block asserts which *way* each
  joint bends: spine flex pitches the chest forward, extension pitches it back,
  abduction moves each arm away from the midline, knee flexion swings the shin
  backward. An inverted axis passes every other test in the suite; it does not
  pass these.
- **Symmetry tests.** With no asymmetric channel set, left and right must mirror
  to 1e-9. This catches typos in the bone table that nothing else would.
- **The eval harness.** `npm run eval` samples every example at 60 Hz through
  forward kinematics and asserts geometry on the resulting skeleton: soles on the
  floor to 1e-6 throughout, pelvis below 75% of standing height at the bottom of
  a squat, torso past 45° in the deadlift, knee travel under 12 cm, hands above
  1.6 m in a jumping jack, and every movement ending exactly where it started.
- **Tests run against `src`.** Vitest and Vite both alias the package names to
  source, so nothing is tested through a stale `dist`.

## Limitations

No inverse kinematics. Forward kinematics cannot decide whether a closing hip
angle raises the thigh or pitches the torso — the planted foot decides that, and
that needs IK. Author torso pitch with `spine` and `chest`; the deadlift example
is written that way. Also missing in 0.1: per-side channels, wrists and fingers,
weight shift, contact anywhere but the soles, and step blending. See
"What version 0.1 does not do" in the spec.

## Safety

The range-of-motion values in this project are coarse reference figures chosen to
make the renderer produce plausible geometry. They are not clinical norms, they do
not account for any individual, and **nothing here is medical advice**. Do not use
mocode to judge whether a movement is safe for a particular person.

## Licence

Apache-2.0.