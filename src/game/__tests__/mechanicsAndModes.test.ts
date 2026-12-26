import { describe, expect, it } from 'vitest';
import {
  cellKey,
  computeAimTrajectory,
  cycleChameleonBubbles,
  hasClearableBubbles,
  hexToWorld,
  insertEndlessWave,
  resolveImpact,
  resolveRemovalSet,
  stepProjectile,
} from '../hexGrid';
import { allocateCellId, LEVELS, parseLevelGrid } from '../levels';
import { generateDailyLevel, mulberry32 } from '../modes';
import type { CellBubble, ProjectileState } from '../types';

function makeCell(row: number, col: number, color: CellBubble['color'], extra: Partial<CellBubble> = {}): CellBubble {
  return {
    id: allocateCellId(),
    row,
    col,
    color,
    special: 'none',
    frostHP: 0,
    ...extra,
  };
}

describe('New bubble mechanics & game modes', () => {
  it('Chained bubble survives 1st match (chainHP 1->0) and pops on 2nd match', () => {
    const grid = new Map<string, CellBubble>();
    const a = makeCell(0, 0, 'pink', { chainHP: 1 });
    const b = makeCell(0, 1, 'pink');
    grid.set(cellKey(0, 0), a);
    grid.set(cellKey(0, 1), b);

    const shot1 = makeCell(0, 2, 'pink');
    const res1 = resolveImpact(grid, shot1, 0);
    expect(res1.chainBreaks).toHaveLength(1);
    expect(grid.has(cellKey(0, 0))).toBe(true);
    expect(grid.get(cellKey(0, 0))?.chainHP).toBe(0);

    // Build another match with the unlocked bubble
    const c = makeCell(0, 1, 'pink');
    grid.set(cellKey(0, 1), c);
    const shot2 = makeCell(0, 2, 'pink');
    const res2 = resolveImpact(grid, shot2, 0);
    expect(res2.pops.some((p) => p.id === a.id)).toBe(true);
    expect(grid.has(cellKey(0, 0))).toBe(false);
  });

  it('Chameleon bubble cycles colors cleanly across palette', () => {
    const grid = new Map<string, CellBubble>();
    const ch = makeCell(0, 2, 'pink', { chameleon: true });
    grid.set(cellKey(0, 2), ch);
    const shifts = cycleChameleonBubbles(grid, ['pink', 'blue', 'yellow'], 0);
    expect(shifts).toHaveLength(1);
    expect(ch.color).toBe('blue');
    cycleChameleonBubbles(grid, ['pink', 'blue', 'yellow'], 0);
    expect(ch.color).toBe('yellow');
    cycleChameleonBubbles(grid, ['pink', 'blue', 'yellow'], 0);
    expect(ch.color).toBe('pink');
  });

  it('Portal pair teleports aim/projectile cleanly and does not block level win', () => {
    const grid = new Map<string, CellBubble>();
    const p1 = makeCell(4, 2, 'purple', { special: 'portal', portalPair: 'O1' });
    const p2 = makeCell(2, 7, 'purple', { special: 'portal', portalPair: 'O1' });
    grid.set(cellKey(p1.row, p1.col), p1);
    grid.set(cellKey(p2.row, p2.col), p2);

    // Only portals remain -> level is clearable/won!
    expect(hasClearableBubbles(grid)).toBe(false);

    const pos1 = hexToWorld(p1.row, p1.col, 0);
    const aim = computeAimTrajectory(grid, pos1.x, pos1.y - 2.0, Math.PI / 2, 0, 2, 'pink');
    expect(aim.portalJump).toBeDefined();

    const proj: ProjectileState = {
      id: 99,
      x: pos1.x,
      y: pos1.y - 1.2,
      vx: 0,
      vy: 26,
      color: 'pink',
      special: 'none',
      bounces: 0,
      trail: [],
      delayTimer: 0,
    };
    const step = stepProjectile(proj, grid, 0, 0.08, 26);
    expect(step.warpedPortal).toBeDefined();
    expect(step.warpedPortal?.pair).toBe('O1');
  });

  it('Boss bubble absorbs splash/direct damage until HP reaches 0', () => {
    const grid = new Map<string, CellBubble>();
    const boss = makeCell(0, 4, 'coral', { bossHP: 3, bossMaxHP: 3 });
    const n1 = makeCell(0, 3, 'pink');
    grid.set(cellKey(0, 4), boss);
    grid.set(cellKey(0, 3), n1);

    const res1 = resolveRemovalSet(grid, [{ cell: n1, cause: 'match', delayMs: 0 }], 0);
    expect(res1.bossDamages).toHaveLength(1);
    expect(res1.bossDamages[0].remainingHP).toBe(2);
    expect(res1.bossDamages[0].defeated).toBe(false);
    expect(grid.has(cellKey(0, 4))).toBe(true);

    // Direct bomb/ultimate hit deals 2 dmg -> defeats Boss!
    const res2 = resolveRemovalSet(grid, [{ cell: boss, cause: 'ultimate', delayMs: 0 }], 0);
    expect(res2.bossDamages).toHaveLength(1);
    expect(res2.bossDamages[0].defeated).toBe(true);
    expect(grid.has(cellKey(0, 4))).toBe(false);
  });

  it('Daily challenge generator is deterministic per date key and differs across dates', () => {
    const a1 = generateDailyLevel('2026-12-26');
    const a2 = generateDailyLevel('2026-12-26');
    const b1 = generateDailyLevel('2026-12-27');
    expect(a1.layout).toEqual(a2.layout);
    expect(a1.animalId).toBe(a2.animalId);
    expect(a1.layout.join('\n')).not.toEqual(b1.layout.join('\n'));
  });

  it('Endless insertEndlessWave shifts rows +2 preserving parity and spawns rows 0 & 1', () => {
    const grid = new Map<string, CellBubble>();
    const orig = makeCell(0, 2, 'mint');
    grid.set(cellKey(0, 2), orig);
    insertEndlessWave(grid, ['pink', 'blue', 'yellow', 'mint'], 5, allocateCellId, mulberry32(42));
    expect(grid.get(cellKey(2, 2))?.id).toBe(orig.id);
    // Rows 0 and 1 are populated, including a mini-Boss on wave 5!
    const bosses = Array.from(grid.values()).filter((c) => (c.bossHP ?? 0) > 0);
    expect(bosses.length).toBeGreaterThanOrEqual(1);
  });

  it('Levels 7-9 exist with capybara, fox, owl and new mechanics tokens parse cleanly', () => {
    expect(LEVELS).toHaveLength(9);
    expect(LEVELS.slice(6).map((l) => l.animalId)).toEqual(['capybara', 'fox', 'owl']);
    const lvl9 = parseLevelGrid(LEVELS[8]);
    const vals = Array.from(lvl9.grid.values());
    expect(vals.some((c) => c.special === 'portal')).toBe(true);
    expect(vals.some((c) => (c.bossHP ?? 0) >= 4)).toBe(true);
    expect(vals.some((c) => (c.chainHP ?? 0) > 0)).toBe(true);
    expect(vals.some((c) => Boolean(c.chameleon))).toBe(true);
  });
});
