import {
  DANGER_LINE_Y,
  LAUNCHER_X,
  LAUNCHER_Y,
  MAX_AIM_ANGLE,
  MIN_AIM_ANGLE,
  ROW_SPACING,
  cellKey,
  computeAimTrajectory,
  computeBeamHits,
  computeSerpentHits,
  cycleChameleonBubbles,
  findSnapCell,
  getCeilingY,
  getColsForRow,
  getLowestBubbleY,
  getRemainingColors,
  hasClearableBubbles,
  hexToWorld,
  insertEndlessWave,
  resolveImpact,
  resolveRemovalSet,
  resolveSingleClusterRainbow,
  stepProjectile,
} from './hexGrid';
import { BUBBLE_COLORS, LEVELS, allocateCellId, getLevelById, parseLevelGrid } from './levels';
import { ACCESSORIES, createEndlessLevel, generateDailyLevel, getTodayDateKey } from './modes';
import { CODEX_PAT_GOAL, CODEX_PAT_REWARD } from '../ui/storyCodexData';
import type {
  AccessoryId,
  AimPreview,
  AnimalId,
  AnimalMood,
  BossDamageEvent,
  BubbleColor,
  CellBubble,
  ChainBreakEvent,
  ChameleonShiftEvent,
  DropEvent,
  FloatingTextEvent,
  GameMode,
  GamePhase,
  HudSnapshot,
  IceCrackEvent,
  LevelConfig,
  PopEvent,
  PortalWarpEvent,
  ProjectileState,
  QueueBubble,
  ResolutionResult,
  SaveProgress,
  SpecialTriggerEvent,
  SpecialType,
} from './types';

const SAVE_KEY = 'pawpop3d_save_v1';
const SKILL_CHARGE_PER_POP = 3.2;
const SKILL_CHARGE_PER_DROP = 1.8;
const FEVER_DURATION = 12.0;

export interface EngineCallbacks {
  onLevelLoaded: (level: LevelConfig) => void;
  onGridChanged: (grid: Map<string, CellBubble>, ceilingSteps: number) => void;
  onQueueChanged: (current: QueueBubble, next: QueueBubble, armedUltimate: boolean) => void;
  onProjectilesUpdated: (projectiles: ProjectileState[]) => void;
  onAimUpdated: (angle: number, preview: AimPreview, visible: boolean) => void;
  onPopEvents: (events: PopEvent[]) => void;
  onDropEvents: (events: DropEvent[]) => void;
  onIceCracks: (events: IceCrackEvent[]) => void;
  onChainBreaks?: (events: ChainBreakEvent[]) => void;
  onBossDamages?: (events: BossDamageEvent[]) => void;
  onPortalWarp?: (event: PortalWarpEvent) => void;
  onChameleonShifts?: (events: ChameleonShiftEvent[]) => void;
  onFeverChanged?: (active: boolean) => void;
  onSpecialTriggers: (events: SpecialTriggerEvent[]) => void;
  onFloatingText: (event: FloatingTextEvent) => void;
  onAnimalMood: (mood: AnimalMood) => void;
  onCameraShake: (strength: number) => void;
  onHitStop: (seconds: number) => void;
  onShootAnim: (isUltimate: boolean) => void;
  onSwapAnim?: () => void;
  onSkillReady?: () => void;
  onCeilingDrop: (ceilingSteps: number) => void;
  onHaptic?: (kind: 'shoot' | 'pop' | 'special' | 'ceilingWarn' | 'fever' | 'win' | 'pet') => void;
  onSound: (
    kind:
      | 'shoot'
      | 'bounce'
      | 'snap'
      | 'swap'
      | 'pop'
      | 'drop'
      | 'bomb'
      | 'lightning'
      | 'rainbow'
      | 'ice'
      | 'chain'
      | 'portal'
      | 'bossHit'
      | 'fever'
      | 'coin'
      | 'skillReady'
      | 'ultimate'
      | 'ceilingWarn'
      | 'ceiling'
      | 'win'
      | 'lose',
    arg?: number | string
  ) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onVictoryConfetti: () => void;
}

function loadSave(): SaveProgress {
  const defaults: SaveProgress = {
    unlockedLevel: 1,
    stars: {},
    highScores: {},
    muted: false,
    bgmMuted: false,
    unlockAllPreview: false,
    coins: 0,
    unlockedAccessories: ['none'],
    equippedAccessories: {},
    endlessBestScore: 0,
    endlessBestWave: 1,
    dailyRecords: {},
    hapticsEnabled: true,
    tutorialCompleted: false,
    codexPetCounts: {},
    codexRewardClaimed: [],
  };
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveProgress>;
    const stars = parsed.stars ?? {};
    const totalStars = Object.values(stars).reduce((acc, s) => acc + (Number(s) || 0), 0);
    // Retroactive starter coins for existing v1 players
    const coins = typeof parsed.coins === 'number' ? parsed.coins : Math.max(0, totalStars * 20);
    const unlockedAccessories = Array.isArray(parsed.unlockedAccessories)
      ? Array.from(new Set<AccessoryId>(['none', ...parsed.unlockedAccessories]))
      : ['none' as AccessoryId];
    return {
      unlockedLevel: Math.max(1, Math.min(LEVELS.length, parsed.unlockedLevel ?? 1)),
      stars,
      highScores: parsed.highScores ?? {},
      muted: Boolean(parsed.muted),
      bgmMuted: Boolean(parsed.bgmMuted),
      unlockAllPreview: Boolean(parsed.unlockAllPreview),
      coins,
      unlockedAccessories,
      equippedAccessories: parsed.equippedAccessories ?? {},
      endlessBestScore: Number(parsed.endlessBestScore ?? 0),
      endlessBestWave: Number(parsed.endlessBestWave ?? 1),
      dailyRecords: parsed.dailyRecords ?? {},
      hapticsEnabled: parsed.hapticsEnabled !== false,
      tutorialCompleted: Boolean(parsed.tutorialCompleted),
      codexPetCounts: parsed.codexPetCounts ?? {},
      codexRewardClaimed: Array.isArray(parsed.codexRewardClaimed)
        ? Array.from(new Set<AnimalId>(parsed.codexRewardClaimed))
        : [],
    };
  } catch {
    return defaults;
  }
}

function persistSave(save: SaveProgress): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // ignore storage errors
  }
}

export class GameEngine {
  private callbacks: EngineCallbacks;
  private save: SaveProgress;
  private phase: GamePhase = 'title';
  private mode: GameMode = 'story';
  private wave = 1;
  private level: LevelConfig = LEVELS[0];
  private grid: Map<string, CellBubble> = new Map();
  private nextCellId = 1;
  private nextProjId = 1;
  private projectiles: ProjectileState[] = [];
  private aimAngle = Math.PI / 2;

