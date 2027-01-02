// 地标（浮空岛/彩虹门/灯塔/风车谷/云朵鲸鱼）、穿环与星星、实例化植被与云层。
import * as THREE from 'three';
import { CONFIG } from './types';
import { SITES, forestDensity, getGroundHeight, getTerrainHeight, hash2, mulberry32 } from './noise';

export interface Collider {
  kind: 'sphere' | 'cylinder';
  x: number;
  y: number;
  z: number;
  r: number;
  yMin: number;
  yMax: number;
}

export interface LandmarkHint {
  id: string;
  name: string;
  emoji: string;
  position: THREE.Vector3;
}

class ResourceBag {
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }
  mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }
  lambert(color: number, emissive = 0x000000, emissiveIntensity = 0): THREE.MeshLambertMaterial {
    return this.mat(new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity, flatShading: true }));
  }
  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
  }
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

// 地标周围保持空旷，不种树
const EXCLUSIONS = [
  { x: SITES.spawn.x, z: SITES.spawn.z, r: 38 },
  { x: SITES.lighthouse.x, z: SITES.lighthouse.z, r: 28 },
  { x: SITES.windmill.x, z: SITES.windmill.z, r: 105 },
  { x: SITES.rainbow.x - 46, z: SITES.rainbow.z, r: 12 },
  { x: SITES.rainbow.x + 46, z: SITES.rainbow.z, r: 12 },
];

function inExclusion(x: number, z: number): boolean {
  for (const e of EXCLUSIONS) {
    const dx = x - e.x;
    const dz = z - e.z;
    if (dx * dx + dz * dz < e.r * e.r) return true;
  }
  return false;
}

// ───────────────────────────── 植被（每区块固定槽位的 InstancedMesh） ─────────────────────────────

const FLOWERS_PER_CHUNK = 26;

export class Vegetation {
  readonly group = new THREE.Group();
  readonly capacity: number;
  readonly treeX: Float32Array;
  readonly treeZ: Float32Array;
  readonly treeBase: Float32Array;
  readonly treeTop: Float32Array;
  readonly treeR: Float32Array;
  private readonly trunks: THREE.InstancedMesh;
  private readonly cones: THREE.InstancedMesh;
  private readonly conesTop: THREE.InstancedMesh;
  private readonly bushes: THREE.InstancedMesh;
  private readonly flowers: THREE.InstancedMesh;
  private readonly bag = new ResourceBag();
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly greens = [0x46bd55, 0x6cd46a, 0x3ba864, 0x86d64e].map((c) => new THREE.Color(c));
  private readonly autumn = [0xf2a541, 0xf37b5a, 0xe9c46a].map((c) => new THREE.Color(c));
  private readonly flowerColors = [0xffffff, 0xffe45e, 0xff9ebb, 0xb8e1ff].map((c) => new THREE.Color(c));

  constructor(slotCount: number) {
    this.capacity = slotCount * CONFIG.treesPerChunk;
    const cap = this.capacity;
    this.treeX = new Float32Array(cap);
    this.treeZ = new Float32Array(cap);
    this.treeBase = new Float32Array(cap);
    this.treeTop = new Float32Array(cap);
    this.treeR = new Float32Array(cap);
    const trunkGeo = this.bag.geo(new THREE.CylinderGeometry(0.32, 0.52, 2.2, 5));
    const coneGeo = this.bag.geo(new THREE.ConeGeometry(2.0, 3.6, 6));
    const coneTopGeo = this.bag.geo(new THREE.ConeGeometry(1.38, 3.0, 6));
    const bushGeo = this.bag.geo(new THREE.IcosahedronGeometry(1.9, 1));
    const flowerGeo = this.bag.geo(new THREE.IcosahedronGeometry(0.45, 0));
    this.trunks = new THREE.InstancedMesh(trunkGeo, this.bag.lambert(0x936243), cap);
    this.cones = new THREE.InstancedMesh(coneGeo, this.bag.lambert(0xffffff), cap);
    this.conesTop = new THREE.InstancedMesh(coneTopGeo, this.bag.lambert(0xffffff), cap);
    this.bushes = new THREE.InstancedMesh(bushGeo, this.bag.lambert(0xffffff), cap);
    for (const m of [this.trunks, this.cones, this.conesTop, this.bushes]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < cap; i++) {
        m.setMatrixAt(i, HIDDEN);
        m.setColorAt(i, this.greens[0]);
      }
      this.group.add(m);
    }

