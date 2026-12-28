// 全局配置、控制状态与视角枚举 —— 手感参数集中在这里，方便浏览器实测后调参。

export const DEG = Math.PI / 180;

export enum ViewMode {
  ThirdPerson = 'third',
  FirstPerson = 'first',
}

/** drag：按住左/右键拖动转视角（默认，儿童友好）；lock：Pointer Lock 鼠标锁定 */
export type MouseMode = 'drag' | 'lock';

export const CONFIG = {
  seed: 20261228,

  // —— 地形分块 ——
  chunkSize: 128,
  chunkSegments: 26,
  /** 半径 3 => 7x7 区块 */
  chunkRadius: 3,
  /** 每帧最多重建的区块数，避免移动时卡顿 */
  rebuildsPerFrame: 2,

  // —— 防穿地 / 托底 ——
  minClearance: 2.8,
  /** 翼尖/机头机尾采样点的最小离地距离 */
  edgeClearance: 1.6,
  waterY: 0,
  maxAltitude: 340,
  bodyRadius: 2.2,

  // —— 街机伪六轴飞行 ——
  maxSpeed: 46,
  accel: 15,
  glideDecel: 2.2,
  brakeDecel: 22,
  strafeSpeed: 13,
  climbSpeed: 14,
  /** A/D 转向辅助角速度（rad/s） */
  turnAssist: 0.95,
  pitchLimit: 72 * DEG,
  maxBank: 26 * DEG,
  defaultSensitivity: 0.0022,
  stabilizeTime: 1.2,

  // —— 相机 ——
  cameraBlendTime: 0.3,
  fovThird: 62,
  fovFirst: 74,
  fovSpeedBoost: 8,
  thirdDistance: 15,
  thirdHeight: 4.2,

  // —— 雾与天空 ——
  fogColor: 0xcdeeff,
  skyTopColor: 0x55b4ff,
  fogDensity: 0.0038,

  // —— 玩法 ——
  starsPerChunk: 4,
  treesPerChunk: 22,
  starPickupRadius: 4.8,
  interactRadius: 22,
  ringRadius: 6,
} as const;

export interface ControlState {
  /** W=+1，S=-1 */
  throttle: number;
  /** D=+1，A=-1 */
  strafe: number;
  /** Space=+1，Shift/C=-1 */
  lift: number;
}

export interface LookDelta {
  dx: number;
  dy: number;
}

export interface Livery {
  id: string;
  name: string;
  emoji: string;
  body: number;
  wing: number;
  accent: number;
  trail: number[];
}

export const LIVERIES: Livery[] = [
  { id: 'sky', name: '晴空蓝', emoji: '🩵', body: 0x4aa8ff, wing: 0xffffff, accent: 0xffc93c, trail: [0x9be7ff, 0xffffff] },
  { id: 'berry', name: '草莓粉', emoji: '🍓', body: 0xff7aa8, wing: 0xfff2f7, accent: 0xff4f6d, trail: [0xff9ecb, 0xffe066] },
  { id: 'lemon', name: '柠檬黄', emoji: '🍋', body: 0xffd23f, wing: 0x3bceac, accent: 0xee4266, trail: [0xfff07c, 0x7ce8ff] },
  {
    id: 'mint',
    name: '彩虹薄荷',
    emoji: '🌈',
    body: 0x5fd3a5,
    wing: 0xf8fff9,
    accent: 0x7b61ff,
    trail: [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff, 0xc77dff],
  },
];

export type CraftMode = 'hero' | 'plane';
export type AccessoryId = 'wings' | 'cape' | 'jetpack' | 'copter';
export type HeadgearId = 'short' | 'twintails' | 'goggles' | 'crown' | 'catears';
export type PhotoTarget = 'face' | 'badge';
export type CompanionId = 'none' | 'cloudDog' | 'dragon' | 'bee';
export type SkyThemeId = 'day' | 'sunset' | 'night';

export interface OptionItem<T extends string> {
  id: T;
  name: string;
  emoji: string;
}

export interface SkyThemeSpec {
  id: SkyThemeId;
  name: string;
  emoji: string;
  top: number;
  horizon: number;
  fog: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  sunDir: readonly [number, number, number];
  waterDeep: number;
  waterShallow: number;
  nightAmount: number;
}

