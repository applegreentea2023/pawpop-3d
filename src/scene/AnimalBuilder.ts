import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AccessoryId, AnimalId, AnimalMood } from '../game/types';

export interface AnimalRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tail: THREE.Object3D | null;
  leftEar: THREE.Object3D | null;
  rightEar: THREE.Object3D | null;
  sweatDrop: THREE.Mesh;
  auraRing: THREE.Mesh;
  update: (dt: number, elapsed: number, aimAngle: number, mood: AnimalMood) => void;
  onMoodEvent: (mood: AnimalMood) => void;
  triggerShootBounce: () => void;
  triggerSwapReaction: () => void;
  triggerCeilingDropReaction: () => void;
  triggerSkillReadyReaction: () => void;
  triggerPetReaction: () => void;
  setTitleMode: (isTitle: boolean) => void;
  setAccessory: (accId: AccessoryId) => void;
  setFeverMode: (active: boolean) => void;
  dispose: () => void;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const tmpAimEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpAimQuat = new THREE.Quaternion();
const tmpBlinkQuat = new THREE.Quaternion();

interface OverlayState {
  base: THREE.Quaternion;
  result: THREE.Quaternion;
}
const boneOverlayStates = new WeakMap<THREE.Object3D, OverlayState>();

function quatApproxEqual(a: THREE.Quaternion, b: THREE.Quaternion, eps = 1e-6): boolean {
  return (
    Math.abs(a.x - b.x) < eps &&
    Math.abs(a.y - b.y) < eps &&
    Math.abs(a.z - b.z) < eps &&
    Math.abs(a.w - b.w) < eps
  );
}

/**
 * Restore the pre-overlay animated quaternion before `mixer.update(dt)`.
 * Required because Three.js `PropertyMixer` skips writing to `bone.quaternion`
 * on constant-value keyframe tracks (like `focus` head or idle eyelids).
 */
export function restoreBoneOverlay(bone: THREE.Object3D | null): void {
  if (!bone) return;
  const state = boneOverlayStates.get(bone);
  if (state) {
    bone.quaternion.copy(state.base);
    boneOverlayStates.delete(bone);
  }
}

function applyQuaternionOverlay(bone: THREE.Object3D, overlay: THREE.Quaternion): void {
  const prev = boneOverlayStates.get(bone);
  if (prev && quatApproxEqual(bone.quaternion, prev.result)) {
    bone.quaternion.copy(prev.base);
  }
  const base = prev ? prev.base.copy(bone.quaternion) : bone.quaternion.clone();
  bone.quaternion.multiply(overlay);
  const result = prev ? prev.result.copy(bone.quaternion) : bone.quaternion.clone();
  boneOverlayStates.set(bone, { base, result });
}

export function applyHeadAimOverlay(headBone: THREE.Object3D, aimYaw: number, aimTilt: number): void {
  const yaw = Math.max(-0.32, Math.min(0.32, aimYaw));
  const tilt = Math.max(-0.12, Math.min(0.12, aimTilt));
  if (Math.abs(yaw) > 0.0005 || Math.abs(tilt) > 0.0005) {
    tmpAimEuler.set(0, yaw, tilt, 'YXZ');
    tmpAimQuat.setFromEuler(tmpAimEuler);
    applyQuaternionOverlay(headBone, tmpAimQuat);
  } else {
    const prev = boneOverlayStates.get(headBone);
    if (prev && quatApproxEqual(headBone.quaternion, prev.result)) {
      headBone.quaternion.copy(prev.base);
    }
    boneOverlayStates.delete(headBone);
  }
}

export function applyLidBlinkOverlay(lidBone: THREE.Object3D, blinkAmt: number): void {
  if (blinkAmt > 0.001) {
    tmpBlinkQuat.setFromAxisAngle(X_AXIS, blinkAmt * 1.95);
    applyQuaternionOverlay(lidBone, tmpBlinkQuat);
  } else {
    const prev = boneOverlayStates.get(lidBone);
    if (prev && quatApproxEqual(lidBone.quaternion, prev.result)) {
      lidBone.quaternion.copy(prev.base);
    }
    boneOverlayStates.delete(lidBone);
  }
}

interface ScaleOverlayState {
  base: THREE.Vector3;
  result: THREE.Vector3;
}
const boneScaleOverlayStates = new WeakMap<THREE.Object3D, ScaleOverlayState>();

