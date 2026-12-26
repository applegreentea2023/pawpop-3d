export interface WorldMapNode {
  levelId: number;
  xPct: number;
  yPct: number;
  biomeTag: string;
}

export const WORLD_MAP_NODES: WorldMapNode[] = [
  { levelId: 1, xPct: 21, yPct: 73, biomeTag: '暖陽咖啡屋' },
  { levelId: 2, xPct: 35, yPct: 55, biomeTag: '櫻花陽光公園' },
  { levelId: 3, xPct: 21, yPct: 28, biomeTag: '星光糖果屋' },
  { levelId: 4, xPct: 43, yPct: 29, biomeTag: '翠竹溫泉鄉' },
  { levelId: 5, xPct: 57, yPct: 45, biomeTag: '極光冰晶堡' },
  { levelId: 6, xPct: 56, yPct: 72, biomeTag: '翡翠蓮花池' },
  { levelId: 7, xPct: 80, yPct: 76, biomeTag: '柚香溫泉庭' },
  { levelId: 8, xPct: 81, yPct: 48, biomeTag: '紅葉稻荷鳥居' },
  { levelId: 9, xPct: 75, yPct: 22, biomeTag: '星月樹屋館' },
];

export function getWorldMapNode(levelId: number): WorldMapNode {
  return WORLD_MAP_NODES.find((n) => n.levelId === levelId) ?? WORLD_MAP_NODES[0];
}

/**
 * Generates smooth organic cubic Bezier SVG trail segments connecting
 * sequential adventure map stations 1 -> 2 -> ... -> 9.
 */
export function buildWorldMapPathSegments(
  viewW = 1000,
  viewH = 562
): Array<{ fromLevelId: number; toLevelId: number; d: string }> {
  const ordered = [...WORLD_MAP_NODES].sort((a, b) => a.levelId - b.levelId);
  const segments: Array<{ fromLevelId: number; toLevelId: number; d: string }> = [];

  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i];
    const b = ordered[i + 1];
    const x1 = (a.xPct / 100) * viewW;
    const y1 = (a.yPct / 100) * viewH;
    const x2 = (b.xPct / 100) * viewW;
    const y2 = (b.yPct / 100) * viewH;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular offset alternates side for a whimsical winding forest path
    const nx = -dy / len;
    const ny = dx / len;
    const bow = Math.min(46, len * 0.19) * (i % 2 === 0 ? 1 : -1);

    const cx1 = x1 + dx * 0.34 + nx * bow;
    const cy1 = y1 + dy * 0.34 + ny * bow;
    const cx2 = x1 + dx * 0.66 - nx * bow * 0.55;
    const cy2 = y1 + dy * 0.66 - ny * bow * 0.55;

    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)} ${cx2.toFixed(1)} ${cy2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    segments.push({ fromLevelId: a.levelId, toLevelId: b.levelId, d });
  }

  return segments;
}
