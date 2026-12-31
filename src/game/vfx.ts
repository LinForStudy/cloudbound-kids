// 3D 魔法特效池：收星/穿环/戳球/投递时绽放的扩散能量光环（Shockwave Rings），预分配零帧内创建。
import * as THREE from 'three';

interface ShockRing {
  mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  age: number;
  duration: number;
  maxScale: number;
  active: boolean;
}

const POOL_SIZE = 12;

export class VfxPool {
  readonly group = new THREE.Group();
  private readonly geo: THREE.TorusGeometry;
  private readonly rings: ShockRing[] = [];
  private cursor = 0;

  constructor() {
    this.geo = new THREE.TorusGeometry(1, 0.1, 8, 32);
    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 7;
      this.group.add(mesh);
      this.rings.push({ mesh, age: 0, duration: 0.5, maxScale: 8, active: false });
    }
  }

  /** 在世界坐标生成一道柔和扩散的 3D 能量光环 */
  spawnRing(x: number, y: number, z: number, colorHex: number, maxScale = 9, duration = 0.55, yaw = 0, flat = false): void {
    const r = this.rings[this.cursor];
    this.cursor = (this.cursor + 1) % POOL_SIZE;
    r.active = true;
    r.age = 0;
    r.duration = duration;
    r.maxScale = maxScale;
    r.mesh.material.color.setHex(colorHex);
    r.mesh.material.opacity = 0.9;
    r.mesh.position.set(x, y, z);
    if (flat) r.mesh.rotation.set(Math.PI / 2, 0, 0);
    else r.mesh.rotation.set(0, yaw, 0);
    r.mesh.scale.setScalar(0.6);
    r.mesh.visible = true;
  }

  update(dt: number): void {
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const k = r.age / r.duration;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const ease = 1 - (1 - k) * (1 - k);
      const s = 0.6 + ease * r.maxScale;
      r.mesh.scale.setScalar(s);
      r.mesh.material.opacity = (1 - k) * (1 - k) * 0.88;
    }
  }

  dispose(): void {
    for (const r of this.rings) r.mesh.material.dispose();
    this.geo.dispose();
    this.group.removeFromParent();
  }
}