    const flowerCap = slotCount * FLOWERS_PER_CHUNK;
    this.flowers = new THREE.InstancedMesh(flowerGeo, this.bag.lambert(0xffffff, 0xffffff, 0.14), flowerCap);
    this.flowers.frustumCulled = false;
    this.flowers.receiveShadow = true;
    this.flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < flowerCap; i++) {
      this.flowers.setMatrixAt(i, HIDDEN);
      this.flowers.setColorAt(i, this.flowerColors[0]);
    }
    this.group.add(this.flowers);
  }

  assign = (slot: number, cx: number, cz: number): void => {
    const rng = mulberry32(hash2(cx, cz, 101));
    const size = CONFIG.chunkSize;
    const K = CONFIG.treesPerChunk;
    const d = this.dummy;
    for (let k = 0; k < K; k++) {
      const i = slot * K + k;
      const x = (cx + rng()) * size;
      const z = (cz + rng()) * size;
      const roll = rng();
      const s = 0.78 + rng() * 0.92;
      const rot = rng() * Math.PI * 2;
      const kind = rng();
      const tint = rng();
      const h = getTerrainHeight(x, z);
      if (h < 2.6 || h > 42 || roll > forestDensity(x, z) || inExclusion(x, z)) {
        this.trunks.setMatrixAt(i, HIDDEN);
        this.cones.setMatrixAt(i, HIDDEN);
        this.conesTop.setMatrixAt(i, HIDDEN);
        this.bushes.setMatrixAt(i, HIDDEN);
        this.treeR[i] = 0;
        continue;
      }
      d.rotation.set(0, rot, 0);
      d.scale.set(s, s, s);
      d.position.set(x, h + 1.1 * s - 0.3, z);
      d.updateMatrix();
      this.trunks.setMatrixAt(i, d.matrix);
      const palette = h > 28 ? this.autumn : this.greens;
      this.color.copy(palette[Math.floor(tint * palette.length) % palette.length]);
      let top: number;
      if (kind < 0.58) {
        // 两层叠塔松树，顶层略明亮
        d.position.set(x, h + 3.4 * s - 0.3, z);
        d.updateMatrix();
        this.cones.setMatrixAt(i, d.matrix);
        this.cones.setColorAt(i, this.color);

        d.rotation.set(0, rot + 0.5, 0);
        d.position.set(x, h + 5.2 * s - 0.3, z);
        d.updateMatrix();
        this.conesTop.setMatrixAt(i, d.matrix);
        this.color.offsetHSL(0, 0, 0.045);
        this.conesTop.setColorAt(i, this.color);

        this.bushes.setMatrixAt(i, HIDDEN);
        top = h + 6.8 * s;
      } else {
        d.position.set(x, h + 3.5 * s, z);
        d.scale.set(s * 1.1, s * 0.95, s * 1.1);
        d.updateMatrix();
        this.bushes.setMatrixAt(i, d.matrix);
        this.bushes.setColorAt(i, this.color);
        this.cones.setMatrixAt(i, HIDDEN);
        this.conesTop.setMatrixAt(i, HIDDEN);
        top = h + 5.4 * s;
      }
      this.treeX[i] = x;
      this.treeZ[i] = z;
      this.treeBase[i] = h;
      this.treeTop[i] = top;
      this.treeR[i] = 1.6 * s;
    }

    // 草坡彩色野花簇
    for (let f = 0; f < FLOWERS_PER_CHUNK; f++) {
      const i = slot * FLOWERS_PER_CHUNK + f;
      const fx = (cx + rng()) * size;
      const fz = (cz + rng()) * size;
      const fh = getTerrainHeight(fx, fz);
      const fs = 0.65 + rng() * 0.95;
      const frot = rng() * Math.PI * 2;
      const fcol = Math.floor(rng() * this.flowerColors.length);
      if (fh < 3.4 || fh > 24 || inExclusion(fx, fz)) {
        this.flowers.setMatrixAt(i, HIDDEN);
        continue;
      }
      d.position.set(fx, fh + 0.22 * fs, fz);
      d.rotation.set(0, frot, 0);
      d.scale.set(fs * 1.25, fs * 0.62, fs * 1.25);
      d.updateMatrix();
      this.flowers.setMatrixAt(i, d.matrix);
      this.flowers.setColorAt(i, this.flowerColors[fcol]);
    }

    for (const m of [this.trunks, this.cones, this.conesTop, this.bushes, this.flowers]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  };

  dispose(): void {
    for (const m of [this.trunks, this.cones, this.conesTop, this.bushes, this.flowers]) m.dispose();
    this.bag.dispose();
    this.group.removeFromParent();
  }
}

// ───────────────────────────── 云层（围绕玩家环绕平铺的 InstancedMesh） ─────────────────────────────

const CLOUD_COUNT = 64;
const PUFFS = 5;
const CLOUD_FIELD = 1500;

function wrap(v: number, size: number): number {
  const half = size / 2;
  return ((((v + half) % size) + size) % size) - half;
}

const CLOUD_VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  #ifdef USE_INSTANCING
    vec4 localPos = instanceMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #else
    vec4 localPos = vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
  #endif
  vec4 wp = modelMatrix * localPos;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CLOUD_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uBottomColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  vec3 n = normalize(vNormal);
  vec3 sun = normalize(uSunDir);
  float topMask = clamp(n.y * 0.55 + 0.5 + dot(n, sun) * 0.28, 0.0, 1.0);
  vec3 col = mix(uBottomColor, uTopColor, smoothstep(0.08, 0.92, topMask));
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - max(dot(viewDir, n), 0.0), 2.5) * max(dot(sun, -viewDir) * 0.5 + 0.5, 0.0);
  col += uSunColor * rim * 0.22;
  float dist = length(cameraPosition - vWorldPos);
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogFactor * 0.88, 0.0, 1.0));
  gl_FragColor = vec4(col, 0.96);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class CloudField {
  readonly mesh: THREE.InstancedMesh;
  private readonly bag = new ResourceBag();
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly base = new Float32Array(CLOUD_COUNT * 3);
  private readonly puff = new Float32Array(CLOUD_COUNT * PUFFS * 4);
  private readonly dummy = new THREE.Object3D();

  constructor() {
    const geo = this.bag.geo(new THREE.IcosahedronGeometry(1, 2));
    this.cloudMat = this.bag.mat(
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        uniforms: {
          uTopColor: { value: new THREE.Color(0xffffff) },
          uBottomColor: { value: new THREE.Color(0xc5e4ff) },
          uSunDir: { value: new THREE.Vector3(0.5, 0.92, 0.35).normalize() },
          uSunColor: { value: new THREE.Color(0xfff5e4) },
          uFogColor: { value: new THREE.Color(CONFIG.fogColor) },
          uFogDensity: { value: CONFIG.fogDensity },
        },
        transparent: true,
        depthWrite: true,
      }),
    );
    this.mesh = new THREE.InstancedMesh(geo, this.cloudMat, CLOUD_COUNT * PUFFS);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const rng = mulberry32(hash2(3, 9, 202));
    for (let c = 0; c < CLOUD_COUNT; c++) {
      this.base[c * 3] = (rng() - 0.5) * CLOUD_FIELD;
      this.base[c * 3 + 1] = 85 + rng() * 95;
      this.base[c * 3 + 2] = (rng() - 0.5) * CLOUD_FIELD;
      const scale = 0.8 + rng() * 1.2;
      for (let p = 0; p < PUFFS; p++) {
        const j = (c * PUFFS + p) * 4;
        this.puff[j] = (p - PUFFS / 2) * 5.5 * scale + (rng() - 0.5) * 3;
        this.puff[j + 1] = (rng() - 0.3) * 3 * scale;
        this.puff[j + 2] = (rng() - 0.5) * 7 * scale;
        this.puff[j + 3] = (4.5 + rng() * 4.5) * scale * (p === 2 ? 1.35 : 1);
      }
    }
  }

  updateLighting(
    topColor: THREE.Color,
    bottomColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    fogDensity: number,
  ): void {
    const u = this.cloudMat.uniforms;
    (u.uTopColor.value as THREE.Color).copy(topColor);
    (u.uBottomColor.value as THREE.Color).copy(bottomColor);
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uFogColor.value as THREE.Color).copy(fogColor);
    u.uFogDensity.value = fogDensity;
  }

  update(px: number, pz: number, t: number): void {
    const d = this.dummy;
    for (let c = 0; c < CLOUD_COUNT; c++) {
      const bx = this.base[c * 3] + t * 1.6;
      const by = this.base[c * 3 + 1];
      const bz = this.base[c * 3 + 2];
      const cx = px + wrap(bx - px, CLOUD_FIELD);
      const cz = pz + wrap(bz - pz, CLOUD_FIELD);
      for (let p = 0; p < PUFFS; p++) {
        const i = c * PUFFS + p;
        const j = i * 4;
        const s = this.puff[j + 3];
        d.position.set(cx + this.puff[j], by + this.puff[j + 1], cz + this.puff[j + 2]);
        d.scale.set(s, s * 0.7, s);
        d.rotation.set(0, 0, 0);
        d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.bag.dispose();
    this.mesh.removeFromParent();
  }
}

// ───────────────────────────── 星星与穿环 ─────────────────────────────

export type RingKind = 'ring' | 'route' | 'routeDone';

export interface CollectibleEvents {
  onStar(x: number, y: number, z: number): void;
  onRing(x: number, y: number, z: number, kind: RingKind): void;
}

const ROUTE_RINGS = 9;
const ROUTE_STARS = 16;
const RING_COLORS = [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff, 0xc77dff].map((c) => new THREE.Color(c));
const RING_PASSED = new THREE.Color(0xfff7d6);
const RING_NEXT = new THREE.Color(0xffc21a);

function createStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const spikes = 5;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? 1.3 : 0.58;
    const a = (i / (spikes * 2)) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.45,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 1,
  });
  g.center();
  return g;
}

