import type {
  AimPreview,
  BossDamageEvent,
  BubbleColor,
  CellBubble,
  ChainBreakEvent,
  ChameleonShiftEvent,
  DropEvent,
  IceCrackEvent,
  PopEvent,
  PortalWarpEvent,
  ProjectileState,
  ResolutionResult,
  SpecialTriggerEvent,
  SpecialType,
} from './types';

export const BUBBLE_RADIUS = 0.5;
export const COLS_EVEN = 10;
export const COLS_ODD = 9;
export const MAX_ROWS = 20;
export const BOARD_WIDTH = 10.0;
export const LEFT_WALL = -5.0;
export const RIGHT_WALL = 5.0;
export const BALL_MIN_X = -4.5;
export const BALL_MAX_X = 4.5;
export const ROW_SPACING = BUBBLE_RADIUS * Math.sqrt(3);
export const TOP_BASE_Y = 7.2;
export const DANGER_LINE_Y = -3.55;
export const LAUNCHER_X = 0;
export const LAUNCHER_Y = -5.55;
export const COLLISION_DIST = BUBBLE_RADIUS * 2 * 0.88;
export const MIN_AIM_ANGLE = 0.18;
export const MAX_AIM_ANGLE = Math.PI - 0.18;

const SIM_STEP = 0.05;

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function getColsForRow(row: number): number {
  return row % 2 === 0 ? COLS_EVEN : COLS_ODD;
}

export function getCeilingY(ceilingSteps: number): number {
  return TOP_BASE_Y - ceilingSteps * ROW_SPACING;
}

export function hexToWorld(row: number, col: number, ceilingSteps: number): { x: number; y: number } {
  const rowOffset = row % 2 === 0 ? -4.5 : -4.0;
  const x = rowOffset + col * (BUBBLE_RADIUS * 2);
  const y = getCeilingY(ceilingSteps) - BUBBLE_RADIUS - row * ROW_SPACING;
  return { x, y };
}

export function isValidCell(row: number, col: number): boolean {
  if (row < 0 || row >= MAX_ROWS) return false;
  return col >= 0 && col < getColsForRow(row);
}

export function getNeighbors(row: number, col: number): Array<{ row: number; col: number }> {
  const even = row % 2 === 0;
  const offsets: Array<[number, number]> = even
    ? [
        [0, -1],
        [0, 1],
        [-1, -1],
        [-1, 0],
        [1, -1],
        [1, 0],
      ]
    : [
        [0, -1],
        [0, 1],
        [-1, 0],
        [-1, 1],
        [1, 0],
        [1, 1],
      ];

  const result: Array<{ row: number; col: number }> = [];
  for (const [dr, dc] of offsets) {
    const nr = row + dr;
    const nc = col + dc;
    if (isValidCell(nr, nc)) {
      result.push({ row: nr, col: nc });
    }
  }
  return result;
}

export function getHexDistanceCells(
  startRow: number,
  startCol: number,
  maxRing: number
): Array<{ row: number; col: number; dist: number }> {
  const visited = new Set<string>([cellKey(startRow, startCol)]);
  const queue: Array<{ row: number; col: number; dist: number }> = [
    { row: startRow, col: startCol, dist: 0 },
  ];
  const result: Array<{ row: number; col: number; dist: number }> = [];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    result.push(curr);
    if (curr.dist >= maxRing) continue;
    for (const n of getNeighbors(curr.row, curr.col)) {
      const k = cellKey(n.row, n.col);
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ row: n.row, col: n.col, dist: curr.dist + 1 });
      }
    }
  }
  return result;
}

export function findSnapCell(
  grid: Map<string, CellBubble>,
  contactX: number,
  contactY: number,
  ceilingSteps: number,
  hitCells?: CellBubble[],
  hitCeiling?: boolean
): { row: number; col: number } {
  // 1. Prioritize unoccupied valid neighbors of the exact bubble(s) struck
  if (hitCells && hitCells.length > 0) {
    const seen = new Set<string>();
    let bestNeighbor: { row: number; col: number } | null = null;
    let bestNeighborDist = Infinity;

    for (const hitCell of hitCells) {
      for (const n of getNeighbors(hitCell.row, hitCell.col)) {
        const nk = cellKey(n.row, n.col);
        if (seen.has(nk) || grid.has(nk)) continue;
        seen.add(nk);
        const pos = hexToWorld(n.row, n.col, ceilingSteps);
        const dx = pos.x - contactX;
        const dy = pos.y - contactY;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestNeighborDist) {
          bestNeighborDist = distSq;
          bestNeighbor = n;
        }
      }
    }

    if (bestNeighbor) return bestNeighbor;
  }

  // 2. Ceiling hit: pick closest unoccupied cell in row 0
  if (hitCeiling) {
    let bestTop: { row: number; col: number } | null = null;
    let bestTopDist = Infinity;
    const cols = getColsForRow(0);
    for (let col = 0; col < cols; col++) {
      if (grid.has(cellKey(0, col))) continue;
      const pos = hexToWorld(0, col, ceilingSteps);
      const dx = pos.x - contactX;
      const dy = pos.y - contactY;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestTopDist) {
        bestTopDist = distSq;
        bestTop = { row: 0, col };
      }
    }
    if (bestTop) return bestTop;
  }

  // 3. Fallback: nearest anchored unoccupied valid cell (or any empty cell if board empty)
  const hasAny = grid.size > 0;
  let bestAnchored: { row: number; col: number } | null = null;
  let bestAnchoredDist = Infinity;
  let bestAny: { row: number; col: number } | null = null;
  let bestAnyDist = Infinity;

  for (let row = 0; row < MAX_ROWS; row++) {
    const cols = getColsForRow(row);
    for (let col = 0; col < cols; col++) {
      if (grid.has(cellKey(row, col))) continue;
      const pos = hexToWorld(row, col, ceilingSteps);
      const dx = pos.x - contactX;
      const dy = pos.y - contactY;
      const distSq = dx * dx + dy * dy;

      if (distSq < bestAnyDist) {
        bestAnyDist = distSq;
        bestAny = { row, col };
      }

      if (!hasAny || row === 0) {
        if (distSq < bestAnchoredDist) {
          bestAnchoredDist = distSq;
          bestAnchored = { row, col };
        }
      } else {
        const neighbors = getNeighbors(row, col);
        const touchesOccupied = neighbors.some((n) => grid.has(cellKey(n.row, n.col)));
        if (touchesOccupied && distSq < bestAnchoredDist) {
          bestAnchoredDist = distSq;
          bestAnchored = { row, col };
        }
      }
    }
  }

  return bestAnchored ?? bestAny ?? { row: 0, col: 0 };
}

