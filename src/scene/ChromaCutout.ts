import * as THREE from 'three';
import type { AnimalId } from '../game/types';

export interface CropMap {
  scaleU: number;
  offsetU: number;
  scaleV: number;
  offsetV: number;
}

export interface AnimalCutout {
  texture: THREE.CanvasTexture;
  dataUrl: string;
  aspect: number; // width / height after tight crop
  cropMap: CropMap;
}

export type RigPartParent = 'body' | 'head';
export type RigPartRole =
  | 'leftPaw'
  | 'rightPaw'
  | 'leftFlipper'
  | 'rightFlipper'
  | 'tail'
  | 'leftEar'
  | 'rightEar'
  | 'sprout';

export interface RigPartLayer {
  id: string;
  role: RigPartRole;
  parent: RigPartParent;
  texture: THREE.CanvasTexture;
  pivotUv: THREE.Vector2; // cropped Three.js UV (u: left->right, v: bottom->top)
  zOffset: number;
  renderOrder: number;
}

export interface AnimalRigLayers {
  aspect: number;
  cropMap: CropMap;
  neckPivotUv: THREE.Vector2;
  bodyTex: THREE.CanvasTexture;
  headTex: THREE.CanvasTexture;
  parts: RigPartLayer[];
}

/**
 * Maps a normalized coordinate (ox, oy) from the original top-down image [0..1]
 * into Three.js cropped texture UV space (u: left->right, v: bottom->top).
 */
export function mapOrigToCroppedUv(ox: number, oy: number, m: CropMap): THREE.Vector2 {
  const u = ox * m.scaleU + m.offsetU;
  const v = 1.0 - (oy * m.scaleV + m.offsetV);
  return new THREE.Vector2(u, v);
}

/**
 * Maps normalized radii (rx, ry) from the original image into cropped UV space.
 */
export function mapOrigRadiusToCroppedUv(rx: number, ry: number, m: CropMap): THREE.Vector2 {
  return new THREE.Vector2(rx * m.scaleU, ry * m.scaleV);
}

const KEY_MODE: Record<AnimalId, 'green' | 'magenta'> = {
  cat: 'green',
  dog: 'green',
  bunny: 'green',
  panda: 'magenta',
  penguin: 'green',
  snake: 'magenta',
  capybara: 'green',
  fox: 'green',
  owl: 'green',
};

interface PartCutSpec {
  id: string;
  role: RigPartRole;
  parent: RigPartParent;
  pivot: [number, number]; // original normalized top-down [ox, oy]
  zOffset: number;
  renderOrder: number;
  // Cut region bounds in original normalized top-down coords; null = unbounded
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  // Direction toward body/head root for extra overlap so rotation never opens a seam
  inwardDir: 'left' | 'right' | 'down' | 'up';
}

interface SliceSpec {
  neckY: number;
  headCx: number;
  headRx: number;
  parts: PartCutSpec[];
}

