import { LEVELS } from '../game/levels';
import type { AnimalId, FloatingTextEvent, HudSnapshot } from '../game/types';
import { getAnimalCutout } from '../scene/ChromaCutout';

export interface HudHandlers {
  onStartAdventure: () => void;
  onSelectLevel: (levelId: number) => void;
  onToggleUnlockAll: (enabled: boolean) => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleBgm: () => void;
  onSwap: () => void;
  onTriggerSkill: () => void;
  onPauseChanged: (paused: boolean) => void;
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 44; // ~276.46

export class HudController {
  private titleOverlay = document.getElementById('title-overlay')!;
  private hud = document.getElementById('hud')!;
  private skillDock = document.getElementById('skill-dock')!;
  private controlHint = document.getElementById('control-hint')!;
  private floatingLayer = document.getElementById('floating-layer')!;

  private hudAnimalEmoji = document.getElementById('hud-animal-emoji')!;
  private hudStageTitle = document.getElementById('hud-stage-title')!;
  private hudAnimalLabel = document.getElementById('hud-animal-label')!;
  private hudScore = document.getElementById('hud-score')!;
  private hudDropPill = document.getElementById('hud-drop-pill')!;
  private hudDropPips = document.getElementById('hud-drop-pips')!;
  private ceilingWarnBanner = document.getElementById('ceiling-warn-banner')!;
  private btnMute = document.getElementById('btn-mute')!;
  private btnBgm = document.getElementById('btn-bgm')!;

  private btnSkill = document.getElementById('btn-skill') as HTMLButtonElement;
  private skillRing = document.getElementById('skill-ring-progress') as unknown as SVGCircleElement;
  private skillIcon = document.getElementById('skill-icon')!;
  private skillPct = document.getElementById('skill-pct')!;
  private skillName = document.getElementById('skill-name')!;
  private skillHint = document.getElementById('skill-hint')!;

  private levelsDialog = document.getElementById('levels-dialog') as HTMLDialogElement;
  private levelsGrid = document.getElementById('levels-grid')!;
  private chkUnlockAll = document.getElementById('chk-unlock-all') as HTMLInputElement;