function clampAngle(angle: number): number {
  return Math.max(MIN_AIM_ANGLE, Math.min(MAX_AIM_ANGLE, angle));
}

function findCollision(
  x: number,
  y: number,
  grid: Map<string, CellBubble>,
  ceilingSteps: number
): { hit: boolean; hitCeiling: boolean; hitCells: CellBubble[] } {
  const ceilingY = getCeilingY(ceilingSteps) - BUBBLE_RADIUS;
  const hitCeiling = y >= ceilingY;
  const hitCells: CellBubble[] = [];

  const distSqLimit = COLLISION_DIST * COLLISION_DIST;
  for (const cell of grid.values()) {
    if (cell.special === 'portal') continue;
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    const dx = x - pos.x;
    const dy = y - pos.y;
    if (dx * dx + dy * dy <= distSqLimit) {
      hitCells.push(cell);
    }
  }
  return { hit: hitCeiling || hitCells.length > 0, hitCeiling, hitCells };
}

function findPortalWarp(
  x: number,
  y: number,
  grid: Map<string, CellBubble>,
  ceilingSteps: number,
  warpedPairs: Set<string>
): { entry: CellBubble; exit: CellBubble; from: { x: number; y: number }; to: { x: number; y: number } } | null {
  const portalDistSq = (BUBBLE_RADIUS * 1.15) * (BUBBLE_RADIUS * 1.15);
  for (const cell of grid.values()) {
    if (cell.special !== 'portal' || !cell.portalPair || warpedPairs.has(cell.portalPair)) continue;
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    const dx = x - pos.x;
    const dy = y - pos.y;
    if (dx * dx + dy * dy <= portalDistSq) {
      for (const twin of grid.values()) {
        if (twin.special === 'portal' && twin.portalPair === cell.portalPair && twin.id !== cell.id) {
          return {
            entry: cell,
            exit: twin,
            from: pos,
            to: hexToWorld(twin.row, twin.col, ceilingSteps),
          };
        }
      }
    }
  }
  return null;
}

export function hasClearableBubbles(grid: Map<string, CellBubble>): boolean {
  for (const cell of grid.values()) {
    if (cell.special !== 'portal') return true;
  }
  return false;
}

function wouldLandingPop(
  grid: Map<string, CellBubble>,
  landingCell: { row: number; col: number },
  color: BubbleColor,
  special: SpecialType
): boolean {
  if (special !== 'none') return true;

  const startKey = cellKey(landingCell.row, landingCell.col);
  const visited = new Set<string>([startKey]);
  const queue: Array<{ row: number; col: number }> = [landingCell];
  let count = 1;

  // Direct neighbor unfrosted special triggers immediately
  for (const n of getNeighbors(landingCell.row, landingCell.col)) {
    const nc = grid.get(cellKey(n.row, n.col));
    if (nc && nc.frostHP === 0 && nc.special !== 'none') {
      return true;
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const n of getNeighbors(curr.row, curr.col)) {
      const nk = cellKey(n.row, n.col);
      if (visited.has(nk)) continue;
      const nc = grid.get(nk);
      if (!nc || nc.frostHP > 0 || nc.special === 'portal') continue;
      if ((nc.special === 'none' && nc.color === color) || nc.special === 'rainbow') {
        visited.add(nk);
        count++;
        if (count >= 3) return true;
        queue.push(n);
      }
    }
  }
  return false;
}