// Verified silhouette cut regions in original 1024x1024 top-down normalized coordinates
const SLICE_SPECS: Partial<Record<AnimalId, SliceSpec>> = {
  cat: {
    neckY: 0.515,
    headCx: 0.49,
    headRx: 0.205,
    parts: [
      {
        id: 'rightPaw',
        role: 'rightPaw',
        parent: 'body',
        minX: 0.635,
        minY: 0.41,
        maxY: 0.6,
        pivot: [0.638, 0.545],
        zOffset: 0.025,
        renderOrder: 3,
        inwardDir: 'left',
      },
      {
        id: 'tail',
        role: 'tail',
        parent: 'body',
        minX: 0.655,
        minY: 0.6,
        maxY: 0.77,
        pivot: [0.655, 0.695],
        zOffset: -0.025,
        renderOrder: 1,
        inwardDir: 'left',
      },
    ],
  },
  dog: {
    neckY: 0.58,
    headCx: 0.5,
    headRx: 0.23,
    parts: [
      {
        id: 'tail',
        role: 'tail',
        parent: 'body',
        minX: 0.66,
        minY: 0.57,
        maxY: 0.78,
        pivot: [0.662, 0.71],
        zOffset: -0.025,
        renderOrder: 1,
        inwardDir: 'left',
      },
    ],
  },
  bunny: {
    neckY: 0.545,
    headCx: 0.498,
    headRx: 0.19,
    parts: [
      {
        id: 'leftEar',
        role: 'leftEar',
        parent: 'head',
        maxX: 0.348,
        minY: 0.27,
        maxY: 0.64,
        pivot: [0.345, 0.285],
        zOffset: -0.015,
        renderOrder: 3,
        inwardDir: 'right',
      },
      {
        id: 'rightEar',
        role: 'rightEar',
        parent: 'head',
        minX: 0.69,
        minY: 0.28,
        maxY: 0.64,
        pivot: [0.675, 0.295],
        zOffset: -0.015,
        renderOrder: 3,
        inwardDir: 'left',
      },
    ],
  },
  panda: {
    neckY: 0.56,
    headCx: 0.502,
    headRx: 0.205,
    parts: [
      {
        id: 'leftPaw',
        role: 'leftPaw',
        parent: 'body',
        maxX: 0.348,
        minY: 0.44,
        maxY: 0.63,
        pivot: [0.352, 0.585],
        zOffset: 0.025,
        renderOrder: 3,
        inwardDir: 'right',
      },
      {
        id: 'sprout',
        role: 'sprout',
        parent: 'head',
        minX: 0.42,
        maxX: 0.59,
        maxY: 0.248,
        pivot: [0.508, 0.242],
        zOffset: -0.015,
        renderOrder: 3,
        inwardDir: 'down',
      },
    ],
  },
  penguin: {
    neckY: 0.545,
    headCx: 0.496,
    headRx: 0.195,
    parts: [
      {
        id: 'leftFlipper',
        role: 'leftFlipper',
        parent: 'body',
        maxX: 0.318,
        minY: 0.5,
        maxY: 0.69,
        pivot: [0.32, 0.61],
        zOffset: 0.022,
        renderOrder: 3,
        inwardDir: 'right',
      },
      {
        id: 'rightFlipper',
        role: 'rightFlipper',
        parent: 'body',
        minX: 0.682,
        minY: 0.5,
        maxY: 0.69,
        pivot: [0.68, 0.61],
        zOffset: 0.022,
        renderOrder: 3,
        inwardDir: 'left',
      },
    ],
  },
  snake: {
    neckY: 0.545,
    headCx: 0.5,
    headRx: 0.195,
    parts: [],
  },
};

interface ProcessedCutoutRaw {
  croppedCanvas: HTMLCanvasElement;
  w: number;
  h: number;
  minX: number;
  minY: number;
  pad: number;
  cropMap: CropMap;
  aspect: number;
  cutout: AnimalCutout;
}

const rawCache = new Map<AnimalId, Promise<ProcessedCutoutRaw>>();
const cutoutCache = new Map<AnimalId, Promise<AnimalCutout>>();
const rigLayersCache = new Map<AnimalId, Promise<AnimalRigLayers>>();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

function makeCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function isKeyPixel(
  r: number,
  g: number,
  b: number,
  bgR: number,
  bgG: number,
  bgB: number,
  mode: 'green' | 'magenta'
): boolean {
  const dr = r - bgR;
  const dg = g - bgG;
  const db = b - bgB;
  const distSq = dr * dr + dg * dg + db * db;
  if (distSq < 92 * 92) return true;

  if (mode === 'green') {
    const dom = g - Math.max(r, b);
    return g > 92 && dom > 24;
  }
  const dom = Math.min(r, b) - g;
  return r > 92 && b > 92 && dom > 24;
}

