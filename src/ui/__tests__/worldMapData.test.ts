import { describe, expect, it } from 'vitest';
import { WORLD_MAP_NODES, buildWorldMapPathSegments, getWorldMapNode } from '../worldMapData';

describe('worldMapData', () => {
  it('defines unique nodes for all 9 adventure levels inside safe map bounds', () => {
    expect(WORLD_MAP_NODES).toHaveLength(9);
    const ids = WORLD_MAP_NODES.map((n) => n.levelId).sort((a, b) => a - b);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    for (const node of WORLD_MAP_NODES) {
      expect(node.xPct, `level ${node.levelId} xPct`).toBeGreaterThanOrEqual(10);
      expect(node.xPct, `level ${node.levelId} xPct`).toBeLessThanOrEqual(90);
      expect(node.yPct, `level ${node.levelId} yPct`).toBeGreaterThanOrEqual(16);
      expect(node.yPct, `level ${node.levelId} yPct`).toBeLessThanOrEqual(86);
      expect(getWorldMapNode(node.levelId)).toEqual(node);
    }
  });

  it('keeps comfortable spacing between every pair of character pins to prevent overlap', () => {
    for (let i = 0; i < WORLD_MAP_NODES.length; i++) {
      for (let j = i + 1; j < WORLD_MAP_NODES.length; j++) {
        const a = WORLD_MAP_NODES[i];
        const b = WORLD_MAP_NODES[j];
        const dist = Math.hypot(a.xPct - b.xPct, a.yPct - b.yPct);
        expect(dist, `distance ${a.levelId}-${b.levelId}`).toBeGreaterThanOrEqual(15);
      }
    }
  });

  it('builds 8 sequential cubic Bezier trail segments chaining levels 1 through 9', () => {
    const segs = buildWorldMapPathSegments(1000, 562);
    expect(segs).toHaveLength(8);
    segs.forEach((seg, idx) => {
      expect(seg.fromLevelId).toBe(idx + 1);
      expect(seg.toLevelId).toBe(idx + 2);
      expect(seg.d).toMatch(/^M [\d.-]+ [\d.-]+ C [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+$/);
    });
  });
});
