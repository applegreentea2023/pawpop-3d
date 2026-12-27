import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyHeadAimOverlay,
  applyLidBlinkOverlay,
  applyScaleBlinkOverlay,
  restoreBoneOverlay,
  restoreScaleOverlay,
} from '../AnimalBuilder';

describe('AnimalBuilder quaternion overlays', () => {
  it('keeps head angle bounded over 120 mixer frames without spinning 360 degrees', () => {
    const head = new THREE.Bone();
    head.name = 'head';

    // Constant identity track mirrors clips like `focus` where AnimationMixer
    // writes head.quaternion directly without updating head.rotation.
    const track = new THREE.QuaternionKeyframeTrack('head.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
    const clip = new THREE.AnimationClip('focus', 1, [track]);
    const mixer = new THREE.AnimationMixer(head);
    mixer.clipAction(clip).play();

    const identity = new THREE.Quaternion(0, 0, 0, 1);
    for (let i = 0; i < 120; i++) {
      restoreBoneOverlay(head);
      mixer.update(1 / 60);
      applyHeadAimOverlay(head, 0.28, 0.06);
      const angle = head.quaternion.angleTo(identity);
      expect(angle).toBeLessThanOrEqual(0.35);
      expect(angle).toBeGreaterThan(0.2);
    }

    // Even without explicit restoreBoneOverlay, constant tracks stay bounded
    for (let i = 0; i < 30; i++) {
      mixer.update(1 / 60);
      applyHeadAimOverlay(head, 0.28, 0.06);
      expect(head.quaternion.angleTo(identity)).toBeLessThanOrEqual(0.35);
    }

    // Extreme inputs remain strictly clamped
    restoreBoneOverlay(head);
    mixer.update(1 / 60);
    applyHeadAimOverlay(head, 5.0, -5.0);
    expect(head.quaternion.angleTo(identity)).toBeLessThanOrEqual(0.4);
  });

  it('closes and cleanly restores eyelid quaternion on blink cycle', () => {
    const lid = new THREE.Bone();
    lid.name = 'lid_L';

    const track = new THREE.QuaternionKeyframeTrack('lid_L.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
    const clip = new THREE.AnimationClip('idle', 1, [track]);
    const mixer = new THREE.AnimationMixer(lid);
    mixer.clipAction(clip).play();

    const identity = new THREE.Quaternion(0, 0, 0, 1);

    mixer.update(1 / 60);
    applyLidBlinkOverlay(lid, 1.0);
    expect(lid.quaternion.angleTo(identity)).toBeCloseTo(1.95, 3);

    mixer.update(1 / 60);
    applyLidBlinkOverlay(lid, 0);
    expect(lid.quaternion.angleTo(identity)).toBeCloseTo(0, 5);
  });

  it('closes and cleanly restores conformal plush lid scale without corrupting clip keys', () => {
    const lid = new THREE.Bone();
    lid.name = 'lid_L';
    lid.scale.set(0.001, 0.001, 0.001);

    applyScaleBlinkOverlay(lid, 1.0);
    expect(lid.scale.x).toBeCloseTo(1.0, 4);
    expect(lid.scale.y).toBeCloseTo(1.0, 4);

    restoreScaleOverlay(lid);
    expect(lid.scale.x).toBeCloseTo(0.001, 5);
    expect(lid.scale.y).toBeCloseTo(0.001, 5);

    applyScaleBlinkOverlay(lid, 0.5);
    expect(lid.scale.y).toBeCloseTo(0.5, 4);
    applyScaleBlinkOverlay(lid, 0);
    expect(lid.scale.x).toBeCloseTo(0.001, 5);
  });
});
