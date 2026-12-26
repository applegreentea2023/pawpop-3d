import { LEVELS } from '../game/levels';
import { ACCESSORIES, STORY_EPILOGUE, STORY_PROLOGUE } from '../game/modes';
import type { AccessoryId, AnimalId, FloatingTextEvent, GamePhase, HudSnapshot, LevelConfig } from '../game/types';
import { getAnimalCutout } from '../scene/ChromaCutout';
import { buildWorldMapPathSegments, getWorldMapNode, type WorldMapNode } from './worldMapData';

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
  private storyChapters = document.getElementById('story-chapters')!;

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
    this.storyDialog.addEventListener('close', () => onDialogClose(this.storyDialog));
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
    this.storyPrologue.textContent = STORY_PROLOGUE;
    this.storyChapters.innerHTML = '';
    const unlockedLvl = this.latestSnapshot.progress.unlockedLevel;
    const allCleared = LEVELS.every((l) => (this.latestSnapshot?.progress.stars[l.id] ?? 0) > 0);
    for (const lvl of LEVELS) {
      const unlocked = this.latestSnapshot.progress.unlockAllPreview || lvl.id <= unlockedLvl;
      const card = document.createElement('div');
      card.className = 'story-card' + (unlocked ? '' : ' locked');
      card.innerHTML = `
        <div class="story-card-head">
          <span class="story-emoji">${lvl.animalEmoji}</span>
          <strong>${lvl.storyChapter}</strong>
        </div>
        <p>${unlocked ? lvl.storyIntro : '過關解鎖呢章森林故事…'}</p>
        ${(this.latestSnapshot.progress.stars[lvl.id] ?? 0) > 0 ? `<p class="story-outro-line">✨ ${lvl.storyOutro}</p>` : ''}
      `;
      const slot = card.querySelector<HTMLElement>('.story-emoji');
      if (slot && unlocked) this.applyAvatarToEl(slot, lvl.animalId, lvl.animalEmoji);
      this.storyChapters.appendChild(card);
    }
    if (allCleared) {
      const epi = document.createElement('div');
      epi.className = 'story-epilogue';
      epi.textContent = `🎉 終章彩蛋：${STORY_EPILOGUE}`;
      this.storyChapters.appendChild(epi);
    }
    openTopLayer(this.storyDialog);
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