export function restoreScaleOverlay(bone: THREE.Object3D | null): void {
  if (!bone) return;
  const state = boneScaleOverlayStates.get(bone);
  if (state) {
    bone.scale.copy(state.base);
    boneScaleOverlayStates.delete(bone);
  }
}

/**
 * Conformal plush eyelid blink overlay (used by single-mesh Tripo GLBs with no `eye_L`/`eye_R` bones).
 * Scales lid from hidden `(0.001)` to full `(1, blinkAmt, 1)` without breaking clip-driven `yawn`/`sad` lids.
 */
export function applyScaleBlinkOverlay(lidBone: THREE.Object3D, blinkAmt: number): void {
  if (blinkAmt > 0.05) {
    const prev = boneScaleOverlayStates.get(lidBone);
    const base = prev ? prev.base : lidBone.scale.clone();
    lidBone.scale.set(1.0, Math.max(0.08, blinkAmt), 1.0);
    const result = prev ? prev.result.copy(lidBone.scale) : lidBone.scale.clone();
    boneScaleOverlayStates.set(lidBone, { base, result });
  } else {
    restoreScaleOverlay(lidBone);
  }
}

const gltfLoader = new GLTFLoader();
const gltfCache = new Map<AnimalId, Promise<GLTF>>();
const accCache = new Map<string, Promise<GLTF>>();

export function loadAccessoryGltf(accId: Exclude<AccessoryId, 'none'>): Promise<GLTF> {
  const existing = accCache.get(accId);
  if (existing) return existing;
  const promise = new Promise<GLTF>((resolve, reject) => {
    gltfLoader.load(`./assets/models/acc-${accId}.glb`, resolve, undefined, reject);
  });
  accCache.set(accId, promise);
  return promise;
}

function loadAnimalGltf(animalId: AnimalId): Promise<GLTF> {
  const existing = gltfCache.get(animalId);
  if (existing) return existing;

  const url = `./assets/models/animal-${animalId}.glb`;
  const promise = new Promise<GLTF>((resolve, reject) => {
    gltfLoader.load(url, resolve, undefined, reject);
  });
  gltfCache.set(animalId, promise);
  return promise;
}

