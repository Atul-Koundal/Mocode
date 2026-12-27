# @mocode/render

Skeleton, forward kinematics, ground lock and a viewport. Imports
`@mocode/parser`; the parser never imports this.

```ts
import { sampleAt, parse } from '@mocode/parser';
import { createSkeleton, poseSkeleton, worldPosition } from '@mocode/render';

const skeleton = createSkeleton();
const frame = sampleAt(parse(source), 1.2);
poseSkeleton(skeleton, frame.channels, frame.groundLock);
worldPosition(skeleton, 'crown').y;   // 1.75 when standing
```

`createSkeleton`, `applyPose`, `applyGroundLock`, `poseSkeleton`, `lowestSole`
and `worldPosition` are headless — they use only `Object3D`, so they run in Node
and in tests. `createViewer` needs WebGL and a DOM.

## The rig

Roughly 1.75 m to the crown, right-handed, Y-up, facing `+Z`. `+X` is the
figure's **left**. The bone table in `rig.ts` is declarative: each bone is a
name, a parent, an offset and an optional joint group. Three.js parenting does
the forward kinematics.

## Sign convention

Get this right or everything else lies convincingly:

- bones pointing **up** the Y axis (spine, chest, neck) pitch forward on a
  **positive** X rotation;
- bones hanging **down** (limbs) pitch forward on a **negative** one;
- **knee flexion is the exception** — positive, swinging the shin backward;
- abduction is Z, mirrored between left and right;
- rotation is Y.

`tests/kinematics.test.ts` has an `anatomical direction` block that asserts which
way each joint actually bends. An inverted axis passes every other test in the
file, so those assertions are the real specification of this table.

## Mr MO

`buildMrMo()` returns the character as plain data: 33 parts, 856 flat-shaded
triangles, five materials (`skin`, `shirt`, `shorts`, `shoes`, `trim`), each part
rigidly bound to one bone. `attachMrMo(skeleton)` parents the parts to the bones as
Three.js meshes; `createViewer` does this by default (`character: 'stick'` gives the
bare skeleton back).

He is generated from the rig's own dimensions, so his geometry cannot drift from the
skeleton. The sole's four bottom corners are exactly the rig's `SOLE_CONTACTS`, which
is why a planted foot rests on the floor to floating-point precision —
`tests/mrmo.test.ts` asserts the lowest mesh vertex stays on `y = 0` through five of
the examples.

Parts overlap slightly across each joint so no crack opens when it bends. There is no
smooth skinning yet.

## Wrists and root travel

`wrists` drive the hand bones (`flex` carries the fingertips forward; `abduct` moves the
hand away from the midline). `root` translates the whole figure in world axes
(`forward` +Z, `side` +X) and yaws it (`turn`, about +Y; positive turns to the figure's
left). `applyPose` sets the root's `x`/`z` from the channels; ground lock then adjusts
`y` only, so travel is never undone.

## Per-side channels

`applyPose` reads `knees.flex.L` before `knees.flex` for the left knee, and
`.R` for the right. A pose with only symmetric keys still works, so hand-built
poses in tests need not mention sides.

## Ground lock

`applyGroundLock` finds the lowest sole contact (`SOLE_CONTACTS`: four corners per foot) and translates the whole root so it sits at `y = 0`. A translation,
not a solver: it only touches Y. It considers the four corners of each sole, not just
the centreline, so a foot rolled by an abducted leg stands on its edge instead of
sinking into the floor. With `ground-lock: none`, the figure is left
where forward kinematics put it — bend a knee and it floats.

## Ground lock modes

`feet` rests the lowest sole contact on `y = 0`. `pin` also translates the root
horizontally so each planted foot stays where it stood in the neutral pose (plus the
author's root travel and turn), weighting each foot by how close it is to the floor so a
foot lifting off never makes the figure jump. Both are pure translations: the pose is
untouched. `tests/kinematics.test.ts` checks that every bone moves by exactly the same
vector between the two.

## Not here

No inverse kinematics, so a closing hip angle always swings the thigh, never the
torso, and a lifted foot does not shift weight onto the other leg. Author torso pitch with `spine` and `chest`. See the spec.
