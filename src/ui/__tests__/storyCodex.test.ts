import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../game/levels';
import {
  CODEX_ENTRIES,
  CODEX_PAT_GOAL,
  CODEX_PAT_REWARD,
  CODEX_POSE_OPTIONS,
  getCodexProgress,
  getSpriteBgPosition,
} from '../storyCodexData';

describe('storyCodexData', () => {
  it('provides rich interactive codex entries for all 9 story guardians', () => {
    expect(CODEX_PAT_GOAL).toBe(3);
    expect(CODEX_PAT_REWARD).toBeGreaterThan(0);
    expect(CODEX_POSE_OPTIONS).toHaveLength(8);

    for (const lvl of LEVELS) {
      const entry = CODEX_ENTRIES[lvl.animalId];
      expect(entry).toBeDefined();
      expect(entry.crystalName.length).toBeGreaterThan(0);
      expect(entry.habitat.length).toBeGreaterThan(0);
      expect(entry.favoriteFood.length).toBeGreaterThan(0);
      expect(entry.patLines.length).toBeGreaterThanOrEqual(4);
      expect(entry.secretLine.length).toBeGreaterThan(0);
      expect(entry.teaserHint.length).toBeGreaterThan(0);
    }
  });

  it('maps 4x2 sprite atlas indices to exact CSS background-position percentages', () => {
    expect(getSpriteBgPosition(0)).toMatchObject({ xPct: 0, yPct: 0 });
    expect(getSpriteBgPosition(1).xPct).toBeCloseTo(100 / 3, 4);
    expect(getSpriteBgPosition(1).yPct).toBe(0);
    expect(getSpriteBgPosition(2).xPct).toBeCloseTo(200 / 3, 4);
    expect(getSpriteBgPosition(3)).toMatchObject({ xPct: 100, yPct: 0 });
    expect(getSpriteBgPosition(4)).toMatchObject({ xPct: 0, yPct: 100 });
    expect(getSpriteBgPosition(7)).toMatchObject({ xPct: 100, yPct: 100 });
  });

  it('computes crystal & friendship bond completion accurately', () => {
    const empty = getCodexProgress(LEVELS, {}, []);
    expect(empty).toEqual({
      crystalsCleared: 0,
      totalCrystals: 9,
      bondsCompleted: 0,
      allCleared: false,
    });

    const partial = getCodexProgress(LEVELS, { 1: 3, 2: 1 }, ['cat', 'dog']);
    expect(partial).toEqual({
      crystalsCleared: 2,
      totalCrystals: 9,
      bondsCompleted: 2,
      allCleared: false,
    });

    const allStars = Object.fromEntries(LEVELS.map((l) => [l.id, 2]));
    const full = getCodexProgress(LEVELS, allStars, LEVELS.map((l) => l.animalId));
    expect(full.allCleared).toBe(true);
    expect(full.crystalsCleared).toBe(9);
    expect(full.bondsCompleted).toBe(9);
  });
});
