import { describe, expect, it } from 'vitest';
import { BGM_THEMES, type BgmThemeId } from '../bgmThemes';

const ALL_THEME_IDS: BgmThemeId[] = [
  'title',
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

function isSemitoneClash(a: number, b: number): boolean {
  const diff = Math.abs(a - b) % 12;
  return diff === 1 || diff === 11;
}

describe('BGM_THEMES (10 consonant 64-step compositions)', () => {
  it('defines themes for title screen plus all 9 animal stages', () => {
    expect(Object.keys(BGM_THEMES).sort()).toEqual([...ALL_THEME_IDS].sort());
  });

  it('has exact step lengths and musically valid MIDI ranges for every theme', () => {
    for (const id of ALL_THEME_IDS) {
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
          expect(n, `${id}.melody note ${n}`).toBeGreaterThanOrEqual(60);
          expect(n, `${id}.melody note ${n}`).toBeLessThanOrEqual(92);
        }
      }
      for (const n of theme.counter) {
        if (n !== 0) {
          expect(n, `${id}.counter note ${n}`).toBeGreaterThanOrEqual(52);
          expect(n, `${id}.counter note ${n}`).toBeLessThanOrEqual(88);
        }
      }
      for (const n of theme.bass) {
        if (n !== 0) {
          expect(n, `${id}.bass note ${n}`).toBeGreaterThanOrEqual(34);
          expect(n, `${id}.bass note ${n}`).toBeLessThanOrEqual(60);
        }
      }
      for (const chord of theme.chords) {
        expect(chord.length, `${id}.chord size`).toBe(3);
        for (const n of chord) {
          expect(n, `${id}.chord note ${n}`).toBeGreaterThanOrEqual(50);
          expect(n, `${id}.chord note ${n}`).toBeLessThanOrEqual(76);
        }
      }
    }
  });

  it('has ZERO semitone clashes inside chords, melody/counter, or strong-beat chord tones', () => {
    for (const id of ALL_THEME_IDS) {
      const theme = BGM_THEMES[id];

      // 1. No semitone rubs inside any chord
      theme.chords.forEach((chord, ci) => {
        for (let i = 0; i < chord.length; i++) {
          for (let j = i + 1; j < chord.length; j++) {
            expect(
              isSemitoneClash(chord[i], chord[j]),
              `${id} chord[${ci}] (${chord.join(',')}) semitone rub ${chord[i]} vs ${chord[j]}`
            ).toBe(false);
          }
        }
      });

      // 2. No simultaneous melody vs counter semitone clashes, and no strong-beat chord clashes
      for (let step = 0; step < 64; step++) {
        const m = theme.melody[step];
        const c = theme.counter[step];
        const chord = theme.chords[Math.floor(step / 4)];

        if (m > 0 && c > 0) {
          expect(
            isSemitoneClash(m, c),
            `${id} step ${step}: melody(${m}) vs counter(${c})`
          ).toBe(false);
        }

        if (step % 2 === 0) {
          for (const ct of chord) {
            if (m > 0) {
              expect(
                isSemitoneClash(m, ct),
                `${id} step ${step}: melody(${m}) vs chord(${ct}) in [${chord.join(',')}]`
              ).toBe(false);
            }
            if (c > 0) {
              expect(
                isSemitoneClash(c, ct),
                `${id} step ${step}: counter(${c}) vs chord(${ct}) in [${chord.join(',')}]`
              ).toBe(false);
            }
          }
        }
      }
    }
  });

  it('has rich multi-sectional phrasing (Section B differs from Section A)', () => {
    for (const id of ALL_THEME_IDS) {
      const theme = BGM_THEMES[id];
      const activeMelody = theme.melody.filter((n) => n > 0);
      const distinctPitches = new Set(activeMelody);
      const activeCounter = theme.counter.filter((n) => n > 0);

      expect(activeMelody.length, `${id}.activeMelody`).toBeGreaterThanOrEqual(24);
      expect(distinctPitches.size, `${id}.distinctPitches`).toBeGreaterThanOrEqual(5);
      expect(activeCounter.length, `${id}.activeCounter`).toBeGreaterThanOrEqual(16);

      const sectionA = theme.melody.slice(0, 16);
      const sectionB = theme.melody.slice(32, 48);
      expect(sectionB, `${id}.sectionB != sectionA`).not.toEqual(sectionA);
    }
  });
});
