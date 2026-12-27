# Versioning and what is frozen

mocode is **0.3**, a pre-1.0 language. That means the syntax can still change. It does
not mean everything is loose: some parts are treated as contracts already, because tools
are built on them.

## Already a contract

| What | Where | Enforced by |
| --- | --- | --- |
| The diagnostic codes | `DIAGNOSTIC_CODES`, SPEC "Diagnostics" | a test parses the SPEC table and compares it to the code |
| The joint table: groups, channels, ranges | `JOINTS`, SPEC "Joint groups and ranges" | a test parses the SPEC table and compares it to the code |
| The timing curves | `TIMINGS`, SPEC "Timing curves" | the same test |
| The motion JSON | `spec/motion.schema.json` | every example's export is validated against it |
| "The parser never throws" | `parse()` | hostile-input tests, and a random-edit fuzz in the edit module |

A change to any of these is a visible, reviewed change: adding a code or a channel means
editing the code, the SPEC and the test together, or a test fails.

Messages are not part of the contract. Tools match on codes.

## Not yet frozen

The surface syntax (header lines, `step` lines, the action words), the rig, Mr MO's
geometry and bone names, the GLB layout, and anything listed under *What version 0.3
does not do* in the SPEC.

## What would make it 1.0

1. The Unity route has been run end to end by someone, and its checklist closed.
2. At least one more engine route has been run.
3. Inverse kinematics, or a documented decision that mocode stays forward-kinematic.
4. A flight phase decision (run and jump), made one way or the other.
5. Two releases without a syntax change.

Until then: pin a version, and expect the syntax to move.
