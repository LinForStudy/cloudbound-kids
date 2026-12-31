// 无限分块地形：固定 7x7 网格对象池，飞机跨区块时回收最远区块并原地重写顶点（不新建几何体）。
import * as THREE from 'three';
import { CONFIG } from './types';
import { getTerrainHeight, hash2 } from './noise';

export type ChunkAssignListener = (slot: number, cx: number, cz: number) => void;

interface Chunk {
  slot: number;
  cx: number;
  cz: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  queued: boolean;
}

// 生物群系色带：深水 → 浅水 → 浪花岸线 → 沙滩 → 翠绿草坡 → 暖色丘陵 → 岩石 → 雪顶
const STOPS: Array<{ h: number; c: THREE.Color }> = (
  [
    [-14, 0x26749e],
    [-2.2, 0x52c7d6],
    [-0.15, 0xcff7f5],
    [0.55, 0xf2e3a8],
    [2.6, 0xf7e9b5],
    [4.4, 0x7bd865],
    [14, 0x58c456],
    [24, 0xa2d45a],
    [35, 0xf2bf6d],
    [50, 0xd99b6c],
    [62, 0xcab8b0],
    [70, 0xffffff],
  ] as Array<[number, number]>
).map(([h, hex]) => ({ h, c: new THREE.Color(hex) }));

const CLIFF_WARM = new THREE.Color(0xb8967c);
const CLIFF_HIGH = new THREE.Color(0xa69b97);

