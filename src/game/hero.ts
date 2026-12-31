// Q 版软陶风飞天小超人：圆润光滑材质、眨眼、欢呼特技、悬停↔平飞过渡、配饰/头饰/配色与纯本地照片贴图。
import * as THREE from 'three';
import { AccessoryId, AvatarConfig, CONFIG, HeadgearId, PhotoTarget, clamp, damp } from './types';

export class HeroModel {
  readonly root = new THREE.Group();
  private readonly posePivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly defaultFace = new THREE.Group();
  private readonly leftEye = new THREE.Group();
  private readonly rightEye = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly scarfTail1 = new THREE.Group();
  private readonly scarfTail2 = new THREE.Group();
  private readonly smileMesh: THREE.Mesh;

  // 配饰子组
  private readonly wingsGroup = new THREE.Group();
  private readonly leftWing = new THREE.Group();
  private readonly rightWing = new THREE.Group();
  private readonly capeGroup = new THREE.Group();
  private readonly capeMid = new THREE.Group();
  private readonly capeTip = new THREE.Group();
  private readonly starCapeDecor = new THREE.Group();
  private readonly capeMeshes: THREE.Mesh[] = [];
  private readonly jetpackGroup = new THREE.Group();
  private readonly flameLeft: THREE.Mesh;
  private readonly flameRight: THREE.Mesh;
  private readonly copterGroup = new THREE.Group();
  private readonly copterBlades = new THREE.Group();
  private readonly copterDisc: THREE.Mesh;

  // 发型/头饰子组
  private readonly headgearGroups: Record<HeadgearId, THREE.Group>;
  private readonly leftTail = new THREE.Group();
  private readonly rightTail = new THREE.Group();

  // 本地照片贴片
  private readonly photoFaceMesh: THREE.Mesh;
  private readonly photoBadgeMesh: THREE.Mesh;
  private readonly defaultBadgeMesh: THREE.Mesh;
  private readonly photoCanvas: HTMLCanvasElement;
  private readonly photoCtx: CanvasRenderingContext2D | null;
  private readonly photoTex: THREE.CanvasTexture;
  private readonly photoMat: THREE.MeshBasicMaterial;
  private photoImg: HTMLImageElement | null = null;
  private lastPhotoUrl: string | null = null;
  private hasPhoto = false;
  private photoTarget: PhotoTarget = 'face';

