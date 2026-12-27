# Getting a movement into an engine

mocode writes three formats. Which one to use depends on the engine, and **none of the
engine routes below has been run by the author yet**: the files are checked against the
glTF validator and played back in Three.js, not opened in Unity, Unreal, Godot or
Blender. Treat each route as the standard one to try first, and report what breaks.

| File | What it holds | Best for |
| --- | --- | --- |
| `.glb` | Mr MO (a skinned character), his skeleton and one animation clip | Engines that import glTF |
| `.bvh` | The motion only: a hierarchy and rotations per frame | Blender, mocap tools, retargeting |
| `.json` | The same motion as plain data, with a documented schema | Your own importer |

`mocode-export --format bundle -o walk.zip` writes all three plus a README.

## Unity

Unity has no built-in glTF or BVH importer.

1. **glTF (recommended).** Add the **glTFast** package (Package Manager → Add package by
   name → `com.unity.cloud.gltfast`), drop the `.glb` into `Assets/`. Follow the checklist
   in [`unity.md`](unity.md): the left/right check matters most, because glTF is
   right-handed and Unity is left-handed.
2. **Via Blender.** Import the `.bvh` or `.glb` in Blender, export FBX, import that into
   Unity. The route most Unity projects already use for mocap.
3. **Your own importer.** The `.json` carries every frame; an editor script can build an
   `AnimationClip` from it. The schema is [`spec/motion.schema.json`](../spec/motion.schema.json).

Mr MO rests with his arms at his sides, not in a T-pose. Unity's Humanoid avatar setup
expects a T-pose, so mapping him as a Humanoid may need manual adjustment. He works as a
Generic rig as he is.

## Godot

Godot 4 imports `.glb` directly: drop it into the project. BVH is not a built-in import
format as far as the author knows; use Blender → glTF if you start from a `.bvh`.

## Unreal

Unreal's skeletal-mesh pipeline is built around FBX. The dependable route is
Blender: import the `.glb` or `.bvh`, export FBX, import that. Unreal's own glTF support
has varied between versions; if yours imports skeletal glTF, try the `.glb` first.

## Blender

Both import with no add-on: *File → Import → glTF 2.0* for the `.glb`, and
*File → Import → Motion Capture (.bvh)* for the motion. The BVH is in centimetres.

## Root motion and loops

- **Clips that stay put** (squat, punch, wave) are one loop. The `.glb` holds one cycle
  by default; set the clip to loop. `--expand-repeat` exports every repeat instead.
- **Clips that travel** (the walk) move the root: `walk-cycle` travels 1.39 m in 1.08 s
  (1.28 m/s). In an engine, either enable **root motion** so the clip moves the
  character, or play it **in place** and move the character at that speed.
- The first frame of a travelling clip is a real pose (the heel strike), not neutral, and
  its last frame matches it, so the loop seam is clean.

## Conventions

Right-handed, Y up, +Z forward, +X the character's left. Metres in `.glb` and `.json`,
centimetres in `.bvh`. Angles in degrees. Bone names use `_` where the rig uses `.`
(`shoulder_L` is `shoulder.L`) because dots are reserved in several engines' animation
paths.
