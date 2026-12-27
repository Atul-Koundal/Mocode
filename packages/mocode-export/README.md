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

## Bundle, and the JSON schema

```
mocode-export walk-cycle.mocode --format bundle -o walk.zip
```

A zip with the `.glb`, `.json`, `.bvh` and a README, from `unityBundle(doc)`. The zip
writer is hand-written (stored entries, no dependencies, deterministic bytes); its tests
read it back with an independent bitwise CRC-32, and Python's `zipfile` accepts it.

The `.json` is described by [`spec/motion.schema.json`](../../spec/motion.schema.json);
the tests validate every example's export against it and check that mutated files fail.

## GLB: Mr MO plus a clip

```
mocode-export squat.mocode --format glb -o squat.glb
mocode-export squat.mocode --format glb --expand-repeat -o squat-all-reps.glb
mocode-export squat.mocode --format glb --no-mesh -o squat-skeleton.glb
```

```ts
import { toGLB } from '@mocode/export';
const bytes: Uint8Array = toGLB(doc, { fps: 30 });
```

A glTF 2.0 binary holding Mr MO's skinned mesh, his 27-bone skeleton and one
animation. By default it holds **one cycle** (the engine loops it); pass
`expandRepeat` for every repeat. See [`docs/unity.md`](../../docs/unity.md) for the
Unity checklist — it is verified against the Khronos validator and Three.js, not
yet against Unity itself.

The CLI prints diagnostics as `file:line:col severity [code] message` and exits
non-zero on errors (warnings do not block export).

Root translation includes ground lock, so a squat's root really descends. BVH
rotation order is the rig's Euler XYZ; `tests/export.test.ts` re-evaluates the
BVH text with independent matrix maths and compares every End Site to the live
skeleton.
