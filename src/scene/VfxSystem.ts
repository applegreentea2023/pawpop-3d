import * as THREE from 'three';
import { BUBBLE_COLORS } from '../game/levels';
import type { BubbleColor, SpecialTriggerEvent } from '../game/types';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  gravity: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  fade: boolean;
}

interface RingEffect {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  maxScale: number;
  zMove: number;
}

interface CustomEffect {
  obj: THREE.Object3D;
  age: number;
  life: number;
  onUpdate: (t: number, dt: number) => void;
}

export class VfxSystem {
  public group = new THREE.Group();

  private dropletGeo = new THREE.SphereGeometry(0.14, 8, 8);
  private starGeo = new THREE.OctahedronGeometry(0.13, 0);
  private shardGeo = new THREE.TetrahedronGeometry(0.18, 0);
  private ringGeo = new THREE.RingGeometry(0.32, 0.5, 32);
  private confettiGeo = new THREE.PlaneGeometry(0.24, 0.14);
  private leafGeo = new THREE.SphereGeometry(0.22, 8, 6);

  private particles: Particle[] = [];
  private rings: RingEffect[] = [];
  private customs: CustomEffect[] = [];

  private addParticle(
    geo: THREE.BufferGeometry,
    color: string | number,
    emissive: boolean,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    startScale: number,
    endScale = 0.05,
    gravity = 12
  ): void {
    const mat = emissive
      ? new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(1.8),
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      : new THREE.MeshStandardMaterial({
          color,
          roughness: 0.2,
          metalness: 0.1,
          transparent: true,
          opacity: 1,
        });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.group.add(mesh);

    this.particles.push({
      mesh,
      vx,
      vy,
      vz,
      rx: (Math.random() - 0.5) * 10,
      ry: (Math.random() - 0.5) * 10,
      gravity,
      age: 0,
      life,
      startScale,
      endScale,
      fade: true,
    });
  }

