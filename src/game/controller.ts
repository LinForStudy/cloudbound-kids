// 输入（WASD + 鼠标双模式）与街机伪六轴飞行运动学（防晕 + 防穿地）。
import * as THREE from 'three';
import { CONFIG, ControlState, LookDelta, MouseMode, clamp, damp } from './types';
import { getTerrainHeight } from './noise';

export type InputAction = 'toggleView' | 'stabilize' | 'interact' | 'toggleDemo';

const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const MAX_MOUSE_STEP = 160;

export class InputController {
  enabled = false;
  onAction: ((a: InputAction) => void) | null = null;
  onLockChange: ((locked: boolean) => void) | null = null;
  private readonly keys = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private dragging = false;
  private mode: MouseMode = 'drag';
  private locked = false;
  private touchThrottle = 0;
  private touchStrafe = 0;
  private touchLift = 0;
  private lookTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.handleTouchEnd);
    canvas.addEventListener('touchcancel', this.handleTouchEnd);
    document.addEventListener('pointerlockchange', this.handleLockChange);
  }

  setTouchStick(throttle: number, strafe: number): void {
    this.touchThrottle = clamp(throttle, -1, 1);
    this.touchStrafe = clamp(strafe, -1, 1);
  }

  setTouchLift(lift: number): void {
    this.touchLift = clamp(lift, -1, 1);
  }

  get mouseMode(): MouseMode {
    return this.mode;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  setMouseMode(m: MouseMode): void {
    this.mode = m;
    this.dragging = false;
    if (m === 'drag' && this.locked) document.exitPointerLock();
  }

  readControls(out: ControlState): void {
    const k = this.keys;
    if (!this.enabled) {
      out.throttle = out.strafe = out.lift = 0;
      return;
    }
    const kbThrottle = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const kbStrafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const kbLift = (k.has('Space') ? 1 : 0) - (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyC') ? 1 : 0);
    out.throttle = clamp(kbThrottle + this.touchThrottle, -1, 1);
    out.strafe = clamp(kbStrafe + this.touchStrafe, -1, 1);
    out.lift = clamp(kbLift + this.touchLift, -1, 1);
  }

  consumeLook(out: LookDelta): void {
    out.dx = this.enabled ? this.lookDX : 0;
    out.dy = this.enabled ? this.lookDY : 0;
    this.lookDX = 0;
    this.lookDY = 0;
  }

  discardLook(): void {
    this.lookDX = 0;
    this.lookDY = 0;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'F9') {
        e.preventDefault();
        this.onAction?.('toggleDemo');
        return;
      }
      if (this.enabled) {
        if (e.code === 'KeyV') this.onAction?.('toggleView');
        else if (e.code === 'KeyR') this.onAction?.('stabilize');
        else if (e.code === 'KeyE') this.onAction?.('interact');
      }
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
    this.touchThrottle = 0;
    this.touchStrafe = 0;
    this.touchLift = 0;
    this.lookTouchId = null;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (!this.enabled || this.lookTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    this.lookTouchId = t.identifier;
    this.lastTouchX = t.clientX;
    this.lastTouchY = t.clientY;
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        e.preventDefault();
        const dx = (t.clientX - this.lastTouchX) * 1.35;
        const dy = (t.clientY - this.lastTouchY) * 1.35;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        this.lookDX += clamp(dx, -MAX_MOUSE_STEP, MAX_MOUSE_STEP);
        this.lookDY += clamp(dy, -MAX_MOUSE_STEP, MAX_MOUSE_STEP);
        break;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        break;
      }
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (this.mode === 'lock') {
      if (!this.locked) {
        Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined);
      }
    } else if (e.button === 0 || e.button === 2) {
      this.dragging = true;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.locked && !this.dragging) return;
    this.lookDX += clamp(e.movementX, -MAX_MOUSE_STEP, MAX_MOUSE_STEP);
    this.lookDY += clamp(e.movementY, -MAX_MOUSE_STEP, MAX_MOUSE_STEP);
  };

  private handleMouseUp = (): void => {
    this.dragging = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    this.discardLook();
    this.onLockChange?.(this.locked);
  };

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvas.removeEventListener('touchstart', this.handleTouchStart);
    this.canvas.removeEventListener('touchmove', this.handleTouchMove);
    this.canvas.removeEventListener('touchend', this.handleTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.handleTouchEnd);
    document.removeEventListener('pointerlockchange', this.handleLockChange);
    if (this.locked) document.exitPointerLock();
  }
}

export interface FlightEvents {
  /** 撞击地面/障碍的法向速度（>0 表示需要柔和弹开反馈） */
  impact: number;
  /** 落水溅起强度 */
  splash: number;
}

/**
 * 街机伪六轴：只有 yaw / pitch 两个真实姿态，bank 仅为视觉侧倾；
 * 不存在滚转自由度，因此永远不会倒扣翻滚。
 */
