// 近景随风摇曳 3D 卡通草海（吉卜力风）：固定 2600 簇 InstancedMesh，随玩家移动无感滚动复用，零帧内分配。
import * as THREE from 'three';
import { CONFIG } from './types';
import { SITES, getTerrainHeight, hash2 } from './noise';

const GRID_SIDE = 42; // 42x42 = 1764 簇草丛（更饱满叶宽 + 更高低空帧率）
const CELL_SIZE = 3.5; // 覆盖玩家周围 147m x 147m 范围
const HALF_SPAN = (GRID_SIDE * CELL_SIZE) * 0.5;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

const GRASS_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
varying float vTip;
varying vec3 vWorldPos;
varying float vShade;
varying float vTint;

void main() {
  vTip = clamp(position.y / 1.35, 0.0, 1.0);
  #ifdef USE_INSTANCING
    vec4 wp0 = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec4 localPos = vec4(position, 1.0);
    // 吉卜力风吹草浪：低频大波浪 + 高频微风摇曳
    float gust = sin(wp0.x * 0.085 + wp0.z * 0.065 - uTime * 2.1) * 0.5 + 0.5;
    float sway = sin(uTime * 2.8 + wp0.x * 0.37 + wp0.z * 0.29) * 0.22 + gust * 0.34;
    float bend = vTip * vTip;
    localPos.x += sway * bend * 0.72;
    localPos.z += sway * bend * 0.45;
    vec4 wp = modelMatrix * instanceMatrix * localPos;
    vTint = fract(sin(wp0.x * 12.9898 + wp0.z * 78.233) * 43758.5453);
  #else
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vTint = 0.5;
  #endif
  vWorldPos = wp.xyz;
  vShade = clamp(0.65 + uSunDir.y * 0.4, 0.35, 1.15);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const GRASS_FRAG = /* glsl */ `
uniform vec3 uRootColor;
uniform vec3 uTipColor;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNight;
varying float vTip;
varying vec3 vWorldPos;
varying float vShade;
varying float vTint;

void main() {
  vec3 root = uRootColor * (0.9 + vTint * 0.2);
  vec3 tip = mix(uTipColor, uSunColor, 0.18 * (1.0 - uNight));
  vec3 col = mix(root, tip, smoothstep(0.08, 0.95, vTip)) * vShade;
  // 距离淡出到雾色，避免近景边缘突兀
  float dist = length(cameraPosition - vWorldPos);
  float edgeFade = smoothstep(82.0, 56.0, dist);
  if (edgeFade < 0.04) discard;
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
  gl_FragColor = vec4(col, edgeFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** 交叉三叶片草簇几何体（无贴图、极简面数、立体感强） */
function createTuftGeometry(): THREE.BufferGeometry {
  const blades = 3;
  const positions: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI + b * 0.15;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = 0.28;
    const h = 1.15 + (b % 2) * 0.34;
    const lean = 0.18;
    const ox = (b - 1) * 0.18;
    const oz = ((b % 2) - 0.5) * 0.16;
    // 单个尖叶三角形
    positions.push(
      ox - ca * w, 0, oz - sa * w,
      ox + ca * w, 0, oz + sa * w,
      ox + sa * lean, h, oz - ca * lean,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

export class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly dayRoot = new THREE.Color(0x3ea84d);
  private readonly dayTip = new THREE.Color(0xa6e864);
  private readonly sunsetRoot = new THREE.Color(0x52824c);
  private readonly sunsetTip = new THREE.Color(0xe5c46b);
  private readonly nightRoot = new THREE.Color(0x1f454f);
  private readonly nightTip = new THREE.Color(0x4b878c);
  private readonly curRoot = new THREE.Color(0x3ea84d);
  private readonly curTip = new THREE.Color(0xa6e864);
  private lastGX = Number.NaN;
  private lastGZ = Number.NaN;

  constructor() {
    this.geo = createTuftGeometry();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: GRASS_VERT,
      fragmentShader: GRASS_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.92, 0.35).normalize() },
        uSunColor: { value: new THREE.Color(0xfff5e4) },
        uRootColor: { value: new THREE.Color(0x3ea84d) },
        uTipColor: { value: new THREE.Color(0xa6e864) },
        uFogColor: { value: new THREE.Color(CONFIG.fogColor) },
        uFogDensity: { value: CONFIG.fogDensity },
        uNight: { value: 0 },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: true,
    });
    const cap = GRID_SIDE * GRID_SIDE;
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, HIDDEN);
  }

  setVisible(v: boolean): void {
    this.mesh.visible = v;
  }

  update(
    t: number,
    px: number,
    py: number,
    pz: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    fogDensity: number,
    nightAmount: number,
    isSunset: boolean,
  ): void {
    if (!this.mesh.visible) return;
    const u = this.mat.uniforms;
    u.uTime.value = t;
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uFogColor.value as THREE.Color).copy(fogColor);
    u.uFogDensity.value = fogDensity;
    u.uNight.value = nightAmount;

    if (nightAmount > 0.5) {
      this.curRoot.copy(this.nightRoot);
      this.curTip.copy(this.nightTip);
    } else if (isSunset) {
      this.curRoot.copy(this.sunsetRoot);
      this.curTip.copy(this.sunsetTip);
    } else {
      this.curRoot.copy(this.dayRoot);
      this.curTip.copy(this.dayTip);
    }
    (u.uRootColor.value as THREE.Color).copy(this.curRoot);
    (u.uTipColor.value as THREE.Color).copy(this.curTip);

    // 飞得太高时无需刷新地面草海矩阵
    if (py > 95) return;

    const gx = Math.floor(px / CELL_SIZE);
    const gz = Math.floor(pz / CELL_SIZE);
    if (gx === this.lastGX && gz === this.lastGZ) return;
    this.lastGX = gx;
    this.lastGZ = gz;

    const d = this.dummy;
    const startX = gx * CELL_SIZE - HALF_SPAN;
    const startZ = gz * CELL_SIZE - HALF_SPAN;
    let idx = 0;
    for (let iz = 0; iz < GRID_SIDE; iz++) {
      for (let ix = 0; ix < GRID_SIDE; ix++) {
        const cellX = gx + ix - (GRID_SIDE >> 1);
        const cellZ = gz + iz - (GRID_SIDE >> 1);
        const h1 = hash2(cellX, cellZ, 701);
        const jx = ((h1 & 255) / 255 - 0.5) * CELL_SIZE * 0.85;
        const jz = (((h1 >>> 8) & 255) / 255 - 0.5) * CELL_SIZE * 0.85;
        const wx = startX + ix * CELL_SIZE + jx;
        const wz = startZ + iz * CELL_SIZE + jz;
        const ground = getTerrainHeight(wx, wz);
        // 只在翠绿草坡与缓坡生长（排除水面、沙滩、陡崖、雪顶及出发台木栈道）
        const dSpawnX = wx - SITES.spawn.x;
        const dSpawnZ = wz - SITES.spawn.z;
        if (ground < 3.6 || ground > 29 || dSpawnX * dSpawnX + dSpawnZ * dSpawnZ < 12 * 12) {
          this.mesh.setMatrixAt(idx++, HIDDEN);
          continue;
        }
        const slopeX = Math.abs(getTerrainHeight(wx + 1.8, wz) - ground);
        const slopeZ = Math.abs(getTerrainHeight(wx, wz + 1.8) - ground);
        if (slopeX + slopeZ > 1.35) {
          this.mesh.setMatrixAt(idx++, HIDDEN);
          continue;
        }
        const scale = 0.85 + (((h1 >>> 16) & 255) / 255) * 0.75;
        const rot = (((h1 >>> 24) & 255) / 255) * Math.PI * 2;
        d.position.set(wx, ground - 0.08, wz);
        d.rotation.set(0, rot, 0);
        d.scale.set(scale, scale, scale);
        d.updateMatrix();
        this.mesh.setMatrixAt(idx++, d.matrix);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
