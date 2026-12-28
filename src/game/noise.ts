// 种子噪声与地形高度单一真源：地形网格、植被、星星、防穿地全部调用 getTerrainHeight。
import { CONFIG, smoothstep } from './types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, z: number, salt = 0): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul((salt + CONFIG.seed) | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const GRAD = [1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1];
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

/** 种子 2D Simplex 噪声，输出约 [-1, 1] */
export class Simplex2D {
  private readonly perm = new Uint8Array(512);

  constructor(seed: number) {
    const rng = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  noise(xin: number, yin: number): number {
    const perm = this.perm;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n0 = 0;
    let n1 = 0;
    let n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = (perm[ii + perm[jj]] & 7) * 2;
      t0 *= t0;
      n0 = t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = (perm[ii + i1 + perm[jj + j1]] & 7) * 2;
      t1 *= t1;
      n1 = t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      const g = (perm[ii + 1 + perm[jj + 1]] & 7) * 2;
      t2 *= t2;
      n2 = t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2);
    }
    return 70 * (n0 + n1 + n2);
  }
}

const simplexA = new Simplex2D(CONFIG.seed);
const simplexB = new Simplex2D(CONFIG.seed ^ 0x5bd1e995);

export function fbm(n: Simplex2D, x: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += n.noise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** 固定地标位置（与地形塑形共用，保证地标和地面严丝合缝） */
export const SITES = {
  spawn: { x: 0, z: 70 },
  rainbow: { x: -30, z: -200 },
  islands: { x: 190, z: -170 },
  lighthouse: { x: -250, z: 110 },
  windmill: { x: 260, z: 170 },
  whales: { x: 0, z: -60 },
} as const;

interface Zone {
  x: number;
  z: number;
  inner: number;
  outer: number;
  h: number;
  jitter: number;
}

// 顺序有意义：先挖灯塔泻湖，再堆出小岛
const ZONES: Zone[] = [
  { x: SITES.spawn.x, z: SITES.spawn.z, inner: 40, outer: 130, h: 7, jitter: 1.5 },
  { x: SITES.rainbow.x, z: SITES.rainbow.z, inner: 60, outer: 120, h: 5, jitter: 1.5 },
  { x: SITES.windmill.x, z: SITES.windmill.z, inner: 70, outer: 160, h: 10, jitter: 3 },
  { x: SITES.lighthouse.x, z: SITES.lighthouse.z, inner: 70, outer: 150, h: -6, jitter: 1 },
  { x: SITES.lighthouse.x, z: SITES.lighthouse.z, inner: 14, outer: 32, h: 4.5, jitter: 0.4 },
];

/** 地形高度单一真源（确定性、无分配） */
export function getTerrainHeight(x: number, z: number): number {
  const continent = fbm(simplexA, x * 0.0021, z * 0.0021, 4);
  const detail = fbm(simplexB, x * 0.012 + 31.7, z * 0.012 - 12.3, 3);
  let h = continent * 36 + 9 + detail * 4.5;
  const mMask = smoothstep(0.05, 0.55, fbm(simplexB, x * 0.0012 - 50.3, z * 0.0012 + 80.1, 3));
  if (mMask > 0) {
    const r = 1 - Math.abs(simplexA.noise(x * 0.0065 + 7.7, z * 0.0065 - 3.3));
    h += mMask * (r * r * 78 + 16);
  }
  for (let i = 0; i < ZONES.length; i++) {
    const zn = ZONES[i];
    const dx = x - zn.x;
    const dz = z - zn.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < zn.outer) {
      const w = 1 - smoothstep(zn.inner, zn.outer, d);
      h += (zn.h + detail * zn.jitter - h) * w;
    }
  }
  return h;
}

/** 地面或水面（取高者），用于托底与地面光斑 */
export function getGroundHeight(x: number, z: number): number {
  const h = getTerrainHeight(x, z);
  return h > CONFIG.waterY ? h : CONFIG.waterY;
}

/** 森林密度 [0.15, 0.7] */
export function forestDensity(x: number, z: number): number {
  return 0.15 + 0.55 * smoothstep(-0.2, 0.5, fbm(simplexB, x * 0.006 + 200, z * 0.006 - 140, 2));
}
