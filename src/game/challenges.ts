// 开放世界无缝闯关系统：4 大特色主题关卡（彩虹极速穿环 / 空中戳彩球 / 风车谷借风爬升 / 云端寻宝快递）+ 3D 空中引导箭头。
import * as THREE from 'three';
import { CHALLENGES, ChallengeHudState, ChallengeId, ChallengeSpec } from './types';
import { SITES, getGroundHeight } from './noise';

export interface ChallengeEvents {
  onPortalEnter(id: ChallengeId): void;
  onBoost(x: number, y: number, z: number, step: number): void;
  onPop(x: number, y: number, z: number, combo: number): void;
  onGem(x: number, y: number, z: number, step: number): void;
  onDeliver(x: number, y: number, z: number, step: number): void;
  onUpdraft(): void;
  onComplete(spec: ChallengeSpec, elapsed: number, stars: number): void;
}

export interface ChallengeFrameForces {
  boostImpulse: number;
  updraftVy: number;
}

interface TargetItem {
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  yaw: number;
  done: boolean;
  phase: number;
}

interface UpdraftColumn {
  group: THREE.Group;
  rings: THREE.Mesh[];
  x: number;
  z: number;
  yMin: number;
  yMax: number;
  r: number;
}

interface PortalMarker {
  id: ChallengeId;
  group: THREE.Group;
  ring: THREE.Mesh;
  x: number;
  y: number;
  z: number;
}

export interface StartPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const BALLOON_COLORS = [0xff5e7e, 0xffbe0b, 0x3bceac, 0x4ea8de, 0xc77dff, 0xff8c42];

export class ChallengeManager {
  readonly group = new THREE.Group();
  readonly forces: ChallengeFrameForces = { boostImpulse: 0, updraftVy: 0 };
  readonly hudState: ChallengeHudState = {
    activeId: null,
    name: '',
    emoji: '',
    progress: 0,
    target: 0,
    elapsed: 0,
    tip: '',
  };

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly portals: PortalMarker[] = [];

  // 各关卡专属对象池
  private readonly boostRingsGroup = new THREE.Group();
  private readonly boostRings: TargetItem[] = [];
  private readonly balloonsGroup = new THREE.Group();
  private readonly balloons: TargetItem[] = [];
  private readonly climbGroup = new THREE.Group();
  private readonly updrafts: UpdraftColumn[] = [];
  private readonly gems: TargetItem[] = [];
  private readonly deliveryGroup = new THREE.Group();
  private readonly beacons: TargetItem[] = [];
  private readonly parcel: THREE.Group;

  // 3D 空中引导箭头
  private readonly arrow: THREE.Group;
  private readonly arrowTarget = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private activeSpec: ChallengeSpec | null = null;
  private activeTargets: TargetItem[] = [];
  private progress = 0;
  private elapsed = 0;
  private portalCooldown = 0;
  private updraftSoundCooldown = 0;

