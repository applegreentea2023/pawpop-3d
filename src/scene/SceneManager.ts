import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DANGER_LINE_Y,
  LAUNCHER_X,
  LAUNCHER_Y,
  LEFT_WALL,
  RIGHT_WALL,
  getCeilingY,
  hexToWorld,
} from '../game/hexGrid';
import type {
  AccessoryId,
  AimPreview,
  AnimalId,
  AnimalMood,
  BossDamageEvent,
  CellBubble,
  ChainBreakEvent,
  DropEvent,
  IceCrackEvent,
  LevelConfig,
  PopEvent,
  PortalWarpEvent,
  ProjectileState,
  QueueBubble,
  SpecialTriggerEvent,
} from '../game/types';
import { buildAnimal, type AnimalRig } from './AnimalBuilder';
import { BubbleRenderer } from './BubbleRenderer';
import { VfxSystem } from './VfxSystem';

export const NEXT_PEDESTAL_WORLD = new THREE.Vector3(2.45, -5.55, 0.25);

export function computeCameraFraming(aspect: number, fovDeg = 38): { cameraZ: number; centerY: number } {
  const safeAspect = Math.max(0.25, aspect);
  const vFovRad = (fovDeg * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const isPortrait = safeAspect < 0.85;
  const worldW = isPortrait ? 11.35 : 14.0;
  const worldH = isPortrait ? 19.6 : 18.2;
  const centerY = isPortrait ? 1.55 : 0.75;
  const neededZHeight = worldH / (2 * tanHalfV);
  const neededZWidth = worldW / (2 * tanHalfV * safeAspect);
  return {
    cameraZ: Math.max(neededZHeight, neededZWidth),
    centerY,
  };
}

export class SceneManager {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycastCamera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;

  private ambientLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  private skyPlane: THREE.Mesh;
  private bgTextureCache = new Map<AnimalId, THREE.Texture>();
  private bgLoader = new THREE.TextureLoader();
  private backplateMat: THREE.MeshBasicMaterial;
  private cushionMesh: THREE.Mesh;
  private propsGroup = new THREE.Group();
  private frameGroup = new THREE.Group();
  private ceilingGroup = new THREE.Group();
  private ceilingBeamMat: THREE.MeshStandardMaterial;
  private ceilingWarnGems: THREE.MeshStandardMaterial[] = [];
  private ceilingWarnLevel: 0 | 1 | 2 = 0;
  private ceilingDustTimer = 0;
  private dangerLine: THREE.Mesh;
  private cannonPivot = new THREE.Group();
  private currentHolder = new THREE.Group();
  private nextHolder = new THREE.Group();
  private animalAnchor = new THREE.Group();
  private animalRig: AnimalRig | null = null;
  private currentAnimalId: AnimalId | null = null;
  private currentLevel: LevelConfig | null = null;

  public bubbles: BubbleRenderer;
  public vfx: VfxSystem;

  private raycaster = new THREE.Raycaster();
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  private targetCeilingY = getCeilingY(0);
  private currentCeilingY = getCeilingY(0);
  private currentCeilingSteps = 0;

  private aimAngle = Math.PI / 2;
  private lastAimPreview: AimPreview | null = null;
  private lastAimVisible = false;
  private mood: AnimalMood = 'idle';
  private recoil = 0;
  private inDanger = false;

  private parallaxTarget = new THREE.Vector2(0, 0);
  private parallaxCurrent = new THREE.Vector2(0, 0);
  private shakeStrength = 0;
  private hitStopTimer = 0;
  private baseCameraZ = 21.5;
  private cameraCenterY = 0.75;
  private entryZoomProgress = 1;
  private lastClientW = 0;
  private lastClientH = 0;
  private lastPixelRatio = 0;
  private resizeObserver: ResizeObserver | null = null;
  private elapsed = 0;

  private ambientProps: Array<{ mesh: THREE.Object3D; baseY: number; baseX: number; speed: number; phase: number; spin: number }> = [];
  private isTitleShowcase = true;
  private feverActive = false;
  private currentAccessory: AccessoryId = 'none';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;

    this.scene = new THREE.Scene();

    // Subtle candy studio environment reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(0, 0.25, this.baseCameraZ);

    // Post-processing with 4x hardware MSAA HalfFloatType HDR render target for razor-smooth edges & banding-free Bloom
    const initW = Math.max(1, canvas.clientWidth || window.innerWidth);
    const initH = Math.max(1, canvas.clientHeight || window.innerHeight);
    try {
      const hdrRT = new THREE.WebGLRenderTarget(
        Math.max(1, Math.round(initW * pr)),
        Math.max(1, Math.round(initH * pr)),
        { type: THREE.HalfFloatType, samples: 4 }
      );
      this.composer = new EffectComposer(this.renderer, hdrRT);
      this.composer.setPixelRatio(pr);
    } catch {
      try {
        const hdrRT = new THREE.WebGLRenderTarget(
          Math.max(1, Math.round(initW * pr)),
          Math.max(1, Math.round(initH * pr)),
          { type: THREE.HalfFloatType }
        );
        this.composer = new EffectComposer(this.renderer, hdrRT);
        this.composer.setPixelRatio(pr);
      } catch {
        this.composer = new EffectComposer(this.renderer);
      }
    }
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.4, 0.48, 1.18);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Three-point sculptural 3D studio lighting (side-top key + subtle fill + true rear rim!)
    this.ambientLight = new THREE.HemisphereLight('#fff8f0', '#3d284d', 0.40);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight('#fff6eb', 1.12);
    this.keyLight.position.set(7.5, 11.5, 8.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#ffd4ea', 0.62);
    this.rimLight.position.set(-7.5, 5.5, -4.5);
    this.scene.add(this.rimLight);

    // Illustrated storybook backdrop plane (auto cover-scaled in resize!)
    this.skyPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: '#ffe6ea', depthWrite: false, toneMapped: true })
    );
    this.skyPlane.position.z = -11.5;
    this.scene.add(this.skyPlane);

    this.scene.add(this.propsGroup);

    // Board Frame (2.5D rounded pillars + frosted jewel-tinted glass window + descending ceiling)
    this.backplateMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const backplate = new THREE.Mesh(
      new THREE.PlaneGeometry(10.1, 15.8),
      this.backplateMat
    );
    backplate.position.set(0, 0.85, -0.68);
    this.frameGroup.add(backplate);

    const pillarMat = new THREE.MeshStandardMaterial({ color: '#fff3ea', roughness: 0.34, metalness: 0.06, envMapIntensity: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: '#ff8fab', roughness: 0.28, envMapIntensity: 0.3 });
    const goldTrimMat = new THREE.MeshStandardMaterial({ color: '#ffd966', roughness: 0.24, metalness: 0.62, envMapIntensity: 0.75 });
    const pillarGeo = new THREE.CapsuleGeometry(0.34, 15.2, 20, 40);

    for (const side of [-1, 1]) {
      const px = side < 0 ? LEFT_WALL - 0.36 : RIGHT_WALL + 0.36;
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(px, 0.85, -0.05);
      pillar.name = `pillar_${side}`;
      this.frameGroup.add(pillar);

      // Decorative pastel-gold metallic collar rings
      for (const ry of [7.4, 0.85, -5.6]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 18, 44), goldTrimMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(px, ry, -0.05);
        this.frameGroup.add(ring);
      }

      // Cute top/bottom glossy caps
      const topCap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), accentMat);
      topCap.position.set(px, 8.3, 0);
      topCap.name = `accent_${side}`;
      const botCap = topCap.clone();
      botCap.position.set(px, -6.5, 0);
      this.frameGroup.add(topCap, botCap);

      // Smooth rounded glowing inner rail strip
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 14.6, 18),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.36 })
      );
      rail.position.set(side < 0 ? LEFT_WALL : RIGHT_WALL, 0.85, 0.1);
      this.frameGroup.add(rail);
    }

    // Bottom cute stage bar
    const floorBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 10.6, 16, 36), pillarMat);
    floorBar.rotation.z = Math.PI / 2;
    floorBar.position.set(0, -6.5, -0.1);
    floorBar.name = 'floorBar';
    this.frameGroup.add(floorBar);

    // Smooth rounded descending ceiling beam with metallic caps & 3 warning gems
    this.ceilingBeamMat = new THREE.MeshStandardMaterial({
      color: '#ffb5c8',
      roughness: 0.3,
      metalness: 0.08,
      envMapIntensity: 0.28,
    });
    const ceilingBeam = new THREE.Mesh(
      new RoundedBoxGeometry(10.65, 0.66, 1.08, 6, 0.16),
      this.ceilingBeamMat
    );
    this.ceilingGroup.add(ceilingBeam);

    const ceilTrimStrip = new THREE.Mesh(
      new RoundedBoxGeometry(10.2, 0.11, 1.14, 4, 0.05),
      goldTrimMat
    );
    ceilTrimStrip.position.set(0, 0.24, 0);
    this.ceilingGroup.add(ceilTrimStrip);

    for (const sx of [-5.28, 5.28]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 28), goldTrimMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(sx, 0, 0);
      this.ceilingGroup.add(cap);
    }

    this.ceilingWarnGems = [];
    const gemGeo = new THREE.SphereGeometry(0.13, 20, 16);
    for (const gx of [-3.4, 0, 3.4]) {
      const gemMat = new THREE.MeshStandardMaterial({
        color: '#fff6e6',
        emissive: new THREE.Color('#fff6e6'),
        emissiveIntensity: 0.15,
        roughness: 0.16,
        metalness: 0.15,
      });
      const gem = new THREE.Mesh(gemGeo, gemMat);
      gem.position.set(gx, -0.02, 0.56);
      this.ceilingGroup.add(gem);
      this.ceilingWarnGems.push(gemMat);
    }

    this.ceilingGroup.position.set(0, getCeilingY(0) + 0.33, 0);
    this.frameGroup.add(this.ceilingGroup);

    // Smooth cylindrical danger warning line
    this.dangerLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 9.9, 16),
      new THREE.MeshBasicMaterial({ color: '#ff5277', transparent: true, opacity: 0.45 })
    );
    this.dangerLine.rotation.z = Math.PI / 2;
    this.dangerLine.position.set(0, DANGER_LINE_Y, 0.35);
    this.frameGroup.add(this.dangerLine);

    this.scene.add(this.frameGroup);

    // Deluxe Pearlescent 3D Cannon Launcher
    this.cannonPivot.position.set(LAUNCHER_X, LAUNCHER_Y, 0.12);
    const cannonBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.9, 0.46, 48),
      new THREE.MeshPhysicalMaterial({ color: '#fff8f5', roughness: 0.24, clearcoat: 0.65, envMapIntensity: 0.3 })
    );
    cannonBase.rotation.x = Math.PI / 2;
    cannonBase.position.z = -0.25;
    this.cannonPivot.add(cannonBase);

    const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.055, 18, 48), goldTrimMat);
    baseRim.position.z = -0.02;
    this.cannonPivot.add(baseRim);

    const barrelMat = new THREE.MeshPhysicalMaterial({ color: '#ff8fab', roughness: 0.2, clearcoat: 0.7, envMapIntensity: 0.3 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.56, 1.12, 40), barrelMat);
    barrel.position.set(0, 0.72, -0.12);
    barrel.name = 'cannonBarrel';
    this.cannonPivot.add(barrel);

    const muzzleCollar = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.055, 18, 40), goldTrimMat);
    muzzleCollar.rotation.x = Math.PI / 2;
    muzzleCollar.position.set(0, 1.02, -0.12);
    this.cannonPivot.add(muzzleCollar);

    const muzzleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.08, 18, 40),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.2, envMapIntensity: 0.3 })
    );
    muzzleRing.rotation.x = Math.PI / 2;
    muzzleRing.position.set(0, 1.24, -0.12);
    this.cannonPivot.add(muzzleRing);

    const aimChevron = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.24, 4),
      new THREE.MeshBasicMaterial({ color: '#fff3a0' })
    );
    aimChevron.position.set(0, 0.88, 0.44);
    this.cannonPivot.add(aimChevron);

    this.currentHolder.position.set(0, 0, 0.2);
    this.cannonPivot.add(this.currentHolder);
    this.scene.add(this.cannonPivot);

    // Next Bubble Pedestal (clickable to swap!)
    const nextPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.68, 0.36, 40),
      new THREE.MeshPhysicalMaterial({ color: '#fffaf8', roughness: 0.24, clearcoat: 0.6, envMapIntensity: 0.3 })
    );
    nextPedestal.position.set(NEXT_PEDESTAL_WORLD.x, NEXT_PEDESTAL_WORLD.y - 0.55, NEXT_PEDESTAL_WORLD.z);
    this.scene.add(nextPedestal);
    const nextRim = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.045, 16, 40), goldTrimMat);
    nextRim.rotation.x = Math.PI / 2;
    nextRim.position.set(NEXT_PEDESTAL_WORLD.x, NEXT_PEDESTAL_WORLD.y - 0.38, NEXT_PEDESTAL_WORLD.z);
    this.scene.add(nextRim);
    this.nextHolder.position.copy(NEXT_PEDESTAL_WORLD);
    this.scene.add(this.nextHolder);

    // Velvet Animal Cushion Pedestal with stitched golden piping rim
    this.cushionMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.06, 0.32, 48),
      new THREE.MeshPhysicalMaterial({
        color: '#ff9eb8',
        roughness: 0.72,
        sheen: 0.75,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color('#fff0f6'),
        envMapIntensity: 0.22,
      })
    );
    this.cushionMesh.position.set(0, -0.05, 0);
    const cushionRim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.052, 18, 48), goldTrimMat);
    cushionRim.rotation.x = Math.PI / 2;
    cushionRim.position.set(0, 0.09, 0);
    this.animalAnchor.position.set(-2.95, -5.65, 0.45);
    const animalFill = new THREE.PointLight('#fff6ee', 0.18, 6.5, 1.5);
    animalFill.position.set(1.8, 2.2, 2.2);
    this.animalAnchor.add(this.cushionMesh, cushionRim, animalFill);
    this.scene.add(this.animalAnchor);

    // VFX & Bubbles
    this.vfx = new VfxSystem();
    this.bubbles = new BubbleRenderer((x, y, c) => this.vfx.spawnBounceSpark(x, y, c));
    this.scene.add(this.bubbles.aimGroup);
    this.scene.add(this.bubbles.gridGroup);
    this.scene.add(this.bubbles.projGroup);
    this.scene.add(this.bubbles.fallingGroup);
    this.scene.add(this.vfx.group);

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    }
  }

  public setTitleShowcase(isTitle: boolean): void {
    this.isTitleShowcase = isTitle;
    this.animalRig?.setTitleMode(isTitle);
  }

  public resetBoardVisuals(): void {
    this.bubbles.clearAll();
  }

  public applyLevelTheme(level: LevelConfig): void {
    this.resetBoardVisuals();
    this.currentLevel = level;
    const theme = level.theme;

    // Apply instant smooth gradient fallback while illustrated backdrop loads
    const skyMat = this.skyPlane.material as THREE.MeshBasicMaterial;
    const isSnakeVariant = level.animalId === 'snake';
    const bgTint = isSnakeVariant ? '#9ef5de' : '#ffffff';
    const cachedBg = this.bgTextureCache.get(level.animalId);
    if (cachedBg) {
      skyMat.map = cachedBg;
      skyMat.color.set(bgTint);
      skyMat.needsUpdate = true;
      this.fitBackdropCover();
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, theme.skyTop);
      grad.addColorStop(0.55, theme.skyMid);
      grad.addColorStop(1, theme.skyBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 4, 512);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      skyMat.map = tex;
      skyMat.color.set('#ffffff');
      skyMat.needsUpdate = true;
      this.fitBackdropCover();

      const targetId = level.animalId;
      this.bgLoader.load(`./assets/bg/bg-${targetId}.jpg`, (bgTex) => {
        bgTex.colorSpace = THREE.SRGBColorSpace;
        if (targetId === 'snake') {
          bgTex.wrapS = THREE.RepeatWrapping;
          bgTex.repeat.x = -1;
          bgTex.offset.x = 1;
        }
        this.bgTextureCache.set(targetId, bgTex);
        if (this.currentLevel?.animalId === targetId) {
          skyMat.map = bgTex;
          skyMat.color.set(targetId === 'snake' ? '#9ef5de' : '#ffffff');
          skyMat.needsUpdate = true;
          this.fitBackdropCover();
        }
      });
    }

    this.ambientLight.intensity = theme.ambientLight;
    this.keyLight.color.set(theme.keyLightColor);
    this.rimLight.color.set(theme.rimLightColor);

    // Rich procedural board backdrop texture (vignette + dreamy bokeh + faint stars)
    if (this.backplateMat.map) this.backplateMat.map.dispose();
    this.backplateMat.map = this.createBoardBackdropTexture(theme.boardBgColor, theme.accentHex);
    this.backplateMat.color.set('#ffffff');
    this.backplateMat.needsUpdate = true;

    this.frameGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (m.name.startsWith('pillar_') || m.name === 'floorBar') {
          (m.material as THREE.MeshStandardMaterial).color.set(theme.pillarColor);
        } else if (m.name.startsWith('accent_')) {
          (m.material as THREE.MeshStandardMaterial).color.set(theme.pillarAccent);
        }
      }
    });
    this.ceilingBeamMat.color.set(theme.ceilingColor);
    (this.cushionMesh.material as THREE.MeshStandardMaterial).color.set(theme.cushionColor);
    const barrel = this.cannonPivot.getObjectByName('cannonBarrel') as THREE.Mesh | undefined;
    if (barrel) {
      (barrel.material as THREE.MeshStandardMaterial).color.set(theme.accentHex);
    }

    // Swap animal 3D protagonist model
    if (this.currentAnimalId !== level.animalId) {
      if (this.animalRig) {
        this.animalAnchor.remove(this.animalRig.root);
        this.animalRig.dispose();
      }
      this.animalRig = buildAnimal(level.animalId);
      this.animalRig.setTitleMode(this.isTitleShowcase);
      this.animalRig.setFeverMode(this.feverActive);
      this.animalRig.setAccessory(this.currentAccessory);
      this.animalRig.root.scale.setScalar(1.08);
      this.animalAnchor.add(this.animalRig.root);
      this.currentAnimalId = level.animalId;
    }

    // Rebuild floating 3D background props
    this.rebuildAmbientProps(theme.propType);
  }

  private rebuildAmbientProps(propType: LevelConfig['theme']['propType']): void {
    while (this.propsGroup.children.length > 0) {
      const child = this.propsGroup.children.pop()!;
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
    }
    this.ambientProps = [];

    const count = 30;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const baseX = side * (5.8 + Math.random() * 7.8);
      const baseY = -6.5 + Math.random() * 16.0;
      const z = -4.2 - Math.random() * 3.0;
      const mesh = this.createForegroundDustMesh(propType, i);
      mesh.position.set(baseX, baseY, z);
      this.propsGroup.add(mesh);
      this.ambientProps.push({
        mesh,
        baseX,
        baseY,
        speed: 0.4 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.9,
      });
    }
  }

  private createForegroundDustMesh(type: LevelConfig['theme']['propType'], idx: number): THREE.Object3D {
    // Delicate translucent glowing petals / snow sparkles / fireflies complementing illustrated backdrops
    const palette: Record<LevelConfig['theme']['propType'], string[]> = {
      catCafe: ['#ffe6f0', '#ffd4a3'],
      dogPark: ['#ffc2db', '#fff5b8'],
      bunnyHouse: ['#f3d4ff', '#fff0a6'],
      pandaOnsen: ['#a6f7cb', '#fff3c4'],
      penguinIce: ['#d4f7ff', '#c9b8ff'],
      snakeGarden: ['#a8ffd4', '#ffe994'],
      capybaraOnsen: ['#ffcb6b', '#b8ffe0'],
      foxShrine: ['#ff8866', '#ffe399'],
      owlLibrary: ['#d4b5ff', '#ffe88a'],
    };
    const colors = palette[type];
    const color = colors[idx % colors.length];
    const isPetal = (type === 'dogPark' || type === 'snakeGarden' || type === 'pandaOnsen' || type === 'foxShrine') && idx % 3 === 0;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isPetal ? 0.62 : 0.72,
      depthWrite: false,
      blending: isPetal ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const geo = isPetal ? new THREE.SphereGeometry(0.14, 8, 6) : new THREE.OctahedronGeometry(0.11, 0);
    const m = new THREE.Mesh(geo, mat);
    if (isPetal) m.scale.set(1.4, 0.42, 0.65);
    else m.scale.setScalar(0.65 + (idx % 3) * 0.35);
    return m;
  }

  private createBoardBackdropTexture(bgHex: string, accentHex: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    const base = new THREE.Color(bgHex);
    const darker = base.clone().multiplyScalar(0.65);
    const lighter = base.clone().lerp(new THREE.Color(accentHex), 0.14);

    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#' + lighter.getHexString());
    grad.addColorStop(0.52, bgHex);
    grad.addColorStop(1, '#' + darker.getHexString());
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    // Subtle hex-lattice starlight dots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let y = 24; y < 512; y += 36) {
      const offset = (Math.floor(y / 36) % 2) * 18;
      for (let x = 16; x < 256; x += 36) {
        ctx.beginPath();
        ctx.arc(x + offset, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Soft dreamy bokeh orbs
    for (let i = 0; i < 12; i++) {
      const bx = (i * 73 + 29) % 220 + 18;
      const by = (i * 119 + 41) % 440 + 36;
      const br = 18 + (i % 4) * 14;
      const orb = ctx.createRadialGradient(bx, by, 2, bx, by, br);
      orb.addColorStop(0, accentHex + '24');
      orb.addColorStop(1, accentHex + '00');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public syncGrid(grid: Map<string, CellBubble>, ceilingSteps: number): void {
    this.currentCeilingSteps = ceilingSteps;
    this.targetCeilingY = getCeilingY(ceilingSteps);
    this.bubbles.syncGrid(grid, ceilingSteps);
  }

  public syncQueue(current: QueueBubble, next: QueueBubble, armedUltimate: boolean): void {
    if (!this.currentLevel) return;
    this.bubbles.syncQueue(
      current,
      next,
      armedUltimate,
      this.currentLevel.animalId,
      this.currentHolder,
      this.nextHolder
    );
  }

  public syncProjectiles(projectiles: ProjectileState[]): void {
    this.bubbles.syncProjectiles(projectiles);
  }

  public setAimPreview(angle: number, preview: AimPreview, visible: boolean): void {
    this.aimAngle = angle;
    this.lastAimPreview = preview;
    this.lastAimVisible = visible;
    const accent = this.currentLevel?.theme.accentHex ?? '#ff6b9d';
    this.bubbles.updateAim(preview, visible, this.elapsed, accent);
    const landingWorld = preview.landingCell
      ? hexToWorld(preview.landingCell.row, preview.landingCell.col, this.currentCeilingSteps)
      : null;
    this.bubbles.updateGhostRing(landingWorld, visible && !preview.isBeam, this.elapsed, Boolean(preview.willPop));
  }

  public handlePopEvents(events: PopEvent[]): void {
    if (events.length > 0) {
      this.bubbles.triggerImpactRipple(events[0].x, events[0].y, 1.0);
    }
    for (const ev of events) {
      window.setTimeout(() => {
        this.vfx.spawnPopExplosion(ev.x, ev.y, ev.color, ev.cause === 'match' ? 1.0 : 1.15);
      }, Math.min(ev.delayMs, 420));
    }
  }

  public handleDropEvents(events: DropEvent[]): void {
    this.bubbles.spawnDrops(events);
  }

  public handleIceCracks(events: IceCrackEvent[]): void {
    for (const ev of events) {
      this.vfx.spawnIceShatter(ev.x, ev.y);
    }
  }

  public handleChainBreaks(events: ChainBreakEvent[]): void {
    for (const ev of events) {
      this.vfx.spawnChainShatter(ev.x, ev.y);
    }
  }

  public handleBossDamages(events: BossDamageEvent[]): void {
    for (const ev of events) {
      this.vfx.spawnBossHit(ev.x, ev.y, ev.defeated);
    }
  }

  public handlePortalWarp(ev: PortalWarpEvent): void {
    this.vfx.spawnPortalWarp(ev.fromX, ev.fromY, ev.toX, ev.toY);
  }

  public setFeverMode(active: boolean): void {
    this.feverActive = active;
    this.animalRig?.setFeverMode(active);
    if (!active) {
      this.backplateMat.color.set('#ffffff');
      if (this.currentLevel) {
        this.rimLight.color.set(this.currentLevel.theme.rimLightColor);
        this.rimLight.intensity = 0.35;
      }
    }
  }

  public setAnimalAccessory(accId: AccessoryId): void {
    this.currentAccessory = accId;
    this.animalRig?.setAccessory(accId);
  }

  public handleSpecialTriggers(events: SpecialTriggerEvent[]): void {
    for (const ev of events) {
      this.bubbles.triggerImpactRipple(ev.x, ev.y, 1.4);
      this.vfx.spawnSpecialTrigger(ev);
    }
  }

  public setCeilingWarning(shotsUntilDrop: number): void {
    this.ceilingWarnLevel = shotsUntilDrop <= 1 ? 2 : shotsUntilDrop === 2 ? 1 : 0;
  }

  public setAnimalMood(mood: AnimalMood): void {
    this.mood = mood;
    this.inDanger = mood === 'panic';
    this.animalRig?.onMoodEvent(mood);
  }

  public triggerShootAnim(isUltimate: boolean): void {
    this.recoil = isUltimate ? 1.35 : 0.8;
    this.animalRig?.triggerShootBounce();
  }

  public triggerSwapAnim(): void {
    this.animalRig?.triggerSwapReaction();
  }

  public triggerCeilingDropAnim(): void {
    this.animalRig?.triggerCeilingDropReaction();
  }

  public triggerSkillReadyAnim(): void {
    this.animalRig?.triggerSkillReadyReaction();
  }

  public triggerPetAnim(): void {
    this.animalRig?.triggerPetReaction();
  }

  public isPointOnAnimal(pt: THREE.Vector3): boolean {
    const a = this.animalAnchor.position;
    return Math.abs(pt.x - a.x) < 1.15 && pt.y >= a.y - 0.35 && pt.y <= a.y + 2.25;
  }

  public addCameraShake(strength: number): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
  }

  public triggerHitStop(seconds: number): void {
    this.hitStopTimer = Math.max(this.hitStopTimer, seconds);
  }

  public triggerStageZoomIn(): void {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    this.entryZoomProgress = 0;
  }

  public setPointerParallax(nx: number, ny: number): void {
    this.parallaxTarget.set(nx, ny);
  }

  public getBoardPointFromClient(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.raycastCamera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.boardPlane, out);
  }

  public projectToScreen(x: number, y: number, z = 0.5): { x: number; y: number } {
    const vec = new THREE.Vector3(x, y, z).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((vec.x + 1) * 0.5) * rect.width + rect.left,
      y: ((-vec.y + 1) * 0.5) * rect.height + rect.top,
    };
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || window.innerHeight));
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.lastClientW = w;
    this.lastClientH = h;
    this.lastPixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);

    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;

    const framing = computeCameraFraming(aspect, this.camera.fov);
    this.baseCameraZ = framing.cameraZ;
    this.cameraCenterY = framing.centerY;
    this.camera.updateProjectionMatrix();

    // Sync clean unshaken/unparallaxed raycast camera for rock-solid aim
    this.raycastCamera.aspect = aspect;
    this.raycastCamera.position.set(0, this.cameraCenterY - 0.03, this.baseCameraZ);
    this.raycastCamera.lookAt(0, this.cameraCenterY, 0);
    this.raycastCamera.updateProjectionMatrix();
    this.raycastCamera.updateMatrixWorld(true);

    this.fitBackdropCover();
  }

  private fitBackdropCover(): void {
    const dist = this.baseCameraZ - this.skyPlane.position.z;
    const vFovRad = (this.camera.fov * Math.PI) / 180;
    const visibleH = 2 * Math.tan(vFovRad / 2) * dist;
    const visibleW = visibleH * this.camera.aspect;

    // 1.14x overscan so 2.5D parallax never reveals edges
    const overscan = 1.14;
    const targetAspect = 16 / 9;
    let planeW = visibleW * overscan;
    let planeH = planeW / targetAspect;
    if (planeH < visibleH * overscan) {
      planeH = visibleH * overscan;
      planeW = planeH * targetAspect;
    }
    this.skyPlane.scale.set(planeW, planeH, 1);
    this.skyPlane.position.y = this.cameraCenterY;
  }

  public consumeHitStop(dt: number): boolean {
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      return true;
    }
    return false;
  }

  public render(dt: number): void {
    // Self-heal if CSS, iOS address bar, or orientation changed the canvas layout box
    const rect = this.canvas.getBoundingClientRect();
    const curW = Math.round(rect.width || this.canvas.clientWidth || window.innerWidth);
    const curH = Math.round(rect.height || this.canvas.clientHeight || window.innerHeight);
    const curPr = Math.min(window.devicePixelRatio || 1, 2);
    if (
      curW > 0 &&
      curH > 0 &&
      (curW !== this.lastClientW || curH !== this.lastClientH || curPr !== this.lastPixelRatio)
    ) {
      this.resize();
    }

    this.elapsed += dt;

    // Smooth parallax + spring shake
    this.parallaxCurrent.lerp(this.parallaxTarget, Math.min(1, dt * 6));
    this.shakeStrength = Math.max(0, this.shakeStrength - dt * 2.8);
    const shakeX = (Math.random() - 0.5) * this.shakeStrength * 0.9;
    const shakeY = (Math.random() - 0.5) * this.shakeStrength * 0.9;

    if (this.entryZoomProgress < 1) {
      this.entryZoomProgress = Math.min(1, this.entryZoomProgress + dt / 0.65);
    }
    const zoomFactor = 1 - 0.24 * Math.pow(1 - this.entryZoomProgress, 3);
    const isPortrait = this.camera.aspect < 0.85;
    const pxMult = isPortrait ? 0.22 : 0.62;
    const pyMult = isPortrait ? 0.16 : 0.36;
    this.camera.position.set(
      this.parallaxCurrent.x * pxMult + shakeX,
      this.cameraCenterY - 0.03 + this.parallaxCurrent.y * pyMult + shakeY,
      this.baseCameraZ * zoomFactor
    );
    this.camera.lookAt(0, this.cameraCenterY, 0);

    // Smooth ceiling drop lerp + "震啊震啊" imminent-drop tremble!
    this.currentCeilingY += (this.targetCeilingY - this.currentCeilingY) * Math.min(1, dt * 10);
    if (this.ceilingWarnLevel === 2) {
      this.ceilingGroup.position.set(
        Math.sin(this.elapsed * 52) * 0.075,
        this.currentCeilingY + 0.33 + Math.sin(this.elapsed * 38) * 0.032 - 0.035,
        0
      );
      this.ceilingGroup.rotation.z = Math.sin(this.elapsed * 44) * 0.009;
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 14);
      this.ceilingBeamMat.emissive.set('#ff3558');
      this.ceilingBeamMat.emissiveIntensity = 0.1 + pulse * 0.18;
      for (const gm of this.ceilingWarnGems) {
        gm.color.set('#ff5575');
        gm.emissive.set('#ff3558');
        gm.emissiveIntensity = 0.9 + pulse * 0.45;
      }
      this.ceilingDustTimer -= dt;
      if (this.ceilingDustTimer <= 0) {
        this.ceilingDustTimer = 0.28;
        const rx = (Math.random() - 0.5) * 9.0;
        this.vfx.spawnBounceSpark(rx, this.currentCeilingY - 0.05, 'yellow');
      }
    } else if (this.ceilingWarnLevel === 1) {
      const pulse = Math.pow(Math.max(0, Math.sin(this.elapsed * 2.6)), 3);
      this.ceilingGroup.position.set(
        Math.sin(this.elapsed * 46) * 0.03 * pulse,
        this.currentCeilingY + 0.33,
        0
      );
      this.ceilingGroup.rotation.z = Math.sin(this.elapsed * 40) * 0.003 * pulse;
      this.ceilingBeamMat.emissive.set('#ffbf3f');
      this.ceilingBeamMat.emissiveIntensity = 0.05 * pulse;
      for (const gm of this.ceilingWarnGems) {
        gm.color.set('#ffd366');
        gm.emissive.set('#ffbf3f');
        gm.emissiveIntensity = 0.45 + pulse * 0.45;
      }
    } else {
      this.ceilingGroup.position.set(0, this.currentCeilingY + 0.33, 0);
      this.ceilingGroup.rotation.z = 0;
      this.ceilingBeamMat.emissive.set('#000000');
      this.ceilingBeamMat.emissiveIntensity = 0;
      for (const gm of this.ceilingWarnGems) {
        gm.color.set('#fff6e6');
        gm.emissive.set('#fff6e6');
        gm.emissiveIntensity = 0.15;
      }
    }

    // Danger laser line pulse
    const dangerMat = this.dangerLine.material as THREE.MeshBasicMaterial;
    dangerMat.opacity = this.inDanger
      ? 0.55 + Math.sin(this.elapsed * 14) * 0.35
      : 0.24 + Math.sin(this.elapsed * 2.5) * 0.08;

    // Cannon aim rotation & recoil
    this.recoil = Math.max(0, this.recoil - dt * 5.2);
    this.cannonPivot.rotation.z = this.aimAngle - Math.PI / 2;
    const recoilOffset = Math.sin(Math.min(1, this.recoil) * Math.PI) * 0.24;
    this.cannonPivot.position.set(
      LAUNCHER_X - Math.cos(this.aimAngle) * recoilOffset,
      LAUNCHER_Y - Math.sin(this.aimAngle) * recoilOffset,
      0.12
    );

    // Showcase animal position (bigger & prouder on title screen!)
    const targetAnchorX = this.isTitleShowcase ? -3.15 : -3.05;
    const targetAnchorY = this.isTitleShowcase ? -5.35 : -5.85;
    const targetAnimalScale = this.isTitleShowcase ? 1.38 : 1.08;
    this.animalAnchor.position.x += (targetAnchorX - this.animalAnchor.position.x) * Math.min(1, dt * 6);
    this.animalAnchor.position.y += (targetAnchorY - this.animalAnchor.position.y) * Math.min(1, dt * 6);
    if (this.animalRig) {
      const s = this.animalRig.root.scale.x + (targetAnimalScale - this.animalRig.root.scale.x) * Math.min(1, dt * 6);
      this.animalRig.root.scale.setScalar(s);
      this.animalRig.update(dt, this.elapsed, this.aimAngle, this.mood);
    }

    // Fever Time neon rainbow backdrop, rim light & sparkle pulse!
    if (this.feverActive) {
      const hue = (this.elapsed * 0.28) % 1;
      this.rimLight.color.setHSL(hue, 0.95, 0.65);
      this.rimLight.intensity = 0.85;
      this.backplateMat.color.setHSL((hue + 0.5) % 1, 0.45, 0.92);
      if (Math.random() < dt * 7.5) {
        this.vfx.spawnBounceSpark((Math.random() - 0.5) * 9.5, -4 + Math.random() * 10, 'yellow');
      }
    }

    // Drift ambient 3D theme props
    for (const p of this.ambientProps) {
      p.mesh.position.y = p.baseY + Math.sin(this.elapsed * p.speed + p.phase) * 0.55;
      p.mesh.position.x = p.baseX + Math.cos(this.elapsed * p.speed * 0.6 + p.phase) * 0.25;
      p.mesh.rotation.y += p.spin * dt;
      p.mesh.rotation.z += p.spin * 0.4 * dt;
    }

    // Continuously flow aim dots & pulse ghost landing ring even when pointer is idle
    if (this.lastAimPreview) {
      const accent = this.currentLevel?.theme.accentHex ?? '#ff6b9d';
      this.bubbles.updateAim(this.lastAimPreview, this.lastAimVisible, this.elapsed, accent);
      const landingWorld = this.lastAimPreview.landingCell
        ? hexToWorld(this.lastAimPreview.landingCell.row, this.lastAimPreview.landingCell.col, this.currentCeilingSteps)
        : null;
      this.bubbles.updateGhostRing(
        landingWorld,
        this.lastAimVisible && !this.lastAimPreview.isBeam,
        this.elapsed,
        Boolean(this.lastAimPreview.willPop)
      );
    }

    this.bubbles.update(dt, this.elapsed, this.ceilingWarnLevel);
    this.vfx.update(dt);

    this.composer.render();
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.animalRig?.dispose();
    this.renderer.dispose();
  }
}
