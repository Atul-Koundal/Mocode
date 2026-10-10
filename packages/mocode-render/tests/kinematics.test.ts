import { describe, expect, it } from 'vitest';
import { parse, sampleAt, totalDuration, neutralPose, type ChannelKey } from '@mocode/parser';
import {
  createSkeleton,
  poseSkeleton,
  applyPose,
  lowestSole,
  worldPosition,
  MIRROR_PAIRS,
  RIG_DIMENSIONS,
  STANDING_CROWN_HEIGHT,
  BONES,
  sideSign
} from '@mocode/render';

const EPS = 1e-6;

function posed(overrides: Record<string, number> = {}, groundLock: 'feet' | 'none' = 'feet') {
  const channels: Record<ChannelKey, number> = { ...neutralPose(), ...overrides };
  const skeleton = createSkeleton();
  poseSkeleton(skeleton, channels, groundLock);
  return skeleton;
}

describe('rig', () => {
  it('has a unique name per bone and a valid parent chain', () => {
    const seen = new Set<string>();
    for (const bone of BONES) {
      expect(seen.has(bone.name)).toBe(false);
      if (bone.parent !== null) expect(seen.has(bone.parent)).toBe(true);
      seen.add(bone.name);
    }
  });

  it('stands ~1.75 m to the crown', () => {
    expect(STANDING_CROWN_HEIGHT).toBeCloseTo(1.75, 9);
    expect(worldPosition(posed(), 'crown').y).toBeCloseTo(1.75, 9);
  });

  it('puts the pelvis at hip height when neutral', () => {
    expect(worldPosition(posed(), 'pelvis').y).toBeCloseTo(RIG_DIMENSIONS.hipHeight, 9);
  });

  it('rests both soles on the floor when neutral', () => {
    const skeleton = posed();
    for (const name of ['heel.L', 'toe.L', 'heel.R', 'toe.R']) {
      expect(worldPosition(skeleton, name).y).toBeCloseTo(0, 9);
    }
  });

  it('treats +X as the figure\u2019s left', () => {
    expect(sideSign('L')).toBe(1);
    expect(sideSign('R')).toBe(-1);
    expect(worldPosition(posed(), 'shoulder.L').x).toBeGreaterThan(0);
  });
});

describe('symmetry', () => {
  const symmetric: Record<string, number>[] = [
    {},
    { 'knees.flex': 60 },
    { 'hips.flex': 80, 'knees.flex': 92, 'ankles.dorsiflex': 12 },
    { 'shoulders.flex': 90, 'elbows.flex': 45 },
    { 'shoulders.abduct': 120, 'hips.abduct': 30 },
    { 'spine.flex': 40, 'chest.flex': 20, 'neck.flex': 15 },
    { 'ankles.dorsiflex': -20 }
  ];

  for (const [index, pose] of symmetric.entries()) {
    it(`mirrors left and right for pose #${index}`, () => {
      const skeleton = posed(pose);
      for (const [left, right] of MIRROR_PAIRS) {
        const a = worldPosition(skeleton, left);
        const b = worldPosition(skeleton, right);
        expect(a.x).toBeCloseTo(-b.x, 9);
        expect(a.y).toBeCloseTo(b.y, 9);
        expect(a.z).toBeCloseTo(b.z, 9);
      }
    });
  }

  it('breaks symmetry only where the rig is asymmetric by design', () => {
    // Spine rotation is a midline channel: the arms should swing oppositely.
    const skeleton = posed({ 'spine.rotate': 30 });
    const left = worldPosition(skeleton, 'handTip.L');
    const right = worldPosition(skeleton, 'handTip.R');
    expect(Math.abs(left.z - right.z)).toBeGreaterThan(0.05);
  });
});