export class FlightController {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly forward = new THREE.Vector3(0, 0, -1);
  readonly right = new THREE.Vector3(1, 0, 0);
  readonly events: FlightEvents = { impact: 0, splash: 0 };
  yaw = 0;
  pitch = 0;
  bank = 0;
  speed = 0;
  groundY = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private yawRate = 0;
  private stabilizeTimer = 0;
  private readonly desired = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  reset(x: number, y: number, z: number, yaw: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = 0;
    this.bank = 0;
    this.speed = 0;
    this.yawRate = 0;
    this.stabilizeTimer = 0;
    this.updateBasis();
  }

  /** 视角切换时调用：清零残留角速度，防止切换瞬间继续甩头 */
  clearAngularMomentum(): void {
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.yawRate = 0;
  }

  /** R：一键回正并短暂停稳 */
  stabilize(): void {
    this.clearAngularMomentum();
    this.targetPitch = 0;
    this.speed *= 0.2;
    this.stabilizeTimer = CONFIG.stabilizeTime;
  }

  get isStabilizing(): boolean {
    return this.stabilizeTimer > 0;
  }

  private updateBasis(): void {
    const cp = Math.cos(this.pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  update(dt: number, c: ControlState, look: LookDelta, sensitivity: number): void {
    this.events.impact = 0;
    this.events.splash = 0;
    const stab = this.stabilizeTimer > 0;
    if (stab) this.stabilizeTimer = Math.max(0, this.stabilizeTimer - dt);
    const throttle = stab ? 0 : c.throttle;
    const strafe = stab ? 0 : c.strafe;
    const lift = stab ? 0 : c.lift;

    if (!stab) {
      this.targetYaw -= look.dx * sensitivity;
      this.targetPitch -= look.dy * sensitivity;
    }
    const speedAssist = 0.45 + 0.55 * Math.min(1, this.speed / CONFIG.maxSpeed);
    this.targetYaw -= strafe * CONFIG.turnAssist * speedAssist * dt;
    this.targetPitch = clamp(this.targetPitch, -CONFIG.pitchLimit, CONFIG.pitchLimit);

    const prevYaw = this.yaw;
    this.yaw = damp(this.yaw, this.targetYaw, 9, dt);
    this.pitch = clamp(damp(this.pitch, this.targetPitch, stab ? 4 : 7, dt), -CONFIG.pitchLimit, CONFIG.pitchLimit);
    this.yawRate = dt > 0 ? (this.yaw - prevYaw) / dt : 0;

    // 油门：W 加速，松开保留滑翔惯性缓慢减速，S 轻刹车直到悬停（不倒飞）
    if (throttle > 0) this.speed = Math.min(CONFIG.maxSpeed, this.speed + CONFIG.accel * dt);
    else if (throttle < 0) this.speed = Math.max(0, this.speed - CONFIG.brakeDecel * dt);
    else this.speed = Math.max(0, this.speed - CONFIG.glideDecel * dt);

    this.updateBasis();
    this.desired.copy(this.forward).multiplyScalar(this.speed);
    this.desired.addScaledVector(this.right, strafe * CONFIG.strafeSpeed);
    this.desired.y += lift * CONFIG.climbSpeed;
    if (stab) this.desired.set(0, 0, 0);
    this.velocity.lerp(this.desired, 1 - Math.exp(-(stab ? 5 : 2.6) * dt));
    this.position.addScaledVector(this.velocity, dt);

    // 视觉侧倾：A/D 平移 + 转向角速度合成，限制在 ±maxBank
    const bankTarget = clamp(-strafe * 0.32 + this.yawRate * 0.35, -CONFIG.maxBank, CONFIG.maxBank);
    this.bank = damp(this.bank, stab ? 0 : bankTarget, 5, dt);

    this.enforceGround(dt);
  }

  /** 演示镜头模式：直接按导演轨迹更新姿态与速度，仍保持防穿地约束 */
  applyDemoPose(pos: THREE.Vector3, dir: THREE.Vector3, speed: number, bank: number, dt: number): void {
    this.events.impact = 0;
    this.events.splash = 0;
    this.stabilizeTimer = 0;
    this.position.copy(pos);
    this.forward.copy(dir).normalize();
    this.yaw = this.targetYaw = Math.atan2(-this.forward.x, -this.forward.z);
    this.pitch = this.targetPitch = clamp(Math.asin(clamp(this.forward.y, -1, 1)), -CONFIG.pitchLimit, CONFIG.pitchLimit);
    this.bank = bank;
    this.speed = speed;
    this.yawRate = 0;
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.velocity.copy(this.forward).multiplyScalar(speed);
    this.enforceGround(dt);
  }

  /** 加速风环：柔和向前冲刺（最高 1.32 倍极速，不突兀） */
  applyBoost(impulse: number): void {
    const cap = CONFIG.maxSpeed * 1.32;
    this.speed = Math.min(cap, Math.max(this.speed + impulse, CONFIG.maxSpeed * 0.85));
    this.velocity.addScaledVector(this.forward, impulse * 0.7);
  }

  /** 上升暖气流：在风车谷气柱内柔和托举上升 */
  applyUpdraft(targetVy: number, dt: number): void {
    const blend = 1 - Math.exp(-3.6 * dt);
    if (this.velocity.y < targetVy) {
      this.velocity.y += (targetVy - this.velocity.y) * blend;
    }
    this.position.y += targetVy * 0.25 * dt;
  }

  /**
   * 防穿地与高度托底：aircraft.y >= max(terrainY, waterY) + minClearance。
   * 地面：沿坡面法线柔和弹开；水面：柔和溅水托底。
   */
  enforceGround(dt: number): void {
    const p = this.position;
    const terrainY = getTerrainHeight(p.x, p.z);
    const overWater = terrainY < CONFIG.waterY;
    this.groundY = overWater ? CONFIG.waterY : terrainY;
    // 翼尖/机头/机尾采样：陡坡上保证机翼也不插入山体
    let edgeGround = -Infinity;
    const rx = this.right.x * 4.4;
    const rz = this.right.z * 4.4;
    const fx = this.forward.x * 3.8;
    const fz = this.forward.z * 3.8;
    edgeGround = Math.max(edgeGround, getTerrainHeight(p.x + rx, p.z + rz), getTerrainHeight(p.x - rx, p.z - rz));
    edgeGround = Math.max(edgeGround, getTerrainHeight(p.x + fx, p.z + fz), getTerrainHeight(p.x - fx, p.z - fz));
    const floor = Math.max(this.groundY + CONFIG.minClearance, edgeGround + CONFIG.edgeClearance);

    // 离地很近时：缓冲下降速度，并把低头角度慢慢抬回来
    const gap = p.y - floor;
    if (gap < 4) {
      if (this.velocity.y < 0) this.velocity.y *= 1 - Math.min(1, dt * 3 * (1 - Math.max(0, gap) / 4));
      if (this.targetPitch < 0) this.targetPitch = damp(this.targetPitch, 0.05, 2.5, dt);
    }

    if (p.y < floor) {
      p.y = floor;
      if (!overWater) {
        const e = 1.5;
        this.normal
          .set(getTerrainHeight(p.x - e, p.z) - getTerrainHeight(p.x + e, p.z), 2 * e, getTerrainHeight(p.x, p.z - e) - getTerrainHeight(p.x, p.z + e))
          .normalize();
        const vn = this.velocity.dot(this.normal);
        if (vn < 0) {
          this.velocity.addScaledVector(this.normal, -vn * 1.35);
          if (vn < -5) {
            this.events.impact = Math.max(this.events.impact, -vn);
            this.speed *= 0.75;
          }
        }
      } else if (this.velocity.y < 0) {
        if (this.velocity.y < -3) this.events.splash = Math.max(this.events.splash, -this.velocity.y);
        this.velocity.y = -this.velocity.y * 0.25;
      }
    }

    // 天花板：柔和压回
    if (p.y > CONFIG.maxAltitude) {
      if (this.velocity.y > 0) this.velocity.y *= 0.85;
      p.y = Math.min(p.y, CONFIG.maxAltitude + 8);
      if (this.targetPitch > 0) this.targetPitch = damp(this.targetPitch, 0, 2, dt);
    }
  }

  /** 球形障碍柔和弹开（鲸鱼等），返回撞击强度 */
  pushOutSphere(cx: number, cy: number, cz: number, r: number): number {
    const p = this.position;
    const R = r + CONFIG.bodyRadius;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dz = p.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= R * R || d2 < 1e-6) return 0;
    const d = Math.sqrt(d2);
    this.normal.set(dx / d, dy / d, dz / d);
    p.set(cx + this.normal.x * R, cy + this.normal.y * R, cz + this.normal.z * R);
    return this.bounce();
  }

  /** 竖直圆柱障碍（树、灯塔、风车、浮岛），从上方接近时托在顶部 */
  pushOutCylinder(cx: number, cz: number, r: number, yMin: number, yMax: number): number {
    const p = this.position;
    const body = CONFIG.bodyRadius;
    if (p.y < yMin - body || p.y > yMax + body) return 0;
    const R = r + body;
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= R * R) return 0;
    const d = Math.sqrt(d2);
    const penR = R - d;
    const penTop = yMax + body - p.y;
    if (penTop < penR && p.y > (yMin + yMax) * 0.5) {
      p.y = yMax + body;
      this.normal.set(0, 1, 0);
    } else if (d > 1e-4) {
      this.normal.set(dx / d, 0, dz / d);
      p.x = cx + this.normal.x * R;
      p.z = cz + this.normal.z * R;
    } else {
      this.normal.set(-this.forward.x, 0, -this.forward.z).normalize();
      p.x = cx + this.normal.x * R;
      p.z = cz + this.normal.z * R;
    }
    return this.bounce();
  }

  private bounce(): number {
    const vn = this.velocity.dot(this.normal);
    if (vn >= 0) return 0;
    this.velocity.addScaledVector(this.normal, -vn * 1.5);
    if (vn < -4) {
      this.speed *= 0.7;
      return -vn;
    }
    return 0;
  }
}
