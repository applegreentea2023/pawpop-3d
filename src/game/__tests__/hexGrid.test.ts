import { describe, expect, it } from 'vitest';
import {
  BALL_MAX_X,
  BALL_MIN_X,
  DANGER_LINE_Y,
  LAUNCHER_X,
  LAUNCHER_Y,
  MIN_AIM_ANGLE,
  MAX_AIM_ANGLE,
  cellKey,
  computeAimTrajectory,
  computeBeamHits,
  computeSerpentHits,
  findFloatingCells,
  findSnapCell,
  getColsForRow,
  getLowestBubbleY,
  getNeighbors,
  getRemainingColors,
  hexToWorld,
  resolveImpact,
  stepProjectile,
} from '../hexGrid';
import { LEVELS, parseLevelGrid } from '../levels';
import type { BubbleColor, CellBubble, ProjectileState, SpecialType } from '../types';

function makeCell(
  id: number,
  row: number,
  col: number,
  color: BubbleColor,
  special: SpecialType = 'none',
  frostHP = 0
): CellBubble {
  return { id, row, col, color, special, frostHP };
}

function buildGrid(cells: CellBubble[]): Map<string, CellBubble> {
  const m = new Map<string, CellBubble>();
  for (const c of cells) {
    m.set(cellKey(c.row, c.col), c);
  }
  return m;
}

describe('hexGrid geometry', () => {
  it('alternates even/odd column counts accurately', () => {
    expect(getColsForRow(0)).toBe(10);
    expect(getColsForRow(1)).toBe(9);
    expect(getColsForRow(2)).toBe(10);
    expect(getColsForRow(3)).toBe(9);
  });

  it('positions row 0 bubbles symmetrically across x=0', () => {
    const first = hexToWorld(0, 0, 0);
    const last = hexToWorld(0, 9, 0);
    expect(first.x).toBeCloseTo(-4.5, 4);
    expect(last.x).toBeCloseTo(4.5, 4);
    expect(first.y).toBeCloseTo(last.y, 4);
  });

  it('lowers world y consistently when ceilingSteps increases', () => {
    const y0 = hexToWorld(0, 4, 0).y;
    const y1 = hexToWorld(0, 4, 1).y;
    expect(y0 - y1).toBeCloseTo(Math.sqrt(3) * 0.5, 4);
  });

  it('returns valid, mutually symmetric hex neighbors', () => {
    const nEven = getNeighbors(2, 4);
    expect(nEven).toHaveLength(6);
    for (const n of nEven) {
      const back = getNeighbors(n.row, n.col);
      expect(back.some((b) => b.row === 2 && b.col === 4)).toBe(true);
    }

    const nCorner = getNeighbors(0, 0);
    expect(nCorner.every((n) => n.row >= 0 && n.col >= 0)).toBe(true);
  });
});

describe('trajectory, bounce, and snap', () => {
  it('reflects off walls during aim preview and stays inside bounds', () => {
    const grid = buildGrid([makeCell(1, 0, 5, 'pink')]);
    const preview = computeAimTrajectory(grid, LAUNCHER_X, LAUNCHER_Y, 0.78, 0, 2);
    expect(preview.points.length).toBeGreaterThan(2);
    for (const p of preview.points) {
      expect(p.x).toBeGreaterThanOrEqual(BALL_MIN_X - 0.01);
      expect(p.x).toBeLessThanOrEqual(BALL_MAX_X + 0.01);
    }
    expect(preview.landingCell).not.toBeNull();
  });

  it('steps projectile with wall bounce matching preview rules', () => {
    const grid = buildGrid([]);
    const speed = 26;
    const angle = 0.78;
    const proj: ProjectileState = {
      id: 1,
      x: LAUNCHER_X,
      y: LAUNCHER_Y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: 'blue',
      special: 'none',
      bounces: 0,
      trail: [],
      delayTimer: 0,
    };

    let bounced = false;
    for (let i = 0; i < 60; i++) {
      const res = stepProjectile(proj, grid, 0, 0.016, speed);
      if (res.bouncedWall) bounced = true;
      if (res.hit) break;
    }
    expect(bounced).toBe(true);
    expect(proj.bounces).toBe(1);
    expect(proj.vx).toBeLessThan(0);
  });

  it('never snaps into an already occupied cell', () => {
    const target = makeCell(1, 0, 4, 'pink');
    const grid = buildGrid([target]);
    const pos = hexToWorld(0, 4, 0);
    const snap = findSnapCell(grid, pos.x, pos.y, 0);
    expect(snap.row !== 0 || snap.col !== 4).toBe(true);
  });
});