let sharedPlushNormalTex: THREE.CanvasTexture | null = null;
function getPlushFurNormalMap(): THREE.CanvasTexture {
  if (sharedPlushNormalTex) return sharedPlushNormalTex;
  const size = 256;
  const heights = new Float32Array(size * size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < heights.length; i++) {
    heights[i] = rand();
  }
  // Smooth micro-tuft blur with seamless wrap
  const smooth = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      smooth[y * size + x] =
        (heights[y * size + x] * 4 +
          heights[y * size + xm] +
          heights[y * size + xp] +
          heights[ym * size + x] +
          heights[yp * size + x]) /
        8;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (smooth[y * size + xp] - smooth[y * size + xm]) * strength;
      const dy = (smooth[yp * size + x] - smooth[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const off = (y * size + x) * 4;
      img.data[off] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      img.data[off + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      img.data[off + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      img.data[off + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  sharedPlushNormalTex = tex;
  return tex;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
export function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(30, 14, 38, 0.58)');
  grad.addColorStop(0.55, 'rgba(30, 14, 38, 0.24)');
  grad.addColorStop(1, 'rgba(30, 14, 38, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedShadowTex = new THREE.CanvasTexture(canvas);
  return sharedShadowTex;
}

export function createStarGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  const points = 5;
  const outerR = 0.14;
  const innerR = 0.062;
  for (let i = 0; i < points * 2; i++) {
    const ang = (i * Math.PI) / points + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export function createHeartGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.1);
  s.bezierCurveTo(-0.18, 0.02, -0.16, 0.19, 0, 0.08);
  s.bezierCurveTo(0.16, 0.19, 0.18, 0.02, 0, -0.1);
  return new THREE.ShapeGeometry(s);
}

interface ComicParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  age: number;
  life: number;
  spin: number;
}

const MOOD_TO_CLIP: Record<AnimalMood, string> = {
  idle: 'idle',
  happy: 'happy',
  cheer: 'cheer',
  warn: 'warn',
  panic: 'panic',
  cast: 'cast',
  sad: 'sad',
};

export function buildAnimal(animalId: AnimalId): AnimalRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  const fxGroup = new THREE.Group();
  root.add(body);
  root.add(head);
  root.add(fxGroup);

  // Local objects we own and dispose cleanly (never dispose cached GLTF buffers!)
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // Soft ground contact shadow disc seated directly on velvet cushion
  const shadowGeo = new THREE.CircleGeometry(0.82, 32);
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

  // Glowing golden aura ring at feet for cheer / cast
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

  // Glossy smooth 3D water teardrop sweat drop (LatheGeometry, upright with rounded bulb bottom!)
  const dropPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14; // 0 = bottom bulb, 1 = top tip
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
  sweatDrop.position.set(0.62, 0.34, 0.16);
  sweatDrop.visible = false;
  head.position.set(0, 1.5, 0.2);
  head.add(sweatDrop);

  // 3D floating comic emotion particles (hearts & crisp 5-point stars!)
  const heartGeo = createHeartGeometry();
  const starGeo = createStarGeometry();
  ownedGeos.push(heartGeo, starGeo);
  const comicParticles: ComicParticle[] = [];
  let comicCooldown = 0.3;

  const spawnComicFx = (kind: 'heart' | 'star' | 'sparkle') => {
    const color =
      kind === 'heart'
        ? '#ff5ca8'
        : kind === 'star'
          ? '#ffd942'
          : '#8df5ff';
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(kind === 'heart' ? heartGeo : starGeo, mat);
    mesh.position.set((Math.random() - 0.5) * 1.15, 1.65 + Math.random() * 0.45, 0.45);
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

  // GLTF skeletal rig runtime state
  let disposed = false;
  let modelRoot: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  let activeClipName = '';
  let activeAction: THREE.AnimationAction | null = null;
  let oneShotTimer = 0;

  let headBone: THREE.Object3D | null = null;
  let eyeL: THREE.Object3D | null = null;
  let eyeR: THREE.Object3D | null = null;
  let lidL: THREE.Object3D | null = null;
  let lidR: THREE.Object3D | null = null;
  let happyL: THREE.Object3D | null = null;
  let happyR: THREE.Object3D | null = null;
  let tailBone: THREE.Object3D | null = null;
  let earL: THREE.Object3D | null = null;
  let earR: THREE.Object3D | null = null;
  let propTopBone: THREE.Object3D | null = null;
  let hatSocketBone: THREE.Object3D | null = null;
  let glassesSocketBone: THREE.Object3D | null = null;
  let desiredAccessory: AccessoryId = 'none';
  let mountedAccessoryObj: THREE.Object3D | null = null;
  let mountedAccessoryParent: THREE.Object3D | null = null;
  let accLoadToken = 0;
  let feverActive = false;

  const applyMountedAccessory = (accId: AccessoryId) => {
    desiredAccessory = accId;
    accLoadToken++;
    const myToken = accLoadToken;

    if (mountedAccessoryObj && mountedAccessoryParent) {
      mountedAccessoryParent.remove(mountedAccessoryObj);
      mountedAccessoryObj = null;
      mountedAccessoryParent = null;
    }

    const hideTop = accId === 'santa_hat' || accId === 'wizard_hat';
    if (propTopBone) {
      propTopBone.scale.setScalar(hideTop ? 0.001 : 1.0);
    }

    if (accId === 'none') return;
    const socket = accId === 'sunglasses' ? glassesSocketBone : hatSocketBone;
    if (!socket) return;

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
              if ('envMapIntensity' in mm) (mm as THREE.MeshStandardMaterial).envMapIntensity = 0.35;
            }
          }
        });
        // All 9 animal GLBs export hat_socket & glasses_socket with identity rotation (+Y up, +Z front)
        clone.rotation.set(0, 0, 0);
        clone.position.set(0, 0, 0);
        socket.add(clone);
        mountedAccessoryObj = clone;
        mountedAccessoryParent = socket;
      })
      .catch((err) => {
        console.error(`Failed to load accessory GLB (${accId}):`, err);
      });
  };

  const findBone = (obj: THREE.Object3D, targetName: string): THREE.Object3D | null => {
    let found: THREE.Object3D | null = null;
    obj.traverse((child) => {
      if (found) return;
      if (child.name === targetName) {
        found = child;
      }
    });
    return found;
  };

  const playClip = (name: string, fadeSec = 0.22, once = false) => {
    const next = actions.get(name);
    if (!next) return;
    if (!once && activeClipName === name && activeAction === next) return;

    next.reset();
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = false;
      oneShotTimer = next.getClip().duration;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      oneShotTimer = 0;
    }

    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);

    if (activeAction && activeAction !== next) {
      next.crossFadeFrom(activeAction, fadeSec, true);
    }
    next.play();
    activeAction = next;
    activeClipName = name;
  };

  loadAnimalGltf(animalId)
    .then((gltf) => {
      if (disposed) return;

      const cloned = SkeletonUtils.clone(gltf.scene);
      modelRoot = cloned;

      // Ensure crisp LDR shading & prevent skinned-mesh frustum popping
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.frustumCulled = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            m.toneMapped = true;
            if ('envMapIntensity' in m) {
              const std = m as THREE.MeshStandardMaterial;
              const isTripoCat = m.name.startsWith('cat_tripo') || m.name.startsWith('cat_expr');
              std.envMapIntensity = isTripoCat ? 0.30 : 0.24;
              if (isTripoCat && 'sheen' in std) {
                // Blender 5.3 exports KHR_materials_sheen at full [1,1,1] ignoring Sheen Weight — clamp cleanly here!
                const phys = std as THREE.MeshPhysicalMaterial;
                phys.sheen = m.name === 'cat_expr_line' ? 0.0 : 0.16;
                phys.sheenRoughness = 0.58;
                std.needsUpdate = true;
              } else if (!std.normalMap && std.roughness >= 0.72 && std.metalness < 0.1) {
                // Preserve baked 3D normal maps; apply procedural velvet normal only to matte procedural fur!
                std.normalMap = getPlushFurNormalMap();
                std.normalScale.set(0.24, 0.24);
                if ('sheen' in std) {
                  const phys = std as THREE.MeshPhysicalMaterial;
                  phys.sheen = Math.max(phys.sheen, 0.9);
                  phys.sheenRoughness = 0.62;
                }
                std.needsUpdate = true;
              }
            }
          }
        }
      });

      // Seat figurine cleanly on velvet cushion with subtle 3/4 charm facing center cannon!
      cloned.position.set(0, 0.08, 0);
      cloned.scale.setScalar(1.04);
      cloned.rotation.y = 0.16;
      body.add(cloned);

      mixer = new THREE.AnimationMixer(cloned);
      for (const clip of gltf.animations) {
        actions.set(clip.name, mixer.clipAction(clip));
      }

      headBone = findBone(cloned, 'head');
      eyeL = findBone(cloned, 'eye_L');
      eyeR = findBone(cloned, 'eye_R');
      lidL = findBone(cloned, 'lid_L');
      lidR = findBone(cloned, 'lid_R');
      happyL = findBone(cloned, 'happy_L');
      happyR = findBone(cloned, 'happy_R');
      tailBone = findBone(cloned, 'tail_1');
      earL = findBone(cloned, 'ear_L');
      earR = findBone(cloned, 'ear_R');
      propTopBone = findBone(cloned, 'prop_top');
      hatSocketBone = findBone(cloned, 'hat_socket') ?? headBone;
      glassesSocketBone = findBone(cloned, 'glasses_socket') ?? headBone;

      if (desiredAccessory !== 'none') {
        applyMountedAccessory(desiredAccessory);
      }

      playClip('idle', 0.05, false);
    })
    .catch((err) => {
      console.error(`Failed to load 3D animal GLB (${animalId}):`, err);
    });

  // Live choreography, expressions & procedural blink/aim overlays
  let isTitleMode = true;
  let celebrateTimer = 0;
  let celebrateClip: 'happy' | 'wink' | 'cheer' | 'dance' = 'happy';
  let celebrateToggle = 0;

  type PersonalityClip = 'idle' | 'wave' | 'wink' | 'think' | 'look' | 'yawn' | 'dance' | 'focus';
  let idleSubClip: PersonalityClip = 'idle';
  let idleTimer = 2.6;
  let lastPersonalityClip = '';
  let lastMood: AnimalMood = 'idle';

  let prevAimAngle = Math.PI / 2;
  let aimMovingDuration = 0;
  let aimQuietTimer = 0;
  let timeSinceAction = 0;
  let petIdx = 0;
  let swapToggle = 0;

  let aimYaw = 0;
  let aimTilt = 0;
  const tmpHeadWorld = new THREE.Vector3();

  let blinkTimer = 1.8 + Math.random() * 2.0;
  let blinkAge = -1;
  let pendingDoubleBlink = false;

  const damp = (cur: number, target: number, speed: number, dt: number) =>
    cur + (target - cur) * Math.min(1, 1 - Math.exp(-speed * dt));

  const pickPersonalityClip = (): 'wave' | 'wink' | 'think' | 'dance' | 'look' => {
    const pool: Array<'wave' | 'wink' | 'think' | 'dance' | 'look'> = isTitleMode
      ? ['wave', 'wink', 'think', 'dance', 'look']
      : ['wink', 'think', 'wave', 'look'];
    const candidates = pool.filter((c) => c !== lastPersonalityClip);
    const next = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    lastPersonalityClip = next;
    return next;
  };

  const personalityDuration = (clip: PersonalityClip): number => {
    switch (clip) {
      case 'wink': return 1.6;
      case 'dance': return 1.9;
      case 'wave': return 2.4;
      case 'think': return 2.4;
      case 'look': return 2.6;
      case 'yawn': return 2.6;
      default: return isTitleMode ? 1.6 + Math.random() * 0.9 : 2.3 + Math.random() * 1.2;
    }
  };

  const NO_BLINK_CLIPS = new Set([
    'happy', 'cheer', 'dance', 'wink', 'yawn', 'shock', 'panic', 'warn', 'sad',
  ]);

  const update = (dt: number, elapsed: number, aimAngle: number, mood: AnimalMood) => {
    // 0. Track aim velocity & idle duration for reactive focus / yawn behaviors
    const aimVel = Math.abs(aimAngle - prevAimAngle) / Math.max(dt, 0.001);
    prevAimAngle = aimAngle;
    const isUrgentMood = mood === 'panic' || mood === 'warn' || mood === 'sad' || mood === 'cast';
    if (!isTitleMode && !isUrgentMood) {
      if (aimVel > 0.35) {
        timeSinceAction = 0;
        aimMovingDuration += dt;
        aimQuietTimer = 1.15;
      } else {
        aimQuietTimer = Math.max(0, aimQuietTimer - dt);
        if (aimQuietTimer <= 0) {
          aimMovingDuration = 0;
        }
      }
    } else {
      aimMovingDuration = 0;
      aimQuietTimer = 0;
    }
    timeSinceAction += dt;

    // 1. Choose target animation clip
    if (oneShotTimer > 0) {
      oneShotTimer -= dt;
      if (oneShotTimer <= 0) {
        const target = isUrgentMood
          ? MOOD_TO_CLIP[mood]
          : (mood === 'happy' || mood === 'cheer') && celebrateTimer > 0
            ? celebrateClip
            : 'idle';
        idleSubClip = target === 'idle' ? 'idle' : idleSubClip;
        if (target === 'idle') idleTimer = personalityDuration('idle');
        playClip(target, 0.22, false);
      }
    } else if (isUrgentMood) {
      celebrateTimer = 0;
      const target = MOOD_TO_CLIP[mood];
      if (activeClipName !== target) {
        playClip(target, 0.18, false);
      }
    } else if (feverActive) {
      // Fever Time! Character dances joyfully nonstop!
      const target = Math.floor(elapsed / 2.2) % 2 === 0 ? 'dance' : 'cheer';
      if (activeClipName !== target) {
        playClip(target, 0.2, false);
      }
    } else if ((mood === 'happy' || mood === 'cheer') && celebrateTimer > 0) {
      celebrateTimer -= dt;
      if (activeClipName !== celebrateClip) {
        playClip(celebrateClip, 0.18, false);
      }
    } else {
      // Calm / post-celebration interactive state
      const shouldFocus = !isTitleMode && aimMovingDuration >= 0.32 && aimQuietTimer > 0;
      if (shouldFocus) {
        if (idleSubClip !== 'focus') {
          idleSubClip = 'focus';
          playClip('focus', 0.2, false);
        }
      } else if (!isTitleMode && timeSinceAction >= 7.5 && idleSubClip !== 'yawn') {
        idleSubClip = 'yawn';
        idleTimer = personalityDuration('yawn');
        playClip('yawn', 0.28, false);
      } else if (lastMood !== mood && (isUrgentMood === false && (lastMood === 'panic' || lastMood === 'warn' || lastMood === 'cast' || lastMood === 'sad'))) {
        idleSubClip = 'idle';
        idleTimer = personalityDuration('idle');
        playClip('idle', 0.28, false);
      } else if (idleSubClip === 'focus') {
        idleSubClip = 'idle';
        idleTimer = personalityDuration('idle');
        playClip('idle', 0.26, false);
      } else {
        idleTimer -= dt;
        if (idleTimer <= 0) {
          if (idleSubClip === 'yawn') {
            timeSinceAction = 2.0;
            idleSubClip = 'idle';
            idleTimer = personalityDuration('idle');
          } else if (idleSubClip === 'idle') {
            idleSubClip = pickPersonalityClip();
            idleTimer = personalityDuration(idleSubClip);
          } else {
            idleSubClip = 'idle';
            idleTimer = personalityDuration('idle');
          }
          playClip(idleSubClip, 0.28, false);
        } else if (activeClipName !== idleSubClip) {
          playClip(idleSubClip, 0.26, false);
        }
      }
    }
    lastMood = mood;

    // 2. Restore any previous procedural overlays, then advance 60fps skeletal mixer!
    restoreBoneOverlay(headBone);
    restoreBoneOverlay(lidL);
    restoreBoneOverlay(lidR);
    restoreScaleOverlay(lidL);
    restoreScaleOverlay(lidR);
    if (mixer) {
      mixer.update(dt);
    }

    // Keep prop_top hidden while wearing full hat (after mixer updates bone scales!)
    if (propTopBone && (desiredAccessory === 'santa_hat' || desiredAccessory === 'wizard_hat')) {
      propTopBone.scale.setScalar(0.001);
    }

    // 3. Layer live aim-tracking head rotation ON TOP of animation mixer
    const lookDelta = aimAngle - Math.PI / 2;
    const clampedLook = Math.max(-1, Math.min(1, -lookDelta * 1.1));
    const allowAimTrack =
      activeClipName === 'idle' || activeClipName === 'focus' || activeClipName === 'happy';
    const trackScale = activeClipName === 'focus' ? 0.28 : 0.2;
    aimYaw = damp(aimYaw, allowAimTrack ? clampedLook * trackScale : 0, 8, dt);
    aimTilt = damp(aimTilt, allowAimTrack ? clampedLook * 0.06 : 0, 8, dt);

    if (headBone) {
      applyHeadAimOverlay(headBone, aimYaw, aimTilt);
      headBone.updateMatrixWorld(true);
      headBone.getWorldPosition(tmpHeadWorld);
      root.worldToLocal(tmpHeadWorld);
      head.position.copy(tmpHeadWorld);
    }

    // 4. Organic procedural blinking layered cleanly onto eyelid bones
    const usesConformalLids = eyeL === null && lidL !== null;
    const skipBlink =
      NO_BLINK_CLIPS.has(activeClipName) ||
      (!usesConformalLids && eyeL !== null && eyeL.scale.x < 0.25) ||
      (!usesConformalLids && eyeR !== null && eyeR.scale.x < 0.25) ||
      (usesConformalLids && lidL !== null && lidL.scale.x > 0.25) ||
      (happyL !== null && happyL.scale.x > 0.25) ||
      (happyR !== null && happyR.scale.x > 0.25);

    let blinkAmt = 0;
    if (skipBlink) {
      blinkAge = -1;
      blinkTimer = 1.6 + Math.random() * 1.6;
    } else if (blinkAge >= 0) {
      blinkAge += dt;
      const closeDur = 0.08;
      const holdDur = 0.03;
      const openDur = 0.13;
      if (blinkAge < closeDur) {
        blinkAmt = blinkAge / closeDur;
      } else if (blinkAge < closeDur + holdDur) {
        blinkAmt = 1.0;
      } else if (blinkAge < closeDur + holdDur + openDur) {
        blinkAmt = 1.0 - (blinkAge - closeDur - holdDur) / openDur;
      } else {
        blinkAge = -1;
        blinkAmt = 0;
        if (pendingDoubleBlink) {
          pendingDoubleBlink = false;
          blinkTimer = 0.16;
        } else {
          blinkTimer = 2.4 + Math.random() * 2.2;
        }
      }
    } else {
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkAge = 0;
        pendingDoubleBlink = Math.random() < 0.25;
      }
    }

    if (!skipBlink) {
      if (usesConformalLids) {
        if (lidL) applyScaleBlinkOverlay(lidL, blinkAmt);
        if (lidR) applyScaleBlinkOverlay(lidR, blinkAmt);
      } else {
        if (lidL) applyLidBlinkOverlay(lidL, blinkAmt);
        if (lidR) applyLidBlinkOverlay(lidR, blinkAmt);
      }
    }

    // 5. Emotion particles & aura ring
    let targetAura = 0;
    if (activeClipName === 'happy' || activeClipName === 'wink') {
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx('heart');
        comicCooldown = activeClipName === 'wink' ? 0.9 : 0.62;
      }
    } else if (activeClipName === 'cheer' || activeClipName === 'dance' || feverActive) {
      targetAura = feverActive ? 0.95 : 0.65;
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx(Math.random() < 0.45 ? 'heart' : Math.random() < 0.7 ? 'star' : 'sparkle');
        comicCooldown = feverActive ? 0.2 : 0.34;
      }
    } else if (mood === 'cast') {
      targetAura = 0.95;
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx('star');
        comicCooldown = 0.24;
      }
    } else if (activeClipName === 'wave' || activeClipName === 'think') {
      comicCooldown -= dt;
      if (comicCooldown <= 0) {
        spawnComicFx('sparkle');
        comicCooldown = activeClipName === 'think' ? 1.5 : 1.2;
      }
    }

    sweatDrop.visible = mood === 'panic' || mood === 'warn' || activeClipName === 'shock';
    if (sweatDrop.visible) {
      sweatDrop.scale.setScalar(mood === 'panic' || activeClipName === 'shock' ? 1.0 : 0.85);
      const dropOffset = (elapsed * (mood === 'panic' || activeClipName === 'shock' ? 1.15 : 0.7)) % 0.22;
      sweatDrop.position.y = 0.26 - dropOffset;
    }

    auraMat.opacity += (targetAura - auraMat.opacity) * Math.min(1, dt * 7);
    const auraScale = 1 + Math.sin(elapsed * 7) * 0.12;
    auraRing.scale.set(auraScale, auraScale, 1);

    const hopFactor = activeClipName === 'cheer' || activeClipName === 'dance' || activeClipName === 'shock' ? 0.86 : 1.0;
    shadow.scale.setScalar(hopFactor);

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
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 1 - t * t);
    }
  };

  const onMoodEvent = (newMood: AnimalMood) => {
    timeSinceAction = 0;
    if (newMood === 'happy') {
      celebrateTimer = 2.3;
      celebrateClip = celebrateToggle++ % 2 === 0 ? 'happy' : 'wink';
    } else if (newMood === 'cheer') {
      celebrateTimer = 2.9;
      celebrateClip = celebrateToggle++ % 2 === 0 ? 'dance' : 'cheer';
    }
  };

  const triggerShootBounce = () => {
    timeSinceAction = 0;
    aimMovingDuration = 0;
    playClip('shoot', 0.08, true);
  };

  const triggerSwapReaction = () => {
    timeSinceAction = 0;
    const clip = swapToggle++ % 2 === 0 ? 'swap' : 'wink';
    playClip(clip, 0.1, true);
    spawnComicFx('sparkle');
  };

  const triggerCeilingDropReaction = () => {
    timeSinceAction = 0;
    playClip('shock', 0.06, true);
  };

  const triggerSkillReadyReaction = () => {
    timeSinceAction = 0;
    playClip('dance', 0.14, true);
    spawnComicFx('star');
    spawnComicFx('star');
    spawnComicFx('star');
  };

  const triggerPetReaction = () => {
    timeSinceAction = 0;
    const reactions: Array<'wink' | 'dance' | 'wave' | 'happy'> = ['wink', 'dance', 'wave', 'happy'];
    const clip = reactions[petIdx++ % reactions.length];
    playClip(clip, 0.12, true);
    spawnComicFx('heart');
    spawnComicFx('heart');
    spawnComicFx('heart');
  };

  const setTitleMode = (isTitle: boolean) => {
    isTitleMode = isTitle;
    if (isTitle) {
      timeSinceAction = 0;
      aimMovingDuration = 0;
    }
  };

  const dispose = () => {
    disposed = true;
    if (mixer) {
      mixer.stopAllAction();
      if (modelRoot) mixer.uncacheRoot(modelRoot);
    }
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
    tail: tailBone,
    leftEar: earL,
    rightEar: earR,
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
    setAccessory: applyMountedAccessory,
    setFeverMode: (active: boolean) => {
      feverActive = active;
    },
    dispose,
  };
}