function processChromaCutout(img: HTMLImageElement, mode: 'green' | 'magenta'): ProcessedCutoutRaw {
  const maxDim = 768;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Sample average of 4 corners for accurate JPEG chroma reference
  const sampleCorners = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const [cx, cy] of sampleCorners) {
    const idx = (cy * w + cx) * 4;
    bgR += data[idx];
    bgG += data[idx + 1];
    bgB += data[idx + 2];
  }
  bgR /= sampleCorners.length;
  bgG /= sampleCorners.length;
  bgB /= sampleCorners.length;

  // 1. Border-connected BFS flood fill (protects interior character pixels!)
  const bgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0;
  let qTail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (bgMask[p]) return;
    const i = p * 4;
    if (isKeyPixel(data[i], data[i + 1], data[i + 2], bgR, bgG, bgB, mode)) {
      bgMask[p] = 1;
      queue[qTail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (qHead < qTail) {
    const p = queue[qHead++];
    const x = p % w;
    const y = (p - x) / w;
    tryPush(x - 1, y);
    tryPush(x + 1, y);
    tryPush(x, y - 1);
    tryPush(x, y + 1);
  }

  // Zero out background pixels
  for (let p = 0; p < w * h; p++) {
    if (bgMask[p]) {
      data[p * 4 + 3] = 0;
    }
  }

  // 2. Two-pass edge distance check for chroma spill suppression & silky AA feathering
  for (let pass = 0; pass < 2; pass++) {
    const isOuterPass = pass === 0;
    const touchList: number[] = [];

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (bgMask[p]) continue;
        const nZero =
          data[(p - 1) * 4 + 3] === 0 ||
          data[(p + 1) * 4 + 3] === 0 ||
          data[(p - w) * 4 + 3] === 0 ||
          data[(p + w) * 4 + 3] === 0;
        if (nZero) touchList.push(p);
      }
    }

    for (const p of touchList) {
      const i = p * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      if (mode === 'green') {
        const spill = g - Math.max(r, b);
        if (spill > 0) {
          g = Math.min(g, Math.round((r + b) * 0.5 + 6));
          data[i + 1] = g;
          if (isOuterPass && spill > 16) {
            data[i + 3] = Math.round(data[i + 3] * Math.max(0.25, 1 - spill / 80));
          }
        }
      } else {
        const spill = Math.min(r, b) - g;
        if (spill > 0) {
          const cap = Math.round(g + 10);
          r = Math.min(r, Math.round((r + cap) * 0.5));
          b = Math.min(b, Math.round((b + cap) * 0.5));
          data[i] = r;
          data[i + 2] = b;
          if (isOuterPass && spill > 16) {
            data[i + 3] = Math.round(data[i + 3] * Math.max(0.25, 1 - spill / 80));
          }
        }
      }
    }
  }

  // Light inner spill cleanup without altering interior alpha
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (bgMask[p]) continue;
      const i = p * 4;
      if (mode === 'green') {
        const excess = data[i + 1] - Math.max(data[i], data[i + 2]);
        if (excess > 28) {
          data[i + 1] = Math.round(Math.max(data[i], data[i + 2]) + 10);
        }
      } else {
        const excess = Math.min(data[i], data[i + 2]) - data[i + 1];
        if (excess > 30) {
          const target = data[i + 1] + 12;
          data[i] = Math.min(data[i], target);
          data[i + 2] = Math.min(data[i + 2], target);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // 3. Tight-crop to non-transparent bounding box with 4% padding
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const pad = Math.round(Math.max(cropW, cropH) * 0.04);

  const out = document.createElement('canvas');
  out.width = cropW + pad * 2;
  out.height = cropH + pad * 2;
  const octx = out.getContext('2d', { willReadFrequently: true })!;
  octx.drawImage(work, minX, minY, cropW, cropH, pad, pad, cropW, cropH);

  const cropMap: CropMap = {
    scaleU: w / Math.max(1, out.width),
    offsetU: (-minX + pad) / Math.max(1, out.width),
    scaleV: h / Math.max(1, out.height),
    offsetV: (-minY + pad) / Math.max(1, out.height),
  };

  const aspect = out.width / Math.max(1, out.height);
  const texture = makeCanvasTexture(out);

  return {
    croppedCanvas: out,
    w,
    h,
    minX,
    minY,
    pad,
    cropMap,
    aspect,
    cutout: {
      texture,
      dataUrl: out.toDataURL('image/png'),
      aspect,
      cropMap,
    },
  };
}

function getProcessedRaw(animalId: AnimalId): Promise<ProcessedCutoutRaw> {
  const existing = rawCache.get(animalId);
  if (existing) return existing;

  const url = `./assets/animals/animal-${animalId}.jpg`;
  const mode = KEY_MODE[animalId];
  const promise = loadImage(url).then((img) => processChromaCutout(img, mode));
  rawCache.set(animalId, promise);
  return promise;
}

export function getAnimalCutout(animalId: AnimalId): Promise<AnimalCutout> {
  const existing = cutoutCache.get(animalId);
  if (existing) return existing;

  const promise = getProcessedRaw(animalId).then((raw) => raw.cutout);
  cutoutCache.set(animalId, promise);
  return promise;
}

function evalPartWeight(
  ox: number,
  oy: number,
  spec: PartCutSpec,
  fx: number,
  fy: number,
  inwardOverlapX: number,
  inwardOverlapY: number
): number {
  let w = 1;
  const minX = spec.minX !== undefined ? spec.minX - (spec.inwardDir === 'left' ? inwardOverlapX : 0) : undefined;
  const maxX = spec.maxX !== undefined ? spec.maxX + (spec.inwardDir === 'right' ? inwardOverlapX : 0) : undefined;
  const minY = spec.minY !== undefined ? spec.minY - (spec.inwardDir === 'up' ? inwardOverlapY : 0) : undefined;
  const maxY = spec.maxY !== undefined ? spec.maxY + (spec.inwardDir === 'down' ? inwardOverlapY : 0) : undefined;

  if (minX !== undefined) w *= smoothstep(minX - fx, minX + fx, ox);
  if (maxX !== undefined) w *= 1 - smoothstep(maxX - fx, maxX + fx, ox);
  if (minY !== undefined) w *= smoothstep(minY - fy, minY + fy, oy);
  if (maxY !== undefined) w *= 1 - smoothstep(maxY - fy, maxY + fy, oy);
  return w;
}

function sliceAnimalRigLayers(animalId: AnimalId, raw: ProcessedCutoutRaw): AnimalRigLayers {
  const spec = SLICE_SPECS[animalId];
  if (!spec) {
    throw new Error(`No 2D slice spec for animal: ${animalId}`);
  }
  const { croppedCanvas, w, h, minX, minY, pad, cropMap, aspect } = raw;
  const outW = croppedCanvas.width;
  const outH = croppedCanvas.height;

  const srcCtx = croppedCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcData = srcCtx.getImageData(0, 0, outW, outH).data;

  const bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = outW;
  bodyCanvas.height = outH;
  const bodyCtx = bodyCanvas.getContext('2d')!;
  const bodyImg = bodyCtx.createImageData(outW, outH);
  const bodyData = bodyImg.data;

  const headCanvas = document.createElement('canvas');
  headCanvas.width = outW;
  headCanvas.height = outH;
  const headCtx = headCanvas.getContext('2d')!;
  const headImg = headCtx.createImageData(outW, outH);
  const headData = headImg.data;

  const partBuffers = spec.parts.map((p) => {
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(outW, outH);
    return { spec: p, canvas: c, ctx, img, data: img.data };
  });

  // Feather half-widths in original normalized coords (~10px feather, ~8px inward root overlap)
  const partFx = 5 / Math.max(1, w);
  const partFy = 5 / Math.max(1, h);
  const overlapX = 8 / Math.max(1, w);
  const overlapY = 8 / Math.max(1, h);

  // Split every pixel into non-part head/body layers and softly feathered rigid parts
  for (let y = 0; y < outH; y++) {
    const oy = (y - pad + minY) / h;
    for (let x = 0; x < outW; x++) {
      const i = (y * outW + x) * 4;
      const a = srcData[i + 3];
      if (a === 0) continue;

      const r = srcData[i];
      const g = srcData[i + 1];
      const b = srcData[i + 2];
      const ox = (x - pad + minX) / w;

      // Compute part masks (sample has soft inward overlap so rotating never leaves gaps)
      let maxCutWeight = 0;
      for (let pi = 0; pi < partBuffers.length; pi++) {
        const pb = partBuffers[pi];
        const sampleW = evalPartWeight(ox, oy, pb.spec, partFx, partFy, overlapX, overlapY);
        if (sampleW > 0.004) {
          pb.data[i] = r;
          pb.data[i + 1] = g;
          pb.data[i + 2] = b;
          pb.data[i + 3] = Math.round(a * sampleW);
        }
        const cutW = evalPartWeight(ox, oy, pb.spec, partFx, partFy, 0, 0);
        if (cutW > maxCutWeight) maxCutWeight = cutW;
      }

      const baseRemain = 1 - maxCutWeight;
      if (baseRemain <= 0.004) continue;

      // Smooth curved chin seam separating head & body (~3px AA feather)
      const dxNorm = Math.min(1, Math.abs(ox - spec.headCx) / Math.max(0.05, spec.headRx));
      const chinY = spec.neckY + 0.016 * Math.cos(dxNorm * Math.PI * 0.5);
      const chinPy = chinY * h - minY + pad;

      const headW = smoothstep(chinPy + 1.5, chinPy - 1.5, y) * baseRemain;
      const bodyW = (1 - smoothstep(chinPy + 1.5, chinPy - 1.5, y)) * baseRemain;

      if (headW > 0.004) {
        headData[i] = r;
        headData[i + 1] = g;
        headData[i + 2] = b;
        headData[i + 3] = Math.round(a * headW);
      }
      if (bodyW > 0.004) {
        bodyData[i] = r;
        bodyData[i + 1] = g;
        bodyData[i + 2] = b;
        bodyData[i + 3] = Math.round(a * bodyW);
      }
    }
  }

  // 24px upward fur-matched neck-collar fill on body layer so head tilt/nod never exposes a gap
  const collarHeight = 24;
  for (let x = 0; x < outW; x++) {
    const ox = (x - pad + minX) / w;
    if (Math.abs(ox - spec.headCx) > spec.headRx * 0.72) continue;

    const dxNorm = Math.min(1, Math.abs(ox - spec.headCx) / Math.max(0.05, spec.headRx));
    const chinY = spec.neckY + 0.016 * Math.cos(dxNorm * Math.PI * 0.5);
    const chinPy = chinY * h - minY + pad;
    const sampleY = Math.max(0, Math.min(outH - 1, Math.round(chinPy + 5)));
    const si = (sampleY * outW + x) * 4;
    const sa = bodyData[si + 3];
    if (sa <= 40) continue;

    // Darken slightly (0.88) for a natural soft Pixar chin shadow
    const cr = Math.round(bodyData[si] * 0.88);
    const cg = Math.round(bodyData[si + 1] * 0.88);
    const cb = Math.round(bodyData[si + 2] * 0.88);

    const startY = Math.max(0, Math.round(chinPy - collarHeight));
    const endY = Math.min(outH - 1, Math.round(chinPy + 1));
    for (let y = startY; y <= endY; y++) {
      const i = (y * outW + x) * 4;
      const existingA = bodyData[i + 3];
      const fade = smoothstep(chinPy - collarHeight, chinPy - 2, y);
      const collarA = Math.round(sa * fade);
      if (collarA > existingA) {
        bodyData[i] = cr;
        bodyData[i + 1] = cg;
        bodyData[i + 2] = cb;
        bodyData[i + 3] = collarA;
      }
    }
  }

  bodyCtx.putImageData(bodyImg, 0, 0);
  headCtx.putImageData(headImg, 0, 0);

  const parts: RigPartLayer[] = partBuffers.map((pb) => {
    pb.ctx.putImageData(pb.img, 0, 0);
    return {
      id: pb.spec.id,
      role: pb.spec.role,
      parent: pb.spec.parent,
      texture: makeCanvasTexture(pb.canvas),
      pivotUv: mapOrigToCroppedUv(pb.spec.pivot[0], pb.spec.pivot[1], cropMap),
      zOffset: pb.spec.zOffset,
      renderOrder: pb.spec.renderOrder,
    };
  });

  return {
    aspect,
    cropMap,
    neckPivotUv: mapOrigToCroppedUv(spec.headCx, spec.neckY, cropMap),
    bodyTex: makeCanvasTexture(bodyCanvas),
    headTex: makeCanvasTexture(headCanvas),
    parts,
  };
}

export function getAnimalRigLayers(animalId: AnimalId): Promise<AnimalRigLayers> {
  const existing = rigLayersCache.get(animalId);
  if (existing) return existing;

  const promise = getProcessedRaw(animalId).then((raw) => sliceAnimalRigLayers(animalId, raw));
  rigLayersCache.set(animalId, promise);
  return promise;
}
