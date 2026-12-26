export type BubbleColor = 'pink' | 'blue' | 'yellow' | 'mint' | 'purple' | 'coral';

export type SpecialType = 'none' | 'bomb' | 'rainbow' | 'lightning';

export type AnimalId = 'cat' | 'dog' | 'bunny' | 'panda' | 'penguin' | 'snake';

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
  cause: 'match' | 'bomb' | 'rainbow' | 'lightning' | 'ultimate';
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
  propType: 'catCafe' | 'dogPark' | 'bunnyHouse' | 'pandaOnsen' | 'penguinIce' | 'snakeGarden';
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
  /**
   * Space-separated tokens per row.
   * `.` = empty
   * `P` pink, `B` blue, `Y` yellow, `M` mint, `V` purple, `C` coral
   * `*` bomb, `R` rainbow, `L` lightning
   * Add `!` suffix for frost shell (e.g. `P!`, `B!`)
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
}

export interface AimPreview {
  points: Array<{ x: number; y: number }>;
  landingCell: { row: number; col: number } | null;
  hitPoint: { x: number; y: number };
  isBeam: boolean;
  beamHitPositions: Array<{ x: number; y: number }>;
  willPop?: boolean;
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
  muted: boolean;
  bgmMuted: boolean;
  inDanger: boolean;
  progress: SaveProgress;
  accentHex: string;
  winStars?: number;
  winBonus?: number;
  winQuote?: string;
  loseQuote?: string;
  hasNextLevel: boolean;
  nextBubbleColor: BubbleColor;
  nextBubbleSpecial: SpecialType;
}
