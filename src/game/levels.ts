import type { BubbleColor, BubbleColorMeta, CellBubble, LevelConfig, SpecialType } from './types';
import { cellKey, getColsForRow } from './hexGrid';

export const BUBBLE_COLORS: Record<BubbleColor, BubbleColorMeta> = {
  pink: {
    id: 'pink',
    label: '士多啤梨粉',
    hex: '#ff2a6d',
    lightHex: '#ff8fb8',
    darkHex: '#a8144a',
    emissiveHex: '#e61e64',
    icon: 'heart',
  },
  blue: {
    id: 'blue',
    label: '波子汽水藍',
    hex: '#1ca8ff',
    lightHex: '#7ad8ff',
    darkHex: '#0759a3',
    emissiveHex: '#0d8ce6',
    icon: 'drop',
  },
  yellow: {
    id: 'yellow',
    label: '芒果布甸黃',
    hex: '#ffbd14',
    lightHex: '#ffe070',
    darkHex: '#b36b00',
    emissiveHex: '#e69d00',
    icon: 'star',
  },
  mint: {
    id: 'mint',
    label: '薄荷蘇打綠',
    hex: '#18c976',
    lightHex: '#74f0b2',
    darkHex: '#077842',
    emissiveHex: '#0da85d',
    icon: 'clover',
  },
  purple: {
    id: 'purple',
    label: '香芋糖果紫',
    hex: '#9a4dff',
    lightHex: '#ca9eff',
    darkHex: '#5219a3',
    emissiveHex: '#7d2ce6',
    icon: 'moon',
  },
  coral: {
    id: 'coral',
    label: '香橙蜜桃橙',
    hex: '#ff8c1a',
    lightHex: '#ffc785',
    darkHex: '#b85000',
    emissiveHex: '#e66c00',
    icon: 'flower',
  },
};

const CHAR_TO_COLOR: Record<string, BubbleColor> = {
  P: 'pink',
  B: 'blue',
  Y: 'yellow',
  M: 'mint',
  V: 'purple',
  C: 'coral',
};

