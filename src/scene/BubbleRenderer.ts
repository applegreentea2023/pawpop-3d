import * as THREE from 'three';
import { BUBBLE_RADIUS, hexToWorld } from '../game/hexGrid';
import { BUBBLE_COLORS } from '../game/levels';
import type {
  AimPreview,
  AnimalId,
  BubbleColor,
  CellBubble,
  DropEvent,
  ProjectileState,
  QueueBubble,
  SpecialType,
} from '../game/types';

function drawEmblem(
  ctx: CanvasRenderingContext2D,
  icon: 'heart' | 'drop' | 'star' | 'clover' | 'moon' | 'flower',
  cx: number,
  cy: number,
  r: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.shadowColor = 'rgba(30, 12, 42, 0.45)';
  ctx.shadowBlur = 8;

  ctx.beginPath();
  if (icon === 'heart') {
    ctx.moveTo(0, r * 0.65);
    ctx.bezierCurveTo(-r * 1.15, r * 0.05, -r * 0.95, -r * 0.9, 0, -r * 0.3);
    ctx.bezierCurveTo(r * 0.95, -r * 0.9, r * 1.15, r * 0.05, 0, r * 0.65);
  } else if (icon === 'star') {
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r * 0.85 : r * 0.4;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else if (icon === 'drop') {
    ctx.moveTo(0, -r * 0.85);
    ctx.bezierCurveTo(r * 0.85, -r * 0.05, r * 0.72, r * 0.82, 0, r * 0.82);
    ctx.bezierCurveTo(-r * 0.72, r * 0.82, -r * 0.85, -r * 0.05, 0, -r * 0.85);
  } else if (icon === 'clover') {
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      ctx.moveTo(Math.cos(a) * r * 0.36 + r * 0.38, Math.sin(a) * r * 0.36);
      ctx.arc(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36, r * 0.38, 0, Math.PI * 2);
    }
    ctx.rect(-r * 0.09, r * 0.25, r * 0.18, r * 0.52);
  } else if (icon === 'moon') {
    ctx.arc(0, 0, r * 0.74, 0.45, Math.PI * 1.55);
    ctx.quadraticCurveTo(-r * 0.05, 0, Math.cos(0.45) * r * 0.74, Math.sin(0.45) * r * 0.74);
  } else {
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      ctx.moveTo(Math.cos(a) * r * 0.45 + r * 0.3, Math.sin(a) * r * 0.45);
      ctx.arc(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.3, 0, Math.PI * 2);
    }
    ctx.moveTo(r * 0.24, 0);
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

function createBubbleTexture(color: BubbleColor): THREE.CanvasTexture {
  const meta = BUBBLE_COLORS[color];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Rich jewel-candy vertical base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, meta.lightHex);
  grad.addColorStop(0.28, meta.hex);
  grad.addColorStop(0.75, meta.hex);
  grad.addColorStop(1, meta.darkHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Inner luminous jewel core glow on front face (u=0.5 -> x=256, y=128)
  const core = ctx.createRadialGradient(256, 118, 12, 256, 128, 108);
  core.addColorStop(0, 'rgba(255,255,255,0.42)');
  core.addColorStop(0.55, 'rgba(255,255,255,0.08)');
  core.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 512, 256);

  // Crisp glossy soap-bubble curved specular highlight arc (upper left)
  ctx.save();
  ctx.translate(216, 78);
  ctx.rotate(-0.42);
  const spec = ctx.createLinearGradient(0, -18, 0, 18);
  spec.addColorStop(0, 'rgba(255,255,255,0.86)');
  spec.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.ellipse(0, 0, 32, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Clean soft inner rim bounce highlight for crisp jewel finish (replaces jagged outer shell!)
  ctx.save();
  const rimGrad = ctx.createRadialGradient(256, 128, 74, 256, 128, 124);
  rimGrad.addColorStop(0, 'rgba(255,255,255,0.0)');
  rimGrad.addColorStop(0.75, 'rgba(255,255,255,0.12)');
  rimGrad.addColorStop(1, 'rgba(255,255,255,0.28)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(0, 0, 512, 256);
  ctx.restore();

  // Ultra-crisp white kawaii emblem centered on front face
  drawEmblem(ctx, meta.icon, 256, 130, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createRainbowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 128);
  grad.addColorStop(0, '#ff5c93');
  grad.addColorStop(0.2, '#ffd230');
  grad.addColorStop(0.4, '#32df8e');
  grad.addColorStop(0.6, '#36c2ff');
  grad.addColorStop(0.8, '#b06cff');
  grad.addColorStop(1, '#ff5c93');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  drawEmblem(ctx, 'star', 128, 64, 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface FallingVisual {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  age: number;
  bounced: boolean;
}

interface CellVisual {
  group: THREE.Group;
  bubble: CellBubble;
  renderedColor: BubbleColor;
  renderedSpecial: SpecialType;
  renderedHasFrost: boolean;
  renderedChainHP: number;
  renderedChameleon: boolean;
  renderedBossHP: number;
  targetX: number;
  targetY: number;
  scaleAnim: number;
  wobble: number;
  wobblePhase: number;
  frostObj: THREE.Object3D | null;
  chainObj: THREE.Object3D | null;
  bossSprite: THREE.Sprite | null;
}

export class BubbleRenderer {
  public gridGroup = new THREE.Group();
  public projGroup = new THREE.Group();
  public aimGroup = new THREE.Group();
  public fallingGroup = new THREE.Group();

  private sphereGeo = new THREE.SphereGeometry(BUBBLE_RADIUS * 0.965, 48, 36);
  private frostGeo = new THREE.IcosahedronGeometry(BUBBLE_RADIUS * 1.12, 0);
  private frostEdgesGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(BUBBLE_RADIUS * 1.135, 0));
  private frostEdgeMat = new THREE.LineBasicMaterial({ color: '#e6fbff', transparent: true, opacity: 0.92 });
  private aimDotGeo = new THREE.SphereGeometry(0.13, 18, 14);
  private currentAimColorHex = '#ff6b9d';

  private colorMaterials = new Map<BubbleColor, THREE.MeshPhysicalMaterial>();
  private rainbowTex: THREE.CanvasTexture;
  private rainbowMat: THREE.MeshPhysicalMaterial;
  private bombMat: THREE.MeshPhysicalMaterial;
  private lightningMat: THREE.MeshPhysicalMaterial;
  private frostMat: THREE.MeshStandardMaterial;
  private chainMat: THREE.MeshStandardMaterial;
  private portalOuterMat: THREE.MeshBasicMaterial;
  private portalCoreMat: THREE.MeshBasicMaterial;
  private chameleonRingMat: THREE.MeshBasicMaterial;
  private crownMat: THREE.MeshStandardMaterial;
  private megaPawMat: THREE.MeshStandardMaterial;

  private cellVisuals = new Map<number, CellVisual>();
  private projVisuals = new Map<number, THREE.Group>();
  private fallingVisuals: FallingVisual[] = [];
  private aimDots: THREE.Mesh[] = [];
  private ghostRing: THREE.Mesh;
  private beamPreviewLine: THREE.Line;
  private beamHitMarkers: THREE.Mesh[] = [];
  private onBounceBurst?: (x: number, y: number, color: BubbleColor) => void;

  private currentMesh: THREE.Group | null = null;
  private nextMesh: THREE.Group | null = null;

  constructor(onBounceBurst?: (x: number, y: number, color: BubbleColor) => void) {
    this.onBounceBurst = onBounceBurst;

    (Object.keys(BUBBLE_COLORS) as BubbleColor[]).forEach((c) => {
      const meta = BUBBLE_COLORS[c];
      const tex = createBubbleTexture(c);
      this.colorMaterials.set(
        c,
        new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.08,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.92,
          iridescenceIOR: 1.32,
          iridescenceThicknessRange: [180, 420],
          emissive: new THREE.Color(meta.emissiveHex),
          emissiveIntensity: 0.07,
          envMapIntensity: 0.85,
        })
      );
    });

    this.rainbowTex = createRainbowTexture();
    this.rainbowMat = new THREE.MeshPhysicalMaterial({
      map: this.rainbowTex,
      roughness: 0.1,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      emissive: new THREE.Color('#c882ff'),
      emissiveIntensity: 0.55,
    });

    this.bombMat = new THREE.MeshPhysicalMaterial({
      color: '#2c2530',
      roughness: 0.2,
      metalness: 0.48,
      clearcoat: 0.9,
      emissive: new THREE.Color('#ff3e14'),
      emissiveIntensity: 0.38,
    });

    this.lightningMat = new THREE.MeshPhysicalMaterial({
      color: '#3ce3ff',
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      emissive: new THREE.Color('#42e5ff'),
      emissiveIntensity: 0.95,
    });

    this.frostMat = new THREE.MeshStandardMaterial({
      color: '#c4f4ff',
      emissive: new THREE.Color('#58d4ff'),
      emissiveIntensity: 0.28,
      roughness: 0.15,
      transparent: true,
      opacity: 0.48,
      flatShading: true,
      depthWrite: false,
    });

    this.chainMat = new THREE.MeshStandardMaterial({
      color: '#d8e0eb',
      roughness: 0.26,
      metalness: 0.85,
      envMapIntensity: 0.9,
    });

    this.portalOuterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c875ff').multiplyScalar(1.45),
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });

    this.portalCoreMat = new THREE.MeshBasicMaterial({
      color: '#1b0b38',
      transparent: true,
      opacity: 0.96,
    });

    this.chameleonRingMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
    });

    this.crownMat = new THREE.MeshStandardMaterial({
      color: '#ffd23f',
      emissive: new THREE.Color('#ffaa00'),
      emissiveIntensity: 0.35,
      roughness: 0.2,
      metalness: 0.85,
    });

    this.megaPawMat = new THREE.MeshStandardMaterial({
      color: '#ff6ba9',
      emissive: new THREE.Color('#ff2e88'),
      emissiveIntensity: 1.55,
      roughness: 0.18,
      toneMapped: false,
    });

    // Pool of aim dots
    const dotMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
    });
    for (let i = 0; i < 42; i++) {
      const m = new THREE.Mesh(this.aimDotGeo, dotMat.clone());
      m.visible = false;
      this.aimGroup.add(m);
      this.aimDots.push(m);
    }

    // Target ghost ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#fff6b0',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    this.ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.49, 48), ringMat);
    this.ghostRing.visible = false;
    this.aimGroup.add(this.ghostRing);

    // Beam preview line for Shiba ultimate
    const beamMat = new THREE.LineBasicMaterial({ color: '#ffd942', transparent: true, opacity: 0.9 });
    this.beamPreviewLine = new THREE.Line(new THREE.BufferGeometry(), beamMat);
    this.beamPreviewLine.visible = false;
    this.aimGroup.add(this.beamPreviewLine);

    const hitMat = new THREE.MeshBasicMaterial({
      color: '#ffd942',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 24; i++) {
      const hm = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.54, 32), hitMat);
      hm.visible = false;
      this.aimGroup.add(hm);
      this.beamHitMarkers.push(hm);
    }
  }

  public createBubbleMesh(color: BubbleColor, special: SpecialType, ultimate?: AnimalId): THREE.Group {
    const group = new THREE.Group();

    if (ultimate === 'cat') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(BUBBLE_RADIUS * 1.32, 36, 28), this.megaPawMat);
      group.add(core);
      const padMat = new THREE.MeshBasicMaterial({ color: '#ffe6f1' });
      const centerPad = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), padMat);
      centerPad.position.set(0, -0.06, 0.6);
      centerPad.scale.set(1.2, 0.9, 0.35);
      group.add(centerPad);
      const toeOffsets = [
        [-0.24, 0.16],
        [-0.08, 0.28],
        [0.12, 0.26],
        [0.26, 0.12],
      ];
      for (const [tx, ty] of toeOffsets) {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), padMat);
        toe.position.set(tx, ty, 0.58);
        toe.scale.set(1, 1, 0.4);
        group.add(toe);
      }
      group.userData.special = 'megaPaw';
      return group;
    }

    if (special === 'bomb') {
      const orb = new THREE.Mesh(this.sphereGeo, this.bombMat);
      group.add(orb);
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(BUBBLE_RADIUS * 0.96, 0.06, 16, 40),
        new THREE.MeshBasicMaterial({ color: '#ff6f24' })
      );
      band.rotation.x = Math.PI / 2;
      group.add(band);

      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 0.16, 12),
        new THREE.MeshStandardMaterial({ color: '#ff8a38', metalness: 0.4, roughness: 0.3 })
      );
      cap.position.set(0, BUBBLE_RADIUS * 0.92, 0);
      group.add(cap);

      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.15, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff176').multiplyScalar(1.8), toneMapped: false })
      );
      spark.position.set(0.06, BUBBLE_RADIUS * 1.18, 0.06);
      spark.name = 'bombSpark';
      group.add(spark);
      group.userData.special = 'bomb';
      return group;
    }

    if (special === 'rainbow') {
      const orb = new THREE.Mesh(this.sphereGeo, this.rainbowMat);
      orb.rotation.y = -Math.PI / 2;
      group.add(orb);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(BUBBLE_RADIUS * 1.12, 0.05, 16, 40),
        new THREE.MeshBasicMaterial({ color: '#ffe8ff' })
      );
      ring.name = 'rainbowRing';
      group.add(ring);
      group.userData.special = 'rainbow';
      return group;
    }

    if (special === 'lightning') {
      const orb = new THREE.Mesh(this.sphereGeo, this.lightningMat);
      group.add(orb);
      const ringMat = new THREE.MeshBasicMaterial({ color: '#fff68f' });
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 1.1, 0.042, 16, 40), ringMat);
      r1.rotation.x = Math.PI / 3;
      r1.name = 'boltRing1';
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 1.12, 0.038, 16, 40), ringMat);
      r2.rotation.y = Math.PI / 3;
      r2.name = 'boltRing2';
      group.add(r1, r2);
      group.userData.special = 'lightning';
      return group;
    }

    if (special === 'portal') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(BUBBLE_RADIUS * 0.72, 24, 18), this.portalCoreMat);
      group.add(core);
      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 0.96, 0.085, 16, 42), this.portalOuterMat);
      outerRing.name = 'portalRing1';
      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(BUBBLE_RADIUS * 0.66, 0.052, 12, 32),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#66f2ff').multiplyScalar(1.5), toneMapped: false })
      );
      innerRing.name = 'portalRing2';
      group.add(outerRing, innerRing);
      group.userData.special = 'portal';
      return group;
    }

    // Standard glossy iridescent crystal bubble with cute icon facing camera (+Z)
    const mat = this.colorMaterials.get(color)!;
    const orb = new THREE.Mesh(this.sphereGeo, mat);
    orb.rotation.y = -Math.PI / 2;
    group.add(orb);
    return group;
  }

  public triggerImpactRipple(x: number, y: number, strength = 1): void {
    const radius = 2.9;
    for (const vis of this.cellVisuals.values()) {
      const d = Math.hypot(vis.targetX - x, vis.targetY - y);
      if (d <= radius) {
        const falloff = 1 - d / radius;
        vis.wobble = Math.max(vis.wobble, 0.24 * falloff * strength);
        vis.wobblePhase = d * 1.4;
      }
    }
  }
  public clearAll(): void {
    for (const vis of this.cellVisuals.values()) {
      this.gridGroup.remove(vis.group);
    }
    this.cellVisuals.clear();

    for (const mesh of this.projVisuals.values()) {
      this.projGroup.remove(mesh);
    }
    this.projVisuals.clear();

    for (const fv of this.fallingVisuals) {
      this.fallingGroup.remove(fv.mesh);
    }
    this.fallingVisuals = [];
  }

  private makeBossBadgeSprite(hp: number, maxHp: number): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 56;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(28, 12, 42, 0.86)';
    ctx.strokeStyle = '#ffd84d';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(8, 8, 112, 40, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe966';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`HP ${hp}/${maxHp}`, 64, 29);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.95, 0.42, 1);
    sprite.position.set(0, -0.58, 0.65);
    sprite.renderOrder = 20;
    return sprite;
  }

  public syncGrid(grid: Map<string, CellBubble>, ceilingSteps: number): void {
    const aliveIds = new Set<number>();

    for (const cell of grid.values()) {
      aliveIds.add(cell.id);
      const pos = hexToWorld(cell.row, cell.col, ceilingSteps);
      const hasFrost = cell.frostHP > 0;
      const chainHP = cell.chainHP ?? 0;
      const isChameleon = Boolean(cell.chameleon);
      const bossHP = cell.bossHP ?? 0;
      let existing = this.cellVisuals.get(cell.id);

      // Update lightweight overlays in place when possible
      if (
        existing &&
        existing.renderedColor === cell.color &&
        existing.renderedSpecial === cell.special
      ) {
        if (existing.renderedHasFrost && !hasFrost && existing.frostObj) {
          existing.group.remove(existing.frostObj);
          existing.frostObj = null;
          existing.renderedHasFrost = false;
        }
        if (existing.renderedChainHP > 0 && chainHP === 0 && existing.chainObj) {
          existing.group.remove(existing.chainObj);
          existing.chainObj = null;
          existing.renderedChainHP = 0;
        }
        if (bossHP > 0 && existing.renderedBossHP !== bossHP) {
          if (existing.bossSprite) {
            existing.bossSprite.material.map?.dispose();
            existing.bossSprite.material.dispose();
            existing.group.remove(existing.bossSprite);
          }
          existing.bossSprite = this.makeBossBadgeSprite(bossHP, cell.bossMaxHP ?? bossHP);
          existing.group.add(existing.bossSprite);
          existing.renderedBossHP = bossHP;
          existing.wobble = 0.28;
        }
        existing.bubble = cell;
        existing.targetX = pos.x;
        existing.targetY = pos.y;
        continue;
      }

      if (existing) {
        if (existing.bossSprite) {
          existing.bossSprite.material.map?.dispose();
          existing.bossSprite.material.dispose();
        }
        this.gridGroup.remove(existing.group);
        this.cellVisuals.delete(cell.id);
        existing = undefined;
      }

      const group = this.createBubbleMesh(cell.color, cell.special);
      let frostObj: THREE.Object3D | null = null;
      if (hasFrost) {
        const cage = new THREE.Group();
        cage.add(new THREE.Mesh(this.frostGeo, this.frostMat));
        cage.add(new THREE.LineSegments(this.frostEdgesGeo, this.frostEdgeMat));
        group.add(cage);
        frostObj = cage;
      }

      let chainObj: THREE.Object3D | null = null;
      if (chainHP > 0) {
        const chains = new THREE.Group();
        const r1 = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 1.03, 0.055, 10, 28), this.chainMat);
        r1.rotation.z = Math.PI / 4;
        r1.rotation.y = Math.PI / 6;
        const r2 = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 1.03, 0.055, 10, 28), this.chainMat);
        r2.rotation.z = -Math.PI / 4;
        r2.rotation.y = -Math.PI / 6;
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.14), this.crownMat);
        lock.position.set(0, -0.1, BUBBLE_RADIUS * 0.98);
        chains.add(r1, r2, lock);
        group.add(chains);
        chainObj = chains;
      }

      if (isChameleon) {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(BUBBLE_RADIUS * 1.08, 0.036, 10, 32), this.chameleonRingMat);
        halo.name = 'chameleonHalo';
        group.add(halo);
        group.userData.special = 'chameleon';
      }

      let bossSprite: THREE.Sprite | null = null;
      if (bossHP > 0) {
        // Golden royal crown atop Boss Mega-Bubble!
        const crown = new THREE.Group();
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 10, 24), this.crownMat);
        band.rotation.x = Math.PI / 2;
        crown.add(band);
        for (let i = 0; i < 5; i++) {
          const a = (Math.PI * 2 * i) / 5;
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6), this.crownMat);
          sp.position.set(Math.cos(a) * 0.26, 0.12, Math.sin(a) * 0.26);
          crown.add(sp);
        }
        crown.position.set(0, BUBBLE_RADIUS * 0.96, 0.05);
        group.add(crown);
        bossSprite = this.makeBossBadgeSprite(bossHP, cell.bossMaxHP ?? bossHP);
        group.add(bossSprite);
        group.scale.setScalar(1.26);
      }

      group.position.set(pos.x, pos.y, bossHP > 0 ? 0.18 : 0);
      if (bossHP === 0) group.scale.setScalar(0.15);
      this.gridGroup.add(group);
      this.cellVisuals.set(cell.id, {
        group,
        bubble: cell,
        renderedColor: cell.color,
        renderedSpecial: cell.special,
        renderedHasFrost: hasFrost,
        renderedChainHP: chainHP,
        renderedChameleon: isChameleon,
        renderedBossHP: bossHP,
        targetX: pos.x,
        targetY: pos.y,
        scaleAnim: bossHP > 0 ? 1 : 0,
        wobble: 0.14,
        wobblePhase: 0,
        frostObj,
        chainObj,
        bossSprite,
      });
    }

    for (const [id, vis] of this.cellVisuals.entries()) {
      if (!aliveIds.has(id)) {
        if (vis.bossSprite) {
          vis.bossSprite.material.map?.dispose();
          vis.bossSprite.material.dispose();
        }
        this.gridGroup.remove(vis.group);
        this.cellVisuals.delete(id);
      }
    }
  }

  public syncQueue(
    current: QueueBubble,
    next: QueueBubble,
    armedUltimate: boolean,
    animalId: AnimalId,
    currentHolder: THREE.Group,
    nextHolder: THREE.Group
  ): void {
    if (this.currentMesh) currentHolder.remove(this.currentMesh);
    if (this.nextMesh) nextHolder.remove(this.nextMesh);

    if (armedUltimate && animalId === 'cat') {
      this.currentMesh = this.createBubbleMesh('pink', 'bomb', 'cat');
      this.currentAimColorHex = '#ff6ba9';
    } else if (armedUltimate && animalId === 'bunny') {
      this.currentMesh = this.createBubbleMesh('purple', 'rainbow', 'bunny');
      this.currentAimColorHex = '#d58cff';
    } else {
      this.currentMesh = this.createBubbleMesh(current.color, current.special);
      this.currentAimColorHex =
        current.special === 'rainbow'
          ? '#e896ff'
          : current.special === 'lightning'
            ? '#42e5ff'
            : current.special === 'bomb'
              ? '#ff7b24'
              : BUBBLE_COLORS[current.color].hex;
    }
    this.currentMesh.position.set(0, 0, 0.05);
    currentHolder.add(this.currentMesh);

    this.nextMesh = this.createBubbleMesh(next.color, next.special);
    this.nextMesh.scale.setScalar(0.76);
    nextHolder.add(this.nextMesh);
  }

  public syncProjectiles(projectiles: ProjectileState[]): void {
    const alive = new Set<number>();
    for (const proj of projectiles) {
      alive.add(proj.id);
      let mesh = this.projVisuals.get(proj.id);
      if (!mesh) {
        mesh = this.createBubbleMesh(proj.color, proj.special, proj.ultimate);
        this.projGroup.add(mesh);
        this.projVisuals.set(proj.id, mesh);
      }
      mesh.visible = proj.delayTimer <= 0;
      mesh.position.set(proj.x, proj.y, 0.1);
    }

    for (const [id, mesh] of this.projVisuals.entries()) {
      if (!alive.has(id)) {
        this.projGroup.remove(mesh);
        this.projVisuals.delete(id);
      }
    }
  }

  public spawnDrops(drops: DropEvent[]): void {
    for (const d of drops) {
      const mesh = this.createBubbleMesh(d.color, d.special);
      mesh.position.set(d.x, d.y, 0.18);
      this.fallingGroup.add(mesh);
      this.fallingVisuals.push({
        mesh,
        x: d.x,
        y: d.y,
        z: 0.18,
        vx: d.vx,
        vy: d.vy,
        vz: 1.4 + Math.random() * 1.4,
        rx: (Math.random() - 0.5) * 6,
        ry: (Math.random() - 0.5) * 6,
        age: 0,
        bounced: false,
      });
    }
  }

  public updateAim(preview: AimPreview, visible: boolean, elapsed: number, accentHex: string): void {
    if (!visible) {
      this.aimDots.forEach((d) => (d.visible = false));
      this.ghostRing.visible = false;
      this.beamPreviewLine.visible = false;
      this.beamHitMarkers.forEach((h) => (h.visible = false));
      return;
    }

    if (preview.isBeam) {
      this.aimDots.forEach((d) => (d.visible = false));
      this.ghostRing.visible = false;
      const pts = preview.points.map((p) => new THREE.Vector3(p.x, p.y, 0.25));
      this.beamPreviewLine.geometry.dispose();
      this.beamPreviewLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      this.beamPreviewLine.visible = true;
      this.beamHitMarkers.forEach((m, i) => {
        if (i < preview.beamHitPositions.length) {
          m.visible = true;
          const pos = preview.beamHitPositions[i];
          m.position.set(pos.x, pos.y, 0.42);
          const s = 1 + Math.sin(elapsed * 12 + i) * 0.14;
          m.scale.set(s, s, 1);
        } else {
          m.visible = false;
        }
      });
      return;
    }

    this.beamPreviewLine.visible = false;
    this.beamHitMarkers.forEach((h) => (h.visible = false));

    // Sample evenly along polyline with animated flow offset (skipping portal jump gaps!)
    const segLengths: number[] = [];
    const segIsJump: boolean[] = [];
    let totalLen = 0;
    for (let i = 0; i < preview.points.length - 1; i++) {
      const a = preview.points[i];
      const b = preview.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const isJump =
        Boolean(preview.portalJump) &&
        Math.hypot(a.x - preview.portalJump!.from.x, a.y - preview.portalJump!.from.y) < 0.25 &&
        len > 1.2;
      segLengths.push(isJump ? 0 : len);
      segIsJump.push(isJump);
      if (!isJump) totalLen += len;
    }

    const spacing = 0.56;
    const phase = (elapsed * 2.4) % spacing;
    let dist = phase + 0.45;
    let dotIdx = 0;
    const color = new THREE.Color(this.currentAimColorHex || accentHex);

    while (dist < totalLen && dotIdx < this.aimDots.length) {
      let rem = dist;
      let segIdx = 0;
      while (segIdx < segLengths.length - 1 && (segIsJump[segIdx] || rem > segLengths[segIdx])) {
        if (!segIsJump[segIdx]) rem -= segLengths[segIdx];
        segIdx++;
      }
      if (segIsJump[segIdx] || segLengths[segIdx] <= 1e-4) break;
      const a = preview.points[segIdx];
      const b = preview.points[segIdx + 1];
      const t = rem / segLengths[segIdx];
      const dot = this.aimDots[dotIdx];
      dot.visible = true;
      dot.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0.35);
      const fade = Math.max(0.32, 1 - (dotIdx / this.aimDots.length) * 0.65);
      const s = 0.78 + fade * 0.4;
      dot.scale.setScalar(s);
      const mat = dot.material as THREE.MeshBasicMaterial;
      mat.opacity = fade * 0.92;
      mat.color.copy(dotIdx % 2 === 0 ? new THREE.Color('#ffffff') : color);
      dist += spacing;
      dotIdx++;
    }

    for (let i = dotIdx; i < this.aimDots.length; i++) {
      this.aimDots[i].visible = false;
    }

    this.ghostRing.visible = false;
  }

  public updateGhostRing(
    landingWorld: { x: number; y: number } | null,
    visible: boolean,
    elapsed: number,
    willPop = false
  ): void {
    if (!visible || !landingWorld) {
      this.ghostRing.visible = false;
      return;
    }
    this.ghostRing.visible = true;
    this.ghostRing.position.set(landingWorld.x, landingWorld.y, 0.32);
    const mat = this.ghostRing.material as THREE.MeshBasicMaterial;
    if (willPop) {
      mat.color.set('#ffe566');
      mat.opacity = 0.96;
      const pulse = 1.06 + Math.sin(elapsed * 11) * 0.16;
      this.ghostRing.scale.set(pulse, pulse, 1);
    } else {
      mat.color.set('#ffffff');
      mat.opacity = 0.55;
      const pulse = 0.96 + Math.sin(elapsed * 6.5) * 0.08;
      this.ghostRing.scale.set(pulse, pulse, 1);
    }
  }

  public update(dt: number, elapsed: number, ceilingWarnLevel: 0 | 1 | 2 = 0): void {
    this.rainbowTex.offset.x = (elapsed * 0.45) % 1;

    // Smoothly interpolate seated grid bubbles & animate specials
    for (const vis of this.cellVisuals.values()) {
      let jitterX = 0;
      let jitterY = 0;
      if (ceilingWarnLevel === 2) {
        jitterX = Math.sin(elapsed * 54 + vis.bubble.id * 1.7) * 0.036;
        jitterY = Math.cos(elapsed * 46 + vis.bubble.id) * 0.012;
      } else if (ceilingWarnLevel === 1) {
        const pulse = Math.max(0, Math.sin(elapsed * 2.4));
        jitterX = pulse * Math.sin(elapsed * 44 + vis.bubble.id) * 0.014;
      }

      vis.group.position.x += (vis.targetX + jitterX - vis.group.position.x) * Math.min(1, dt * 18);
      vis.group.position.y += (vis.targetY + jitterY - vis.group.position.y) * Math.min(1, dt * 18);

      const baseScale = (vis.bubble.bossHP ?? 0) > 0 ? 1.24 : 1.0;
      if (vis.scaleAnim < 1) {
        vis.scaleAnim = Math.min(1, vis.scaleAnim + dt * 5.2);
        // Overshoot spring pop-in
        const s = (1 - Math.pow(1 - vis.scaleAnim, 3) + Math.sin(vis.scaleAnim * Math.PI) * 0.16) * baseScale;
        vis.group.scale.setScalar(s);
      } else if (vis.wobble > 0.004) {
        // Tactile jelly squash-and-stretch ripple!
        vis.wobble = Math.max(0, vis.wobble - dt * 0.85);
        vis.wobblePhase += dt * 26;
        const w = Math.sin(vis.wobblePhase) * vis.wobble;
        vis.group.scale.set((1 + w) * baseScale, (1 - w * 0.86) * baseScale, (1 + w * 0.35) * baseScale);
      } else if (vis.bubble.special === 'bomb' || (vis.bubble.bossHP ?? 0) > 0) {
        const pulse = (1 + Math.sin(elapsed * 7.5) * 0.055) * baseScale;
        vis.group.scale.setScalar(pulse);
      } else {
        const idle = 1 + Math.sin(elapsed * 2.4 + vis.bubble.id * 0.7) * 0.018;
        vis.group.scale.setScalar(idle);
      }

      this.animateSpecialChildren(vis.group, elapsed, vis.bubble.id);
    }

    // Animate projectiles & queue meshes
    for (const mesh of this.projVisuals.values()) {
      this.animateSpecialChildren(mesh, elapsed, 0);
    }
    if (this.currentMesh) this.animateSpecialChildren(this.currentMesh, elapsed, 1);
    if (this.nextMesh) this.animateSpecialChildren(this.nextMesh, elapsed, 2);

    // Update falling detached bubbles with gravity + floor bounce
    for (let i = this.fallingVisuals.length - 1; i >= 0; i--) {
      const fv = this.fallingVisuals[i];
      fv.age += dt;
      fv.vy -= 19 * dt;
      fv.x += fv.vx * dt;
      fv.y += fv.vy * dt;
      fv.z += fv.vz * dt * 0.4;

      if (fv.y < -5.8 && !fv.bounced) {
        fv.y = -5.8;
        fv.vy = Math.abs(fv.vy) * 0.42;
        fv.bounced = true;
        this.onBounceBurst?.(fv.x, fv.y, 'yellow');
      }

      fv.mesh.position.set(fv.x, fv.y, fv.z);
      fv.mesh.rotation.x += fv.rx * dt;
      fv.mesh.rotation.y += fv.ry * dt;

      if (fv.age > 1.4 || fv.y < -10) {
        this.fallingGroup.remove(fv.mesh);
        this.fallingVisuals.splice(i, 1);
      }
    }
  }

  private animateSpecialChildren(group: THREE.Group, elapsed: number, seed: number): void {
    const sp = group.userData.special;
    if (!sp) return;
    if (sp === 'bomb') {
      const spark = group.getObjectByName('bombSpark');
      if (spark) {
        spark.rotation.y += 0.14;
        spark.scale.setScalar(0.85 + Math.sin(elapsed * 28 + seed) * 0.35);
      }
    } else if (sp === 'rainbow') {
      const ring = group.getObjectByName('rainbowRing');
      if (ring) {
        ring.rotation.x = elapsed * 2.2 + seed;
        ring.rotation.y = elapsed * 1.7;
      }
    } else if (sp === 'lightning') {
      const r1 = group.getObjectByName('boltRing1');
      const r2 = group.getObjectByName('boltRing2');
      if (r1) r1.rotation.z = elapsed * 4.2 + seed;
      if (r2) r2.rotation.x = -elapsed * 5.1;
    } else if (sp === 'portal') {
      const r1 = group.getObjectByName('portalRing1');
      const r2 = group.getObjectByName('portalRing2');
      if (r1) r1.rotation.z = elapsed * 3.0 + seed;
      if (r2) {
        r2.rotation.z = -elapsed * 4.8;
        const s = 0.88 + Math.sin(elapsed * 6 + seed) * 0.14;
        r2.scale.setScalar(s);
      }
    } else if (sp === 'chameleon') {
      const halo = group.getObjectByName('chameleonHalo');
      if (halo) {
        halo.rotation.z = elapsed * 2.4 + seed;
        this.chameleonRingMat.color.setHSL((elapsed * 0.45) % 1, 0.9, 0.72);
      }
    }
  }
}