export function computeAimTrajectory(
  grid: Map<string, CellBubble>,
  originX: number,
  originY: number,
  angle: number,
  ceilingSteps: number,
  maxBounces = 4,
  previewColor?: BubbleColor,
  previewSpecial: SpecialType = 'none'
): AimPreview {
  const safeAngle = clampAngle(angle);
  let x = originX;
  let y = originY;
  let dx = Math.cos(safeAngle);
  let dy = Math.sin(safeAngle);
  let bounces = 0;

  const points: Array<{ x: number; y: number }> = [{ x, y }];
  let hit = false;
  let contactX = x;
  let contactY = y;
  let hitCells: CellBubble[] = [];
  let hitCeiling = false;
  let steps = 0;
  const maxSteps = 760;
  const warpedPairs = new Set<string>();
  let portalJump: AimPreview['portalJump'];

  while (steps < maxSteps) {
    steps++;
    const prevX = x;
    const prevY = y;
    x += dx * SIM_STEP;
    y += dy * SIM_STEP;

    if (x <= BALL_MIN_X) {
      x = BALL_MIN_X + (BALL_MIN_X - x);
      dx = Math.abs(dx);
      bounces++;
      points.push({ x, y });
      if (bounces > maxBounces) break;
    } else if (x >= BALL_MAX_X) {
      x = BALL_MAX_X - (x - BALL_MAX_X);
      dx = -Math.abs(dx);
      bounces++;
      points.push({ x, y });
      if (bounces > maxBounces) break;
    }

    const warp = findPortalWarp(x, y, grid, ceilingSteps, warpedPairs);
    if (warp && warp.entry.portalPair) {
      warpedPairs.add(warp.entry.portalPair);
      points.push({ x: warp.from.x, y: warp.from.y });
      x = Math.max(BALL_MIN_X + 0.1, Math.min(BALL_MAX_X - 0.1, warp.to.x + dx * BUBBLE_RADIUS * 1.32));
      y = warp.to.y + dy * BUBBLE_RADIUS * 1.32;
      portalJump = { from: warp.from, to: { x, y } };
      points.push({ x, y });
      continue;
    }

    const col = findCollision(x, y, grid, ceilingSteps);
    if (col.hit) {
      hit = true;
      contactX = (prevX + x) * 0.5;
      contactY = (prevY + y) * 0.5;
      hitCells = col.hitCells;
      hitCeiling = col.hitCeiling;
      points.push({ x: contactX, y: contactY });
      break;
    }

    if (steps % 4 === 0) {
      points.push({ x, y });
    }
  }

  const hitPoint = { x: hit ? contactX : x, y: hit ? contactY : y };
  const landingCell = hit
    ? findSnapCell(grid, contactX, contactY, ceilingSteps, hitCells, hitCeiling)
    : null;
  const willPop =
    landingCell && previewColor
      ? wouldLandingPop(grid, landingCell, previewColor, previewSpecial)
      : false;

  return {
    points,
    landingCell,
    hitPoint,
    isBeam: false,
    beamHitPositions: [],
    willPop,
    portalJump,
  };
}

export function computeBeamHits(
  grid: Map<string, CellBubble>,
  originX: number,
  originY: number,
  angle: number,
  ceilingSteps: number,
  beamRadius = 0.62,
  maxBounces = 0,
  maxHits = 6
): {
  pathPoints: Array<{ x: number; y: number }>;
  hitCells: CellBubble[];
} {
  const safeAngle = clampAngle(angle);
  let x = originX;
  let y = originY;
  let dx = Math.cos(safeAngle);
  let dy = Math.sin(safeAngle);
  let bounces = 0;
  const ceilingTop = getCeilingY(ceilingSteps) - 0.1;

  const pathPoints: Array<{ x: number; y: number }> = [{ x, y }];
  let steps = 0;
  const maxSteps = 520;

  while (steps < maxSteps) {
    steps++;
    x += dx * SIM_STEP;
    y += dy * SIM_STEP;

    if (x <= BALL_MIN_X) {
      x = BALL_MIN_X;
      pathPoints.push({ x, y });
      if (bounces >= maxBounces) break;
      dx = Math.abs(dx);
      bounces++;
    } else if (x >= BALL_MAX_X) {
      x = BALL_MAX_X;
      pathPoints.push({ x, y });
      if (bounces >= maxBounces) break;
      dx = -Math.abs(dx);
      bounces++;
    }

    if (y >= ceilingTop) {
      y = ceilingTop;
      pathPoints.push({ x, y });
      break;
    }
  }

  const last = pathPoints[pathPoints.length - 1];
  if (last.x !== x || last.y !== y) {
    pathPoints.push({ x, y });
  }

  // Distance from point to segment for each cell
  const hitCellsWithDist: Array<{ cell: CellBubble; progress: number }> = [];
  const radSq = beamRadius * beamRadius;

  for (const cell of grid.values()) {
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    let bestProgress = Infinity;
    let accumLen = 0;

    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLenSq = vx * vx + vy * vy;
      const segLen = Math.sqrt(segLenSq);
      if (segLenSq < 1e-6) continue;
      let t = ((pos.x - a.x) * vx + (pos.y - a.y) * vy) / segLenSq;
      t = Math.max(0, Math.min(1, t));
      const cx = a.x + t * vx;
      const cy = a.y + t * vy;
      const dSq = (pos.x - cx) * (pos.x - cx) + (pos.y - cy) * (pos.y - cy);
      if (dSq <= radSq) {
        bestProgress = Math.min(bestProgress, accumLen + t * segLen);
      }
      accumLen += segLen;
    }

    if (bestProgress < Infinity) {
      hitCellsWithDist.push({ cell, progress: bestProgress });
    }
  }

  hitCellsWithDist.sort((a, b) => a.progress - b.progress);
  const limited = maxHits > 0 ? hitCellsWithDist.slice(0, maxHits) : hitCellsWithDist;
  return {
    pathPoints,
    hitCells: limited.map((h) => h.cell),
  };
}

