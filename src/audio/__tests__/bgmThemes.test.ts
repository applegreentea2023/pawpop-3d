import { describe, expect, it } from 'vitest';
import { BGM_THEMES } from '../bgmThemes';
import type { AnimalId } from '../../game/types';

const ALL_ANIMALS: AnimalId[] = [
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

describe('BGM_THEMES (64-step 5-track procedural compositions)', () => {
  it('defines themes for all 9 animal stages', () => {
    expect(Object.keys(BGM_THEMES).sort()).toEqual([...ALL_ANIMALS].sort());
  });

  it('has exact step lengths and musically valid MIDI ranges for every animal', () => {
    for (const id of ALL_ANIMALS) {
      const theme = BGM_THEMES[id];
      expect(theme.bpm, `${id}.bpm`).toBeGreaterThanOrEqual(90);
      expect(theme.bpm, `${id}.bpm`).toBeLessThanOrEqual(140);
      expect(theme.swing, `${id}.swing`).toBeGreaterThanOrEqual(0);
      expect(theme.swing, `${id}.swing`).toBeLessThanOrEqual(0.25);

      expect(theme.melody, `${id}.melody`).toHaveLength(64);
      expect(theme.counter, `${id}.counter`).toHaveLength(64);
      expect(theme.bass, `${id}.bass`).toHaveLength(64);
      expect(theme.chords, `${id}.chords`).toHaveLength(16);
      expect(theme.drums, `${id}.drums`).toHaveLength(16);

      for (const n of theme.melody) {
        if (n !== 0) {
          expect(n, `${id}.melody note ${n}`).toBeGreaterThanOrEqual(52);
          expect(n, `${id}.melody note ${n}`).toBeLessThanOrEqual(96);
        }
      }
      for (const n of theme.counter) {
        if (n !== 0) {
          expect(n, `${id}.counter note ${n}`).toBeGreaterThanOrEqual(48);
          expect(n, `${id}.counter note ${n}`).toBeLessThanOrEqual(96);
        }
      }
      for (const n of theme.bass) {
        if (n !== 0) {
          expect(n, `${id}.bass note ${n}`).toBeGreaterThanOrEqual(34);
          expect(n, `${id}.bass note ${n}`).toBeLessThanOrEqual(68);
        }
      }
      for (const chord of theme.chords) {
        expect(chord.length, `${id}.chord size`).toBeGreaterThanOrEqual(3);
        for (const n of chord) {
          expect(n, `${id}.chord note ${n}`).toBeGreaterThanOrEqual(48);
          expect(n, `${id}.chord note ${n}`).toBeLessThanOrEqual(84);
        }
      }
    }
  });

  it('has rich multi-sectional phrasing (Section B differs from Section A)', () => {
    for (const id of ALL_ANIMALS) {
      const theme = BGM_THEMES[id];
      const activeMelody = theme.melody.filter((n) => n > 0);
      const distinctPitches = new Set(activeMelody);
      const activeCounter = theme.counter.filter((n) => n > 0);

      expect(activeMelody.length, `${id}.activeMelody`).toBeGreaterThanOrEqual(24);
      expect(distinctPitches.size, `${id}.distinctPitches`).toBeGreaterThanOrEqual(5);
      expect(activeCounter.length, `${id}.activeCounter`).toBeGreaterThanOrEqual(8);

      const sectionA = theme.melody.slice(0, 16);
      const sectionB = theme.melody.slice(32, 48);
      expect(sectionB, `${id}.sectionB != sectionA`).not.toEqual(sectionA);
    }
  });
});
