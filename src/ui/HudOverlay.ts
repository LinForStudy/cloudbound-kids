// 原生轻量 DOM HUD：儿童友好的大按钮、视角指示、收集计数、地标指南针、角色/涂装抽屉、风挡与准星。
import {
  ACCENT_COLORS,
  ACCESSORIES,
  AccessoryId,
  AvatarConfig,
  COMPANIONS,
  CompanionId,
  CraftMode,
  HEADGEARS,
  HeadgearId,
  LIVERIES,
  LandmarkHintView,
  MouseMode,
  PhotoTarget,
  SKIN_TONES,
  SKY_THEMES,
  SUIT_COLORS,
  SkyThemeId,
  SkyThemeSpec,
  ViewMode,
} from '../game/types';
import type { HudAnchor } from '../game/cameraRig';

export interface HudCallbacks {
  onStart(): void;
  onToggleView(): void;
  onToggleSound(): void;
  onReset(): void;
  onStabilize(): void;
  onToggleMouseMode(): void;
  onCycleSky(): void;
  onSelectSky(id: SkyThemeId): void;
  onSnapshot(): void;
  onDrawerToggle(open: boolean): void;
  onSelectCraftMode(mode: CraftMode): void;
  onSelectLivery(id: string): void;
  onUpdateAvatar(patch: Partial<AvatarConfig>): void;
  onResetAvatar(): void;
  onSensitivity(v: number): void;
  onUiClick(): void;
}

function hexCss(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** 纯前端本地图片居中裁切并压缩到 256x256 JPEG DataURL（不上传服务器） */
function compressLocalImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode failed'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('canvas unavailable'));
          return;
        }
        const s = Math.min(img.width, img.height);
        const sx = (img.width - s) * 0.5;
        const sy = (img.height - s) * 0.5;
        ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          reject(err);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

interface BigButton {
  btn: HTMLButtonElement;
  icon: HTMLSpanElement;
  label: HTMLSpanElement;
}

interface HintRow {
  arrow: HTMLSpanElement;
  dist: HTMLSpanElement;
}

export class HudOverlay {
  readonly root: HTMLDivElement;
  private readonly starCount: HTMLSpanElement;
  private readonly ringCount: HTMLSpanElement;
  private readonly starPill: HTMLDivElement;
  private readonly ringPill: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly viewBtn: BigButton;
  private readonly soundBtn: BigButton;
  private readonly mouseBtn: BigButton;
  private readonly skyBtn: BigButton;
  private readonly mapBtn: BigButton;
  private readonly liveryBtn: BigButton;
  private readonly mapPanel: HTMLDivElement;
  private readonly drawer: HTMLDivElement;
  private readonly windshield: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly speedFill: HTMLDivElement;
  private readonly altText: HTMLSpanElement;
  private readonly stabBadge: HTMLSpanElement;
  private readonly fpsEl: HTMLDivElement;
  private readonly startOverlay: HTMLDivElement;
  private readonly lockHint: HTMLDivElement;
  private readonly mouseHint: HTMLSpanElement;
  private readonly viewBadge: HTMLDivElement;
  private readonly slider: HTMLInputElement;
  private readonly swatches = new Map<string, HTMLButtonElement>();
  private readonly modeBtns = new Map<CraftMode, HTMLButtonElement>();
  private readonly skyBtns = new Map<SkyThemeId, HTMLButtonElement>();
  private readonly heroSection: HTMLDivElement;
  private readonly planeSection: HTMLDivElement;
  private readonly accBtns = new Map<AccessoryId, HTMLButtonElement>();
  private readonly headBtns = new Map<HeadgearId, HTMLButtonElement>();
  private readonly petBtns = new Map<CompanionId, HTMLButtonElement>();
  private readonly skinDots = new Map<number, HTMLButtonElement>();
  private readonly suitDots = new Map<number, HTMLButtonElement>();
  private readonly accentDots = new Map<number, HTMLButtonElement>();
  private readonly trailBtns = new Map<string, HTMLButtonElement>();
  private readonly photoTargetBtns = new Map<PhotoTarget, HTMLButtonElement>();
  private readonly photoInput: HTMLInputElement;
  private readonly photoPreview: HTMLImageElement;
  private readonly photoClearBtn: HTMLButtonElement;
  private readonly hintRows: HintRow[] = [];
  private toastTimer = 0;
  private lastFp = -1;
  private lastAimX = -1;
  private lastAimY = -1;

