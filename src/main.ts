import './style.css';
import { HapticsManager } from './audio/HapticsManager';
import { SoundManager } from './audio/SoundManager';
import { GameEngine } from './game/engine';
import { LAUNCHER_X, LAUNCHER_Y } from './game/hexGrid';
import type { AnimalId } from './game/types';
import { NEXT_PEDESTAL_WORLD, SceneManager } from './scene/SceneManager';
import { HudController } from './ui/HudController';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const sound = new SoundManager();
const haptics = new HapticsManager();
const scene = new SceneManager(canvas);

let pendingIntroLevelKey = '';

const hud = new HudController({
  onStartAdventure: () => {
    sound.unlock();
    const save = engine.getSave();
    pendingIntroLevelKey = `story-${save.unlockedLevel}`;
    engine.startLevel(save.unlockedLevel);
  },
  onStartEndless: () => {
    sound.unlock();
    pendingIntroLevelKey = 'endless';
    engine.startEndless();
  },
  onStartDaily: () => {
    sound.unlock();
    pendingIntroLevelKey = 'daily';
    engine.startDaily();
  },
  onSelectLevel: (levelId) => {
    sound.unlock();
    pendingIntroLevelKey = `story-${levelId}`;
    engine.startLevel(levelId);
    scene.triggerStageZoomIn();
  },
  onMapZoomStart: () => {
    sound.unlock();
    sound.playRainbow();
    haptics.trigger('special');
  },
  onToggleUnlockAll: (enabled) => {
    engine.setUnlockAllPreview(enabled);
  },
  onBuyOrEquipAccessory: (animalId, accId) => {
    sound.unlock();
    const res = engine.buyOrEquipAccessory(animalId, accId);
    if (res.ok) {
      scene.setAnimalAccessory(res.equipped);
      scene.triggerPetAnim();
      haptics.trigger('pet');
    }
  },
  onToggleHaptics: () => {
    const enabled = engine.toggleHaptics();
    haptics.setEnabled(enabled);
    if (enabled) haptics.trigger('shoot');
  },
  onRestart: () => {
    sound.unlock();
    engine.restartLevel();
  },
  onToggleMute: () => {
    const muted = engine.toggleMute();
    sound.setMuted(muted);
  },
  onToggleBgm: () => {
    sound.unlock();
    const bgmMuted = engine.toggleBgmMute();
    sound.setBgmMuted(bgmMuted);
  },
  onSwap: () => {
    sound.unlock();
    engine.swapBubbles();
  },
  onTriggerSkill: () => {
    sound.unlock();
    engine.triggerSkill();
  },
  onPauseChanged: (paused) => {
    engine.setPaused(paused);
  },
  onDismissIntro: () => {
    const save = engine.getSave();
    if (engine.getMode() === 'story' && engine.getLevel().id === 1 && !save.tutorialCompleted) {
      hud.setTutorialVisible(true);
    }
  },
  onPreviewBgm: (themeId) => {
    sound.unlock();
    if (themeId) {
      sound.setBgmTheme(themeId);
    } else {
      sound.setBgmTheme(engine.getPhase() === 'title' ? 'title' : engine.getLevel().animalId);
    }
  },
  onCodexPet: (animalId) => {
    sound.unlock();
    haptics.trigger('pet');
    return engine.petCodexAnimal(animalId);
  },
  onCodexUiSound: (kind) => {
    sound.unlock();
    if (kind === 'swap') sound.playSwap();
    else if (kind === 'pose') sound.playSnap();
    else sound.playSkillReady();
  },
});