export const SKY_THEMES: SkyThemeSpec[] = [
  {
    id: 'day',
    name: '晴空早晨',
    emoji: '☀️',
    top: 0x4aa8ff,
    horizon: 0xcdeeff,
    fog: 0xcdeeff,
    fogDensity: 0.0036,
    sunColor: 0xfff5e4,
    sunIntensity: 1.95,
    hemiSky: 0xe6f6ff,
    hemiGround: 0x9ad07a,
    hemiIntensity: 1.35,
    rimColor: 0x9be7ff,
    rimIntensity: 0.55,
    sunDir: [0.5, 0.92, 0.35],
    waterDeep: 0x3baee0,
    waterShallow: 0x79e2f2,
    nightAmount: 0,
  },
  {
    id: 'sunset',
    name: '蜜桃晚霞',
    emoji: '🌅',
    top: 0x5c6bc0,
    horizon: 0xffb794,
    fog: 0xffc6a5,
    fogDensity: 0.0038,
    sunColor: 0xffb36b,
    sunIntensity: 2.05,
    hemiSky: 0xffd7ba,
    hemiGround: 0x9c7b6b,
    hemiIntensity: 1.2,
    rimColor: 0xff8fab,
    rimIntensity: 0.7,
    sunDir: [-0.72, 0.28, -0.62],
    waterDeep: 0x5677b8,
    waterShallow: 0xf4a28c,
    nightAmount: 0.15,
  },
  {
    id: 'night',
    name: '梦幻星夜',
    emoji: '🌙',
    top: 0x101c42,
    horizon: 0x2d4379,
    fog: 0x253868,
    fogDensity: 0.0033,
    sunColor: 0xb8d4ff,
    sunIntensity: 1.05,
    hemiSky: 0x5e7bc4,
    hemiGround: 0x2a3b5c,
    hemiIntensity: 1.15,
    rimColor: 0x7ce8ff,
    rimIntensity: 0.85,
    sunDir: [0.38, 0.72, -0.58],
    waterDeep: 0x18315c,
    waterShallow: 0x3b6ca8,
    nightAmount: 1,
  },
];

export const COMPANIONS: OptionItem<CompanionId>[] = [
  { id: 'cloudDog', name: '云朵小狗', emoji: '☁️' },
  { id: 'dragon', name: '迷你飞龙', emoji: '🐉' },
  { id: 'bee', name: '小蜜蜂', emoji: '🐝' },
  { id: 'none', name: '独自飞', emoji: '🚫' },
];

export const ACCESSORIES: OptionItem<AccessoryId>[] = [
  { id: 'wings', name: '小翅膀', emoji: '🪽' },
  { id: 'cape', name: '小披风', emoji: '🦸' },
  { id: 'jetpack', name: '喷气包', emoji: '🚀' },
  { id: 'copter', name: '竹蜻蜓', emoji: '🚁' },
];

export const HEADGEARS: OptionItem<HeadgearId>[] = [
  { id: 'short', name: '元气短发', emoji: '👦' },
  { id: 'twintails', name: '双马尾', emoji: '👧' },
  { id: 'goggles', name: '护目镜', emoji: '🥽' },
  { id: 'crown', name: '小皇冠', emoji: '👑' },
  { id: 'catears', name: '猫耳箍', emoji: '🐱' },
];

export const SKIN_TONES: number[] = [0xffe0c2, 0xffcfa3, 0xf2b382, 0xd48e5e, 0x9c623e];
export const SUIT_COLORS: number[] = [0x4aa8ff, 0xff7aa8, 0xffd23f, 0x5fd3a5, 0x9b72ff, 0xff7b54];
export const ACCENT_COLORS: number[] = [0xffc93c, 0xff4f6d, 0x3bceac, 0x7b61ff, 0x38bdf8, 0xffffff];

export interface AvatarConfig {
  accessory: AccessoryId;
  headgear: HeadgearId;
  companion: CompanionId;
  skin: number;
  suit: number;
  accent: number;
  trailId: string;
  photoDataUrl: string | null;
  photoTarget: PhotoTarget;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  accessory: 'cape',
  headgear: 'goggles',
  companion: 'cloudDog',
  skin: SKIN_TONES[0],
  suit: SUIT_COLORS[0],
  accent: ACCENT_COLORS[0],
  trailId: LIVERIES[0].id,
  photoDataUrl: null,
  photoTarget: 'face',
};

export interface Settings {
  craftMode: CraftMode;
  skyTheme: SkyThemeId;
  livery: string;
  avatar: AvatarConfig;
  soundOn: boolean;
  mouseMode: MouseMode;
  sensitivity: number;
}

export interface LandmarkHintView {
  id: string;
  name: string;
  emoji: string;
  distance: number;
  /** 相对机头方向的角度（弧度），正值表示在左侧 */
  angle: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 与帧率无关的指数阻尼插值 */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
