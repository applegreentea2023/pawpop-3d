import * as THREE from 'three';
import type { AccessoryId, AnimalId, AnimalMood } from '../game/types';
import {
  loadAccessoryGltf,
  getContactShadowTexture,
  createHeartGeometry,
  createStarGeometry,
  type AnimalRig,
} from './AnimalBuilder';

export type SpritePoseName =
  | 'idle'
  | 'blink'
  | 'wave'
  | 'happy'
  | 'focus'
  | 'shoot'
  | 'panic'
  | 'cast';

export const SPRITE_POSE_INDEX: Record<SpritePoseName, number> = {
  idle: 0,
  blink: 1,
  wave: 2,
  happy: 3,
  focus: 4,
  shoot: 5,
  panic: 6,
  cast: 7,
};

export interface SpriteAnimalConfig {
  spriteSize: number;
  hatY: number;
  glassesY: number;
  sweatX: number;
}

export const SPRITE_ANIMAL_CONFIG: Record<AnimalId, SpriteAnimalConfig> = {
  cat:      { spriteSize: 2.38, hatY: 1.98, glassesY: 1.34, sweatX: 0.72 },
  dog:      { spriteSize: 2.38, hatY: 2.02, glassesY: 1.36, sweatX: 0.72 },
  bunny:    { spriteSize: 2.40, hatY: 2.02, glassesY: 1.36, sweatX: 0.72 },
  panda:    { spriteSize: 2.44, hatY: 1.92, glassesY: 1.24, sweatX: 0.72 },
  penguin:  { spriteSize: 2.46, hatY: 2.04, glassesY: 1.18, sweatX: 0.70 },
  snake:    { spriteSize: 2.42, hatY: 2.02, glassesY: 1.38, sweatX: 0.68 },
  capybara: { spriteSize: 2.40, hatY: 1.90, glassesY: 1.24, sweatX: 0.72 },
  fox:      { spriteSize: 2.52, hatY: 1.84, glassesY: 1.18, sweatX: 0.72 },
  owl:      { spriteSize: 2.36, hatY: 1.98, glassesY: 1.34, sweatX: 0.72 },
};

export interface SpriteFrameUV {
  offsetX: number;
  offsetY: number;
  repeatX: number;
  repeatY: number;
}

/**
 * Pure helper mapping a sprite atlas frame index (0..cols*rows-1, top-to-bottom row-major)
 * to Three.js UV offset/repeat with mipmap-safe texel inset (handles flipY = true).
 */
export function getSpriteFrameUV(
  frameIndex: number,
  cols = 4,
  rows = 2,
  texW = 2048,
  texH = 1024,
  insetPx = 2
): SpriteFrameUV {
  const safeIdx = Math.max(0, Math.min(cols * rows - 1, Math.floor(frameIndex)));
  const col = safeIdx % cols;
  const rowFromTop = Math.floor(safeIdx / cols);
  // Three.js textures have flipY = true by default, so v=0 is the bottom row.
  const rowFromBottom = rows - 1 - rowFromTop;
  const insetU = insetPx / texW;
  const insetV = insetPx / texH;
  return {
    offsetX: col / cols + insetU,
    offsetY: rowFromBottom / rows + insetV,
    repeatX: 1 / cols - insetU * 2,
    repeatY: 1 / rows - insetV * 2,
  };
}

export interface SpritePoseInput {
  mood: AnimalMood;
  oneShotPose: SpritePoseName | null;
  celebratePose: SpritePoseName | null;
  idleSubPose: SpritePoseName;
  isBlinking: boolean;
  feverActive: boolean;
  elapsed: number;
}

/**
 * Pure resolver choosing the active 0..7 sprite frame for the current game state.
 */
