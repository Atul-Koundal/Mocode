# mocode 0.2 — language specification

`mocode` is a line-oriented text format for describing human movement. A document
is a header, a sequence of steps, and an optional repeat count. It is meant to be
read by a person and rendered by a machine.

## Document shape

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

`#` starts a comment and runs to the end of the line, unless it falls inside a
double-quoted string. Blank lines are ignored. Indentation is cosmetic: a line
belongs to the step that most recently opened.

### Header lines

| Line | Meaning | Default |
| --- | --- | --- |
| `mocode <kind> "<title>"` | Document kind and title | required |
| `rig <name>` | Rig to pose | `humanoid` |
| `pose start = <name>` | Named starting pose | `standing` |
| `repeat <n>` | Play the whole step list `n` times | `1` |

### Step lines

```
step "<name>" <seconds>s [timing]:
```

The timing word is optional and defaults to `flow`. Duration must be greater
than zero.

Inside a step:

- `<group>: <action> <degrees>[, <action> <degrees>]` — a joint line
- `cue "<text>"` — an authoring note, carried through to the sampler
- `ground-lock: feet | none` — defaults to `none`

## Angles are absolute

A step states only the channels it changes. Everything else holds the value it
already had. Angles are absolute targets in degrees, never deltas. Playback
interpolates from the value held at the start of the step to the stated target
over the step's duration.

The start pose is neutral: every channel is zero.

## Joint groups and ranges

A plain group line (`knees: flex 90`) drives both sides symmetrically.

| Group | Channels | Ranges (degrees) |
| --- | --- | --- |
| spine | flex, rotate | -30…90, -45…45 |
| chest | flex, rotate | -20…40, -35…35 |
| neck | flex, rotate | -50…50, -70…70 |
| shoulders | flex, abduct | -60…180, -30…180 |
| elbows | flex | 0…150 |
| hips | flex, abduct | -25…130, -15…45 |
| knees | flex | 0…150 |
| ankles | dorsiflex | -45…30 |

`extend`, `adduct` and `plantarflex` are the negatives of `flex`, `abduct` and
`dorsiflex`. `hips: extend 10` and `hips: flex -10` are the same statement.

Out-of-range angles are **clamped and warned, never rejected**. `knees: flex 200`
becomes 150° with a warning naming the range. A typo must not blank the render.

## Per-side channels

Prefix a **sided** group with `left.` or `right.` to drive one side only:

```
step "Raise left" 1.4s flow:
  left.shoulders: abduct 150
  right.shoulders: abduct 0
```

Sided groups are `shoulders`, `elbows`, `hips`, `knees` and `ankles`. The midline
groups `spine`, `chest` and `neck` have no sides; `left.spine: flex 10` is a
`bad-side` error. Ranges, clamping and synonyms are identical to the symmetric
form.

Rules:

- A per-side value is an absolute target for that side, like any other angle.
- A plain line sets **both** sides. Within a step, a later line wins over an
  earlier one, so `knees: flex 50` followed by `left.knees: flex 20` leaves the
  right knee at 50 and the left at 20 — and the reverse order leaves both at 50.
- A side you do not mention holds its value, across steps too.
- `left.knees` and `right.knees` in one step are different channels and do not
  trigger `duplicate-channel`; two `left.knees` lines do.

In the sampler output a per-side channel appears as `knees.flex.L` / `knees.flex.R`
alongside the symmetric `knees.flex`.

## Timing curves

| Curve | Shape | Use |
| --- | --- | --- |
| `settle` | decelerate in | arriving at a position under control |
| `drive` | accelerate out | pushing out of a position |
| `flow` | ease both ends (default) | ordinary transitions |
| `snap` | arrive fast, then hold | explosive movement |
| `linear` | constant rate | tests and machine reading |

Every curve maps `[0,1] → [0,1]` monotonically, so an eased value always stays
between its two endpoints.

## Diagnostics

The parser never throws. Every unreadable line becomes a diagnostic carrying a
1-based line, a 1-based column, a severity, and a **stable code**. Tools and
tests match on the code, never on the message text.