export const LEVELS: LevelConfig[] = [
  {
    id: 1,
    name: '暖暖貓貓咖啡室',
    subtitle: '第 1 關',
    animalId: 'cat',
    animalName: '波波',
    animalSpecies: '橘貓',
    animalEmoji: '🐱',
    skillName: '肉球大爆炸',
    skillIcon: '🐾',
    skillDesc: '射出貓掌能量球，炸爆落點周圍一圈泡泡兼清走冰殼！',
    skillMode: 'aim',
    colors: ['pink', 'blue', 'yellow', 'mint'],
    ceilingInterval: 8,
    starThresholds: [4000, 6600, 9500],
    theme: {
      skyTop: '#ff8fb8',
      skyMid: '#ffb899',
      skyBottom: '#b87cd9',
      boardBgColor: '#2c1936',
      pillarColor: '#ffe9df',
      pillarAccent: '#ff8fab',
      ceilingColor: '#ffb5c8',
      cushionColor: '#ff9eb8',
      propType: 'catCafe',
      fogColor: '#ffe7dc',
      accentHex: '#ff6b9d',
      ambientLight: 0.52,
      keyLightColor: '#fff5eb',
      rimLightColor: '#ff94c8',
    },
    quoteWin: '喵～你好勁呀！波波請你飲杯貓爪 latte！',
    quoteLose: '喵嗚⋯差少少咋！再試一次啦！',
    layout: [
      'P P Y Y B B M M P P',
      ' P Y Y B B M M P P',
      'P P * Y B B R M P P',
      ' . P Y Y Y B B M .',
      'B B P P Y Y M M B B',
      ' B P P Y Y M M B B',
      '. P P B B Y Y M M .',
      ' . . P P B B M . .',
      '. . . Y Y M M . . .',
    ],
  },
  {
    id: 2,
    name: '陽光狗狗公園',
    subtitle: '第 2 關',
    animalId: 'dog',
    animalName: '旺仔',
    animalSpecies: '柴犬',
    animalEmoji: '🐶',
    skillName: '黃金骨頭雷射',
    skillIcon: '🦴',
    skillDesc: '沿瞄準直線射出金色光柱，精準貫穿最多 6 粒泡泡！',
    skillMode: 'aim',
    colors: ['pink', 'blue', 'yellow', 'mint', 'coral'],
    ceilingInterval: 7,
    starThresholds: [5400, 8600, 12000],
    theme: {
      skyTop: '#38a8f5',
      skyMid: '#79d6b5',
      skyBottom: '#ffc86e',
      boardBgColor: '#162d3b',
      pillarColor: '#fff0d6',
      pillarAccent: '#ffb247',
      ceilingColor: '#8ad879',
      cushionColor: '#ffbe66',
      propType: 'dogPark',
      fogColor: '#e4f7de',
      accentHex: '#ff9f2e',
      ambientLight: 0.54,
      keyLightColor: '#fff8e3',
      rimLightColor: '#78d8ff',
    },
    quoteWin: '汪汪！旺仔開心到搖晒尾呀！',
    quoteLose: '嗚⋯波波跌得太低啦，下次一齊追返佢！',
    layout: [
      'B B C C Y Y M M P P',
      ' B C C Y Y M M P P',
      'C C * B B L Y Y C C',
      ' . B B Y Y M M P .',
      'C C M M P P B B Y Y',
      ' C M M P P B B Y Y',
      '. C Y Y B B C M M .',
      ' . . C Y Y B B . .',
      '. . P P M M Y Y . .',
      ' . . . P P M . . .',
    ],
  },
  {
    id: 3,
    name: '星光兔仔糖果屋',
    subtitle: '第 3 關',
    animalId: 'bunny',
    animalName: '棉花',
    animalSpecies: '垂耳兔',
    animalEmoji: '🐰',
    skillName: '彩虹雙重魔法彈',
    skillIcon: '🌈',
    skillDesc: '連射 2 粒彩虹魔法彈，各自引爆一組相鄰同色泡泡！',
    skillMode: 'aim',
    colors: ['pink', 'blue', 'yellow', 'purple', 'mint'],
    ceilingInterval: 7,
    starThresholds: [6600, 10200, 14500],
    theme: {
      skyTop: '#7552f2',
      skyMid: '#c874f5',
      skyBottom: '#ff8ec7',
      boardBgColor: '#241642',
      pillarColor: '#f5e8ff',
      pillarAccent: '#c48aff',
      ceilingColor: '#d6a4ff',
      cushionColor: '#f7a4e1',
      propType: 'bunnyHouse',
      fogColor: '#f2e0ff',
      accentHex: '#b46eff',
      ambientLight: 0.52,
      keyLightColor: '#fff0ff',
      rimLightColor: '#99b8ff',
    },
    quoteWin: '嘩～成間糖果屋都閃閃發光呀！',
    quoteLose: '兔耳都耷晒⋯再同棉花試多次好唔好？',
    layout: [
      'V V P P Y Y B B M M',
      ' V P! P Y Y B B! M V',
      'P P R V V M M L B B',
      ' Y Y V V P P B B Y',
      '. Y! M M R B B V! Y .',
      ' P P Y Y V V M M P',
      '. B B P! P Y Y M! . .',
      ' . . B B V V P . .',
      '. . M M Y Y B B . .',
      ' . . . M M Y . . .',
    ],
  },
  {
    id: 4,
    name: '翠竹熊貓溫泉鄉',
    subtitle: '第 4 關',
    animalId: 'panda',
    animalName: '圓圓',
    animalSpecies: '熊貓',
    animalEmoji: '🐼',
    skillName: '竹葉震地波',
    skillIcon: '🎋',
    skillDesc: '跳起拍地釋放翠綠震波，震碎最底 1 整行並震裂上方冰殼！',
    skillMode: 'instant',
    colors: ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'],
    ceilingInterval: 7,
    starThresholds: [7600, 11800, 16500],
    theme: {
      skyTop: '#24997a',
      skyMid: '#5ec79d',
      skyBottom: '#ebc375',
      boardBgColor: '#122c26',
      pillarColor: '#e8f7ef',
      pillarAccent: '#3ec786',
      ceilingColor: '#69cc98',
      cushionColor: '#56d19a',
      propType: 'pandaOnsen',
      fogColor: '#dff5e8',
      accentHex: '#28bd78',
      ambientLight: 0.52,
      keyLightColor: '#fff6e8',
      rimLightColor: '#6ee8b8',
    },
    quoteWin: '好舒暢呀～同圓圓去浸個溫泉慶祝啦！',
    quoteLose: '竹筍跌晒落地添⋯再挑戰多次啦！',
    layout: [
      'M M Y Y C C V V B B',
      ' M Y! * C C! * V B M',
      'C C B B P P Y Y M M',
      ' . M M! L V V! B B .',
      'P P Y Y C C M M V V',
      ' P! B B * Y Y C! M V',
      'Y Y C C V V B B P P',
      ' . M M! P P Y! C . .',
      '. . C C V V B B . .',
      ' . . P P Y Y M . .',
      '. . . M M P P . . .',
    ],
  },
  {
    id: 5,
    name: '極光冰雪王國',
    subtitle: '第 5 關',
    animalId: 'penguin',
    animalName: '雪球',
    animalSpecies: '企鵝',
    animalEmoji: '🐧',
    skillName: '極光冰晶風暴',
    skillIcon: '❄️',
    skillDesc: '凍結並爆碎場上最多嗰隻色嘅最底 7 粒泡泡！',
    skillMode: 'instant',
    colors: ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'],
    ceilingInterval: 6,
    starThresholds: [8400, 13200, 18500],
    theme: {
      skyTop: '#2349ad',
      skyMid: '#4396e0',
      skyBottom: '#8c5cf0',
      boardBgColor: '#101d3b',
      pillarColor: '#dff3ff',
      pillarAccent: '#4cc4ff',
      ceilingColor: '#75cfff',
      cushionColor: '#7cd8ff',
      propType: 'penguinIce',
      fogColor: '#cceeff',
      accentHex: '#2eb5ff',
      ambientLight: 0.54,
      keyLightColor: '#edf8ff',
      rimLightColor: '#9a8cff',
    },
    quoteWin: '呱呱！你係極光冰雪王國最強嘅冒險家！',
    quoteLose: '冰山推落嚟喇⋯雪球同你一齊再戰！',
    layout: [
      'B B V V B B P P B B',
      ' B! V! B L B P! B! V B',
      'Y Y M M * C C M M Y',
      ' Y! B B R V V B! Y C',
      'C C P P L B B P P C',
      ' . M M! * C C! M V .',
      'V V Y Y B B Y Y V V',
      ' B! P P M M B! Y C B',
      '. V V! C C P! P B . .',
      ' . . Y Y B B M . .',
      '. . . B! B M M . . .',
    ],
  },
  {
    id: 6,
    name: '翡翠蓮花秘境',
    subtitle: '第 6 關',
    animalId: 'snake',
    animalName: '青青',
    animalSpecies: '小青蛇',
    animalEmoji: '🐍',
    skillName: '翡翠靈蛇衝擊',
    skillIcon: '🐍',
    skillDesc: '召喚翡翠靈蛇沿 S 型軌道穿梭，掃爆最多 7 粒泡泡！',
    skillMode: 'aim',
    colors: ['pink', 'blue', 'yellow', 'mint', 'purple', 'coral'],
    ceilingInterval: 6,
    starThresholds: [9200, 14500, 20000],
    theme: {
      skyTop: '#167a6e',
      skyMid: '#3fc49e',
      skyBottom: '#ffd580',
      boardBgColor: '#0e2925',
      pillarColor: '#ecfff7',
      pillarAccent: '#2ee59d',
      ceilingColor: '#4adba3',
      cushionColor: '#36c989',
      propType: 'snakeGarden',
      fogColor: '#c9f7e8',
      accentHex: '#22d991',
      ambientLight: 0.54,
      keyLightColor: '#fff9eb',
      rimLightColor: '#8cffc7',
    },
    quoteWin: '嘶嘶～青青好開心呀！你嘅技術同靈蛇一樣咁靈巧！',
    quoteLose: '嘶⋯差少少就繞過去喇！同青青再挑戰一次啦！',
    layout: [
      'M M Y Y M M P P M M',
      ' M! M Y R Y M! P M! M',
      'C C M M L M M V V C',
      ' . C M! M * M! V C .',
      'B B Y Y M M P P B B',
      ' B! Y! M! * M! P Y! B! M',
      'V V C C M M Y Y V V',
      ' M V! M M R M M C! M',
      '. B B! M M Y! Y P . .',
      ' . . C C M M V . .',
      '. . . M! M Y Y . . .',
    ],
  },
];

