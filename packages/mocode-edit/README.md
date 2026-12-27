# @mocode/edit

Text-preserving edits for `.mocode` source. Every function takes source and returns
source, touches only the lines it must, keeps the author's comments, spacing, order and
line endings, and never throws: an edit it cannot make returns the source unchanged.

```ts
import { setChannel, mirrorStep, duplicateStep, appendResetStep } from '@mocode/edit';

src = setChannel(src, 0, { group: 'knees', channel: 'flex' }, 100);          // step 0: knees flex 100
src = setChannel(src, 1, { group: 'knees', channel: 'flex', side: 'L' }, 40); // left.knees: flex 40
src = mirrorStep(src, 2);                  // swap sides, flip twists and sideways travel
src = duplicateStep(src, 2, { mirror: true });
src = appendResetStep(src);                // a final step that returns everything to neutral
```

- `setChannel` clamps into the channel's range, edits in place when it can, and
  keeps your edit from being overridden by a later line (later lines win, so a per-side
  edit that a later symmetric line would swallow is appended after it instead).
- `sliderSpecs(group)` and `valueAtStepEnd(...)` are what a slider panel needs: the
  range, step and unit for each channel, and the value a step ends on, including values
  carried from earlier steps.
- `groupForBone(bone)` maps a bone to its joint group and side, for click-to-select.

The tests include a fuzz run (hundreds of random edits over the example library, none of
which may throw or introduce an error) and a round-trip property (the parser reads back
exactly what was set).