  private addRing(
    x: number,
    y: number,
    z: number,
    color: string | number,
    maxScale: number,
    life = 0.36
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.65),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.25);
    this.group.add(mesh);
    this.rings.push({ mesh, age: 0, life, maxScale, zMove: 0.4 });
  }

  public spawnPopExplosion(x: number, y: number, color: BubbleColor, intensity = 1): void {
    const meta = BUBBLE_COLORS[color];
    this.addRing(x, y, 0.3, meta.lightHex, 2.2 * intensity, 0.34);

    // Glossy jelly droplets
    const drops = Math.round(9 * intensity);
    for (let i = 0; i < drops; i++) {
      const ang = (Math.PI * 2 * i) / drops + (Math.random() - 0.5) * 0.4;
      const spd = (2.6 + Math.random() * 4.2) * intensity;
      this.addParticle(
        this.dropletGeo,
        i % 2 === 0 ? meta.hex : meta.lightHex,
        false,
        x,
        y,
        0.2,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd + 1.8,
        (Math.random() - 0.2) * 3.5,
        0.48 + Math.random() * 0.25,
        0.8 + Math.random() * 0.5,
        0.1,
        14
      );
    }

    // Glowing bloom star sparks!
    const stars = Math.round(7 * intensity);
    for (let i = 0; i < stars; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (3.4 + Math.random() * 5.2) * intensity;
      this.addParticle(
        this.starGeo,
        i % 2 === 0 ? '#ffffff' : meta.emissiveHex,
        true,
        x,
        y,
        0.42,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1 + Math.random() * 2.5,
        0.38 + Math.random() * 0.2,
        0.95 + Math.random() * 0.65,
        0.05,
        2
      );
    }
  }

  public spawnBounceSpark(x: number, y: number, color: BubbleColor): void {
    const meta = BUBBLE_COLORS[color];
    for (let i = 0; i < 6; i++) {
      this.addParticle(
        this.starGeo,
        meta.lightHex,
        true,
        x,
        y,
        0.4,
        (Math.random() - 0.5) * 4.5,
        1.5 + Math.random() * 3.5,
        Math.random() * 2,
        0.35,
        0.75,
        0.04,
        6
      );
    }
  }

  public spawnIceShatter(x: number, y: number): void {
    this.addRing(x, y, 0.45, '#b8f4ff', 2.4, 0.35);
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.25;
      const spd = 3.2 + Math.random() * 4.5;
      this.addParticle(
        this.shardGeo,
        i % 2 === 0 ? '#dcf9ff' : '#6ce0ff',
        true,
        x,
        y,
        0.45,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd + 1.5,
        1 + Math.random() * 3,
        0.55 + Math.random() * 0.2,
        1.1 + Math.random() * 0.5,
        0.1,
        10
      );
    }
  }

  public spawnBombExplosion(x: number, y: number): void {
    // Fiery expanding core sphere
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffae38').multiplyScalar(1.8),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(1.1, 20, 16), coreMat);
    core.position.set(x, y, 0.55);
    this.group.add(core);
    this.customs.push({
      obj: core,
      age: 0,
      life: 0.46,
      onUpdate: (t) => {
        core.scale.setScalar(0.35 + t * 2.5);
        coreMat.opacity = (1 - t) * 0.92;
        coreMat.color.setHex(t < 0.3 ? 0xfff08a : t < 0.65 ? 0xff7b24 : 0xff2e14).multiplyScalar(1.8);
      },
    });

    this.addRing(x, y, 0.6, '#fff099', 5.2, 0.42);
    this.addRing(x, y, 0.55, '#ff591e', 6.4, 0.54);

    // Embers!
    for (let i = 0; i < 30; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.2 + Math.random() * 9.5;
      this.addParticle(
        i % 3 === 0 ? this.dropletGeo : this.starGeo,
        i % 3 === 0 ? '#fff07c' : i % 3 === 1 ? '#ff7b24' : '#ff3324',
        true,
        x,
        y,
        0.4,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd + 1.5,
        (Math.random() - 0.1) * 4,
        0.5 + Math.random() * 0.35,
        1.15 + Math.random() * 0.8,
        0.05,
        9
      );
    }
  }

  public spawnLightningRow(y: number): void {
    const holder = new THREE.Group();
    const boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e8ffff').multiplyScalar(2.0),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const glowMat = new THREE.LineBasicMaterial({
      color: '#4de8ff',
      transparent: true,
      opacity: 1,
    });

    // Thick core glowing beam across the board
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 10.6, 10), boltMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, y, 0.65);
    holder.add(beam);

    // Two jagged electric arcs
    const buildPoints = () => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 18; i++) {
        const px = -5.2 + (i / 18) * 10.4;
        const py = y + (i === 0 || i === 18 ? 0 : (Math.random() - 0.5) * 0.85);
        pts.push(new THREE.Vector3(px, py, 0.72));
      }
      return pts;
    };

    const arc1 = new THREE.Line(new THREE.BufferGeometry().setFromPoints(buildPoints()), glowMat);
    const arc2 = new THREE.Line(new THREE.BufferGeometry().setFromPoints(buildPoints()), glowMat);
    holder.add(arc1, arc2);
    this.group.add(holder);

    this.customs.push({
      obj: holder,
      age: 0,
      life: 0.42,
      onUpdate: (t) => {
        boltMat.opacity = Math.max(0, 1 - t * 1.1);
        glowMat.opacity = Math.max(0, 1 - t);
        beam.scale.set(1 - t * 0.7, 1, 1 - t * 0.7);
        arc1.geometry.dispose();
        arc1.geometry = new THREE.BufferGeometry().setFromPoints(buildPoints());
        arc2.geometry.dispose();
        arc2.geometry = new THREE.BufferGeometry().setFromPoints(buildPoints());
      },
    });

    for (let i = 0; i < 20; i++) {
      const sx = -4.6 + Math.random() * 9.2;
      this.addParticle(
        this.starGeo,
        i % 2 === 0 ? '#ffffff' : '#40e8ff',
        true,
        sx,
        y,
        0.5,
        (Math.random() - 0.5) * 5,
        (Math.random() - 0.5) * 7,
        Math.random() * 2.5,
        0.35 + Math.random() * 0.2,
        1.0,
        0.04,
        4
      );
    }
  }

  public spawnRainbowBurst(x: number, y: number): void {
    const palette = ['#ff5c93', '#ffd230', '#32df8e', '#36c2ff', '#b06cff'];
    palette.forEach((hex, idx) => {
      this.addRing(x, y, 0.45 + idx * 0.04, hex, 3.4 + idx * 0.7, 0.42 + idx * 0.06);
    });

    for (let i = 0; i < 34; i++) {
      const ang = (Math.PI * 2 * i) / 34;
      const spd = 4.0 + Math.random() * 6.5;
      this.addParticle(
        this.starGeo,
        palette[i % palette.length],
        true,
        x,
        y,
        0.55,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        1 + Math.random() * 2.5,
        0.58 + Math.random() * 0.25,
        1.15,
        0.04,
        2
      );
    }
  }

  public spawnSpecialTrigger(trigger: SpecialTriggerEvent): void {
    if (trigger.type === 'bomb') {
      this.spawnBombExplosion(trigger.x, trigger.y);
      return;
    }
    if (trigger.type === 'lightning') {
      this.spawnLightningRow(trigger.y);
      return;
    }
    if (trigger.type === 'rainbow') {
      this.spawnRainbowBurst(trigger.x, trigger.y);
      return;
    }

    // Animal Ultimates!
    if (trigger.animalId === 'cat') {
      this.spawnCatPawUltimate(trigger.x, trigger.y);
    } else if (trigger.animalId === 'dog' && trigger.pathPoints) {
      this.spawnDogBeamUltimate(trigger.pathPoints);
    } else if (trigger.animalId === 'panda') {
      this.spawnPandaQuakeUltimate(trigger.y);
    } else if (trigger.animalId === 'penguin' && trigger.targets) {
      this.spawnPenguinStormUltimate(trigger.targets);
    } else if (trigger.animalId === 'snake' && trigger.pathPoints) {
      this.spawnSnakeSerpentUltimate(trigger.pathPoints);
    } else if (trigger.animalId === 'capybara') {
      this.spawnCapybaraWaveUltimate(trigger.y);
    } else if (trigger.animalId === 'fox' && trigger.pathPoints) {
      this.spawnDogBeamUltimate(trigger.pathPoints);
    } else if (trigger.animalId === 'owl' && trigger.targets) {
      this.spawnPenguinStormUltimate(trigger.targets);
    }
  }

  public spawnChainShatter(x: number, y: number): void {
    this.addRing(x, y, 0.5, '#ffe07d', 2.4, 0.32);
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.2;
      const spd = 3.0 + Math.random() * 4.2;
      this.addParticle(
        this.shardGeo,
        i % 2 === 0 ? '#dbe5f0' : '#ffcf54',
        true,
        x,
        y,
        0.5,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd + 1.8,
        1 + Math.random() * 2,
        0.48,
        0.95,
        0.08,
        12
      );
    }
  }

  public spawnPortalWarp(fromX: number, fromY: number, toX: number, toY: number): void {
    this.addRing(fromX, fromY, 0.5, '#c875ff', 2.8, 0.36);
    this.addRing(toX, toY, 0.5, '#66f2ff', 3.0, 0.4);
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12;
      this.addParticle(
        this.starGeo,
        i % 2 === 0 ? '#c875ff' : '#66f2ff',
        true,
        toX,
        toY,
        0.55,
        Math.cos(ang) * 4.5,
        Math.sin(ang) * 4.5,
        1.2,
        0.4,
        1.05,
        0.04,
        2
      );
    }
  }

  public spawnBossHit(x: number, y: number, defeated: boolean): void {
    if (defeated) {
      this.spawnBombExplosion(x, y);
      this.spawnRainbowBurst(x, y);
      return;
    }
    this.addRing(x, y, 0.58, '#ffd23f', 3.2, 0.35);
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2;
      this.addParticle(
        this.starGeo,
        '#ffe066',
        true,
        x,
        y,
        0.58,
        Math.cos(ang) * 5.0,
        Math.sin(ang) * 5.0,
        1.5,
        0.42,
        1.1,
        0.05,
        5
      );
    }
  }

  private spawnCapybaraWaveUltimate(y: number): void {
    const waveMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffbd3d').multiplyScalar(1.65),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const wave = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.0, 0.35), waveMat);
    wave.position.set(0, y - 0.5, 0.62);
    this.group.add(wave);
    this.customs.push({
      obj: wave,
      age: 0,
      life: 0.65,
      onUpdate: (t) => {
        wave.position.y = y - 0.8 + t * 2.6;
        waveMat.opacity = Math.max(0, 1 - t * 1.1);
      },
    });
    for (let i = 0; i < 24; i++) {
      this.addParticle(
        this.dropletGeo,
        i % 3 === 0 ? '#ffbc24' : '#74f0eb',
        true,
        -4.8 + Math.random() * 9.6,
        y - 0.4 + Math.random() * 1.2,
        0.65,
        (Math.random() - 0.5) * 6,
        3.2 + Math.random() * 5.5,
        1.5,
        0.65,
        1.2,
        0.1,
        9
      );
    }
  }

  private spawnSnakeSerpentUltimate(pathPoints: Array<{ x: number; y: number }>): void {
    if (pathPoints.length < 2) return;
    const vecPts = pathPoints.map((p) => new THREE.Vector3(p.x, p.y, 0.72));
    const curve = new THREE.CatmullRomCurve3(vecPts);
    const holder = new THREE.Group();

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#20f59d').multiplyScalar(1.75),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e8ffaa').multiplyScalar(2.0),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const outerTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.42, 10, false), outerMat);
    const innerTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.18, 8, false), innerMat);
    holder.add(outerTube, innerTube);

    // Cute glowing 3D Emerald Serpent Spirit Head zipping along the S-curve!
    const headMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#6effc8').multiplyScalar(2.1),
      toneMapped: false,
    });
    const spiritHead = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 14), headMat);
    spiritHead.scale.set(1.15, 0.95, 1.0);
    holder.add(spiritHead);

    // Shed emerald-gold stardust & jade blossoms along the curve
    for (let i = 0; i < pathPoints.length; i += 2) {
      const p = pathPoints[i];
      this.addParticle(
        i % 4 === 0 ? this.leafGeo : this.starGeo,
        i % 4 === 0 ? '#ffadd2' : i % 3 === 0 ? '#fff288' : '#26f5a0',
        true,
        p.x,
        p.y,
        0.75,
        (Math.random() - 0.5) * 6.5,
        (Math.random() - 0.5) * 6.5,
        1.5 + Math.random() * 2,
        0.55 + Math.random() * 0.25,
        1.2,
        0.04,
        2
      );
    }

    this.group.add(holder);
    this.customs.push({
      obj: holder,
      age: 0,
      life: 0.68,
      onUpdate: (t) => {
        const headT = Math.min(1, t / 0.62);
        const hp = curve.getPointAt(headT);
        spiritHead.position.copy(hp);
        spiritHead.visible = t < 0.72;
        outerMat.opacity = Math.max(0, 0.92 * (1 - t));
        innerMat.opacity = Math.max(0, 1 - t * 1.15);
      },
    });
  }

  private spawnCatPawUltimate(x: number, y: number): void {
    // Giant glowing pink 3D Cat Paw stamp!
    const pawGroup = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff70b8').multiplyScalar(1.75),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 14), mat);
    palm.scale.set(1.2, 0.9, 0.22);
    pawGroup.add(palm);
    for (const [tx, ty] of [
      [-1.05, 0.78],
      [-0.38, 1.24],
      [0.38, 1.24],
      [1.05, 0.78],
    ]) {
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), mat);
      toe.position.set(tx, ty, 0);
      toe.scale.set(1, 1.15, 0.22);
      pawGroup.add(toe);
    }
    pawGroup.position.set(x, y, 0.85);
    this.group.add(pawGroup);

    this.customs.push({
      obj: pawGroup,
      age: 0,
      life: 0.72,
      onUpdate: (t) => {
        const s = 0.4 + Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5) * 1.85;
        pawGroup.scale.setScalar(s);
        mat.opacity = Math.max(0, 1 - t * t);
      },
    });

    this.spawnBombExplosion(x, y);
    this.addRing(x, y, 0.72, '#ff85cb', 7.2, 0.6);
  }

  private spawnDogBeamUltimate(pathPoints: Array<{ x: number; y: number }>): void {
    const holder = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe052').multiplyScalar(1.8),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffffff').multiplyScalar(2.1),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = new THREE.Vector3(pathPoints[i].x, pathPoints[i].y, 0.65);
      const b = new THREE.Vector3(pathPoints[i + 1].x, pathPoints[i + 1].y, 0.65);
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len < 0.05) continue;

      const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, len, 12), mat);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, len, 10), innerMat);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      outer.position.copy(mid);
      outer.quaternion.copy(quat);
      inner.position.copy(mid);
      inner.quaternion.copy(quat);
      holder.add(outer, inner);

      // Golden burst particles along beam
      for (let s = 0; s < 12; s++) {
        const pt = a.clone().lerp(b, s / 12);
        this.addParticle(
          this.starGeo,
          s % 2 === 0 ? '#fff699' : '#ffae24',
          true,
          pt.x,
          pt.y,
          0.7,
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 6,
          2,
          0.45,
          1.2,
          0.04,
          1
        );
      }
    }

    this.group.add(holder);
    this.customs.push({
      obj: holder,
      age: 0,
      life: 0.58,
      onUpdate: (t) => {
        mat.opacity = Math.max(0, 1 - t);
        innerMat.opacity = Math.max(0, 1 - t * 1.15);
      },
    });
  }

  private spawnPandaQuakeUltimate(y: number): void {
    const waveMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#46f59e').multiplyScalar(1.7),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const wave = new THREE.Mesh(new THREE.BoxGeometry(11.0, 2.2, 0.35), waveMat);
    wave.position.set(0, y - 0.4, 0.6);
    this.group.add(wave);

    this.customs.push({
      obj: wave,
      age: 0,
      life: 0.62,
      onUpdate: (t) => {
        wave.position.y = y - 0.6 + t * 2.2;
        wave.scale.set(1 + t * 0.14, 1 - t * 0.35, 1);
        waveMat.opacity = Math.max(0, 1 - t * 1.05);
      },
    });

    // Swirling green bamboo leaves!
    for (let i = 0; i < 28; i++) {
      this.addParticle(
        this.leafGeo,
        i % 2 === 0 ? '#42f59b' : '#b7ff75',
        false,
        -4.8 + Math.random() * 9.6,
        y - 0.6 + Math.random() * 1.4,
        0.7,
        (Math.random() - 0.5) * 7,
        3.5 + Math.random() * 6.5,
        1.5 + Math.random() * 2.5,
        0.75 + Math.random() * 0.3,
        1.0,
        0.2,
        8
      );
    }
  }

  private spawnPenguinStormUltimate(targets: Array<{ x: number; y: number; color: BubbleColor }>): void {
    // Rotating giant glowing snowflake mandala at board center
    const mandala = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8aeaff').multiplyScalar(1.85),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < 6; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.2, 0.08), mat);
      arm.rotation.z = (i * Math.PI) / 6;
      mandala.add(arm);
    }
    mandala.position.set(0, 1.2, 0.72);
    this.group.add(mandala);

    this.customs.push({
      obj: mandala,
      age: 0,
      life: 0.85,
      onUpdate: (t, dt) => {
        mandala.rotation.z += dt * 4.5;
        mandala.scale.setScalar(0.3 + t * 1.35);
        mat.opacity = Math.max(0, 1 - t * t);
      },
    });

    // Ice beams hitting each frozen target!
    for (const target of targets) {
      this.spawnIceShatter(target.x, target.y);
      const a = new THREE.Vector3(0, 1.2, 0.72);
      const b = new THREE.Vector3(target.x, target.y, 0.52);
      const lineMat = new THREE.LineBasicMaterial({ color: '#9cf1ff', transparent: true, opacity: 0.95 });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), lineMat);
      this.group.add(line);
      this.customs.push({
        obj: line,
        age: 0,
        life: 0.5,
        onUpdate: (t) => {
          lineMat.opacity = Math.max(0, 1 - t);
        },
      });
    }
  }

  public spawnVictoryConfetti(): void {
    const palette = ['#ff5c93', '#ffd230', '#32df8e', '#36c2ff', '#b06cff', '#ff8a42'];
    for (let i = 0; i < 85; i++) {
      this.addParticle(
        this.confettiGeo,
        palette[i % palette.length],
        false,
        (Math.random() - 0.5) * 10,
        5.5 + Math.random() * 3.5,
        0.5 + Math.random() * 2.5,
        (Math.random() - 0.5) * 5.2,
        -1.5 + Math.random() * 4.5,
        (Math.random() - 0.5) * 2.5,
        2.6 + Math.random() * 1.4,
        1.25,
        0.7,
        4.2
      );
    }
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(sc);
      if (p.fade) {
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * t);
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.life) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.age / r.life;
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.25 + eased * r.maxScale);
      r.mesh.position.z += r.zMove * dt;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.92);
    }

    for (let i = this.customs.length - 1; i >= 0; i--) {
      const c = this.customs[i];
      c.age += dt;
      if (c.age >= c.life) {
        this.group.remove(c.obj);
        c.obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh || (child as THREE.Line).isLine) {
            const m = child as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material?.dispose();
          }
        });
        this.customs.splice(i, 1);
        continue;
      }
      c.onUpdate(c.age / c.life, dt);
    }
  }
}