const engine = new GameEngine({
  onLevelLoaded: (level) => {
    scene.resetBoardVisuals();
    scene.applyLevelTheme(level);
    scene.setAnimalAccessory(engine.getEquippedAccessory(level.animalId));
    sound.setBgmTheme(level.animalId);
    sound.setFeverMode(false);
    sound.setDangerMode(false);
    scene.setFeverMode(false);
  },
  onGridChanged: (grid, ceilingSteps) => {
    scene.syncGrid(grid, ceilingSteps);
  },
  onQueueChanged: (current, next, armedUltimate) => {
    scene.syncQueue(current, next, armedUltimate);
  },
  onProjectilesUpdated: (projectiles) => {
    scene.syncProjectiles(projectiles);
  },
  onAimUpdated: (angle, preview, visible) => {
    scene.setAimPreview(angle, preview, visible);
  },
  onPopEvents: (events) => {
    scene.handlePopEvents(events);
  },
  onDropEvents: (events) => {
    scene.handleDropEvents(events);
  },
  onIceCracks: (events) => {
    scene.handleIceCracks(events);
  },
  onChainBreaks: (events) => {
    scene.handleChainBreaks(events);
  },
  onBossDamages: (events) => {
    scene.handleBossDamages(events);
  },
  onPortalWarp: (ev) => {
    scene.handlePortalWarp(ev);
  },
  onFeverChanged: (active) => {
    scene.setFeverMode(active);
    sound.setFeverMode(active);
  },
  onSpecialTriggers: (events) => {
    scene.handleSpecialTriggers(events);
  },
  onFloatingText: (ev) => {
    const pos = scene.projectToScreen(ev.x, ev.y, 0.8);
    hud.spawnFloatingText(ev, pos.x, pos.y);
  },
  onAnimalMood: (mood) => {
    scene.setAnimalMood(mood);
  },
  onCameraShake: (strength) => {
    scene.addCameraShake(strength);
  },
  onHitStop: (seconds) => {
    scene.triggerHitStop(seconds);
  },
  onShootAnim: (isUltimate) => {
    scene.triggerShootAnim(isUltimate);
  },
  onSwapAnim: () => {
    scene.triggerSwapAnim();
  },
  onSkillReady: () => {
    scene.triggerSkillReadyAnim();
  },
  onCeilingDrop: () => {
    scene.triggerCeilingDropAnim();
  },
  onHaptic: (kind) => {
    haptics.trigger(kind);
  },
  onSound: (kind, arg) => {
    switch (kind) {
      case 'shoot':
        sound.playShoot();
        break;
      case 'bounce':
        sound.playWallBounce();
        break;
      case 'snap':
        sound.playSnap();
        break;
      case 'swap':
        sound.playSwap();
        break;
      case 'pop':
        sound.playPop(typeof arg === 'number' ? arg : 0);
        break;
      case 'drop':
        sound.playDrop(typeof arg === 'number' ? arg : 0);
        break;
      case 'bomb':
        sound.playBomb();
        break;
      case 'lightning':
        sound.playLightning();
        break;
      case 'rainbow':
        sound.playRainbow();
        break;
      case 'ice':
        sound.playIceCrack();
        break;
      case 'chain':
        sound.playChainBreak();
        break;
      case 'portal':
        sound.playPortalWarp();
        break;
      case 'bossHit':
        sound.playBossHit();
        break;
      case 'fever':
        sound.playFeverStart();
        break;
      case 'coin':
        sound.playCoin();
        break;
      case 'skillReady':
        sound.playSkillReady();
        break;
      case 'ultimate':
        sound.playUltimate((arg as AnimalId) ?? 'cat');
        break;
      case 'ceilingWarn':
        sound.playCeilingWarn();
        break;
      case 'ceiling':
        sound.playCeilingDrop();
        break;
      case 'win':
        sound.playWin();
        break;
      case 'lose':
        sound.playLose();
        break;
    }
  },
  onHudUpdate: (snapshot) => {
    scene.setTitleShowcase(snapshot.phase === 'title');
    scene.setCeilingWarning(snapshot.phase === 'playing' ? snapshot.shotsUntilDrop : 99);
    sound.setBgmTheme(snapshot.phase === 'title' ? 'title' : snapshot.animalId);
    sound.setDangerMode(snapshot.phase === 'playing' && snapshot.inDanger);
    hud.update(snapshot);
    if (snapshot.phase === 'playing' && pendingIntroLevelKey) {
      pendingIntroLevelKey = '';
      hud.showIntroCutscene(snapshot);
    }
  },
  onVictoryConfetti: () => {
    scene.vfx.spawnVictoryConfetti();
  },
});

const initialSave = engine.getSave();
sound.setMuted(initialSave.muted);
sound.setBgmMuted(initialSave.bgmMuted);
haptics.setEnabled(initialSave.hapticsEnabled);
engine.bootTitle();
sound.setBgmTheme('title');
sound.unlock();

