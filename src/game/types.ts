export type BubbleColor = 'pink' | 'blue' | 'yellow' | 'mint' | 'purple' | 'coral';

export type SpecialType = 'none' | 'bomb' | 'rainbow' | 'lightning' | 'portal';

export type AnimalId =
  | 'cat'
  | 'dog'
  | 'bunny'
  | 'panda'
  | 'penguin'
  | 'snake'
  | 'capybara'
  | 'fox'
  | 'owl';

export type AccessoryId = 'none' | 'ribbon' | 'santa_hat' | 'sunglasses' | 'wizard_hat';

export type GameMode = 'story' | 'endless' | 'daily';

export type AnimalMood = 'idle' | 'happy' | 'cheer' | 'warn' | 'panic' | 'cast' | 'sad';

export type GamePhase = 'title' | 'playing' | 'paused' | 'won' | 'lost';

export interface BubbleColorMeta {
  id: BubbleColor;
  label: string;
  hex: string;
  lightHex: string;
  darkHex: string;
  emissiveHex: string;
  icon: 'heart' | 'drop' | 'star' | 'clover' | 'moon' | 'flower';
}

export interface CellBubble {
  id: number;
  row: number;
  col: number;
  color: BubbleColor;
  special: SpecialType;
  frostHP: number;
  /** Chained bubble requires breaking the lock once before popping (1 = locked). */
  chainHP?: number;
  /** Chameleon bubble shifts to the next palette color after every shot. */
  chameleon?: boolean;
  /** Portal pair identifier (e.g. 'P1', 'P2') for teleporting shots between twins. */
  portalPair?: string;
  /** Multi-HP crowned Boss bubble remaining HP. */
  bossHP?: number;
  /** Boss bubble maximum HP (for HP badge display). */
  bossMaxHP?: number;
}

export interface QueueBubble {
  color: BubbleColor;
  special: SpecialType;
  ultimate?: AnimalId;
}

export interface ProjectileState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: BubbleColor;
  special: SpecialType;
  ultimate?: AnimalId;
  bounces: number;
  trail: Array<{ x: number; y: number }>;
  delayTimer: number;
  stepRemainder?: number;
  warpedPortals?: string[];
}

export interface PopEvent {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  color: BubbleColor;
  special: SpecialType;
  delayMs: number;
  cause: 'match' | 'bomb' | 'rainbow' | 'lightning' | 'ultimate' | 'boss';
}

export interface DropEvent {
  id: number;
  x: number;
  y: number;
  color: BubbleColor;
  special: SpecialType;
  vx: number;
  vy: number;
}

export interface IceCrackEvent {
  row: number;
  col: number;
  x: number;
  y: number;
}

export interface ChainBreakEvent {
  row: number;
  col: number;
  x: number;
  y: number;
}

export interface BossDamageEvent {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  remainingHP: number;
  maxHP: number;
  defeated: boolean;
}

export interface PortalWarpEvent {
  pair: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface ChameleonShiftEvent {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  newColor: BubbleColor;
}

export interface SpecialTriggerEvent {
  type: 'bomb' | 'rainbow' | 'lightning' | 'ultimate';
  animalId?: AnimalId;
  x: number;
  y: number;
  row?: number;
  rows?: number[];
  angle?: number;
  targets?: Array<{ x: number; y: number; color: BubbleColor }>;
  pathPoints?: Array<{ x: number; y: number }>;
}

export interface ResolutionResult {
  pops: PopEvent[];
  drops: DropEvent[];
  cracks: IceCrackEvent[];
  chainBreaks: ChainBreakEvent[];
  bossDamages: BossDamageEvent[];
  triggers: SpecialTriggerEvent[];
  chainCount: number;
}

export interface ThemePalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  boardBgColor: string;
  pillarColor: string;
  pillarAccent: string;
  ceilingColor: string;
  cushionColor: string;
  propType:
    | 'catCafe'
    | 'dogPark'
    | 'bunnyHouse'
    | 'pandaOnsen'
    | 'penguinIce'
    | 'snakeGarden'
    | 'capybaraOnsen'
    | 'foxShrine'
    | 'owlLibrary';
  fogColor: string;
  accentHex: string;
  ambientLight: number;
  keyLightColor: string;
  rimLightColor: string;
}

