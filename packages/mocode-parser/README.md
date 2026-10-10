# @mocode/parser

Text → validated IR, plus a sampler. **Zero dependencies**: no Three.js, no DOM,
nothing but TypeScript over strings and numbers. Nothing in this package may
import from `@mocode/render`; the arrow only points the other way.

```ts
import { parse, sampleAt, totalDuration } from '@mocode/parser';

const doc = parse(source);          // never throws
doc.diagnostics;                    // [{ code, message, line, column, severity }]
doc.steps;                          // absolute targets keyed "group.channel"

const frame = sampleAt(doc, 1.2);   // { channels, groundLock, stepName, cues }
frame.channels['knees.flex'];       // degrees
totalDuration(doc);                 // seconds, including `repeat`
```

## The contract

1. **`parse` is total.** It never throws, for any input. Malformed lines become
   diagnostics; the rest of the document still parses. Even an internal fault is
   reported as an `internal-error` diagnostic.
2. **Diagnostic codes are stable API.** Messages are for humans and may change;
   codes are for tools and will not. Every diagnostic carries a 1-based line and
   column.
3. **Out-of-range angles are clamped, with an `out-of-range` warning naming the
   range.** They are never rejected, and they never remove the step.
4. **Unknown groups and actions get a "did you mean" hint** via edit distance.
5. **`sampleAt` clamps out-of-range times** and tolerates non-finite ones.
6. **Per-side channels** (`left.knees: flex 40`) are stored under `knees.flex.L` /
   `.R`; a plain line sets both. See the spec.

## Surface

- `parse(source): MocodeDocument`
- `sampleAt(doc, seconds): Sample`, `totalDuration(doc)`, `expandSteps(doc)`,
  `neutralPose()`, `ease(timing, t)`
- `JOINTS`, `ACTIONS`, `SIDED_GROUPS`, `allChannelKeys()`, `sideChannelKeys()`,
  `rangeOf()`, `channelsOf()`, `actionsOf()`, `channelKey()`, `resolveTargets()`
- `editDistance()`, `didYouMean()`
- Types: `MocodeDocument`, `Step`, `Diagnostic`, `DiagnosticCode`, `Timing`,
  `JointGroup`, `ChannelName`, `ChannelKey`, `GroundLock`, `Sample`

Ranges, channels and codes are documented in [`../../spec/SPEC.md`](../../spec/SPEC.md).