export function stepProjectile(
  proj: ProjectileState,
  grid: Map<string, CellBubble>,
  ceilingSteps: number,
  dt: number,
  speed = 26
): {
  hit: boolean;
  hitX: number;
  hitY: number;
  hitCells: CellBubble[];
  hitCeiling: boolean;
  bouncedWall: boolean;
  warpedPortal?: PortalWarpEvent;
} {
  proj.stepRemainder = (proj.stepRemainder ?? 0) + speed * dt;
  let bouncedWall = false;
  let warpedPortal: PortalWarpEvent | undefined;
  if (!proj.warpedPortals) proj.warpedPortals = [];
  const warpedSet = new Set(proj.warpedPortals);

  while (proj.stepRemainder >= SIM_STEP) {
    proj.stepRemainder -= SIM_STEP;
    const mag = Math.hypot(proj.vx, proj.vy) || 1;
    const dirX = proj.vx / mag;
    const dirY = proj.vy / mag;
    const prevX = proj.x;
    const prevY = proj.y;
    proj.x += dirX * SIM_STEP;
    proj.y += dirY * SIM_STEP;

    if (proj.x <= BALL_MIN_X) {
      proj.x = BALL_MIN_X + (BALL_MIN_X - proj.x);
      proj.vx = Math.abs(proj.vx);
      proj.bounces++;
      bouncedWall = true;
    } else if (proj.x >= BALL_MAX_X) {
      proj.x = BALL_MAX_X - (proj.x - BALL_MAX_X);
      proj.vx = -Math.abs(proj.vx);
      proj.bounces++;
      bouncedWall = true;
    }

    const warp = findPortalWarp(proj.x, proj.y, grid, ceilingSteps, warpedSet);
    if (warp && warp.entry.portalPair) {
      warpedSet.add(warp.entry.portalPair);
      proj.warpedPortals.push(warp.entry.portalPair);
      proj.x = Math.max(BALL_MIN_X + 0.1, Math.min(BALL_MAX_X - 0.1, warp.to.x + dirX * BUBBLE_RADIUS * 1.32));
      proj.y = warp.to.y + dirY * BUBBLE_RADIUS * 1.32;
      proj.trail = [{ x: proj.x, y: proj.y }];
      warpedPortal = {
        pair: warp.entry.portalPair,
        fromX: warp.from.x,
        fromY: warp.from.y,
        toX: warp.to.x,
        toY: warp.to.y,
      };
      continue;
    }

    const col = findCollision(proj.x, proj.y, grid, ceilingSteps);
    if (col.hit) {
      return {
        hit: true,
        hitX: (prevX + proj.x) * 0.5,
        hitY: (prevY + proj.y) * 0.5,
        hitCells: col.hitCells,
        hitCeiling: col.hitCeiling,
        bouncedWall,
        warpedPortal,
      };
    }
  }

  proj.trail.push({ x: proj.x, y: proj.y });
  if (proj.trail.length > 14) {
    proj.trail.shift();
  }

  return {
    hit: false,
    hitX: proj.x,
    hitY: proj.y,
    hitCells: [],
    hitCeiling: false,
    bouncedWall,
    warpedPortal,
  };
}

export function findFloatingCells(grid: Map<string, CellBubble>): CellBubble[] {
  const connected = new Set<string>();
  const queue: CellBubble[] = [];

  for (const cell of grid.values()) {
    if (cell.row === 0) {
      const k = cellKey(cell.row, cell.col);
      connected.add(k);
      queue.push(cell);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const n of getNeighbors(curr.row, curr.col)) {
      const nk = cellKey(n.row, n.col);
      if (!connected.has(nk) && grid.has(nk)) {
        connected.add(nk);
        queue.push(grid.get(nk)!);
      }
    }
  }

  const floating: CellBubble[] = [];
  for (const [k, cell] of grid.entries()) {
    // Portals stay anchored as stage fixtures so clearing around them doesn't orphan their twin!
    if (cell.special === 'portal') continue;
    if (!connected.has(k)) {
      floating.push(cell);
    }
  }
  return floating;
}

function collectColorCluster(
  grid: Map<string, CellBubble>,
  startRow: number,
  startCol: number,
  targetColor: BubbleColor,
  allowRainbowBridge = true
): CellBubble[] {
  const startKey = cellKey(startRow, startCol);
  const startCell = grid.get(startKey);
  if (!startCell) return [];

  const visited = new Set<string>([startKey]);
  const queue: CellBubble[] = [startCell];
  const cluster: CellBubble[] = [];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    cluster.push(curr);

    for (const n of getNeighbors(curr.row, curr.col)) {
      const nk = cellKey(n.row, n.col);
      if (visited.has(nk)) continue;
      const neighbor = grid.get(nk);
      if (!neighbor) continue;
      if (neighbor.frostHP > 0) continue;

      const matchesColor = neighbor.special === 'none' && neighbor.color === targetColor;
      const isRainbow = allowRainbowBridge && neighbor.special === 'rainbow';
      if (matchesColor || isRainbow) {
        visited.add(nk);
        queue.push(neighbor);
      }
    }
  }

  return cluster;
}

/**
 * Shared resolution engine that removes `seedCells`, runs chain reactions for
 * any triggered bomb/rainbow/lightning bubbles, cracks adjacent frost shells,
 * and drops floating clusters.
 */