/** 程序化生成无缝手绘水彩笔触/微颗粒贴图（消除地形纯色塑料感） */
function createPainterlyTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, size, size);
    // 柔和笔触色块（平铺包裹绘制保证无缝）
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rw = 8 + rand() * 24;
      const rh = 4 + rand() * 12;
      const ang = (rand() - 0.5) * 0.7;
      const v = Math.floor(228 + rand() * 26);
      ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.save();
          ctx.translate(x + ox, y + oy);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.ellipse(0, 0, rw, rh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function biomeColor(h: number, jitter: number, out: THREE.Color): void {
  const last = STOPS.length - 1;
  if (h <= STOPS[0].h) out.copy(STOPS[0].c);
  else if (h >= STOPS[last].h) out.copy(STOPS[last].c);
  else {
    for (let i = 0; i < last; i++) {
      const a = STOPS[i];
      const b = STOPS[i + 1];
      if (h < b.h) {
        out.copy(a.c).lerp(b.c, (h - a.h) / (b.h - a.h));
        break;
      }
    }
  }
  out.offsetHSL(0, 0, jitter);
}

const WATER_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vWorldPos;
void main() {
  vec2 p = vWorldPos.xz;
  float w1 = sin(p.x * 0.16 + uTime * 1.45) * cos(p.y * 0.14 - uTime * 1.15);
  float w2 = sin((p.x + p.y) * 0.27 - uTime * 2.1) * 0.5;
  float wave = w1 * 0.6 + w2 * 0.4;
  vec3 n = normalize(vec3(
    cos(p.x * 0.16 + uTime * 1.45) * 0.11 + cos((p.x + p.y) * 0.27 - uTime * 2.1) * 0.08,
    1.0,
    -sin(p.y * 0.14 - uTime * 1.15) * 0.11 + cos((p.x + p.y) * 0.27 - uTime * 2.1) * 0.08
  ));
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
  vec3 col = mix(uDeep, uShallow, clamp(0.42 + wave * 0.22 + fresnel * 0.48, 0.0, 1.0));
  vec3 halfDir = normalize(normalize(uSunDir) + viewDir);
  float spec = pow(max(dot(n, halfDir), 0.0), 72.0) * 0.85;
  float sparkle = smoothstep(0.72, 0.96, wave) * 0.22;
  // 《风之杖》风格卡通水波网纹泡沫
  vec2 cp = p * 0.19 + vec2(uTime * 0.45, -uTime * 0.35);
  float cell1 = abs(sin(cp.x + cos(cp.y * 1.15)) + cos(cp.y + sin(cp.x * 1.1)));
  float cell2 = abs(sin(cp.x * 1.4 - uTime * 0.6) + cos(cp.y * 1.3 + uTime * 0.5));
  float foamNet = smoothstep(0.18, 0.02, min(cell1, cell2)) * 0.2;
  float crest = smoothstep(0.68, 0.92, sin(p.x * 0.24 - uTime * 1.7) * cos(p.y * 0.21 + uTime * 1.3)) * 0.12;
  col += uSunColor * (spec + sparkle) + vec3(crest + foamNet);
  float dist = length(cameraPosition - vWorldPos);
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
  gl_FragColor = vec4(col, 0.84);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class ChunkManager {
  readonly group = new THREE.Group();
  readonly water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly chunks: Chunk[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly painterlyTex: THREE.CanvasTexture;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly indexAttr: THREE.BufferAttribute;
  private readonly uvAttr: THREE.BufferAttribute;
  private readonly queue: Chunk[] = [];
  private readonly listeners: ChunkAssignListener[] = [];
  private readonly lookup = new Map<number, Chunk>();
  private readonly color = new THREE.Color();
  private centerX = Number.NaN;
  private centerZ = Number.NaN;

  constructor() {
    const seg = CONFIG.chunkSegments;
    const size = CONFIG.chunkSize;
    const vcount = (seg + 1) * (seg + 1);
    this.painterlyTex = createPainterlyTexture();
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.painterlyTex,
      bumpMap: this.painterlyTex,
      bumpScale: 0.32,
      flatShading: true,
      roughness: 0.9,
      metalness: 0.02,
    });

    const uvs = new Float32Array(vcount * 2);
    let up = 0;
    for (let iz = 0; iz <= seg; iz++) {
      for (let ix = 0; ix <= seg; ix++) {
        uvs[up++] = ix / seg;
        uvs[up++] = iz / seg;
      }
    }
    this.uvAttr = new THREE.BufferAttribute(uvs, 2);

    const idx = new Uint16Array(seg * seg * 6);
    let p = 0;
    for (let iz = 0; iz < seg; iz++) {
      for (let ix = 0; ix < seg; ix++) {
        const a = iz * (seg + 1) + ix;
        const b = a + 1;
        const c = a + seg + 1;
        const d = c + 1;
        idx[p++] = a;
        idx[p++] = c;
        idx[p++] = b;
        idx[p++] = b;
        idx[p++] = c;
        idx[p++] = d;
      }
    }
    this.indexAttr = new THREE.BufferAttribute(idx, 1);

    const side = CONFIG.chunkRadius * 2 + 1;
    for (let i = 0; i < side * side; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
      geo.setAttribute('uv', this.uvAttr);
      geo.setIndex(this.indexAttr);
      // 固定包围球，重建时无需重新计算
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, 40, size / 2), 160);
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.chunks.push({ slot: i, cx: Number.NaN, cz: Number.NaN, mesh, queued: false });
    }

    const waterSize = size * (side + 3);
    const waterGeo = new THREE.PlaneGeometry(waterSize, waterSize, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(0x3baee0) },
        uShallow: { value: new THREE.Color(0x79e2f2) },
        uSunColor: { value: new THREE.Color(0xfff5e4) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.92, 0.35).normalize() },
        uFogColor: { value: new THREE.Color(CONFIG.fogColor) },
        uFogDensity: { value: CONFIG.fogDensity },
      },
      transparent: true,
      depthWrite: false,
    });
    this.water = new THREE.Mesh(waterGeo, this.waterMat);
    this.water.position.y = CONFIG.waterY;
    this.water.renderOrder = 1;
    this.group.add(this.water);
  }

  updateWater(
    t: number,
    deep: THREE.Color,
    shallow: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
    fogColor: THREE.Color,
    fogDensity: number,
  ): void {
    const u = this.waterMat.uniforms;
    u.uTime.value = t;
    (u.uDeep.value as THREE.Color).copy(deep);
    (u.uShallow.value as THREE.Color).copy(shallow);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uFogColor.value as THREE.Color).copy(fogColor);
    u.uFogDensity.value = fogDensity;
  }

  get slotCount(): number {
    return this.chunks.length;
  }

  onAssign(fn: ChunkAssignListener): void {
    this.listeners.push(fn);
  }

  /** 每帧调用；force=true 时一次性重建全部待处理区块（初始化/传送） */
  update(px: number, pz: number, force = false): void {
    const size = CONFIG.chunkSize;
    const ccx = Math.floor(px / size);
    const ccz = Math.floor(pz / size);
    if (ccx !== this.centerX || ccz !== this.centerZ) this.recenter(ccx, ccz);
    this.water.position.x = Math.round(px);
    this.water.position.z = Math.round(pz);

    let budget = force ? Infinity : CONFIG.rebuildsPerFrame;
    while (budget > 0 && this.queue.length > 0) {
      const c = this.queue.shift() as Chunk;
      c.queued = false;
      this.build(c);
      budget--;
    }
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  private recenter(ccx: number, ccz: number): void {
    this.centerX = ccx;
    this.centerZ = ccz;
    const R = CONFIG.chunkRadius;
    const free: Chunk[] = [];
    this.lookup.clear();
    for (const c of this.chunks) {
      if (Number.isNaN(c.cx) || Math.abs(c.cx - ccx) > R || Math.abs(c.cz - ccz) > R) free.push(c);
      else this.lookup.set(this.key(c.cx, c.cz), c);
    }
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const tx = ccx + dx;
        const tz = ccz + dz;
        if (this.lookup.has(this.key(tx, tz))) continue;
        const c = free.pop();
        if (!c) continue;
        c.cx = tx;
        c.cz = tz;
        c.mesh.visible = false;
        if (!c.queued) {
          c.queued = true;
          this.queue.push(c);
        }
      }
    }
    this.queue.sort(
      (a, b) =>
        Math.abs(a.cx - ccx) + Math.abs(a.cz - ccz) - (Math.abs(b.cx - ccx) + Math.abs(b.cz - ccz)),
    );
  }

  private build(c: Chunk): void {
    const seg = CONFIG.chunkSegments;
    const size = CONFIG.chunkSize;
    const step = size / seg;
    const geo = c.mesh.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const ca = col.array as Float32Array;
    const ox = c.cx * size;
    const oz = c.cz * size;
    let v = 0;
    for (let iz = 0; iz <= seg; iz++) {
      for (let ix = 0; ix <= seg; ix++) {
        const wx = ox + ix * step;
        const wz = oz + iz * step;
        const h = getTerrainHeight(wx, wz);
        pa[v * 3] = ix * step;
        pa[v * 3 + 1] = h;
        pa[v * 3 + 2] = iz * step;
        const jitter = ((hash2(Math.round(wx), Math.round(wz), 7) & 255) / 255 - 0.5) * 0.045;
        biomeColor(h, jitter, this.color);
        // 坡度感知悬崖岩石 + 山谷柔和明暗层次
        const hx = getTerrainHeight(wx + 2.4, wz) - h;
        const hz = getTerrainHeight(wx, wz + 2.4) - h;
        const slope = Math.sqrt(hx * hx + hz * hz) / 2.4;
        if (h > 2.2 && h < 66 && slope > 0.42) {
          const rockMix = Math.min(1, (slope - 0.42) / 0.55);
          this.color.lerp(h > 42 ? CLIFF_HIGH : CLIFF_WARM, rockMix * 0.85);
        }
        // 山脊微亮、山谷微暗的绘本感环境光层次
        if (h > 3 && h < 62) {
          const ridge = Math.min(0.04, Math.max(-0.04, (h - 16) * 0.0012));
          this.color.offsetHSL(0, 0, ridge);
        }
        ca[v * 3] = this.color.r;
        ca[v * 3 + 1] = this.color.g;
        ca[v * 3 + 2] = this.color.b;
        v++;
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    geo.computeVertexNormals();
    c.mesh.position.set(ox, 0, oz);
    c.mesh.visible = true;
    for (const fn of this.listeners) fn(c.slot, c.cx, c.cz);
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh.geometry.dispose();
    this.painterlyTex.dispose();
    this.material.dispose();
    this.water.geometry.dispose();
    this.water.material.dispose();
    this.group.removeFromParent();
  }
}
