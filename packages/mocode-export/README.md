# @mocode/export

Motion export from the same sampler and forward kinematics the viewer uses.

```ts
import { parse } from '@mocode/parser';
import { sampleMotion, toBVH, toJSON } from '@mocode/export';

const motion = sampleMotion(parse(source), 30); // fps
toJSON(motion);   // mocode-motion JSON
toBVH(motion);    // BVH, centimetres, XYZ Euler
```

```
mocode-export squat.mocode --format bvh --fps 30 -o squat.bvh
```

The CLI prints diagnostics as `file:line:col severity [code] message` and exits
non-zero on errors (warnings do not block export).

Root translation includes ground lock, so a squat's root really descends. BVH
rotation order is the rig's Euler XYZ; `tests/export.test.ts` re-evaluates the
BVH text with independent matrix maths and compares every End Site to the live
skeleton.