export function resolveRemovalSet(
  grid: Map<string, CellBubble>,
  initialSeeds: Array<{ cell: CellBubble; cause: PopEvent['cause']; delayMs: number }>,
  ceilingSteps: number,
  extraTriggers: SpecialTriggerEvent[] = [],
  crackAdjacentToMatched = true
): ResolutionResult {
  const pops: PopEvent[] = [];
  const triggers: SpecialTriggerEvent[] = [...extraTriggers];
  const crackedKeys = new Set<string>();
  const cracks: IceCrackEvent[] = [];
  const chainBreaks: ChainBreakEvent[] = [];
  const bossDamages: BossDamageEvent[] = [];
  const damagedBossIds = new Set<number>();
  const toRemove = new Map<string, { cell: CellBubble; cause: PopEvent['cause']; delayMs: number }>();
  const specialActivated = new Set<string>();
  const specialQueue: Array<{ cell: CellBubble; baseDelay: number }> = [];

  let chainCount = 0;

  const scheduleRemoval = (
    cell: CellBubble,
    cause: PopEvent['cause'],
    delayMs: number,
    canChainSpecial = true
  ) => {
    if (cell.special === 'portal') return;
    const k = cellKey(cell.row, cell.col);
    const existing = toRemove.get(k);
    if (!existing) {
      toRemove.set(k, { cell, cause, delayMs });
      if (canChainSpecial && cell.special !== 'none' && !cell.chainHP && !cell.bossHP && !specialActivated.has(k)) {
        specialQueue.push({ cell, baseDelay: delayMs });
      }
    } else if (delayMs < existing.delayMs) {
      existing.delayMs = delayMs;
    }
  };

  for (const seed of initialSeeds) {
    scheduleRemoval(seed.cell, seed.cause, seed.delayMs, true);
  }

  // Also check if any neighbor of a direct match is a seated special bubble (bomb/lightning/rainbow)
  if (crackAdjacentToMatched) {
    for (const seed of initialSeeds) {
      if (seed.cause === 'match') {
        for (const n of getNeighbors(seed.cell.row, seed.cell.col)) {
          const nk = cellKey(n.row, n.col);
          const nc = grid.get(nk);
          if (nc && nc.special !== 'none' && nc.special !== 'portal' && nc.frostHP === 0 && !nc.chainHP && !specialActivated.has(nk)) {
            scheduleRemoval(nc, nc.special, seed.delayMs + 110, true);
          }
        }
      }
    }
  }

  // Process special chain reactions
  while (specialQueue.length > 0) {
    const { cell, baseDelay } = specialQueue.shift()!;
    const k = cellKey(cell.row, cell.col);
    if (specialActivated.has(k)) continue;
    specialActivated.add(k);
    chainCount++;

    const worldPos = hexToWorld(cell.row, cell.col, ceilingSteps);

    if (cell.special === 'bomb') {
      triggers.push({ type: 'bomb', x: worldPos.x, y: worldPos.y, row: cell.row });
      // Balanced crisp blast: center + 6 immediate hex neighbors (ring 1)
      const blastCells = getHexDistanceCells(cell.row, cell.col, 1);
      for (const b of blastCells) {
        const bk = cellKey(b.row, b.col);
        const bc = grid.get(bk);
        if (bc) {
          scheduleRemoval(bc, 'bomb', baseDelay + 45 + b.dist * 42, true);
        }
      }
    } else if (cell.special === 'lightning') {
      triggers.push({ type: 'lightning', x: worldPos.x, y: worldPos.y, row: cell.row });
      const cols = getColsForRow(cell.row);
      for (let col = 0; col < cols; col++) {
        const lk = cellKey(cell.row, col);
        const lc = grid.get(lk);
        if (lc) {
          const dist = Math.abs(col - cell.col);
          scheduleRemoval(lc, 'lightning', baseDelay + 35 + dist * 28, true);
        }
      }
    } else if (cell.special === 'rainbow') {
      const targets: Array<{ x: number; y: number; color: BubbleColor }> = [];
      const visitedCells = new Set<string>();
      for (const n of getNeighbors(cell.row, cell.col)) {
        const nk = cellKey(n.row, n.col);
        const nc = grid.get(nk);
        if (!nc || nc.frostHP > 0 || visitedCells.has(nk)) continue;
        if (nc.special !== 'none') {
          visitedCells.add(nk);
          scheduleRemoval(nc, 'rainbow', baseDelay + 60, true);
          const np = hexToWorld(nc.row, nc.col, ceilingSteps);
          targets.push({ x: np.x, y: np.y, color: nc.color });
          continue;
        }
        const cluster = collectColorCluster(grid, nc.row, nc.col, nc.color, true);
        cluster.forEach((cc, idx) => {
          const ck = cellKey(cc.row, cc.col);
          if (visitedCells.has(ck)) return;
          visitedCells.add(ck);
          scheduleRemoval(cc, 'rainbow', baseDelay + 40 + idx * 24, true);
          const cp = hexToWorld(cc.row, cc.col, ceilingSteps);
          targets.push({ x: cp.x, y: cp.y, color: cc.color });
        });
      }
      triggers.push({
        type: 'rainbow',
        x: worldPos.x,
        y: worldPos.y,
        targets,
      });
    }
  }

  // Crack frosted neighbors & deal 1 splash damage to adjacent Boss bubbles!
  if (crackAdjacentToMatched) {
    for (const entry of toRemove.values()) {
      for (const n of getNeighbors(entry.cell.row, entry.cell.col)) {
        const nk = cellKey(n.row, n.col);
        if (toRemove.has(nk) || crackedKeys.has(nk)) continue;
        const nc = grid.get(nk);
        if (!nc) continue;
        if (nc.frostHP > 0) {
          nc.frostHP = Math.max(0, nc.frostHP - 1);
          crackedKeys.add(nk);
          const np = hexToWorld(nc.row, nc.col, ceilingSteps);
          cracks.push({ row: nc.row, col: nc.col, x: np.x, y: np.y });
        } else if (nc.bossHP && nc.bossHP > 0 && !damagedBossIds.has(nc.id)) {
          damagedBossIds.add(nc.id);
          nc.bossHP = Math.max(0, nc.bossHP - 1);
          const np = hexToWorld(nc.row, nc.col, ceilingSteps);
          const defeated = nc.bossHP <= 0;
          bossDamages.push({
            id: nc.id,
            row: nc.row,
            col: nc.col,
            x: np.x,
            y: np.y,
            remainingHP: nc.bossHP,
            maxHP: nc.bossMaxHP ?? 3,
            defeated,
          });
          if (defeated) {
            pops.push({
              id: nc.id,
              row: nc.row,
              col: nc.col,
              x: np.x,
              y: np.y,
              color: nc.color,
              special: nc.special,
              delayMs: entry.delayMs + 60,
              cause: 'boss',
            });
            grid.delete(nk);
          }
        }
      }
    }
  }

  // Commit removals (respecting 2-hit Chained bubbles & multi-HP Boss bubbles!)
  for (const [k, entry] of toRemove.entries()) {
    const cell = entry.cell;
    if (cell.special === 'portal') continue;
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);

    if (cell.chainHP && cell.chainHP > 0) {
      cell.chainHP = Math.max(0, cell.chainHP - 1);
      chainBreaks.push({ row: cell.row, col: cell.col, x: pos.x, y: pos.y });
      continue;
    }

    if (cell.bossHP && cell.bossHP > 0) {
      if (damagedBossIds.has(cell.id)) continue;
      damagedBossIds.add(cell.id);
      const dmg = entry.cause === 'bomb' || entry.cause === 'ultimate' || entry.cause === 'lightning' ? 2 : 1;
      cell.bossHP = Math.max(0, cell.bossHP - dmg);
      const defeated = cell.bossHP <= 0;
      bossDamages.push({
        id: cell.id,
        row: cell.row,
        col: cell.col,
        x: pos.x,
        y: pos.y,
        remainingHP: cell.bossHP,
        maxHP: cell.bossMaxHP ?? 3,
        defeated,
      });
      if (!defeated) continue;
      pops.push({
        id: cell.id,
        row: cell.row,
        col: cell.col,
        x: pos.x,
        y: pos.y,
        color: cell.color,
        special: cell.special,
        delayMs: entry.delayMs,
        cause: 'boss',
      });
      grid.delete(k);
      continue;
    }

    pops.push({
      id: cell.id,
      row: cell.row,
      col: cell.col,
      x: pos.x,
      y: pos.y,
      color: cell.color,
      special: cell.special,
      delayMs: entry.delayMs,
      cause: entry.cause,
    });
    grid.delete(k);
  }

  pops.sort((a, b) => a.delayMs - b.delayMs);

  // Drop floating bubbles
  const floatingCells = findFloatingCells(grid);
  const drops: DropEvent[] = [];
  for (const fc of floatingCells) {
    const fk = cellKey(fc.row, fc.col);
    grid.delete(fk);
    const pos = hexToWorld(fc.row, fc.col, ceilingSteps);
    const spread = ((fc.col - 4.5) * 0.45) + (Math.random() - 0.5) * 1.4;
    drops.push({
      id: fc.id,
      x: pos.x,
      y: pos.y,
      color: fc.color,
      special: fc.special,
      vx: spread,
      vy: 2.2 + Math.random() * 2.5,
    });
  }

  return { pops, drops, cracks, chainBreaks, bossDamages, triggers, chainCount };
}

