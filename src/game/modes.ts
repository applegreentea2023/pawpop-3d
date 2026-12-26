import { getColsForRow } from './hexGrid';
import { LEVELS } from './levels';
import type { AccessoryId, AnimalId, BubbleColor, LevelConfig } from './types';

export interface AccessoryMeta {
  id: AccessoryId;
  name: string;
  icon: string;
  price: number;
  socket: 'hat' | 'glasses' | 'none';
  hidesTopProp: boolean;
  desc: string;
}

export const ACCESSORIES: AccessoryMeta[] = [
  {
    id: 'none',
    name: '原本造型',
    icon: '🐾',
    price: 0,
    socket: 'none',
    hidesTopProp: false,
    desc: '保留每隻小動物原本最可愛嘅招牌造型。',
  },
  {
    id: 'ribbon',
    name: '櫻花蝴蝶結',
    icon: '🎀',
    price: 80,
    socket: 'hat',
    hidesTopProp: false,
    desc: '粉嫩緞面雙層蝴蝶結配珍珠，擺頭跟住閃閃郁！',
  },
  {
    id: 'santa_hat',
    name: '聖誕毛絨帽',
    icon: '🎅',
    price: 120,
    socket: 'hat',
    hidesTopProp: true,
    desc: '暖笠笠紅色軟帽配雪白毛球，節日氣氛滿分！',
  },
  {
    id: 'sunglasses',
    name: '型格太陽眼鏡',
    icon: '🕶️',
    price: 180,
    socket: 'glasses',
    hidesTopProp: false,
    desc: '金色細框配紫光鏡片，瞄準爆波超有型！',
  },
  {
    id: 'wizard_hat',
    name: '星光魔法師帽',
    icon: '🧙',
    price: 260,
    socket: 'hat',
    hidesTopProp: true,
    desc: '皇家靛紫尖頂帽綴滿立體金星，施展魔法更威風！',
  },
];

export const STORY_PROLOGUE =
  '傳說喺「彩虹泡泡森林」嘅中心，有一顆維持森林歡樂嘅巨大彩虹水晶。某日一陣調皮嘅雲霧吹過，將水晶震碎成 9 塊碎片，仲化做滿天飄浮嘅魔法泡泡！你需要聯同 9 隻可愛動物守護者一齊射爆泡泡、破解機關，重新聚齊彩虹水晶！';

export const STORY_EPILOGUE =
  '恭喜你集齊全部 9 塊彩虹水晶！森林嘅咖啡室、公園、溫泉、神社同圖書館都恢復咗閃耀笑聲。而家仲可以隨時挑戰「無盡生存模式」同「每日挑戰」，賺金幣幫小動物換晒 3D 新衫！';

export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashDateKey(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const COLOR_TO_CHAR: Record<BubbleColor, string> = {
  pink: 'P',
  blue: 'B',
  yellow: 'Y',
  mint: 'M',
  purple: 'V',
  coral: 'C',
};

/**
 * Generates a deterministic, symmetric Daily Challenge level for the given YYYY-MM-DD key.
 */
export function generateDailyLevel(dateKey = getTodayDateKey()): LevelConfig {
  const seed = hashDateKey(dateKey);
  const rng = mulberry32(seed);
  const base = LEVELS[Math.floor(rng() * LEVELS.length)];
  const allColors: BubbleColor[] = ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'];
  const palette: BubbleColor[] = [];
  while (palette.length < 5) {
    const c = allColors[Math.floor(rng() * allColors.length)];
    if (!palette.includes(c)) palette.push(c);
  }

  const rows: string[] = [];
  const rowCount = 9;
  const portalRow = 2 + Math.floor(rng() * 2);
  const bossColEven = 4 + Math.floor(rng() * 2);

  for (let r = 0; r < rowCount; r++) {
    const cols = getColsForRow(r);
    const tokens: string[] = new Array(cols).fill('.');
    const half = Math.ceil(cols / 2);

    for (let c = 0; c < half; c++) {
      const mirror = cols - 1 - c;
      if (r >= 7 && c < r - 5) continue;

      if (r === 1 && c === bossColEven - 1) {
        const bc = COLOR_TO_CHAR[palette[0]];
        tokens[c] = `K${bc}4`;
        if (mirror !== c) tokens[mirror] = `${bc}!`;
        continue;
      }

      if (r === portalRow && c === 1) {
        tokens[c] = 'O1';
        tokens[mirror] = 'O1';
        continue;
      }

      const roll = rng();
      if (roll < 0.06) {
        const sp = rng() < 0.4 ? '*' : rng() < 0.7 ? 'L' : 'R';
        tokens[c] = sp;
        tokens[mirror] = sp;
      } else {
        const ch = COLOR_TO_CHAR[palette[Math.floor(rng() * palette.length)]];
        let tok = ch;
        const mod = rng();
        if (mod < 0.12 && r <= 5) tok = `${ch}#`;
        else if (mod < 0.21 && r <= 6) tok = `${ch}~`;
        else if (mod < 0.30 && r <= 4) tok = `${ch}!`;
        tokens[c] = tok;
        tokens[mirror] = tok;
      }
    }
    rows.push(tokens.join(' '));
  }

  return {
    ...base,
    id: 9001,
    name: `每日挑戰 ${dateKey.slice(5)}`,
    subtitle: '每日隨機關',
    colors: palette,
    ceilingInterval: 6,
    starThresholds: [8000, 13000, 19000],
    dailyDate: dateKey,
    storyChapter: `📅 ${dateKey} 每日限定挑戰`,
    storyIntro: `今日由${base.animalSpecies}「${base.animalName}」坐鎮！全服今日同一個對稱陣型，首次通關勁賺 150 金幣！`,
    storyOutro: `完成今日挑戰！聽日凌晨會刷新全新對稱關卡再嚟刷高分！`,
    layout: rows,
  };
}

/**
 * Creates a fresh Endless Survival level starting with 6 lively rows.
 */
export function createEndlessLevel(animalId: AnimalId): LevelConfig {
  const base = LEVELS.find((l) => l.animalId === animalId) ?? LEVELS[0];
  return {
    ...base,
    id: 8001,
    name: '無盡生存模式',
    subtitle: '第 1 波',
    colors: ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'],
    ceilingInterval: 7,
    starThresholds: [10000, 25000, 50000],
    storyChapter: '♾️ 無盡泡泡風暴',
    storyIntro: `同${base.animalSpecies}「${base.animalName}」挑戰極限！每隔幾回合頂部會湧入新兩行泡泡，每 5 波仲有 Boss 來襲！`,
    storyOutro: `嘩～打破生存紀錄喇！賺到嘅金幣可以去幫小動物換新飾品！`,
    layout: [
      'P P B B Y Y M M V V',
      ' P B B Y Y M M V C',
      'C C * Y Y B B R P P',
      ' . M M P P C C V .',
      'B B Y Y M M P P C C',
      ' . C C B B Y Y M .',
    ],
  };
}
