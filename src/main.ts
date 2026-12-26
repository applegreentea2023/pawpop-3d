import './style.css';
import { SoundManager } from './audio/SoundManager';
import { GameEngine } from './game/engine';
import { LAUNCHER_X, LAUNCHER_Y } from './game/hexGrid';
import type { AnimalId } from './game/types';
import { NEXT_PEDESTAL_WORLD, SceneManager } from './scene/SceneManager';
import { HudController } from './ui/HudController';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const sound = new SoundManager();
const scene = new SceneManager(canvas);

const hud = new HudController({
  onStartAdventure: () => {
    sound.unlock();
    const save = engine.getSave();
    engine.startLevel(save.unlockedLevel);
  },
  onSelectLevel: (levelId) => {
    sound.unlock();
    engine.startLevel(levelId);
  },
  onToggleUnlockAll: (enabled) => {
    engine.setUnlockAllPreview(enabled);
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
});

const engine = new GameEngine({
  onLevelLoaded: (level) => {
    scene.resetBoardVisuals();
    scene.applyLevelTheme(level);
    sound.setBgmTheme(level.animalId);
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
    hud.update(snapshot);
  },
  onVictoryConfetti: () => {
    scene.vfx.spawnVictoryConfetti();
  },
});

sound.setMuted(engine.isMuted());
sound.setBgmMuted(engine.isBgmMuted());
engine.bootTitle();

// Pointer & touch aim / shoot / swap pedestal detection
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
    sound.playPop(4);
    return;
  }

  updateAimFromPointer(e.clientX, e.clientY);
  if (e.pointerType === 'touch') {
    activeTouchPointerId = e.pointerId;
  } else {
    engine.shoot();
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch' && activeTouchPointerId === e.pointerId) {
    activeTouchPointerId = null;
    if (engine.getPhase() === 'playing' && !hud.isModalOpen()) {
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
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (!scene.consumeHitStop(dt)) {
    engine.update(dt);
  }
  scene.render(dt);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
