# Using Mr MO in Unity

`mocode-export --format glb` writes Mr MO and one clip into a single `.glb`.

```
npx mocode-export spec/examples/squat.mocode --format glb -o squat.glb
```

## Status: not yet verified in Unity

The `.glb` is verified outside Unity: it passes the Khronos glTF validator with no
errors or warnings, and a test plays it back through Three.js's `GLTFLoader` and
checks every bone against the live skeleton. **It has not been opened in Unity
yet.** Treat the steps below as the first thing to try, and the checklist as the
list of things to confirm.

The other engines, and Blender, are in [`engines.md`](engines.md). Both pages describe
routes that have not been run yet.

## Try it

1. Install a glTF importer. Unity has no built-in glTF support; the usual choice is
   the **glTFast** package (Package Manager → Add package by name →
   `com.unity.cloud.gltfast`).
2. Drop `squat.glb` into `Assets/`. Unity should import it as a prefab with a
   skeleton, a skinned mesh and an animation.
3. Drag the prefab into a scene.

## Checklist: what to confirm

- [ ] **Left is left.** `left.shoulders: abduct 90` (see `single-arm-raise.mocode`)
      should lift the arm on the character's own left. glTF is right-handed and Unity
      left-handed, so a wrong handedness conversion shows up here first.
- [ ] **Scale.** Mr MO should be about 1.75 units tall (glTF is in metres).
- [ ] **Facing.** He faces +Z.
- [ ] **The clip exists** and is named after the document title.
- [ ] **How the clip was imported.** Depending on the glTFast version it may arrive
      as a Legacy animation clip rather than a Mecanim one. If so, it plays through the
      `Animation` component instead of an `Animator` controller.
- [ ] **Root motion.** For `walk-cycle`, the root should travel 1.39 m forward over the
      clip. Check whether your importer keeps the root translation, and whether you
      want it as root motion or played in place.
- [ ] **Looping.** The file holds one cycle (`repeat` is not expanded); set the clip
      to loop in Unity. `--expand-repeat` exports every repeat instead.
- [ ] **Feet on the floor** at the bottom of the squat.

If any box fails, the useful report is: which box, the Unity version, the glTFast
version, and a screenshot.

## What is in the file

- 27 bone nodes with the rig's hierarchy; `.` in a name becomes `_`
  (`shoulder.L` → `shoulder_L`), because dots are reserved in several engines'
  animation paths.
- One skinned mesh, 5 materials (skin, shirt, shorts, shoes, trim), 856 triangles,
  flat-shaded with explicit normals, every vertex rigidly weighted to one bone.
- One animation, sampled at 30 fps (`--fps`), linear interpolation. Bones that never
  leave the bind pose get no channel. The root carries the ground-lock translation.

## Known limits

- **Rigid skinning.** Parts overlap across joints so nothing cracks, but joints do not
  blend smoothly. Smooth skinning is the next mesh upgrade.
- **Arms-down rest pose.** Mr MO rests with his arms at his sides, not in a T-pose.
  Unity's Humanoid avatar setup expects a T-pose, so he may need manual adjustment to
  be mapped as a Humanoid. He works as a Generic rig as-is.
- **No retargeting yet.** Clips drive Mr MO's own skeleton. Driving another
  character's rig needs a bone-mapping layer that does not exist.
