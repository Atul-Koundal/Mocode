# Start here: mocode for game developers

mocode is a text format for human movement, a character (Mr MO) to play it on, and
exporters that turn it into files an engine can read. The idea: animation you can read,
diff, review, parameterise and generate, instead of keyframes in a binary file.

## Five minutes

1. **Open the playground** (`npm run dev`, or the deployed page). Pick a movement from
   [the library](library.md) by pasting it into the editor.
2. **Change it.** Edit the text, or drag a slider in the pose panel: every slider writes
   back into the text, so you can see exactly what it changed. Click Mr MO to pick a
   joint. *Mirror step*, *copy step* and *end standing* are one click each.
3. **Export.** *Unity bundle (.zip)* gives you a `.glb` (Mr MO and the clip), a `.json`,
   a `.bvh` and a README. From a terminal:
   `npx mocode-export spec/examples/walk-cycle.mocode --format bundle -o walk.zip`
4. **Import it.** [`engines.md`](engines.md) has the route for each engine, and
   [`unity.md`](unity.md) has the Unity checklist.

## What you can write

```
step "Raise" 0.45s settle:
  right.shoulders: abduct 125
  right.elbows: flex 25
  ground-lock: pin
```

Ten joint groups, per-side control (`left.` / `right.`), root travel for locomotion,
five timing curves. Out-of-range values are clamped with a warning, so a typo never
blanks the animation. [`spec/SPEC.md`](../spec/SPEC.md) is the whole language.

## What it is good for today

- Placeholder and prototype animation you can iterate on in minutes.
- Exercises, emotes, reactions and simple combat primitives (see the library).
- Animation that a script or a language model can write and the parser can validate.
- Anything you want in version control as readable text.

## What it is not

- **Not motion capture, and not hand-polished.** It is stylised, forward-kinematic motion.
- **No inverse kinematics.** The planted foot does not adapt to terrain or props.
- **No run or jump** (no flight phase), no climbing, lying down or turning in place.
- **Not tried in an engine yet.** The export files are validated and replayed in a
  browser, but nobody has opened them in Unity, Unreal or Godot. If you do, tell us what
  broke.
- **Pre-1.0.** The syntax may change; the diagnostic codes and the JSON schema are the
  parts already treated as contracts ([`versioning.md`](versioning.md)).

## It does not make rendering cheaper

mocode reduces the time to *author and iterate on* animation. Playing a clip costs the
same as any other.
