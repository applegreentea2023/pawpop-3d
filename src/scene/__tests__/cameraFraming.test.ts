import { describe, expect, it } from 'vitest';
import { computeCameraFraming } from '../SceneManager';

function visibleBounds(aspect: number, fovDeg = 38) {
  const { cameraZ, centerY } = computeCameraFraming(aspect, fovDeg);
  const vFovRad = (fovDeg * Math.PI) / 180;
  const visibleH = 2 * Math.tan(vFovRad / 2) * cameraZ;
  const visibleW = visibleH * aspect;
  return {
    cameraZ,
    centerY,
    visibleW,
    visibleH,
    topY: centerY + visibleH / 2,
    bottomY: centerY - visibleH / 2,
  };
}

describe('computeCameraFraming', () => {
  it('frames iPhone portrait viewports with HUD clearance and full board visibility', () => {
    for (const [w, h] of [
      [393, 660],
      [390, 844],
    ]) {
      const bounds = visibleBounds(w / h);
      expect(bounds.centerY).toBeGreaterThan(1.0);
      expect(bounds.visibleW).toBeGreaterThanOrEqual(11.3);
      expect(bounds.topY).toBeGreaterThanOrEqual(10.8);
      expect(bounds.bottomY).toBeLessThanOrEqual(-7.2);
    }
  });

  it('preserves desktop landscape framing', () => {
    const bounds = visibleBounds(1280 / 720);
    expect(bounds.centerY).toBe(0.75);
    expect(bounds.visibleW).toBeGreaterThanOrEqual(14.0);
    expect(bounds.visibleH).toBeGreaterThanOrEqual(18.2);
  });
});
