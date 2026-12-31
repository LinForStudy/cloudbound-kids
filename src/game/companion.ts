// 伴飞小宠物伙伴：云朵小狗 / 迷你飞龙 / 胖胖小蜜蜂，平滑弹簧跟随 + 收星穿环欢呼绕圈。
import * as THREE from 'three';
import { CompanionId, clamp } from './types';
import { ParticlePool } from './particles';

export class CompanionPet {
  readonly root = new THREE.Group();
  readonly trail: ParticlePool;
  private readonly bodyPivot = new THREE.Group();
  private readonly dogGroup = new THREE.Group();
  private readonly dogTail = new THREE.Group();
  private readonly dogLeftEar = new THREE.Group();
  private readonly dogRightEar = new THREE.Group();
  private readonly dragonGroup = new THREE.Group();
  private readonly dragonLeftWing = new THREE.Group();
  private readonly dragonRightWing = new THREE.Group();
  private readonly beeGroup = new THREE.Group();
  private readonly beeLeftWing = new THREE.Group();
  private readonly beeRightWing = new THREE.Group();
  private readonly whaleGroup = new THREE.Group();
  private readonly whaleTail = new THREE.Group();
  private readonly whaleHalo = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly outlineMat = new THREE.MeshBasicMaterial({ color: 0x23395b, side: THREE.BackSide });

  private kind: CompanionId = 'cloudDog';
  private initialized = false;
  private celebrateTimer = 0;
  private trailAcc = 0;
  private readonly trailColor = new THREE.Color(0xdcf6ff);

  private readonly targetPos = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();