  private resultDialog = document.getElementById('result-dialog') as HTMLDialogElement;
  private resultEmoji = document.getElementById('result-animal-badge')!;
  private resultTitle = document.getElementById('result-title')!;
  private resultStars = document.getElementById('result-stars')!;
  private resultQuote = document.getElementById('result-quote')!;
  private resultScore = document.getElementById('result-score')!;
  private resultCombo = document.getElementById('result-combo')!;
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
    this.setupDialogLightDismissFallback(this.levelsDialog);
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
    document.getElementById('btn-open-levels-title')!.addEventListener('click', () => {
      this.openLevelsDialog();
    });
    document.getElementById('btn-levels')!.addEventListener('click', () => {
      this.openLevelsDialog();
    });
    document.getElementById('btn-close-levels')!.addEventListener('click', () => {
      this.levelsDialog.close();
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
    document.getElementById('btn-swap-mobile')!.addEventListener('click', () => {
      this.handlers.onSwap();
    });
    this.btnSkill.addEventListener('click', () => {
      this.handlers.onTriggerSkill();
    });
    this.chkUnlockAll.addEventListener('change', () => {
      this.handlers.onToggleUnlockAll(this.chkUnlockAll.checked);
    });

    this.levelsDialog.addEventListener('close', () => {
      this.levelsDialog.returnValue = '';
      if (this.latestSnapshot?.phase === 'paused') {
        this.handlers.onPauseChanged(false);
      }
    });

    this.btnResultNext.addEventListener('click', () => {
      this.resultDialog.close();
      if (this.latestSnapshot) {
        this.handlers.onSelectLevel(this.latestSnapshot.levelId + 1);
      }
    });
    document.getElementById('btn-result-retry')!.addEventListener('click', () => {
      this.resultDialog.close();
      this.handlers.onRestart();
    });
    document.getElementById('btn-result-levels')!.addEventListener('click', () => {
      this.resultDialog.close();
      this.openLevelsDialog();
    });
  }

  private setupDialogLightDismissFallback(dialog: HTMLDialogElement): void {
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
        if (pressedOutside && isOutside(e)) dialog.close();
      });
    }
  }

  public isModalOpen(): boolean {
    return this.levelsDialog.open || this.resultDialog.open;
  }

  public openLevelsDialog(): void {
    if (!this.latestSnapshot) return;
    if (this.latestSnapshot.phase === 'playing') {
      this.handlers.onPauseChanged(true);
    }
    this.renderLevelsGrid(this.latestSnapshot);
    if (!this.levelsDialog.open) {
      this.levelsDialog.showModal();
    }
  }

  public toggleLevelsDialog(): void {
    if (this.levelsDialog.open) {
      this.levelsDialog.close();
    } else if (!this.resultDialog.open) {
      this.openLevelsDialog();
    }
  }

  private renderLevelsGrid(snap: HudSnapshot): void {
    this.chkUnlockAll.checked = snap.progress.unlockAllPreview;
    this.levelsGrid.innerHTML = '';

    for (const lvl of LEVELS) {
      const unlocked = snap.progress.unlockAllPreview || lvl.id <= snap.progress.unlockedLevel;
      const stars = snap.progress.stars[lvl.id] ?? 0;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card' + (lvl.id === snap.levelId ? ' current' : '');
      card.style.setProperty('--card-accent', lvl.theme.accentHex);
      card.disabled = !unlocked;

      const starStr = unlocked ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '🔒';
      card.innerHTML = `
        <div class="level-card-top">
          <span class="level-emoji" aria-hidden="true">${lvl.animalEmoji}</span>
          <span class="level-stars">${starStr}</span>
        </div>
        <div class="level-name">${lvl.subtitle} · ${lvl.name}</div>
        <div class="level-animal">${lvl.animalSpecies}「${lvl.animalName}」</div>
        <span class="skill-badge">${lvl.skillIcon} ${lvl.skillName}</span>
      `;
      const avatarSlot = card.querySelector<HTMLElement>('.level-emoji');
      if (avatarSlot) {
        this.applyAvatarToEl(avatarSlot, lvl.animalId, lvl.animalEmoji);
      }
      if (unlocked) {
        card.addEventListener('click', () => {
          this.levelsDialog.close();
          this.handlers.onSelectLevel(lvl.id);
        });
      }
      this.levelsGrid.appendChild(card);
    }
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

    if (this.hudAnimalEmoji.dataset.animal !== snap.animalId) {
      this.hudAnimalEmoji.dataset.animal = snap.animalId;
      this.applyAvatarToEl(this.hudAnimalEmoji, snap.animalId, snap.animalEmoji);
    }
    this.hudStageTitle.textContent = `${snap.levelSubtitle} · ${snap.levelName}`;
    this.hudAnimalLabel.textContent = `${snap.animalSpecies}「${snap.animalName}」`;
    this.btnMute.textContent = snap.muted ? '🔇' : '🔊';
    this.btnMute.classList.toggle('muted', snap.muted);
    const bgmOff = snap.muted || snap.bgmMuted;
    this.btnBgm.textContent = bgmOff ? '🔕' : '🎵';
    this.btnBgm.classList.toggle('muted', bgmOff);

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
    this.btnSkill.classList.toggle('ready', snap.skillCharge >= 100 && !snap.armedUltimate);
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

    // Show win/lose modal once on transition
    if ((snap.phase === 'won' || snap.phase === 'lost') && prevPhase !== snap.phase) {
      this.showResultDialog(snap);
    } else if (snap.phase === 'playing' && this.resultDialog.open) {
      this.resultDialog.close();
    }
  }

  private showResultDialog(snap: HudSnapshot): void {
    const won = snap.phase === 'won';
    this.applyAvatarToEl(this.resultEmoji, snap.animalId, snap.animalEmoji);
    this.resultTitle.textContent = won ? '過關大成功！' : '哎呀，差少少！';
    this.resultStars.textContent = won
      ? '★'.repeat(snap.winStars ?? 1) + '☆'.repeat(3 - (snap.winStars ?? 1))
      : '';
    this.resultStars.classList.toggle('hidden', !won);
    this.resultQuote.textContent = won ? (snap.winQuote ?? '') : (snap.loseQuote ?? '');
    this.resultScore.textContent = snap.score.toLocaleString();
    this.resultCombo.textContent = `${snap.maxCombo}x`;
    this.resultBonus.textContent = `+${(snap.winBonus ?? 0).toLocaleString()}`;
    this.statBonusBox.classList.toggle('hidden', !won);
    this.btnResultNext.classList.toggle('hidden', !(won && snap.hasNextLevel));

    if (!this.resultDialog.open) {
      this.resultDialog.showModal();
    }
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
