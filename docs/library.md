# The motion library

Sixteen movements in [`spec/examples/`](../spec/examples), each with a header comment
saying how a game would use it. Every one parses with no diagnostics at all, and
`npm run eval` holds each to the geometric checks listed here.

"Loop" means the last pose equals the first, so the clip repeats cleanly. "One-shot"
means it ends somewhere else. "Travels" means the root moves, so it is authored as a
single cycle (see the spec's *Root travel*).

## Locomotion and idle

| File | What it is | Shape | Ground lock | Checked |
| --- | --- | --- | --- | --- |
| `walk-cycle.mocode` | One stride, 1.08 s, 1.28 m/s. Opens on the heel-strike pose. | Loop, travels | `feet` | 1.2–1.7 m travel, 1.5–6 cm pelvis bob, arms swing against the legs, legs alternate, foot skate mean < 0.08 m/s |
| `idle-breathe.mocode` | A standing figure breathing, 4.6 s. The base layer under everything. | Loop | `feet` | crown moves 0.2–3 cm, feet planted |
| `march-in-place.mocode` | Knees lift alternately; each foot lands before the other lifts. | Loop | `pin` | alternates, skate mean < 0.02 m/s |

## Combat

| File | What it is | Shape | Ground lock | Checked |
| --- | --- | --- | --- | --- |
| `punch-jab-cross.mocode` | Jab and cross from a guard, with a torso twist. | Loop | `pin` | each hand reaches 0.6 m forward while the other stays back, feet do not move |
| `front-kick.mocode` | A right front kick: chamber, strike, retract, plant. | Loop | `pin` | kicking foot above 0.8 m, torso within 20°, stance foot flat |
| `block-guard.mocode` | Raise the guard, hold it, drop it. | Loop | `pin` | both hands held at face height in front of the head |

## Interaction

| File | What it is | Shape | Ground lock | Checked |
| --- | --- | --- | --- | --- |
| `pick-up.mocode` | Squat to the floor, grab, stand carrying. | One-shot | `pin` | hands reach the floor, ends carrying at chest height |
| `throw-overhand.mocode` | Wind up, whip through, follow through. | Loop | `pin` | hand cocks behind the pelvis, then forward and over the head |

## Emotes and reactions

| File | What it is | Shape | Ground lock | Checked |
| --- | --- | --- | --- | --- |
| `wave.mocode` | A greeting: arm up, four sweeps, down. | Loop | `feet` | hand above 1.7 m, sweeps 0.2 m |
| `cheer.mocode` | Dip, then both arms up. | Loop | `pin` | hands above 1.95 m |
| `nod-shake.mocode` | Yes, then no. Only the neck moves. | Loop | `feet` | head turns 60°, nods 18°, nothing else moves |

## Exercises

| File | What it is | Shape | Ground lock | Checked |
| --- | --- | --- | --- | --- |
| `squat.mocode` | Body-weight squat. | Loop | `pin` | pelvis below 75% of standing, knee travel < 12 cm, feet do not move |
| `deadlift.mocode` | Conventional deadlift, hinge written in the back. | Loop | `pin` | torso past 45°, feet do not move |
| `lateral-raise.mocode` | Both arms out to the side. | Loop | `feet` | hands above 0.95 m |
| `single-arm-raise.mocode` | One arm at a time: per-side channels. | Loop | `feet` | one hand high while the other stays low, both sides |
| `jumping-jacks.mocode` | Arms overhead, legs out. | Loop | `feet` | hands above 1.6 m |

## What is deliberately not here

- **Run, jump, hop.** There is no flight phase: ground lock always plants the lowest foot.
- **Turn in place.** With `root: turn` the feet pivot about the root and skate. A real
  turn steps the feet, which needs the planted-foot decision.
- **Sit, lie down, climb.** The figure always stands on its feet; the root does not tilt.

## Adding one

Copy the nearest example, write a header comment with the game note, and run
`npm run eval` after adding checks for what makes it that movement. Add the filename to
this page: a test fails if the page and the folder disagree.