export class Collectibles {
  readonly group = new THREE.Group();
  private readonly bag = new ResourceBag();
  private readonly dummy = new THREE.Object3D();
  private readonly collected = new Set<string>();
  // 星星
  private readonly starMesh: THREE.InstancedMesh;
  private readonly starCap: number;
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly sz: Float32Array;
  private readonly sPhase: Float32Array;
  private readonly sPop: Float32Array;
  /** 0=无 1=可收集 2=收集动画中 */
  private readonly sState: Uint8Array;
  private readonly sKey: string[];
  // 圆环
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly ringCap: number;
  private readonly chunkRingCount: number;
  private readonly rx: Float32Array;
  private readonly ry: Float32Array;
  private readonly rz: Float32Array;
  private readonly rYaw: Float32Array;
  private readonly rColor: Uint8Array;
  /** 0=无 1=未通过 2=已通过 */
  private readonly rState: Uint8Array;
  private readonly rKey: string[];
  private routeNext = 0;
  private routePassed = 0;
  private pulseTime = 0;

  constructor(
    slotCount: number,
    private readonly events: CollectibleEvents,
  ) {
    this.starCap = slotCount * CONFIG.starsPerChunk + ROUTE_STARS;
    const sc = this.starCap;
    this.sx = new Float32Array(sc);
    this.sy = new Float32Array(sc);
    this.sz = new Float32Array(sc);
    this.sPhase = new Float32Array(sc);
    this.sPop = new Float32Array(sc);
    this.sState = new Uint8Array(sc);
    this.sKey = new Array<string>(sc).fill('');
    const starMat = this.bag.mat(
      new THREE.MeshLambertMaterial({ color: 0xffe055, emissive: 0xffb800, emissiveIntensity: 0.85, flatShading: true }),
    );
    this.starMesh = new THREE.InstancedMesh(this.bag.geo(createStarGeometry()), starMat, sc);
    this.starMesh.frustumCulled = false;
    this.starMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < sc; i++) this.starMesh.setMatrixAt(i, HIDDEN);
    this.group.add(this.starMesh);