describe('ground lock', () => {
  it('keeps the lowest sole at floor level through the whole squat', () => {
    const doc = parse(`mocode exercise "Squat"
step "Descend" 1.6s settle:
  spine: flex 20
  hips: flex 80
  knees: flex 92
  ankles: dorsiflex 12
  ground-lock: feet
step "Drive up" 1.2s drive:
  spine: flex 0
  hips: flex 0
  knees: flex 0
  ankles: dorsiflex 0
  ground-lock: feet
`);
    const skeleton = createSkeleton();
    const duration = totalDuration(doc);
    for (let i = 0; i <= 168; i++) {
      const sample = sampleAt(doc, (i / 168) * duration);
      poseSkeleton(skeleton, sample.channels, sample.groundLock);
      expect(Math.abs(lowestSole(skeleton))).toBeLessThan(EPS);
    }
  });

  it('drops the pelvis below 75% of standing height at the bottom, and returns', () => {
    const standing = worldPosition(posed(), 'pelvis').y;
    const bottom = worldPosition(
      posed({ 'spine.flex': 20, 'hips.flex': 80, 'knees.flex': 92, 'ankles.dorsiflex': 12 }),
      'pelvis'
    ).y;
    expect(bottom).toBeLessThan(0.75 * standing);
    expect(worldPosition(posed(), 'pelvis').y).toBeCloseTo(standing, 12);
  });

  it('is a translation, not a solver: it only moves Y', () => {
    const channels = { ...neutralPose(), 'knees.flex': 60 };
    const free = createSkeleton();
    applyPose(free, channels);
    const locked = posed({ 'knees.flex': 60 });
    expect(worldPosition(locked, 'pelvis').x).toBeCloseTo(worldPosition(free, 'pelvis').x, 12);
    expect(worldPosition(locked, 'pelvis').z).toBeCloseTo(worldPosition(free, 'pelvis').z, 12);
    expect(worldPosition(locked, 'pelvis').y).not.toBeCloseTo(worldPosition(free, 'pelvis').y, 3);
  });

  it('leaves the figure alone when ground lock is off', () => {
    // Knee flexion alone swings the shin backward and UP, so the unlocked
    // figure floats: the sole leaves the floor rather than sinking through it.
    const skeleton = posed({ 'knees.flex': 60 }, 'none');
    expect(lowestSole(skeleton)).toBeGreaterThan(0.05);
    expect(lowestSole(posed({ 'knees.flex': 60 }, 'feet'))).toBeCloseTo(0, 12);
  });
});

describe('anatomical direction', () => {
  // The figure faces +Z. These assertions pin the sign of every axis: without
  // them an inverted rotation passes every other test in this file.
  it('spine flex pitches the chest forward', () => {
    expect(worldPosition(posed({ 'spine.flex': 40 }, 'none'), 'chest').z).toBeGreaterThan(0.1);
  });

  it('spine extend pitches the chest back', () => {
    expect(worldPosition(posed({ 'spine.flex': -20 }, 'none'), 'chest').z).toBeLessThan(-0.05);
  });

  it('chest flex pitches the neck further forward than spine flex alone', () => {
    const spineOnly = worldPosition(posed({ 'spine.flex': 40 }, 'none'), 'neck').z;
    const both = worldPosition(posed({ 'spine.flex': 40, 'chest.flex': 30 }, 'none'), 'neck').z;
    expect(both).toBeGreaterThan(spineOnly);
  });

  it('neck flex tips the head forward', () => {
    expect(worldPosition(posed({ 'neck.flex': 40 }, 'none'), 'crown').z).toBeGreaterThan(0.05);
  });

  it('shoulder flex swings the arms forward', () => {
    const skeleton = posed({ 'shoulders.flex': 90 }, 'none');
    expect(worldPosition(skeleton, 'handTip.L').z).toBeGreaterThan(0.5);
    expect(worldPosition(skeleton, 'handTip.R').z).toBeGreaterThan(0.5);
  });

  it('shoulder extension swings the arms back', () => {
    expect(worldPosition(posed({ 'shoulders.flex': -40 }, 'none'), 'handTip.L').z).toBeLessThan(-0.1);
  });

  it('shoulder abduction moves each arm away from the midline', () => {
    const neutral = posed({}, 'none');
    const raised = posed({ 'shoulders.abduct': 80 }, 'none');
    expect(worldPosition(raised, 'handTip.L').x).toBeGreaterThan(worldPosition(neutral, 'handTip.L').x + 0.3);
    expect(worldPosition(raised, 'handTip.R').x).toBeLessThan(worldPosition(neutral, 'handTip.R').x - 0.3);
  });

  it('hip abduction moves each leg away from the midline', () => {
    const neutral = posed({}, 'none');
    const wide = posed({ 'hips.abduct': 40 }, 'none');
    expect(worldPosition(wide, 'ankle.L').x).toBeGreaterThan(worldPosition(neutral, 'ankle.L').x + 0.1);
    expect(worldPosition(wide, 'ankle.R').x).toBeLessThan(worldPosition(neutral, 'ankle.R').x - 0.1);
  });

  it('hip flexion swings the thigh forward', () => {
    expect(worldPosition(posed({ 'hips.flex': 60 }, 'none'), 'knee.L').z).toBeGreaterThan(0.2);
  });

  it('knee flexion swings the shin backward', () => {
    const skeleton = posed({ 'knees.flex': 60 }, 'none');
    const knee = worldPosition(skeleton, 'knee.L');
    const ankle = worldPosition(skeleton, 'ankle.L');
    expect(ankle.z).toBeLessThan(knee.z - 0.2);
  });

  it('elbow flexion brings the hand forward and up', () => {
    const neutral = posed({}, 'none');
    const bent = posed({ 'elbows.flex': 90 }, 'none');
    expect(worldPosition(bent, 'handTip.L').z).toBeGreaterThan(worldPosition(neutral, 'handTip.L').z + 0.3);
    expect(worldPosition(bent, 'handTip.L').y).toBeGreaterThan(worldPosition(neutral, 'handTip.L').y);
  });

  it('dorsiflexion lifts the toes above the heel', () => {
    const skeleton = posed({ 'ankles.dorsiflex': 25 }, 'none');
    expect(worldPosition(skeleton, 'toe.L').y).toBeGreaterThan(worldPosition(skeleton, 'heel.L').y);
  });

  it('plantarflexion drops the toes below the heel', () => {
    const skeleton = posed({ 'ankles.dorsiflex': -25 }, 'none');
    expect(worldPosition(skeleton, 'toe.L').y).toBeLessThan(worldPosition(skeleton, 'heel.L').y);
  });

  it('spine rotation turns the shoulders about the vertical axis', () => {
    const skeleton = posed({ 'spine.rotate': 45 }, 'none');
    expect(worldPosition(skeleton, 'shoulder.L').z).not.toBeCloseTo(0, 2);
    expect(worldPosition(skeleton, 'shoulder.L').y).toBeCloseTo(1.42, 6);
  });
});