export function resolveSpritePose(input: SpritePoseInput): SpritePoseName {
  if (input.oneShotPose) return input.oneShotPose;

  if (input.mood === 'panic' || input.mood === 'warn' || input.mood === 'sad') {
    return 'panic';
  }
  if (input.mood === 'cast') {
    return 'cast';
  }
  if (input.feverActive) {
    const step = Math.floor(input.elapsed / 0.55) % 3;
    return step === 0 ? 'happy' : step === 1 ? 'wave' : 'cast';
  }
  if ((input.mood === 'happy' || input.mood === 'cheer') && input.celebratePose) {
    return input.celebratePose;
  }
  if (input.isBlinking && input.idleSubPose === 'idle') {
    return 'blink';
  }
  return input.idleSubPose;
}

interface ComicParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  age: number;
  life: number;
  spin: number;
}

const texLoader = new THREE.TextureLoader();
const spriteTexCache = new Map<AnimalId, Promise<THREE.Texture>>();

function loadSpriteTexture(animalId: AnimalId): Promise<THREE.Texture> {
  const existing = spriteTexCache.get(animalId);
  if (existing) return existing;
  const promise = new Promise<THREE.Texture>((resolve, reject) => {
    texLoader.load(
      `./assets/animals/${animalId}-sprites.png`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = true;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 8;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
  spriteTexCache.set(animalId, promise);
  return promise;
}

export function buildSpriteAnimal(animalId: AnimalId): AnimalRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  const fxGroup = new THREE.Group();
  root.add(body);
  root.add(head);
  root.add(fxGroup);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // Soft ground contact shadow seated on velvet cushion
  const shadowGeo = new THREE.CircleGeometry(0.86, 32);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  ownedGeos.push(shadowGeo);
  ownedMats.push(shadowMat);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.085;
  root.add(shadow);

  // Glowing golden aura ring at feet for cheer / cast / fever
  const auraGeo = new THREE.RingGeometry(0.68, 1.04, 48);
  const auraMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffe866').multiplyScalar(1.45),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  ownedGeos.push(auraGeo);
  ownedMats.push(auraMat);
  const auraRing = new THREE.Mesh(auraGeo, auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.1;
  root.add(auraRing);

  // Bottom-anchored sprite pivot so feet rest cleanly on cushion (y = 0.08)
  const cfg = SPRITE_ANIMAL_CONFIG[animalId];
  const spriteSize = cfg.spriteSize;
  const footPaddingRatio = (512 - 486) / 512; // Exact baseline offset matching packer!
  const spritePivot = new THREE.Group();
  spritePivot.position.set(0, 0.08, 0.06);
  body.add(spritePivot);

  const planeGeo = new THREE.PlaneGeometry(spriteSize, spriteSize);
  // Shift plane up so baseline feet sit right at spritePivot local y = 0
  planeGeo.translate(0, spriteSize * (0.5 - footPaddingRatio), 0);
  const spriteMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.015,
    depthWrite: false,
    toneMapped: true,
    side: THREE.FrontSide,
    opacity: 0,
  });
  ownedGeos.push(planeGeo);
  ownedMats.push(spriteMat);
  const spriteMesh = new THREE.Mesh(planeGeo, spriteMat);
  spriteMesh.renderOrder = 2;
  spritePivot.add(spriteMesh);

  // 3D wearable accessory sockets riding inside spritePivot so hats/glasses bounce with the animal!
  const hatSocket = new THREE.Group();
  hatSocket.position.set(0, cfg.hatY, 0.22);
  hatSocket.scale.setScalar(1.06);
  spritePivot.add(hatSocket);

  const glassesSocket = new THREE.Group();
  glassesSocket.position.set(0, cfg.glassesY, 0.28);
  glassesSocket.scale.setScalar(1.08);
  spritePivot.add(glassesSocket);

  // Glossy smooth 3D teardrop sweat drop (for warn / panic / shock)
  const dropPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const y = (t - 0.35) * 0.28;
    const r = Math.sin(t * Math.PI) * Math.pow(1 - t, 0.55) * 0.13;
    dropPts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const sweatGeo = new THREE.LatheGeometry(dropPts, 24);
  const sweatMat = new THREE.MeshPhysicalMaterial({
    color: '#7ce4ff',
    emissive: '#22aaff',
    emissiveIntensity: 0.45,
    roughness: 0.08,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.94,
  });
  ownedGeos.push(sweatGeo);
  ownedMats.push(sweatMat);
  const sweatDrop = new THREE.Mesh(sweatGeo, sweatMat);
  sweatDrop.position.set(cfg.sweatX, 0.34, 0.36);
  sweatDrop.visible = false;
  head.position.set(0, cfg.glassesY + 0.14, 0.2);
  head.add(sweatDrop);

  // Floating 3D comic emotion particles (hearts & stars)
  const heartGeo = createHeartGeometry();
  const starGeo = createStarGeometry();
  ownedGeos.push(heartGeo, starGeo);
  const comicParticles: ComicParticle[] = [];
  let comicCooldown = 0.35;

  const spawnComicFx = (kind: 'heart' | 'star' | 'sparkle') => {
    const color =
      kind === 'heart' ? '#ff5ca8' : kind === 'star' ? '#ffd942' : '#8df5ff';
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(kind === 'heart' ? heartGeo : starGeo, mat);
    mesh.position.set((Math.random() - 0.5) * 1.2, 1.65 + Math.random() * 0.5, 0.48);
    mesh.scale.setScalar(kind === 'heart' ? 1.05 : 0.85);
    fxGroup.add(mesh);
    comicParticles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.48,
      vy: 0.88 + Math.random() * 0.72,
      age: 0,
      life: 0.95 + Math.random() * 0.35,
      spin: (Math.random() - 0.5) * 4.5,
    });
  };

  let disposed = false;
  let spriteTex: THREE.Texture | null = null;
  let currentFrame = -1;

  const applyFrame = (pose: SpritePoseName) => {
    const idx = SPRITE_POSE_INDEX[pose];
    if (idx === currentFrame || !spriteTex) return;
    const uv = getSpriteFrameUV(idx);
    spriteTex.offset.set(uv.offsetX, uv.offsetY);
    spriteTex.repeat.set(uv.repeatX, uv.repeatY);
    currentFrame = idx;
  };

  loadSpriteTexture(animalId)
    .then((tex) => {
      if (disposed) return;
      spriteTex = tex;
      spriteMat.map = tex;
      spriteMat.opacity = 1;
      spriteMat.needsUpdate = true;
      currentFrame = -1;
      applyFrame('idle');
    })
    .catch((err) => {
      console.error(`Failed to load sprite sheet (${animalId}):`, err);
    });

  // 3D Accessory mounting
  let mountedAccessoryObj: THREE.Object3D | null = null;
  let mountedAccessoryParent: THREE.Object3D | null = null;
  let accLoadToken = 0;

  const setAccessory = (accId: AccessoryId) => {
    accLoadToken++;
    const myToken = accLoadToken;
    if (mountedAccessoryObj && mountedAccessoryParent) {
      mountedAccessoryParent.remove(mountedAccessoryObj);
      mountedAccessoryObj = null;
      mountedAccessoryParent = null;
    }
    if (accId === 'none') return;
    const socket = accId === 'sunglasses' ? glassesSocket : hatSocket;
    loadAccessoryGltf(accId)
      .then((gltf) => {
        if (disposed || myToken !== accLoadToken) return;
        const clone = gltf.scene.clone(true);
        clone.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = (obj as THREE.Mesh).material;
            const mats = Array.isArray(m) ? m : [m];
            for (const mm of mats) {
              mm.toneMapped = true;
              if ('envMapIntensity' in mm) {
                (mm as THREE.MeshStandardMaterial).envMapIntensity = 0.35;
              }
            }
          }
        });
        clone.position.set(0, 0, 0);
        clone.rotation.set(0, 0, 0);
        socket.add(clone);
        mountedAccessoryObj = clone;
        mountedAccessoryParent = socket;
      })
      .catch((err) => {
        console.error(`Failed to load accessory GLB (${accId}):`, err);
      });
  };

  // Animation & choreography state
  let isTitleMode = true;
  let feverActive = false;
  let activePose: SpritePoseName = 'idle';
  let popTimer = 0; // Elastic pop on pose change

  let oneShotPose: SpritePoseName | null = null;
  let oneShotTimer = 0;
  let celebratePose: SpritePoseName | null = null;
  let celebrateTimer = 0;
  let celebrateToggle = 0;

  let idleSubPose: SpritePoseName = 'idle';
  let idleSubTimer = 2.4;
  let lastIdlePick: SpritePoseName = 'idle';

  let blinkTimer = 2.4 + Math.random() * 2.0;
  let blinkAge = -1;
  let pendingDoubleBlink = false;

  let prevAimAngle = Math.PI / 2;
  let aimMoveDur = 0;
  let aimQuietTimer = 0;
  let petIdx = 0;

  let smoothYaw = 0;
  let smoothLean = 0;

  const damp = (cur: number, target: number, speed: number, dt: number) =>
    cur + (target - cur) * Math.min(1, 1 - Math.exp(-speed * dt));

  const triggerPop = (strength = 1.0) => {
    popTimer = 0.16 * strength;
  };

  const update = (dt: number, elapsed: number, aimAngle: number, mood: AnimalMood) => {
    // 0. Track aim activity for reactive `focus` pose
    const aimVel = Math.abs(aimAngle - prevAimAngle) / Math.max(dt, 0.001);
    prevAimAngle = aimAngle;
    const isUrgent = mood === 'panic' || mood === 'warn' || mood === 'sad' || mood === 'cast';
    if (!isTitleMode && !isUrgent) {
      if (aimVel > 0.35) {
        aimMoveDur += dt;
        aimQuietTimer = 1.0;
      } else {
        aimQuietTimer = Math.max(0, aimQuietTimer - dt);
        if (aimQuietTimer <= 0) aimMoveDur = 0;
      }
    } else {
      aimMoveDur = 0;
      aimQuietTimer = 0;
    }

    // 1. Advance pose timers
    if (oneShotTimer > 0) {
      oneShotTimer -= dt;
      if (oneShotTimer <= 0) {
        oneShotPose = null;
      }
    }

    if (celebrateTimer > 0) {
      celebrateTimer -= dt;
      if (celebrateTimer <= 0) {
        celebratePose = null;
      }
    }

    if (!oneShotPose && !isUrgent && !feverActive && !celebratePose) {
      if (!isTitleMode && aimMoveDur >= 0.28 && aimQuietTimer > 0) {
        idleSubPose = 'focus';
      } else if (idleSubPose === 'focus') {
        idleSubPose = 'idle';
        idleSubTimer = 2.0 + Math.random() * 1.4;
      } else {
        idleSubTimer -= dt;
        if (idleSubTimer <= 0) {
          if (idleSubPose === 'idle') {
            const pool: SpritePoseName[] = isTitleMode
              ? ['wave', 'happy', 'cast', 'focus']
              : ['wave', 'cast', 'focus'];
            const choices = pool.filter((p) => p !== lastIdlePick);
            idleSubPose = choices[Math.floor(Math.random() * choices.length)] ?? 'wave';
            lastIdlePick = idleSubPose;
            idleSubTimer = idleSubPose === 'happy' ? 1.5 : 1.9 + Math.random() * 0.7;
          } else {
            idleSubPose = 'idle';
            idleSubTimer = (isTitleMode ? 1.8 : 2.6) + Math.random() * 1.5;
          }
        }
      }
    }

    // 2. Organic blinking strictly when standing in calm `idle`
    let isBlinking = false;
    if (!oneShotPose && !isUrgent && !feverActive && !celebratePose && idleSubPose === 'idle') {
      if (blinkAge >= 0) {
        blinkAge += dt;
        if (blinkAge < 0.14) {
          isBlinking = true;
        } else {
          blinkAge = -1;
          if (pendingDoubleBlink) {
            pendingDoubleBlink = false;
            blinkTimer = 0.16;
          } else {
            blinkTimer = 2.5 + Math.random() * 2.1;
          }
        }
      } else {
        blinkTimer -= dt;
        if (blinkTimer <= 0) {
          blinkAge = 0;
          pendingDoubleBlink = Math.random() < 0.22;
          isBlinking = true;
        }
      }
    } else {
      blinkAge = -1;
    }

    // 3. Resolve target sprite frame & pop gently on pose change
    const nextPose = resolveSpritePose({
      mood,
      oneShotPose,
      celebratePose,
      idleSubPose,
      isBlinking,
      feverActive,
      elapsed,
    });

    if (nextPose !== activePose) {
      const onlyEyeBlink =
        (activePose === 'idle' && nextPose === 'blink') ||
        (activePose === 'blink' && nextPose === 'idle');
      activePose = nextPose;
      applyFrame(activePose);
      if (!onlyEyeBlink) {
        triggerPop(1.0);
      }
    }

    // 4. Whole-body living motion (zero slicing/distortion!)
    let targetScaleX = 1.0 + Math.sin(elapsed * 2.8) * 0.016;
    let targetScaleY = 1.0 - Math.sin(elapsed * 2.8) * 0.016;
    let offsetX = 0;
    let offsetY = 0;
    let targetLean = Math.sin(elapsed * 1.4) * 0.018;

    const lookDelta = aimAngle - Math.PI / 2;
    const clampedLook = Math.max(-1, Math.min(1, -lookDelta * 1.1));
    const targetYaw = activePose === 'idle' || activePose === 'blink' || activePose === 'focus'
      ? clampedLook * 0.14
      : 0;
    if (activePose === 'focus') {
      targetLean += clampedLook * 0.05;
    }

    if (activePose === 'happy' || feverActive) {
      const hopPhase = Math.abs(Math.sin(elapsed * (feverActive ? 9.5 : 7.0)));
      offsetY = hopPhase * (feverActive ? 0.34 : 0.26);
      const squash = hopPhase < 0.18 ? 0.08 : -0.04;
      targetScaleY += squash * -1;
      targetScaleX += squash;
      targetLean = Math.sin(elapsed * (feverActive ? 9.5 : 5.5)) * (feverActive ? 0.09 : 0.05);
    } else if (activePose === 'wave') {
      offsetY = Math.abs(Math.sin(elapsed * 3.8)) * 0.06;
      targetLean = Math.sin(elapsed * 4.5) * 0.035;
    } else if (activePose === 'shoot') {
      offsetY = 0.14;
      offsetX = 0.06;
      targetScaleY = 1.05;
      targetScaleX = 0.96;
      targetLean = -0.06;
    } else if (activePose === 'panic') {
      offsetX = Math.sin(elapsed * 38.0) * 0.055;
      offsetY = Math.abs(Math.sin(elapsed * 12.0)) * 0.08;
      targetLean = Math.sin(elapsed * 22.0) * 0.045;
    } else if (activePose === 'cast') {
      offsetY = 0.12 + Math.sin(elapsed * 5.0) * 0.05;
      targetLean = Math.sin(elapsed * 3.2) * 0.04;
    }

    // Juicy elastic pop when switching pose frames
    if (popTimer > 0) {
      popTimer = Math.max(0, popTimer - dt);
      const t = popTimer / 0.16;
      const bounce = Math.sin(t * Math.PI) * 0.09;
      targetScaleY += bounce;
      targetScaleX -= bounce * 0.55;
    }

    smoothYaw = damp(smoothYaw, targetYaw, 8, dt);
    smoothLean = damp(smoothLean, targetLean, 10, dt);

    spritePivot.position.set(offsetX, 0.08 + offsetY, 0.06);
    spritePivot.rotation.set(0, smoothYaw, smoothLean);
    spritePivot.scale.set(targetScaleX, targetScaleY, 1.0);
    head.position.set(offsetX, cfg.glassesY + 0.14 + offsetY, 0.2);

    const shadowScale = Math.max(0.72, 1.0 - offsetY * 0.55);
    shadow.scale.setScalar(shadowScale);

    // 5. Emotion particles, aura ring & sweat drop
    let targetAura = 0;
    if (activePose === 'wave' || activePose === 'happy') {
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx(activePose === 'happy' ? 'star' : 'heart');
        comicCooldown = activePose === 'happy' ? 0.45 : 0.9;
      }
    }
    if (feverActive) {
      targetAura = 0.95;
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx(Math.random() < 0.45 ? 'heart' : Math.random() < 0.7 ? 'star' : 'sparkle');
        comicCooldown = 0.22;
      }
    } else if (activePose === 'cast') {
      targetAura = 0.9;
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx('star');
        comicCooldown = 0.28;
      }
    }

    sweatDrop.visible = mood === 'panic' || mood === 'warn' || oneShotPose === 'panic';
    if (sweatDrop.visible) {
      sweatDrop.scale.setScalar(mood === 'panic' || oneShotPose === 'panic' ? 1.0 : 0.85);
      const dropOffset = (elapsed * (mood === 'panic' ? 1.15 : 0.7)) % 0.22;
      sweatDrop.position.y = 0.28 - dropOffset;
    }

    auraMat.opacity += (targetAura - auraMat.opacity) * Math.min(1, dt * 7);
    const auraScale = 1 + Math.sin(elapsed * 7) * 0.12;
    auraRing.scale.set(auraScale, auraScale, 1);

    for (let i = comicParticles.length - 1; i >= 0; i--) {
      const p = comicParticles[i];
      p.age += dt;
      if (p.age >= p.life) {
        fxGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        comicParticles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.rotation.z += p.spin * dt;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * t);
    }
  };

  const onMoodEvent = (newMood: AnimalMood) => {
    if (newMood === 'happy') {
      celebrateTimer = 2.0;
      celebratePose = celebrateToggle++ % 2 === 0 ? 'happy' : 'wave';
    } else if (newMood === 'cheer') {
      celebrateTimer = 2.6;
      celebratePose = celebrateToggle++ % 2 === 0 ? 'happy' : 'cast';
    }
  };

  const triggerShootBounce = () => {
    oneShotPose = 'shoot';
    oneShotTimer = 0.42;
    triggerPop(1.2);
  };

  const triggerSwapReaction = () => {
    oneShotPose = 'cast';
    oneShotTimer = 0.45;
    spawnComicFx('sparkle');
  };

  const triggerCeilingDropReaction = () => {
    oneShotPose = 'panic';
    oneShotTimer = 0.9;
    triggerPop(1.1);
  };

  const triggerSkillReadyReaction = () => {
    oneShotPose = 'happy';
    oneShotTimer = 1.05;
    spawnComicFx('star');
    spawnComicFx('star');
    spawnComicFx('star');
  };

  const triggerPetReaction = () => {
    const reactions: SpritePoseName[] = ['wave', 'happy', 'cast'];
    oneShotPose = reactions[petIdx++ % reactions.length];
    oneShotTimer = 1.15;
    triggerPop(1.25);
    spawnComicFx('heart');
    spawnComicFx('heart');
    spawnComicFx('heart');
  };

  const setTitleMode = (isTitle: boolean) => {
    isTitleMode = isTitle;
    if (isTitle) aimMoveDur = 0;
  };

  const dispose = () => {
    disposed = true;
    for (const p of comicParticles) {
      (p.mesh.material as THREE.Material).dispose();
    }
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
  };

  return {
    root,
    body,
    head,
    tail: null,
    leftEar: null,
    rightEar: null,
    sweatDrop,
    auraRing,
    update,
    onMoodEvent,
    triggerShootBounce,
    triggerSwapReaction,
    triggerCeilingDropReaction,
    triggerSkillReadyReaction,
    triggerPetReaction,
    setTitleMode,
    setAccessory,
    setFeverMode: (active: boolean) => {
      feverActive = active;
    },
    dispose,
  };
}
