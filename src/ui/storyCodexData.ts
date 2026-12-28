import type { AnimalId, LevelConfig } from '../game/types';
import type { SpritePoseName } from '../scene/SpriteAnimalBuilder';

export const CODEX_PAT_GOAL = 3;
export const CODEX_PAT_REWARD = 30;

export interface CodexPoseOption {
  pose: SpritePoseName;
  index: number;
  emoji: string;
  label: string;
}

export const CODEX_POSE_OPTIONS: CodexPoseOption[] = [
  { pose: 'idle',  index: 0, emoji: '😊', label: '待機' },
  { pose: 'blink', index: 1, emoji: '😌', label: '眨眼' },
  { pose: 'wave',  index: 2, emoji: '👋', label: '揮手' },
  { pose: 'happy', index: 3, emoji: '🥳', label: '開心' },
  { pose: 'focus', index: 4, emoji: '🧐', label: '瞄準' },
  { pose: 'shoot', index: 5, emoji: '🚀', label: '發射' },
  { pose: 'panic', index: 6, emoji: '😱', label: '驚慌' },
  { pose: 'cast',  index: 7, emoji: '✨', label: '絕招' },
];

export interface CodexEntry {
  crystalName: string;
  crystalEmoji: string;
  crystalColor: string;
  habitat: string;
  favoriteFood: string;
  personality: string;
  mechanicTag: string;
  patLines: string[];
  secretLine: string;
  teaserHint: string;
}