export function getLevelById(id: number): LevelConfig {
  return LEVELS.find((lvl) => lvl.id === id) ?? LEVELS[0];
}

let globalCellId = 1;

export function allocateCellId(): number {
  return globalCellId++;
}

export function parseLevelGrid(level: LevelConfig): {
  grid: Map<string, CellBubble>;
  nextId: number;
} {
  const grid = new Map<string, CellBubble>();

  for (let row = 0; row < level.layout.length; row++) {
    const rawTokens = level.layout[row].trim().split(/\s+/);
    const maxCols = getColsForRow(row);
    for (let col = 0; col < Math.min(rawTokens.length, maxCols); col++) {
      const token = rawTokens[col];
      if (!token || token === '.') continue;

      const hasFrost = token.endsWith('!');
      const core = hasFrost ? token.slice(0, -1) : token;
      const fallbackColor = level.colors[(row + col) % level.colors.length];

      let color: BubbleColor = fallbackColor;
      let special: SpecialType = 'none';

      if (core === '*') {
        special = 'bomb';
        color = 'coral';
      } else if (core === 'R') {
        special = 'rainbow';
        color = 'purple';
      } else if (core === 'L') {
        special = 'lightning';
        color = 'blue';
      } else if (CHAR_TO_COLOR[core]) {
        color = CHAR_TO_COLOR[core];
      }

      const cell: CellBubble = {
        id: allocateCellId(),
        row,
        col,
        color,
        special,
        frostHP: hasFrost ? 1 : 0,
      };
      grid.set(cellKey(row, col), cell);
    }
  }

  return { grid, nextId: globalCellId };
}
