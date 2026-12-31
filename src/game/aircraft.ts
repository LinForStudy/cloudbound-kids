// 飞行载体（默认 Q 版飞天小超人 / 可切换低多边形小飞机）、尾迹粒子与地面高度光斑。
import * as THREE from 'three';
import { AvatarConfig, CONFIG, CraftMode, LIVERIES, Livery, clamp } from './types';
import { getTerrainHeight } from './noise';
import { ParticlePool } from './particles';
import { HeroModel } from './hero';

const MAX_TRAIL_COLORS = 5;

function createSoftDiscTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Aircraft {
  readonly root = new THREE.Group();
  readonly marker = new THREE.Group();
  readonly trail: ParticlePool;
  private readonly bodyMat = new THREE.MeshStandardMaterial({ color: 0x4aa8ff, roughness: 0.42, metalness: 0.12, flatShading: true });
  private readonly wingMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.08, flatShading: true });
  private readonly accentMat = new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.4, metalness: 0.14, flatShading: true });
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x3d405b, roughness: 0.5, metalness: 0.15, flatShading: true });
  private readonly glassMat = new THREE.MeshPhongMaterial({
    color: 0xbfefff,
    specular: 0xffffff,
    shininess: 90,
    transparent: true,
    opacity: 0.55,
  });
  private readonly discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false });
  private readonly outlineMat = new THREE.MeshBasicMaterial({ color: 0x23395b, side: THREE.BackSide });
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false });
  private readonly lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly planeGroup = new THREE.Group();
  private readonly hero = new HeroModel();
  private readonly propeller = new THREE.Group();
  private readonly propDisc: THREE.Mesh;
  private readonly fpHidden: THREE.Object3D[] = [];
  private readonly shadow: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly line: THREE.Mesh;
  private readonly trailColors: THREE.Color[] = [];
  private readonly trailLeft = new THREE.Vector3();
  private readonly trailRight = new THREE.Vector3();
  private trailColorCount = 1;
  private trailIndex = 0;
  private emitAcc = 0;
  private firstPerson = false;
  private craftMode: CraftMode = 'hero';
  private lastLivery: Livery = LIVERIES[0];
  private lastAvatarAccent = 0xffc93c;
  private lastAvatarTrailId = LIVERIES[0].id;
  private readonly tmp = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly quat = new THREE.Quaternion();
  private readonly white = new THREE.Color(0xffffff);

  constructor() {
    for (let i = 0; i < MAX_TRAIL_COLORS; i++) this.trailColors.push(new THREE.Color(0xffffff));
    const model = this.planeGroup;
    this.root.add(model, this.hero.root);
    this.planeGroup.visible = false;

    const fuselageGeo = this.geo(new THREE.CylinderGeometry(0.82, 0.36, 5.1, 10));
    fuselageGeo.rotateX(-Math.PI / 2);
    const fuselage = this.add(model, fuselageGeo, this.bodyMat, 0, 0, 0);
    // 机身涂装拉花环 + 机头进气环
    const stripeGeo = this.geo(new THREE.CylinderGeometry(0.75, 0.67, 0.65, 10));
    stripeGeo.rotateX(-Math.PI / 2);
    const stripe = this.add(model, stripeGeo, this.accentMat, 0, 0, -1.15);
    const cowlGeo = this.geo(new THREE.TorusGeometry(0.78, 0.12, 8, 16));
    const cowl = this.add(model, cowlGeo, this.wingMat, 0, 0, -2.52);
    const noseGeo = this.geo(new THREE.ConeGeometry(0.78, 1.25, 10));
    noseGeo.rotateX(-Math.PI / 2);
    this.add(model, noseGeo, this.accentMat, 0, 0, -3.15);

    const bladeGeo = this.geo(new THREE.BoxGeometry(0.25, 2.6, 0.08));
    this.add(this.propeller, bladeGeo, this.darkMat, 0, 0, 0);
    this.add(this.propeller, bladeGeo, this.darkMat, 0, 0, 0).rotation.z = Math.PI / 2;
    this.propeller.position.set(0, 0, -3.8);
    model.add(this.propeller);
    const discGeo = this.geo(new THREE.CircleGeometry(1.35, 20));
    this.propDisc = this.add(model, discGeo, this.discMat, 0, 0, -3.83);
    this.propDisc.visible = false;

    const canopyGeo = this.geo(new THREE.SphereGeometry(0.7, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    const canopy = this.add(model, canopyGeo, this.glassMat, 0, 0.5, -0.6);
    canopy.scale.set(0.9, 0.85, 1.5);
    // 弧形风挡边框
    const frameGeo = this.geo(new THREE.TorusGeometry(0.64, 0.06, 6, 16, Math.PI));
    const frame = this.add(model, frameGeo, this.darkMat, 0, 0.52, -1.15);
    frame.rotation.x = -0.25;

    const wingGeo = this.geo(new THREE.BoxGeometry(8.2, 0.2, 1.65));
    this.add(model, wingGeo, this.wingMat, 0, -0.15, -0.6);
    const aileronGeo = this.geo(new THREE.BoxGeometry(2.2, 0.14, 0.34));
    this.add(model, aileronGeo, this.bodyMat, 2.4, -0.14, 0.26);
    this.add(model, aileronGeo, this.bodyMat, -2.4, -0.14, 0.26);
    const tipGeo = this.geo(new THREE.BoxGeometry(0.55, 0.32, 1.75));
    this.add(model, tipGeo, this.accentMat, 4.15, -0.15, -0.6);
    this.add(model, tipGeo, this.accentMat, -4.15, -0.15, -0.6);

    // 卡通双轮起落架与尾轮
    const strutGeo = this.geo(new THREE.CylinderGeometry(0.07, 0.07, 1.05, 6));
    const wheelGeo = this.geo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12));
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = this.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.25, 10));
    hubGeo.rotateZ(Math.PI / 2);
    const gearParts: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      const strut = this.add(model, strutGeo, this.darkMat, side * 1.15, -0.68, -1.25);
      strut.rotation.z = side * -0.24;
      const wheel = this.add(model, wheelGeo, this.darkMat, side * 1.32, -1.12, -1.25);
      const hub = this.add(model, hubGeo, this.accentMat, side * 1.32, -1.12, -1.25);
      gearParts.push(strut, wheel, hub);
    }
    const tailWheel = this.add(model, wheelGeo, this.darkMat, 0, -0.46, 2.25);
    tailWheel.scale.setScalar(0.55);
    gearParts.push(tailWheel);

    const finGeo = this.geo(new THREE.BoxGeometry(0.16, 1.45, 1.15));
    const fin = this.add(model, finGeo, this.accentMat, 0, 0.82, 2.25);
    const stabGeo = this.geo(new THREE.BoxGeometry(3.1, 0.14, 0.82));
    const stab = this.add(model, stabGeo, this.wingMat, 0, 0.1, 2.35);
    // 第一人称时隐藏：机身、拉花、座舱罩、边框、起落架、尾翼、螺旋桨叶片（保留机鼻与机翼作为参照）
    this.fpHidden.push(fuselage, stripe, cowl, canopy, frame, fin, stab, this.propeller, ...gearParts);

    this.trail = new ParticlePool(700, { gravity: -0.4, drag: 1.4, additive: true });

    // 地面高度锚点：柔和阴影 + 脉动圆环 + 垂直细线
    this.shadowTex = createSoftDiscTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x1d3557,
      map: this.shadowTex,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const flat = this.geo(new THREE.CircleGeometry(1, 28));
    flat.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(flat, this.shadowMat);
    this.shadow.renderOrder = 2;
    const ringGeo = this.geo(new THREE.RingGeometry(0.82, 1, 40));
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, this.ringMat);
    this.ring.renderOrder = 3;
    const lineGeo = this.geo(new THREE.CylinderGeometry(0.06, 0.06, 1, 4));
    lineGeo.translate(0, 0.5, 0);
    this.line = new THREE.Mesh(lineGeo, this.lineMat);
    const pad = new THREE.Group();
    pad.add(this.shadow, this.ring);
    this.marker.add(pad, this.line);
    pad.name = 'pad';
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
    if (m !== this.glassMat && m !== this.discMat && m !== this.darkMat) {
      const outline = new THREE.Mesh(g, this.outlineMat);
      outline.scale.setScalar(1.045);
      mesh.add(outline);
    }
    parent.add(mesh);
    return mesh;
  }

  setCraftMode(mode: CraftMode): void {
    this.craftMode = mode;
    this.hero.root.visible = mode === 'hero';
    this.planeGroup.visible = mode === 'plane';
    this.syncTrailPalette();
  }

  setLivery(l: Livery): void {
    this.lastLivery = l;
    this.bodyMat.color.setHex(l.body);
    this.wingMat.color.setHex(l.wing);
    this.accentMat.color.setHex(l.accent);
    this.syncTrailPalette();
  }

  setAvatar(avatar: AvatarConfig): void {
    this.hero.applyConfig(avatar);
    this.lastAvatarAccent = avatar.accent;
    this.lastAvatarTrailId = avatar.trailId;
    this.syncTrailPalette();
  }

  triggerCelebrate(): void {
    if (this.craftMode === 'hero') this.hero.triggerCelebrate();
  }

  private syncTrailPalette(): void {
    const trailSource =
      this.craftMode === 'hero'
        ? (LIVERIES.find((l) => l.id === this.lastAvatarTrailId) ?? LIVERIES[0])
        : this.lastLivery;
    const accentHex = this.craftMode === 'hero' ? this.lastAvatarAccent : this.lastLivery.accent;
    this.ringMat.color.setHex(accentHex).lerp(this.white, 0.4);
    this.trailColorCount = Math.min(MAX_TRAIL_COLORS, Math.max(1, trailSource.trail.length));
    for (let i = 0; i < this.trailColorCount; i++) this.trailColors[i].setHex(trailSource.trail[i]);
  }

  setFirstPerson(fp: boolean): void {
    if (fp === this.firstPerson) return;
    this.firstPerson = fp;
    for (const o of this.fpHidden) o.visible = !fp;
    this.propDisc.visible = fp;
    this.hero.setFirstPerson(fp);
  }

  syncPose(pos: THREE.Vector3, yaw: number, pitch: number, bank: number): void {
    this.root.position.copy(pos);
    this.root.rotation.set(pitch, yaw, bank, 'YXZ');
  }

  update(dt: number, t: number, speed: number): void {
    const speed01 = clamp(speed / CONFIG.maxSpeed, 0, 1);
    if (this.craftMode === 'hero') {
      this.hero.update(dt, t, speed);
    } else {
      this.propeller.rotation.z += dt * (8 + speed01 * 40);
    }
    this.root.updateMatrixWorld();

    // 尾迹
    if (speed > 4) {
      if (this.craftMode === 'hero') {
        this.hero.getTrailOffsets(this.trailLeft, this.trailRight);
      } else {
        this.trailLeft.set(-4.2, -0.15, 0.2);
        this.trailRight.set(4.2, -0.15, 0.2);
      }
      this.emitAcc += dt * (12 + speed * 1.1);
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        const color = this.trailColors[this.trailIndex % this.trailColorCount];
        this.trailIndex++;
        for (let i = 0; i < 2; i++) {
          this.tmp.copy(i === 0 ? this.trailLeft : this.trailRight).applyMatrix4(this.root.matrixWorld);
          this.trail.emit(
            this.tmp.x,
            this.tmp.y,
            this.tmp.z,
            (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 0.6,
            color,
            1.1 + speed01 * 0.6,
            0.9 + speed01 * 0.5,
            0.75,
          );
        }
      }
    } else {
      this.emitAcc = 0;
    }
    this.trail.update(dt);

    // 地面光斑
    const p = this.root.position;
    const terrain = getTerrainHeight(p.x, p.z);
    const overWater = terrain < CONFIG.waterY;
    const groundY = overWater ? CONFIG.waterY : terrain;
    if (overWater) this.normal.set(0, 1, 0);
    else {
      const e = 1.5;
      this.normal
        .set(getTerrainHeight(p.x - e, p.z) - getTerrainHeight(p.x + e, p.z), 2 * e, getTerrainHeight(p.x, p.z - e) - getTerrainHeight(p.x, p.z + e))
        .normalize();
    }
    const alt = Math.max(0, p.y - groundY);
    const pad = this.marker.children[0];
    this.quat.setFromUnitVectors(this.up, this.normal);
    pad.quaternion.copy(this.quat);
    pad.position.set(p.x, groundY + 0.25, p.z);
    const s = 2.4 + alt * 0.045;
    pad.scale.set(s, 1, s);
    this.shadowMat.opacity = clamp(0.55 - alt / 260, 0.18, 0.55);
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    this.ringMat.opacity = clamp(0.95 - alt / 180, 0.3, 0.95) * (0.7 + pulse * 0.3);
    this.ring.scale.setScalar(1 + pulse * 0.08);
    this.line.position.set(p.x, groundY + 0.25, p.z);
    this.line.scale.y = Math.max(0.01, alt - 1);
    this.line.visible = alt > 4;
  }

  dispose(): void {
    this.hero.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of [
      this.bodyMat,
      this.wingMat,
      this.accentMat,
      this.darkMat,
      this.glassMat,
      this.discMat,
      this.outlineMat,
      this.shadowMat,
      this.ringMat,
      this.lineMat,
    ]) {
      m.dispose();
    }
    this.shadowTex.dispose();
    this.trail.dispose();
    this.root.removeFromParent();
    this.marker.removeFromParent();
  }
}