export interface LevelConfig {
  id: number;
  name: string;
  subtitle: string;
  animalId: AnimalId;
  animalName: string;
  animalSpecies: string;
  animalEmoji: string;
  skillName: string;
  skillIcon: string;
  skillDesc: string;
  skillMode: 'aim' | 'instant';
  colors: BubbleColor[];
  ceilingInterval: number;
  starThresholds: [number, number, number];
  theme: ThemePalette;
  quoteWin: string;
  quoteLose: string;
  storyChapter: string;
  storyIntro: string;
  storyOutro: string;
  dailyDate?: string;
  /**
   * Space-separated tokens per row.
   * `.` = empty
   * `P` pink, `B` blue, `Y` yellow, `M` mint, `V` purple, `C` coral
   * `*` bomb, `R` rainbow, `L` lightning
   * `O1`/`O2` portal pair (paired twins teleport shots!)
   * Suffixes: `!` frost shell, `#` chain lock (2-hit), `~` chameleon color-shift
   * Boss: `KP4` / `KB4` / `KM4` / `KV5` / `KY3` / `KC4` (crowned multi-HP bubble)
   */
  layout: string[];
}

export interface SaveProgress {
  unlockedLevel: number;
  stars: Record<number, number>;
  highScores: Record<number, number>;
  muted: boolean;
  bgmMuted: boolean;
  unlockAllPreview: boolean;
  coins: number;
  unlockedAccessories: AccessoryId[];
  equippedAccessories: Partial<Record<AnimalId, AccessoryId>>;
  endlessBestScore: number;
  endlessBestWave: number;
  dailyRecords: Record<string, { score: number; cleared: boolean }>;
  hapticsEnabled: boolean;
  tutorialCompleted: boolean;
  codexPetCounts?: Partial<Record<AnimalId, number>>;
  codexRewardClaimed?: AnimalId[];
}

export interface AimPreview {
  points: Array<{ x: number; y: number }>;
  landingCell: { row: number; col: number } | null;
  hitPoint: { x: number; y: number };
  isBeam: boolean;
  beamHitPositions: Array<{ x: number; y: number }>;
  willPop?: boolean;
  portalJump?: { from: { x: number; y: number }; to: { x: number; y: number } };
}

export interface FloatingTextEvent {
  text: string;
  subText?: string;
  x: number;
  y: number;
  color: string;
  scale?: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  wave: number;
  dailyDate?: string;
  levelId: number;
  levelName: string;
  levelSubtitle: string;
  animalId: AnimalId;
  animalName: string;
  animalSpecies: string;
  animalEmoji: string;
  skillName: string;
  skillIcon: string;
  skillDesc: string;
  skillMode: 'aim' | 'instant';
  score: number;
  highScore: number;
  combo: number;
  maxCombo: number;
  shotsUntilDrop: number;
  ceilingInterval: number;
  ceilingSteps: number;
  remainingBubbles: number;
  skillCharge: number; // 0..100
  armedUltimate: boolean;
  feverMeter: number; // 0..100
  feverActive: boolean;
  feverTimeLeft: number;
  coins: number;
  earnedCoins?: number;
  equippedAccessory: AccessoryId;
  hapticsEnabled: boolean;
  muted: boolean;
  bgmMuted: boolean;
  inDanger: boolean;
  progress: SaveProgress;
  accentHex: string;
  winStars?: number;
  winBonus?: number;
  winQuote?: string;
  loseQuote?: string;
  storyChapter: string;
  storyIntro: string;
  storyOutro: string;
  hasNextLevel: boolean;
  nextBubbleColor: BubbleColor;
  nextBubbleSpecial: SpecialType;
}