  constructor() {
    this.trail = new ParticlePool(160, { gravity: -0.25, drag: 1.8, additive: true });
    this.root.add(this.bodyPivot);
    this.buildCloudDog();
    this.buildDragon();
    this.buildBee();
    this.buildStarWhale();
    this.bodyPivot.add(this.dogGroup, this.dragonGroup, this.beeGroup, this.whaleGroup);
    this.setKind('cloudDog');
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private mat(color: number, roughness = 0.65, metalness = 0.05, opacity = 1): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      transparent: opacity < 1,
      opacity,
    });
    this.materials.push(m);
    return m;
  }

  private add(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const isTransparent = 'transparent' in m && Boolean((m as THREE.MeshStandardMaterial).transparent);
    if (!isTransparent && !(g instanceof THREE.CircleGeometry)) {
      const outline = new THREE.Mesh(g, this.outlineMat);
      outline.scale.setScalar(1.06);
      mesh.add(outline);
    }
    parent.add(mesh);
    return mesh;
  }

  private buildCloudDog(): void {
    const cloudMat = this.mat(0xffffff, 0.8);
    const scarfMat = this.mat(0xff6b8b, 0.6);
    const darkMat = this.mat(0x2b2d42, 0.35);
    const blushMat = this.mat(0xff9eb5, 0.7);

    // 蓬松云朵身体 + 小头
    const puffGeo = this.geo(new THREE.SphereGeometry(0.46, 14, 12));
    this.add(this.dogGroup, puffGeo, cloudMat, 0, 0, 0.1).scale.set(1.05, 0.9, 1.25);
    const headGeo = this.geo(new THREE.SphereGeometry(0.44, 16, 12));
    this.add(this.dogGroup, headGeo, cloudMat, 0, 0.34, -0.34);
    const puffSmall = this.geo(new THREE.SphereGeometry(0.26, 10, 8));
    this.add(this.dogGroup, puffSmall, cloudMat, -0.28, 0.02, 0.3);
    this.add(this.dogGroup, puffSmall, cloudMat, 0.28, 0.02, 0.3);

    // 红色小领巾 + 小金铃铛 + 软软小前爪
    const scarfGeo = this.geo(new THREE.TorusGeometry(0.32, 0.08, 8, 16));
    scarfGeo.rotateX(Math.PI / 2);
    this.add(this.dogGroup, scarfGeo, scarfMat, 0, 0.12, -0.22);
    const bellMat = this.mat(0xffd166, 0.25, 0.65);
    const bellGeo = this.geo(new THREE.SphereGeometry(0.09, 10, 8));
    this.add(this.dogGroup, bellGeo, bellMat, 0, 0.06, -0.54);
    const pawGeo = this.geo(new THREE.SphereGeometry(0.12, 10, 8));
    for (const side of [-1, 1]) {
      this.add(this.dogGroup, pawGeo, cloudMat, side * 0.24, -0.28, -0.26).scale.set(0.95, 0.72, 1.15);
    }

    // 垂耳
    const earGeo = this.geo(new THREE.CapsuleGeometry(0.11, 0.24, 6, 10));
    this.dogLeftEar.position.set(-0.38, 0.44, -0.3);
    this.dogRightEar.position.set(0.38, 0.44, -0.3);
    this.add(this.dogLeftEar, earGeo, cloudMat, 0, -0.16, 0).rotation.z = 0.25;
    this.add(this.dogRightEar, earGeo, cloudMat, 0, -0.16, 0).rotation.z = -0.25;
    this.dogGroup.add(this.dogLeftEar, this.dogRightEar);

    // 五官（加白色眼眸高光）
    const eyeGeo = this.geo(new THREE.SphereGeometry(0.07, 10, 8));
    const shineGeo = this.geo(new THREE.SphereGeometry(0.026, 6, 6));
    const shineMat = this.mat(0xffffff, 0.2);
    const noseGeo = this.geo(new THREE.SphereGeometry(0.055, 8, 6));
    const cheekGeo = this.geo(new THREE.SphereGeometry(0.075, 8, 6));
    for (const side of [-1, 1]) {
      this.add(this.dogGroup, eyeGeo, darkMat, side * 0.16, 0.38, -0.74);
      this.add(this.dogGroup, shineGeo, shineMat, side * 0.145, 0.405, -0.8);
      this.add(this.dogGroup, cheekGeo, blushMat, side * 0.25, 0.28, -0.68).scale.set(1.2, 0.65, 0.5);
    }
    this.add(this.dogGroup, noseGeo, darkMat, 0, 0.3, -0.79);

    // 小尾巴
    this.dogTail.position.set(0, 0.16, 0.62);
    const tailGeo = this.geo(new THREE.SphereGeometry(0.18, 10, 8));
    this.add(this.dogTail, tailGeo, cloudMat, 0, 0.12, 0.08);
    this.dogGroup.add(this.dogTail);
  }

  private buildDragon(): void {
    const bodyMat = this.mat(0x52d6a3, 0.58);
    const bellyMat = this.mat(0xfff1a8, 0.65);
    const hornMat = this.mat(0xffc93c, 0.35, 0.4);
    const wingMat = this.mat(0xff8fab, 0.55);
    const darkMat = this.mat(0x23395b, 0.35);

    const bodyGeo = this.geo(new THREE.CapsuleGeometry(0.34, 0.5, 8, 14));
    bodyGeo.rotateX(Math.PI / 2);
    this.add(this.dragonGroup, bodyGeo, bodyMat, 0, 0, 0.06);
    const bellyGeo = this.geo(new THREE.SphereGeometry(0.28, 12, 10));
    this.add(this.dragonGroup, bellyGeo, bellyMat, 0, -0.12, 0.02).scale.set(0.95, 0.8, 1.3);

    const headGeo = this.geo(new THREE.SphereGeometry(0.38, 14, 12));
    this.add(this.dragonGroup, headGeo, bodyMat, 0, 0.28, -0.44);
    const snoutGeo = this.geo(new THREE.SphereGeometry(0.22, 10, 8));
    this.add(this.dragonGroup, snoutGeo, bodyMat, 0, 0.2, -0.76).scale.set(1.15, 0.85, 0.9);

    const hornGeo = this.geo(new THREE.ConeGeometry(0.08, 0.28, 6));
    const eyeGeo = this.geo(new THREE.SphereGeometry(0.07, 10, 8));
    const shineGeo = this.geo(new THREE.SphereGeometry(0.025, 6, 6));
    const shineMat = this.mat(0xffffff, 0.2);
    const cheekMat = this.mat(0xff9eb5, 0.7);
    const cheekGeo = this.geo(new THREE.SphereGeometry(0.07, 8, 6));
    for (const side of [-1, 1]) {
      this.add(this.dragonGroup, hornGeo, hornMat, side * 0.18, 0.64, -0.36).rotation.z = -side * 0.25;
      this.add(this.dragonGroup, eyeGeo, darkMat, side * 0.18, 0.34, -0.74);
      this.add(this.dragonGroup, shineGeo, shineMat, side * 0.165, 0.365, -0.8);
      this.add(this.dragonGroup, cheekGeo, cheekMat, side * 0.25, 0.24, -0.68).scale.set(1.1, 0.65, 0.5);
    }
    // 背脊小金刺
    const spineGeo = this.geo(new THREE.ConeGeometry(0.065, 0.18, 5));
    for (let i = 0; i < 3; i++) {
      this.add(this.dragonGroup, spineGeo, hornMat, 0, 0.34 - i * 0.04, -0.08 + i * 0.24).rotation.x = -0.25;
    }

    // 小肉翅
    const wingGeo = this.geo(new THREE.BoxGeometry(0.68, 0.06, 0.42));
    this.dragonLeftWing.position.set(-0.3, 0.16, 0.05);
    this.dragonRightWing.position.set(0.3, 0.16, 0.05);
    this.add(this.dragonLeftWing, wingGeo, wingMat, -0.32, 0, 0);
    this.add(this.dragonRightWing, wingGeo, wingMat, 0.32, 0, 0);
    this.dragonGroup.add(this.dragonLeftWing, this.dragonRightWing);

    // 尾巴 + 爱心尾尖
    const tailGeo = this.geo(new THREE.ConeGeometry(0.14, 0.68, 8));
    tailGeo.rotateX(Math.PI / 2);
    this.add(this.dragonGroup, tailGeo, bodyMat, 0, 0.02, 0.72);
    const tipGeo = this.geo(new THREE.OctahedronGeometry(0.14, 0));
    this.add(this.dragonGroup, tipGeo, hornMat, 0, 0.02, 1.06);
  }

  private buildBee(): void {
    const yellowMat = this.mat(0xffd93d, 0.55);
    const stripeMat = this.mat(0x3a2e39, 0.5);
    const wingMat = this.mat(0xe0f7ff, 0.2, 0.1, 0.72);
    const blushMat = this.mat(0xff8fa3, 0.7);

    const bodyGeo = this.geo(new THREE.SphereGeometry(0.46, 16, 12));
    this.add(this.beeGroup, bodyGeo, yellowMat, 0, 0, 0).scale.set(0.95, 0.92, 1.25);
    const bandGeo = this.geo(new THREE.TorusGeometry(0.42, 0.075, 8, 20));
    this.add(this.beeGroup, bandGeo, stripeMat, 0, 0, 0.08).scale.set(0.96, 0.93, 1);
    this.add(this.beeGroup, bandGeo, stripeMat, 0, 0, 0.34).scale.set(0.78, 0.76, 1);

    const eyeGeo = this.geo(new THREE.SphereGeometry(0.072, 10, 8));
    const shineGeo = this.geo(new THREE.SphereGeometry(0.026, 6, 6));
    const shineMat = this.mat(0xffffff, 0.2);
    const cheekGeo = this.geo(new THREE.SphereGeometry(0.075, 8, 6));
    const antGeo = this.geo(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 6));
    const ballGeo = this.geo(new THREE.SphereGeometry(0.055, 8, 6));
    for (const side of [-1, 1]) {
      this.add(this.beeGroup, eyeGeo, stripeMat, side * 0.17, 0.08, -0.52);
      this.add(this.beeGroup, shineGeo, shineMat, side * 0.155, 0.105, -0.585);
      this.add(this.beeGroup, cheekGeo, blushMat, side * 0.26, -0.04, -0.46).scale.set(1.2, 0.65, 0.5);
      const a = this.add(this.beeGroup, antGeo, stripeMat, side * 0.14, 0.44, -0.34);
      a.rotation.set(-0.35, 0, -side * 0.25);
      this.add(this.beeGroup, ballGeo, stripeMat, side * 0.18, 0.56, -0.4);
    }
    const smileGeo = this.geo(new THREE.TorusGeometry(0.085, 0.022, 6, 12, Math.PI));
    const beeSmile = this.add(this.beeGroup, smileGeo, stripeMat, 0, -0.04, -0.56);
    beeSmile.rotation.z = Math.PI;

    const wingGeo = this.geo(new THREE.CircleGeometry(0.32, 14));
    wingGeo.rotateX(-Math.PI / 2);
    this.beeLeftWing.position.set(-0.22, 0.36, -0.02);
    this.beeRightWing.position.set(0.22, 0.36, -0.02);
    this.add(this.beeLeftWing, wingGeo, wingMat, -0.24, 0, 0).scale.set(1.1, 1, 0.72);
    this.add(this.beeRightWing, wingGeo, wingMat, 0.24, 0, 0).scale.set(1.1, 1, 0.72);
    this.beeGroup.add(this.beeLeftWing, this.beeRightWing);
  }

  private buildStarWhale(): void {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x62b6ff,
      emissive: 0x2d6cdf,
      emissiveIntensity: 0.35,
      roughness: 0.38,
      metalness: 0.12,
    });
    const bellyMat = this.mat(0xeef8ff, 0.55);
    const starMat = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xffb703,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    });
    const darkMat = this.mat(0x1f2544, 0.3);
    const blushMat = this.mat(0xff9ebb, 0.65);
    this.materials.push(bodyMat, starMat);

    const sphereGeo = this.geo(new THREE.SphereGeometry(0.45, 16, 12));
    this.add(this.whaleGroup, sphereGeo, bodyMat, 0, 0, 0).scale.set(1.05, 0.92, 1.85);
    this.add(this.whaleGroup, sphereGeo, bellyMat, 0, -0.14, -0.05).scale.set(0.88, 0.68, 1.55);

    const finGeo = this.geo(new THREE.BoxGeometry(0.48, 0.08, 0.28));
    const eyeGeo = this.geo(new THREE.SphereGeometry(0.068, 10, 8));
    const shineGeo = this.geo(new THREE.SphereGeometry(0.024, 6, 6));
    const shineMat = this.mat(0xffffff, 0.2);
    const cheekGeo = this.geo(new THREE.SphereGeometry(0.075, 8, 6));
    for (const side of [-1, 1]) {
      const fin = this.add(this.whaleGroup, finGeo, bodyMat, side * 0.52, -0.12, -0.15);
      fin.rotation.z = side * -0.4;
      this.add(this.whaleGroup, eyeGeo, darkMat, side * 0.34, 0.08, -0.62);
      this.add(this.whaleGroup, shineGeo, shineMat, side * 0.365, 0.105, -0.67);
      this.add(this.whaleGroup, cheekGeo, blushMat, side * 0.39, -0.04, -0.52).scale.set(0.6, 0.7, 1.1);
    }

    this.whaleTail.position.set(0, 0.04, 0.85);
    const flukeGeo = this.geo(new THREE.BoxGeometry(0.54, 0.08, 0.32));
    for (const side of [-1, 1]) {
      const f = this.add(this.whaleTail, flukeGeo, bodyMat, side * 0.24, 0, 0.14);
      f.rotation.y = side * 0.45;
    }
    this.whaleGroup.add(this.whaleTail);

    // 头顶环绕星光小皇冠
    const starGeo = this.geo(new THREE.OctahedronGeometry(0.11, 0));
    this.whaleHalo.position.set(0, 0.52, -0.2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      this.add(this.whaleHalo, starGeo, starMat, Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36);
    }
    this.whaleGroup.add(this.whaleHalo);
  }

  setKind(kind: CompanionId): void {
    this.kind = kind;
    this.root.visible = kind !== 'none';
    this.dogGroup.visible = kind === 'cloudDog';
    this.dragonGroup.visible = kind === 'dragon';
    this.beeGroup.visible = kind === 'bee';
    this.whaleGroup.visible = kind === 'starWhale';
    if (kind === 'cloudDog') this.trailColor.setHex(0xdcf6ff);
    else if (kind === 'dragon') this.trailColor.setHex(0x8ff5c6);
    else if (kind === 'bee') this.trailColor.setHex(0xffe67a);
    else if (kind === 'starWhale') this.trailColor.setHex(0x7be0ff);
  }

  snap(): void {
    this.initialized = false;
  }

  celebrate(): void {
    this.celebrateTimer = 0.85;
  }

  update(dt: number, t: number, playerPos: THREE.Vector3, playerYaw: number, speed: number, firstPerson: boolean): void {
    if (this.kind === 'none') return;

    this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    const cel = this.celebrateTimer > 0 ? this.celebrateTimer / 0.85 : 0;

    // 伴飞目标：小英雄右后上方（第一人称时略微前移到右前方视野边缘或保持不遮挡）
    const side = 2.75;
    const back = firstPerson ? -3.2 : 2.1;
    const up = firstPerson ? 0.5 : 1.45;
    const cy = Math.cos(playerYaw);
    const sy = Math.sin(playerYaw);
    this.offset.set(side * cy + back * sy, up + Math.sin(t * 3.6) * 0.32, -side * sy + back * cy);
    this.targetPos.copy(playerPos).add(this.offset);

    if (!this.initialized) {
      this.root.position.copy(this.targetPos);
      this.initialized = true;
    } else {
      const followRate = 1 - Math.exp(-5.5 * dt);
      this.root.position.lerp(this.targetPos, followRate);
    }

    // 朝向飞行前方
    this.lookTarget.set(
      this.root.position.x - sy * 10,
      this.root.position.y,
      this.root.position.z - cy * 10,
    );
    this.root.lookAt(this.lookTarget);

    // 欢呼转圈 + 速度微倾
    const speed01 = clamp(speed / 46, 0, 1);
    this.bodyPivot.rotation.set(-speed01 * 0.22, cel * Math.PI * 2, 0);
    this.bodyPivot.position.y = Math.sin(cel * Math.PI) * 0.65;

    if (this.kind === 'cloudDog') {
      this.dogTail.rotation.z = Math.sin(t * (9 + speed01 * 8)) * 0.45;
      const earBob = Math.sin(t * 4.5) * 0.16;
      this.dogLeftEar.rotation.z = earBob;
      this.dogRightEar.rotation.z = -earBob;
    } else if (this.kind === 'dragon') {
      const flap = Math.sin(t * (8 + speed01 * 10)) * 0.55;
      this.dragonLeftWing.rotation.z = 0.2 + flap;
      this.dragonRightWing.rotation.z = -0.2 - flap;
    } else if (this.kind === 'bee') {
      const buzz = Math.sin(t * 36) * 0.65;
      this.beeLeftWing.rotation.z = 0.25 + buzz;
      this.beeRightWing.rotation.z = -0.25 - buzz;
    } else if (this.kind === 'starWhale') {
      this.whaleTail.rotation.x = Math.sin(t * (5.2 + speed01 * 5)) * 0.38;
      this.whaleHalo.rotation.y = t * 2.2;
    }

    // 萌宠专属柔和魔法星尘尾迹
    const rate = 6 + speed01 * 14 + (this.celebrateTimer > 0 ? 18 : 0);
    this.trailAcc += dt * rate;
    while (this.trailAcc >= 1) {
      this.trailAcc -= 1;
      const p = this.root.position;
      this.trail.emit(
        p.x + (Math.random() - 0.5) * 0.45,
        p.y + (Math.random() - 0.5) * 0.35,
        p.z + (Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.8,
        0.2 + Math.random() * 0.6,
        (Math.random() - 0.5) * 0.8,
        this.trailColor,
        0.65 + Math.random() * 0.4,
        0.48 + (this.celebrateTimer > 0 ? 0.35 : 0.15),
        0.78,
      );
    }
    this.trail.update(dt);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.outlineMat.dispose();
    this.trail.dispose();
    this.root.removeFromParent();
  }
}