export function resolveImpact(
  grid: Map<string, CellBubble>,
  snapped: CellBubble,
  ceilingSteps: number
): ResolutionResult {
  const k = cellKey(snapped.row, snapped.col);
  grid.set(k, snapped);

  // Special projectile directly activates!
  if (snapped.special !== 'none' && snapped.special !== 'portal') {
    return resolveRemovalSet(
      grid,
      [{ cell: snapped, cause: snapped.special, delayMs: 0 }],
      ceilingSteps,
      [],
      true
    );
  }

  // Standard color match (also checks if adjacent to a seated rainbow!)
  const cluster = collectColorCluster(grid, snapped.row, snapped.col, snapped.color, true);
  if (cluster.length >= 3) {
    const startPos = hexToWorld(snapped.row, snapped.col, ceilingSteps);
    const seeds = cluster.map((cell) => {
      const cp = hexToWorld(cell.row, cell.col, ceilingSteps);
      const dist = Math.hypot(cp.x - startPos.x, cp.y - startPos.y);
      return {
        cell,
        cause: 'match' as const,
        delayMs: Math.round(dist * 28),
      };
    });
    return resolveRemovalSet(grid, seeds, ceilingSteps, [], true);
  }

  // If no 3-match, check if touching any unfrosted seated special bubble (bomb / lightning / rainbow)
  const adjacentSpecials = getNeighbors(snapped.row, snapped.col)
    .map((n) => grid.get(cellKey(n.row, n.col)))
    .filter((c): c is CellBubble => Boolean(c && c.special !== 'none' && c.frostHP === 0));

  if (adjacentSpecials.length > 0) {
    return resolveRemovalSet(
      grid,
      adjacentSpecials.map((s) => ({ cell: s, cause: s.special as PopEvent['cause'], delayMs: 0 })),
      ceilingSteps,
      [],
      true
    );
  }

  // Direct same-color hit on frosted bubble cracks its ice shell immediately!
  const directCracks: IceCrackEvent[] = [];
  for (const n of getNeighbors(snapped.row, snapped.col)) {
    const nc = grid.get(cellKey(n.row, n.col));
    if (nc && nc.frostHP > 0 && nc.special === 'none' && nc.color === snapped.color) {
      nc.frostHP = Math.max(0, nc.frostHP - 1);
      const np = hexToWorld(nc.row, nc.col, ceilingSteps);
      directCracks.push({ row: nc.row, col: nc.col, x: np.x, y: np.y });
    }
  }
  if (directCracks.length > 0) {
    return { pops: [], drops: [], cracks: directCracks, chainBreaks: [], bossDamages: [], triggers: [], chainCount: 0 };
  }

  // No pop — bubble simply rests in place
  return { pops: [], drops: [], cracks: [], chainBreaks: [], bossDamages: [], triggers: [], chainCount: 0 };
}