    this.chunkRingCount = slotCount;
    this.ringCap = slotCount + ROUTE_RINGS;
    const rc = this.ringCap;
    this.rx = new Float32Array(rc);
    this.ry = new Float32Array(rc);
    this.rz = new Float32Array(rc);
    this.rYaw = new Float32Array(rc);
    this.rColor = new Uint8Array(rc);
    this.rState = new Uint8Array(rc);
    this.rKey = new Array<string>(rc).fill('');
    const ringGeo = this.bag.geo(new THREE.TorusGeometry(CONFIG.ringRadius, 0.55, 8, 28));
    const ringMat = this.bag.mat(
      new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x6b6b6b, emissiveIntensity: 0.85, flatShading: true }),
    );
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, rc);
    this.ringMesh.frustumCulled = false;
    for (let i = 0; i < rc; i++) {
      this.ringMesh.setMatrixAt(i, HIDDEN);
      this.ringMesh.setColorAt(i, RING_COLORS[0]);
    }
    this.group.add(this.ringMesh);
    this.buildRoute();
  }

  get routeTotal(): number {
    return ROUTE_RINGS;
  }

  /** 出发台 → 彩虹门 的固定新手航线（圆环 + 星星小路） */
  private buildRoute(): void {
    const sx = SITES.spawn.x;
    const sz = SITES.spawn.z - 30;
    const ex = SITES.rainbow.x;
    const ez = SITES.rainbow.z + 30;
    const pathAt = (u: number, out: { x: number; z: number }) => {
      out.x = sx + (ex - sx) * u + Math.sin(u * Math.PI * 2) * 38;
      out.z = sz + (ez - sz) * u;
    };
    const p = { x: 0, z: 0 };
    const q = { x: 0, z: 0 };
    const heightAt = (u: number, x: number, z: number) =>
      Math.max(getGroundHeight(x, z) + 12, 20 + Math.sin(u * Math.PI) * 16);
    for (let j = 0; j < ROUTE_RINGS; j++) {
      const u = (j + 0.5) / ROUTE_RINGS;
      pathAt(u, p);
      pathAt(u + 0.01, q);
      const i = this.chunkRingCount + j;
      this.rx[i] = p.x;
      this.rz[i] = p.z;
      this.ry[i] = heightAt(u, p.x, p.z);
      this.rYaw[i] = Math.atan2(q.x - p.x, q.z - p.z);
      this.rColor[i] = j % RING_COLORS.length;
      this.rKey[i] = `route-${j}`;
      this.rState[i] = 1;
      this.writeRing(i, 1);
    }
    for (let s = 0; s < ROUTE_STARS; s++) {
      const u = (s + 1) / (ROUTE_STARS + 1);
      pathAt(u, p);
      const i = this.starCap - ROUTE_STARS + s;
      this.sx[i] = p.x;
      this.sz[i] = p.z;
      this.sy[i] = heightAt(u, p.x, p.z);
      this.sPhase[i] = s * 0.7;
      this.sKey[i] = `route-star-${s}`;
      this.sState[i] = 1;
    }
    this.refreshRouteNext();
  }

  assign = (slot: number, cx: number, cz: number): void => {
    const size = CONFIG.chunkSize;
    const rng = mulberry32(hash2(cx, cz, 303));
    const N = CONFIG.starsPerChunk;
    for (let k = 0; k < N; k++) {
      const i = slot * N + k;
      const x = (cx + 0.08 + rng() * 0.84) * size;
      const z = (cz + 0.08 + rng() * 0.84) * size;
      const y = getGroundHeight(x, z) + 7 + rng() * 26;
      const key = `${cx},${cz},${k}`;
      this.sx[i] = x;
      this.sy[i] = y;
      this.sz[i] = z;
      this.sPhase[i] = rng() * Math.PI * 2;
      this.sKey[i] = key;
      this.sState[i] = this.collected.has(key) ? 0 : 1;
      if (this.sState[i] === 0) this.starMesh.setMatrixAt(i, HIDDEN);
    }
    // 每个区块约 45% 概率出现一个圆环
    const i = slot;
    const roll = rng();
    const x = (cx + 0.2 + rng() * 0.6) * size;
    const z = (cz + 0.2 + rng() * 0.6) * size;
    const yawR = rng() * Math.PI * 2;
    const hR = 14 + rng() * 28;
    const colorR = Math.floor(rng() * RING_COLORS.length);
    const near = Math.abs(x - SITES.spawn.x) < 60 && Math.abs(z - SITES.spawn.z) < 60;
    if (roll < 0.45 && !near) {
      const key = `r${cx},${cz}`;
      this.rx[i] = x;
      this.rz[i] = z;
      this.ry[i] = getGroundHeight(x, z) + hR;
      this.rYaw[i] = yawR;
      this.rColor[i] = colorR;
      this.rKey[i] = key;
      this.rState[i] = this.collected.has(key) ? 2 : 1;
      this.writeRing(i, this.rState[i] === 2 ? 0.8 : 1);
    } else {
      this.rState[i] = 0;
      this.ringMesh.setMatrixAt(i, HIDDEN);
    }
    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
  };

  private writeRing(i: number, scale: number): void {
    const d = this.dummy;
    d.position.set(this.rx[i], this.ry[i], this.rz[i]);
    d.rotation.set(0, this.rYaw[i], 0);
    d.scale.set(scale, scale, scale);
    d.updateMatrix();
    this.ringMesh.setMatrixAt(i, d.matrix);
    const color =
      this.rState[i] === 2
        ? RING_PASSED
        : i - this.chunkRingCount === this.routeNext && i >= this.chunkRingCount
          ? RING_NEXT
          : RING_COLORS[this.rColor[i]];
    this.ringMesh.setColorAt(i, color);
    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
  }

  private refreshRouteNext(): void {
    const prev = this.routeNext;
    this.routeNext = -1;
    for (let j = 0; j < ROUTE_RINGS; j++) {
      if (this.rState[this.chunkRingCount + j] === 1) {
        this.routeNext = j;
        break;
      }
    }
    if (prev >= 0 && prev < ROUTE_RINGS) this.writeRing(this.chunkRingCount + prev, this.rState[this.chunkRingCount + prev] === 2 ? 0.8 : 1);
    if (this.routeNext >= 0) this.writeRing(this.chunkRingCount + this.routeNext, 1);
  }

  private collectStar(i: number): void {
    this.sState[i] = 2;
    this.sPop[i] = 0;
    this.collected.add(this.sKey[i]);
    this.events.onStar(this.sx[i], this.sy[i], this.sz[i]);
  }

  /** E 键互动：吸取附近星星，返回数量 */
  magnet(px: number, py: number, pz: number, radius: number): number {
    let n = 0;
    const r2 = radius * radius;
    for (let i = 0; i < this.starCap; i++) {
      if (this.sState[i] !== 1) continue;
      const dx = this.sx[i] - px;
      const dy = this.sy[i] - py;
      const dz = this.sz[i] - pz;
      if (dx * dx + dy * dy + dz * dz < r2) {
        this.collectStar(i);
        n++;
      }
    }
    return n;
  }

  update(t: number, dt: number, prev: THREE.Vector3, cur: THREE.Vector3): void {
    const d = this.dummy;
    const pick2 = CONFIG.starPickupRadius * CONFIG.starPickupRadius;
    for (let i = 0; i < this.starCap; i++) {
      const st = this.sState[i];
      if (st === 0) continue;
      if (st === 1) {
        const dx = cur.x - this.sx[i];
        const dy = cur.y - this.sy[i];
        const dz = cur.z - this.sz[i];
        if (dx * dx + dy * dy + dz * dz < pick2) this.collectStar(i);
      }
      const ph = this.sPhase[i];
      let s = 1.45;
      let lift = 0;
      if (this.sState[i] === 2) {
        this.sPop[i] += dt;
        const k = this.sPop[i] / 0.35;
        if (k >= 1) {
          this.sState[i] = 0;
          this.starMesh.setMatrixAt(i, HIDDEN);
          continue;
        }
        s = 1.45 * (1 + k * 0.9) * (1 - k * k);
        lift = k * 3;
      }
      d.position.set(this.sx[i], this.sy[i] + Math.sin(t * 2 + ph) * 0.6 + lift, this.sz[i]);
      d.rotation.set(0, t * 1.8 + ph, 0);
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.starMesh.setMatrixAt(i, d.matrix);
    }
    this.starMesh.instanceMatrix.needsUpdate = true;

    // 圆环：线段穿越圆环平面检测（来回都算）
    const R = CONFIG.ringRadius * 0.95;
    const reach = (CONFIG.ringRadius + 8) * (CONFIG.ringRadius + 8);
    for (let i = 0; i < this.ringCap; i++) {
      if (this.rState[i] !== 1) continue;
      const cx = this.rx[i];
      const cy = this.ry[i];
      const cz = this.rz[i];
      const dx1 = cur.x - cx;
      const dy1 = cur.y - cy;
      const dz1 = cur.z - cz;
      if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 > reach) continue;
      const nx = Math.sin(this.rYaw[i]);
      const nz = Math.cos(this.rYaw[i]);
      const s0 = (prev.x - cx) * nx + (prev.z - cz) * nz;
      const s1 = dx1 * nx + dz1 * nz;
      if (s0 === s1 || s0 * s1 > 0) continue;
      const k = s0 / (s0 - s1);
      const ix = prev.x + (cur.x - prev.x) * k - cx;
      const iy = prev.y + (cur.y - prev.y) * k - cy;
      const iz = prev.z + (cur.z - prev.z) * k - cz;
      if (ix * ix + iy * iy + iz * iz < R * R) this.passRing(i);
    }

    // 新手航线下一个环轻轻脉动
    this.pulseTime += dt;
    if (this.routeNext >= 0) {
      this.writeRing(this.chunkRingCount + this.routeNext, 1 + Math.sin(this.pulseTime * 5) * 0.1);
    }
  }

  private passRing(i: number): void {
    this.rState[i] = 2;
    this.collected.add(this.rKey[i]);
    this.writeRing(i, 0.8);
    let kind: RingKind = 'ring';
    if (i >= this.chunkRingCount) {
      this.routePassed++;
      this.refreshRouteNext();
      kind = this.routePassed >= ROUTE_RINGS ? 'routeDone' : 'route';
    }
    this.events.onRing(this.rx[i], this.ry[i], this.rz[i], kind);
  }

  dispose(): void {
    this.starMesh.dispose();
    this.ringMesh.dispose();
    this.bag.dispose();
    this.group.removeFromParent();
  }
}

