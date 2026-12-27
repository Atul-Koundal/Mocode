# mocode 0.3 — language specification

`mocode` is a line-oriented text format for describing human movement. A document
is a header, a sequence of steps, and an optional repeat count. It is meant to be
read by a person and rendered by a machine.

**Stability.** This is a 0.x language: the syntax may still change. What is already a
contract is the list of diagnostic codes below (tools match on them), the joint table,
and the JSON schema in [`motion.schema.json`](motion.schema.json). See
[`../docs/versioning.md`](../docs/versioning.md).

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
  ground-lock: pin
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

The timing word is optional and defaults to `flow`. The duration is zero or more
seconds. A **zero-length step sets its pose instantly**: it adds no time, and the next
step starts from it. Use one at the top of a clip that should open on a pose other
than neutral (a walk cycle opens on its contact pose, so frame zero is already mid-
stride), and at the top of a loop whose rest pose is not standing.

Inside a step:

- `<group>: <action> <value>[, <action> <value>]` — a joint line
- `cue "<text>"` — an authoring note, carried through to the sampler
- `ground-lock: feet | pin | none` — defaults to `none`

## Values are absolute

A step states only the channels it changes. Everything else holds the value it
already had. Values are absolute targets, never deltas. Playback interpolates from
the value held at the start of the step to the stated target over the step's duration.

The start pose is neutral: every channel is zero.

## Joint groups and ranges

A plain group line (`knees: flex 92`) drives both sides symmetrically. Joint channels
are degrees; the root's `forward` and `side` are metres, and its `turn` is degrees.

| Group | Channels | Ranges |
| --- | --- | --- |
| spine | flex, rotate | -30…90, -45…45 |
| chest | flex, rotate | -20…40, -35…35 |
| neck | flex, rotate | -50…50, -70…70 |
| shoulders | flex, abduct | -60…180, -30…180 |
| elbows | flex | 0…150 |
| wrists | flex, abduct | -70…80, -20…30 |
| hips | flex, abduct | -25…130, -15…45 |
| knees | flex | 0…150 |
| ankles | dorsiflex | -45…30 |
| root | forward, side, turn | -50…50, -50…50, -720…720 |

Actions are the channel names, plus these synonyms: `extend`, `adduct` and
`plantarflex` are the negatives of `flex`, `abduct` and `dorsiflex`; `backward` is the
negative of `forward`; and on the root `left` and `right` are the positive and negative
of `side`. `hips: extend 10` and `hips: flex -10` are the same statement.

Out-of-range values are **clamped and warned, never rejected**. `knees: flex 200`
becomes 150° with a warning naming the range and its unit. A typo must not blank the
render.

## Per-side channels

Prefix a **sided** group with `left.` or `right.` to drive one side only:

```
step "Raise left" 1.4s flow:
  left.shoulders: abduct 150
  right.shoulders: abduct 0
```

Sided groups are `shoulders`, `elbows`, `wrists`, `hips`, `knees` and `ankles`. The
midline groups `spine`, `chest`, `neck` and `root` have no sides; `left.spine: flex 10`
is a `bad-side` error. Ranges, clamping and synonyms are identical to the symmetric
form.

Rules:

- A per-side value is an absolute target for that side, like any other value.
- A plain line sets **both** sides. Within a step, a later line wins over an
  earlier one, so `knees: flex 50` followed by `left.knees: flex 20` leaves the
  right knee at 50 and the left at 20 — and the reverse order leaves both at 50.
- A side you do not mention holds its value, across steps too.
- `left.knees` and `right.knees` in one step are different channels and do not
  trigger `duplicate-channel`; two `left.knees` lines do.

In the sampler output a per-side channel appears as `knees.flex.L` / `knees.flex.R`
alongside the symmetric `knees.flex`.

## Root travel

The `root` group moves and turns the whole figure, in world axes:

```
step "Stride" 0.5s linear:
  root: forward 0.7, left 0.1, turn 15
```

