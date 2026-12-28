// 拍视频/演示专用自动飞行导演（按 F9 开关，或通过 ?demo=capture 启动确定性逐帧录制）。
import * as THREE from 'three';
import { CONFIG, CraftMode, SkyThemeId, ViewMode, clamp, damp, wrapAngle } from './types';
import { SITES, getGroundHeight } from './noise';

export const DEMO_DURATION = 38;

export interface DemoActions {
  setView(mode: ViewMode): void;
  setCraftMode(mode: CraftMode): void;
  setLivery(id: string): void;
  setSkyTheme(id: SkyThemeId): void;
  triggerBubbles(): void;
}

interface Cue {
  at: number;
  run(actions: DemoActions): void;
}

/** 根据起始/终点与彩虹门、浮空岛、风车谷、灯塔、云朵鲸鱼构造 38 秒顺滑展示航线 */
function buildWaypoints(): THREE.Vector3[] {
  const sx = SITES.spawn.x;
  const sz = SITES.spawn.z - 30;
  const ex = SITES.rainbow.x;
  const ez = SITES.rainbow.z + 30;
  const routePt = (u: number): THREE.Vector3 => {
    const x = sx + (ex - sx) * u + Math.sin(u * Math.PI * 2) * 38;
    const z = sz + (ez - sz) * u;
    const y = Math.max(getGroundHeight(x, z) + 12, 20 + Math.sin(u * Math.PI) * 16);
    return new THREE.Vector3(x, y, z);
  };

  const lift = (x: number, z: number, minH: number, clearance = 14) =>
    new THREE.Vector3(x, Math.max(getGroundHeight(x, z) + clearance, minH), z);

  return [
    // 0-5.5s: 沿新手航线穿环吸星，直冲彩虹拱门
    routePt(0.08),
    routePt(0.32),
    routePt(0.58),
    routePt(0.84),
    lift(SITES.rainbow.x, SITES.rainbow.z, 26, 18),
    // 5.5-12.5s: 穿门后低空掠过草坡与水面，展示地面光斑与防穿地
    lift(42, -235, 19, 10),
    lift(125, -215, 22, 11),
    // 12.5-19s: 爬升绕飞浮空岛瀑布与云层
    lift(SITES.islands.x - 18, SITES.islands.z + 25, 76, 26),
    lift(SITES.islands.x + 55, SITES.islands.z + 65, 74, 24),
    lift(245, -15, 48, 18),
    // 19-25.5s: 掠过风车谷，展示切换小飞机与多套涂装
    lift(SITES.windmill.x - 10, SITES.windmill.z - 15, 32, 14),
    lift(135, 195, 34, 15),
    lift(-35, 170, 32, 15),
    // 25.5-31s: 日落天色下飞向红白灯塔泻湖
    lift(SITES.lighthouse.x + 45, SITES.lighthouse.z + 25, 28, 14),
    lift(SITES.lighthouse.x + 10, SITES.lighthouse.z - 45, 36, 18),
    // 31-38s: 爬升迎向云朵鲸鱼与全景收尾
    lift(-120, -25, 86, 30),
    lift(-20, -65, 114, 36),
    lift(55, -105, 126, 40),
  ];
}

const CUES: Cue[] = [
  { at: 0.01, run: (a) => a.setView(ViewMode.ThirdPerson) },
  { at: 0.02, run: (a) => a.setCraftMode('hero') },
  { at: 0.03, run: (a) => a.setSkyTheme('day') },
  { at: 3.9, run: (a) => a.setView(ViewMode.FirstPerson) },
  { at: 6.8, run: (a) => a.setView(ViewMode.ThirdPerson) },
  { at: 12.6, run: (a) => a.setView(ViewMode.FirstPerson) },
  { at: 19.0, run: (a) => a.setView(ViewMode.ThirdPerson) },
  { at: 20.2, run: (a) => a.setCraftMode('plane') },
  { at: 20.4, run: (a) => a.setLivery('berry') },
  { at: 23.8, run: (a) => a.setLivery('mint') },
  { at: 25.5, run: (a) => a.setSkyTheme('sunset') },
  { at: 29.0, run: (a) => a.setCraftMode('hero') },
  { at: 30.2, run: (a) => a.triggerBubbles() },
];

export class DemoDirector {
  active = false;
  time = 0;
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly pos = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly nextTangent = new THREE.Vector3();
  private cueCursor = 0;
  private bank = 0;

  constructor() {
    this.curve = new THREE.CatmullRomCurve3(buildWaypoints(), false, 'centripetal', 0.5);
  }

  start(actions: DemoActions): THREE.Vector3 {
    this.active = true;
    this.time = 0;
    this.cueCursor = 0;
    this.bank = 0;
    this.curve.getPointAt(0, this.pos);
    this.runCues(0.05, actions);
    return this.pos;
  }

  stop(): void {
    this.active = false;
  }

  sample(
    dt: number,
    actions: DemoActions,
    outPos: THREE.Vector3,
    outDir: THREE.Vector3,
  ): { speed: number; bank: number; finished: boolean } {
    this.time += dt;
    const finished = this.time >= DEMO_DURATION;
    const t = this.time % DEMO_DURATION;
    if (this.time >= DEMO_DURATION) {
      this.time = t;
      this.cueCursor = 0;
    }
    this.runCues(t, actions);

    const u = clamp(t / DEMO_DURATION, 0, 0.999);
    const uAhead = clamp(u + 0.008, 0, 1);
    this.curve.getPointAt(u, outPos);
    this.curve.getPointAt(uAhead, this.ahead);
    outDir.copy(this.ahead).sub(outPos);
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, -1);
    else outDir.normalize();

    // 限制俯仰角在安全防晕范围，避免大角度俯冲
    const maxPitchSin = Math.sin(CONFIG.pitchLimit * 0.55);
    outDir.y = clamp(outDir.y, -maxPitchSin, maxPitchSin);
    outDir.normalize();

    this.curve.getTangentAt(u, this.tangent);
    this.curve.getTangentAt(clamp(u + 0.02, 0, 1), this.nextTangent);
    const yaw0 = Math.atan2(-this.tangent.x, -this.tangent.z);
    const yaw1 = Math.atan2(-this.nextTangent.x, -this.nextTangent.z);
    const turn = wrapAngle(yaw1 - yaw0);
    const bankTarget = clamp(turn * 1.1, -CONFIG.maxBank * 0.85, CONFIG.maxBank * 0.85);
    this.bank = damp(this.bank, bankTarget, 4.5, Math.max(dt, 1 / 60));

    const totalLen = this.curve.getLength();
    const speed = clamp(totalLen / DEMO_DURATION, 24, CONFIG.maxSpeed * 0.92);
    return { speed, bank: this.bank, finished };
  }

  private runCues(t: number, actions: DemoActions): void {
    while (this.cueCursor < CUES.length && CUES[this.cueCursor].at <= t) {
      CUES[this.cueCursor].run(actions);
      this.cueCursor++;
    }
  }
}