// Guarantee Title Screen BGM begins effortlessly on first gesture if autoplay is gated
const unlockOnFirstGesture = () => {
  sound.unlock();
  if (sound.isAudioRunning()) {
    window.removeEventListener('pointerdown', unlockOnFirstGesture, true);
    window.removeEventListener('keydown', unlockOnFirstGesture, true);
    window.removeEventListener('touchstart', unlockOnFirstGesture, true);
  }
};
if (!sound.isAudioRunning()) {
  window.addEventListener('pointerdown', unlockOnFirstGesture, { capture: true, passive: true });
  window.addEventListener('keydown', unlockOnFirstGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', unlockOnFirstGesture, { capture: true, passive: true });
}

// Register offline PWA Service Worker in production builds
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // ignore registration errors on unsupported environments
    });
  });
}

// Pointer & touch aim / shoot / swap pedestal / pet animal detection
const updateAimFromPointer = (clientX: number, clientY: number) => {
  const rect = canvas.getBoundingClientRect();
  const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  const ny = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  scene.setPointerParallax(nx, ny);

  if (engine.getPhase() !== 'playing' || hud.isModalOpen()) return;
  const pt = scene.getBoardPointFromClient(clientX, clientY);
  if (!pt) return;
  const dx = pt.x - LAUNCHER_X;
  const dy = pt.y - LAUNCHER_Y;
  if (dy > 0.25) {
    engine.setAimAngle(Math.atan2(dy, dx));
  }
};

const isClickOnNextPedestal = (clientX: number, clientY: number): boolean => {
  const pt = scene.getBoardPointFromClient(clientX, clientY);
  if (!pt) return false;
  return Math.hypot(pt.x - NEXT_PEDESTAL_WORLD.x, pt.y - NEXT_PEDESTAL_WORLD.y) < 0.92;
};

const isClickOnAnimal = (clientX: number, clientY: number): boolean => {
  const pt = scene.getBoardPointFromClient(clientX, clientY);
  if (!pt) return false;
  return scene.isPointOnAnimal(pt);
};

let activeTouchPointerId: number | null = null;

canvas.addEventListener('pointermove', (e) => {
  updateAimFromPointer(e.clientX, e.clientY);
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  sound.unlock();
  if (engine.getPhase() !== 'playing' || hud.isModalOpen()) return;

  if (isClickOnNextPedestal(e.clientX, e.clientY)) {
    engine.swapBubbles();
    return;
  }

  if (isClickOnAnimal(e.clientX, e.clientY)) {
    scene.triggerPetAnim();
    haptics.trigger('pet');
    sound.playPop(4);
    return;
  }

  updateAimFromPointer(e.clientX, e.clientY);
  if (e.pointerType === 'touch') {
    activeTouchPointerId = e.pointerId;
  } else {
    hud.setTutorialVisible(false);
    engine.markTutorialCompleted();
    engine.shoot();
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch' && activeTouchPointerId === e.pointerId) {
    activeTouchPointerId = null;
    if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
      hud.setTutorialVisible(false);
      engine.markTutorialCompleted();
      engine.shoot();
    }
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
    engine.swapBubbles();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === ' ' || e.code === 'Space') {
    if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
      e.preventDefault();
      engine.swapBubbles();
    }
  } else if (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E') {
    if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
      engine.triggerSkill();
    }
  } else if (e.key === 'm' || e.key === 'M') {
    sound.setMuted(engine.toggleMute());
  } else if (e.key === 'b' || e.key === 'B') {
    sound.unlock();
    sound.setBgmMuted(engine.toggleBgmMute());
  } else if (e.key === 'r' || e.key === 'R') {
    if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
      engine.restartLevel();
    }
  } else if (e.key === 'Escape') {
    if (engine.getPhase() === 'playing' || engine.getPhase() === 'paused') {
      hud.toggleLevelsDialog();
    }
  }
});

const handleViewportChange = () => scene.resize();
window.addEventListener('resize', handleViewportChange);
window.addEventListener('orientationchange', handleViewportChange);
window.visualViewport?.addEventListener('resize', handleViewportChange);

// Main animation loop (60fps smooth with hit-stop freeze on big explosions)
let lastTime = performance.now();
const loop = (now: number) => {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (!scene.consumeHitStop(dt)) {
    engine.update(dt);
  }
  scene.render(dt);
};
requestAnimationFrame(loop);