  constructor(
    container: HTMLElement,
    private readonly cb: HudCallbacks,
  ) {
    this.root = el('div', 'hud');
    container.appendChild(this.root);

    // 风挡（第一人称）
    this.windshield = el('div', 'windshield');
    this.windshield.append(el('div', 'windshield-frame'), el('div', 'windshield-dash'));
    this.crosshair = el('div', 'crosshair');
    this.root.append(this.windshield, this.crosshair);

    // 顶部计数
    const counter = el('div', 'counter');
    this.starPill = el('div', 'pill');
    this.starPill.append(el('span', 'pill-icon', '⭐'));
    this.starCount = el('span', 'pill-num', '0');
    this.starPill.append(this.starCount);
    this.ringPill = el('div', 'pill');
    this.ringPill.append(el('span', 'pill-icon', '⭕'));
    this.ringCount = el('span', 'pill-num', '0');
    this.ringPill.append(this.ringCount);
    counter.append(this.starPill, this.ringPill);
    this.toastEl = el('div', 'toast');
    this.root.append(counter, this.toastEl);

    // 视角指示
    this.viewBadge = el('div', 'view-badge');
    this.root.append(this.viewBadge);

    // 右上角大按钮
    const bar = el('div', 'button-bar');
    this.viewBtn = this.button('👀', '第三人称', () => cb.onToggleView());
    this.soundBtn = this.button('🔊', '声音', () => cb.onToggleSound());
    const homeBtn = this.button('🏠', '回出发台', () => cb.onReset());
    const stabBtn = this.button('🫧', '回正 R', () => cb.onStabilize());
    this.mapBtn = this.button('🗺️', '地标', () => this.togglePanel('map'));
    this.liveryBtn = this.button('🎨', '装扮', () => this.togglePanel('drawer'));
    this.skyBtn = this.button('☀️', '晴空', () => cb.onCycleSky());
    const snapBtn = this.button('📸', '拍照', () => cb.onSnapshot());
    this.mouseBtn = this.button('🖱️', '拖动看', () => cb.onToggleMouseMode());
    bar.append(
      this.viewBtn.btn,
      this.soundBtn.btn,
      homeBtn.btn,
      stabBtn.btn,
      this.mapBtn.btn,
      this.liveryBtn.btn,
      this.skyBtn.btn,
      snapBtn.btn,
      this.mouseBtn.btn,
    );
    this.root.append(bar);

    // 地标面板
    this.mapPanel = el('div', 'panel map-panel hidden');
    this.mapPanel.append(el('div', 'panel-title', '🧭 地标指南针'));
    this.root.append(this.mapPanel);

    // 装扮抽屉（角色自定义 + 小飞机切换）
    this.drawer = el('div', 'panel drawer hidden');
    this.drawer.append(el('div', 'panel-title', '🎨 装扮与形象'));

    // 1. 飞行形态切换
    const modeRow = el('div', 'seg-row');
    for (const [mode, label] of [
      ['hero', '🦸 飞天小人'],
      ['plane', '✈️ 小飞机'],
    ] as const) {
      const b = el('button', 'seg-btn', label);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onSelectCraftMode(mode);
      });
      this.modeBtns.set(mode, b);
      modeRow.append(b);
    }
    this.drawer.append(modeRow);

    // 2. 人物自定义区
    this.heroSection = el('div', 'drawer-section');

    // 2.1 飞行配饰
    this.heroSection.append(el('div', 'section-label', '✨ 飞行配饰'));
    const accGrid = el('div', 'chip-grid');
    for (const item of ACCESSORIES) {
      const b = el('button', 'chip-btn', `${item.emoji} ${item.name}`);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onUpdateAvatar({ accessory: item.id });
      });
      this.accBtns.set(item.id, b);
      accGrid.append(b);
    }
    this.heroSection.append(accGrid);

    // 2.2 发型与头饰
    this.heroSection.append(el('div', 'section-label', '🧢 发型与头饰'));
    const headGrid = el('div', 'chip-grid');
    for (const item of HEADGEARS) {
      const b = el('button', 'chip-btn', `${item.emoji} ${item.name}`);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onUpdateAvatar({ headgear: item.id });
      });
      this.headBtns.set(item.id, b);
      headGrid.append(b);
    }
    this.heroSection.append(headGrid);

    // 2.25 伴飞小宠物
    this.heroSection.append(el('div', 'section-label', '🐾 伴飞小宠物'));
    const petGrid = el('div', 'chip-grid');
    for (const item of COMPANIONS) {
      const b = el('button', 'chip-btn', `${item.emoji} ${item.name}`);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onUpdateAvatar({ companion: item.id });
      });
      this.petBtns.set(item.id, b);
      petGrid.append(b);
    }
    this.heroSection.append(petGrid);

    // 2.3 自由配色（肤色 / 衣服 / 点缀）
    const makeDotRow = (title: string, colors: number[], map: Map<number, HTMLButtonElement>, onPick: (c: number) => void) => {
      const row = el('div', 'dot-row');
      row.append(el('span', 'dot-label', title));
      const dots = el('div', 'dot-list');
      for (const c of colors) {
        const b = el('button', 'color-dot');
        b.type = 'button';
        b.style.background = hexCss(c);
        b.setAttribute('aria-label', `${title} ${hexCss(c)}`);
        this.noFocus(b);
        b.addEventListener('click', () => {
          cb.onUiClick();
          onPick(c);
        });
        map.set(c, b);
        dots.append(b);
      }
      row.append(dots);
      return row;
    };
    this.heroSection.append(
      el('div', 'section-label', '🎨 配色'),
      makeDotRow('肤色', SKIN_TONES, this.skinDots, (skin) => cb.onUpdateAvatar({ skin })),
      makeDotRow('衣服', SUIT_COLORS, this.suitDots, (suit) => cb.onUpdateAvatar({ suit })),
      makeDotRow('点缀', ACCENT_COLORS, this.accentDots, (accent) => cb.onUpdateAvatar({ accent })),
    );

    // 2.4 尾迹颜色
    this.heroSection.append(el('div', 'section-label', '🌈 飞行尾迹'));
    const trailRow = el('div', 'trail-grid');
    for (const l of LIVERIES) {
      const b = el('button', 'trail-btn');
      b.type = 'button';
      const grad = l.trail.map(hexCss).join(', ');
      const barSpan = el('span', 'swatch-trail');
      barSpan.style.background = l.trail.length > 1 ? `linear-gradient(90deg, ${grad})` : grad;
      b.append(barSpan, el('span', 'trail-name', `${l.emoji} ${l.name}`));
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onUpdateAvatar({ trailId: l.id });
      });
      this.trailBtns.set(l.id, b);
      trailRow.append(b);
    }
    this.heroSection.append(trailRow);

    // 2.5 纯本地自定义照片贴图
    this.heroSection.append(el('div', 'section-label', '📷 自定义头像/徽章（仅存本地）'));
    const photoBox = el('div', 'photo-box');
    this.photoInput = el('input');
    this.photoInput.type = 'file';
    this.photoInput.accept = 'image/*';
    this.photoInput.className = 'hidden';
    this.photoInput.addEventListener('change', async () => {
      const file = this.photoInput.files?.[0];
      this.photoInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await compressLocalImage(file);
        cb.onUpdateAvatar({ photoDataUrl: dataUrl });
        this.toast('照片贴上去啦！📷');
      } catch {
        this.toast('这张图片无法读取，换一张试试吧～');
      }
    });

    const photoTop = el('div', 'photo-actions');
    const uploadBtn = el('button', 'chip-btn photo-upload-btn', '📷 上传本地照片');
    uploadBtn.type = 'button';
    this.noFocus(uploadBtn);
    uploadBtn.addEventListener('click', () => {
      cb.onUiClick();
      this.photoInput.click();
    });
    this.photoPreview = el('img', 'photo-thumb hidden');
    this.photoPreview.alt = '自定义贴图预览';
    this.photoClearBtn = el('button', 'chip-btn photo-clear hidden', '🗑️ 清除');
    this.photoClearBtn.type = 'button';
    this.noFocus(this.photoClearBtn);
    this.photoClearBtn.addEventListener('click', () => {
      cb.onUiClick();
      cb.onUpdateAvatar({ photoDataUrl: null });
      this.toast('已清除自定义照片');
    });
    photoTop.append(uploadBtn, this.photoPreview, this.photoClearBtn);

    const targetRow = el('div', 'seg-row');
    for (const [target, label] of [
      ['face', '😊 贴脸部'],
      ['badge', '🛡️ 贴胸徽'],
    ] as const) {
      const b = el('button', 'seg-btn small', label);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onUpdateAvatar({ photoTarget: target });
      });
      this.photoTargetBtns.set(target, b);
      targetRow.append(b);
    }

    const resetBtn = el('button', 'reset-avatar-btn', '↩️ 恢复默认形象');
    resetBtn.type = 'button';
    this.noFocus(resetBtn);
    resetBtn.addEventListener('click', () => {
      cb.onUiClick();
      cb.onResetAvatar();
    });

    photoBox.append(this.photoInput, photoTop, targetRow);
    this.heroSection.append(photoBox, resetBtn);

    // 3. 小飞机涂装区
    this.planeSection = el('div', 'drawer-section hidden');
    this.planeSection.append(el('div', 'section-label', '✈️ 飞机涂装 / 尾迹'));
    const grid = el('div', 'swatch-grid');
    for (const l of LIVERIES) {
      const b = el('button', 'swatch');
      b.type = 'button';
      const preview = el('span', 'swatch-preview');
      const trail = l.trail.map(hexCss).join(', ');
      preview.style.background = `linear-gradient(135deg, ${hexCss(l.body)} 0 45%, ${hexCss(l.accent)} 45% 60%, ${hexCss(l.wing)} 60%)`;
      const trailBar = el('span', 'swatch-trail');
      trailBar.style.background = l.trail.length > 1 ? `linear-gradient(90deg, ${trail})` : trail;
      b.append(preview, trailBar, el('span', 'swatch-name', `${l.emoji} ${l.name}`));
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onSelectLivery(l.id);
      });
      this.swatches.set(l.id, b);
      grid.append(b);
    }
    this.planeSection.append(grid);

    // 3.5 天色氛围
    const skyLabel = el('div', 'section-label', '🌤️ 天色氛围');
    const skyGrid = el('div', 'sky-grid');
    for (const item of SKY_THEMES) {
      const b = el('button', 'chip-btn', `${item.emoji} ${item.name.slice(0, 2)}`);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onSelectSky(item.id);
      });
      this.skyBtns.set(item.id, b);
      skyGrid.append(b);
    }

    const sens = el('label', 'sens');
    sens.append(el('span', '', '🐢 鼠标灵敏度 🐇'));
    this.slider = el('input');
    this.slider.type = 'range';
    this.slider.min = '0.0008';
    this.slider.max = '0.005';
    this.slider.step = '0.0002';
    this.slider.addEventListener('input', () => cb.onSensitivity(Number(this.slider.value)));
    sens.append(this.slider);
    this.drawer.append(this.heroSection, this.planeSection, skyLabel, skyGrid, sens);
    this.root.append(this.drawer);

    // 左下角键位提示
    const keys = el('div', 'keys');
    const row = (caps: string[], text: string) => {
      const r = el('div', 'key-row');
      for (const c of caps) r.append(el('kbd', '', c));
      r.append(el('span', 'key-text', text));
      return r;
    };
    this.mouseHint = el('span', 'key-text', '');
    const mouseRow = el('div', 'key-row');
    mouseRow.append(el('kbd', 'wide', '🖱️'), this.mouseHint);
    keys.append(
      row(['W'], '加速'),
      row(['S'], '减速悬停'),
      row(['A', 'D'], '左右'),
      row(['空格'], '上升'),
      row(['Shift', 'C'], '下降'),
      row(['V'], '换视角'),
      row(['R'], '回正'),
      row(['E'], '泡泡/吸星'),
      mouseRow,
    );
    this.root.append(keys);

    // 底部仪表
    const gauges = el('div', 'gauges');
    const speed = el('div', 'gauge');
    speed.append(el('span', 'gauge-label', '💨 速度'));
    const track = el('div', 'speed-track');
    this.speedFill = el('div', 'speed-fill');
    track.append(this.speedFill);
    speed.append(track);
    const alt = el('div', 'gauge');
    alt.append(el('span', 'gauge-label', '⛰️ 离地'));
    this.altText = el('span', 'alt-text', '0 米');
    alt.append(this.altText);
    this.stabBadge = el('span', 'stab-badge hidden', '回正中…');
    gauges.append(speed, alt, this.stabBadge);
    this.root.append(gauges);

    this.fpsEl = el('div', 'fps', '-- FPS');
    this.lockHint = el('div', 'lock-hint hidden', '点击画面锁定鼠标 · 按 ESC 释放');
    this.root.append(this.fpsEl, this.lockHint);

    // 开始界面（同时用于解锁 Web Audio）
    this.startOverlay = el('div', 'start');
    const card = el('div', 'start-card');
    card.append(
      el('div', 'start-plane', '🦸'),
      el('h1', '', '云上航线'),
      el('div', 'start-sub', 'Cloudbound Kids'),
      el('p', '', '自定义你的飞天小英雄（也可随时切回小飞机），收集星星、穿过圆环、找到彩虹门和云朵鲸鱼！'),
    );
    const go = el('button', 'start-btn', '开始飞行 🚀');
    go.type = 'button';
    go.addEventListener('click', () => cb.onStart());
    card.append(go, el('div', 'start-tip', 'W 前进 · 鼠标拖动看方向 · 空格上升 · V 换视角'));
    this.startOverlay.append(card);
    this.root.append(this.startOverlay);
  }

  private noFocus(b: HTMLButtonElement): void {
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault());
  }

  private button(icon: string, label: string, onClick: () => void): BigButton {
    const btn = el('button', 'big-btn');
    btn.type = 'button';
    const i = el('span', 'big-icon', icon);
    const l = el('span', 'big-label', label);
    btn.append(i, l);
    this.noFocus(btn);
    btn.addEventListener('click', () => {
      this.cb.onUiClick();
      onClick();
    });
    return { btn, icon: i, label: l };
  }

  private togglePanel(which: 'map' | 'drawer'): void {
    const wasDrawerOpen = !this.drawer.classList.contains('hidden');
    const target = which === 'map' ? this.mapPanel : this.drawer;
    const other = which === 'map' ? this.drawer : this.mapPanel;
    other.classList.add('hidden');
    target.classList.toggle('hidden');
    const isDrawerOpen = !this.drawer.classList.contains('hidden');
    this.mapBtn.btn.classList.toggle('active', !this.mapPanel.classList.contains('hidden'));
    this.liveryBtn.btn.classList.toggle('active', isDrawerOpen);
    if (isDrawerOpen !== wasDrawerOpen) this.cb.onDrawerToggle(isDrawerOpen);
  }

  setDemoMode(on: boolean, capture = false): void {
    this.root.classList.toggle('demo-mode', on);
    this.root.classList.toggle('capture-mode', capture);
  }

  hideStart(): void {
    this.startOverlay.classList.add('gone');
  }

  setView(mode: ViewMode): void {
    const fp = mode === ViewMode.FirstPerson;
    this.viewBtn.icon.textContent = fp ? '🧑‍✈️' : '👀';
    this.viewBtn.label.textContent = fp ? '第一人称' : '第三人称';
    this.viewBadge.textContent = fp ? '🧑‍✈️ 驾驶舱视角' : '👀 跟随视角';
    this.viewBadge.classList.remove('flash');
    void this.viewBadge.offsetWidth;
    this.viewBadge.classList.add('flash');
  }

  setSound(on: boolean): void {
    this.soundBtn.icon.textContent = on ? '🔊' : '🔇';
    this.soundBtn.label.textContent = on ? '声音开' : '声音关';
  }

  setMouseMode(mode: MouseMode, locked: boolean): void {
    this.mouseBtn.icon.textContent = mode === 'lock' ? '🔒' : '🖱️';
    this.mouseBtn.label.textContent = mode === 'lock' ? '锁定看' : '拖动看';
    this.mouseHint.textContent = mode === 'lock' ? (locked ? '移动转向 · ESC 释放' : '点画面锁定') : '按住左/右键拖动';
    this.lockHint.classList.toggle('hidden', !(mode === 'lock' && !locked && this.startOverlay.classList.contains('gone')));
  }

  setSensitivity(v: number): void {
    this.slider.value = String(v);
  }

  setCraftMode(mode: CraftMode): void {
    for (const [k, b] of this.modeBtns) b.classList.toggle('active', k === mode);
    this.heroSection.classList.toggle('hidden', mode !== 'hero');
    this.planeSection.classList.toggle('hidden', mode !== 'plane');
    this.windshield.classList.toggle('hidden', mode === 'hero');
  }

  setSkyTheme(theme: SkyThemeSpec): void {
    this.skyBtn.icon.textContent = theme.emoji;
    this.skyBtn.label.textContent = theme.name.slice(0, 2);
    for (const [k, b] of this.skyBtns) b.classList.toggle('active', k === theme.id);
  }

  setAvatar(avatar: AvatarConfig): void {
    for (const [k, b] of this.accBtns) b.classList.toggle('active', k === avatar.accessory);
    for (const [k, b] of this.headBtns) b.classList.toggle('active', k === avatar.headgear);
    for (const [k, b] of this.petBtns) b.classList.toggle('active', k === avatar.companion);
    for (const [k, b] of this.skinDots) b.classList.toggle('active', k === avatar.skin);
    for (const [k, b] of this.suitDots) b.classList.toggle('active', k === avatar.suit);
    for (const [k, b] of this.accentDots) b.classList.toggle('active', k === avatar.accent);
    for (const [k, b] of this.trailBtns) b.classList.toggle('active', k === avatar.trailId);
    for (const [k, b] of this.photoTargetBtns) b.classList.toggle('active', k === avatar.photoTarget);
    const hasPhoto = !!avatar.photoDataUrl;
    this.photoPreview.classList.toggle('hidden', !hasPhoto);
    this.photoClearBtn.classList.toggle('hidden', !hasPhoto);
    if (avatar.photoDataUrl) this.photoPreview.src = avatar.photoDataUrl;
    else this.photoPreview.removeAttribute('src');
  }

  setLivery(id: string): void {
    for (const [k, b] of this.swatches) b.classList.toggle('active', k === id);
  }

  setCounts(stars: number, rings: number, bump: 'star' | 'ring'): void {
    this.starCount.textContent = String(stars);
    this.ringCount.textContent = String(rings);
    const pill = bump === 'star' ? this.starPill : this.ringPill;
    pill.classList.remove('bump');
    void pill.offsetWidth;
    pill.classList.add('bump');
  }

  toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 1800);
  }

  setAnchor(a: HudAnchor): void {
    const fp = Math.round(a.firstPerson * 100) / 100;
    if (fp !== this.lastFp) {
      this.lastFp = fp;
      this.windshield.style.opacity = String(fp);
      this.crosshair.classList.toggle('fp', fp > 0.5);
    }
    const x = Math.round(a.aimX);
    const y = Math.round(a.aimY);
    if (x !== this.lastAimX || y !== this.lastAimY) {
      this.lastAimX = x;
      this.lastAimY = y;
      this.crosshair.style.transform = `translate(${x}px, ${y}px)`;
    }
    this.crosshair.style.visibility = a.aimVisible ? 'visible' : 'hidden';
  }

  setFlight(speed01: number, altitude: number, stabilizing: boolean): void {
    this.speedFill.style.width = `${Math.round(speed01 * 100)}%`;
    this.altText.textContent = `${Math.max(0, Math.round(altitude))} 米`;
    this.stabBadge.classList.toggle('hidden', !stabilizing);
  }

  setFps(fps: number): void {
    this.fpsEl.textContent = `${fps} FPS`;
  }

  setLandmarks(list: LandmarkHintView[]): void {
    for (const h of list) {
      const row = el('div', 'hint-row');
      const arrow = el('span', 'hint-arrow', '⬆');
      const dist = el('span', 'hint-dist', '');
      row.append(el('span', 'hint-emoji', h.emoji), el('span', 'hint-name', h.name), arrow, dist);
      this.mapPanel.append(row);
      this.hintRows.push({ arrow, dist });
    }
  }

  updateLandmarks(list: LandmarkHintView[]): void {
    if (this.mapPanel.classList.contains('hidden')) return;
    for (let i = 0; i < list.length && i < this.hintRows.length; i++) {
      const r = this.hintRows[i];
      r.arrow.style.transform = `rotate(${(-list[i].angle).toFixed(3)}rad)`;
      r.dist.textContent = `${Math.round(list[i].distance)} 米`;
    }
  }

  dispose(): void {
    window.clearTimeout(this.toastTimer);
    this.root.remove();
  }
}
