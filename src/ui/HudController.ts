import { LEVELS } from '../game/levels';
import { ACCESSORIES, STORY_EPILOGUE, STORY_PROLOGUE } from '../game/modes';
import type { AccessoryId, AnimalId, FloatingTextEvent, GamePhase, HudSnapshot, LevelConfig } from '../game/types';
import { getAnimalCutout } from '../scene/ChromaCutout';
import type { SpritePoseName } from '../scene/SpriteAnimalBuilder';
import {
  CODEX_ENTRIES,
  CODEX_PAT_GOAL,
  CODEX_PAT_REWARD,
  CODEX_POSE_OPTIONS,
  getCodexProgress,
  getSpriteBgPosition,
} from './storyCodexData';
import { buildWorldMapPathSegments, getWorldMapNode, type WorldMapNode } from './worldMapData';

type CodexSubTab = 'intro' | 'outro' | 'profile';

export interface HudHandlers {
  onStartAdventure: () => void;
  onStartEndless: () => void;
  onStartDaily: () => void;
  onSelectLevel: (levelId: number) => void;
  onMapZoomStart?: () => void;
  onToggleUnlockAll: (enabled: boolean) => void;
  onBuyOrEquipAccessory: (animalId: AnimalId, accId: AccessoryId) => void;
  onToggleHaptics: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleBgm: () => void;
  onSwap: () => void;
  onTriggerSkill: () => void;
  onPauseChanged: (paused: boolean) => void;
  onDismissIntro: () => void;
  onPreviewBgm?: (themeId: AnimalId | null) => void;
  onCodexPet?: (animalId: AnimalId) => { count: number; rewardClaimed: boolean; coinsEarned: number };
  onCodexUiSound?: (kind: 'swap' | 'pose' | 'celebrate') => void;
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 44; // ~276.46

let supportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

const dialogCloseTokens = new WeakMap<HTMLDialogElement, number>();

export function resolveSecondaryDialogCloseAction(
  phase: GamePhase | undefined,
  anySecondaryDialogOpen: boolean,
  resultDialogOpen: boolean
): 'resume' | 'reopen-result' | 'none' {
  if (anySecondaryDialogOpen) return 'none';
  if (phase === 'paused') return 'resume';
  if ((phase === 'won' || phase === 'lost') && !resultDialogOpen) return 'reopen-result';
  return 'none';
}

function openTopLayer(dialog: HTMLDialogElement): void {
  const nextToken = (dialogCloseTokens.get(dialog) ?? 0) + 1;
  dialogCloseTokens.set(dialog, nextToken);
  dialog.removeAttribute('data-closing');
  if (!dialog.open) {
    dialog.showModal();
  }
}

async function closeTopLayer(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  const myToken = (dialogCloseTokens.get(dialog) ?? 0) + 1;
  dialogCloseTokens.set(dialog, myToken);
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const anims = dialog.getAnimations({ subtree: true });
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (dialogCloseTokens.get(dialog) !== myToken || !dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

export class HudController {
  private titleOverlay = document.getElementById('title-overlay')!;
  private titleCoins = document.getElementById('title-coins')!;
  private titleEndlessBest = document.getElementById('title-endless-best')!;
  private hud = document.getElementById('hud')!;
  private skillDock = document.getElementById('skill-dock')!;
  private controlHint = document.getElementById('control-hint')!;
  private floatingLayer = document.getElementById('floating-layer')!;

  private hudAnimalEmoji = document.getElementById('hud-animal-emoji')!;
  private hudStageTitle = document.getElementById('hud-stage-title')!;
  private hudAnimalLabel = document.getElementById('hud-animal-label')!;
  private hudScore = document.getElementById('hud-score')!;
  private hudCoins = document.getElementById('hud-coins')!;
  private hudDropPill = document.getElementById('hud-drop-pill')!;
  private hudDropLabel = document.getElementById('hud-drop-label')!;
  private hudDropPips = document.getElementById('hud-drop-pips')!;
  private feverBar = document.getElementById('fever-bar')!;
  private feverLabel = document.getElementById('fever-label')!;
  private feverFill = document.getElementById('fever-fill')!;
  private ceilingWarnBanner = document.getElementById('ceiling-warn-banner')!;
  private btnMute = document.getElementById('btn-mute')!;
  private btnBgm = document.getElementById('btn-bgm')!;
  private btnTitleMute = document.getElementById('btn-title-mute')!;
  private btnTitleBgm = document.getElementById('btn-title-bgm')!;
  private btnHaptics = document.getElementById('btn-haptics')!;

  private introCutscene = document.getElementById('intro-cutscene')!;
  private cutsceneChapter = document.getElementById('cutscene-chapter')!;
  private cutsceneAvatar = document.getElementById('cutscene-avatar')!;
  private cutsceneName = document.getElementById('cutscene-name')!;
  private cutsceneStory = document.getElementById('cutscene-story')!;
  private cutsceneTimer: number | null = null;

  private tutorialOverlay = document.getElementById('tutorial-overlay')!;

  private btnSkill = document.getElementById('btn-skill') as HTMLButtonElement;
  private skillRing = document.getElementById('skill-ring-progress') as unknown as SVGCircleElement;
  private skillIcon = document.getElementById('skill-icon')!;
  private skillPct = document.getElementById('skill-pct')!;
  private skillName = document.getElementById('skill-name')!;
  private skillHint = document.getElementById('skill-hint')!;

  private levelsDialog = document.getElementById('levels-dialog') as HTMLDialogElement;
  private levelsGrid = document.getElementById('levels-grid')!;
  private worldMapScroll = document.getElementById('world-map-scroll')!;
  private worldMapStage = document.getElementById('world-map-stage')!;
  private worldMapPaths = document.getElementById('world-map-paths') as unknown as SVGSVGElement;
  private mapZoomFlash = document.getElementById('map-zoom-flash')!;
  private mapTotalStars = document.getElementById('map-total-stars')!;
  private mapPreviewAvatar = document.getElementById('map-preview-avatar')!;
  private mapPreviewTitle = document.getElementById('map-preview-title')!;
  private mapPreviewSkill = document.getElementById('map-preview-skill')!;
  private mapPreviewMeta = document.getElementById('map-preview-meta')!;
  private chkUnlockAll = document.getElementById('chk-unlock-all') as HTMLInputElement;
  private isMapZooming = false;
  private mapZoomTimer: number | null = null;
  private previewedLevelId = 1;

  private wardrobeDialog = document.getElementById('wardrobe-dialog') as HTMLDialogElement;
  private wardrobeCoins = document.getElementById('wardrobe-coins')!;
  private wardrobeGrid = document.getElementById('wardrobe-grid')!;

  private storyDialog = document.getElementById('story-dialog') as HTMLDialogElement;
  private storyPrologue = document.getElementById('story-prologue')!;
  private storyCrystalBar = document.getElementById('story-crystal-bar')!;
  private storyCrystalCount = document.getElementById('story-crystal-count')!;
  private storyBondCount = document.getElementById('story-bond-count')!;
  private storyCoinsChip = document.getElementById('story-coins-chip')!;
  private btnStoryEpilogue = document.getElementById('btn-story-epilogue')!;
  private storyEpilogueCard = document.getElementById('story-epilogue-card')!;
  private storyEpilogueText = document.getElementById('story-epilogue-text')!;
  private storyTabs = document.getElementById('story-tabs')!;
  private btnStoryPrev = document.getElementById('btn-story-prev') as HTMLButtonElement;
  private btnStoryNext = document.getElementById('btn-story-next') as HTMLButtonElement;
  private storyStageCard = document.getElementById('story-stage-card')!;
  private storyBackdrop = document.getElementById('story-backdrop') as HTMLImageElement;
  private storyFxLayer = document.getElementById('story-fx-layer')!;
  private storyChapterPill = document.getElementById('story-chapter-pill')!;
  private storyCrystalPill = document.getElementById('story-crystal-pill')!;
  private storySpeech = document.getElementById('story-speech')!;
  private storyActorBtn = document.getElementById('story-actor-btn') as HTMLButtonElement;
  private storyActorSprite = document.getElementById('story-actor-sprite')!;
  private storyBondLabel = document.getElementById('story-bond-label')!;
  private storyBondHearts = document.getElementById('story-bond-hearts')!;
  private storyPoseBar = document.getElementById('story-pose-bar')!;
  private storyGuardianName = document.getElementById('story-guardian-name')!;
  private storyChapterTitle = document.getElementById('story-chapter-title')!;
  private storyStarsChip = document.getElementById('story-stars-chip')!;
  private storyScoreChip = document.getElementById('story-score-chip')!;
  private storySubtabs = document.getElementById('story-subtabs')!;
  private storyIntroText = document.getElementById('story-intro-text')!;
  private storyMechanicBox = document.getElementById('story-mechanic-box')!;
  private storyOutroText = document.getElementById('story-outro-text')!;
  private storySecretBox = document.getElementById('story-secret-box')!;
  private storyProfileList = document.getElementById('story-profile-list')!;
  private storySkillBox = document.getElementById('story-skill-box')!;
  private btnStoryBgm = document.getElementById('btn-story-bgm') as HTMLButtonElement;
  private btnStoryPlay = document.getElementById('btn-story-play') as HTMLButtonElement;

  private codexLevelId = 1;
  private codexPose: SpritePoseName = 'idle';
  private codexSubTab: CodexSubTab = 'intro';
  private codexSpeechIdx = 0;
  private codexPreviewingBgm = false;
  private codexShowEpilogue = false;
  private codexBlinkTimer: number | null = null;
  private codexBlinkRestoreTimer: number | null = null;
  private codexPopTimer: number | null = null;

  private resultDialog = document.getElementById('result-dialog') as HTMLDialogElement;
  private resultEmoji = document.getElementById('result-animal-badge')!;
  private resultTitle = document.getElementById('result-title')!;
  private resultStars = document.getElementById('result-stars')!;
  private resultQuote = document.getElementById('result-quote')!;
  private resultStoryOutro = document.getElementById('result-story-outro')!;
  private resultScore = document.getElementById('result-score')!;
  private resultCombo = document.getElementById('result-combo')!;
  private resultCoins = document.getElementById('result-coins')!;
  private resultBonus = document.getElementById('result-bonus')!;
  private statBonusBox = document.getElementById('stat-bonus-box')!;
  private btnResultNext = document.getElementById('btn-result-next') as HTMLButtonElement;

  private latestSnapshot: HudSnapshot | null = null;
  private handlers: HudHandlers;
  private displayedScore = 0;
  private scoreRaf = 0;

  constructor(handlers: HudHandlers) {
    this.handlers = handlers;
    this.bindEvents();
    this.setupDialogEnhancements(this.levelsDialog);
    this.setupDialogEnhancements(this.wardrobeDialog);
    this.setupDialogEnhancements(this.storyDialog);
    this.hydrateTitleAvatars();
  }

  private applyAvatarToEl(el: HTMLElement, animalId: AnimalId, emoji: string): void {
    el.textContent = emoji;
    getAnimalCutout(animalId)
      .then((cutout) => {
        const img = document.createElement('img');
        img.src = cutout.dataUrl;
        img.alt = '';
        img.className = 'animal-avatar';
        el.innerHTML = '';
        el.appendChild(img);
      })
      .catch(() => {
        // Keep emoji fallback
      });
  }

  private hydrateTitleAvatars(): void {
    const medallions = document.querySelectorAll<HTMLElement>('#title-animals .avatar-medallion');
    medallions.forEach((m) => {
      const id = m.dataset.animal as AnimalId | undefined;
      if (!id) return;
      const fallback = m.textContent ?? '';
      this.applyAvatarToEl(m, id, fallback);
    });
  }

  private bindEvents(): void {
    document.getElementById('btn-start')!.addEventListener('click', () => {
      this.handlers.onStartAdventure();
    });
    document.getElementById('btn-endless')!.addEventListener('click', () => {
      this.handlers.onStartEndless();
    });
    document.getElementById('btn-daily')!.addEventListener('click', () => {
      this.handlers.onStartDaily();
    });
    document.getElementById('btn-open-levels-title')!.addEventListener('click', () => {
      this.openLevelsDialog();
    });
    document.getElementById('btn-open-wardrobe-title')!.addEventListener('click', () => {
      this.openWardrobeDialog();
    });
    document.getElementById('btn-open-story-title')!.addEventListener('click', () => {
      this.openStoryDialog();
    });
    document.getElementById('btn-levels')!.addEventListener('click', () => {
      this.openLevelsDialog();
    });
    document.getElementById('btn-wardrobe')!.addEventListener('click', () => {
      this.openWardrobeDialog();
    });
    document.getElementById('btn-haptics')!.addEventListener('click', () => {
      this.handlers.onToggleHaptics();
    });
    document.getElementById('btn-close-levels')!.addEventListener('click', () => {
      void closeTopLayer(this.levelsDialog);
    });
    document.getElementById('btn-close-wardrobe')!.addEventListener('click', () => {
      void closeTopLayer(this.wardrobeDialog);
    });
    document.getElementById('btn-close-story')!.addEventListener('click', () => {
      void closeTopLayer(this.storyDialog);
    });
    this.btnStoryPrev.addEventListener('click', () => {
      this.selectCodexLevel(Math.max(1, this.codexLevelId - 1), true);
    });
    this.btnStoryNext.addEventListener('click', () => {
      this.selectCodexLevel(Math.min(LEVELS.length, this.codexLevelId + 1), true);
    });
    this.btnStoryEpilogue.addEventListener('click', () => {
      this.codexShowEpilogue = true;
      this.renderStoryCodex();
      this.spawnCodexBurst(['🌈', '✨', '🎉', '⭐', '💖'], 14);
      this.handlers.onCodexUiSound?.('celebrate');
    });
    document.getElementById('btn-story-epilogue-back')!.addEventListener('click', () => {
      this.codexShowEpilogue = false;
      this.renderStoryCodex();
      this.handlers.onCodexUiSound?.('swap');
    });
    this.storyActorBtn.addEventListener('click', () => {
      this.handleCodexActorTap();
    });
    this.btnStoryBgm.addEventListener('click', () => {
      const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
      if (this.codexPreviewingBgm) {
        this.codexPreviewingBgm = false;
        this.handlers.onPreviewBgm?.(null);
      } else {
        this.codexPreviewingBgm = true;
        this.handlers.onPreviewBgm?.(lvl.animalId);
        this.spawnCodexBurst(['🎵', '🎶', '✨'], 5);
        this.setCodexPose('wave', true);
      }
      this.updateCodexBgmButton();
    });
    this.btnStoryPlay.addEventListener('click', () => {
      if (!this.latestSnapshot) return;
      const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
      const unlocked =
        this.latestSnapshot.progress.unlockAllPreview ||
        lvl.id <= this.latestSnapshot.progress.unlockedLevel;
      this.codexPreviewingBgm = false;
      this.clearCodexTimers();
      void closeTopLayer(this.storyDialog);
      if (unlocked) {
        this.handlers.onSelectLevel(lvl.id);
      } else {
        this.openLevelsDialog();
      }
    });
    this.storyTabs.addEventListener('keydown', (e) => {
      const tabs = Array.from(this.storyTabs.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const curIdx = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0 && tabs[nextIdx]) {
        e.preventDefault();
        tabs[nextIdx].focus();
        const id = Number(tabs[nextIdx].dataset.levelId);
        if (id) this.selectCodexLevel(id, true);
      }
    });
    this.storySubtabs.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-subtab]');
      if (!btn) return;
      const tab = btn.dataset.subtab as CodexSubTab;
      if (tab) {
        this.setCodexSubTab(tab);
        this.handlers.onCodexUiSound?.('swap');
      }
    });
    this.storySubtabs.addEventListener('keydown', (e) => {
      const tabs = Array.from(this.storySubtabs.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const curIdx = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0 && tabs[nextIdx]) {
        e.preventDefault();
        const tab = tabs[nextIdx].dataset.subtab as CodexSubTab;
        tabs[nextIdx].focus();
        if (tab) this.setCodexSubTab(tab);
      }
    });
    (['intro', 'outro', 'profile'] as CodexSubTab[]).forEach((tab) => {
      const panel = document.getElementById(`story-panel-${tab}`);
      panel?.addEventListener('beforematch', () => {
        this.setCodexSubTab(tab);
      });
    });
    document.getElementById('btn-mode-endless-dlg')!.addEventListener('click', () => {
      this.handlers.onStartEndless();
      void closeTopLayer(this.levelsDialog);
    });
    document.getElementById('btn-mode-daily-dlg')!.addEventListener('click', () => {
      this.handlers.onStartDaily();
      void closeTopLayer(this.levelsDialog);
    });
    document.getElementById('btn-mode-story-dlg')!.addEventListener('click', () => {
      void closeTopLayer(this.levelsDialog);
      this.openStoryDialog();
    });
    document.getElementById('btn-restart')!.addEventListener('click', () => {
      this.handlers.onRestart();
    });
    this.btnMute.addEventListener('click', () => {
      this.handlers.onToggleMute();
    });
    this.btnBgm.addEventListener('click', () => {
      this.handlers.onToggleBgm();
    });
    this.btnTitleMute.addEventListener('click', () => {
      this.handlers.onToggleMute();
    });
    this.btnTitleBgm.addEventListener('click', () => {
      this.handlers.onToggleBgm();
    });
    document.getElementById('btn-swap-mobile')!.addEventListener('click', () => {
      this.handlers.onSwap();
    });
    this.btnSkill.addEventListener('click', () => {
      this.handlers.onTriggerSkill();
    });
    this.chkUnlockAll.addEventListener('change', () => {
      this.handlers.onToggleUnlockAll(this.chkUnlockAll.checked);
    });

    this.introCutscene.addEventListener('click', () => {
      this.hideIntroCutscene();
    });

    const onDialogClose = (dlg: HTMLDialogElement) => {
      dlg.returnValue = '';
      if (dlg === this.levelsDialog) {
        this.resetMapZoomState();
      }
      const action = resolveSecondaryDialogCloseAction(
        this.latestSnapshot?.phase,
        this.hasSecondaryDialogOpen(),
        this.resultDialog.open
      );
      if (action === 'resume') {
        this.handlers.onPauseChanged(false);
      } else if (action === 'reopen-result' && this.latestSnapshot) {
        this.showResultDialog(this.latestSnapshot);
      }
    };
    this.levelsDialog.addEventListener('close', () => onDialogClose(this.levelsDialog));
    this.wardrobeDialog.addEventListener('close', () => onDialogClose(this.wardrobeDialog));
    this.storyDialog.addEventListener('close', () => {
      this.clearCodexTimers();
      if (this.codexPreviewingBgm) {
        this.codexPreviewingBgm = false;
        this.handlers.onPreviewBgm?.(null);
      }
      onDialogClose(this.storyDialog);
    });
    this.resultDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
    });

    this.btnResultNext.addEventListener('click', () => {
      void closeTopLayer(this.resultDialog);
      if (this.latestSnapshot) {
        this.handlers.onSelectLevel(this.latestSnapshot.levelId + 1);
      }
    });
    document.getElementById('btn-result-retry')!.addEventListener('click', () => {
      void closeTopLayer(this.resultDialog);
      this.handlers.onRestart();
    });
    document.getElementById('btn-result-wardrobe')!.addEventListener('click', () => {
      void closeTopLayer(this.resultDialog);
      this.openWardrobeDialog();
    });
    document.getElementById('btn-result-levels')!.addEventListener('click', () => {
      void closeTopLayer(this.resultDialog);
      this.openLevelsDialog();
    });
  }

  private setupDialogEnhancements(dialog: HTMLDialogElement): void {
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      void closeTopLayer(dialog);
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) void closeTopLayer(dialog);
      });
    }
  }

  private hasSecondaryDialogOpen(): boolean {
    return this.levelsDialog.open || this.wardrobeDialog.open || this.storyDialog.open;
  }

  public isModalOpen(): boolean {
    return (
      this.hasSecondaryDialogOpen() ||
      this.resultDialog.open ||
      !this.introCutscene.classList.contains('hidden')
    );
  }

  public showIntroCutscene(snap: HudSnapshot): void {
    if (this.cutsceneTimer !== null) {
      window.clearTimeout(this.cutsceneTimer);
      this.cutsceneTimer = null;
    }
    this.cutsceneChapter.textContent = snap.storyChapter;
    this.cutsceneName.textContent = `${snap.animalSpecies}「${snap.animalName}」`;
    this.cutsceneStory.textContent = snap.storyIntro;
    this.applyAvatarToEl(this.cutsceneAvatar, snap.animalId, snap.animalEmoji);
    this.introCutscene.classList.remove('hidden');
    this.cutsceneTimer = window.setTimeout(() => {
      this.hideIntroCutscene();
    }, 2400);
  }

  public hideIntroCutscene(): void {
    if (this.cutsceneTimer !== null) {
      window.clearTimeout(this.cutsceneTimer);
      this.cutsceneTimer = null;
    }
    if (!this.introCutscene.classList.contains('hidden')) {
      this.introCutscene.classList.add('hidden');
      this.handlers.onDismissIntro();
      if (!this.hasSecondaryDialogOpen() && !this.resultDialog.open && this.latestSnapshot?.phase === 'paused') {
        this.handlers.onPauseChanged(false);
      }
    }
  }

  public setTutorialVisible(visible: boolean): void {
    this.tutorialOverlay.classList.toggle('hidden', !visible);
  }

  private resetMapZoomState(): void {
    if (this.mapZoomTimer !== null) {
      window.clearTimeout(this.mapZoomTimer);
      this.mapZoomTimer = null;
    }
    this.isMapZooming = false;
    this.worldMapStage.classList.remove('zooming');
    this.worldMapStage.style.transformOrigin = '';
    this.mapZoomFlash.classList.remove('active');
    this.levelsGrid.querySelectorAll('.zoom-target').forEach((el) => {
      el.classList.remove('zoom-target');
    });
  }

  public openLevelsDialog(): void {
    if (!this.latestSnapshot) return;
    if (this.latestSnapshot.phase === 'playing') {
      this.handlers.onPauseChanged(true);
    }
    this.resetMapZoomState();
    this.renderLevelsGrid(this.latestSnapshot);
    openTopLayer(this.levelsDialog);
    // Smoothly center the active character node on narrow mobile viewports
    window.requestAnimationFrame(() => {
      const targetId =
        this.latestSnapshot?.mode === 'story'
          ? this.latestSnapshot.levelId
          : (this.latestSnapshot?.progress.unlockedLevel ?? 1);
      const node = getWorldMapNode(targetId);
      const stageW = this.worldMapStage.scrollWidth;
      const viewW = this.worldMapScroll.clientWidth;
      if (stageW > viewW + 4) {
        const targetLeft = (node.xPct / 100) * stageW - viewW * 0.5;
        this.worldMapScroll.scrollLeft = Math.max(0, Math.min(stageW - viewW, targetLeft));
      }
    });
  }

  public openWardrobeDialog(): void {
    if (!this.latestSnapshot) return;
    if (this.latestSnapshot.phase === 'playing') {
      this.handlers.onPauseChanged(true);
    }
    this.renderWardrobeGrid(this.latestSnapshot);
    openTopLayer(this.wardrobeDialog);
  }

  public openStoryDialog(): void {
    if (!this.latestSnapshot) return;
    if (this.latestSnapshot.phase === 'playing') {
      this.handlers.onPauseChanged(true);
    }
    this.codexLevelId =
      this.latestSnapshot.mode === 'story'
        ? this.latestSnapshot.levelId
        : Math.min(LEVELS.length, this.latestSnapshot.progress.unlockedLevel);
    this.codexPose = 'idle';
    this.codexSubTab = 'intro';
    this.codexSpeechIdx = 0;
    this.codexShowEpilogue = false;
    this.codexPreviewingBgm = false;
    this.storyPrologue.textContent = STORY_PROLOGUE;
    this.storyEpilogueText.textContent = STORY_EPILOGUE;
    this.renderStoryCodex();
    openTopLayer(this.storyDialog);
    window.requestAnimationFrame(() => {
      this.scrollActiveCodexTabIntoView();
    });
    this.scheduleCodexAutoBlink();
  }

  private clearCodexTimers(): void {
    if (this.codexBlinkTimer !== null) {
      window.clearTimeout(this.codexBlinkTimer);
      this.codexBlinkTimer = null;
    }
    if (this.codexBlinkRestoreTimer !== null) {
      window.clearTimeout(this.codexBlinkRestoreTimer);
      this.codexBlinkRestoreTimer = null;
    }
    if (this.codexPopTimer !== null) {
      window.clearTimeout(this.codexPopTimer);
      this.codexPopTimer = null;
    }
  }

  private scheduleCodexAutoBlink(): void {
    if (this.codexBlinkTimer !== null) {
      window.clearTimeout(this.codexBlinkTimer);
      this.codexBlinkTimer = null;
    }
    if (!this.storyDialog.open) return;
    const delay = 2600 + Math.random() * 2000;
    this.codexBlinkTimer = window.setTimeout(() => {
      if (!this.storyDialog.open) return;
      const snap = this.latestSnapshot;
      const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
      const unlocked = Boolean(
        snap && (snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel)
      );
      if (unlocked && !this.codexShowEpilogue && this.codexPose === 'idle') {
        this.applyCodexSpritePose('blink');
        this.codexBlinkRestoreTimer = window.setTimeout(() => {
          if (this.storyDialog.open && this.codexPose === 'idle') {
            this.applyCodexSpritePose('idle');
          }
        }, 150);
      }
      this.scheduleCodexAutoBlink();
    }, delay);
  }

  private selectCodexLevel(levelId: number, playSfx: boolean): void {
    this.codexLevelId = Math.max(1, Math.min(LEVELS.length, levelId));
    this.codexShowEpilogue = false;
    this.codexPose = 'idle';
    this.codexSpeechIdx = 0;
    const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
    if (this.codexPreviewingBgm) {
      this.handlers.onPreviewBgm?.(lvl.animalId);
    }
    this.renderStoryCodex();
    this.scrollActiveCodexTabIntoView();
    if (playSfx) {
      this.handlers.onCodexUiSound?.('swap');
    }
  }

  private scrollActiveCodexTabIntoView(): void {
    const activeTab = this.storyTabs.querySelector<HTMLElement>('[aria-selected="true"]');
    activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private setCodexSubTab(tab: CodexSubTab): void {
    this.codexSubTab = tab;
    const buttons = this.storySubtabs.querySelectorAll<HTMLButtonElement>('[data-subtab]');
    buttons.forEach((btn) => {
      const selected = btn.dataset.subtab === tab;
      btn.setAttribute('aria-selected', String(selected));
    });
    (['intro', 'outro', 'profile'] as CodexSubTab[]).forEach((name) => {
      const panel = document.getElementById(`story-panel-${name}`);
      if (!panel) return;
      if (name === tab) {
        panel.removeAttribute('hidden');
        panel.setAttribute('tabindex', '0');
      } else {
        panel.setAttribute('hidden', 'until-found');
        panel.removeAttribute('tabindex');
      }
    });
  }

  private applyCodexSpritePose(pose: SpritePoseName): void {
    const option = CODEX_POSE_OPTIONS.find((o) => o.pose === pose) ?? CODEX_POSE_OPTIONS[0];
    const pos = getSpriteBgPosition(option.index);
    this.storyActorSprite.style.backgroundPosition = pos.css;
  }

  private setCodexPose(pose: SpritePoseName, bounce = true): void {
    this.codexPose = pose;
    this.applyCodexSpritePose(pose);
    this.storyPoseBar.querySelectorAll<HTMLButtonElement>('[data-pose]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.pose === pose);
    });
    if (bounce) {
      this.storyActorBtn.classList.remove('pop');
      void this.storyActorBtn.offsetWidth;
      this.storyActorBtn.classList.add('pop');
      if (this.codexPopTimer !== null) window.clearTimeout(this.codexPopTimer);
      this.codexPopTimer = window.setTimeout(() => {
        this.storyActorBtn.classList.remove('pop');
      }, 360);
    }
  }

  private spawnCodexBurst(emojis: string[], count = 6): void {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'story-fx-particle';
      el.textContent = emojis[i % emojis.length];
      el.style.left = `${34 + Math.random() * 32}%`;
      el.style.top = `${44 + Math.random() * 20}%`;
      el.style.setProperty('--dx', `${(Math.random() - 0.5) * 140}px`);
      el.style.setProperty('--dy', `${-60 - Math.random() * 90}px`);
      el.style.setProperty('--rot', `${(Math.random() - 0.5) * 50}deg`);
      this.storyFxLayer.appendChild(el);
      window.setTimeout(() => el.remove(), 950);
    }
  }

  private handleCodexActorTap(): void {
    const snap = this.latestSnapshot;
    if (!snap) return;
    const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
    const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
    const entry = CODEX_ENTRIES[lvl.animalId];

    if (!unlocked) {
      this.storyActorBtn.classList.remove('locked-shake');
      void this.storyActorBtn.offsetWidth;
      this.storyActorBtn.classList.add('locked-shake');
      this.storySpeech.textContent = `過咗第 ${Math.max(1, lvl.id - 1)} 關（或開「自由選關」）就可以同${lvl.animalName}互動啦！`;
      this.handlers.onCodexUiSound?.('swap');
      return;
    }

    const res = this.handlers.onCodexPet?.(lvl.animalId);
    const funPoses: SpritePoseName[] = ['wave', 'happy', 'cast', 'focus'];
    const nextPose = res?.coinsEarned
      ? 'happy'
      : funPoses[this.codexSpeechIdx % funPoses.length];
    this.setCodexPose(nextPose, true);

    if (res?.coinsEarned) {
      this.storySpeech.textContent = `🎉 默契滿分！獲贈 +${res.coinsEarned}🪙！秘密：「${entry.secretLine}」`;
      this.storySpeech.classList.add('celebrate');
      this.spawnCodexBurst(['🪙', '💖', '✨', '⭐', '🎉'], 14);
      this.handlers.onCodexUiSound?.('celebrate');
    } else {
      const pool = res?.rewardClaimed
        ? [...entry.patLines, `🔓 秘密：${entry.secretLine}`]
        : entry.patLines;
      this.storySpeech.textContent = pool[this.codexSpeechIdx % pool.length];
      this.storySpeech.classList.remove('celebrate');
      this.spawnCodexBurst(['❤️', '✨', '⭐'], 5);
    }
    this.codexSpeechIdx++;
    this.refreshCodexBondAndVault();
  }

  private updateCodexBgmButton(): void {
    const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
    this.btnStoryBgm.classList.toggle('active', this.codexPreviewingBgm);
    this.btnStoryBgm.textContent = this.codexPreviewingBgm
      ? `⏹ 播放中：${lvl.animalName}主題曲`
      : '🎵 試聽主題曲';
  }

  private refreshCodexBondAndVault(): void {
    const snap = this.latestSnapshot;
    if (!snap) return;
    const rewardClaimed = snap.progress.codexRewardClaimed ?? [];
    const petCounts = snap.progress.codexPetCounts ?? {};
    const prog = getCodexProgress(LEVELS, snap.progress.stars, rewardClaimed);
    this.storyCrystalCount.textContent = `💎 ${prog.crystalsCleared} / ${prog.totalCrystals} 水晶`;
    this.storyBondCount.textContent = `❤️ ${prog.bondsCompleted} / ${prog.totalCrystals} 默契`;
    this.storyCoinsChip.textContent = `🪙 ${snap.coins.toLocaleString()}`;
    this.btnStoryEpilogue.classList.toggle('hidden', !prog.allCleared);

    const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
    const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
    const entry = CODEX_ENTRIES[lvl.animalId];
    const count = petCounts[lvl.animalId] ?? 0;
    const claimed = rewardClaimed.includes(lvl.animalId);
    const filled = Math.min(CODEX_PAT_GOAL, count);
    this.storyBondHearts.textContent =
      '❤️'.repeat(filled) + '🤍'.repeat(Math.max(0, CODEX_PAT_GOAL - filled));
    if (!unlocked) {
      this.storyBondLabel.textContent = '🔒 解鎖後可摸頭儲印章';
    } else if (claimed) {
      this.storyBondLabel.textContent = `✨ 默契滿分！(已摸 ${count} 次 · 已解鎖秘密彩蛋)`;
    } else {
      this.storyBondLabel.textContent = `❤️ 摸摸頭印章 ${filled}/${CODEX_PAT_GOAL} · 集滿賺 +${CODEX_PAT_REWARD}🪙`;
    }

    const cleared = (snap.progress.stars[lvl.id] ?? 0) > 0;
    this.storySecretBox.className = 'story-secret-box' + (claimed ? ' unlocked' : '');
    this.storySecretBox.innerHTML = claimed
      ? `<strong>🔓 秘密默契彩蛋</strong><p>${entry.secretLine}</p>`
      : `<strong>🔒 隱藏默契彩蛋</strong><p>${unlocked ? `喺左邊摸${lvl.animalName}頭 ${CODEX_PAT_GOAL} 次（目前 ${filled}/${CODEX_PAT_GOAL}），即刻送 +${CODEX_PAT_REWARD} 金幣兼解鎖！` : '解鎖呢一章後摸摸頭即可發掘秘密故事！'}</p>`;
    this.storyOutroText.textContent = cleared
      ? `✨ ${lvl.storyOutro}`
      : unlocked
        ? `挑戰成功尋回「${entry.crystalName}」後，就會解鎖呢段水晶後記！`
        : '過關尋回水晶後解鎖⋯';
  }

  private renderStoryCodex(): void {
    const snap = this.latestSnapshot;
    if (!snap) return;
    const rewardClaimed = snap.progress.codexRewardClaimed ?? [];

    // 1. Crystal Altar progress medallions
    this.storyCrystalBar.innerHTML = '';
    for (const lvl of LEVELS) {
      const entry = CODEX_ENTRIES[lvl.animalId];
      const cleared = (snap.progress.stars[lvl.id] ?? 0) > 0;
      const isSelected = !this.codexShowEpilogue && lvl.id === this.codexLevelId;
      const gem = document.createElement('button');
      gem.type = 'button';
      gem.className =
        'story-crystal-gem' +
        (cleared ? ' cleared' : '') +
        (isSelected ? ' selected' : '');
      gem.style.setProperty('--gem-color', entry.crystalColor);
      gem.title = `第 ${lvl.id} 關・${entry.crystalName}${cleared ? '（已尋回）' : '（未尋回）'}`;
      gem.setAttribute('aria-label', gem.title);
      gem.innerHTML = `<span aria-hidden="true">${cleared ? entry.crystalEmoji : '◇'}</span>`;
      gem.addEventListener('click', () => this.selectCodexLevel(lvl.id, true));
      this.storyCrystalBar.appendChild(gem);
    }

    // 2. Scrollable 9-guardian tab ribbon
    this.storyTabs.innerHTML = '';
    for (const lvl of LEVELS) {
      const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
      const cleared = (snap.progress.stars[lvl.id] ?? 0) > 0;
      const bonded = rewardClaimed.includes(lvl.animalId);
      const isSelected = !this.codexShowEpilogue && lvl.id === this.codexLevelId;

      const tab = document.createElement('button');
      tab.type = 'button';
      tab.role = 'tab';
      tab.id = `story-tab-${lvl.id}`;
      tab.dataset.levelId = String(lvl.id);
      tab.className = 'story-tab' + (unlocked ? '' : ' locked') + (cleared ? ' cleared' : '');
      tab.setAttribute('aria-selected', String(isSelected));
      tab.innerHTML = `
        <span class="story-tab-emoji" aria-hidden="true">${lvl.animalEmoji}</span>
        <span class="story-tab-label">${lvl.id}. ${lvl.animalName}</span>
        ${bonded ? '<span class="story-tab-mark" title="默契已達成">❤️</span>' : cleared ? '<span class="story-tab-mark" title="水晶已尋回">⭐</span>' : unlocked ? '' : '<span class="story-tab-mark" title="未解鎖">🔒</span>'}
      `;
      tab.addEventListener('click', () => this.selectCodexLevel(lvl.id, true));
      this.storyTabs.appendChild(tab);
    }

    this.btnStoryPrev.disabled = this.codexLevelId <= 1;
    this.btnStoryNext.disabled = this.codexLevelId >= LEVELS.length;

    // 3. Toggle Epilogue Celebration vs Stage Card
    this.storyEpilogueCard.classList.toggle('hidden', !this.codexShowEpilogue);
    this.storyStageCard.classList.toggle('hidden', this.codexShowEpilogue);

    const lvl = LEVELS.find((l) => l.id === this.codexLevelId) ?? LEVELS[0];
    const entry = CODEX_ENTRIES[lvl.animalId];
    const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
    const stars = snap.progress.stars[lvl.id] ?? 0;
    const highScore = snap.progress.highScores[lvl.id] ?? 0;

    // 4. Showcase stage backdrop & live 2.5D animated sprite actor
    this.storyStageCard.style.setProperty('--chapter-accent', entry.crystalColor);
    this.storyBackdrop.src = `./assets/bg/bg-${lvl.animalId}.jpg`;
    this.storyChapterPill.textContent = `第 ${lvl.id} 章`;
    this.storyCrystalPill.textContent = `${stars > 0 ? entry.crystalEmoji : '💎'} ${entry.crystalName}`;
    this.storyActorSprite.style.backgroundImage = `url('./assets/animals/${lvl.animalId}-sprites.png')`;
    this.storyActorBtn.classList.toggle('locked', !unlocked);
    this.storyActorBtn.setAttribute(
      'aria-label',
      unlocked ? `摸摸${lvl.animalSpecies}${lvl.animalName}互動` : `未解鎖守護者：第 ${lvl.id} 關`
    );
    this.applyCodexSpritePose(this.codexPose);

    this.storySpeech.classList.remove('celebrate');
    if (unlocked) {
      this.storySpeech.textContent =
        this.codexSpeechIdx === 0
          ? `嗨！點我摸摸頭，或者下面試玩 8 個表情呀！`
          : entry.patLines[(this.codexSpeechIdx - 1) % entry.patLines.length];
    } else {
      this.storySpeech.textContent = `？？？神秘守護者正在等待你解鎖！`;
    }

    // 5. 8-Pose Interactive Switcher
    this.storyPoseBar.innerHTML = '';
    for (const opt of CODEX_POSE_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pose = opt.pose;
      btn.disabled = !unlocked;
      btn.className = 'story-pose-btn' + (this.codexPose === opt.pose ? ' active' : '');
      btn.innerHTML = `<span aria-hidden="true">${opt.emoji}</span><span>${opt.label}</span>`;
      btn.addEventListener('click', () => {
        if (!unlocked) return;
        this.setCodexPose(opt.pose, true);
        if (opt.pose === 'panic') {
          this.storySpeech.textContent = '呀！天花板要跌落嚟喇！？震啊震啊！';
          this.spawnCodexBurst(['💦', '❗'], 4);
        } else if (opt.pose === 'cast') {
          this.storySpeech.textContent = `${lvl.skillIcon} 看招！「${lvl.skillName}」！`;
          this.spawnCodexBurst(['✨', '⭐', '🌟'], 6);
        } else if (opt.pose === 'happy') {
          this.storySpeech.textContent = lvl.quoteWin;
          this.spawnCodexBurst(['🎉', '💖', '⭐'], 6);
        } else if (opt.pose === 'wave') {
          this.storySpeech.textContent = `你好呀～歡迎嚟到${entry.habitat}！`;
          this.spawnCodexBurst(['👋', '💛'], 3);
        } else if (opt.pose === 'shoot') {
          this.storySpeech.textContent = '睇我瞄準同色波波——發射！';
          this.spawnCodexBurst(['🚀', '✨'], 4);
        } else if (opt.pose === 'focus') {
          this.storySpeech.textContent = `留意今關機關：${entry.mechanicTag}！`;
        } else if (opt.pose === 'blink') {
          this.storySpeech.textContent = '眨眨眼～休息一秒再繼續爆波！';
        }
        this.handlers.onCodexUiSound?.('pose');
      });
      this.storyPoseBar.appendChild(btn);
    }

    // 6. Reader header & tabs content
    this.storyGuardianName.textContent = unlocked
      ? `${lvl.animalEmoji} ${lvl.animalSpecies}「${lvl.animalName}」`
      : `❔ 神秘守護者 #${lvl.id}`;
    this.storyChapterTitle.textContent = lvl.storyChapter;
    this.storyStarsChip.textContent = '⭐'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars));
    this.storyScoreChip.textContent = `最高 ${highScore.toLocaleString()}`;

    this.storyIntroText.textContent = unlocked ? lvl.storyIntro : entry.teaserHint;
    this.storyMechanicBox.innerHTML = `<strong>🎯 關卡特色：</strong>${entry.mechanicTag}`;

    this.storyProfileList.innerHTML = unlocked
      ? `
        <div><dt>🏡 棲息地</dt><dd>${entry.habitat}</dd></div>
        <div><dt>🍰 最愛小食</dt><dd>${entry.favoriteFood}</dd></div>
        <div><dt>💫 性格</dt><dd>${entry.personality}</dd></div>
        <div><dt>${entry.crystalEmoji} 守護水晶</dt><dd>${entry.crystalName}</dd></div>
      `
      : `<div><dt>🔒 狀態</dt><dd>過關（或喺地圖開「自由選關」）即可揭開完整角色檔案！</dd></div>`;
    this.storySkillBox.innerHTML = unlocked
      ? `<strong>${lvl.skillIcon} 必殺技「${lvl.skillName}」：</strong>${lvl.skillDesc}`
      : `<strong>💡 提示：</strong>挑戰呢關即可體驗全新守護者絕招！`;

    this.setCodexSubTab(this.codexSubTab);
    this.refreshCodexBondAndVault();
    this.updateCodexBgmButton();
    this.btnStoryPlay.textContent = unlocked ? `🚀 出發挑戰第 ${lvl.id} 關` : '🗺️ 去關卡地圖解鎖';
  }

  public toggleLevelsDialog(): void {
    if (this.levelsDialog.open) {
      void closeTopLayer(this.levelsDialog);
    } else if (this.wardrobeDialog.open) {
      void closeTopLayer(this.wardrobeDialog);
    } else if (this.storyDialog.open) {
      void closeTopLayer(this.storyDialog);
    } else if (!this.resultDialog.open) {
      this.openLevelsDialog();
    }
  }

  private renderWardrobeGrid(snap: HudSnapshot): void {
    this.wardrobeCoins.textContent = snap.coins.toLocaleString();
    this.wardrobeGrid.innerHTML = '';
    const equipped = snap.progress.equippedAccessories[snap.animalId] ?? 'none';

    for (const acc of ACCESSORIES) {
      const owned = snap.progress.unlockedAccessories.includes(acc.id);
      const isEquipped = equipped === acc.id;
      const canAfford = snap.coins >= acc.price;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'wardrobe-card' + (isEquipped ? ' equipped' : '');
      card.disabled = !owned && !canAfford;

      const btnLabel = isEquipped ? '✓ 穿緊' : owned ? '換上' : `🪙 ${acc.price} 解鎖`;
      card.innerHTML = `
        <div class="wardrobe-icon">${acc.icon}</div>
        <div class="wardrobe-name">${acc.name}</div>
        <div class="wardrobe-desc">${acc.desc}</div>
        <span class="wardrobe-cta ${isEquipped ? 'active' : owned ? 'owned' : ''}">${btnLabel}</span>
      `;
      card.addEventListener('click', () => {
        this.handlers.onBuyOrEquipAccessory(snap.animalId, acc.id);
      });
      this.wardrobeGrid.appendChild(card);
    }
  }

  private updateMapPreview(lvl: LevelConfig, snap: HudSnapshot, lockedHint?: string): void {
    this.previewedLevelId = lvl.id;
    const node = getWorldMapNode(lvl.id);
    const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
    const stars = snap.progress.stars[lvl.id] ?? 0;

    if (this.mapPreviewAvatar.dataset.animal !== lvl.animalId) {
      this.mapPreviewAvatar.dataset.animal = lvl.animalId;
      this.applyAvatarToEl(this.mapPreviewAvatar, lvl.animalId, lvl.animalEmoji);
    }
    this.mapPreviewTitle.textContent = `${lvl.subtitle} · ${lvl.name}`;
    this.mapPreviewSkill.textContent = `${lvl.skillIcon} ${lvl.skillName}`;
    this.mapPreviewSkill.style.setProperty('--card-accent', lvl.theme.accentHex);

    if (lockedHint) {
      this.mapPreviewMeta.textContent = `🔒 ${lockedHint}`;
    } else if (unlocked) {
      const starBadge = stars > 0 ? `・已獲 ${'★'.repeat(stars)}` : '';
      this.mapPreviewMeta.textContent = `${lvl.animalSpecies}「${lvl.animalName}」・${node.biomeTag}${starBadge}・撳一下即 Zoom-In 出發！`;
    } else {
      this.mapPreviewMeta.textContent = `🔒 ${lvl.animalSpecies}「${lvl.animalName}」・過咗第 ${Math.max(1, lvl.id - 1)} 關（或開「自由選關」）即可解鎖！`;
    }
  }

  private launchLevelFromMap(levelId: number, node: WorldMapNode, btn: HTMLButtonElement): void {
    if (this.isMapZooming) return;
    this.isMapZooming = true;
    this.handlers.onMapZoomStart?.();

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      this.handlers.onSelectLevel(levelId);
      this.resetMapZoomState();
      void closeTopLayer(this.levelsDialog);
      document.getElementById('game-canvas')?.focus({ preventScroll: true });
      return;
    }

    // Center zoom-in spotlight precisely on the clicked character node (even when horizontally scrolled)
    const scrollRect = this.worldMapScroll.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const flashX = btnRect.left + btnRect.width * 0.5 - scrollRect.left;
    const flashY = btnRect.top + btnRect.height * 0.5 - scrollRect.top;
    this.mapZoomFlash.style.setProperty('--zoom-x', `${Math.round(flashX)}px`);
    this.mapZoomFlash.style.setProperty('--zoom-y', `${Math.round(flashY)}px`);

    this.worldMapStage.style.transformOrigin = `${node.xPct}% ${node.yPct}%`;
    this.levelsGrid.querySelectorAll('.zoom-target').forEach((el) => el.classList.remove('zoom-target'));
    btn.classList.add('zoom-target');
    this.worldMapStage.classList.add('zooming');
    this.mapZoomFlash.classList.add('active');

    this.mapZoomTimer = window.setTimeout(() => {
      this.handlers.onSelectLevel(levelId);
      this.levelsDialog.removeAttribute('data-closing');
      if (this.levelsDialog.open) {
        this.levelsDialog.close();
      }
      this.resetMapZoomState();
      document.getElementById('game-canvas')?.focus({ preventScroll: true });
    }, 450);
  }

  private renderLevelsGrid(snap: HudSnapshot): void {
    this.chkUnlockAll.checked = snap.progress.unlockAllPreview;
    const totalStars = LEVELS.reduce((acc, lvl) => acc + (snap.progress.stars[lvl.id] ?? 0), 0);
    this.mapTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    // Render glowing SVG Bezier trail between consecutive map stations
    const svgNS = 'http://www.w3.org/2000/svg';
    this.worldMapPaths.innerHTML = '';
    const segments = buildWorldMapPathSegments(1000, 562);
    for (const seg of segments) {
      const segUnlocked = snap.progress.unlockAllPreview || seg.toLevelId <= snap.progress.unlockedLevel;
      const shadow = document.createElementNS(svgNS, 'path');
      shadow.setAttribute('d', seg.d);
      shadow.setAttribute('class', 'map-road-shadow');
      this.worldMapPaths.appendChild(shadow);

      const line = document.createElementNS(svgNS, 'path');
      line.setAttribute('d', seg.d);
      line.setAttribute('class', `map-road-line ${segUnlocked ? 'unlocked' : 'locked'}`);
      this.worldMapPaths.appendChild(line);
    }

    // Render all 9 animal map pins perched directly on their matching biomes
    this.levelsGrid.innerHTML = '';
    const activeId =
      snap.mode === 'story' ? snap.levelId : Math.min(LEVELS.length, snap.progress.unlockedLevel);

    for (const lvl of LEVELS) {
      const node = getWorldMapNode(lvl.id);
      const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
      const stars = snap.progress.stars[lvl.id] ?? 0;
      const isCurrent = lvl.id === activeId;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-node' + (isCurrent ? ' current' : '') + (unlocked ? '' : ' locked');
      btn.style.setProperty('--x', `${node.xPct}%`);
      btn.style.setProperty('--y', `${node.yPct}%`);
      btn.style.setProperty('--node-accent', lvl.theme.accentHex);
      btn.setAttribute('aria-disabled', unlocked ? 'false' : 'true');
      btn.setAttribute(
        'aria-label',
        `${lvl.subtitle} ${lvl.name} ${lvl.animalSpecies}${lvl.animalName} ${unlocked ? `${stars}星` : '未解鎖'}`
      );

      const starStr = unlocked ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '🔒';
      btn.innerHTML = `
        ${isCurrent ? '<span class="map-here-pin" aria-hidden="true">📍</span>' : ''}
        <span class="map-node-ring">
          <span class="map-node-avatar" aria-hidden="true">${lvl.animalEmoji}</span>
          <span class="map-node-num">${lvl.id}</span>
        </span>
        <span class="map-node-stars" aria-hidden="true">${starStr}</span>
        <span class="map-node-label">${lvl.animalName}</span>
      `;

      const avatarSlot = btn.querySelector<HTMLElement>('.map-node-avatar');
      if (avatarSlot) {
        this.applyAvatarToEl(avatarSlot, lvl.animalId, lvl.animalEmoji);
      }

      btn.addEventListener('pointerenter', () => {
        if (!this.isMapZooming) this.updateMapPreview(lvl, snap);
      });
      btn.addEventListener('focus', () => {
        if (!this.isMapZooming) this.updateMapPreview(lvl, snap);
      });
      btn.addEventListener('click', () => {
        if (!unlocked) {
          btn.classList.remove('locked-shake');
          void btn.offsetWidth;
          btn.classList.add('locked-shake');
          window.setTimeout(() => btn.classList.remove('locked-shake'), 380);
          this.updateMapPreview(lvl, snap, `過咗第 ${Math.max(1, lvl.id - 1)} 關（或開「自由選關」）即可解鎖！`);
          return;
        }
        this.updateMapPreview(lvl, snap);
        this.launchLevelFromMap(lvl.id, node, btn);
      });

      this.levelsGrid.appendChild(btn);
    }

    const previewLvl = LEVELS.find((l) => l.id === this.previewedLevelId) ?? LEVELS.find((l) => l.id === activeId) ?? LEVELS[0];
    this.updateMapPreview(previewLvl, snap);
  }

  public update(snap: HudSnapshot): void {
    const prevPhase = this.latestSnapshot?.phase;
    this.latestSnapshot = snap;

    document.documentElement.style.setProperty('--accent', snap.accentHex);

    const isTitle = snap.phase === 'title';
    this.titleOverlay.classList.toggle('hidden', !isTitle);
    this.hud.classList.toggle('hidden', isTitle);
    this.skillDock.classList.toggle('hidden', isTitle);
    this.controlHint.classList.toggle('hidden', isTitle);
    this.feverBar.classList.toggle('hidden', isTitle);

    this.titleCoins.textContent = snap.coins.toLocaleString();
    this.titleEndlessBest.textContent = `♾️ 最高 ${snap.progress.endlessBestScore.toLocaleString()} 分 (第${snap.progress.endlessBestWave}波)`;

    if (this.hudAnimalEmoji.dataset.animal !== snap.animalId) {
      this.hudAnimalEmoji.dataset.animal = snap.animalId;
      this.applyAvatarToEl(this.hudAnimalEmoji, snap.animalId, snap.animalEmoji);
    }
    this.hudStageTitle.textContent = `${snap.levelSubtitle} · ${snap.levelName}`;
    this.hudAnimalLabel.textContent = `${snap.animalSpecies}「${snap.animalName}」`;
    this.hudCoins.textContent = snap.coins.toLocaleString();
    this.hudDropLabel.textContent = snap.mode === 'endless' ? '下波' : '天花板';
    this.btnMute.textContent = snap.muted ? '🔇' : '🔊';
    this.btnMute.classList.toggle('muted', snap.muted);
    this.btnTitleMute.textContent = snap.muted ? '🔇' : '🔊';
    this.btnTitleMute.classList.toggle('muted', snap.muted);
    const bgmOff = snap.muted || snap.bgmMuted;
    this.btnBgm.textContent = bgmOff ? '🔕' : '🎵';
    this.btnBgm.classList.toggle('muted', bgmOff);
    this.btnTitleBgm.textContent = bgmOff ? '🔕' : '🎵';
    this.btnTitleBgm.classList.toggle('muted', bgmOff);
    this.btnHaptics.classList.toggle('muted', !snap.hapticsEnabled);

    // Fever meter & rainbow active state
    this.feverBar.classList.toggle('active', snap.feverActive);
    this.feverLabel.textContent = snap.feverActive ? '🔥 FEVER ×2!' : '🔥 FEVER';
    this.feverFill.style.width = `${Math.max(0, Math.min(100, snap.feverMeter))}%`;

    this.animateScore(snap.score);

    // Ceiling drop pips & "震啊震啊" imminent-drop tremor banner
    const isCeilingSoon = snap.phase === 'playing' && snap.shotsUntilDrop <= 1;
    this.hudDropPill.classList.toggle('trembling', isCeilingSoon);
    this.ceilingWarnBanner.classList.toggle('hidden', !isCeilingSoon);

    this.hudDropPips.innerHTML = '';
    for (let i = 0; i < snap.ceilingInterval; i++) {
      const pip = document.createElement('span');
      const isActive = i < snap.shotsUntilDrop;
      pip.className = 'drop-pip' + (isActive ? (snap.shotsUntilDrop <= 2 ? ' warn' : ' active') : '');
      this.hudDropPips.appendChild(pip);
    }

    // Skill button & circular ring
    this.skillIcon.textContent = snap.skillIcon;
    this.skillName.textContent = snap.skillName;
    this.skillPct.textContent = snap.armedUltimate ? '瞄準!' : snap.skillCharge >= 100 ? 'GO!' : `${snap.skillCharge}%`;
    const offset = RING_CIRCUMFERENCE * (1 - Math.min(100, snap.skillCharge) / 100);
    this.skillRing.style.strokeDashoffset = `${offset}`;
    const canCast = snap.skillCharge >= 100 || snap.armedUltimate;
    this.btnSkill.disabled = !canCast || snap.phase !== 'playing';
    this.btnSkill.classList.toggle('ready', snap.phase === 'playing' && snap.skillCharge >= 100 && !snap.armedUltimate);
    this.btnSkill.classList.toggle('armed', snap.armedUltimate);

    if (snap.armedUltimate) {
      this.skillHint.textContent = '點擊畫面發射・再按取消';
    } else if (snap.skillCharge >= 100) {
      this.skillHint.textContent = snap.skillMode === 'instant' ? '即按即放！(Q)' : '點擊充能瞄準！(Q)';
    } else {
      this.skillHint.textContent = '爆波集氣中 (Q)';
    }

    if (this.levelsDialog.open) {
      this.renderLevelsGrid(snap);
    }
    if (this.wardrobeDialog.open) {
      this.renderWardrobeGrid(snap);
    }
    if (this.storyDialog.open) {
      this.refreshCodexBondAndVault();
    }

    if ((snap.phase === 'won' || snap.phase === 'lost') && prevPhase !== snap.phase) {
      this.showResultDialog(snap);
    } else if (snap.phase === 'playing' && this.resultDialog.open) {
      void closeTopLayer(this.resultDialog);
    }
  }

  private showResultDialog(snap: HudSnapshot): void {
    const won = snap.phase === 'won';
    this.applyAvatarToEl(this.resultEmoji, snap.animalId, snap.animalEmoji);
    this.resultTitle.textContent =
      snap.mode === 'endless'
        ? `堅持到第 ${snap.wave} 波！`
        : won
          ? '過關大成功！'
          : '哎呀，差少少！';
    this.resultStars.textContent = won
      ? '★'.repeat(snap.winStars ?? 1) + '☆'.repeat(3 - (snap.winStars ?? 1))
      : '';
    this.resultStars.classList.toggle('hidden', !won);
    this.resultQuote.textContent = won ? (snap.winQuote ?? '') : (snap.loseQuote ?? '');
    this.resultStoryOutro.textContent = won ? snap.storyOutro : '';
    this.resultStoryOutro.classList.toggle('hidden', !won || !snap.storyOutro);
    this.resultScore.textContent = snap.score.toLocaleString();
    this.resultCombo.textContent = `${snap.maxCombo}x`;
    this.resultCoins.textContent = `+${snap.earnedCoins ?? 0} 🪙`;
    this.resultBonus.textContent = `+${(snap.winBonus ?? 0).toLocaleString()}`;
    this.statBonusBox.classList.toggle('hidden', !won);
    this.btnResultNext.classList.toggle('hidden', !(won && snap.hasNextLevel));

    openTopLayer(this.resultDialog);
  }

  private animateScore(target: number): void {
    if (this.scoreRaf) cancelAnimationFrame(this.scoreRaf);
    if (target === 0) {
      this.displayedScore = 0;
      this.hudScore.textContent = '0';
      return;
    }
    const tick = () => {
      const diff = target - this.displayedScore;
      if (Math.abs(diff) <= 12) {
        this.displayedScore = target;
        this.hudScore.textContent = target.toLocaleString();
        return;
      }
      this.displayedScore += Math.round(diff * 0.25);
      this.hudScore.textContent = this.displayedScore.toLocaleString();
      this.scoreRaf = requestAnimationFrame(tick);
    };
    tick();
  }

  public spawnFloatingText(ev: FloatingTextEvent, screenX: number, screenY: number): void {
    const el = document.createElement('div');
    el.className = 'float-popup';
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    el.style.color = ev.color;
    el.style.fontSize = `${Math.round(24 * (ev.scale ?? 1))}px`;
    el.innerHTML = `${ev.text}${ev.subText ? `<span class="sub">${ev.subText}</span>` : ''}`;
    this.floatingLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 1100);
  }
}
