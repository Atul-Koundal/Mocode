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

Version 0.3. Parser, sampler, rig, per-side channels, **Mr MO** (the low-poly
athlete), motion export to JSON, BVH and **GLB**, web component, VS Code extension and
eval harness are done and covered by the test suite plus the geometric invariants. The format is not yet stable — diagnostic codes are,
deliberately, so tools can rely on them. Inverse kinematics is the one thing not
built (see Limitations).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Playground at `localhost:5173`, editing the parser hot-reloads it |
| `npm run typecheck` | `tsc -b` across every package, plus the test sources |
| `npm test` | Vitest, run against `src` — no build step needed |
| `npm run coverage` | The same run with V8 coverage |
| `npm run eval` | Geometric invariants over every spec example, non-zero on failure |
| `npm run build` | Package declarations, the playground bundle, the VS Code extension bundle |
| `npm run clean` | Remove build output |

## Mr MO

Mr MO is the project's character: a minimal, flat-shaded low-poly athlete — 856
triangles, five materials — generated from the rig's own dimensions, so he cannot
drift from the skeleton. The playground shows him by default (a button switches to the
bare skeleton). `mocode-export --format glb` writes him and a clip into one `.glb`:

```
npx mocode-export spec/examples/squat.mocode --format glb -o squat.glb
```

The file passes the Khronos glTF validator and plays back correctly through Three.js.
It has **not yet been tried in Unity**; [`docs/unity.md`](docs/unity.md) is the
checklist.

## Using it

```
# one tag in any page
<mocode-player src="squat.mocode"></mocode-player>

# export a motion
npx mocode-export spec/examples/squat.mocode --format bvh -o squat.bvh
```

The playground deploys to GitHub Pages from `main` (`.github/workflows/pages.yml`).
Enable it once under Settings → Pages → Source: GitHub Actions.

## Packages

| Package | Role |
| --- | --- |
| [`packages/mocode-parser`](packages/mocode-parser) | Text → validated IR, plus `sampleAt()`. Zero dependencies. |
| [`packages/mocode-render`](packages/mocode-render) | Skeleton, forward kinematics, ground lock, viewer. |
| `packages/mocode-share` | Documents → URL-safe share tokens. No server, no storage. |
| [`packages/mocode-export`](packages/mocode-export) | Motion export to JSON, BVH and GLB (Mr MO + a clip), with a `mocode-export` CLI. |
| `packages/mocode-embed` | `<mocode-player>` web component. |
| `packages/vscode-mocode` | VS Code extension: highlighting, live diagnostics, completions. |
| `packages/mocode-eval` | Headless geometric checks with a CLI. Private. |
| `playground` | Vite app: editor, 3D viewport, diagnostics, timeline, export, embed demo. |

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
- **The BVH exporter is checked against the live skeleton.** A test evaluates the
  exported file with its own matrix maths — no Three.js — and asserts every End
  Site lands on the same point as the viewer's forward kinematics. Swapping the
  rotation order in that evaluator makes it fail.
- **Mr MO cannot sink into the floor.** A test poses him through five examples and
  asserts the lowest vertex of his mesh stays on `y = 0`; reverting ground lock to
  the old centreline-only version makes it fail on jumping jacks.
- **The GLB is checked three ways:** the Khronos validator (0 errors, 0 warnings), a
  playback through Three.js's `GLTFLoader` compared bone by bone against forward
  kinematics, and the floor test again on the skinned vertices read from the file.
- **The eval catches authoring bugs, not just engine bugs.** A "feet stay flat"
  invariant failed on the deadlift example at 17.0° until its ankle was fixed.
- **Tests run against `src`.** Vitest and Vite both alias the package names to
  source, so nothing is tested through a stale `dist`.

## Limitations

No inverse kinematics. Forward kinematics cannot decide whether a closing hip
angle raises the thigh or pitches the torso — the planted foot decides that, and
that needs IK. Author torso pitch with `spine` and `chest`; the deadlift example
is written that way. Also missing: wrists and fingers, weight shift, contact
anywhere but the soles, and step blending. See "What version 0.2 does not do" in
the spec.

## Safety

The range-of-motion values in this project are coarse reference figures chosen to
make the renderer produce plausible geometry. They are not clinical norms, they do
not account for any individual, and **nothing here is medical advice**. Do not use
mocode to judge whether a movement is safe for a particular person.

## Licence

Apache-2.0.