describe('matching, specials, frost, and drops', () => {
  it('pops 3+ matching bubbles and drops newly detached floaters', () => {
    const grid = buildGrid([
      makeCell(0, 0, 0, 'pink'),
      makeCell(1, 0, 1, 'pink'),
      makeCell(2, 1, 0, 'blue'), // hanging beneath pink (0,0) and (0,1)
    ]);
    const snapped = makeCell(3, 1, 1, 'pink');
    const res = resolveImpact(grid, snapped, 0);

    expect(res.pops.length).toBe(3);
    expect(res.drops.length).toBe(1);
    expect(res.drops[0].id).toBe(2);
    expect(grid.size).toBe(0);
  });

  it('triggers bomb blast radius (ring 1) and chain-triggers an adjacent lightning row', () => {
    const grid = buildGrid([
      makeCell(1, 0, 0, 'mint'),
      makeCell(2, 0, 1, 'pink'),
      makeCell(3, 0, 2, 'blue'),
      makeCell(4, 0, 3, 'yellow', 'lightning'), // ring-1 neighbor of bomb at (1, 2)!
      makeCell(5, 0, 8, 'coral'), // far end of row 0 — cleared by lightning chain!
    ]);
    const bombPlaced = makeCell(10, 1, 2, 'coral', 'bomb');
    const res = resolveImpact(grid, bombPlaced, 0);

    expect(res.triggers.some((t) => t.type === 'bomb')).toBe(true);
    expect(res.triggers.some((t) => t.type === 'lightning')).toBe(true);
    expect(res.pops.some((p) => p.id === 5)).toBe(true);
    expect(res.chainCount).toBeGreaterThanOrEqual(2);
  });

  it('cracks frost shell on adjacent match without destroying it immediately', () => {
    const grid = buildGrid([
      makeCell(1, 0, 0, 'pink'),
      makeCell(2, 0, 1, 'pink'),
      makeCell(3, 0, 2, 'pink', 'none', 1), // frosted neighbor!
    ]);
    const snapped = makeCell(4, 1, 0, 'pink');
    const res = resolveImpact(grid, snapped, 0);

    expect(res.pops.length).toBe(3);
    expect(res.cracks.length).toBe(1);
    const frostedNow = grid.get(cellKey(0, 2));
    expect(frostedNow).toBeDefined();
    expect(frostedNow?.frostHP).toBe(0);
  });

  it('rainbow bubble clears every adjacent color cluster', () => {
    const grid = buildGrid([
      makeCell(1, 0, 0, 'pink'),
      makeCell(2, 0, 1, 'pink'),
      makeCell(3, 0, 3, 'blue'),
      makeCell(4, 0, 4, 'blue'),
    ]);
    const rainbow = makeCell(9, 0, 2, 'purple', 'rainbow');
    const res = resolveImpact(grid, rainbow, 0);

    expect(res.triggers.some((t) => t.type === 'rainbow')).toBe(true);
    expect(res.pops.length).toBe(5);
    expect(grid.size).toBe(0);
  });

  it('finds floating islands accurately', () => {
    const grid = buildGrid([
      makeCell(1, 0, 0, 'mint'),
      makeCell(2, 3, 3, 'yellow'),
      makeCell(3, 3, 4, 'pink'),
    ]);
    const floaters = findFloatingCells(grid);
    expect(floaters.map((f) => f.id).sort()).toEqual([2, 3]);
  });

  it('computes Shiba golden bone beam hits along straight path', () => {
    const grid = buildGrid([
      makeCell(1, 0, 4, 'blue'),
      makeCell(2, 0, 5, 'pink'),
      makeCell(3, 0, 0, 'mint'), // far left, out of vertical beam
    ]);
    const beam = computeBeamHits(grid, LAUNCHER_X, LAUNCHER_Y, Math.PI / 2, 0, 0.95, 1);
    const ids = beam.hitCells.map((c) => c.id);
    expect(ids).toContain(1);
    expect(ids).toContain(2);
    expect(ids).not.toContain(3);
  });
});