export const CODEX_ENTRIES: Record<AnimalId, CodexEntry> = {
  cat: {
    crystalName: '暖陽水晶',
    crystalEmoji: '🧡',
    crystalColor: '#ff7fa8',
    habitat: '暖暖貓貓咖啡室',
    favoriteFood: '三文魚奶蓋 Latte',
    personality: '溫柔愛撒嬌・成日幫客人打氣',
    mechanicTag: '入門連擊＆炸彈泡',
    patLines: [
      '喵～摸頭好舒服呀！今日幫你沖杯雙倍奶泡咖啡！',
      '波波條粉紅領巾上面嗰粒金魚，其實係幸運護身符嚟㗎！',
      '瞄準唔一定要直射，借左右條柱反彈上去超帥氣！',
      '集滿氣按 Q 射出「肉球大爆炸」，一次清晒周圍一圈波波！',
    ],
    secretLine: '喵哈哈⋯其實波波一聞到薄荷蘇打味就會開心到原地踏步轉圈㗎！',
    teaserHint: '溫馨嘅咖啡室正等緊第一道暖陽水晶亮起⋯',
  },
  dog: {
    crystalName: '勇氣水晶',
    crystalEmoji: '💛',
    crystalColor: '#ffaa38',
    habitat: '陽光狗狗公園',
    favoriteFood: '蜂蜜烤骨頭餅乾',
    personality: '熱血忠誠・一聽到波波聲就搖尾',
    mechanicTag: '閃電橫掃＆直線貫穿',
    patLines: [
      '汪汪！你今日手感超好，旺仔都忍唔住跳起嚟啦！',
      '金色鈴鐺每響一聲，就代表連擊就快爆錶！',
      '見到頭頂條紅線閃閃下？快啲先清最底嗰排波波呀！',
      '「黃金骨頭雷射」可以一口氣貫穿成條直線，記得瞄準堆高嗰行！',
    ],
    secretLine: '細聲講你知：旺仔夜晚訓覺會偷偷數緊自己追過幾多粒泡泡㗎！',
    teaserHint: '微風吹過金黃草坪，戴住紅領巾嘅守護者等你嚟追風⋯',
  },
  bunny: {
    crystalName: '星糖水晶',
    crystalEmoji: '💜',
    crystalColor: '#c07aff',
    habitat: '星光兔仔糖果屋',
    favoriteFood: '草莓棉花糖星雲',
    personality: '夢幻細心・最鍾意閃閃發光嘅飾物',
    mechanicTag: '冰殼泡（要震碎兩次）',
    patLines: [
      '呀～棉花個蝴蝶結係咪好襯糖果屋呢？多謝你摸摸頭！',
      '薄冰包住嘅泡泡唔驚㗎，喺佢隔離爆波就會震碎層冰！',
      '想聽糖果屋嘅八音盒主題曲？按下面「試聽主題曲」啦！',
      '「彩虹雙重魔法彈」一次連射兩粒，清兩邊冰殼最一流！',
    ],
    secretLine: '棉花嘅金色星星髮夾其實會喺連擊 5x 嗰陣偷偷發微光許願㗎！',
    teaserHint: '紫色糖霜屋頂下，被薄冰封住嘅星糖水晶閃緊微光⋯',
  },
  panda: {
    crystalName: '翡翠水晶',
    crystalEmoji: '💚',
    crystalColor: '#36c982',
    habitat: '翠竹熊貓溫泉鄉',
    favoriteFood: '脆甜露水嫩竹筍',
    personality: '敦厚可愛・做咩都唔慌唔忙',
    mechanicTag: '鎖鏈泡（要爆兩次）',
    patLines: [
      '唔～頭頂呢條小竹苗話今日會連連爆分呀！',
      '「⛓️ 鎖鏈泡」要先震開鐵鏈先會爆，千祈唔好急！',
      '泡住溫泉聽住木琴竹笛聲，射波都特別準呀～',
      '危機關頭快啲叫圓圓使出「竹葉震地波」，一口氣震走最底整行！',
    ],
    secretLine: '圓圓其實成日偷偷幫頭頂條竹葉灑溫泉水，話想佢生高一厘米喎！',
    teaserHint: '竹林霧氣之中，一株鮮綠小竹苗正守護住鎖鏈溫泉鄉⋯',
  },
  penguin: {
    crystalName: '極光水晶',
    crystalEmoji: '💙',
    crystalColor: '#3db8ff',
    habitat: '極光冰雪王國',
    favoriteFood: '藍莓冰沙刨冰球',
    personality: '元氣滿滿・越凍越精神',
    mechanicTag: '變色泡（每回合換色）',
    patLines: [
      '呱呱！雪球頂紅冷帽保暖之餘仲夠晒搶鏡！',
      '「變色泡」每射完一球就會轉顏色，預判佢下一色就超易連擊！',
      '連鎖爆波儲滿能量會轉入 Fever Time，雙倍分數加霓虹彩虹！',
      '「極光冰晶風暴」專針對場上最多嗰隻色，清場爽到爆！',
    ],
    secretLine: '條紅白間條冷頸巾係波波貓親手織俾雪球嘅生日禮物嚟㗎！',
    teaserHint: '七彩極光倒映喺冰殿上，每回合會變色嘅泡泡正等緊你⋯',
  },
  snake: {
    crystalName: '靈泉水晶',
    crystalEmoji: '🩵',
    crystalColor: '#26d49b',
    habitat: '翡翠蓮花秘境',
    favoriteFood: '白桃櫻花露水凍',
    personality: '優雅靈巧・愛玩空間穿門戲法',
    mechanicTag: '傳送門（瞬間轉移射擊）',
    patLines: [
      '嘶嘶～青青嘅小皇冠係蓮花池嘅寶物，多謝你溫柔對我～',
      '大膽射入「🌀 傳送門」，波波就會由另一邊飛出嚟破陣！',
      '冇手手一樣揮到尾尖同你打招呼㗎，試下撳「揮手」啦！',
      '「翡翠靈蛇衝擊」會沿住 S 型路線靈活穿過空隙掃爆 7 粒！',
    ],
    secretLine: '青青頭頂朵櫻花只要聽到有人誇佢可愛，就會開心到輕輕晃一下㗎！',
    teaserHint: '翡翠蓮花池面浮現神秘空間漩渦，戴住金皇冠嘅守護者現身了⋯',
  },
  capybara: {
    crystalName: '暖柚水晶',
    crystalEmoji: '🧡',
    crystalColor: '#ff9f24',
    habitat: '柚香悠哉溫泉庭',
    favoriteFood: '金黃蜜柚溫泉蛋',
    personality: '極度佛系・天塌落嚟都要頂穩粒柚',
    mechanicTag: '鎖鏈＋變色雙重考驗',
    patLines: [
      '唔急唔急～深呼吸先瞄準，粒柚子就會幫你帶嚟好運～',
      '就算天花板震到幾勁，試下睇我「驚慌」嗰格反差萌樣啦！',
      '鎖鏈泡同變色泡聯手出現嗰陣，先炸開中間位置最慳力。',
      '「柚子溫泉大浪」一浪拍過去，最底 8 粒泡泡即刻清空！',
    ],
    secretLine: '原來悠悠唔係唔想睜大眼，而係覺得瞇住眼聞柚子香最寫意咋！',
    teaserHint: '夕陽下嘅熱氣溫泉池傳來淡淡柚香，一位超淡定嘅泡湯大師等你拜訪⋯',
  },
  fox: {
    crystalName: '赤楓水晶',
    crystalEmoji: '❤️',
    crystalColor: '#ff523d',
    habitat: '紅葉稻荷神社',
    favoriteFood: '楓糖豆皮壽司卷',
    personality: '機智爽朗・守護鳥居嘅火焰舞者',
    mechanicTag: 'Boss 大泡泡（戴皇冠多血量）',
    patLines: [
      '呀呼！紅豆條毛茸茸大白尾有冇掃到你心郁郁呢？',
      '戴住皇冠嘅「Boss 大泡泡」好厚血，喺佢隔離連擊爆破最快打低！',
      '用紅緞帶金鈴鐺嘅氣勢射波，連紅葉都會幫你一齊飛舞！',
      '「狐火雙翼烈焰」會交叉貫穿兩邊，打 Boss 同破鎖鏈超順手！',
    ],
    secretLine: '紅豆每次聽完自己嗰首和風主題曲，都會喺神社台階偷偷排練狐火舞㗎！',
    teaserHint: '漫天紅楓飄過鳥居，戴住皇冠嘅神秘 Boss 大泡泡正等緊挑戰者⋯',
  },
  owl: {
    crystalName: '星月水晶',
    crystalEmoji: '💜',
    crystalColor: '#9b74ff',
    habitat: '星月樹屋圖書館',
    favoriteFood: '藍莓蜂蜜星辰鬆餅',
    personality: '博學溫柔・紀錄晒成個森林嘅故事',
    mechanicTag: '全機關齊集・終極 Boss 戰',
    patLines: [
      '咕咕～你嚟到呢本《森林繪本圖鑑》最珍貴嘅星月書頁喇！',
      '呢度每隻守護者都藏住一段秘密彩蛋，記得同佢哋各摸頭 3 次！',
      '最終關齊集傳送門、鎖鏈、變色同終極 Boss，靠你運用晒之前學識嘅技巧！',
      '「星月智慧風暴」會自動鎖定最危險嘅目標同 Boss，放心交俾星仔！',
    ],
    secretLine: '星仔肚腩上面啲金色細點，其實每一粒都係佢記錄落嚟嘅一顆冒險星星 ✨',
    teaserHint: '喺最高嘅星月樹屋頂層，九塊水晶嘅最後約定正靜待揭曉⋯',
  },
};

