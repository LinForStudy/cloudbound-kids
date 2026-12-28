// 童话天空生态与氛围系统：昼夜空气微粒（晴空微尘/晚霞暖光/星夜萤火虫）、高速气流丝线、彩色热气球、盘旋海鸥与瀑布水雾。
import * as THREE from 'three';
import { CONFIG, clamp } from './types';
import { SITES, getGroundHeight, hash2, mulberry32 } from './noise';
import { ParticlePool } from './particles';

const MOTE_COUNT = 220;
const MOTE_SPAN_XZ = 150;
const MOTE_SPAN_Y = 58;

const MOTE_VERT = /* glsl */ `
attribute float aPhase;
attribute float aSize;
uniform float uTime;
uniform float uScale;
uniform float uNight;
varying float vAlpha;
void main() {
  float pulse = 0.5 + 0.5 * sin(uTime * (1.8 + uNight * 2.0) + aPhase);
  vAlpha = mix(0.28 + pulse * 0.28, 0.35 + pulse * 0.65, uNight);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float distFade = smoothstep(95.0, 22.0, -mv.z);
  vAlpha *= distFade;
  gl_PointSize = aSize * (1.0 + uNight * 0.65) * uScale / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.08, d) * vAlpha;
  if (a < 0.01) discard;
  vec3 col = uColor + (1.0 - smoothstep(0.0, 0.25, d)) * 0.45;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STREAK_COUNT = 22;

function wrap(v: number, size: number): number {
  const half = size * 0.5;
  return ((((v + half) % size) + size) % size) - half;
}

interface Balloon {
  group: THREE.Group;
  x0: number;
  y0: number;
  z0: number;
  phase: number;
  driftR: number;
}

interface Gull {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  cx: number;
  cz: number;
  radius: number;
  height: number;
  angle0: number;
  speed: number;
  flapPhase: number;
}

export class Atmosphere {
  readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  // 1. 昼夜微粒（阳光微尘 / 晚霞微光 / 星夜萤火虫）
  private readonly motePoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly moteBase = new Float32Array(MOTE_COUNT * 3);
  private readonly motePos = new Float32Array(MOTE_COUNT * 3);
  private readonly motePhase = new Float32Array(MOTE_COUNT);
  private readonly motePosAttr: THREE.BufferAttribute;
  private readonly dayMoteColor = new THREE.Color(0xfff9db);
  private readonly sunsetMoteColor = new THREE.Color(0xffd08a);
  private readonly nightMoteColor = new THREE.Color(0xc8ff6b);
  private readonly curMoteColor = new THREE.Color(0xfff9db);

  // 2. 高速气流丝线
  private readonly streaks: THREE.InstancedMesh;
  private readonly streakMat: THREE.MeshBasicMaterial;
  private readonly streakOffsets = new Float32Array(STREAK_COUNT * 4);
  private readonly dummy = new THREE.Object3D();
  private readonly right = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly localUp = new THREE.Vector3();
  private readonly lookPos = new THREE.Vector3();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  // 3. 彩色热气球
  private readonly balloons: Balloon[] = [];

  // 4. 海岸盘旋海鸥
  private readonly gulls: Gull[] = [];

  // 5. 浮空岛瀑布水雾
  private readonly mist: ParticlePool;
  private readonly mistOrigin = new THREE.Vector3();
  private readonly mistColor = new THREE.Color(0xeefaff);
  private mistAcc = 0;

  constructor() {
    // —— 空气微粒 ——
    const rng = mulberry32(hash2(19, 41, 888));
    const sizes = new Float32Array(MOTE_COUNT);
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.moteBase[i * 3] = (rng() - 0.5) * MOTE_SPAN_XZ;
      this.moteBase[i * 3 + 1] = (rng() - 0.5) * MOTE_SPAN_Y;
      this.moteBase[i * 3 + 2] = (rng() - 0.5) * MOTE_SPAN_XZ;
      this.motePhase[i] = rng() * Math.PI * 2;
      sizes[i] = 0.45 + rng() * 0.55;
    }
    const moteGeo = this.geo(new THREE.BufferGeometry());
    this.motePosAttr = new THREE.BufferAttribute(this.motePos, 3).setUsage(THREE.DynamicDrawUsage);
    moteGeo.setAttribute('position', this.motePosAttr);
    moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.motePhase, 1));
    moteGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const moteMat = this.mat(
      new THREE.ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uScale: { value: 400 },
          uNight: { value: 0 },
          uColor: { value: new THREE.Color(0xfff9db) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.motePoints = new THREE.Points(moteGeo, moteMat);
    this.motePoints.frustumCulled = false;
    this.motePoints.renderOrder = 6;
    this.group.add(this.motePoints);

    // —— 高速气流丝线 ——
    const streakGeo = this.geo(new THREE.BoxGeometry(0.055, 0.055, 5.2));
    this.streakMat = this.mat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.streaks = new THREE.InstancedMesh(streakGeo, this.streakMat, STREAK_COUNT);
    this.streaks.frustumCulled = false;
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < STREAK_COUNT; i++) {
      const angle = (i / STREAK_COUNT) * Math.PI * 2 + rng() * 0.35;
      const radius = 5.5 + rng() * 6.5;
      this.streakOffsets[i * 4] = Math.cos(angle) * radius;
      this.streakOffsets[i * 4 + 1] = Math.sin(angle) * radius * 0.72;
      this.streakOffsets[i * 4 + 2] = rng();
      this.streakOffsets[i * 4 + 3] = 0.7 + rng() * 0.8;
      this.streaks.setMatrixAt(i, this.hidden);
    }
    this.group.add(this.streaks);

    // —— 彩色热气球 ——
    this.buildBalloons();

    // —— 盘旋海鸥 ——
    this.buildGulls();

    // —— 浮空岛瀑布水雾 ——
    const ix = SITES.islands.x;
    const iz = SITES.islands.z;
    const baseY = Math.max(getGroundHeight(ix, iz) + 20 * 1.9 + 25, 62 + 25);
    this.mistOrigin.set(ix + 19, baseY - 29, iz);
    this.mist = new ParticlePool(180, { gravity: -1.6, drag: 1.3, additive: false });
    this.group.add(this.mist.points);
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private buildBalloons(): void {
    const specs = [
      { x: -115, z: -95, y: 74, c1: 0xff6b6b, c2: 0xffe66d },
      { x: 115, z: 35, y: 68, c1: 0x4ecdc4, c2: 0xffffff },
      { x: 95, z: -260, y: 84, c1: 0xff9f43, c2: 0xff7aa8 },
      { x: -175, z: 215, y: 72, c1: 0x7b61ff, c2: 0x9be7ff },
    ];
    const envGeo = this.geo(new THREE.SphereGeometry(5.8, 12, 10));
    const bandGeo = this.geo(new THREE.TorusGeometry(5.65, 0.72, 6, 16));
    bandGeo.rotateX(Math.PI / 2);
    const neckGeo = this.geo(new THREE.CylinderGeometry(2.2, 1.3, 2.2, 8));
    const basketGeo = this.geo(new THREE.BoxGeometry(2.1, 1.7, 2.1));
    const ropeGeo = this.geo(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 4));
    const basketMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xc98a55, roughness: 0.85 }));
    const ropeMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x6f5846, roughness: 0.9 }));

    specs.forEach((s, idx) => {
      const g = new THREE.Group();
      const m1 = this.mat(new THREE.MeshStandardMaterial({ color: s.c1, roughness: 0.55, flatShading: true }));
      const m2 = this.mat(new THREE.MeshStandardMaterial({ color: s.c2, roughness: 0.55, flatShading: true }));
      const env = new THREE.Mesh(envGeo, m1);
      env.scale.set(1, 1.18, 1);
      env.castShadow = true;
      g.add(env);

      const band = new THREE.Mesh(bandGeo, m2);
      band.position.y = 0.2;
      g.add(band);

      const neck = new THREE.Mesh(neckGeo, m2);
      neck.position.y = -6.4;
      g.add(neck);

      const basket = new THREE.Mesh(basketGeo, basketMat);
      basket.position.y = -9.6;
      basket.castShadow = true;
      g.add(basket);

      for (const sx of [-0.85, 0.85]) {
        for (const sz of [-0.85, 0.85]) {
          const r = new THREE.Mesh(ropeGeo, ropeMat);
          r.position.set(sx, -7.8, sz);
          g.add(r);
        }
      }

      const y0 = Math.max(getGroundHeight(s.x, s.z) + 38, s.y);
      g.position.set(s.x, y0, s.z);
      this.group.add(g);
      this.balloons.push({ group: g, x0: s.x, y0, z0: s.z, phase: idx * 1.7, driftR: 12 + idx * 3 });
    });
  }

  private buildGulls(): void {
    const bodyGeo = this.geo(new THREE.ConeGeometry(0.24, 1.35, 5));
    bodyGeo.rotateX(Math.PI / 2);
    const wingGeo = this.geo(new THREE.BoxGeometry(1.45, 0.08, 0.42));
    wingGeo.translate(0.72, 0, 0);
    const wingGeoL = this.geo(new THREE.BoxGeometry(1.45, 0.08, 0.42));
    wingGeoL.translate(-0.72, 0, 0);
    const whiteMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
    const tipMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xdbe6f2, roughness: 0.65 }));

    const rng = mulberry32(hash2(8, 13, 999));
    const centers = [
      { x: SITES.lighthouse.x, z: SITES.lighthouse.z, h: 32 },
      { x: SITES.rainbow.x + 25, z: SITES.rainbow.z + 30, h: 36 },
      { x: SITES.spawn.x - 45, z: SITES.spawn.z - 55, h: 28 },
    ];
    for (let i = 0; i < 15; i++) {
      const c = centers[i % centers.length];
      const g = new THREE.Group();
      g.add(new THREE.Mesh(bodyGeo, whiteMat));
      const leftWing = new THREE.Mesh(wingGeoL, tipMat);
      const rightWing = new THREE.Mesh(wingGeo, tipMat);
      g.add(leftWing, rightWing);
      this.group.add(g);
      this.gulls.push({
        group: g,
        leftWing,
        rightWing,
        cx: c.x + (rng() - 0.5) * 35,
        cz: c.z + (rng() - 0.5) * 35,
        radius: 26 + rng() * 34,
        height: c.h + rng() * 18,
        angle0: rng() * Math.PI * 2,
        speed: 0.24 + rng() * 0.16,
        flapPhase: rng() * Math.PI * 2,
      });
    }
  }

  setPointScale(s: number): void {
    this.motePoints.material.uniforms.uScale.value = s;
    this.mist.setScale(s);
  }

  setWaterfallOrigin(x: number, y: number, z: number): void {
    this.mistOrigin.set(x, y, z);
  }

  update(
    dt: number,
    t: number,
    px: number,
    py: number,
    pz: number,
    forward: THREE.Vector3,
    speed01: number,
    nightAmount: number,
    isSunset: boolean,
  ): void {
    // 1. 空气微粒 / 星夜萤火虫
    this.motePoints.material.uniforms.uTime.value = t;
    this.motePoints.material.uniforms.uNight.value = nightAmount;
    if (nightAmount > 0.5) this.curMoteColor.copy(this.nightMoteColor);
    else if (isSunset) this.curMoteColor.copy(this.sunsetMoteColor);
    else this.curMoteColor.copy(this.dayMoteColor);
    (this.motePoints.material.uniforms.uColor.value as THREE.Color).copy(this.curMoteColor);

    const driftX = t * (nightAmount > 0.5 ? 0.45 : 1.35);
    for (let i = 0; i < MOTE_COUNT; i++) {
      const i3 = i * 3;
      const ph = this.motePhase[i];
      const wx = px + wrap(this.moteBase[i3] + driftX - px, MOTE_SPAN_XZ);
      const wz = pz + wrap(this.moteBase[i3 + 2] + Math.sin(t * 0.5 + ph) * 2.0 - pz, MOTE_SPAN_XZ);
      let wy = py + wrap(this.moteBase[i3 + 1] + Math.sin(t * 1.1 + ph) * 1.6 - py, MOTE_SPAN_Y);
      const minY = CONFIG.waterY + 2.5;
      if (wy < minY) wy = minY + ((ph * 3.1) % 14);
      this.motePos[i3] = wx;
      this.motePos[i3 + 1] = wy;
      this.motePos[i3 + 2] = wz;
    }
    this.motePosAttr.needsUpdate = true;

    // 2. 高速气流丝线
    const windStrength = clamp((speed01 - 0.58) / 0.42, 0, 1);
    this.streakMat.opacity = windStrength * 0.34;
    if (windStrength > 0.02) {
      this.right.crossVectors(forward, this.upVec);
      if (this.right.lengthSq() < 1e-4) this.right.set(1, 0, 0);
      else this.right.normalize();
      this.localUp.crossVectors(this.right, forward).normalize();

      const d = this.dummy;
      for (let i = 0; i < STREAK_COUNT; i++) {
        const j = i * 4;
        const cycle = (this.streakOffsets[j + 2] + t * (2.6 + speed01 * 2.2) * this.streakOffsets[j + 3]) % 1;
        const along = 22 - cycle * 42;
        const ox = this.streakOffsets[j];
        const oy = this.streakOffsets[j + 1];
        d.position
          .set(px, py, pz)
          .addScaledVector(forward, along)
          .addScaledVector(this.right, ox)
          .addScaledVector(this.localUp, oy);
        this.lookPos.copy(d.position).add(forward);
        d.lookAt(this.lookPos);
        const lenScale = 0.7 + windStrength * 0.9;
        d.scale.set(1, 1, lenScale);
        d.updateMatrix();
        this.streaks.setMatrixAt(i, d.matrix);
      }
      this.streaks.instanceMatrix.needsUpdate = true;
    } else if (this.streakMat.opacity === 0) {
      for (let i = 0; i < STREAK_COUNT; i++) this.streaks.setMatrixAt(i, this.hidden);
      this.streaks.instanceMatrix.needsUpdate = true;
    }

    // 3. 热气球缓缓升降与轻摆
    for (const b of this.balloons) {
      b.group.position.set(
        b.x0 + Math.cos(t * 0.14 + b.phase) * b.driftR,
        b.y0 + Math.sin(t * 0.42 + b.phase) * 4.5,
        b.z0 + Math.sin(t * 0.11 + b.phase) * b.driftR,
      );
      b.group.rotation.y = t * 0.08 + b.phase;
      b.group.rotation.z = Math.sin(t * 0.55 + b.phase) * 0.04;
    }

    // 4. 海鸥盘旋与拍翅
    for (const g of this.gulls) {
      const a = g.angle0 + t * g.speed;
      g.group.position.set(
        g.cx + Math.cos(a) * g.radius,
        g.height + Math.sin(t * 0.9 + g.flapPhase) * 1.8,
        g.cz + Math.sin(a) * g.radius,
      );
      g.group.rotation.set(0, -a, 0.14);
      const flap = Math.sin(t * 7.2 + g.flapPhase) * 0.42;
      g.leftWing.rotation.z = -flap;
      g.rightWing.rotation.z = flap;
    }

    // 5. 浮空岛瀑布水雾
    this.mistAcc += dt * 16;
    while (this.mistAcc >= 1) {
      this.mistAcc -= 1;
      this.mist.emit(
        this.mistOrigin.x + (Math.random() - 0.5) * 4.5,
        this.mistOrigin.y + (Math.random() - 0.5) * 2.5,
        this.mistOrigin.z + (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 2.2,
        1.2 + Math.random() * 1.8,
        (Math.random() - 0.5) * 2.2,
        this.mistColor,
        1.6 + Math.random() * 0.8,
        3.2 + Math.random() * 2.6,
        0.34,
      );
    }
    this.mist.update(dt);
  }

  dispose(): void {
    this.motePoints.removeFromParent();
    this.streaks.dispose();
    this.mist.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.group.removeFromParent();
  }
}