/**
 * Balanced Bunny ultimate orb: pops only ONE adjacent matching color cluster
 * (the largest unfrosted normal neighbor cluster) instead of wiping every color around it.
 */
export function resolveSingleClusterRainbow(
  grid: Map<string, CellBubble>,
  snapped: CellBubble,
  ceilingSteps: number
): ResolutionResult {
  const k = cellKey(snapped.row, snapped.col);
  const orbCell: CellBubble = { ...snapped, special: 'none' };
  grid.set(k, orbCell);

  let bestCluster: CellBubble[] = [];
  const seenColors = new Set<BubbleColor>();
  for (const n of getNeighbors(orbCell.row, orbCell.col)) {
    const nc = grid.get(cellKey(n.row, n.col));
    if (!nc || nc.frostHP > 0 || nc.special !== 'none' || seenColors.has(nc.color)) continue;
    seenColors.add(nc.color);
    const cl = collectColorCluster(grid, nc.row, nc.col, nc.color, false);
    if (cl.length > bestCluster.length) {
      bestCluster = cl;
    }
  }

  const worldPos = hexToWorld(orbCell.row, orbCell.col, ceilingSteps);
  const trigger: SpecialTriggerEvent = {
    type: 'rainbow',
    x: worldPos.x,
    y: worldPos.y,
    targets: bestCluster.map((c) => {
      const p = hexToWorld(c.row, c.col, ceilingSteps);
      return { x: p.x, y: p.y, color: c.color };
    }),
  };

  if (bestCluster.length === 0) {
    return resolveRemovalSet(
      grid,
      [{ cell: orbCell, cause: 'ultimate', delayMs: 0 }],
      ceilingSteps,
      [trigger],
      true
    );
  }

  const seeds = [
    { cell: orbCell, cause: 'ultimate' as const, delayMs: 0 },
    ...bestCluster.map((c, idx) => ({
      cell: c,
      cause: 'ultimate' as const,
      delayMs: 35 + idx * 24,
    })),
  ];
  return resolveRemovalSet(grid, seeds, ceilingSteps, [trigger], true);
}

export function computeSerpentHits(
  grid: Map<string, CellBubble>,
  originX: number,
  originY: number,
  angle: number,
  ceilingSteps: number,
  waveAmp = 0.78,
  waveFreq = 0.9,
  hitRadius = 0.64,
  maxBounces = 0,
  maxHits = 7
): {
  pathPoints: Array<{ x: number; y: number }>;
  hitCells: CellBubble[];
} {
  const safeAngle = clampAngle(angle);
  let x = originX;
  let y = originY;
  let dx = Math.cos(safeAngle);
  let dy = Math.sin(safeAngle);
  let bounces = 0;
  let travelDist = 0;
  const ceilingTop = getCeilingY(ceilingSteps) - 0.1;

  const pathPoints: Array<{ x: number; y: number }> = [{ x, y }];
  let steps = 0;
  const maxSteps = 560;

  while (steps < maxSteps) {
    steps++;
    x += dx * SIM_STEP;
    y += dy * SIM_STEP;
    travelDist += SIM_STEP;

    if (x <= BALL_MIN_X) {
      x = BALL_MIN_X + (BALL_MIN_X - x);
      if (bounces >= maxBounces) break;
      dx = Math.abs(dx);
      bounces++;
    } else if (x >= BALL_MAX_X) {
      x = BALL_MAX_X - (x - BALL_MAX_X);
      if (bounces >= maxBounces) break;
      dx = -Math.abs(dx);
      bounces++;
    }

    const ramp = Math.min(1, travelDist / 1.8);
    const waveOffset = Math.sin(travelDist * waveFreq) * waveAmp * ramp;
    // Perpendicular vector to current ray direction
    const px = -dy;
    const py = dx;
    const sx = Math.max(BALL_MIN_X, Math.min(BALL_MAX_X, x + px * waveOffset));
    const sy = Math.min(ceilingTop, y + py * waveOffset);

    if (steps % 3 === 0 || y >= ceilingTop) {
      const last = pathPoints[pathPoints.length - 1];
      if (Math.hypot(sx - last.x, sy - last.y) > 0.08) {
        pathPoints.push({ x: sx, y: sy });
      }
    }

    if (y >= ceilingTop) break;
  }

  if (pathPoints.length < 2) {
    pathPoints.push({ x: originX, y: ceilingTop });
  }

  // Distance from bubble center to S-curve polyline segments
  const hitCellsWithDist: Array<{ cell: CellBubble; progress: number }> = [];
  const radSq = hitRadius * hitRadius;

  for (const cell of grid.values()) {
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    let bestProgress = Infinity;
    let accumLen = 0;

    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLenSq = vx * vx + vy * vy;
      const segLen = Math.sqrt(segLenSq);
      if (segLenSq < 1e-6) continue;
      let t = ((pos.x - a.x) * vx + (pos.y - a.y) * vy) / segLenSq;
      t = Math.max(0, Math.min(1, t));
      const cx = a.x + t * vx;
      const cy = a.y + t * vy;
      const dSq = (pos.x - cx) * (pos.x - cx) + (pos.y - cy) * (pos.y - cy);
      if (dSq <= radSq) {
        bestProgress = Math.min(bestProgress, accumLen + t * segLen);
      }
      accumLen += segLen;
    }

    if (bestProgress < Infinity) {
      hitCellsWithDist.push({ cell, progress: bestProgress });
    }
  }

  hitCellsWithDist.sort((a, b) => a.progress - b.progress);
  const limited = maxHits > 0 ? hitCellsWithDist.slice(0, maxHits) : hitCellsWithDist;
  return {
    pathPoints,
    hitCells: limited.map((h) => h.cell),
  };
}