// ───────────────────────────── 大型地标 ─────────────────────────────

interface FloatingIsland {
  group: THREE.Group;
  baseY: number;
  phase: number;
  collider: Collider;
  top: number;
}

interface Whale {
  group: THREE.Group;
  tail: THREE.Group;
  angle0: number;
  radius: number;
  height: number;
  speed: number;
  collider: Collider;
}

export class Landmarks {
  readonly group = new THREE.Group();
  readonly colliders: Collider[] = [];
  readonly hints: LandmarkHint[] = [];
  private readonly bag = new ResourceBag();
  private readonly islands: FloatingIsland[] = [];
  private readonly blades: THREE.Group[] = [];
  private readonly whales: Whale[] = [];
  private readonly windsocks: THREE.Group[] = [];
  private readonly windowMat: THREE.MeshStandardMaterial;
  private beamPivot: THREE.Group | null = null;
  private rainbowBaseY = 0;
  private rainbowCooldown = 0;
  private readonly whaleHint: THREE.Vector3;

  constructor() {
    this.windowMat = this.bag.mat(
      new THREE.MeshStandardMaterial({
        color: 0xffe89e,
        emissive: 0xffb703,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      }),
    );
    this.buildSpawnPad();
    this.buildRainbow();
    this.buildIslands();
    this.buildLighthouse();
    this.buildWindmills();
    this.whaleHint = new THREE.Vector3();
    this.buildWhales();
    this.hints.push({ id: 'whale', name: '云朵鲸鱼', emoji: '🐋', position: this.whaleHint });
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  getWaterfallBottom(out: THREE.Vector3): void {
    const main = this.islands[0];
    if (!main) return;
    out.set(main.group.position.x + 19, main.group.position.y - 29, main.group.position.z);
  }

  private buildSpawnPad(): void {
    const { x, z } = SITES.spawn;
    const h = getTerrainHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, h, z);
    // 木栈道双层平台 + 中心指南星徽
    this.mesh(this.bag.geo(new THREE.CylinderGeometry(9.6, 10.6, 1.1, 18)), this.bag.lambert(0xc58953), g, 0, 0.3, 0);
    this.mesh(this.bag.geo(new THREE.CylinderGeometry(6.6, 6.8, 1.18, 18)), this.bag.lambert(0xfff1c9), g, 0, 0.36, 0);
    this.mesh(this.bag.geo(new THREE.TorusGeometry(6.6, 0.24, 6, 24)), this.bag.lambert(0xffb703), g, 0, 0.96, 0).rotation.x = Math.PI / 2;
    const pole = this.bag.geo(new THREE.CylinderGeometry(0.16, 0.18, 6.2, 6));
    const flag = this.bag.geo(new THREE.ConeGeometry(1, 2.2, 3));
    flag.rotateZ(-Math.PI / 2);
    const lanternGeo = this.bag.geo(new THREE.SphereGeometry(0.38, 10, 8));
    const poleMat = this.bag.lambert(0xffffff);
    const flagColors = [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const px = Math.cos(a) * 8.6;
      const pz = Math.sin(a) * 8.6;
      this.mesh(pole, poleMat, g, px, 3.1, pz);
      this.mesh(flag, this.bag.lambert(flagColors[i], flagColors[i], 0.2), g, px + 1.1, 5.4, pz);
      this.mesh(lanternGeo, this.windowMat, g, px, 6.3, pz);
    }
    // 随风飘动的红白条纹风向袋
    const sockPole = this.mesh(this.bag.geo(new THREE.CylinderGeometry(0.14, 0.18, 7.6, 6)), poleMat, g, 9.2, 3.8, -3.5);
    const sockPivot = new THREE.Group();
    sockPivot.position.set(0, 3.5, 0);
    const sockRed = this.bag.lambert(0xff5a5f);
    const sockWhite = this.bag.lambert(0xffffff);
    for (let s = 0; s < 4; s++) {
      const seg = this.mesh(
        this.bag.geo(new THREE.CylinderGeometry(0.55 - s * 0.08, 0.63 - s * 0.08, 0.9, 8, 1, true)),
        s % 2 === 0 ? sockRed : sockWhite,
        sockPivot,
        0.5 + s * 0.88,
        0,
        0,
      );
      seg.rotation.z = Math.PI / 2;
    }
    sockPole.add(sockPivot);
    this.windsocks.push(sockPivot);

    this.group.add(g);
    this.hints.push({ id: 'home', name: '出发台', emoji: '🏠', position: new THREE.Vector3(x, h + 5, z) });
  }

