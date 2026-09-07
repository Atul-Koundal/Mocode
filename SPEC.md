# mocode 0.1 — language specification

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

Groups drive both sides symmetrically. There is no per-side control in 0.1.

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

**Ground lock.** After posing, the renderer finds the lowest sole and translates
the whole root so it rests at floor level. It is a translation, not a solver: it
only moves Y.

## What version 0.1 does not do

**No inverse kinematics.** Forward kinematics cannot decide whether a closing hip
angle raises the thigh or pitches the torso. In a real lift the planted foot
decides that, and deciding it requires IK. So in 0.1, `hips: flex` always swings
the thigh forward relative to the pelvis; it never pitches the torso.

Author torso pitch with `spine` and `chest` instead. `spec/examples/deadlift.mocode`
is written that way, with a comment saying why. Everything else follows from this:
ground lock can restore floor contact vertically, but it cannot re-root the figure
over a planted foot.

Also absent in 0.1: per-side channels, wrists, fingers, weight shift, contact
other than the soles, translation of the root by the author, and blending between
overlapping steps.

## Safety note

The range-of-motion figures above are coarse reference values chosen so the
renderer produces plausible geometry. They are not clinical norms, they do not
vary by person, and nothing here is medical advice.