describe('regression tests: aim parity, green shots & special triggers', () => {
  it('matches aim preview landing cell with actual fixed-step flight across 25 angles & varied frame dt', () => {
    const { grid } = parseLevelGrid(LEVELS[0]);
    const speed = 26;
    const dts = [0.008, 0.016, 0.033, 0.048];

    for (let i = 0; i < 25; i++) {
      const angle = MIN_AIM_ANGLE + ((MAX_AIM_ANGLE - MIN_AIM_ANGLE) * i) / 24;
      const preview = computeAimTrajectory(grid, LAUNCHER_X, LAUNCHER_Y, angle, 0, 4);
      expect(preview.landingCell).not.toBeNull();

      for (const dt of dts) {
        const proj: ProjectileState = {
          id: i,
          x: LAUNCHER_X,
          y: LAUNCHER_Y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: 'mint',
          special: 'none',
          bounces: 0,
          trail: [],
          delayTimer: 0,
          stepRemainder: 0,
        };

        let hitResult: ReturnType<typeof stepProjectile> | null = null;
        for (let frame = 0; frame < 400; frame++) {
          const step = stepProjectile(proj, grid, 0, dt, speed);
          if (step.hit) {
            hitResult = step;
            break;
          }
        }

        expect(hitResult).not.toBeNull();
        const snapped = findSnapCell(
          grid,
          hitResult!.hitX,
          hitResult!.hitY,
          0,
          hitResult!.hitCells,
          hitResult!.hitCeiling
        );
        expect(snapped).toEqual(preview.landingCell);
      }
    }
  });

  it('pops Level 1 bottom mint pair when shooting straight or via wall bounce', () => {
    const baseTarget = hexToWorld(8, 5, 0); // Level 1 row 8: '. . . Y Y M M . . .' -> M at (8,5), (8,6)
    const directAngle = Math.atan2(baseTarget.y - LAUNCHER_Y, baseTarget.x - LAUNCHER_X);
    const { grid } = parseLevelGrid(LEVELS[0]);
    const preview = computeAimTrajectory(grid, LAUNCHER_X, LAUNCHER_Y, directAngle, 0, 4, 'mint', 'none');
    expect(preview.willPop).toBe(true);
    expect(preview.landingCell).not.toBeNull();

    const speed = 26;
    const proj: ProjectileState = {
      id: 1,
      x: LAUNCHER_X,
      y: LAUNCHER_Y,
      vx: Math.cos(directAngle) * speed,
      vy: Math.sin(directAngle) * speed,
      color: 'mint',
      special: 'none',
      bounces: 0,
      trail: [],
      delayTimer: 0,
      stepRemainder: 0,
    };
    let hitResult: ReturnType<typeof stepProjectile> | null = null;
    for (let f = 0; f < 200; f++) {
      const s = stepProjectile(proj, grid, 0, 0.016, speed);
      if (s.hit) {
        hitResult = s;
        break;
      }
    }
    expect(hitResult).not.toBeNull();
    const snap = findSnapCell(grid, hitResult!.hitX, hitResult!.hitY, 0, hitResult!.hitCells, hitResult!.hitCeiling);
    const res = resolveImpact(grid, makeCell(999, snap.row, snap.col, 'mint'), 0);
    expect(res.pops.length).toBeGreaterThanOrEqual(3);

    // Also test a wall-bounce aim onto the bottom mint pair by scanning right-wall bounce angles
    const { grid: grid2 } = parseLevelGrid(LEVELS[0]);
    let foundBouncePop = false;
    for (let a = 0.25; a <= 0.72; a += 0.01) {
      const p = computeAimTrajectory(grid2, LAUNCHER_X, LAUNCHER_Y, a, 0, 4, 'mint', 'none');
      if (p.points.length > 3 && p.willPop && p.landingCell) {
        const testGrid = new Map(grid2);
        const r = resolveImpact(testGrid, makeCell(998, p.landingCell.row, p.landingCell.col, 'mint'), 0);
        if (r.pops.length >= 3) {
          foundBouncePop = true;
          break;
        }
      }
    }
    expect(foundBouncePop).toBe(true);
  });

  it('detonates a seated bomb or lightning on direct contact even without a 3-color match', () => {
    const bombGrid = buildGrid([makeCell(1, 0, 4, 'coral', 'bomb')]);
    const bombRes = resolveImpact(bombGrid, makeCell(2, 1, 4, 'mint'), 0);
    expect(bombRes.triggers.some((t) => t.type === 'bomb')).toBe(true);
    expect(bombRes.pops.length).toBe(2);

    const boltGrid = buildGrid([
      makeCell(1, 0, 3, 'blue', 'lightning'),
      makeCell(2, 0, 8, 'pink'),
    ]);
    const boltRes = resolveImpact(boltGrid, makeCell(3, 1, 3, 'yellow'), 0);
    expect(boltRes.triggers.some((t) => t.type === 'lightning')).toBe(true);
    expect(boltRes.pops.some((p) => p.id === 2)).toBe(true);
  });

  it('rainbow clears TWO disconnected clusters of the same color touching it', () => {
    const grid = buildGrid([
      makeCell(1, 0, 1, 'mint'), // left mint cluster
      makeCell(2, 0, 2, 'mint'),
      makeCell(3, 0, 4, 'mint'), // right disconnected mint cluster
      makeCell(4, 0, 5, 'mint'),
    ]);
    const rainbow = makeCell(9, 0, 3, 'purple', 'rainbow');
    const res = resolveImpact(grid, rainbow, 0);

    expect(res.triggers.some((t) => t.type === 'rainbow')).toBe(true);
    expect(res.pops.length).toBe(5);
    expect(grid.size).toBe(0);
  });

  it('does not falsely count a bomb or lightning as a normal color in a 3-match', () => {
    const grid = buildGrid([
      makeCell(1, 0, 0, 'coral'),
      makeCell(2, 0, 1, 'coral', 'bomb', 1), // frosted bomb should NOT match coral!
    ]);
    const res = resolveImpact(grid, makeCell(3, 1, 0, 'coral'), 0);
    expect(res.pops.length).toBe(0);
    expect(res.triggers.length).toBe(0);

    const boltGrid = buildGrid([
      makeCell(1, 0, 0, 'blue'),
      makeCell(2, 0, 1, 'blue', 'lightning', 1), // frosted lightning should NOT match blue!
    ]);
    const boltRes = resolveImpact(boltGrid, makeCell(3, 1, 0, 'blue'), 0);
    expect(boltRes.pops.length).toBe(0);
    expect(boltRes.triggers.length).toBe(0);
  });

  it('parses all 9 levels (9-11 rows) with exact 10/9 column counts and safe bottom clearance', () => {
    expect(LEVELS).toHaveLength(9);
    expect(LEVELS[5].animalId).toBe('snake');
    expect(LEVELS[6].animalId).toBe('capybara');
    expect(LEVELS[7].animalId).toBe('fox');
    expect(LEVELS[8].animalId).toBe('owl');
    for (const lvl of LEVELS) {
      expect(lvl.layout.length).toBeGreaterThanOrEqual(9);
      expect(lvl.layout.length).toBeLessThanOrEqual(11);
      for (let row = 0; row < lvl.layout.length; row++) {
        const tokens = lvl.layout[row].trim().split(/\s+/);
        expect(tokens.length).toBe(getColsForRow(row));
      }
      const parsed = parseLevelGrid(lvl);
      expect(parsed.grid.size).toBeGreaterThan(45);
      const lowestY = getLowestBubbleY(parsed.grid, 0);
      expect(lowestY).not.toBeNull();
      expect(lowestY!).toBeGreaterThan(DANGER_LINE_Y + 1.2);
    }
  });

  it('getRemainingColors never injects phantom dummy colors from special bubbles (no coral/purple on Level 1)', () => {
    for (const lvl of LEVELS) {
      const { grid } = parseLevelGrid(lvl);
      const remaining = getRemainingColors(grid);
      for (const color of remaining) {
        expect(lvl.colors).toContain(color);
      }
    }
    const lvl1Colors = getRemainingColors(parseLevelGrid(LEVELS[0]).grid);
    expect(lvl1Colors).not.toContain('coral');
    expect(lvl1Colors).not.toContain('purple');
  });

  it('cracks a frosted same-color bubble immediately on direct impact', () => {
    const grid = buildGrid([makeCell(1, 0, 4, 'pink', 'none', 1)]);
    const res = resolveImpact(grid, makeCell(2, 1, 4, 'pink'), 0);
    expect(res.pops.length).toBe(0);
    expect(res.cracks.length).toBe(1);
    expect(grid.get(cellKey(0, 4))?.frostHP).toBe(0);
  });

  it('enforces balanced caps on bomb ring 1, Dog beam (max 6), and Snake serpent (max 7)', () => {
    // Bomb at (2, 4) should NOT reach (0, 4) which is ring 2
    const bombGrid = buildGrid([
      makeCell(1, 0, 4, 'mint'),
      makeCell(2, 1, 4, 'pink'),
      makeCell(3, 2, 3, 'yellow'),
    ]);
    const bombRes = resolveImpact(bombGrid, makeCell(9, 2, 4, 'coral', 'bomb'), 0);
    expect(bombRes.pops.some((p) => p.id === 1)).toBe(false);
    expect(bombRes.pops.some((p) => p.id === 2)).toBe(true);
    expect(bombRes.pops.some((p) => p.id === 3)).toBe(true);

    // Dog beam capped at 6
    const { grid: dogGrid } = parseLevelGrid(LEVELS[1]);
    const beam = computeBeamHits(dogGrid, LAUNCHER_X, LAUNCHER_Y, Math.PI / 2, 0, 0.62, 0, 6);
    expect(beam.hitCells.length).toBeLessThanOrEqual(6);

    // Snake serpent capped at 7
    const { grid: snakeGrid } = parseLevelGrid(LEVELS[5]);
    const serpent = computeSerpentHits(snakeGrid, LAUNCHER_X, LAUNCHER_Y, Math.PI / 2, 0, 0.78, 0.9, 0.64, 0, 7);
    expect(serpent.hitCells.length).toBeLessThanOrEqual(7);
  });

  it('computeSerpentHits traces a bounded S-curve hitting bubbles along its winding path', () => {
    const { grid } = parseLevelGrid(LEVELS[5]);
    const serpent = computeSerpentHits(grid, LAUNCHER_X, LAUNCHER_Y, Math.PI / 2, 0, 0.78, 0.9, 0.64, 0, 7);
    expect(serpent.pathPoints.length).toBeGreaterThan(8);
    for (const p of serpent.pathPoints) {
      expect(p.x).toBeGreaterThanOrEqual(BALL_MIN_X - 0.01);
      expect(p.x).toBeLessThanOrEqual(BALL_MAX_X + 0.01);
    }
    expect(serpent.hitCells.length).toBeGreaterThanOrEqual(4);
  });

  it('pops reliably for ALL 6 bubble colors (pink, blue, yellow, mint, purple, coral)', () => {
    const allColors: BubbleColor[] = ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'];
    for (const color of allColors) {
      const grid = buildGrid([
        makeCell(1, 0, 3, color),
        makeCell(2, 0, 4, color),
      ]);
      const res = resolveImpact(grid, makeCell(3, 1, 3, color), 0);
      expect(res.pops.length).toBe(3);
      expect(res.pops.every((p) => p.color === color)).toBe(true);
      expect(grid.size).toBe(0);
    }
  });

  it('assigns globally unique cell IDs across sequential level loads and restarts', () => {
    const seenIds = new Set<number>();
    const sequence = [0, 1, 2, 3, 4, 5, 0, 1]; // includes restarting Level 1 and Level 2
    for (const idx of sequence) {
      const { grid } = parseLevelGrid(LEVELS[idx]);
      for (const cell of grid.values()) {
        expect(seenIds.has(cell.id)).toBe(false);
        seenIds.add(cell.id);
      }
    }
  });

  it('maps every layout color token (P/B/Y/M/V/C) accurately to its BubbleColor with special === none', () => {
    const tokenToColor: Record<string, BubbleColor> = {
      P: 'pink',
      B: 'blue',
      Y: 'yellow',
      M: 'mint',
      V: 'purple',
      C: 'coral',
    };
    for (const lvl of LEVELS) {
      const { grid } = parseLevelGrid(lvl);
      for (let row = 0; row < lvl.layout.length; row++) {
        const tokens = lvl.layout[row].trim().split(/\s+/);
        for (let col = 0; col < tokens.length; col++) {
          const tok = tokens[col];
          if (!tok || tok === '.') continue;
          const core = tok.endsWith('!') ? tok.slice(0, -1) : tok;
          const cell = grid.get(cellKey(row, col));
          expect(cell).toBeDefined();
          if (tokenToColor[core]) {
            expect(cell!.special).toBe('none');
            expect(cell!.color).toBe(tokenToColor[core]);
          }
        }
      }
    }
  });
});
