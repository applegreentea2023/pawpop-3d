import { describe, expect, it } from 'vitest';
import type { AnimalId } from '../../game/types';
import { SPRITE_ENABLED_ANIMALS } from '../AnimalBuilder';
import {
  getSpriteFrameUV,
  resolveSpritePose,
  SPRITE_ANIMAL_CONFIG,
  SPRITE_POSE_INDEX,
} from '../SpriteAnimalBuilder';

describe('SpriteAnimalBuilder helpers', () => {
  it('maps all 8 atlas frames (4x2) to non-overlapping mipmap-safe UV rects with flipY inversion', () => {
    const seen = new Set<string>();
    for (let idx = 0; idx < 8; idx++) {
      const uv = getSpriteFrameUV(idx, 4, 2, 2048, 1024, 2);
      const col = idx % 4;
      const rowFromTop = Math.floor(idx / 4);

      expect(uv.repeatX).toBeGreaterThan(0.24);
      expect(uv.repeatX).toBeLessThan(0.25);
      expect(uv.repeatY).toBeGreaterThan(0.49);
      expect(uv.repeatY).toBeLessThan(0.5);

      expect(uv.offsetX).toBeGreaterThan(col * 0.25);
      expect(uv.offsetX + uv.repeatX).toBeLessThan((col + 1) * 0.25);

      // Row 0 (top: idle/blink/wave/happy) must sit in v=[0.5, 1.0]; Row 1 in v=[0.0, 0.5]
      if (rowFromTop === 0) {
        expect(uv.offsetY).toBeGreaterThan(0.5);
        expect(uv.offsetY + uv.repeatY).toBeLessThan(1.0);
      } else {
        expect(uv.offsetY).toBeGreaterThan(0.0);
        expect(uv.offsetY + uv.repeatY).toBeLessThan(0.5);
      }
      seen.add(`${uv.offsetX.toFixed(4)}:${uv.offsetY.toFixed(4)}`);
    }
    expect(seen.size).toBe(8);
    expect(SPRITE_POSE_INDEX.idle).toBe(0);
    expect(SPRITE_POSE_INDEX.cast).toBe(7);
  });

  it('resolves priority cleanly across one-shots, urgent moods, fever, celebrate, blink, and idle', () => {
    const base = {
      mood: 'idle' as const,
      oneShotPose: null,
      celebratePose: null,
      idleSubPose: 'idle' as const,
      isBlinking: false,
      feverActive: false,
      elapsed: 0,
    };

    expect(resolveSpritePose(base)).toBe('idle');
    expect(resolveSpritePose({ ...base, isBlinking: true })).toBe('blink');
    expect(resolveSpritePose({ ...base, idleSubPose: 'wave', isBlinking: true })).toBe('wave');
    expect(resolveSpritePose({ ...base, mood: 'panic' })).toBe('panic');
    expect(resolveSpritePose({ ...base, mood: 'warn' })).toBe('panic');
    expect(resolveSpritePose({ ...base, mood: 'cast' })).toBe('cast');
    expect(resolveSpritePose({ ...base, mood: 'happy', celebratePose: 'happy' })).toBe('happy');
    expect(resolveSpritePose({ ...base, mood: 'panic', oneShotPose: 'shoot' })).toBe('shoot');

    const feverPoses = new Set([
      resolveSpritePose({ ...base, feverActive: true, elapsed: 0.1 }),
      resolveSpritePose({ ...base, feverActive: true, elapsed: 0.65 }),
      resolveSpritePose({ ...base, feverActive: true, elapsed: 1.2 }),
    ]);
    expect(feverPoses).toEqual(new Set(['happy', 'wave', 'cast']));
  });

  it('defines sane per-species sprite config for all 9 animals and enables all 9 sprites', () => {
    const allIds: AnimalId[] = [
      'cat',
      'dog',
      'bunny',
      'panda',
      'penguin',
      'snake',
      'capybara',
      'fox',
      'owl',
    ];
    for (const id of allIds) {
      const cfg = SPRITE_ANIMAL_CONFIG[id];
      expect(cfg).toBeDefined();
      expect(cfg.spriteSize).toBeGreaterThan(2.0);
      expect(cfg.spriteSize).toBeLessThan(3.0);
      expect(cfg.hatY).toBeGreaterThan(cfg.glassesY);
      expect(cfg.sweatX).toBeGreaterThan(0.4);
    }
    expect(Array.from(SPRITE_ENABLED_ANIMALS).sort()).toEqual([
      'bunny',
      'capybara',
      'cat',
      'dog',
      'fox',
      'owl',
      'panda',
      'penguin',
      'snake',
    ]);
  });
});