| Code | Severity | Meaning |
| --- | --- | --- |
| `missing-header` | error | No `mocode <kind> "<title>"` line |
| `bad-header` | error | A header, cue or rig line is malformed |
| `no-steps` | error | The document contains no steps |
| `unknown-directive` | error | A line that is not a header, step or joint line |
| `outside-step` | error | A joint line, cue or ground-lock before any step |
| `bad-step` | error | Malformed `step` line |
| `bad-duration` | error | Missing, non-numeric or non-positive duration |
| `unknown-timing` | error | Unrecognised timing curve (with a hint) |
| `unknown-group` | error | Unrecognised joint group (with a hint) |
| `unknown-action` | error | Unrecognised action, or one this group lacks (with a hint) |
| `missing-value` | error | An action with no angle |
| `bad-number` | error | The angle is not a number |
| `out-of-range` | **warning** | Angle clamped into the joint's range |
| `duplicate-channel` | **warning** | The same channel set twice in one step |
| `bad-side` | error | `left.` / `right.` on a midline group (`spine`, `chest`, `neck`) |
| `bad-ground-lock` | error | `ground-lock` is not `feet` or `none` |
| `bad-repeat` | error | Repeat count missing or less than 1 |
| `unterminated-string` | error | Odd number of quotes on a line |
| `internal-error` | error | A parser fault, reported rather than thrown |

Unknown groups and actions carry a Levenshtein "did you mean" hint.

## Kinematics

The humanoid rig is roughly 1.75 m to the crown, right-handed, Y-up, and faces
`+Z`. `+X` is the figure's left. Three.js parenting supplies forward kinematics.

**Sign convention.** Bones pointing UP the Y axis (spine, chest, neck) pitch
forward on a POSITIVE X rotation; bones hanging DOWN (limbs) pitch forward on a
NEGATIVE one. Knee flexion is the exception — positive, swinging the shin
backward. Abduction is Z, mirrored between left and right.

**Ground lock.** After posing, the renderer finds the lowest sole contact — the four
corners of each sole — and translates the whole root so it rests at floor level. It is a translation, not a solver: it
only moves Y.

## Authoring with forward kinematics: compensate the joints you do not drive

There is no inverse kinematics, so every joint is relative to its parent and nothing
holds a world position for you. Two compensations matter in practice, and the eval
harness checks the first:

- **Keep planted feet flat.** Foot pitch is the knee angle minus the hip angle minus
  the dorsiflexion. A squat with `hips: flex 80`, `knees: flex 92` needs
  `ankles: dorsiflex 12`; a deadlift with `knees: flex 25` and no hip flexion needs
  `ankles: dorsiflex 25`. Otherwise the figure stands on its toes or heels.
- **Arms hang off the chest.** Pitching the torso swings the arms backward with it, so
  to hold them vertical the shoulders must flex by the same amount
  (`spine: flex 45` + `chest: flex 25` → `shoulders: flex 70`).

## What version 0.2 does not do

**No inverse kinematics.** Forward kinematics cannot decide whether a closing hip
angle raises the thigh or pitches the torso. In a real lift the planted foot
decides that, and deciding it requires IK. So in 0.1, `hips: flex` always swings
the thigh forward relative to the pelvis; it never pitches the torso.

Author torso pitch with `spine` and `chest` instead. `spec/examples/deadlift.mocode`
is written that way, with a comment saying why. Everything else follows from this:
ground lock can restore floor contact vertically, but it cannot re-root the figure
over a planted foot.

Also absent: wrists, fingers, weight shift (a marching figure keeps its pelvis
still and simply plants the lower foot), contact other than the soles,
translation of the root by the author, and blending between overlapping steps.

## Export

Motion is exported from the same sampler and forward kinematics the viewer uses.

- **JSON** (`format: "mocode-motion"`): a joint list, then per-frame root
  translation in metres and Euler XYZ rotations in degrees.
- **GLB** (glTF 2.0 binary): Mr MO's skinned mesh, his skeleton and one animation, in
  metres, right-handed, Y-up, +Z forward. One cycle by default; `--expand-repeat` for
  every repeat. Bone names replace `.` with `_`. See `docs/unity.md`.
- **BVH**: a `ROOT`/`JOINT` hierarchy with offsets in centimetres, `Xrotation
  Yrotation Zrotation` channels (the listed order is the multiplication order, which
  matches the rig's Euler XYZ), and the ground-locked root translation in the first
  three channels. Leaf bones become `End Site` blocks.

```
npx mocode-export spec/examples/squat.mocode --format bvh --fps 30 -o squat.bvh
```

## Safety note

The range-of-motion figures above are coarse reference values chosen so the
renderer produces plausible geometry. They are not clinical norms, they do not
vary by person, and nothing here is medical advice.
