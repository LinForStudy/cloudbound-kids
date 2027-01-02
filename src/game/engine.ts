// 主循环：输入 → 飞行运动学 → 碰撞/托底 → 世界更新 → 相机 → 渲染；含 FPS 统计与资源清理。
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  ACCESSORIES,
  AvatarConfig,
  CHALLENGES,
  COMPANIONS,
  CONFIG,
  ChallengeId,
  ChallengeResult,
  ChallengeSave,
  ChallengeSpec,
  ControlState,
  CraftMode,
  DEFAULT_AVATAR,
  HEADGEARS,
  LIVERIES,
  LandmarkHintView,
  LookDelta,
  Livery,
  QualityMode,
  SKY_THEMES,
  Settings,
  SkyThemeId,
  SkyThemeSpec,
  ViewMode,
  clamp,
  damp,
  wrapAngle,
} from './types';
import { ChunkManager } from './chunks';
import { CloudField, Collectibles, Landmarks, RingKind, Vegetation } from './landmarks';
import { Aircraft } from './aircraft';
import { Atmosphere } from './atmosphere';
import { ChallengeManager } from './challenges';
import { CompanionPet } from './companion';
import { GrassField } from './grass';
import { VfxPool } from './vfx';
import { FlightController, InputAction, InputController } from './controller';
import { DEMO_DURATION, DemoActions, DemoDirector } from './demo';
import { CameraRig } from './cameraRig';
import { AudioManager } from './audio';
import { ParticlePool } from './particles';
import { SITES, getTerrainHeight } from './noise';
import { HudOverlay } from '../ui/HudOverlay';

const SETTINGS_KEY = 'cloudbound-kids-settings-v1';
const CHALLENGES_KEY = 'cloudbound-kids-challenges-v1';
const STATS_KEY = 'cloudbound-kids-stats-v1';

interface StatsSave {
  stars: number;
  rings: number;
}

function loadStats(): StatsSave {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { stars: 0, rings: 0 };
    const s = JSON.parse(raw) as Partial<StatsSave>;
    return {
      stars: typeof s.stars === 'number' && Number.isFinite(s.stars) ? Math.max(0, Math.floor(s.stars)) : 0,
      rings: typeof s.rings === 'number' && Number.isFinite(s.rings) ? Math.max(0, Math.floor(s.rings)) : 0,
    };
  } catch {
    return { stars: 0, rings: 0 };
  }
}

function emptyChallengeSave(): ChallengeSave {
  return {
    'rainbow-dash': { stars: 0, bestTime: null },
    'balloon-pop': { stars: 0, bestTime: null },
    'windmill-climb': { stars: 0, bestTime: null },
    'sky-delivery': { stars: 0, bestTime: null },
  };
}