describe('forward kinematics', () => {
  it('is deterministic: the same pose gives the same geometry', () => {
    const a = worldPosition(posed({ 'knees.flex': 30 }), 'crown');
    const b = worldPosition(posed({ 'knees.flex': 30 }), 'crown');
    expect(a.equals(b)).toBe(true);
  });

  it('re-posing the same skeleton has no memory of the previous pose', () => {
    const skeleton = createSkeleton();
    poseSkeleton(skeleton, { ...neutralPose(), 'knees.flex': 90 }, 'feet');
    poseSkeleton(skeleton, neutralPose(), 'feet');
    expect(worldPosition(skeleton, 'crown').y).toBeCloseTo(1.75, 9);
  });

  it('ignores channel keys the rig does not know', () => {
    expect(() => posed({ 'tail.wag': 30 })).not.toThrow();
  });
});

describe('per-side kinematics', () => {
  it('a left-only shoulder abduction lifts the left hand and leaves the right alone', () => {
    const neutral = posed({}, 'none');
    const one = posed({ 'shoulders.abduct.L': 90 }, 'none');
    expect(worldPosition(one, 'handTip.L').x).toBeGreaterThan(worldPosition(neutral, 'handTip.L').x + 0.3);
    expect(worldPosition(one, 'handTip.R').x).toBeCloseTo(worldPosition(neutral, 'handTip.R').x, 9);
    expect(worldPosition(one, 'handTip.R').y).toBeCloseTo(worldPosition(neutral, 'handTip.R').y, 9);
  });

  it('a right-only abduction moves the right hand away from the midline', () => {
    const neutral = posed({}, 'none');
    const one = posed({ 'shoulders.abduct.R': 90 }, 'none');
    expect(worldPosition(one, 'handTip.R').x).toBeLessThan(worldPosition(neutral, 'handTip.R').x - 0.3);
    expect(worldPosition(one, 'handTip.L').x).toBeCloseTo(worldPosition(neutral, 'handTip.L').x, 9);
  });

  it('a per-side key overrides the symmetric key on that side only', () => {
    const skeleton = posed({ 'knees.flex': 30, 'knees.flex.L': 80 }, 'none');
    const kneeL = worldPosition(skeleton, 'knee.L');
    const ankleL = worldPosition(skeleton, 'ankle.L');
    const kneeR = worldPosition(skeleton, 'knee.R');
    const ankleR = worldPosition(skeleton, 'ankle.R');
    expect(kneeL.z - ankleL.z).toBeGreaterThan(kneeR.z - ankleR.z);
  });

  it('ground lock rests the standing foot on the floor while the other is raised', () => {
    const skeleton = posed({ 'hips.flex.L': 80, 'knees.flex.L': 80 });
    expect(worldPosition(skeleton, 'heel.R').y).toBeCloseTo(0, 9);
    expect(worldPosition(skeleton, 'toe.R').y).toBeCloseTo(0, 9);
    expect(worldPosition(skeleton, 'toe.L').y).toBeGreaterThan(0.2);
    expect(Math.abs(lowestSole(skeleton))).toBeLessThan(EPS);
  });

  it('a left hip flex raises the left knee above the right', () => {
    const skeleton = posed({ 'hips.flex.L': 80, 'knees.flex.L': 80 });
    expect(worldPosition(skeleton, 'knee.L').y).toBeGreaterThan(worldPosition(skeleton, 'knee.R').y + 0.2);
  });
});