/**
 * Pure CSS `background-position` calculator for a 4x2 (2048x1024) sprite atlas
 * rendered with `background-size: 400% 200%`.
 */
export function getSpriteBgPosition(
  frameIndex: number,
  cols = 4,
  rows = 2
): { xPct: number; yPct: number; css: string } {
  const safe = Math.max(0, Math.min(cols * rows - 1, Math.floor(frameIndex)));
  const col = safe % cols;
  const row = Math.floor(safe / cols);
  const xPct = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const yPct = rows > 1 ? (row / (rows - 1)) * 100 : 0;
  return { xPct, yPct, css: `${xPct.toFixed(4)}% ${yPct.toFixed(4)}%` };
}

export interface CodexProgressSummary {
  crystalsCleared: number;
  totalCrystals: number;
  bondsCompleted: number;
  allCleared: boolean;
}

export function getCodexProgress(
  levels: Pick<LevelConfig, 'id' | 'animalId'>[],
  stars: Record<number, number>,
  rewardClaimed: AnimalId[]
): CodexProgressSummary {
  const totalCrystals = levels.length;
  const crystalsCleared = levels.filter((l) => (stars[l.id] ?? 0) > 0).length;
  const claimedSet = new Set(rewardClaimed);
  const bondsCompleted = levels.filter((l) => claimedSet.has(l.animalId)).length;
  return {
    crystalsCleared,
    totalCrystals,
    bondsCompleted,
    allCleared: totalCrystals > 0 && crystalsCleared === totalCrystals,
  };
}