function loadChallengeSave(): ChallengeSave {
  const def = emptyChallengeSave();
  try {
    const raw = localStorage.getItem(CHALLENGES_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<ChallengeSave>;
    for (const c of CHALLENGES) {
      const rec = parsed[c.id];
      if (rec && typeof rec.stars === 'number') {
        def[c.id] = {
          stars: clamp(Math.floor(rec.stars), 0, 3),
          bestTime: typeof rec.bestTime === 'number' && Number.isFinite(rec.bestTime) ? rec.bestTime : null,
        };
      }
    }
    return def;
  } catch {
    return def;
  }
}

function loadSettings(): Settings {
  const def: Settings = {
    craftMode: 'hero',
    skyTheme: 'day',
    quality: 'high',
    livery: LIVERIES[0].id,
    avatar: { ...DEFAULT_AVATAR },
    soundOn: true,
    musicOn: true,
    mouseMode: 'drag',
    sensitivity: CONFIG.defaultSensitivity,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return def;
    const s = JSON.parse(raw) as Partial<Settings>;
    const av: Partial<AvatarConfig> = s.avatar ?? {};
    const photo = typeof av.photoDataUrl === 'string' && av.photoDataUrl.startsWith('data:image/') ? av.photoDataUrl : null;
    const avatar: AvatarConfig = {
      accessory: ACCESSORIES.some((a) => a.id === av.accessory) ? av.accessory! : def.avatar.accessory,
      headgear: HEADGEARS.some((h) => h.id === av.headgear) ? av.headgear! : def.avatar.headgear,
      companion: COMPANIONS.some((c) => c.id === av.companion) ? av.companion! : def.avatar.companion,
      skin: typeof av.skin === 'number' && Number.isFinite(av.skin) ? av.skin : def.avatar.skin,
      suit: typeof av.suit === 'number' && Number.isFinite(av.suit) ? av.suit : def.avatar.suit,
      accent: typeof av.accent === 'number' && Number.isFinite(av.accent) ? av.accent : def.avatar.accent,
      trailId: LIVERIES.some((l) => l.id === av.trailId) ? av.trailId! : def.avatar.trailId,
      photoDataUrl: photo,
      photoTarget: av.photoTarget === 'badge' ? 'badge' : 'face',
    };
    return {
      craftMode: s.craftMode === 'plane' ? 'plane' : 'hero',
      skyTheme: SKY_THEMES.some((t) => t.id === s.skyTheme) ? (s.skyTheme as SkyThemeId) : def.skyTheme,
      quality: s.quality === 'fast' ? 'fast' : 'high',
      livery: LIVERIES.some((l) => l.id === s.livery) ? (s.livery as string) : def.livery,
      avatar,
      soundOn: typeof s.soundOn === 'boolean' ? s.soundOn : def.soundOn,
      musicOn: typeof s.musicOn === 'boolean' ? s.musicOn : def.musicOn,
      mouseMode: s.mouseMode === 'lock' ? 'lock' : 'drag',
      sensitivity: typeof s.sensitivity === 'number' ? clamp(s.sensitivity, 0.0008, 0.005) : def.sensitivity,
    };
  } catch {
    return def;
  }
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uTime;
varying vec3 vDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y * 1.4 + 0.04, 0.0, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(h, 0.65));
  float sun = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunDisc = smoothstep(0.9965, 0.9985, sun);
  col += uSunColor * (sunDisc * 1.15 + pow(sun, 48.0) * 0.72 + pow(sun, 6.0) * 0.16);
  if (uNight > 0.01 && dir.y > 0.02) {
    vec3 cell = floor(dir * 130.0);
    float rnd = hash3(cell);
    if (rnd > 0.991) {
      float twinkle = 0.55 + 0.45 * sin(uTime * 2.6 + rnd * 120.0);
      col += vec3(0.92, 0.96, 1.0) * twinkle * uNight * smoothstep(0.02, 0.25, dir.y);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene = new THREE.Scene();
  private readonly rig: CameraRig;
  private readonly chunks: ChunkManager;
  private readonly grass: GrassField;
  private readonly vegetation: Vegetation;
  private readonly clouds: CloudField;
  private readonly collectibles: Collectibles;
  private readonly landmarks: Landmarks;
  private readonly aircraft: Aircraft;
  private readonly atmosphere: Atmosphere;
  private readonly challenges: ChallengeManager;
  private readonly vfx = new VfxPool();
  private readonly pet = new CompanionPet();
  private readonly input: InputController;
  private readonly flight = new FlightController();
  private readonly demo = new DemoDirector();
  private readonly demoPos = new THREE.Vector3();
  private readonly demoDir = new THREE.Vector3();
  private readonly captureMode: boolean;
  private readonly audio = new AudioManager();
  private readonly confetti: ParticlePool;
  private readonly hud: HudOverlay;
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly heroGlow: THREE.PointLight;
  private readonly lights: THREE.Light[] = [];
  private readonly curWaterDeep = new THREE.Color(0x3baee0);
  private readonly curWaterShallow = new THREE.Color(0x79e2f2);
  private readonly curCloudTop = new THREE.Color(0xffffff);
  private readonly curCloudBottom = new THREE.Color(0xc3e4ff);
  private readonly curFogColor = new THREE.Color(CONFIG.fogColor);
  private readonly tmpColor = new THREE.Color();
  private readonly tmpVec = new THREE.Vector3();
  private readonly sunOffset = new THREE.Vector3();
  private readonly control: ControlState = { throttle: 0, strafe: 0, lift: 0 };
  private readonly look: LookDelta = { dx: 0, dy: 0 };
  private readonly prevPos = new THREE.Vector3();
  private readonly palette = [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff, 0xc77dff, 0xffffff].map((c) => new THREE.Color(c));
  private readonly bubbleColors = [0xbdf2ff, 0xffd6f5, 0xe9ffd6, 0xfff7c2].map((c) => new THREE.Color(c));
  private readonly splashColors = [0xdff8ff, 0x9fe6ff].map((c) => new THREE.Color(c));
  private readonly bumpColors = [0xffffff, 0xfff3c4].map((c) => new THREE.Color(c));
  private readonly hintViews: LandmarkHintView[];
  private settings: Settings;
  private challengeSave: ChallengeSave;
  private pendingSnapshot = false;
  private started = false;
  private disposed = false;
  private raf = 0;
  private last = 0;
  private elapsed = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private hudTimer = 0;
  private hintTimer = 0;
  private bumpCooldown = 0;
  private splashCooldown = 0;
  private skimAcc = 0;
  private interactCooldown = 0;
  private stars = 0;
  private rings = 0;
  private combo = 0;
  private comboTimer = 0;
  private hovering = true;

  constructor(private readonly container: HTMLElement) {
    this.settings = loadSettings();
    this.challengeSave = loadChallengeSave();
    const savedStats = loadStats();
    this.stars = savedStats.stars;
    this.rings = savedStats.rings;
    const params = new URLSearchParams(window.location.search);
    this.captureMode = params.get('demo') === 'capture';
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.captureMode,
    });
    this.renderer.setPixelRatio(this.captureMode ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.FogExp2(CONFIG.fogColor, CONFIG.fogDensity);
    this.scene.background = new THREE.Color(CONFIG.fogColor);
    this.rig = new CameraRig(container.clientWidth / Math.max(1, container.clientHeight));

    // 克制通透的吉卜力暖色 Bloom 泛光管线（仅点亮高光元素，不糊白草地）
    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.rig.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.28, 0.55, 0.88);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.hemiLight = new THREE.HemisphereLight(0xe6f6ff, 0x9ad07a, 1.35);
    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.95);
    this.sunLight.position.set(60, 110, 42);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    const sExtent = 95;
    this.sunLight.shadow.camera.left = -sExtent;
    this.sunLight.shadow.camera.right = sExtent;
    this.sunLight.shadow.camera.top = sExtent;
    this.sunLight.shadow.camera.bottom = -sExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.rimLight = new THREE.DirectionalLight(0x9be7ff, 0.55);
    this.rimLight.position.set(-0.6, 0.45, -0.7).normalize();
    this.heroGlow = new THREE.PointLight(0xffe8b5, 0, 22, 1.4);
    this.lights.push(this.hemiLight, this.sunLight, this.rimLight, this.heroGlow);
    this.scene.add(this.hemiLight, this.sunLight, this.sunLight.target, this.rimLight, this.heroGlow);

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color(CONFIG.skyTopColor) },
        uHorizon: { value: new THREE.Color(CONFIG.fogColor) },
        uSunDir: { value: this.sunLight.position.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e4) },
        uNight: { value: 0 },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    this.chunks = new ChunkManager();
    this.grass = new GrassField();
    this.vegetation = new Vegetation(this.chunks.slotCount);
    this.collectibles = new Collectibles(this.chunks.slotCount, {
      onStar: (x, y, z) => this.handleStar(x, y, z),
      onRing: (x, y, z, kind) => this.handleRing(x, y, z, kind),
    });
    this.chunks.onAssign(this.vegetation.assign);
    this.chunks.onAssign(this.collectibles.assign);
    this.clouds = new CloudField();
    this.landmarks = new Landmarks();
    this.aircraft = new Aircraft();
    this.atmosphere = new Atmosphere();
    this.challenges = new ChallengeManager({
      onPortalEnter: (id) => this.startChallenge(id, false),
      onBoost: (x, y, z, step) => {
        this.audio.playBoost(step);
        this.aircraft.triggerCelebrate();
        this.pet.celebrate();
        this.vfx.spawnRing(x, y, z, 0xffbe0b, 13, 0.55, this.flight.yaw);
        this.burst(x, y, z, 52, this.palette, 13, 1.2, 2);
      },
      onPop: (x, y, z, combo) => {
        this.audio.playPop(combo);
        this.aircraft.triggerCelebrate();
        this.pet.celebrate();
        this.vfx.spawnRing(x, y, z, 0xff7aa8, 10, 0.48, this.flight.yaw);
        this.burst(x, y, z, 48, this.palette, 12, 1.2, 3);
      },
      onGem: (x, y, z, step) => {
        this.audio.playCollect(step);
        this.aircraft.triggerCelebrate();
        this.pet.celebrate();
        this.vfx.spawnRing(x, y, z, 0xffe066, 9, 0.45, this.flight.yaw);
        this.burst(x, y, z, 38, this.palette, 11, 1.1, 2);
      },
      onDeliver: (x, y, z, step) => {
        this.audio.playDeliver();
        this.aircraft.triggerCelebrate();
        this.pet.celebrate();
        this.vfx.spawnRing(x, y, z, 0xffd166, 20, 0.75, 0, true);
        this.burst(x, y, z, 95, this.palette, 15, 1.5, 4);
        this.hud.toast(`📦 第 ${step} 站投递成功！`);
      },
      onUpdraft: () => this.audio.playUpdraft(),
      onComplete: (spec, elapsed, stars) => this.handleChallengeComplete(spec, elapsed, stars),
    });
    this.confetti = new ParticlePool(900, { gravity: 7, drag: 1.6, holdAlpha: true });
    this.scene.add(
      this.chunks.group,
      this.grass.mesh,
      this.vegetation.group,
      this.collectibles.group,
      this.clouds.mesh,
      this.landmarks.group,
      this.atmosphere.group,
      this.challenges.group,
      this.vfx.group,
      this.aircraft.root,
      this.aircraft.marker,
      this.aircraft.trail.points,
      this.pet.root,
      this.pet.trail.points,
      this.confetti.points,
    );
    this.hintViews = this.landmarks.hints.map((h) => ({ id: h.id, name: h.name, emoji: h.emoji, distance: 0, angle: 0 }));

    this.input = new InputController(this.renderer.domElement);
    this.input.setMouseMode(this.settings.mouseMode);
    this.input.onAction = (a) => this.handleAction(a);

    this.hud = new HudOverlay(container, {
      onStart: () => this.start(),
      onToggleView: () => this.toggleView(),
      onToggleSound: () => this.toggleSound(),
      onToggleMusic: () => this.toggleMusic(),
      onReset: () => this.resetToSpawn(),
      onStabilize: () => this.handleAction('stabilize'),
      onInteract: () => this.handleAction('interact'),
      onTouchStick: (th, st) => this.input.setTouchStick(th, st),
      onTouchLift: (lift) => this.input.setTouchLift(lift),
      onToggleMouseMode: () => this.toggleMouseMode(),
      onCycleSky: () => this.cycleSkyTheme(),
      onSelectSky: (id) => this.selectSkyTheme(id),
      onSelectQuality: (q) => this.selectQuality(q),
      onSnapshot: () => this.requestSnapshot(),
      onDrawerToggle: (open) => this.handleDrawerToggle(open),
      onSelectCraftMode: (mode) => this.selectCraftMode(mode),
      onSelectLivery: (id) => this.selectLivery(id),
      onUpdateAvatar: (patch) => this.updateAvatar(patch),
      onResetAvatar: () => this.resetAvatar(),
      onStartChallenge: (id) => this.startChallenge(id, true),
      onRetryChallenge: () => {
        const id = this.challenges.activeId;
        if (id) this.startChallenge(id, true);
      },
      onExitChallenge: () => this.exitChallenge(),
      onSensitivity: (v) => {
        this.settings.sensitivity = v;
        this.saveSettings();
      },
      onUiClick: () => this.audio.playClick(),
    });
    this.input.onLockChange = (locked) => this.hud.setMouseMode(this.input.mouseMode, locked);
    this.hud.setMouseMode(this.settings.mouseMode, false);
    this.hud.setSound(this.settings.soundOn);
    this.hud.setMusic(this.settings.musicOn);
    this.hud.setSensitivity(this.settings.sensitivity);
    this.hud.setView(this.rig.mode);
    this.hud.setLandmarks(this.hintViews);
    this.audio.setMuted(!this.settings.soundOn);
    this.audio.setMusicEnabled(this.settings.musicOn);
    if (this.stars > 0 || this.rings > 0) this.hud.setCounts(this.stars, this.rings, 'star');
    this.applyLivery(this.currentLivery());
    this.applyAvatar(this.settings.avatar);
    this.applyCraftMode(this.settings.craftMode);
    this.applySkyTheme(this.currentSkyTheme(), true);
    this.applyQuality(this.settings.quality);
    this.hud.setChallengeProgress(this.challengeSave, this.totalChallengeStars());

    this.resetToSpawn(true);
    window.addEventListener('resize', this.handleResize);
    if (this.captureMode) {
      this.startDemo(true);
      (window as unknown as Record<string, unknown>).__cloudboundCapture = {
        duration: DEMO_DURATION,
        step: (dt: number) => this.stepFrame(dt),
        getState: () => ({
          time: this.demo.time,
          stars: this.stars,
          rings: this.rings,
          view: this.rig.mode,
          craft: this.settings.craftMode,
          sky: this.settings.skyTheme,
        }),
      };
      this.stepFrame(1 / 60);
    } else {
      if (params.get('demo') === '1') this.startDemo(false);
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private currentLivery(): Livery {
    return LIVERIES.find((l) => l.id === this.settings.livery) ?? LIVERIES[0];
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // 存储空间不足时仅跳过照片持久化，保证其余装扮设置不丢失
      try {
        const fallback: Settings = { ...this.settings, avatar: { ...this.settings.avatar, photoDataUrl: null } };
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(fallback));
        if (this.settings.avatar.photoDataUrl) this.hud.toast('照片仅本次生效（本地存储已满）');
      } catch {
        /* 隐私模式下忽略 */
      }
    }
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    this.input.enabled = true;
    this.audio.unlock();
    this.audio.playWhoosh();
    this.hud.hideStart();
    this.hud.toast('按住 W 起飞吧！✈️');
  }

  private currentSkyTheme(): SkyThemeSpec {
    return SKY_THEMES.find((t) => t.id === this.settings.skyTheme) ?? SKY_THEMES[0];
  }

  private cycleSkyTheme(): void {
    const idx = SKY_THEMES.findIndex((t) => t.id === this.settings.skyTheme);
    const next = SKY_THEMES[(idx + 1) % SKY_THEMES.length];
    this.selectSkyTheme(next.id);
  }

  private selectQuality(q: QualityMode): void {
    if (this.settings.quality === q) return;
    this.settings.quality = q;
    this.applyQuality(q);
    this.saveSettings();
    this.hud.toast(q === 'high' ? '✨ 已切换：绘本高画质（柔光 + 草海 + 柔影）' : '⚡ 已切换：极速流畅模式');
  }

  private applyQuality(q: QualityMode): void {
    const high = q === 'high';
    this.grass.setVisible(high);
    this.renderer.shadowMap.enabled = high;
    this.sunLight.castShadow = high;
    this.hud.setQuality(q);
  }

  private selectSkyTheme(id: SkyThemeId): void {
    this.settings.skyTheme = id;
    const theme = this.currentSkyTheme();
    this.hud.setSkyTheme(theme);
    this.saveSettings();
    this.audio.playWhoosh();
    this.hud.toast(`切换天色：${theme.emoji} ${theme.name}`);
  }

  private applySkyTheme(theme: SkyThemeSpec, instant = false, dt = 0.016): void {
    const k = instant ? 1 : 1 - Math.exp(-3.2 * dt);
    const u = this.sky.material.uniforms;
    this.tmpColor.setHex(theme.top);
    (u.uTop.value as THREE.Color).lerp(this.tmpColor, k);
    this.tmpColor.setHex(theme.horizon);
    (u.uHorizon.value as THREE.Color).lerp(this.tmpColor, k);
    this.tmpColor.setHex(theme.fog);
    this.curFogColor.lerp(this.tmpColor, k);
    (this.scene.fog as THREE.FogExp2).color.copy(this.curFogColor);
    (this.scene.fog as THREE.FogExp2).density = damp((this.scene.fog as THREE.FogExp2).density, theme.fogDensity, instant ? 100 : 3.2, dt);
    (this.scene.background as THREE.Color).copy(this.curFogColor);

    this.tmpColor.setHex(theme.sunColor);
    this.sunLight.color.lerp(this.tmpColor, k);
    (u.uSunColor.value as THREE.Color).copy(this.sunLight.color);
    this.sunLight.intensity = damp(this.sunLight.intensity, theme.sunIntensity, instant ? 100 : 3.2, dt);
    this.tmpVec.set(theme.sunDir[0], theme.sunDir[1], theme.sunDir[2]).normalize();
    (u.uSunDir.value as THREE.Vector3).lerp(this.tmpVec, k).normalize();

    // 体积感云层顶/底色随天色联动
    const cTop = theme.id === 'night' ? 0x6f8ed0 : theme.id === 'sunset' ? 0xffe9d2 : 0xffffff;
    const cBot = theme.id === 'night' ? 0x26386b : theme.id === 'sunset' ? 0xd99bc4 : 0xc3e4ff;
    this.tmpColor.setHex(cTop);
    this.curCloudTop.lerp(this.tmpColor, k);
    this.tmpColor.setHex(cBot);
    this.curCloudBottom.lerp(this.tmpColor, k);

    this.tmpColor.setHex(theme.hemiSky);
    this.hemiLight.color.lerp(this.tmpColor, k);
    this.tmpColor.setHex(theme.hemiGround);
    this.hemiLight.groundColor.lerp(this.tmpColor, k);
    this.hemiLight.intensity = damp(this.hemiLight.intensity, theme.hemiIntensity, instant ? 100 : 3.2, dt);

    this.tmpColor.setHex(theme.rimColor);
    this.rimLight.color.lerp(this.tmpColor, k);
    this.rimLight.intensity = damp(this.rimLight.intensity, theme.rimIntensity, instant ? 100 : 3.2, dt);

    u.uNight.value = damp(u.uNight.value as number, theme.nightAmount, instant ? 100 : 3.2, dt);
    this.heroGlow.intensity = damp(this.heroGlow.intensity, theme.nightAmount * 2.4, instant ? 100 : 3.2, dt);

    this.tmpColor.setHex(theme.waterDeep);
    this.curWaterDeep.lerp(this.tmpColor, k);
    this.tmpColor.setHex(theme.waterShallow);
    this.curWaterShallow.lerp(this.tmpColor, k);
    if (instant) this.hud.setSkyTheme(theme);
  }

  private handleDrawerToggle(open: boolean): void {
    this.rig.setPreview(open);
    this.input.discardLook();
    if (open) this.hud.toast('拖动画面可 360° 转圈看小英雄哦 ✨');
  }

  private requestSnapshot(): void {
    this.pendingSnapshot = true;
  }

  private exportPostcard(): void {
    try {
      const src = this.renderer.domElement;
      const w = 1280;
      const h = 720;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 背景相框
      ctx.fillStyle = '#fffdf7';
      ctx.fillRect(0, 0, w, h);

      // 居中裁切绘制 WebGL 画面
      const pad = 24;
      const iw = w - pad * 2;
      const ih = h - pad * 2 - 54;
      const srcRatio = src.width / Math.max(1, src.height);
      const dstRatio = iw / ih;
      let sx = 0;
      let sy = 0;
      let sw = src.width;
      let sh = src.height;
      if (srcRatio > dstRatio) {
        sw = src.height * dstRatio;
        sx = (src.width - sw) * 0.5;
      } else {
        sh = src.width / dstRatio;
        sy = (src.height - sh) * 0.5;
      }
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, pad, iw, ih, 24);
      ctx.clip();
      ctx.drawImage(src, sx, sy, sw, sh, pad, pad, iw, ih);
      ctx.restore();

      // 底部明信片信息栏
      const theme = this.currentSkyTheme();
      ctx.fillStyle = '#23395b';
      ctx.font = 'bold 28px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(`☁️ 云上航线 Cloudbound Kids · ${theme.emoji} ${theme.name}`, pad + 8, h - 24);
      ctx.textAlign = 'right';
      const today = new Date().toISOString().slice(0, 10);
      ctx.font = 'bold 24px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(`⭐ ${this.stars}   ⭕ ${this.rings}   🏆 ${this.totalChallengeStars()}/12★   ${today}`, w - pad - 8, h - 24);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `cloudbound-postcard-${today}.png`;
      a.click();
      this.audio.playCollect(2);
      this.hud.toast('明信片已保存到本地啦！📸');
    } catch {
      this.hud.toast('拍照失败，请稍后再试');
    }
  }

  private resetToSpawn(initial = false): void {
    const x = SITES.spawn.x;
    const z = SITES.spawn.z + 6;
    const y = getTerrainHeight(x, z) + 9;
    this.flight.reset(x, y, z, 0);
    this.prevPos.copy(this.flight.position);
    this.chunks.update(x, z, true);
    this.rig.snap();
    this.pet.snap();
    this.input.discardLook();
    this.hovering = true;
    if (!initial) {
      this.audio.playWhoosh();
      this.hud.toast('回到出发台啦 🏠');
    }
  }

  private toggleView(): void {
    const mode = this.rig.toggle();
    this.flight.clearAngularMomentum();
    this.input.discardLook();
    this.hud.setView(mode);
    this.audio.playWhoosh();
  }

  private toggleSound(): void {
    this.settings.soundOn = !this.settings.soundOn;
    this.audio.unlock();
    this.audio.setMuted(!this.settings.soundOn);
    this.hud.setSound(this.settings.soundOn);
    this.saveSettings();
  }

  private toggleMusic(): void {
    this.settings.musicOn = !this.settings.musicOn;
    this.audio.unlock();
    this.audio.setMusicEnabled(this.settings.musicOn);
    this.hud.setMusic(this.settings.musicOn);
    this.saveSettings();
  }

  private saveStats(): void {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify({ stars: this.stars, rings: this.rings }));
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  private toggleMouseMode(): void {
    this.settings.mouseMode = this.settings.mouseMode === 'drag' ? 'lock' : 'drag';
    this.input.setMouseMode(this.settings.mouseMode);
    this.hud.setMouseMode(this.settings.mouseMode, this.input.isLocked);
    this.saveSettings();
  }

  private selectCraftMode(mode: CraftMode): void {
    if (this.settings.craftMode === mode) return;
    this.settings.craftMode = mode;
    this.applyCraftMode(mode);
    this.saveSettings();
    const p = this.flight.position;
    this.burst(p.x, p.y, p.z, 40, this.palette, 9, 1.1, 2);
    this.audio.playBubbles();
    this.hud.toast(mode === 'hero' ? '变身飞天小英雄！🦸' : '切换回小飞机啦！✈️');
  }

  private applyCraftMode(mode: CraftMode): void {
    this.aircraft.setCraftMode(mode);
    this.hud.setCraftMode(mode);
  }

  private totalChallengeStars(): number {
    return CHALLENGES.reduce((sum, c) => sum + (this.challengeSave[c.id]?.stars ?? 0), 0);
  }

  private saveChallenges(): void {
    try {
      localStorage.setItem(CHALLENGES_KEY, JSON.stringify(this.challengeSave));
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  private startChallenge(id: ChallengeId, teleport: boolean): void {
    if (!this.started) this.start();
    if (this.demo.active) this.stopDemo();
    const pose = this.challenges.start(id);
    if (teleport) {
      this.flight.reset(pose.x, pose.y, pose.z, pose.yaw);
      this.flight.applyBoost(12);
      this.prevPos.copy(this.flight.position);
      this.chunks.update(pose.x, pose.z, true);
      this.rig.snap();
      this.pet.snap();
      this.input.discardLook();
    }
    const spec = CHALLENGES.find((c) => c.id === id);
    this.audio.playTakeoff();
    this.hud.closePanels();
    this.hud.hideVictory();
    this.hud.setChallengeHud(this.challenges.hudState);
    if (spec) this.hud.toast(`${spec.emoji} 开始挑战：${spec.name}！`);
  }

  private exitChallenge(): void {
    if (!this.challenges.isActive) return;
    this.challenges.stop();
    this.hud.setChallengeHud(this.challenges.hudState);
    this.audio.playWhoosh();
    this.hud.toast('已回到自由飞行 ✈️');
  }

  private handleChallengeComplete(spec: ChallengeSpec, elapsed: number, stars: number): void {
    const prevTotal = this.totalChallengeStars();
    const rec = this.challengeSave[spec.id];
    const isNewBest = stars > rec.stars || rec.bestTime === null || elapsed < rec.bestTime;
    if (stars > rec.stars) rec.stars = stars;
    if (rec.bestTime === null || elapsed < rec.bestTime) rec.bestTime = elapsed;
    this.saveChallenges();

    const totalStars = this.totalChallengeStars();
    const newlyUnlocked: string[] = [];
    if (prevTotal < 6 && totalStars >= 6) newlyUnlocked.push('✨ 限定尾迹/涂装「极光星尘」');
    if (prevTotal < 9 && totalStars >= 9) newlyUnlocked.push('👑 限定配饰「金色星光披风」');
    if (prevTotal < 12 && totalStars >= 12) newlyUnlocked.push('🐋 隐藏萌宠「星光小鲸」');

    const p = this.flight.position;
    this.burst(p.x, p.y + 2, p.z, 150, this.palette, 16, 1.8, 4);
    this.audio.playVictory(stars);
    this.aircraft.triggerCelebrate();
    this.pet.celebrate();
    this.hud.setChallengeHud(this.challenges.hudState);
    this.hud.setChallengeProgress(this.challengeSave, totalStars);

    const result: ChallengeResult = {
      id: spec.id,
      name: spec.name,
      emoji: spec.emoji,
      elapsed,
      stars,
      isNewBest,
      totalStars,
      newlyUnlocked,
    };
    this.hud.showVictory(result);
  }

  private updateAvatar(patch: Partial<AvatarConfig>): void {
    const total = this.totalChallengeStars();
    if (patch.accessory) {
      const item = ACCESSORIES.find((a) => a.id === patch.accessory);
      if (item?.unlockStars && total < item.unlockStars) {
        this.hud.toast(`🔒 需要累计 ${item.unlockStars} 颗闯关星解锁「${item.name}」（当前 ${total}★）`);
        return;
      }
    }
    if (patch.companion) {
      const item = COMPANIONS.find((c) => c.id === patch.companion);
      if (item?.unlockStars && total < item.unlockStars) {
        this.hud.toast(`🔒 需要累计 ${item.unlockStars} 颗闯关星解锁「${item.name}」（当前 ${total}★）`);
        return;
      }
    }
    if (patch.trailId) {
      const item = LIVERIES.find((l) => l.id === patch.trailId);
      if (item?.unlockStars && total < item.unlockStars) {
        this.hud.toast(`🔒 需要累计 ${item.unlockStars} 颗闯关星解锁「${item.name}」（当前 ${total}★）`);
        return;
      }
    }
    this.settings.avatar = { ...this.settings.avatar, ...patch };
    this.applyAvatar(this.settings.avatar);
    this.saveSettings();
    const p = this.flight.position;
    this.burst(p.x, p.y, p.z, 32, this.palette, 8, 1.0, 2);
    this.audio.playBubbles();
  }

  private resetAvatar(): void {
    this.settings.avatar = { ...DEFAULT_AVATAR };
    this.applyAvatar(this.settings.avatar);
    this.saveSettings();
    const p = this.flight.position;
    this.burst(p.x, p.y, p.z, 32, this.palette, 8, 1.0, 2);
    this.audio.playBubbles();
    this.hud.toast('已恢复默认小英雄形象 ✨');
  }

  private applyAvatar(avatar: AvatarConfig): void {
    this.aircraft.setAvatar(avatar);
    this.pet.setKind(avatar.companion);
    this.hud.setAvatar(avatar);
  }

  private selectLivery(id: string): void {
    const item = LIVERIES.find((l) => l.id === id);
    const total = this.totalChallengeStars();
    if (item?.unlockStars && total < item.unlockStars) {
      this.hud.toast(`🔒 需要累计 ${item.unlockStars} 颗闯关星解锁「${item.name}」（当前 ${total}★）`);
      return;
    }
    this.settings.livery = id;
    this.applyLivery(this.currentLivery());
    this.saveSettings();
    const p = this.flight.position;
    this.burst(p.x, p.y, p.z, 40, this.palette, 9, 1.1, 2);
    this.audio.playBubbles();
  }

  private applyLivery(l: Livery): void {
    this.aircraft.setLivery(l);
    this.hud.setLivery(l.id);
  }

  private readonly demoActions: DemoActions = {
    setView: (mode) => {
      if (this.rig.mode !== mode) {
        this.rig.toggle();
        this.flight.clearAngularMomentum();
        this.input.discardLook();
        this.hud.setView(this.rig.mode);
      }
    },
    setCraftMode: (mode) => {
      if (this.settings.craftMode !== mode) {
        this.settings.craftMode = mode;
        this.applyCraftMode(mode);
        const p = this.flight.position;
        this.burst(p.x, p.y, p.z, 40, this.palette, 9, 1.1, 2);
      }
    },
    setLivery: (id) => {
      if (this.settings.livery !== id) {
        this.settings.livery = id;
        this.applyLivery(this.currentLivery());
        const p = this.flight.position;
        this.burst(p.x, p.y, p.z, 42, this.palette, 9, 1.1, 2);
      }
    },
    setSkyTheme: (id) => {
      if (this.settings.skyTheme !== id) {
        this.settings.skyTheme = id;
        this.hud.setSkyTheme(this.currentSkyTheme());
      }
    },
    triggerBubbles: () => {
      const p = this.flight.position;
      this.collectibles.magnet(p.x, p.y, p.z, CONFIG.interactRadius);
      this.burst(p.x, p.y + 1, p.z, 48, this.bubbleColors, 8, 1.4, 3);
    },
  };

  private startDemo(capture: boolean): void {
    if (!this.started) {
      this.started = true;
      this.input.enabled = true;
      this.hud.hideStart();
    }
    const startPos = this.demo.start(this.demoActions);
    this.hud.setDemoMode(true, capture);
    this.flight.reset(startPos.x, startPos.y, startPos.z, 0);
    this.prevPos.copy(startPos);
    this.chunks.update(startPos.x, startPos.z, true);
    this.rig.snap();
    this.pet.snap();
    this.input.discardLook();
    if (!capture) this.hud.toast('🎬 演示镜头模式已开启（按 F9 退出）');
  }

  private stopDemo(): void {
    this.demo.stop();
    this.hud.setDemoMode(false, false);
    this.flight.clearAngularMomentum();
    this.hud.toast('已回到自由飞行 ✈️');
  }

  private handleAction(a: InputAction): void {
    if (a === 'toggleDemo') {
      if (this.demo.active) this.stopDemo();
      else this.startDemo(false);
    } else if (a === 'toggleView') this.toggleView();
    else if (a === 'stabilize') {
      this.flight.stabilize();
      this.input.discardLook();
      this.audio.playWhoosh();
      this.hud.toast('回正悬停 🫧');
    } else if (a === 'interact') {
      if (this.interactCooldown > 0) return;
      this.interactCooldown = 0.4;
      const p = this.flight.position;
      const n = this.collectibles.magnet(p.x, p.y, p.z, CONFIG.interactRadius);
      this.vfx.spawnRing(p.x, p.y, p.z, 0x9be7ff, 14, 0.55, 0, true);
      this.burst(p.x, p.y + 1, p.z, 36, this.bubbleColors, 7, 1.4, 3);
      this.audio.playBubbles();
      if (n === 0) this.hud.toast('泡泡彩带！🫧');
    }
  }

  private burst(x: number, y: number, z: number, count: number, colors: THREE.Color[], speed: number, life: number, up: number): void {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const cosPhi = Math.random() * 2 - 1;
      const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
      const s = speed * (0.4 + Math.random() * 0.6);
      this.confetti.emit(
        x,
        y,
        z,
        Math.cos(theta) * sinPhi * s,
        cosPhi * s + up,
        Math.sin(theta) * sinPhi * s,
        colors[i % colors.length],
        life * (0.7 + Math.random() * 0.6),
        0.7 + Math.random() * 0.6,
      );
    }
  }

  private handleStar(x: number, y: number, z: number): void {
    this.stars++;
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 0;
    this.comboTimer = 2.5;
    this.audio.playCollect(this.combo);
    this.aircraft.triggerCelebrate();
    this.pet.celebrate();
    this.vfx.spawnRing(x, y, z, 0xffe066, 7.5, 0.42, this.flight.yaw);
    this.burst(x, y, z, 28, this.palette, 10, 1.1, 2);
    this.saveStats();
    this.hud.setCounts(this.stars, this.rings, 'star');
    if (this.stars % 10 === 0) this.hud.toast(`太棒了！已收集 ${this.stars} 颗星星 ⭐`);
  }

  private handleRing(x: number, y: number, z: number, kind: RingKind): void {
    this.rings++;
    this.audio.playRing(kind === 'routeDone');
    this.aircraft.triggerCelebrate();
    this.pet.celebrate();
    this.vfx.spawnRing(x, y, z, 0x7ce8ff, 12, 0.55, this.flight.yaw);
    this.burst(x, y, z, kind === 'routeDone' ? 120 : 60, this.palette, 14, 1.4, 3);
    this.saveStats();
    this.hud.setCounts(this.stars, this.rings, 'ring');
    if (kind === 'routeDone') this.hud.toast('新手航线全部完成！🏆');
    else if (kind === 'route') this.hud.toast('穿环成功！跟着金色圆环飞 ⭕');
    else this.hud.toast('穿环成功！⭕');
  }

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.rig.resize(w / h);
  };

  private frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.stepFrame(dt);
  };

  private stepFrame(dt: number): void {
    this.elapsed += dt;
    const t = this.elapsed;
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
    this.splashCooldown = Math.max(0, this.splashCooldown - dt);
    this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);

    // 1. 输入 + 飞行（演示镜头模式按导演航线自动巡航）
    this.prevPos.copy(this.flight.position);
    if (this.demo.active) {
      const sample = this.demo.sample(dt, this.demoActions, this.demoPos, this.demoDir);
      this.flight.applyDemoPose(this.demoPos, this.demoDir, sample.speed, sample.bank, dt);
    } else {
      this.input.readControls(this.control);
      this.input.consumeLook(this.look);
      if (this.rig.isPreview) {
        if (this.look.dx !== 0) this.rig.orbitPreview(this.look.dx);
        this.look.dx = 0;
        this.look.dy = 0;
      }
      this.flight.update(dt, this.control, this.look, this.settings.sensitivity);
    }

    // 2. 柔和碰撞：地标 + 附近树木，最后再托底一次
    let impact = this.flight.events.impact;
    for (const c of this.landmarks.colliders) {
      const hit = c.kind === 'sphere' ? this.flight.pushOutSphere(c.x, c.y, c.z, c.r) : this.flight.pushOutCylinder(c.x, c.z, c.r, c.yMin, c.yMax);
      if (hit > impact) impact = hit;
    }
    const v = this.vegetation;
    const p = this.flight.position;
    for (let i = 0; i < v.capacity; i++) {
      const r = v.treeR[i];
      if (r <= 0) continue;
      if (Math.abs(v.treeX[i] - p.x) > r + 3 || Math.abs(v.treeZ[i] - p.z) > r + 3) continue;
      const hit = this.flight.pushOutCylinder(v.treeX[i], v.treeZ[i], r, v.treeBase[i], v.treeTop[i]);
      if (hit > impact) impact = hit;
    }
    this.flight.enforceGround(dt);
    impact = Math.max(impact, this.flight.events.impact);
    if (impact > 0 && this.bumpCooldown <= 0) {
      this.bumpCooldown = 0.5;
      this.audio.playBump();
      this.burst(p.x, p.y, p.z, 18, this.bumpColors, 5, 0.6, 1);
    }
    if (this.flight.events.splash > 0 && this.splashCooldown <= 0) {
      this.splashCooldown = 0.6;
      this.audio.playSplash();
      this.burst(p.x, CONFIG.waterY + 0.5, p.z, 40, this.splashColors, 6, 0.9, 6);
    }

    // 起飞提示音
    if (this.started) {
      if (this.hovering && this.flight.speed > 12) {
        this.hovering = false;
        this.audio.playTakeoff();
      } else if (!this.hovering && this.flight.speed < 2) this.hovering = true;
    }

    // 3. 世界 + 天色、跟随柔影与动态水波
    const theme = this.currentSkyTheme();
    this.applySkyTheme(theme, false, dt);
    const sunDir = this.sky.material.uniforms.uSunDir.value as THREE.Vector3;
    // 跟随玩家位置的纹素对齐阴影相机（2m 步进防抖）
    const sx = Math.round(p.x * 0.5) * 2;
    const sy = Math.round(p.y * 0.5) * 2;
    const sz = Math.round(p.z * 0.5) * 2;
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunOffset.copy(sunDir).multiplyScalar(135);
    this.sunLight.position.set(sx + this.sunOffset.x, sy + this.sunOffset.y, sz + this.sunOffset.z);

    this.sky.material.uniforms.uTime.value = t;
    this.chunks.update(p.x, p.z, this.captureMode);
    this.grass.update(
      t,
      p.x,
      p.y,
      p.z,
      sunDir,
      this.sunLight.color,
      this.curFogColor,
      (this.scene.fog as THREE.FogExp2).density,
      theme.nightAmount,
      theme.id === 'sunset',
    );
    this.chunks.updateWater(
      t,
      this.curWaterDeep,
      this.curWaterShallow,
      this.sunLight.color,
      sunDir,
      this.curFogColor,
      (this.scene.fog as THREE.FogExp2).density,
    );
    this.clouds.updateLighting(
      this.curCloudTop,
      this.curCloudBottom,
      sunDir,
      this.sunLight.color,
      this.curFogColor,
      (this.scene.fog as THREE.FogExp2).density,
    );
    this.clouds.update(p.x, p.z, t);
    this.landmarks.setNightAmount(theme.nightAmount);
    this.landmarks.update(t, dt);
    this.landmarks.getWaterfallBottom(this.tmpVec);
    this.atmosphere.setWaterfallOrigin(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);
    const speed01Now = clamp(this.flight.speed / CONFIG.maxSpeed, 0, 1);
    this.atmosphere.update(dt, t, p.x, p.y, p.z, this.flight.forward, speed01Now, theme.nightAmount, theme.id === 'sunset');
    this.collectibles.update(t, dt, this.prevPos, p);
    this.challenges.update(dt, t, this.prevPos, p, this.flight.yaw, this.rig.firstPersonAmount > 0.6, this.demo.active);
    if (this.challenges.forces.boostImpulse > 0) this.flight.applyBoost(this.challenges.forces.boostImpulse);
    if (this.challenges.forces.updraftVy > 0) this.flight.applyUpdraft(this.challenges.forces.updraftVy, dt);
    if (this.landmarks.checkRainbowPass(this.prevPos, p)) {
      this.audio.playRainbow();
      this.aircraft.triggerCelebrate();
      this.pet.celebrate();
      this.vfx.spawnRing(p.x, p.y, p.z, 0xff9f43, 18, 0.65, this.flight.yaw);
      this.vfx.spawnRing(p.x, p.y, p.z, 0x7ce8ff, 24, 0.85, this.flight.yaw);
      this.burst(p.x, p.y, p.z, 160, this.palette, 16, 1.8, 4);
      this.hud.toast('🌈 穿过彩虹门啦！');
    }

    // 贴近水面低飞激起动态水花尾浪
    if (this.flight.groundY <= CONFIG.waterY + 0.05 && p.y - CONFIG.waterY < 7.5 && this.flight.speed > 12) {
      this.skimAcc += dt * (16 + speed01Now * 24);
      while (this.skimAcc >= 1) {
        this.skimAcc -= 1;
        this.confetti.emit(
          p.x + (Math.random() - 0.5) * 2.2,
          CONFIG.waterY + 0.35,
          p.z + (Math.random() - 0.5) * 2.2,
          -this.flight.forward.x * 3 + (Math.random() - 0.5) * 4,
          2.6 + Math.random() * 2.4,
          -this.flight.forward.z * 3 + (Math.random() - 0.5) * 4,
          this.splashColors[Math.random() < 0.5 ? 0 : 1],
          0.55 + Math.random() * 0.35,
          0.95 + Math.random() * 0.6,
          0.8,
        );
      }
    } else {
      this.skimAcc = 0;
    }

    // 4. 角色、宠物与相机
    this.aircraft.syncPose(p, this.flight.yaw, this.flight.pitch, this.flight.bank);
    this.aircraft.update(dt, t, this.flight.speed);
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.rig.update(dt, this.flight, w, h);
    const isFp = this.rig.firstPersonAmount > 0.6;
    this.aircraft.setFirstPerson(isFp);
    this.pet.update(dt, t, p, this.flight.yaw, this.flight.speed, isFp);
    this.heroGlow.position.set(p.x, p.y + 1.8, p.z);
    this.confetti.update(dt);
    this.vfx.update(dt);
    const cam = this.rig.camera;
    const pointScale = h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.confetti.setScale(pointScale);
    this.aircraft.trail.setScale(pointScale);
    this.pet.trail.setScale(pointScale);
    this.atmosphere.setPointScale(pointScale);
    this.sky.position.copy(cam.position);
    this.hud.setAnchor(this.rig.anchor);

    // 5. 低频 HUD / 音频
    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      const speed01 = clamp(this.flight.speed / CONFIG.maxSpeed, 0, 1);
      this.audio.updateFlight(this.started ? speed01 : 0, 0.1, theme.nightAmount > 0.5);
      this.hud.setFlight(speed01, p.y - this.flight.groundY, this.flight.isStabilizing);
      if (this.challenges.isActive) this.hud.setChallengeHud(this.challenges.hudState);
    }
    this.hintTimer += dt;
    if (this.hintTimer >= 0.25) {
      this.hintTimer = 0;
      const hints = this.landmarks.hints;
      for (let i = 0; i < hints.length; i++) {
        const dx = hints[i].position.x - p.x;
        const dz = hints[i].position.z - p.z;
        this.hintViews[i].distance = Math.sqrt(dx * dx + dz * dz);
        this.hintViews[i].angle = wrapAngle(Math.atan2(-dx, -dz) - this.flight.yaw);
      }
      this.hud.updateLandmarks(this.hintViews);
    }

    if (this.settings.quality === 'high') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, cam);
    }
    if (this.pendingSnapshot) {
      this.pendingSnapshot = false;
      this.exportPostcard();
    }

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.hud.setFps(Math.round(this.fpsFrames / this.fpsTime));
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
  };

  get viewMode(): ViewMode {
    return this.rig.mode;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.hud.dispose();
    this.audio.dispose();
    this.chunks.dispose();
    this.grass.dispose();
    this.vegetation.dispose();
    this.composer.dispose();
    this.collectibles.dispose();
    this.clouds.dispose();
    this.landmarks.dispose();
    this.atmosphere.dispose();
    this.challenges.dispose();
    this.vfx.dispose();
    this.aircraft.dispose();
    this.pet.dispose();
    this.confetti.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    for (const l of this.lights) l.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
