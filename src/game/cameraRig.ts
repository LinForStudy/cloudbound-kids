// 第一/第三人称相机：位置、目标点、FOV 在 0.3s 内平滑插值；相机永不滚转（防晕）。
import * as THREE from 'three';
import { CONFIG, ViewMode, clamp, damp } from './types';
import { getGroundHeight } from './noise';
import type { FlightController } from './controller';

export interface HudAnchor {
  /** 0=第三人称，1=第一人称（已缓动） */
  firstPerson: number;
  /** 准星屏幕坐标（像素） */
  aimX: number;
  aimY: number;
  aimVisible: boolean;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: ViewMode = ViewMode.ThirdPerson;
  readonly anchor: HudAnchor = { firstPerson: 0, aimX: 0, aimY: 0, aimVisible: false };
  private blend = 0;
  private eased = 0;
  private previewMode = false;
  private previewBlend = 0;
  private previewAngle = 0.32;
  private speedFov = 0;
  private initialized = false;
  private readonly thirdPos = new THREE.Vector3();
  private readonly thirdTarget = new THREE.Vector3();
  private readonly firstPos = new THREE.Vector3();
  private readonly firstTarget = new THREE.Vector3();
  private readonly previewPos = new THREE.Vector3();
  private readonly previewTarget = new THREE.Vector3();
  private readonly flightPos = new THREE.Vector3();
  private readonly flightTarget = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  // 抬高视点：机鼻只占屏幕底部约 1/5，作为极简参照而不遮挡视线
  private readonly cockpit = new THREE.Vector3(0, 2.2, -0.3);
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly quat = new THREE.Quaternion();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CONFIG.fovThird, aspect, 0.1, 2600);
  }

  toggle(): ViewMode {
    this.mode = this.mode === ViewMode.ThirdPerson ? ViewMode.FirstPerson : ViewMode.ThirdPerson;
    return this.mode;
  }

  get firstPersonAmount(): number {
    return this.eased * (1 - this.previewBlend);
  }

  get isPreview(): boolean {
    return this.previewMode;
  }

  setPreview(active: boolean): void {
    this.previewMode = active;
    if (active) this.previewAngle = 0.32;
  }

  orbitPreview(dx: number): void {
    this.previewAngle -= dx * 0.008;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 传送/重置后立即贴合，避免长距离插值 */
  snap(): void {
    this.initialized = false;
  }

  update(dt: number, flight: FlightController, viewW: number, viewH: number): void {
    const p = flight.position;
    const yaw = flight.yaw;
    const pitch = flight.pitch * 0.45;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    // 第三人称：机尾后上方，轻微跟随俯仰
    this.desired.set(
      p.x + Math.sin(yaw) * cp * CONFIG.thirdDistance,
      p.y - sp * CONFIG.thirdDistance + CONFIG.thirdHeight,
      p.z + Math.cos(yaw) * cp * CONFIG.thirdDistance,
    );
    const camFloor = getGroundHeight(this.desired.x, this.desired.z) + 2;
    if (this.desired.y < camFloor) this.desired.y = camFloor;
    if (!this.initialized) this.thirdPos.copy(this.desired);
    else this.thirdPos.lerp(this.desired, 1 - Math.exp(-7 * dt));
    this.thirdTarget.copy(p).addScaledVector(flight.forward, 8);
    this.thirdTarget.y += 1.5;

    // 第一人称：座舱位置，只取 yaw/pitch，不带侧倾滚转
    this.euler.set(flight.pitch, yaw, 0, 'YXZ');
    this.quat.setFromEuler(this.euler);
    this.firstPos.copy(this.cockpit).applyQuaternion(this.quat).add(p);
    this.firstTarget.copy(this.firstPos).addScaledVector(flight.forward, 30);
    this.initialized = true;

    // 0.3s 线性推进 + smoothstep 缓动
    const target = this.mode === ViewMode.FirstPerson ? 1 : 0;
    const step = dt / CONFIG.cameraBlendTime;
    this.blend = target > this.blend ? Math.min(target, this.blend + step) : Math.max(target, this.blend - step);
    const e = this.blend * this.blend * (3 - 2 * this.blend);
    this.eased = e;

    // 装扮正面预览镜头平滑推进（0.35s）
    const pTarget = this.previewMode ? 1 : 0;
    const pStep = dt / 0.35;
    this.previewBlend = pTarget > this.previewBlend ? Math.min(pTarget, this.previewBlend + pStep) : Math.max(pTarget, this.previewBlend - pStep);
    const pe = this.previewBlend * this.previewBlend * (3 - 2 * this.previewBlend);

    this.flightPos.lerpVectors(this.thirdPos, this.firstPos, e);
    this.flightTarget.lerpVectors(this.thirdTarget, this.firstTarget, e);

    // 装扮正面特写：位于人物正面斜前方，目标略向右偏，使角色清晰居于画面左侧避开右侧装扮抽屉
    const orbitYaw = yaw + Math.PI + this.previewAngle;
    const dist = 6.6;
    const so = Math.sin(orbitYaw);
    const co = Math.cos(orbitYaw);
    this.previewPos.set(p.x + so * dist, p.y + 1.55, p.z + co * dist);
    // 相机右方向量 = (co, 0, -so)
    this.previewTarget.set(p.x + co * 1.15, p.y + 0.72, p.z - so * 1.15);

    const cam = this.camera;
    cam.position.lerpVectors(this.flightPos, this.previewPos, pe);
    const floor = getGroundHeight(cam.position.x, cam.position.z) + 1.2;
    if (cam.position.y < floor) cam.position.y = floor;
    this.lookTarget.lerpVectors(this.flightTarget, this.previewTarget, pe);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.lookTarget);

    // FOV：视角插值 + 速度感（装扮特写时使用柔和 48° 人像焦段）
    const speed01 = clamp(flight.speed / CONFIG.maxSpeed, 0, 1);
    this.speedFov = damp(this.speedFov, speed01 * CONFIG.fovSpeedBoost, 3, dt);
    const flightFov = CONFIG.fovThird + (CONFIG.fovFirst - CONFIG.fovThird) * e + this.speedFov;
    const fov = flightFov + (48 - flightFov) * pe;
    if (Math.abs(fov - cam.fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    // 风挡 HUD 锚点：机头前方 60m 的投影点（装扮预览时隐藏准星与风挡）
    this.aim.copy(p).addScaledVector(flight.forward, 60).project(cam);
    this.anchor.firstPerson = e * (1 - pe);
    this.anchor.aimVisible = pe < 0.25 && this.aim.z < 1;
    this.anchor.aimX = (this.aim.x * 0.5 + 0.5) * viewW;
    this.anchor.aimY = (-this.aim.y * 0.5 + 0.5) * viewH;
  }
}