  private buildRainbow(): void {
    const { x, z } = SITES.rainbow;
    const baseY = Math.max(getTerrainHeight(x, z), CONFIG.waterY) - 1.5;
    this.rainbowBaseY = baseY;
    const g = new THREE.Group();
    g.position.set(x, baseY, z);
    const colors = [0xff5a5f, 0xff9f43, 0xffd93d, 0x6bcb77, 0x4dd4ff, 0x4d7cff, 0xb57cff];
    colors.forEach((c, i) => {
      const geo = this.bag.geo(new THREE.TorusGeometry(46 - i * 1.6, 0.85, 6, 48, Math.PI));
      this.mesh(geo, this.bag.lambert(c, c, 0.45), g);
    });
    const puff = this.bag.geo(new THREE.IcosahedronGeometry(1, 1));
    const puffMat = this.bag.lambert(0xffffff, 0xffffff, 0.5);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const m = this.mesh(puff, puffMat, g, side * (41 + k * 2.5 - 3), 2 + (k % 2) * 2, (k - 1.5) * 3);
        m.scale.setScalar(4 + (k % 3));
      }
    }
    this.group.add(g);
    this.hints.push({ id: 'rainbow', name: '彩虹拱门', emoji: '🌈', position: new THREE.Vector3(x, baseY + 30, z) });
  }

  private buildIslands(): void {
    const rng = mulberry32(hash2(7, 7, 300));
    const rockGeo = this.bag.geo(new THREE.ConeGeometry(1, 1.7, 7, 1));
    rockGeo.rotateX(Math.PI);
    const capGeo = this.bag.geo(new THREE.CylinderGeometry(1.04, 1, 1, 7));
    const trunkGeo = this.bag.geo(new THREE.CylinderGeometry(0.3, 0.4, 2, 5));
    const crownGeo = this.bag.geo(new THREE.ConeGeometry(1.5, 3.6, 6));
    const fallGeo = this.bag.geo(new THREE.BoxGeometry(2.2, 1, 0.5));
    const rockMat = this.bag.lambert(0xb7825a);
    const capMat = this.bag.lambert(0x83d96e);
    const trunkMat = this.bag.lambert(0x9a6b4a);
    const crownMat = this.bag.lambert(0x4cbf56);
    const fallMat = this.bag.mat(
      new THREE.MeshLambertMaterial({ color: 0x9fe6ff, emissive: 0x9fe6ff, emissiveIntensity: 0.4, transparent: true, opacity: 0.75 }),
    );
    for (let i = 0; i < 6; i++) {
      const r = i === 0 ? 20 : 9 + rng() * 9;
      const ox = i === 0 ? 0 : (rng() - 0.5) * 150;
      const oz = i === 0 ? 0 : (rng() - 0.5) * 150;
      const x = SITES.islands.x + ox;
      const z = SITES.islands.z + oz;
      const ground = getGroundHeight(x, z);
      const baseY = Math.max(ground + r * 1.9 + 25, 62 + rng() * 50);
      const g = new THREE.Group();
      g.position.set(x, baseY, z);
      const rock = this.mesh(rockGeo, rockMat, g, 0, -r * 0.85, 0);
      rock.scale.setScalar(r);
      const cap = this.mesh(capGeo, capMat, g, 0, 0.2, 0);
      cap.scale.set(r, 1.4, r);
      const trees = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < trees; k++) {
        const a = rng() * Math.PI * 2;
        const rr = rng() * r * 0.6;
        const tx = Math.cos(a) * rr;
        const tz = Math.sin(a) * rr;
        this.mesh(trunkGeo, trunkMat, g, tx, 1.8, tz);
        this.mesh(crownGeo, crownMat, g, tx, 4.4, tz);
      }
      // 悬垂翠绿藤蔓
      const vineMat = this.bag.lambert(0x45b858);
      const vineGeo = this.bag.geo(new THREE.CylinderGeometry(0.24, 0.08, 1, 5));
      for (let v = 0; v < 5; v++) {
        const va = (v / 5) * Math.PI * 2 + rng() * 0.4;
        const len = 6 + rng() * 10;
        const vine = this.mesh(vineGeo, vineMat, g, Math.cos(va) * r * 0.92, -len * 0.5, Math.sin(va) * r * 0.92);
        vine.scale.y = len;
      }
      if (i === 0) {
        // 瀑布源头发光清泉池
        const pool = this.mesh(this.bag.geo(new THREE.CylinderGeometry(5.5, 5.5, 0.35, 16)), fallMat, g, r * 0.52, 0.95, 0);
        pool.castShadow = false;
        const fall = this.mesh(fallGeo, fallMat, g, r * 0.95, -14, 0);
        fall.scale.y = 30;
      }
      this.group.add(g);
      const collider: Collider = { kind: 'cylinder', x, y: baseY, z, r: r * 0.95, yMin: baseY - r * 1.4, yMax: baseY + 0.9 };
      this.colliders.push(collider);
      this.islands.push({ group: g, baseY, phase: rng() * Math.PI * 2, collider, top: 0.9 });
      if (i === 0) {
        this.hints.push({ id: 'islands', name: '浮空岛群', emoji: '🏝️', position: g.position });
      }
    }
  }

  private buildLighthouse(): void {
    const { x, z } = SITES.lighthouse;
    const base = getTerrainHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    this.mesh(this.bag.geo(new THREE.CylinderGeometry(7, 9, 3, 8)), this.bag.lambert(0xa7a9b4), g, 0, 0.5, 0);
    const red = this.bag.lambert(0xff4d4d);
    const white = this.bag.lambert(0xffffff);
    const iron = this.bag.lambert(0x3d405b);
    let y = 2;
    for (let i = 0; i < 6; i++) {
      const rb = 3.2 - i * 0.15;
      const rt = rb - 0.15;
      this.mesh(this.bag.geo(new THREE.CylinderGeometry(rt, rb, 3, 10)), i % 2 === 0 ? red : white, g, 0, y + 1.5, 0);
      y += 3;
    }
    // 灯塔底层小木门与暖光圆窗
    this.mesh(this.bag.geo(new THREE.BoxGeometry(1.5, 2.4, 0.5)), this.bag.lambert(0x8d5524), g, 0, 3.2, 3.05);
    const winGeo = this.bag.geo(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 10));
    winGeo.rotateX(Math.PI / 2);
    this.mesh(winGeo, this.windowMat, g, 0, 9.5, 2.75);
    this.mesh(winGeo, this.windowMat, g, 0, 15.5, 2.45);
    // 观景平台与铁艺护栏
    this.mesh(this.bag.geo(new THREE.CylinderGeometry(3.4, 3.4, 0.5, 12)), iron, g, 0, y + 0.25, 0);
    const rail = this.mesh(this.bag.geo(new THREE.TorusGeometry(3.25, 0.1, 6, 20)), iron, g, 0, y + 1.25, 0);
    rail.rotation.x = Math.PI / 2;
    const postGeo = this.bag.geo(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 5));
    for (let p = 0; p < 8; p++) {
      const pa = (p / 8) * Math.PI * 2;
      this.mesh(postGeo, iron, g, Math.cos(pa) * 3.25, y + 0.75, Math.sin(pa) * 3.25);
    }
    const lampMat = this.bag.mat(
      new THREE.MeshLambertMaterial({ color: 0xfff3a0, emissive: 0xffd34d, emissiveIntensity: 1.0, transparent: true, opacity: 0.92 }),
    );
    this.mesh(this.bag.geo(new THREE.CylinderGeometry(1.8, 1.8, 2.4, 10)), lampMat, g, 0, y + 1.7, 0);
    this.mesh(this.bag.geo(new THREE.ConeGeometry(2.5, 2.4, 10)), red, g, 0, y + 4.1, 0);
    this.mesh(this.bag.geo(new THREE.SphereGeometry(0.42, 10, 8)), this.bag.lambert(0xffd166), g, 0, y + 5.5, 0);
    const pivot = new THREE.Group();
    pivot.position.set(0, y + 1.7, 0);
    const beamGeo = this.bag.geo(new THREE.ConeGeometry(4, 42, 16, 1, true));
    beamGeo.translate(0, -21, 0);
    beamGeo.rotateZ(Math.PI / 2);
    const beamMat = this.bag.mat(
      new THREE.MeshBasicMaterial({
        color: 0xfff2a8,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.mesh(beamGeo, beamMat, pivot);
    this.mesh(beamGeo, beamMat, pivot).rotation.y = Math.PI;
    g.add(pivot);
    this.beamPivot = pivot;
    this.group.add(g);
    this.colliders.push({ kind: 'cylinder', x, y: base, z, r: 3.6, yMin: base - 4, yMax: base + y + 5.3 });
    this.hints.push({ id: 'lighthouse', name: '红白灯塔', emoji: '🗼', position: new THREE.Vector3(x, base + 20, z) });
  }

  private buildWindmills(): void {
    const rng = mulberry32(hash2(5, 1, 404));
    const baseGeo = this.bag.geo(new THREE.CylinderGeometry(2.45, 2.9, 2.4, 6));
    const towerGeo = this.bag.geo(new THREE.CylinderGeometry(1.3, 2.2, 13, 6));
    const capGeo = this.bag.geo(new THREE.ConeGeometry(2.1, 3, 6));
    const doorGeo = this.bag.geo(new THREE.BoxGeometry(1.1, 2.1, 0.4));
    const winGeo = this.bag.geo(new THREE.BoxGeometry(0.85, 0.95, 0.35));
    const hubGeo = this.bag.geo(new THREE.CylinderGeometry(0.6, 0.6, 1, 8));
    hubGeo.rotateX(Math.PI / 2);
    const sparGeo = this.bag.geo(new THREE.BoxGeometry(0.24, 8.6, 0.26));
    sparGeo.translate(0, 4.4, 0);
    const bladeGeo = this.bag.geo(new THREE.BoxGeometry(1.1, 7.2, 0.14));
    bladeGeo.translate(0.58, 4.8, 0);
    const stoneMat = this.bag.lambert(0xa7a9b4);
    const woodMat = this.bag.lambert(0x8d5524);
    const towerMat = this.bag.lambert(0xfff4dc);
    const capMat = this.bag.lambert(0xe56b6f);
    const hubMat = this.bag.lambert(0x6d597a);
    const bladeMats = [this.bag.lambert(0xffffff), this.bag.lambert(0xffb4c6)];
    const windYaw = 0.6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rng() * 0.5;
      const rr = 40 + rng() * 45;
      const x = SITES.windmill.x + Math.cos(a) * rr;
      const z = SITES.windmill.z + Math.sin(a) * rr;
      const h = getTerrainHeight(x, z);
      const g = new THREE.Group();
      g.position.set(x, h, z);
      g.rotation.y = windYaw;
      this.mesh(baseGeo, stoneMat, g, 0, 1.1, 0);
      this.mesh(towerGeo, towerMat, g, 0, 6.5, 0);
      this.mesh(doorGeo, woodMat, g, 0, 1.2, 2.25);
      this.mesh(winGeo, this.windowMat, g, 0, 7.8, -1.75);
      this.mesh(winGeo, this.windowMat, g, 0, 7.8, 1.75);
      this.mesh(capGeo, capMat, g, 0, 14.5, 0);
      this.mesh(hubGeo, hubMat, g, 0, 12.6, -2.1);
      const blades = new THREE.Group();
      blades.position.set(0, 12.6, -2.6);
      for (let k = 0; k < 4; k++) {
        const arm = new THREE.Group();
        arm.rotation.z = (k * Math.PI) / 2;
        this.mesh(sparGeo, woodMat, arm);
        this.mesh(bladeGeo, bladeMats[k % 2], arm);
        blades.add(arm);
      }
      blades.userData.speed = 0.6 + rng() * 0.8;
      g.add(blades);
      this.blades.push(blades);
      this.group.add(g);
      this.colliders.push({ kind: 'cylinder', x, y: h, z, r: 2.4, yMin: h - 2, yMax: h + 16 });
    }
    const hy = getTerrainHeight(SITES.windmill.x, SITES.windmill.z);
    this.hints.push({ id: 'windmill', name: '风车谷', emoji: '🍃', position: new THREE.Vector3(SITES.windmill.x, hy + 14, SITES.windmill.z) });
  }

  private buildWhales(): void {
    const sphere = this.bag.geo(new THREE.SphereGeometry(1, 12, 8));
    const fluke = this.bag.geo(new THREE.BoxGeometry(5, 0.4, 2.6));
    const fin = this.bag.geo(new THREE.BoxGeometry(4, 0.3, 1.8));
    const puff = this.bag.geo(new THREE.IcosahedronGeometry(1, 1));
    const bodyMat = this.bag.lambert(0x7fb2e5, 0x7fb2e5, 0.15);
    const bellyMat = this.bag.lambert(0xe8f4ff);
    const eyeMat = this.bag.lambert(0x1d2440);
    const blushMat = this.bag.lambert(0xff9fb5, 0xff9fb5, 0.3);
    const puffMat = this.bag.lambert(0xffffff, 0xffffff, 0.5);
    for (let i = 0; i < 3; i++) {
      const radius = 125 + i * 28;
      let maxGround = 0;
      for (let s = 0; s < 36; s++) {
        const a = (s / 36) * Math.PI * 2;
        maxGround = Math.max(maxGround, getGroundHeight(SITES.whales.x + Math.cos(a) * radius, SITES.whales.z + Math.sin(a) * radius));
      }
      const height = Math.max(105 + i * 14, maxGround + 38);
      const g = new THREE.Group();
      const body = this.mesh(sphere, bodyMat, g);
      body.scale.set(5, 4.2, 11);
      const belly = this.mesh(sphere, bellyMat, g, 0, -1.5, -0.5);
      belly.scale.set(4.2, 3, 9.5);
      const stalk = this.mesh(sphere, bodyMat, g, 0, 0.3, 10.5);
      stalk.scale.set(2, 1.8, 5);
      const tail = new THREE.Group();
      tail.position.set(0, 0.4, 14);
      for (const side of [-1, 1]) {
        const f = this.mesh(fluke, bodyMat, tail, side * 2.4, 0, 1);
        f.rotation.y = side * 0.45;
      }
      g.add(tail);
      for (const side of [-1, 1]) {
        const f = this.mesh(fin, bodyMat, g, side * 5, -1.6, -2.5);
        f.rotation.z = side * -0.45;
        const eye = this.mesh(sphere, eyeMat, g, side * 4.05, 0.7, -7.6);
        eye.scale.setScalar(0.55);
        const blush = this.mesh(sphere, blushMat, g, side * 3.95, -0.6, -6.6);
        blush.scale.set(0.3, 0.6, 0.9);
      }
      for (let k = 0; k < 5; k++) {
        const p = this.mesh(puff, puffMat, g, (k % 2 === 0 ? -1 : 1) * (3 + k), -5 - (k % 3), 18 + k * 4.5);
        p.scale.setScalar(3 + (k % 3) * 1.3);
      }
      this.group.add(g);
      const collider: Collider = { kind: 'sphere', x: 0, y: height, z: 0, r: 10, yMin: 0, yMax: 0 };
      this.colliders.push(collider);
      this.whales.push({ group: g, tail, angle0: (i / 3) * Math.PI * 2, radius, height, speed: 0.05 - i * 0.008, collider });
    }
  }

  setNightAmount(n: number): void {
    this.windowMat.emissiveIntensity = 0.25 + n * 1.35;
  }

  update(t: number, dt: number): void {
    this.rainbowCooldown = Math.max(0, this.rainbowCooldown - dt);
    for (const s of this.windsocks) {
      s.rotation.y = Math.sin(t * 1.4) * 0.25;
      s.rotation.z = Math.sin(t * 4.2) * 0.1;
    }
    for (const isl of this.islands) {
      const y = isl.baseY + Math.sin(t * 0.4 + isl.phase) * 1.5;
      isl.group.position.y = y;
      const dy = y - isl.collider.y;
      isl.collider.y = y;
      isl.collider.yMin += dy;
      isl.collider.yMax += dy;
    }
    for (const b of this.blades) b.rotation.z += dt * (b.userData.speed as number);
    if (this.beamPivot) this.beamPivot.rotation.y += dt * 0.8;
    for (let i = 0; i < this.whales.length; i++) {
      const w = this.whales[i];
      const a = w.angle0 + t * w.speed;
      const x = SITES.whales.x + Math.cos(a) * w.radius;
      const z = SITES.whales.z + Math.sin(a) * w.radius;
      const y = w.height + Math.sin(t * 0.5 + i) * 4;
      w.group.position.set(x, y, z);
      w.group.rotation.set(Math.sin(t * 0.5 + i) * 0.05, Math.PI - a, 0);
      w.tail.rotation.x = Math.sin(t * 1.6 + i) * 0.28;
      w.collider.x = x;
      w.collider.y = y;
      w.collider.z = z;
      if (i === 0) this.whaleHint.set(x, y, z);
    }
  }

  /** 彩虹门穿越检测（半圆平面 z = rainbow.z） */
  checkRainbowPass(prev: THREE.Vector3, cur: THREE.Vector3): boolean {
    if (this.rainbowCooldown > 0) return false;
    const az = SITES.rainbow.z;
    const s0 = prev.z - az;
    const s1 = cur.z - az;
    if (s0 === s1 || s0 * s1 > 0) return false;
    const k = s0 / (s0 - s1);
    const dx = prev.x + (cur.x - prev.x) * k - SITES.rainbow.x;
    const dy = prev.y + (cur.y - prev.y) * k - this.rainbowBaseY;
    if (dy > 0 && dx * dx + dy * dy < 36 * 36) {
      this.rainbowCooldown = 3;
      return true;
    }
    return false;
  }

  dispose(): void {
    this.bag.dispose();
    this.group.removeFromParent();
  }
}