`forward` is +Z, `left` is +X (the figure's left when it is not turned), and `turn`
is yaw about +Y: a positive turn swings the figure to its left. Values are absolute,
like every other channel: `root: forward 1.4` means 1.4 m from where the clip started.

**A clip that travels is one cycle.** Because the target is absolute, `repeat` would
send the root back to zero at the start of each repeat. Author a travelling clip
without `repeat`, make its last pose match its first, and let the engine accumulate
the motion (root motion), or play it in place at the speed the clip implies.

## Timing curves

| Curve | Shape | Use |
| --- | --- | --- |
| `settle` | decelerate in | arriving at a position under control |
| `drive` | accelerate out | pushing out of a position |
| `flow` | ease both ends (default) | ordinary transitions |
| `snap` | arrive fast, then hold | explosive movement |
| `linear` | constant rate | tests, machine reading, and gait |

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
| `bad-duration` | error | Missing, non-numeric or negative duration |
| `unknown-timing` | error | Unrecognised timing curve (with a hint) |
| `unknown-group` | error | Unrecognised joint group (with a hint) |
| `unknown-action` | error | Unrecognised action, or one this group lacks (with a hint) |
| `missing-value` | error | An action with no value |
| `bad-number` | error | The value is not a number |
| `out-of-range` | **warning** | Value clamped into the channel's range |
| `duplicate-channel` | **warning** | The same channel set twice in one step |
| `bad-side` | error | `left.` / `right.` on a midline group (`spine`, `chest`, `neck`, `root`) |
| `bad-ground-lock` | error | `ground-lock` is not `feet`, `pin` or `none` |
| `bad-repeat` | error | Repeat count missing or less than 1 |
| `unterminated-string` | error | Odd number of quotes on a line |
| `internal-error` | error | A parser fault, reported rather than thrown |

Unknown groups and actions carry a Levenshtein "did you mean" hint.

## Kinematics

The humanoid rig is roughly 1.75 m to the crown, right-handed, Y-up, and faces
`+Z`. `+X` is the figure's left. Three.js parenting supplies forward kinematics.

**Sign convention.** Bones pointing UP the Y axis (spine, chest, neck) pitch
forward on a POSITIVE X rotation; bones hanging DOWN (limbs, hands) pitch forward on a
NEGATIVE one. Knee flexion is the exception — positive, swinging the shin
backward. Abduction is Z, mirrored between left and right. The root yaws about Y.

**Ground lock.** After posing, the renderer finds the lowest sole contact — the four
corners of each sole — and translates the whole root vertically so it rests at floor
level. It is a translation, not a solver.

- `feet` rests the lowest sole on the floor and nothing more.
- `pin` also translates the root horizontally so the **planted foot stays where it
  stood** (plus any root travel and turn the author set). Without it, a squat slides
  the feet forward across the floor, because the pelvis stays over the origin. Feet
  blend by height, so lifting one never makes the figure jump. Use `pin` for clips whose
  feet stay put; not for jumping jacks (the feet move on purpose) or a walk (the root
  travels).
- `none` leaves the figure where kinematics put it.

## Authoring with forward kinematics

There is no inverse kinematics, so every joint is relative to its parent and nothing
holds a world position for you. These compensations are the author's job; the eval
harness checks the first, and the example library shows each.

- **Keep planted feet flat.** Foot pitch is the knee angle minus the hip angle minus
  the dorsiflexion. A squat with `hips: flex 80`, `knees: flex 92` needs
  `ankles: dorsiflex 12`; a deadlift with `knees: flex 25` and no hip flexion needs
  `ankles: dorsiflex 25`. Otherwise the figure stands on its toes or heels.
- **Arms hang off the chest.** Pitching the torso swings the arms backward with it, so
  to hold them vertical the shoulders must flex by the same amount
  (`spine: flex 45` + `chest: flex 25` → `shoulders: flex 70`).
- **The head rides the pitch too.** Extend the neck to keep the eyes forward.
- **Land a foot straight down.** A foot that descends on a diagonal lands off its spot
  and slides the rest of the way. With a straight-down path the knee flexes about twice
  the hip angle (`hips: flex 40`, `knees: flex 82` keeps the foot under the hip); let the
  ankle follow the leg (dorsiflex up to 30, easing to 0) so the toe does not dig below
  the sole plane and lift the figure.
- **Land one foot before lifting the other.** If both are in motion at once there is a
  moment with neither foot on the floor, and ground lock drops the pelvis to find one.
- **Shoulders turn about the arm when it is out to the side.** Abduction is applied
  first, so with the arm at 90° `flex` rotates it about its own axis instead of
  swinging it back. To swing an arm back, use less abduction.

## What version 0.3 does not do

**No inverse kinematics.** Forward kinematics cannot decide whether a closing hip
angle raises the thigh or pitches the torso. In a real lift the planted foot
decides that, and deciding it requires IK. So `hips: flex` always swings the thigh
forward relative to the pelvis; it never pitches the torso. Author torso pitch with
`spine` and `chest`. `spec/examples/deadlift.mocode` is written that way, with a
comment saying why. `ground-lock: pin` removes foot sliding but does not decide anything:
it translates.

**No weight shift.** Shifting the pelvis over a planted foot needs the foot to stay
while the legs adapt, which is the same planted-foot decision. A `pelvis` channel in FK
would move the legs and feet with it, which is exactly `root: left`.

**No flight phase.** Ground lock always plants the lowest foot, so there is no run,
jump or hop, only walks and in-place clips. A run needs a way to say "neither foot is
down".

Also absent: horizontal shoulder abduction (see above), ankle roll (a leg abducted at the
hip tilts the foot onto its edge), turning in place without the feet pivoting about the
root, fingers, contact other than the soles, and blending between overlapping steps.

## Export

Motion is exported from the same sampler and forward kinematics the viewer uses.

- **JSON** (`format: "mocode-motion"`): a joint list, then per-frame root
  translation in metres and Euler XYZ rotations in degrees. Described by
  [`motion.schema.json`](motion.schema.json); the tests validate real output against it.
- **GLB** (glTF 2.0 binary): Mr MO's skinned mesh, his skeleton and one animation, in
  metres, right-handed, Y-up, +Z forward. One cycle by default; `--expand-repeat` for
  every repeat. Bone names replace `.` with `_`. See `docs/unity.md`.
- **BVH**: a `ROOT`/`JOINT` hierarchy with offsets in centimetres, `Xrotation
  Yrotation Zrotation` channels (the listed order is the multiplication order, which
  matches the rig's Euler XYZ), and the root's translation and yaw in the first six
  channels. Leaf bones become `End Site` blocks.
- **Bundle**: a zip of all three plus a README, for handing to a game developer.

Frames fall on a grid at the chosen frame rate, with the exact end of the clip added when
it falls between frames.

```
npx mocode-export spec/examples/squat.mocode --format bvh --fps 30 -o squat.bvh
npx mocode-export spec/examples/walk-cycle.mocode --format bundle -o walk.zip
```

## Safety note

The range-of-motion figures above are coarse reference values chosen so the
renderer produces plausible geometry. They are not clinical norms, they do not
vary by person, and nothing here is medical advice.