  private currentBubble: QueueBubble = { color: 'pink', special: 'none' };
  private nextBubble: QueueBubble = { color: 'blue', special: 'none' };

  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private shotsFired = 0;
  private shotsUntilDrop = 8;
  private ceilingSteps = 0;
  private skillCharge = 0;
  private armedUltimate = false;
  private feverMeter = 0;
  private feverActive = false;
  private feverTimeLeft = 0;
  private bossDefeats = 0;
  private inDanger = false;
  private resolveWaitTimer = 0;
  private lastShotResolvedAnything = false;

  private winStars = 0;
  private winBonus = 0;
  private earnedCoins = 0;
  private scheduledTimers: number[] = [];

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.save = loadSave();
  }

  getSave(): SaveProgress {
    return {
      ...this.save,
      stars: { ...this.save.stars },
      highScores: { ...this.save.highScores },
      unlockedAccessories: [...this.save.unlockedAccessories],
      equippedAccessories: { ...this.save.equippedAccessories },
      dailyRecords: { ...this.save.dailyRecords },
      codexPetCounts: { ...(this.save.codexPetCounts ?? {}) },
      codexRewardClaimed: [...(this.save.codexRewardClaimed ?? [])],
    };
  }

  getMode(): GameMode {
    return this.mode;
  }

  getEquippedAccessory(animalId: AnimalId = this.level.animalId): AccessoryId {
    return this.save.equippedAccessories[animalId] ?? 'none';
  }

  buyOrEquipAccessory(animalId: AnimalId, accId: AccessoryId): { ok: boolean; equipped: AccessoryId } {
    const meta = ACCESSORIES.find((a) => a.id === accId);
    if (!meta) return { ok: false, equipped: this.getEquippedAccessory(animalId) };
    if (!this.save.unlockedAccessories.includes(accId)) {
      if (this.save.coins < meta.price) {
        return { ok: false, equipped: this.getEquippedAccessory(animalId) };
      }
      this.save.coins -= meta.price;
      this.save.unlockedAccessories.push(accId);
      this.callbacks.onSound('coin');
    } else {
      this.callbacks.onSound('swap');
    }
    this.save.equippedAccessories[animalId] = accId;
    persistSave(this.save);
    this.emitHud();
    return { ok: true, equipped: accId };
  }

  toggleHaptics(): boolean {
    this.save.hapticsEnabled = !this.save.hapticsEnabled;
    persistSave(this.save);
    this.emitHud();
    return this.save.hapticsEnabled;
  }

  petCodexAnimal(animalId: AnimalId): { count: number; rewardClaimed: boolean; coinsEarned: number } {
    const counts = this.save.codexPetCounts ?? (this.save.codexPetCounts = {});
    const claimed = this.save.codexRewardClaimed ?? (this.save.codexRewardClaimed = []);
    const nextCount = (counts[animalId] ?? 0) + 1;
    counts[animalId] = nextCount;
    let coinsEarned = 0;
    let rewardClaimed = claimed.includes(animalId);
    if (!rewardClaimed && nextCount >= CODEX_PAT_GOAL) {
      claimed.push(animalId);
      this.save.coins += CODEX_PAT_REWARD;
      coinsEarned = CODEX_PAT_REWARD;
      rewardClaimed = true;
      this.callbacks.onSound('coin');
    } else {
      this.callbacks.onSound('pop', Math.min(nextCount, 6));
    }
    persistSave(this.save);
    this.emitHud();
    return { count: nextCount, rewardClaimed, coinsEarned };
  }

  markTutorialCompleted(): void {
    if (!this.save.tutorialCompleted) {
      this.save.tutorialCompleted = true;
      persistSave(this.save);
      this.emitHud();
    }
  }

  getPhase(): GamePhase {
    return this.phase;
  }

  getLevel(): LevelConfig {
    return this.level;
  }

  isMuted(): boolean {
    return this.save.muted;
  }

  toggleMute(): boolean {
    this.save.muted = !this.save.muted;
    persistSave(this.save);
    this.emitHud();
    return this.save.muted;
  }

  isBgmMuted(): boolean {
    return this.save.bgmMuted;
  }

  toggleBgmMute(): boolean {
    this.save.bgmMuted = !this.save.bgmMuted;
    persistSave(this.save);
    this.emitHud();
    return this.save.bgmMuted;
  }

  setUnlockAllPreview(enabled: boolean): void {
    this.save.unlockAllPreview = enabled;
    persistSave(this.save);
    this.emitHud();
  }

  isLevelUnlocked(levelId: number): boolean {
    return this.save.unlockAllPreview || levelId <= this.save.unlockedLevel;
  }

  bootTitle(): void {
    this.mode = 'story';
    this.loadLevelConfig(getLevelById(1), 'title');
  }

  startLevel(levelId: number): void {
    this.mode = 'story';
    this.loadLevelConfig(getLevelById(levelId), 'playing');
  }

  startEndless(animalId?: AnimalId): void {
    this.mode = 'endless';
    const chosen = animalId ?? this.level.animalId ?? 'cat';
    this.loadLevelConfig(createEndlessLevel(chosen), 'playing');
  }

  startDaily(dateKey = getTodayDateKey()): void {
    this.mode = 'daily';
    this.loadLevelConfig(generateDailyLevel(dateKey), 'playing');
  }

  restartLevel(): void {
    if (this.mode === 'endless') {
      this.startEndless(this.level.animalId);
    } else if (this.mode === 'daily') {
      this.startDaily(this.level.dailyDate ?? getTodayDateKey());
    } else {
      this.loadLevelConfig(getLevelById(this.level.id), 'playing');
    }
  }

  setPaused(paused: boolean): void {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    this.phase = paused ? 'paused' : 'playing';
    this.emitAim();
    this.emitHud();
  }

  returnToTitle(): void {
    this.clearTimers();
    this.phase = 'title';
    this.armedUltimate = false;
    this.emitAim();
    this.callbacks.onAnimalMood('idle');
    this.emitHud();
  }

  private clearTimers(): void {
    for (const id of this.scheduledTimers) {
      window.clearTimeout(id);
    }
    this.scheduledTimers = [];
  }

  private loadLevelConfig(level: LevelConfig, phase: GamePhase): void {
    this.clearTimers();
    this.level = level;
    this.wave = 1;
    const parsed = parseLevelGrid(this.level);
    this.grid = parsed.grid;
    this.nextCellId = parsed.nextId;
    this.projectiles = [];
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.shotsFired = 0;
    this.ceilingSteps = 0;
    this.shotsUntilDrop = this.level.ceilingInterval;
    this.skillCharge = 0;
    this.armedUltimate = false;
    this.setFeverActive(false);
    this.feverMeter = 0;
    this.feverTimeLeft = 0;
    this.bossDefeats = 0;
    this.inDanger = false;
    this.resolveWaitTimer = 0;
    this.winStars = 0;
    this.winBonus = 0;
    this.earnedCoins = 0;
    this.aimAngle = Math.PI / 2;
    this.phase = phase;

    this.currentBubble = this.pickNextQueueBubble(true);
    this.nextBubble = this.pickNextQueueBubble(true);

    this.callbacks.onLevelLoaded(this.level);
    this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
    this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, this.armedUltimate);
    this.callbacks.onProjectilesUpdated(this.projectiles);
    this.callbacks.onAnimalMood('idle');
    this.emitAim();
    this.emitHud();
  }

  private setFeverActive(active: boolean): void {
    if (this.feverActive === active) return;
    this.feverActive = active;
    this.callbacks.onFeverChanged?.(active);
    if (active) {
      this.feverTimeLeft = FEVER_DURATION;
      this.callbacks.onSound('fever');
      this.callbacks.onHaptic?.('fever');
      this.callbacks.onAnimalMood('cheer');
      this.callbacks.onFloatingText({
        text: '🔥 FEVER TIME ×2!!',
        subText: '雙倍分數・角色熱舞打氣!',
        x: 0,
        y: 1.0,
        color: '#ffef52',
        scale: 1.38,
      });
    }
  }

  private pickNextQueueBubble(forceNormal = false): QueueBubble {
    const remaining = getRemainingColors(this.grid);
    const pool = remaining.length > 0 ? remaining : this.level.colors;
    const color = pool[Math.floor(Math.random() * pool.length)];

    if (
      !forceNormal &&
      this.shotsFired > 0 &&
      this.currentBubble.special === 'none' &&
      this.nextBubble.special === 'none'
    ) {
      const guaranteed = this.shotsFired % 9 === 0;
      const lucky = this.shotsFired >= 4 && Math.random() < 0.08;
      if (guaranteed || lucky) {
        const specials: SpecialType[] = ['bomb', 'rainbow', 'lightning'];
        const chosen = specials[Math.floor(Math.random() * specials.length)];
        return {
          color: chosen === 'bomb' ? 'coral' : chosen === 'lightning' ? 'blue' : 'purple',
          special: chosen,
        };
      }
    }

    return { color, special: 'none' };
  }

  private ensurePlayableQueue(): void {
    const remaining = getRemainingColors(this.grid);
    if (remaining.length === 0) return;
    if (this.currentBubble.special === 'none' && !this.currentBubble.ultimate && !remaining.includes(this.currentBubble.color)) {
      this.currentBubble.color = remaining[Math.floor(Math.random() * remaining.length)];
    }
    if (this.nextBubble.special === 'none' && !remaining.includes(this.nextBubble.color)) {
      this.nextBubble.color = remaining[Math.floor(Math.random() * remaining.length)];
    }
  }

  setAimAngle(angle: number): void {
    this.aimAngle = Math.max(MIN_AIM_ANGLE, Math.min(MAX_AIM_ANGLE, angle));
    this.emitAim();
  }

  swapBubbles(): void {
    if (this.phase !== 'playing') return;
    if (this.projectiles.length > 0 || this.resolveWaitTimer > 0) return;
    if (this.armedUltimate) return;
    const tmp = this.currentBubble;
    this.currentBubble = this.nextBubble;
    this.nextBubble = tmp;
    this.callbacks.onSound('swap');
    this.callbacks.onSwapAnim?.();
    this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, this.armedUltimate);
    this.emitAim();
    this.emitHud();
  }

  triggerSkill(): void {
    if (this.phase !== 'playing') return;
    if (this.projectiles.length > 0 || this.resolveWaitTimer > 0) return;
    if (this.skillCharge < 100 && !this.armedUltimate) return;

    if (this.armedUltimate) {
      this.armedUltimate = false;
      this.currentBubble.ultimate = undefined;
      this.callbacks.onSound('swap');
      this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, false);
      this.emitAim();
      this.emitHud();
      return;
    }

    if (this.level.skillMode === 'instant') {
      this.executeInstantUltimate();
    } else {
      this.armedUltimate = true;
      this.callbacks.onSound('skillReady');
      this.callbacks.onAnimalMood('cast');
      this.callbacks.onFloatingText({
        text: `${this.level.skillIcon} ${this.level.skillName} 就緒!`,
        subText: '瞄準方向發射大招！',
        x: 0,
        y: -2.0,
        color: this.level.theme.accentHex,
        scale: 1.15,
      });
      this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, true);
      this.emitAim();
      this.emitHud();
    }
  }

  shoot(): void {
    if (this.phase !== 'playing') return;
    if (this.projectiles.length > 0 || this.resolveWaitTimer > 0) return;

    if (this.armedUltimate) {
      this.executeAimUltimate();
      return;
    }

    const speed = 26;
    const proj: ProjectileState = {
      id: this.nextProjId++,
      x: LAUNCHER_X,
      y: LAUNCHER_Y,
      vx: Math.cos(this.aimAngle) * speed,
      vy: Math.sin(this.aimAngle) * speed,
      color: this.currentBubble.color,
      special: this.currentBubble.special,
      bounces: 0,
      trail: [{ x: LAUNCHER_X, y: LAUNCHER_Y }],
      delayTimer: 0,
      stepRemainder: 0,
    };

    this.projectiles.push(proj);
    this.shotsFired++;
    this.lastShotResolvedAnything = false;

    this.currentBubble = this.nextBubble;
    this.nextBubble = this.pickNextQueueBubble(false);

    this.callbacks.onSound('shoot');
    this.callbacks.onHaptic?.('shoot');
    this.callbacks.onShootAnim(false);
    this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, this.armedUltimate);
    this.callbacks.onProjectilesUpdated(this.projectiles);
    this.emitAim();
    this.emitHud();
  }

  private executeAimUltimate(): void {
    const animalId = this.level.animalId;
    this.skillCharge = 0;
    this.armedUltimate = false;
    this.callbacks.onSound('ultimate', animalId);
    this.callbacks.onAnimalMood('cast');
    this.callbacks.onShootAnim(true);
    this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, false);

    if (animalId === 'cat') {
      // Giant Paw Mega-Bomb projectile
      const speed = 24;
      this.projectiles.push({
        id: this.nextProjId++,
        x: LAUNCHER_X,
        y: LAUNCHER_Y,
        vx: Math.cos(this.aimAngle) * speed,
        vy: Math.sin(this.aimAngle) * speed,
        color: 'pink',
        special: 'bomb',
        ultimate: 'cat',
        bounces: 0,
        trail: [{ x: LAUNCHER_X, y: LAUNCHER_Y }],
        delayTimer: 0,
        stepRemainder: 0,
      });
      this.lastShotResolvedAnything = true;
      this.callbacks.onProjectilesUpdated(this.projectiles);
    } else if (animalId === 'dog') {
      // Balanced precision Golden Bone Beam (straight, up to 6 bubbles)
      const { pathPoints, hitCells } = computeBeamHits(
        this.grid,
        LAUNCHER_X,
        LAUNCHER_Y,
        this.aimAngle,
        this.ceilingSteps,
        0.62,
        0,
        6
      );
      const seeds = hitCells.map((cell, i) => ({
        cell,
        cause: 'ultimate' as const,
        delayMs: 30 + i * 26,
      }));
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'dog',
        x: LAUNCHER_X,
        y: LAUNCHER_Y,
        angle: this.aimAngle,
        pathPoints,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.5);
      this.callbacks.onHitStop(0.04);
      this.callbacks.onFloatingText({
        text: '🦴 黃金骨頭雷射!',
        subText: `貫穿 ${res.pops.length} 粒!`,
        x: 0,
        y: 0.6,
        color: '#ffd230',
        scale: 1.25,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.45;
    } else if (animalId === 'bunny') {
      // Balanced Twin Rainbow Orbs (2 precision orbs, each clears 1 color cluster)
      const offsets = [-0.15, 0.15];
      const speed = 25;
      offsets.forEach((off, idx) => {
        const ang = Math.max(MIN_AIM_ANGLE, Math.min(MAX_AIM_ANGLE, this.aimAngle + off));
        this.projectiles.push({
          id: this.nextProjId++,
          x: LAUNCHER_X,
          y: LAUNCHER_Y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          color: 'purple',
          special: 'rainbow',
          ultimate: 'bunny',
          bounces: 0,
          trail: [{ x: LAUNCHER_X, y: LAUNCHER_Y }],
          delayTimer: idx * 0.11,
          stepRemainder: 0,
        });
      });
      this.lastShotResolvedAnything = true;
      this.callbacks.onFloatingText({
        text: '🌈 彩虹雙重魔法彈!',
        x: 0,
        y: -1.2,
        color: '#e396ff',
        scale: 1.25,
      });
      this.callbacks.onProjectilesUpdated(this.projectiles);
    } else if (animalId === 'snake') {
      // Balanced Emerald Serpent S-Curve Strike (straight axis, up to 7 bubbles)
      const { pathPoints, hitCells } = computeSerpentHits(
        this.grid,
        LAUNCHER_X,
        LAUNCHER_Y,
        this.aimAngle,
        this.ceilingSteps,
        0.78,
        0.9,
        0.64,
        0,
        7
      );
      const seeds = hitCells.map((cell, i) => ({
        cell,
        cause: 'ultimate' as const,
        delayMs: 25 + i * 24,
      }));
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'snake',
        x: LAUNCHER_X,
        y: LAUNCHER_Y,
        angle: this.aimAngle,
        pathPoints,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.55);
      this.callbacks.onHitStop(0.042);
      this.callbacks.onFloatingText({
        text: '🐍 翡翠靈蛇衝擊!',
        subText: `橫掃 ${res.pops.length} 粒!`,
        x: 0,
        y: 0.6,
        color: '#22f29c',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.55;
    } else if (animalId === 'fox') {
      // Twin angled Kitsune Fire beams!
      const hitMap = new Map<number, CellBubble>();
      const paths: Array<{ x: number; y: number }> = [];
      for (const off of [-0.14, 0.14]) {
        const ang = Math.max(MIN_AIM_ANGLE, Math.min(MAX_AIM_ANGLE, this.aimAngle + off));
        const b = computeBeamHits(this.grid, LAUNCHER_X, LAUNCHER_Y, ang, this.ceilingSteps, 0.62, 0, 5);
        b.hitCells.forEach((c) => hitMap.set(c.id, c));
        paths.push(...b.pathPoints);
      }
      const seeds = Array.from(hitMap.values()).slice(0, 8).map((cell, i) => ({
        cell,
        cause: 'ultimate' as const,
        delayMs: 25 + i * 24,
      }));
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'fox',
        x: LAUNCHER_X,
        y: LAUNCHER_Y,
        angle: this.aimAngle,
        pathPoints: paths,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.55);
      this.callbacks.onHitStop(0.042);
      this.callbacks.onHaptic?.('special');
      this.callbacks.onFloatingText({
        text: '🦊 狐火雙翼烈焰!',
        subText: `橫掃 ${seeds.length} 粒目標!`,
        x: 0,
        y: 0.6,
        color: '#ff6d4d',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.55;
    }

    this.emitAim();
    this.emitHud();
  }

  private executeInstantUltimate(): void {
    const animalId = this.level.animalId;
    this.skillCharge = 0;
    this.callbacks.onSound('ultimate', animalId);
    this.callbacks.onHaptic?.('special');
    this.callbacks.onAnimalMood('cast');
    this.callbacks.onShootAnim(true);

    if (animalId === 'panda') {
      // Balanced Bamboo Quake: destroy lowest 1 occupied row (+ cracks frost above!)
      const rowSet = new Set<number>();
      for (const cell of this.grid.values()) {
        if (cell.special !== 'portal') rowSet.add(cell.row);
      }
      const sortedRows = Array.from(rowSet).sort((a, b) => b - a);
      const targetRows = sortedRows.slice(0, 1);
      const seeds: Array<{ cell: CellBubble; cause: 'ultimate'; delayMs: number }> = [];
      for (const r of targetRows) {
        const cols = getColsForRow(r);
        for (let c = 0; c < cols; c++) {
          const cell = this.grid.get(cellKey(r, c));
          if (cell && cell.special !== 'portal') {
            seeds.push({ cell, cause: 'ultimate', delayMs: 40 + Math.abs(c - 4.5) * 32 });
          }
        }
      }
      const avgY = targetRows.length > 0 ? hexToWorld(targetRows[0], 0, this.ceilingSteps).y : 0;
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'panda',
        x: 0,
        y: avgY,
        rows: targetRows,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.55);
      this.callbacks.onHitStop(0.045);
      this.callbacks.onFloatingText({
        text: '🎋 竹葉震地波!',
        subText: '震碎最底 1 整行!',
        x: 0,
        y: avgY + 0.8,
        color: '#32df8e',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.5;
    } else if (animalId === 'capybara') {
      // Yuzu Onsen Tidal Wave: sweeps lowest 8 clearable bubbles!
      const lowest = Array.from(this.grid.values())
        .filter((c) => c.special !== 'portal')
        .sort((a, b) => b.row - a.row || Math.abs(a.col - 4.5) - Math.abs(b.col - 4.5))
        .slice(0, 8);
      const avgY = lowest.length > 0 ? hexToWorld(lowest[0].row, 0, this.ceilingSteps).y : 0;
      const seeds = lowest.map((cell, idx) => ({ cell, cause: 'ultimate' as const, delayMs: 40 + idx * 28 }));
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'capybara',
        x: 0,
        y: avgY,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.5);
      this.callbacks.onHitStop(0.04);
      this.callbacks.onFloatingText({
        text: '🍊 柚子溫泉大浪!',
        subText: `沖走 ${lowest.length} 粒目標!`,
        x: 0,
        y: avgY + 0.9,
        color: '#ffbc36',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.55;
    } else if (animalId === 'owl') {
      // Starlight Wisdom Storm: smart priority lock on Boss / Chained / Chameleon / Lowest (7 targets!)
      const candidates = Array.from(this.grid.values())
        .filter((c) => c.special !== 'portal')
        .sort((a, b) => {
          const pri = (c: CellBubble) =>
            (c.bossHP ? 400 : 0) + (c.chainHP ? 220 : 0) + (c.chameleon ? 140 : 0) + c.row * 10;
          return pri(b) - pri(a);
        })
        .slice(0, 7);
      const seeds = candidates.map((cell, idx) => ({ cell, cause: 'ultimate' as const, delayMs: 120 + idx * 32 }));
      const targets = candidates.map((cell) => {
        const pos = hexToWorld(cell.row, cell.col, this.ceilingSteps);
        return { x: pos.x, y: pos.y, color: cell.color };
      });
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'owl',
        x: 0,
        y: 1.6,
        targets,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.48);
      this.callbacks.onHitStop(0.04);
      this.callbacks.onFloatingText({
        text: '🦉 星月智慧風暴!',
        subText: `精準鎖定 ${targets.length} 粒重點目標!`,
        x: 0,
        y: 1.6,
        color: '#d4b5ff',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.65;
    } else if (animalId === 'penguin') {
      // Balanced Aurora Ice Storm: up to 7 lowest bubbles of the most frequent normal color!
      const counts = new Map<BubbleColor, number>();
      for (const cell of this.grid.values()) {
        if (cell.special !== 'none') continue;
        counts.set(cell.color, (counts.get(cell.color) ?? 0) + 1);
      }
      let topColor: BubbleColor = this.level.colors[0];
      let topCount = -1;
      for (const [color, count] of counts.entries()) {
        if (count > topCount) {
          topCount = count;
          topColor = color;
        }
      }
      const matching = Array.from(this.grid.values())
        .filter((c) => c.special === 'none' && c.color === topColor)
        .sort((a, b) => b.row - a.row)
        .slice(0, 7);

      const seeds: Array<{ cell: CellBubble; cause: 'ultimate'; delayMs: number }> = [];
      const targets: Array<{ x: number; y: number; color: BubbleColor }> = [];
      matching.forEach((cell, idx) => {
        seeds.push({ cell, cause: 'ultimate', delayMs: 200 + idx * 28 });
        const pos = hexToWorld(cell.row, cell.col, this.ceilingSteps);
        targets.push({ x: pos.x, y: pos.y, color: cell.color });
      });
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'penguin',
        x: 0,
        y: 1.2,
        targets,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.48);
      this.callbacks.onHitStop(0.04);
      this.callbacks.onFloatingText({
        text: '❄️ 極光冰晶風暴!',
        subText: `凍碎 ${targets.length} 粒${BUBBLE_COLORS[topColor].label}!`,
        x: 0,
        y: 1.2,
        color: '#6ce2ff',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      this.resolveWaitTimer = 0.65;
    }

    this.emitAim();
    this.emitHud();
  }

  update(dt: number): void {
    if (this.phase !== 'playing') return;

    if (this.feverActive) {
      this.feverTimeLeft = Math.max(0, this.feverTimeLeft - dt);
      this.feverMeter = Math.round((this.feverTimeLeft / FEVER_DURATION) * 100);
      if (this.feverTimeLeft <= 0) {
        this.setFeverActive(false);
        this.feverMeter = 0;
        this.emitHud();
      }
    }

    if (this.projectiles.length > 0) {
      const remaining: ProjectileState[] = [];
      let anyHit = false;

      for (const proj of this.projectiles) {
        if (proj.delayTimer > 0) {
          proj.delayTimer -= dt;
          remaining.push(proj);
          continue;
        }

        const speed = proj.ultimate === 'cat' ? 24 : 26;
        const step = stepProjectile(proj, this.grid, this.ceilingSteps, dt, speed);
        if (step.bouncedWall) {
          this.callbacks.onSound('bounce');
        }
        if (step.warpedPortal) {
          this.callbacks.onSound('portal');
          this.callbacks.onHaptic?.('special');
          this.callbacks.onPortalWarp?.(step.warpedPortal);
          this.callbacks.onFloatingText({
            text: '🌀 穿門妙射!',
            x: step.warpedPortal.toX,
            y: step.warpedPortal.toY + 0.5,
            color: '#c49eff',
            scale: 1.0,
          });
        }

        if (step.hit) {
          anyHit = true;
          this.handleProjectileImpact(proj, step.hitX, step.hitY, step.hitCells, step.hitCeiling);
        } else if (proj.y > 12 || proj.y < -12) {
          // Safety bounds discard
          anyHit = true;
        } else {
          remaining.push(proj);
        }
      }

      this.projectiles = remaining;
      this.callbacks.onProjectilesUpdated(this.projectiles);

      if (anyHit && this.projectiles.length === 0) {
        this.resolveWaitTimer = this.lastShotResolvedAnything ? 0.24 : 0.08;
      }
      return;
    }

    if (this.resolveWaitTimer > 0) {
      this.resolveWaitTimer -= dt;
      if (this.resolveWaitTimer <= 0) {
        this.finishTurn();
      }
    }
  }

  private handleProjectileImpact(
    proj: ProjectileState,
    hitX: number,
    hitY: number,
    hitCells: CellBubble[],
    hitCeiling: boolean
  ): void {
    if (proj.ultimate === 'cat') {
      // Balanced Cat Mega-Paw Explosion: focused blast (~7-9 bubbles) around impact!
      const blastRadius = 1.68;
      const seeds: Array<{ cell: CellBubble; cause: 'ultimate'; delayMs: number }> = [];
      for (const cell of this.grid.values()) {
        const pos = hexToWorld(cell.row, cell.col, this.ceilingSteps);
        const d = Math.hypot(pos.x - hitX, pos.y - hitY);
        if (d <= blastRadius) {
          seeds.push({ cell, cause: 'ultimate', delayMs: Math.round(d * 34) });
        }
      }
      const trigger: SpecialTriggerEvent = {
        type: 'ultimate',
        animalId: 'cat',
        x: hitX,
        y: hitY,
      };
      const res = resolveRemovalSet(this.grid, seeds, this.ceilingSteps, [trigger], true);
      this.callbacks.onCameraShake(0.55);
      this.callbacks.onHitStop(0.045);
      this.callbacks.onFloatingText({
        text: '🐾 肉球大爆炸!',
        subText: `炸爆 ${res.pops.length} 粒!`,
        x: hitX,
        y: hitY + 0.7,
        color: '#ff6ba9',
        scale: 1.28,
      });
      this.applyResolution(res, true);
      return;
    }

    const snap = findSnapCell(this.grid, hitX, hitY, this.ceilingSteps, hitCells, hitCeiling);
    const snappedBubble: CellBubble = {
      id: allocateCellId(),
      row: snap.row,
      col: snap.col,
      color: proj.color,
      special: proj.special,
      frostHP: 0,
    };

    const res =
      proj.ultimate === 'bunny'
        ? resolveSingleClusterRainbow(this.grid, snappedBubble, this.ceilingSteps)
        : resolveImpact(this.grid, snappedBubble, this.ceilingSteps);

    if (res.pops.length > 0 || res.chainBreaks.length > 0 || res.bossDamages.length > 0) {
      this.lastShotResolvedAnything = true;
      this.applyResolution(res, Boolean(proj.ultimate));
    } else if (res.cracks.length > 0) {
      this.callbacks.onSound('ice');
      this.callbacks.onIceCracks(res.cracks);
      this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
      this.callbacks.onFloatingText({
        text: '破冰!',
        x: res.cracks[0].x,
        y: res.cracks[0].y + 0.4,
        color: '#9cf1ff',
        scale: 1.05,
      });
    } else {
      this.callbacks.onSound('snap');
      this.combo = 0;
      this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
    }
  }

  private applyResolution(res: ResolutionResult, isFromUltimate: boolean): void {
    const prevCharge = this.skillCharge;

    if (res.pops.length > 0) {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    }

    const feverMult = this.feverActive ? 2 : 1;
    const comboMult = Math.min(4.0, 1 + (this.combo - 1) * 0.35);
    const bossBonus = res.bossDamages.filter((b) => b.defeated).length * 1200;
    const popPoints = Math.round(res.pops.length * 100 * comboMult * feverMult);
    const dropPoints = Math.round(res.drops.length * 160 * comboMult * feverMult);
    const chainPoints = res.chainCount * 220 * feverMult;
    const totalGain = popPoints + dropPoints + chainPoints + bossBonus * feverMult;

    this.score += totalGain;

    // Fever meter charges on combos & pops!
    if (!this.feverActive && (res.pops.length > 0 || res.drops.length > 0)) {
      const fGain = res.pops.length * 3.8 + res.drops.length * 2.2 + (this.combo >= 2 ? this.combo * 4.5 : 0);
      this.feverMeter = Math.min(100, this.feverMeter + fGain);
      if (this.feverMeter >= 100) {
        this.setFeverActive(true);
      }
    }

    if (res.pops.length > 0) {
      this.callbacks.onHaptic?.(res.triggers.length > 0 || res.bossDamages.some((b) => b.defeated) ? 'special' : 'pop');
    }

    if (res.chainBreaks.length > 0) {
      this.callbacks.onSound('chain');
      this.callbacks.onChainBreaks?.(res.chainBreaks);
      this.callbacks.onFloatingText({
        text: '⛓️ 鎖鏈破解!',
        x: res.chainBreaks[0].x,
        y: res.chainBreaks[0].y + 0.45,
        color: '#ffe07d',
        scale: 1.05,
      });
    }

    if (res.bossDamages.length > 0) {
      this.callbacks.onBossDamages?.(res.bossDamages);
      for (const bd of res.bossDamages) {
        if (bd.defeated) {
          this.bossDefeats++;
          this.callbacks.onSound('bomb');
          this.callbacks.onCameraShake(0.6);
          this.callbacks.onHitStop(0.055);
          this.callbacks.onFloatingText({
            text: '👑 BOSS 擊破!!',
            subText: `+${1200 * feverMult}`,
            x: bd.x,
            y: bd.y + 0.65,
            color: '#ffe042',
            scale: 1.38,
          });
        } else {
          this.callbacks.onSound('bossHit');
          this.callbacks.onCameraShake(0.28);
          this.callbacks.onFloatingText({
            text: `👑 HP ${bd.remainingHP}/${bd.maxHP}`,
            x: bd.x,
            y: bd.y + 0.55,
            color: '#ffd666',
            scale: 1.1,
          });
        }
      }
    }

    if (!isFromUltimate) {
      const gainedCharge = res.pops.length * SKILL_CHARGE_PER_POP + res.drops.length * SKILL_CHARGE_PER_DROP + res.chainCount * 4;
      this.skillCharge = Math.min(100, this.skillCharge + gainedCharge);
      if (prevCharge < 100 && this.skillCharge >= 100) {
        this.callbacks.onSound('skillReady');
        this.callbacks.onSkillReady?.();
        this.callbacks.onFloatingText({
          text: `${this.level.skillIcon} 必殺技儲滿!`,
          subText: '撳技能掣發動!',
          x: -2.2,
          y: -3.2,
          color: '#ffe04d',
          scale: 1.15,
        });
      }
    }

    // Play rich sounds & VFX events
    res.triggers.forEach((tr) => {
      if (tr.type === 'bomb') {
        this.callbacks.onSound('bomb');
        this.callbacks.onCameraShake(0.45);
        this.callbacks.onHitStop(0.036);
      } else if (tr.type === 'lightning') {
        this.callbacks.onSound('lightning');
        this.callbacks.onCameraShake(0.32);
      } else if (tr.type === 'rainbow') {
        this.callbacks.onSound('rainbow');
        this.callbacks.onCameraShake(0.28);
      }
    });

    res.pops.forEach((p, idx) => {
      if (idx < 10) {
        const timer = window.setTimeout(() => {
          this.callbacks.onSound('pop', this.combo + Math.floor(idx / 2));
        }, Math.min(p.delayMs, 420));
        this.scheduledTimers.push(timer);
      }
    });

    if (res.cracks.length > 0) {
      this.callbacks.onSound('ice');
      this.callbacks.onIceCracks(res.cracks);
    }

    if (res.drops.length > 0) {
      res.drops.slice(0, 6).forEach((_, i) => {
        const timer = window.setTimeout(() => this.callbacks.onSound('drop', i), 120 + i * 50);
        this.scheduledTimers.push(timer);
      });
    }

    this.callbacks.onSpecialTriggers(res.triggers);
    this.callbacks.onPopEvents(res.pops);
    this.callbacks.onDropEvents(res.drops);
    this.callbacks.onGridChanged(this.grid, this.ceilingSteps);

    // Floating score / praise text
    if (res.pops.length > 0 && !isFromUltimate) {
      const center = res.pops[Math.floor(res.pops.length / 2)];
      let praise = '';
      if (res.pops.length >= 10 || res.chainCount >= 2) praise = '勁爆!! 🔥';
      else if (this.combo >= 4) praise = `${this.combo} 連擊!! ✨`;
      else if (this.combo >= 2) praise = `${this.combo} 連擊!`;
      else if (res.pops.length >= 5) praise = '超正!';
      else praise = 'NICE!';

      this.callbacks.onFloatingText({
        text: praise,
        subText: `+${totalGain}`,
        x: center.x,
        y: center.y + 0.4,
        color: this.combo >= 3 ? '#ffe04d' : '#ffffff',
        scale: Math.min(1.45, 0.95 + res.pops.length * 0.04 + this.combo * 0.06),
      });
    } else if (totalGain > 0 && isFromUltimate) {
      this.callbacks.onFloatingText({
        text: `+${totalGain}`,
        x: 0,
        y: 2.0,
        color: '#ffe04d',
        scale: 1.15,
      });
    }

    if (res.drops.length >= 3) {
      this.callbacks.onFloatingText({
        text: `掉落 +${res.drops.length}!`,
        x: res.drops[0].x * 0.5,
        y: Math.max(-2.5, res.drops[0].y - 0.5),
        color: '#8cf5ff',
        scale: 1.1,
      });
    }

    if (res.pops.length >= 6 || this.combo >= 2) {
      this.callbacks.onAnimalMood('cheer');
      this.callbacks.onCameraShake(Math.min(0.45, 0.14 + res.pops.length * 0.025));
    } else {
      this.callbacks.onAnimalMood('happy');
    }

    this.emitHud();
  }

  private finishTurn(): void {
    if (this.phase !== 'playing') return;

    // Endless mode: insert fresh waves instead of winning at 0!
    if (this.mode === 'endless') {
      this.shotsUntilDrop--;
      if (this.shotsUntilDrop <= 0 || !hasClearableBubbles(this.grid) || this.grid.size <= 8) {
        this.wave++;
        insertEndlessWave(this.grid, this.level.colors, this.wave, allocateCellId);
        this.shotsUntilDrop = Math.max(4, 7 - Math.floor(this.wave / 3));
        this.level.subtitle = `第 ${this.wave} 波`;
        this.callbacks.onSound('ceiling');
        this.callbacks.onHaptic?.('ceilingWarn');
        this.callbacks.onCeilingDrop(this.ceilingSteps);
        this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
        this.callbacks.onCameraShake(0.35);
        this.callbacks.onFloatingText({
          text: `🌊 第 ${this.wave} 波來襲!`,
          subText: this.wave % 5 === 0 ? '👑 Boss 登場!' : '頂部湧入新泡泡!',
          x: 0,
          y: 2.6,
          color: '#ffe066',
          scale: 1.2,
        });
      }
    } else {
      // Story & Daily win check (ignores portal fixtures!)
      if (!hasClearableBubbles(this.grid)) {
        this.handleVictory();
        return;
      }

      // Ceiling drop cadence on miss
      if (!this.lastShotResolvedAnything) {
        this.shotsUntilDrop--;
        if (this.shotsUntilDrop === 1) {
          this.callbacks.onSound('ceilingWarn');
          this.callbacks.onHaptic?.('ceilingWarn');
          this.callbacks.onFloatingText({
            text: '震啊震啊… ⚠️',
            subText: '天花板就快跌落嚟啦！',
            x: 0,
            y: getCeilingY(this.ceilingSteps) - 1.15,
            color: '#ffe066',
            scale: 1.1,
          });
        }
        if (this.shotsUntilDrop <= 0) {
          this.ceilingSteps++;
          this.shotsUntilDrop = this.level.ceilingInterval;
          this.callbacks.onSound('ceiling');
          this.callbacks.onCeilingDrop(this.ceilingSteps);
          this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
          this.callbacks.onCameraShake(0.3);
          this.callbacks.onFloatingText({
            text: '天花板降落!',
            x: 0,
            y: 2.5,
            color: '#ffb0c8',
            scale: 1.15,
          });
        }
      }
    }

    // Chameleon bubbles shift color after every turn!
    const shifts = cycleChameleonBubbles(this.grid, this.level.colors, this.ceilingSteps);
    if (shifts.length > 0) {
      this.callbacks.onChameleonShifts?.(shifts);
      this.callbacks.onGridChanged(this.grid, this.ceilingSteps);
    }

    // Danger / lose check
    const lowestY = getLowestBubbleY(this.grid, this.ceilingSteps);
    if (lowestY !== null && lowestY <= DANGER_LINE_Y) {
      this.handleGameOver();
      return;
    }

    this.inDanger = lowestY !== null && lowestY <= DANGER_LINE_Y + ROW_SPACING * 2.1;
    if (this.inDanger) {
      this.callbacks.onAnimalMood('panic');
    } else if (this.shotsUntilDrop <= 1) {
      this.callbacks.onAnimalMood('warn');
    } else if (this.combo === 0) {
      this.callbacks.onAnimalMood('idle');
    }

    this.ensurePlayableQueue();
    this.callbacks.onQueueChanged(this.currentBubble, this.nextBubble, this.armedUltimate);
    this.emitAim();
    this.emitHud();
  }

  private handleVictory(): void {
    this.phase = 'won';
    this.setFeverActive(false);
    const remainingBonus = Math.max(0, 6 - this.ceilingSteps) * 300;
    this.winBonus = remainingBonus;
    this.score += remainingBonus;

    const [t1, t2, t3] = this.level.starThresholds;
    this.winStars = this.score >= t3 ? 3 : this.score >= t2 ? 2 : this.score >= t1 ? 1 : 1;

    if (this.mode === 'daily') {
      const dateKey = this.level.dailyDate ?? getTodayDateKey();
      const prev = this.save.dailyRecords[dateKey];
      const firstClear = !prev?.cleared;
      this.earnedCoins = (firstClear ? 150 : 60) + this.bossDefeats * 15;
      this.save.coins += this.earnedCoins;
      this.save.dailyRecords[dateKey] = {
        score: Math.max(prev?.score ?? 0, this.score),
        cleared: true,
      };
    } else {
      this.earnedCoins = 60 + this.winStars * 25 + this.bossDefeats * 15;
      this.save.coins += this.earnedCoins;

      const prevStars = this.save.stars[this.level.id] ?? 0;
      if (this.winStars > prevStars) this.save.stars[this.level.id] = this.winStars;

      const prevHigh = this.save.highScores[this.level.id] ?? 0;
      if (this.score > prevHigh) this.save.highScores[this.level.id] = this.score;

      if (this.level.id >= this.save.unlockedLevel && this.level.id < LEVELS.length) {
        this.save.unlockedLevel = this.level.id + 1;
      }
    }
    persistSave(this.save);

    this.callbacks.onSound('win');
    this.callbacks.onHaptic?.('win');
    this.callbacks.onAnimalMood('cheer');
    this.callbacks.onVictoryConfetti();
    this.emitAim();
    this.emitHud();
  }

  private handleGameOver(): void {
    this.phase = 'lost';
    this.setFeverActive(false);
    if (this.mode === 'endless') {
      this.earnedCoins = Math.max(20, Math.floor(this.score / 250));
      this.save.coins += this.earnedCoins;
      if (this.score > this.save.endlessBestScore) this.save.endlessBestScore = this.score;
      if (this.wave > this.save.endlessBestWave) this.save.endlessBestWave = this.wave;
      persistSave(this.save);
    } else if (this.mode === 'daily') {
      const dateKey = this.level.dailyDate ?? getTodayDateKey();
      const prev = this.save.dailyRecords[dateKey];
      this.save.dailyRecords[dateKey] = {
        score: Math.max(prev?.score ?? 0, this.score),
        cleared: Boolean(prev?.cleared),
      };
      persistSave(this.save);
    } else {
      const prevHigh = this.save.highScores[this.level.id] ?? 0;
      if (this.score > prevHigh) {
        this.save.highScores[this.level.id] = this.score;
        persistSave(this.save);
      }
    }
    this.callbacks.onSound('lose');
    this.callbacks.onAnimalMood('sad');
    this.emitAim();
    this.emitHud();
  }

  private emitAim(): void {
    const visible = this.phase === 'playing' && this.projectiles.length === 0 && this.resolveWaitTimer <= 0;
    if (this.armedUltimate && (this.level.animalId === 'dog' || this.level.animalId === 'fox')) {
      const beam = computeBeamHits(this.grid, LAUNCHER_X, LAUNCHER_Y, this.aimAngle, this.ceilingSteps, 0.62, 0, 6);
      const preview: AimPreview = {
        points: beam.pathPoints,
        landingCell: null,
        hitPoint: beam.pathPoints[beam.pathPoints.length - 1],
        isBeam: true,
        beamHitPositions: beam.hitCells.map((c) => hexToWorld(c.row, c.col, this.ceilingSteps)),
      };
      this.callbacks.onAimUpdated(this.aimAngle, preview, visible);
      return;
    }

    if (this.armedUltimate && this.level.animalId === 'snake') {
      const serpent = computeSerpentHits(
        this.grid,
        LAUNCHER_X,
        LAUNCHER_Y,
        this.aimAngle,
        this.ceilingSteps,
        0.78,
        0.9,
        0.64,
        0,
        7
      );
      const preview: AimPreview = {
        points: serpent.pathPoints,
        landingCell: null,
        hitPoint: serpent.pathPoints[serpent.pathPoints.length - 1],
        isBeam: true,
        beamHitPositions: serpent.hitCells.map((c) => hexToWorld(c.row, c.col, this.ceilingSteps)),
      };
      this.callbacks.onAimUpdated(this.aimAngle, preview, visible);
      return;
    }

    const preview = computeAimTrajectory(
      this.grid,
      LAUNCHER_X,
      LAUNCHER_Y,
      this.aimAngle,
      this.ceilingSteps,
      4,
      this.currentBubble.color,
      this.currentBubble.special
    );
    this.callbacks.onAimUpdated(this.aimAngle, preview, visible);
  }

  emitHud(): void {
    const highScore =
      this.mode === 'endless'
        ? this.save.endlessBestScore
        : this.mode === 'daily'
          ? (this.save.dailyRecords[this.level.dailyDate ?? getTodayDateKey()]?.score ?? 0)
          : (this.save.highScores[this.level.id] ?? 0);
    this.callbacks.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      wave: this.wave,
      dailyDate: this.level.dailyDate,
      levelId: this.level.id,
      levelName: this.level.name,
      levelSubtitle: this.mode === 'endless' ? `第 ${this.wave} 波` : this.level.subtitle,
      animalId: this.level.animalId,
      animalName: this.level.animalName,
      animalSpecies: this.level.animalSpecies,
      animalEmoji: this.level.animalEmoji,
      skillName: this.level.skillName,
      skillIcon: this.level.skillIcon,
      skillDesc: this.level.skillDesc,
      skillMode: this.level.skillMode,
      score: this.score,
      highScore,
      combo: this.combo,
      maxCombo: this.maxCombo,
      shotsUntilDrop: this.shotsUntilDrop,
      ceilingInterval: this.level.ceilingInterval,
      ceilingSteps: this.ceilingSteps,
      remainingBubbles: Array.from(this.grid.values()).filter((c) => c.special !== 'portal').length,
      skillCharge: Math.round(this.skillCharge),
      armedUltimate: this.armedUltimate,
      feverMeter: Math.round(this.feverMeter),
      feverActive: this.feverActive,
      feverTimeLeft: this.feverTimeLeft,
      coins: this.save.coins,
      earnedCoins: this.earnedCoins,
      equippedAccessory: this.getEquippedAccessory(),
      hapticsEnabled: this.save.hapticsEnabled,
      muted: this.save.muted,
      bgmMuted: this.save.bgmMuted,
      inDanger: this.inDanger,
      progress: this.getSave(),
      accentHex: this.level.theme.accentHex,
      winStars: this.winStars,
      winBonus: this.winBonus,
      winQuote: this.level.quoteWin,
      loseQuote: this.level.quoteLose,
      storyChapter: this.level.storyChapter,
      storyIntro: this.level.storyIntro,
      storyOutro: this.level.storyOutro,
      hasNextLevel: this.mode === 'story' && this.level.id < LEVELS.length,
      nextBubbleColor: this.nextBubble.color,
      nextBubbleSpecial: this.nextBubble.special,
    });
  }
}