  // 软陶光滑材质（预创建并复用，帧循环内零分配）
  private readonly skinMat = new THREE.MeshStandardMaterial({ color: 0xffe0c2, roughness: 0.72, metalness: 0.02 });
  private readonly suitMat = new THREE.MeshStandardMaterial({ color: 0x4aa8ff, roughness: 0.58, metalness: 0.06 });
  private readonly accentMat = new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.5, metalness: 0.08 });
  private readonly hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2c35, roughness: 0.75, metalness: 0.04 });
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x26293d, roughness: 0.32, metalness: 0.1 });
  private readonly whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.04 });
  private readonly blushMat = new THREE.MeshStandardMaterial({ color: 0xff8fa3, roughness: 0.78, metalness: 0 });
  private readonly goldMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.25, metalness: 0.68 });
  private readonly starCapeMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    emissive: 0xff9f1c,
    emissiveIntensity: 0.45,
    roughness: 0.28,
    metalness: 0.55,
  });
  private readonly lensMat = new THREE.MeshStandardMaterial({ color: 0x7ce8ff, roughness: 0.12, metalness: 0.25 });
  private readonly coreMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff });
  private readonly flameMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff, transparent: true, opacity: 0.85 });
  private readonly discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  private readonly outlineMat = new THREE.MeshBasicMaterial({ color: 0x23395b, side: THREE.BackSide });

  private readonly geometries: THREE.BufferGeometry[] = [];
  private accessory: AccessoryId = 'cape';
  private flightBlend = 0;
  private firstPerson = false;
  private blinkTimer = 3.2;
  private blinkElapsed = -1;
  private celebrateTimer = 0;

  constructor() {
    this.root.add(this.posePivot);

    // —— 圆润躯干 + 领口围巾 + 腰带 ——
    const torsoGeo = this.geo(new THREE.CapsuleGeometry(0.6, 0.65, 10, 18));
    this.add(this.posePivot, torsoGeo, this.suitMat, 0, 0.24, 0);
    const collarGeo = this.geo(new THREE.TorusGeometry(0.46, 0.11, 8, 18));
    collarGeo.rotateX(Math.PI / 2);
    this.add(this.posePivot, collarGeo, this.accentMat, 0, 0.86, 0);
    // 随风飘动的两段式围巾长尾（无论装什么飞行配饰都超灵动）
    this.scarfTail1.position.set(0.18, 0.82, 0.44);
    const scarfSeg1 = this.geo(new THREE.BoxGeometry(0.28, 0.56, 0.08));
    this.add(this.scarfTail1, scarfSeg1, this.accentMat, 0, -0.26, 0.05);
    this.scarfTail2.position.set(0, -0.52, 0.05);
    const scarfSeg2 = this.geo(new THREE.BoxGeometry(0.24, 0.46, 0.07));
    this.add(this.scarfTail2, scarfSeg2, this.accentMat, 0, -0.22, 0);
    const scarfTip = this.geo(new THREE.BoxGeometry(0.26, 0.1, 0.08));
    this.add(this.scarfTail2, scarfTip, this.goldMat, 0, -0.46, 0);
    this.scarfTail1.add(this.scarfTail2);
    this.posePivot.add(this.scarfTail1);

    // 圆润小护肩
    const padGeo = this.geo(new THREE.SphereGeometry(0.24, 12, 10));
    for (const side of [-1, 1]) {
      this.add(this.posePivot, padGeo, this.accentMat, side * 0.66, 0.72, 0).scale.set(1.05, 0.78, 1.0);
    }
    const beltGeo = this.geo(new THREE.TorusGeometry(0.58, 0.095, 8, 20));
    beltGeo.rotateX(Math.PI / 2);
    this.add(this.posePivot, beltGeo, this.accentMat, 0, -0.18, 0);
    const buckleGeo = this.geo(new THREE.BoxGeometry(0.32, 0.24, 0.14));
    this.add(this.posePivot, buckleGeo, this.goldMat, 0, -0.18, -0.64);

    // 胸前默认星星徽章 & 照片徽章贴片
    const badgeBaseGeo = this.geo(new THREE.CircleGeometry(0.34, 24));
    badgeBaseGeo.rotateY(Math.PI);
    this.defaultBadgeMesh = this.add(this.posePivot, badgeBaseGeo, this.accentMat, 0, 0.42, -0.62);
    const badgeStarGeo = this.geo(new THREE.OctahedronGeometry(0.16, 0));
    const star = this.add(this.defaultBadgeMesh, badgeStarGeo, this.whiteMat, 0, 0, -0.04);
    star.scale.set(1, 1, 0.35);

    // 复用照片纹理
    this.photoCanvas = document.createElement('canvas');
    this.photoCanvas.width = 256;
    this.photoCanvas.height = 256;
    this.photoCtx = this.photoCanvas.getContext('2d');
    this.photoTex = new THREE.CanvasTexture(this.photoCanvas);
    this.photoTex.colorSpace = THREE.SRGBColorSpace;
    this.photoMat = new THREE.MeshBasicMaterial({ map: this.photoTex, transparent: true });

    const photoBadgeGeo = this.geo(new THREE.CircleGeometry(0.38, 28));
    photoBadgeGeo.rotateY(Math.PI);
    this.photoBadgeMesh = this.add(this.posePivot, photoBadgeGeo, this.photoMat, 0, 0.42, -0.64);
    this.photoBadgeMesh.visible = false;

    // —— 圆润大头 + 小耳朵 ——
    this.headGroup.position.set(0, 1.62, 0);
    this.posePivot.add(this.headGroup);
    const headGeo = this.geo(new THREE.SphereGeometry(0.84, 22, 18));
    this.add(this.headGroup, headGeo, this.skinMat, 0, 0, 0);
    const earGeo = this.geo(new THREE.SphereGeometry(0.18, 12, 10));
    for (const side of [-1, 1]) {
      this.add(this.headGroup, earGeo, this.skinMat, side * 0.82, -0.02, 0.04).scale.set(0.65, 1, 0.85);
    }

    // 默认卡通五官（双层高光大眼 + 弯弯小眉毛 + 自然眨眼）
    this.headGroup.add(this.defaultFace);
    const eyeGeo = this.geo(new THREE.SphereGeometry(0.125, 14, 12));
    const shineGeo = this.geo(new THREE.SphereGeometry(0.046, 8, 6));
    const shineSmallGeo = this.geo(new THREE.SphereGeometry(0.022, 6, 6));
    const browGeo = this.geo(new THREE.CapsuleGeometry(0.024, 0.11, 4, 8));
    browGeo.rotateZ(Math.PI / 2);
    const cheekGeo = this.geo(new THREE.SphereGeometry(0.135, 10, 8));
    this.leftEye.position.set(-0.27, 0.04, -0.76);
    this.rightEye.position.set(0.27, 0.04, -0.76);
    for (const [side, eye] of [
      [-1, this.leftEye],
      [1, this.rightEye],
    ] as const) {
      this.add(eye, eyeGeo, this.darkMat, 0, 0, 0);
      this.add(eye, shineGeo, this.whiteMat, -side * 0.034, 0.048, -0.095);
      this.add(eye, shineSmallGeo, this.whiteMat, side * 0.038, -0.034, -0.1);
      this.defaultFace.add(eye);
      const brow = this.add(this.defaultFace, browGeo, this.hairMat, side * 0.27, 0.22, -0.76);
      brow.rotation.z = side * -0.16;
      const cheek = this.add(this.defaultFace, cheekGeo, this.blushMat, side * 0.45, -0.14, -0.68);
      cheek.scale.set(1.25, 0.65, 0.45);
    }
    const smileGeo = this.geo(new THREE.TorusGeometry(0.14, 0.034, 8, 16, Math.PI));
    const smile = this.add(this.defaultFace, smileGeo, this.darkMat, 0, -0.14, -0.79);
    smile.rotation.z = Math.PI;
    this.smileMesh = smile;

    // 自定义脸部照片贴片
    const photoFaceGeo = this.geo(new THREE.CircleGeometry(0.64, 32));
    photoFaceGeo.rotateY(Math.PI);
    this.photoFaceMesh = this.add(this.headGroup, photoFaceGeo, this.photoMat, 0, -0.02, -0.86);
    this.photoFaceMesh.visible = false;

    // —— 5 套发型与头饰 ——
    const shortHair = this.buildShortHair();
    const twintails = this.buildTwintails();
    const goggles = this.buildGoggles();
    const crown = this.buildCrown();
    const catears = this.buildCatEars();
    this.headgearGroups = { short: shortHair, twintails, goggles, crown, catears };
    for (const g of Object.values(this.headgearGroups)) {
      g.visible = false;
      this.headGroup.add(g);
    }

    // —— 圆润四肢 + 手套 + 双色小靴子 ——
    const armGeo = this.geo(new THREE.CapsuleGeometry(0.17, 0.56, 8, 12));
    const cuffGeo = this.geo(new THREE.TorusGeometry(0.17, 0.05, 6, 12));
    cuffGeo.rotateX(Math.PI / 2);
    const gloveGeo = this.geo(new THREE.SphereGeometry(0.22, 12, 10));
    this.leftArm.position.set(-0.74, 0.74, 0);
    this.rightArm.position.set(0.74, 0.74, 0);
    for (const arm of [this.leftArm, this.rightArm]) {
      this.add(arm, armGeo, this.suitMat, 0, -0.38, 0);
      this.add(arm, cuffGeo, this.whiteMat, 0, -0.7, 0);
      this.add(arm, gloveGeo, this.accentMat, 0, -0.86, 0);
      this.posePivot.add(arm);
    }

    const legGeo = this.geo(new THREE.CapsuleGeometry(0.2, 0.45, 8, 12));
    const bootGeo = this.geo(new THREE.CapsuleGeometry(0.2, 0.22, 8, 12));
    bootGeo.rotateX(Math.PI / 2);
    const soleGeo = this.geo(new THREE.BoxGeometry(0.36, 0.08, 0.54));
    const bootWingGeo = this.geo(new THREE.ConeGeometry(0.09, 0.26, 5));
    bootWingGeo.rotateX(Math.PI * 0.5);
    this.leftLeg.position.set(-0.29, -0.44, 0);
    this.rightLeg.position.set(0.29, -0.44, 0);
    for (const [side, leg] of [
      [-1, this.leftLeg],
      [1, this.rightLeg],
    ] as const) {
      this.add(leg, legGeo, this.suitMat, 0, -0.34, 0);
      this.add(leg, bootGeo, this.accentMat, 0, -0.78, -0.08);
      this.add(leg, soleGeo, this.whiteMat, 0, -0.94, -0.08);
      const bw = this.add(leg, bootWingGeo, this.whiteMat, side * 0.24, -0.72, 0.06);
      bw.rotation.y = side * 0.35;
      this.posePivot.add(leg);
    }

    // —— 4 套精细飞行配饰 ——
    this.buildWings();
    this.buildCape();
    const flames = this.buildJetpack();
    this.flameLeft = flames[0];
    this.flameRight = flames[1];
    this.copterDisc = this.buildCopter();
  }

  private buildBaseHairCap(parent: THREE.Group): void {
    const capGeo = this.geo(new THREE.SphereGeometry(0.89, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.46));
    const cap = this.add(parent, capGeo, this.hairMat, 0, 0.08, 0.05);
    cap.rotation.x = 0.18;
    const backGeo = this.geo(new THREE.SphereGeometry(0.85, 16, 12, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.42));
    const back = this.add(parent, backGeo, this.hairMat, 0, -0.05, 0.18);
    back.scale.set(0.96, 0.9, 0.94);
    const bangGeo = this.geo(new THREE.ConeGeometry(0.22, 0.36, 10));
    for (let i = -1; i <= 1; i++) {
      const b = this.add(parent, bangGeo, this.hairMat, i * 0.25, 0.54, -0.76);
      b.rotation.set(-0.32, 0, Math.PI + i * 0.2);
    }
  }

  private buildShortHair(): THREE.Group {
    const g = new THREE.Group();
    this.buildBaseHairCap(g);
    const tuftGeo = this.geo(new THREE.ConeGeometry(0.22, 0.52, 10));
    const t1 = this.add(g, tuftGeo, this.hairMat, 0.06, 1.02, -0.08);
    t1.rotation.set(-0.25, 0, -0.2);
    const t2 = this.add(g, tuftGeo, this.hairMat, -0.18, 0.96, 0.06);
    t2.rotation.set(0.18, 0, 0.35);
    return g;
  }

  private buildTwintails(): THREE.Group {
    const g = new THREE.Group();
    this.buildBaseHairCap(g);
    const tieGeo = this.geo(new THREE.SphereGeometry(0.19, 12, 10));
    const tailGeo = this.geo(new THREE.CapsuleGeometry(0.24, 0.65, 8, 12));
    this.leftTail.position.set(-0.84, 0.32, 0.18);
    this.rightTail.position.set(0.84, 0.32, 0.18);
    for (const [side, tail] of [
      [-1, this.leftTail],
      [1, this.rightTail],
    ] as const) {
      this.add(tail, tieGeo, this.accentMat, 0, 0, 0);
      const cone = this.add(tail, tailGeo, this.hairMat, side * 0.18, -0.46, 0.1);
      cone.rotation.z = side * 0.32;
      g.add(tail);
    }
    return g;
  }

  private buildGoggles(): THREE.Group {
    const g = new THREE.Group();
    this.buildBaseHairCap(g);
    const strapGeo = this.geo(new THREE.TorusGeometry(0.87, 0.075, 8, 28));
    strapGeo.rotateX(Math.PI / 2);
    this.add(g, strapGeo, this.darkMat, 0, 0.36, 0.02);
    const rimGeo = this.geo(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 18));
    rimGeo.rotateX(Math.PI / 2);
    const glassGeo = this.geo(new THREE.CircleGeometry(0.21, 18));
    glassGeo.rotateY(Math.PI);
    for (const side of [-1, 1]) {
      this.add(g, rimGeo, this.goldMat, side * 0.3, 0.42, -0.82);
      this.add(g, glassGeo, this.lensMat, side * 0.3, 0.42, -0.91);
    }
    return g;
  }

  private buildCrown(): THREE.Group {
    const g = new THREE.Group();
    this.buildBaseHairCap(g);
    const bandGeo = this.geo(new THREE.CylinderGeometry(0.43, 0.37, 0.26, 16));
    this.add(g, bandGeo, this.goldMat, 0, 0.96, 0);
    const spikeGeo = this.geo(new THREE.ConeGeometry(0.11, 0.34, 8));
    const gemGeo = this.geo(new THREE.OctahedronGeometry(0.1, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.add(g, spikeGeo, this.goldMat, Math.sin(a) * 0.35, 1.2, -Math.cos(a) * 0.35);
    }
    this.add(g, gemGeo, this.accentMat, 0, 1.0, -0.4);
    return g;
  }

  private buildCatEars(): THREE.Group {
    const g = new THREE.Group();
    this.buildBaseHairCap(g);
    const bandGeo = this.geo(new THREE.TorusGeometry(0.85, 0.06, 8, 24, Math.PI));
    this.add(g, bandGeo, this.accentMat, 0, 0.15, -0.05);
    const earGeo = this.geo(new THREE.ConeGeometry(0.27, 0.54, 10));
    const innerGeo = this.geo(new THREE.ConeGeometry(0.15, 0.33, 8));
    for (const side of [-1, 1]) {
      const ear = this.add(g, earGeo, this.accentMat, side * 0.56, 0.94, -0.04);
      ear.rotation.z = -side * 0.35;
      const inner = this.add(g, innerGeo, this.blushMat, side * 0.55, 0.9, -0.12);
      inner.rotation.z = -side * 0.35;
    }
    return g;
  }

  private buildWings(): void {
    this.wingsGroup.position.set(0, 0.55, 0.6);
    this.posePivot.add(this.wingsGroup);
    const upperGeo = this.geo(new THREE.CapsuleGeometry(0.32, 1.65, 8, 12));
    upperGeo.rotateZ(Math.PI / 2);
    const midGeo = this.geo(new THREE.CapsuleGeometry(0.25, 1.25, 6, 10));
    midGeo.rotateZ(Math.PI / 2);
    const tipGeo = this.geo(new THREE.CapsuleGeometry(0.22, 0.95, 6, 10));
    tipGeo.rotateZ(Math.PI / 2);
    for (const [side, pivot] of [
      [-1, this.leftWing],
      [1, this.rightWing],
    ] as const) {
      pivot.position.set(side * 0.22, 0, 0);
      const u = this.add(pivot, upperGeo, this.whiteMat, side * 1.15, 0.24, 0.1);
      u.scale.set(1, 0.95, 0.38);
      u.rotation.z = side * 0.14;
      const m = this.add(pivot, midGeo, this.whiteMat, side * 1.05, -0.14, 0.14);
      m.scale.set(1, 0.85, 0.36);
      m.rotation.z = -side * 0.08;
      const t = this.add(pivot, tipGeo, this.accentMat, side * 2.15, 0.36, 0.16);
      t.scale.set(1, 0.85, 0.34);
      t.rotation.z = side * 0.24;
      this.wingsGroup.add(pivot);
    }
  }

  private buildCape(): void {
    this.capeGroup.position.set(0, 0.84, 0.58);
    this.posePivot.add(this.capeGroup);
    const claspGeo = this.geo(new THREE.SphereGeometry(0.14, 10, 8));
    this.add(this.capeGroup, claspGeo, this.goldMat, -0.45, 0, 0.06);
    this.add(this.capeGroup, claspGeo, this.goldMat, 0.45, 0, 0.06);

    const topGeo = this.geo(new THREE.BoxGeometry(1.24, 0.72, 0.09));
    this.capeMeshes.push(this.add(this.capeGroup, topGeo, this.accentMat, 0, -0.32, 0.1));
    this.capeMid.position.set(0, -0.68, 0.1);
    this.capeGroup.add(this.capeMid);
    const midGeo = this.geo(new THREE.BoxGeometry(1.48, 0.78, 0.08));
    this.capeMeshes.push(this.add(this.capeMid, midGeo, this.accentMat, 0, -0.38, 0));
    this.capeTip.position.set(0, -0.76, 0);
    this.capeMid.add(this.capeTip);
    const tipGeo = this.geo(new THREE.BoxGeometry(1.7, 0.62, 0.075));
    this.capeMeshes.push(this.add(this.capeTip, tipGeo, this.accentMat, 0, -0.31, 0));
    const trimGeo = this.geo(new THREE.BoxGeometry(1.74, 0.16, 0.085));
    this.add(this.capeTip, trimGeo, this.goldMat, 0, -0.64, 0);

    // 金色星光披风专属星芒点缀
    const starGemGeo = this.geo(new THREE.OctahedronGeometry(0.14, 0));
    this.add(this.starCapeDecor, starGemGeo, this.coreMat, 0, -0.35, 0.08).scale.set(1.2, 1.2, 0.4);
    this.add(this.starCapeDecor, starGemGeo, this.whiteMat, -0.44, -0.55, 0.08).scale.set(0.85, 0.85, 0.4);
    this.add(this.starCapeDecor, starGemGeo, this.whiteMat, 0.44, -0.55, 0.08).scale.set(0.85, 0.85, 0.4);
    this.capeMid.add(this.starCapeDecor);
    this.starCapeDecor.visible = false;
  }

  private buildJetpack(): [THREE.Mesh, THREE.Mesh] {
    this.jetpackGroup.position.set(0, 0.36, 0.68);
    this.posePivot.add(this.jetpackGroup);
    const bridgeGeo = this.geo(new THREE.BoxGeometry(0.96, 0.56, 0.28));
    this.add(this.jetpackGroup, bridgeGeo, this.darkMat, 0, 0.08, -0.05);
    const coreGeo = this.geo(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 14));
    coreGeo.rotateX(Math.PI / 2);
    this.add(this.jetpackGroup, coreGeo, this.coreMat, 0, 0.08, 0.12);

    const tankGeo = this.geo(new THREE.CapsuleGeometry(0.24, 0.68, 8, 14));
    const bandGeo = this.geo(new THREE.TorusGeometry(0.24, 0.045, 6, 14));
    bandGeo.rotateX(Math.PI / 2);
    const nozzleGeo = this.geo(new THREE.CylinderGeometry(0.16, 0.22, 0.24, 12));
    const flameGeo = this.geo(new THREE.ConeGeometry(0.21, 0.8, 10));
    flameGeo.rotateX(Math.PI);
    const flames: THREE.Mesh[] = [];
    for (const side of [-1, 1]) {
      this.add(this.jetpackGroup, tankGeo, this.whiteMat, side * 0.38, 0.05, 0.06);
      this.add(this.jetpackGroup, bandGeo, this.accentMat, side * 0.38, 0.26, 0.06);
      this.add(this.jetpackGroup, nozzleGeo, this.darkMat, side * 0.38, -0.58, 0.06);
      flames.push(this.add(this.jetpackGroup, flameGeo, this.flameMat, side * 0.38, -1.04, 0.06));
    }
    return [flames[0], flames[1]];
  }

  private buildCopter(): THREE.Mesh {
    this.copterGroup.position.set(0, 0.96, 0);
    this.headGroup.add(this.copterGroup);
    const stemGeo = this.geo(new THREE.CylinderGeometry(0.06, 0.08, 0.52, 10));
    this.add(this.copterGroup, stemGeo, this.goldMat, 0, 0.24, 0);
    const hubGeo = this.geo(new THREE.SphereGeometry(0.14, 12, 10));
    this.add(this.copterGroup, hubGeo, this.accentMat, 0, 0.52, 0);
    this.copterBlades.position.set(0, 0.54, 0);
    this.copterGroup.add(this.copterBlades);
    const bladeGeo = this.geo(new THREE.CapsuleGeometry(0.08, 1.9, 6, 10));
    bladeGeo.rotateZ(Math.PI / 2);
    const b1 = this.add(this.copterBlades, bladeGeo, this.accentMat, 0, 0, 0);
    b1.scale.set(1, 0.45, 1.3);
    const b2 = this.add(this.copterBlades, bladeGeo, this.whiteMat, 0, 0.01, 0);
    b2.scale.set(1, 0.45, 1.3);
    b2.rotation.y = Math.PI / 2;
    const discGeo = this.geo(new THREE.CircleGeometry(1.12, 24));
    discGeo.rotateX(-Math.PI / 2);
    const disc = this.add(this.copterGroup, discGeo, this.discMat, 0, 0.54, 0);
    disc.visible = false;
    return disc;
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private add(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // 仅给不透明主体零件套柔和深靛蓝细描边（跳过发光核心、火焰、半透明与小五官）
    if (
      m !== this.discMat &&
      m !== this.flameMat &&
      m !== this.coreMat &&
      m !== this.photoMat &&
      m !== this.blushMat &&
      m !== this.darkMat &&
      m !== this.lensMat &&
      !(g instanceof THREE.CircleGeometry)
    ) {
      const outline = new THREE.Mesh(g, this.outlineMat);
      outline.scale.setScalar(1.055);
      mesh.add(outline);
    }
    parent.add(mesh);
    return mesh;
  }

  applyConfig(cfg: AvatarConfig): void {
    this.accessory = cfg.accessory;
    this.skinMat.color.setHex(cfg.skin);
    this.suitMat.color.setHex(cfg.suit);
    this.accentMat.color.setHex(cfg.accent);
    this.wingsGroup.visible = cfg.accessory === 'wings';
    const isStarCape = cfg.accessory === 'starCape';
    this.capeGroup.visible = cfg.accessory === 'cape' || isStarCape;
    this.scarfTail1.visible = !this.capeGroup.visible;
    this.starCapeDecor.visible = isStarCape;
    const capeMat = isStarCape ? this.starCapeMat : this.accentMat;
    for (const m of this.capeMeshes) m.material = capeMat;
    this.jetpackGroup.visible = cfg.accessory === 'jetpack';
    this.copterGroup.visible = cfg.accessory === 'copter';
    for (const [id, group] of Object.entries(this.headgearGroups) as [HeadgearId, THREE.Group][]) {
      group.visible = id === cfg.headgear;
    }
    this.setPhoto(cfg.photoDataUrl, cfg.photoTarget);
  }

  private setPhoto(dataUrl: string | null, target: PhotoTarget): void {
    this.photoTarget = target;
    if (!dataUrl) {
      this.lastPhotoUrl = null;
      this.hasPhoto = false;
      this.syncPhotoVisibility();
      return;
    }
    if (dataUrl === this.lastPhotoUrl) {
      this.syncPhotoVisibility();
      return;
    }
    this.lastPhotoUrl = dataUrl;
    const img = new Image();
    this.photoImg = img;
    img.onload = () => {
      if (this.photoImg !== img || !this.photoCtx) return;
      const ctx = this.photoCtx;
      ctx.clearRect(0, 0, 256, 256);
      ctx.save();
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      const s = Math.min(img.width, img.height);
      const sx = (img.width - s) * 0.5;
      const sy = (img.height - s) * 0.5;
      ctx.drawImage(img, sx, sy, s, s, 0, 0, 256, 256);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(128, 128, 120, 0, Math.PI * 2);
      ctx.stroke();
      this.photoTex.needsUpdate = true;
      this.hasPhoto = true;
      this.syncPhotoVisibility();
    };
    img.onerror = () => {
      if (this.photoImg !== img) return;
      this.hasPhoto = false;
      this.syncPhotoVisibility();
    };
    img.src = dataUrl;
  }

  private syncPhotoVisibility(): void {
    const onFace = this.hasPhoto && this.photoTarget === 'face';
    const onBadge = this.hasPhoto && this.photoTarget === 'badge';
    this.photoFaceMesh.visible = onFace;
    this.defaultFace.visible = !onFace;
    this.photoBadgeMesh.visible = onBadge;
    this.defaultBadgeMesh.visible = !onBadge;
  }

  setFirstPerson(fp: boolean): void {
    if (fp === this.firstPerson) return;
    this.firstPerson = fp;
    this.posePivot.visible = !fp;
  }

  /** 收集星星或穿环时的开心欢呼一跃（防晕、不翻滚不回头） */
  triggerCelebrate(): void {
    this.celebrateTimer = 0.55;
  }

  /** 将当前配饰对应的左右尾迹局部坐标写入输出向量（避免帧内分配） */
  getTrailOffsets(left: THREE.Vector3, right: THREE.Vector3): void {
    if (this.accessory === 'wings') {
      left.set(-2.6, 0.55, 0.8);
      right.set(2.6, 0.55, 0.8);
    } else if (this.accessory === 'jetpack') {
      left.set(-0.38, -0.35, 1.55);
      right.set(0.38, -0.35, 1.55);
    } else if (this.accessory === 'cape' || this.accessory === 'starCape') {
      left.set(-0.75, -0.1, 1.85);
      right.set(0.75, -0.1, 1.85);
    } else {
      left.set(-0.85, 0.25, 1.1);
      right.set(0.85, 0.25, 1.1);
    }
  }

  update(dt: number, t: number, speed: number): void {
    const speed01 = clamp(speed / CONFIG.maxSpeed, 0, 1);
    const targetBlend = clamp((speed - 3) / 16, 0, 1);
    this.flightBlend = damp(this.flightBlend, targetBlend, 6, dt);
    const f = this.flightBlend;

    // 开心欢呼一跃：始终朝前飞，不做 180° 翻转或硬核滚转（防晕）
    this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    const cel = this.celebrateTimer > 0 ? 1 - this.celebrateTimer / 0.55 : 0;
    const cheer = this.celebrateTimer > 0 ? Math.sin(cel * Math.PI) : 0;

    // 整体俯身倾角 + 悬停浮动 + 欢呼轻跃（始终朝前、相机永不滚转）
    this.posePivot.rotation.set(-f * Math.PI * 0.42 + cheer * 0.14, 0, 0);
    this.posePivot.position.y = Math.sin(t * 3.2) * (0.18 * (1 - f) + 0.05 * f) + cheer * 0.45;
    this.headGroup.rotation.x = f * Math.PI * 0.34 - cheer * 0.1;

    // 自然定时眨眼 + 欢呼时开心眯眼笑
    if (this.defaultFace.visible) {
      this.smileMesh.scale.set(1 + cheer * 0.35, 1 + cheer * 0.5, 1);
      if (cheer > 0.15) {
        this.leftEye.scale.y = Math.max(0.25, 1 - cheer * 0.72);
        this.rightEye.scale.y = Math.max(0.25, 1 - cheer * 0.72);
      } else if (this.blinkElapsed >= 0) {
        this.blinkElapsed += dt;
        const p = this.blinkElapsed / 0.14;
        if (p >= 1) {
          this.blinkElapsed = -1;
          this.leftEye.scale.y = 1;
          this.rightEye.scale.y = 1;
        } else {
          const sy = Math.max(0.12, Math.abs(Math.cos(p * Math.PI)));
          this.leftEye.scale.y = sy;
          this.rightEye.scale.y = sy;
        }
      } else {
        this.leftEye.scale.y = 1;
        this.rightEye.scale.y = 1;
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkElapsed = 0;
          this.blinkTimer = 2.8 + Math.random() * 2.4;
        }
      }
    }

    // 围巾长尾随风律动
    const scarfWave = Math.sin(t * (7.5 + speed01 * 11)) * (0.18 + speed01 * 0.24);
    this.scarfTail1.rotation.set(-(0.35 + f * 0.75 + scarfWave * 0.5), 0.12, scarfWave * 0.22);
    this.scarfTail2.rotation.x = -(0.18 + scarfWave * 0.85);

    // 双臂：悬停微张轻摆 → 平飞超人式前伸；收集星星时轻快上扬欢呼
    const armWave = Math.sin(t * 4.2) * 0.16 * (1 - f);
    const cheerArm = cheer * (1.8 * (1 - f) + 0.38 * f);
    this.leftArm.rotation.set(f * Math.PI * 0.92 + armWave + cheerArm, 0, -0.35 * (1 - f) - 0.12 * f - cheer * 0.28);
    this.rightArm.rotation.set(f * Math.PI * 0.98 - armWave + cheerArm, 0, 0.35 * (1 - f) + 0.12 * f + cheer * 0.28);

    // 双腿
    const kick = Math.sin(t * 5.2) * (0.28 * (1 - f) + 0.08 * f);
    this.leftLeg.rotation.x = 0.15 * f + kick;
    this.rightLeg.rotation.x = 0.15 * f - kick;

    // 双马尾随速度向后飘
    if (this.headgearGroups.twintails.visible) {
      const tailWave = Math.sin(t * (5 + speed01 * 8)) * 0.15;
      this.leftTail.rotation.x = -(0.2 + f * 0.55 + tailWave);
      this.rightTail.rotation.x = -(0.2 + f * 0.55 - tailWave);
    }

    // 配饰动态动画
    if (this.wingsGroup.visible) {
      const flap = Math.sin(t * (6.5 + speed01 * 9)) * (0.48 - speed01 * 0.12);
      this.leftWing.rotation.y = 0.25 + flap;
      this.rightWing.rotation.y = -0.25 - flap;
    } else if (this.capeGroup.visible) {
      const flutter = Math.sin(t * (7 + speed01 * 12)) * (0.12 + speed01 * 0.18);
      this.capeGroup.rotation.x = -(0.26 + f * 0.25 + flutter * 0.45);
      this.capeMid.rotation.x = -(0.12 + flutter);
      this.capeTip.rotation.x = 0.08 + flutter * 1.1;
    } else if (this.jetpackGroup.visible) {
      const flameScale = 0.45 + speed01 * 1.15 + Math.sin(t * 28) * 0.14;
      this.flameLeft.scale.set(1, flameScale, 1);
      this.flameRight.scale.set(1, flameScale * 0.94, 1);
      this.flameLeft.visible = speed > 1.5;
      this.flameRight.visible = speed > 1.5;
    } else if (this.copterGroup.visible) {
      this.copterBlades.rotation.y += dt * (12 + speed01 * 38);
      this.copterDisc.visible = speed > 10;
    }
  }

  dispose(): void {
    this.photoImg = null;
    for (const g of this.geometries) g.dispose();
    for (const m of [
      this.skinMat,
      this.suitMat,
      this.accentMat,
      this.hairMat,
      this.darkMat,
      this.whiteMat,
      this.blushMat,
      this.goldMat,
      this.starCapeMat,
      this.lensMat,
      this.coreMat,
      this.flameMat,
      this.discMat,
      this.outlineMat,
      this.photoMat,
    ]) {
      m.dispose();
    }
    this.photoTex.dispose();
    this.root.removeFromParent();
  }
}
