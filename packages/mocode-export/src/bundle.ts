import type { MocodeDocument } from '@mocode/parser';
import { toBVH, toJSON, sampleMotion } from './index.js';
import { toGLB, type GlbOptions } from './glb.js';
import { zipStore } from './zip.js';

export interface BundleOptions extends GlbOptions {
  /** File name stem. Defaults to a slug of the document title. */
  readonly name?: string;
}

export function slugOf(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug === '' ? 'motion' : slug;
}

function readme(name: string, title: string): string {
  return `${title}
${'='.repeat(title.length)}

Made with mocode. This bundle holds the same movement in three formats.

  ${name}.glb    Mr MO (a skinned low-poly character) plus the animation clip.
  ${name}.json   The motion as data: joint rotations per frame (mocode-motion v1).
  ${name}.bvh    The motion as BVH (centimetres, degrees) for Blender and mocap tools.

UNITY
  1. Install a glTF importer: Package Manager > Add package by name >
     com.unity.cloud.gltfast
  2. Drop ${name}.glb into Assets/.
  3. Drag the prefab into a scene and check it. The clip is named after the title.

  This has not been verified in Unity yet. Things to check: that the character's left
  is on the left, that he is about 1.75 units tall, and how the clip was imported
  (Legacy animation or Mecanim). The .glb holds one cycle: set the clip to loop.

BLENDER
  File > Import > glTF 2.0 (.glb) for Mr MO and the clip, or
  File > Import > Motion Capture (.bvh) for the motion alone.

UNREAL AND GODOT
  Godot imports .glb directly. For Unreal, import via Blender (export FBX from there).
  These routes are untested here; they are the usual ones.

NOTES
  - Units: metres in .glb and .json, centimetres in .bvh. Right-handed, Y up, +Z forward.
  - Bone names use "_" where the rig uses "." (shoulder_L is shoulder.L).
  - Range-of-motion limits in mocode are coarse reference values, not medical advice.
`;
}

/** Everything a game developer needs for one movement, as a single zip. */
export function unityBundle(doc: MocodeDocument, options: BundleOptions = {}): { name: string; bytes: Uint8Array } {
  const name = options.name ?? slugOf(doc.title);
  const fps = options.fps ?? 30;
  const enc = new TextEncoder();
  const motion = sampleMotion(doc, fps);
  const bytes = zipStore([
    { name: `${name}.glb`, data: toGLB(doc, options) },
    { name: `${name}.json`, data: enc.encode(toJSON(motion)) },
    { name: `${name}.bvh`, data: enc.encode(toBVH(motion)) },
    { name: 'README.txt', data: enc.encode(readme(name, doc.title === '' ? name : doc.title)) }
  ]);
  return { name, bytes };
}