export function getLowestBubbleY(grid: Map<string, CellBubble>, ceilingSteps: number): number | null {
  if (grid.size === 0) return null;
  let lowest = Infinity;
  for (const cell of grid.values()) {
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    if (pos.y < lowest) lowest = pos.y;
  }
  return lowest;
}

export function getRemainingColors(grid: Map<string, CellBubble>): BubbleColor[] {
  const colors = new Set<BubbleColor>();
  for (const cell of grid.values()) {
    // Only count normal colored bubbles (including chained/chameleon/boss) so dummy special colors never pollute ammo!
    if (cell.special === 'none') {
      colors.add(cell.color);
    }
  }
  return Array.from(colors);
}

/**
 * Advances every remaining chameleon bubble to the next color in `palette`.
 */
export function cycleChameleonBubbles(
  grid: Map<string, CellBubble>,
  palette: BubbleColor[],
  ceilingSteps: number
): ChameleonShiftEvent[] {
  if (palette.length < 2) return [];
  const shifts: ChameleonShiftEvent[] = [];
  for (const cell of grid.values()) {
    if (!cell.chameleon || cell.special !== 'none') continue;
    const idx = palette.indexOf(cell.color);
    const nextColor = palette[(idx + 1) % palette.length];
    cell.color = nextColor;
    const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
    shifts.push({
      id: cell.id,
      row: cell.row,
      col: cell.col,
      x: pos.x,
      y: pos.y,
      newColor: nextColor,
    });
  }
  return shifts;
}

/**
 * Endless Survival mode: shifts every seated bubble down by +2 rows
 * (preserving exact even/odd hex column parity!) and populates fresh rows 0 & 1.
 */
export function insertEndlessWave(
  grid: Map<string, CellBubble>,
  colors: BubbleColor[],
  waveNumber: number,
  allocateId: () => number,
  rng: () => number = Math.random
): void {
  const shifted = new Map<string, CellBubble>();
  for (const cell of grid.values()) {
    const newRow = cell.row + 2;
    if (newRow >= MAX_ROWS) continue;
    const next: CellBubble = { ...cell, row: newRow };
    shifted.set(cellKey(next.row, next.col), next);
  }
  grid.clear();
  for (const [k, v] of shifted.entries()) {
    grid.set(k, v);
  }

  for (let row = 0; row < 2; row++) {
    const cols = getColsForRow(row);
    let lastColor = colors[Math.floor(rng() * colors.length)];
    for (let col = 0; col < cols; col++) {
      // Cluster bias for fair, satisfying matching
      const color = rng() < 0.48 ? lastColor : colors[Math.floor(rng() * colors.length)];
      lastColor = color;
      let special: SpecialType = 'none';
      let frostHP = 0;
      let chainHP: number | undefined;
      let chameleon: boolean | undefined;
      let bossHP: number | undefined;
      let bossMaxHP: number | undefined;

      const roll = rng();
      if (waveNumber >= 5 && waveNumber % 5 === 0 && row === 1 && col === Math.floor(cols / 2)) {
        bossHP = 3 + Math.min(2, Math.floor(waveNumber / 10));
        bossMaxHP = bossHP;
      } else if (roll < 0.045) {
        const sps: SpecialType[] = ['bomb', 'lightning', 'rainbow'];
        special = sps[Math.floor(rng() * sps.length)];
      } else if (waveNumber >= 4 && roll < 0.11) {
        chameleon = true;
      } else if (waveNumber >= 3 && roll < 0.18) {
        chainHP = 1;
      } else if (waveNumber >= 2 && roll < 0.25) {
        frostHP = 1;
      }

      const cell: CellBubble = {
        id: allocateId(),
        row,
        col,
        color: special === 'bomb' ? 'coral' : special === 'lightning' ? 'blue' : special === 'rainbow' ? 'purple' : color,
        special,
        frostHP,
        ...(chainHP ? { chainHP } : {}),
        ...(chameleon ? { chameleon } : {}),
        ...(bossHP ? { bossHP, bossMaxHP } : {}),
      };
      grid.set(cellKey(row, col), cell);
    }
  }
}