  constructor(private readonly events: ChallengeEvents) {
    this.buildPortals();
    this.buildRainbowDash();
    this.buildBalloonPop();
    this.buildWindmillClimb();
    this.parcel = this.buildDelivery();
    this.arrow = this.buildGuideArrow();

    this.group.add(
      this.boostRingsGroup,
      this.balloonsGroup,
      this.climbGroup,
      this.deliveryGroup,
      this.parcel,
      this.arrow,
    );
    this.hideAllStageGroups();
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private hideAllStageGroups(): void {
    this.boostRingsGroup.visible = false;
    this.balloonsGroup.visible = false;
    this.climbGroup.visible = false;
    this.deliveryGroup.visible = false;
    this.parcel.visible = false;
    this.arrow.visible = false;
  }

  private buildPortals(): void {
    const beamGeo = this.geo(new THREE.CylinderGeometry(2.6, 4.2, 46, 12, 1, true));
    const ringGeo = this.geo(new THREE.TorusGeometry(4.6, 0.36, 8, 28));
    const positions: Record<ChallengeId, { x: number; z: number; lift: number }> = {
      'rainbow-dash': { x: 18, z: 30, lift: 10 },
      'balloon-pop': { x: 88, z: -26, lift: 14 },
      'windmill-climb': { x: SITES.windmill.x - 48, z: SITES.windmill.z - 42, lift: 12 },
      'sky-delivery': { x: -20, z: 54, lift: 10 },
    };

    for (const spec of CHALLENGES) {
      const pos = positions[spec.id];
      const ground = getGroundHeight(pos.x, pos.z);
      const y = ground + pos.lift;
      const g = new THREE.Group();
      g.position.set(pos.x, y, pos.z);

      const beamMat = this.mat(
        new THREE.MeshBasicMaterial({
          color: spec.portalColor,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 14;
      g.add(beam);

      const ringMat = this.mat(
        new THREE.MeshStandardMaterial({
          color: spec.portalColor,
          emissive: spec.portalColor,
          emissiveIntensity: 0.85,
          roughness: 0.25,
        }),
      );
      const ring = new THREE.Mesh(ringGeo, ringMat);
      g.add(ring);

      this.group.add(g);
      this.portals.push({ id: spec.id, group: g, ring, x: pos.x, y, z: pos.z });
    }
  }

  private buildRainbowDash(): void {
    const ringGeo = this.geo(new THREE.TorusGeometry(6.2, 0.52, 8, 28));
    const arrowGeo = this.geo(new THREE.ConeGeometry(0.95, 2.2, 5));
    arrowGeo.rotateX(-Math.PI / 2);
    const ringColors = [0xff5a5f, 0xff9f43, 0xffd93d, 0x6bcb77, 0x4dd4ff, 0x4d7cff, 0xb57cff, 0xff7aa8];

    const sx = 0;
    const sz = 25;
    const ex = SITES.rainbow.x;
    const ez = SITES.rainbow.z;
    const count = 8;
    for (let i = 0; i < count; i++) {
      const u = (i + 1) / count;
      const x = sx + (ex - sx) * u + Math.sin(u * Math.PI * 1.5) * 24;
      const z = sz + (ez - sz) * u;
      const y = Math.max(getGroundHeight(x, z) + 12, 22 + Math.sin(u * Math.PI) * 14);
      const uNext = Math.min(1, u + 0.04);
      const nx = sx + (ex - sx) * uNext + Math.sin(uNext * Math.PI * 1.5) * 24;
      const nz = sz + (ez - sz) * uNext;
      const yaw = Math.atan2(nx - x, nz - z);

      const c = ringColors[i % ringColors.length];
      const m = this.mat(
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.75, roughness: 0.25 }),
      );
      const holder = new THREE.Group();
      holder.position.set(x, y, z);
      holder.rotation.y = yaw;
      holder.add(new THREE.Mesh(ringGeo, m));
      const chevron = new THREE.Mesh(arrowGeo, m);
      chevron.position.set(0, 7.6, 0);
      holder.add(chevron);
      this.boostRingsGroup.add(holder);
      this.boostRings.push({ mesh: holder, x, y, z, yaw, done: false, phase: i * 0.7 });
    }
  }

  private buildBalloonPop(): void {
    const sphereGeo = this.geo(new THREE.SphereGeometry(3.4, 14, 12));
    const knotGeo = this.geo(new THREE.ConeGeometry(0.7, 1.2, 6));
    const tailGeo = this.geo(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 4));
    const stringMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const cx = 105;
    const cz = -45;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const rad = i % 2 === 0 ? 52 : 30;
      const x = cx + Math.cos(a) * rad;
      const z = cz + Math.sin(a) * rad;
      const y = Math.max(getGroundHeight(x, z) + 14, 24 + (i % 3) * 10);
      const col = BALLOON_COLORS[i % BALLOON_COLORS.length];
      const mat = this.mat(
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.25, roughness: 0.22, metalness: 0.08 }),
      );
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const body = new THREE.Mesh(sphereGeo, mat);
      body.scale.set(1, 1.18, 1);
      g.add(body);
      const knot = new THREE.Mesh(knotGeo, mat);
      knot.position.y = -4.2;
      g.add(knot);
      const tail = new THREE.Mesh(tailGeo, stringMat);
      tail.position.y = -6.4;
      g.add(tail);
      this.balloonsGroup.add(g);
      this.balloons.push({ mesh: g, x, y, z, yaw: 0, done: false, phase: i * 0.9 });
    }
  }

  private buildWindmillClimb(): void {
    const colGeo = this.geo(new THREE.CylinderGeometry(11, 13, 86, 16, 1, true));
    const swirlGeo = this.geo(new THREE.TorusGeometry(9.5, 0.32, 6, 28));
    swirlGeo.rotateX(Math.PI / 2);
    const colMat = this.mat(
      new THREE.MeshBasicMaterial({
        color: 0x7ef2df,
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const swirlMat = this.mat(
      new THREE.MeshBasicMaterial({
        color: 0xb8fff3,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const offsets = [
      { dx: -24, dz: -18 },
      { dx: 26, dz: -10 },
      { dx: 0, dz: 28 },
    ];
    for (const o of offsets) {
      const x = SITES.windmill.x + o.dx;
      const z = SITES.windmill.z + o.dz;
      const ground = getGroundHeight(x, z);
      const g = new THREE.Group();
      g.position.set(x, ground, z);
      const tube = new THREE.Mesh(colGeo, colMat);
      tube.position.y = 43;
      g.add(tube);
      const rings: THREE.Mesh[] = [];
      for (let k = 0; k < 5; k++) {
        const r = new THREE.Mesh(swirlGeo, swirlMat);
        r.position.y = k * 17;
        g.add(r);
        rings.push(r);
      }
      this.climbGroup.add(g);
      this.updrafts.push({ group: g, rings, x, z, yMin: ground, yMax: ground + 96, r: 15 });
    }

    // 8 颗高空发光宝石星（螺旋向上分布）
    const gemGeo = this.geo(new THREE.OctahedronGeometry(2.6, 0));
    const gemMat = this.mat(
      new THREE.MeshStandardMaterial({
        color: 0xffe066,
        emissive: 0xffb703,
        emissiveIntensity: 0.85,
        roughness: 0.18,
        metalness: 0.35,
      }),
    );
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2.5;
      const rad = 26 + (i % 2) * 14;
      const x = SITES.windmill.x + Math.cos(a) * rad;
      const z = SITES.windmill.z + Math.sin(a) * rad;
      const y = getGroundHeight(x, z) + 26 + i * 9;
      const m = new THREE.Mesh(gemGeo, gemMat);
      m.position.set(x, y, z);
      this.climbGroup.add(m);
      this.gems.push({ mesh: m, x, y, z, yaw: 0, done: false, phase: i * 0.8 });
    }
  }

  private buildDelivery(): THREE.Group {
    const beamGeo = this.geo(new THREE.CylinderGeometry(5.5, 7.5, 72, 16, 1, true));
    const ringGeo = this.geo(new THREE.TorusGeometry(8.2, 0.55, 8, 32));
    ringGeo.rotateX(Math.PI / 2);
    const beamMat = this.mat(
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const ringMat = this.mat(
      new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xff9f1c,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    );

    const stops = [
      { x: SITES.lighthouse.x, z: SITES.lighthouse.z, y: Math.max(getGroundHeight(SITES.lighthouse.x, SITES.lighthouse.z) + 28, 34) },
      { x: SITES.rainbow.x, z: SITES.rainbow.z, y: Math.max(getGroundHeight(SITES.rainbow.x, SITES.rainbow.z) + 24, 28) },
      { x: SITES.islands.x, z: SITES.islands.z, y: Math.max(getGroundHeight(SITES.islands.x, SITES.islands.z) + 66, 92) },
    ];
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const g = new THREE.Group();
      g.position.set(s.x, s.y, s.z);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 20;
      g.add(beam);
      g.add(new THREE.Mesh(ringGeo, ringMat));
      this.deliveryGroup.add(g);
      this.beacons.push({ mesh: g, x: s.x, y: s.y, z: s.z, yaw: 0, done: false, phase: i });
    }

    // 角色身旁漂浮的“云端快递包裹”
    const parcel = new THREE.Group();
    const boxMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xffc857, emissive: 0xff9f1c, emissiveIntensity: 0.25, roughness: 0.4 }));
    const ribbonMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xff4f6d, roughness: 0.4 }));
    parcel.add(new THREE.Mesh(this.geo(new THREE.BoxGeometry(1.1, 1.1, 1.1)), boxMat));
    parcel.add(new THREE.Mesh(this.geo(new THREE.BoxGeometry(1.18, 0.24, 1.18)), ribbonMat));
    parcel.add(new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.24, 1.18, 1.18)), ribbonMat));
    return parcel;
  }

  private buildGuideArrow(): THREE.Group {
    const g = new THREE.Group();
    const mat = this.mat(
      new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xff9f1c,
        emissiveIntensity: 0.85,
        roughness: 0.25,
      }),
    );
    const headGeo = this.geo(new THREE.ConeGeometry(0.62, 1.45, 8));
    headGeo.rotateX(Math.PI / 2);
    const head = new THREE.Mesh(headGeo, mat);
    head.position.z = 0.72;
    const stemGeo = this.geo(new THREE.CylinderGeometry(0.24, 0.24, 1.0, 8));
    stemGeo.rotateX(Math.PI / 2);
    const stem = new THREE.Mesh(stemGeo, mat);
    stem.position.z = -0.35;
    g.add(head, stem);
    return g;
  }

  get isActive(): boolean {
    return this.activeSpec !== null;
  }

  get activeId(): ChallengeId | null {
    return this.activeSpec ? this.activeSpec.id : null;
  }

  /** 启动指定关卡并返回推荐起始位置（用于“传送开玩”） */
  start(id: ChallengeId): StartPose {
    const spec = CHALLENGES.find((c) => c.id === id) ?? CHALLENGES[0];
    this.activeSpec = spec;
    this.progress = 0;
    this.elapsed = 0;
    this.hideAllStageGroups();
    for (const p of this.portals) p.group.visible = false;

    let pose: StartPose;
    if (id === 'rainbow-dash') {
      this.boostRingsGroup.visible = true;
      this.activeTargets = this.boostRings;
      for (const r of this.boostRings) {
        r.done = false;
        r.mesh.visible = true;
      }
      const x = 0;
      const z = 54;
      const first = this.boostRings[0];
      const yaw = first ? Math.atan2(-(first.x - x), -(first.z - z)) : 0;
      pose = { x, y: Math.max(getGroundHeight(x, z) + 14, first ? first.y : 22), z, yaw };
    } else if (id === 'balloon-pop') {
      this.balloonsGroup.visible = true;
      this.activeTargets = this.balloons;
      for (const b of this.balloons) {
        b.done = false;
        b.mesh.visible = true;
      }
      const x = 52;
      const z = 4;
      pose = { x, y: Math.max(getGroundHeight(x, z) + 16, 26), z, yaw: -0.78 };
    } else if (id === 'windmill-climb') {
      this.climbGroup.visible = true;
      this.activeTargets = this.gems;
      for (const g of this.gems) {
        g.done = false;
        g.mesh.visible = true;
      }
      const x = SITES.windmill.x - 56;
      const z = SITES.windmill.z - 46;
      pose = { x, y: Math.max(getGroundHeight(x, z) + 14, 24), z, yaw: -2.35 };
    } else {
      this.deliveryGroup.visible = true;
      this.parcel.visible = true;
      this.activeTargets = this.beacons;
      for (let i = 0; i < this.beacons.length; i++) {
        this.beacons[i].done = false;
        this.beacons[i].mesh.visible = i === 0;
      }
      const x = SITES.spawn.x - 16;
      const z = SITES.spawn.z;
      pose = { x, y: Math.max(getGroundHeight(x, z) + 14, 22), z, yaw: 1.4 };
    }

    this.arrow.visible = true;
    this.syncHud();
    return pose;
  }

  stop(): void {
    this.activeSpec = null;
    this.activeTargets = [];
    this.progress = 0;
    this.elapsed = 0;
    this.portalCooldown = 4.0;
    this.hideAllStageGroups();
    for (const p of this.portals) p.group.visible = true;
    this.syncHud();
  }

  private syncHud(): void {
    const s = this.activeSpec;
    if (!s) {
      this.hudState.activeId = null;
      this.hudState.name = '';
      this.hudState.emoji = '';
      this.hudState.progress = 0;
      this.hudState.target = 0;
      this.hudState.elapsed = 0;
      this.hudState.tip = '';
      return;
    }
    this.hudState.activeId = s.id;
    this.hudState.name = s.name;
    this.hudState.emoji = s.emoji;
    this.hudState.progress = this.progress;
    this.hudState.target = s.targetCount;
    this.hudState.elapsed = this.elapsed;
    if (s.id === 'sky-delivery') {
      const names = ['第 1 站：红白灯塔', '第 2 站：彩虹拱门', '第 3 站：浮空岛山顶'];
      this.hudState.tip = names[Math.min(this.progress, names.length - 1)];
    } else {
      this.hudState.tip = s.summary;
    }
  }

  update(
    dt: number,
    t: number,
    prev: THREE.Vector3,
    cur: THREE.Vector3,
    yaw: number,
    firstPerson: boolean,
    demoActive: boolean,
  ): void {
    this.forces.boostImpulse = 0;
    this.forces.updraftVy = 0;
    this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    this.updraftSoundCooldown = Math.max(0, this.updraftSoundCooldown - dt);

    // 自由飞行时：旋转并检测 4 个开放世界入口光柱
    if (!this.activeSpec) {
      for (const p of this.portals) {
        p.group.visible = !demoActive;
        if (demoActive) continue;
        p.ring.rotation.y = t * 1.4;
        p.ring.position.y = Math.sin(t * 2.4 + p.x * 0.05) * 0.8;
        if (this.portalCooldown <= 0) {
          const dx = cur.x - p.x;
          const dy = cur.y - p.y;
          const dz = cur.z - p.z;
          if (dx * dx + dy * dy + dz * dz < 9.5 * 9.5) {
            this.events.onPortalEnter(p.id);
            break;
          }
        }
      }
      return;
    }

    const spec = this.activeSpec;
    this.elapsed += dt;

    if (spec.id === 'rainbow-dash') {
      const R2 = 7.4 * 7.4;
      for (let i = 0; i < this.boostRings.length; i++) {
        const r = this.boostRings[i];
        if (r.done) continue;
        r.mesh.scale.setScalar(1 + Math.sin(t * 4.5 + r.phase) * 0.06);
        const dx = cur.x - r.x;
        const dy = cur.y - r.y;
        const dz = cur.z - r.z;
        // 支持半径直接命中或线段穿越
        if (dx * dx + dy * dy + dz * dz < R2 || this.segmentNear(prev, cur, r.x, r.y, r.z, 6.8)) {
          r.done = true;
          r.mesh.visible = false;
          this.progress++;
          this.forces.boostImpulse = 16;
          this.events.onBoost(r.x, r.y, r.z, this.progress);
        }
      }
    } else if (spec.id === 'balloon-pop') {
      const R2 = 6.4 * 6.4;
      for (let i = 0; i < this.balloons.length; i++) {
        const b = this.balloons[i];
        if (b.done) continue;
        const bobY = b.y + Math.sin(t * 1.8 + b.phase) * 2.4;
        b.mesh.position.y = bobY;
        b.mesh.rotation.y = t * 0.6 + b.phase;
        const dx = cur.x - b.x;
        const dy = cur.y - bobY;
        const dz = cur.z - b.z;
        if (dx * dx + dy * dy + dz * dz < R2) {
          b.done = true;
          b.mesh.visible = false;
          this.progress++;
          this.events.onPop(b.x, bobY, b.z, this.progress);
        }
      }
    } else if (spec.id === 'windmill-climb') {
      // 上升暖气流动画与托举力
      for (const u of this.updrafts) {
        for (let k = 0; k < u.rings.length; k++) {
          const ring = u.rings[k];
          ring.position.y = ((k * 17 + t * 18) % 85);
          ring.rotation.z = t * 2.2 + k;
        }
        const dx = cur.x - u.x;
        const dz = cur.z - u.z;
        if (dx * dx + dz * dz < u.r * u.r && cur.y >= u.yMin - 4 && cur.y <= u.yMax) {
          this.forces.updraftVy = 24;
          if (this.updraftSoundCooldown <= 0) {
            this.updraftSoundCooldown = 1.4;
            this.events.onUpdraft();
          }
        }
      }
      // 收集高空宝石星
      const R2 = 5.8 * 5.8;
      for (let i = 0; i < this.gems.length; i++) {
        const g = this.gems[i];
        if (g.done) continue;
        const bobY = g.y + Math.sin(t * 2.4 + g.phase) * 1.1;
        g.mesh.position.y = bobY;
        g.mesh.rotation.y = t * 2.4 + g.phase;
        const dx = cur.x - g.x;
        const dy = cur.y - bobY;
        const dz = cur.z - g.z;
        if (dx * dx + dy * dy + dz * dz < R2) {
          g.done = true;
          g.mesh.visible = false;
          this.progress++;
          this.events.onGem(g.x, bobY, g.z, this.progress);
        }
      }
    } else if (spec.id === 'sky-delivery') {
      // 云端包裹跟随在玩家左后方
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      this.parcel.visible = !firstPerson;
      this.parcel.position.set(cur.x - cy * 2.3 + sy * 1.6, cur.y + 0.6 + Math.sin(t * 4) * 0.25, cur.z + sy * 2.3 + cy * 1.6);
      this.parcel.rotation.y = t * 1.8;

      const curBeacon = this.beacons[this.progress];
      if (curBeacon && !curBeacon.done) {
        curBeacon.mesh.rotation.y = t * 1.2;
        const dx = cur.x - curBeacon.x;
        const dy = cur.y - curBeacon.y;
        const dz = cur.z - curBeacon.z;
        if (dx * dx + dy * dy + dz * dz < 13.5 * 13.5) {
          curBeacon.done = true;
          curBeacon.mesh.visible = false;
          this.progress++;
          this.events.onDeliver(curBeacon.x, curBeacon.y, curBeacon.z, this.progress);
          const next = this.beacons[this.progress];
          if (next) next.mesh.visible = true;
        }
      }
    }

    this.syncHud();

    // 检查是否全部完成
    if (this.progress >= spec.targetCount) {
      const elapsed = this.elapsed;
      const stars = elapsed <= spec.threeStarSec ? 3 : elapsed <= spec.twoStarSec ? 2 : 1;
      const finishedSpec = spec;
      this.stop();
      this.events.onComplete(finishedSpec, elapsed, stars);
      return;
    }

    // 更新 3D 空中引导箭头指向最近未完成目标
    let best: TargetItem | null = null;
    if (spec.id === 'sky-delivery') {
      best = this.beacons[this.progress] ?? null;
    } else {
      let bestD2 = Infinity;
      for (const item of this.activeTargets) {
        if (item.done) continue;
        const dx = item.x - cur.x;
        const dy = item.y - cur.y;
        const dz = item.z - cur.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = item;
        }
      }
    }
    if (best) {
      this.arrow.visible = true;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      if (firstPerson) {
        this.arrow.position.set(cur.x - sy * 5.2, cur.y + 1.55 + Math.sin(t * 4) * 0.08, cur.z - cy * 5.2);
      } else {
        this.arrow.position.set(cur.x, cur.y + 3.4 + Math.sin(t * 4) * 0.2, cur.z);
      }
      this.arrowTarget.set(best.x, best.y, best.z);
      this.arrow.lookAt(this.arrowTarget);
    } else {
      this.arrow.visible = false;
    }
  }

  private segmentNear(a: THREE.Vector3, b: THREE.Vector3, cx: number, cy: number, cz: number, r: number): boolean {
    this.tmpDir.subVectors(b, a);
    const len2 = this.tmpDir.lengthSq();
    if (len2 < 1e-6) return false;
    const t = Math.max(0, Math.min(1, ((cx - a.x) * this.tmpDir.x + (cy - a.y) * this.tmpDir.y + (cz - a.z) * this.tmpDir.z) / len2));
    const dx = a.x + this.tmpDir.x * t - cx;
    const dy = a.y + this.tmpDir.y * t - cy;
    const dz = a.z + this.tmpDir.z * t - cz;
    return dx * dx + dy * dy + dz * dz < r * r;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.group.removeFromParent();
  }
}
