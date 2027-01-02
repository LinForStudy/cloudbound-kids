// 原生轻量 DOM HUD：儿童友好的大按钮、视角指示、收集计数、地标指南针、角色/涂装抽屉、风挡与准星。
import {
  ACCENT_COLORS,
  ACCESSORIES,
  AccessoryId,
  AvatarConfig,
  CHALLENGES,
  COMPANIONS,
  ChallengeHudState,
  ChallengeId,
  ChallengeResult,
  ChallengeSave,
  CompanionId,
  CraftMode,
  HEADGEARS,
  HeadgearId,
  LIVERIES,
  LandmarkHintView,
  MouseMode,
  PhotoTarget,
  QualityMode,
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
  onToggleMusic(): void;
  onReset(): void;
  onStabilize(): void;
  onInteract(): void;
  onTouchStick(throttle: number, strafe: number): void;
  onTouchLift(lift: number): void;
  onToggleMouseMode(): void;
  onCycleSky(): void;
  onSelectSky(id: SkyThemeId): void;
  onSelectQuality(q: QualityMode): void;
  onSnapshot(): void;
  onDrawerToggle(open: boolean): void;
  onSelectCraftMode(mode: CraftMode): void;
  onSelectLivery(id: string): void;
  onUpdateAvatar(patch: Partial<AvatarConfig>): void;
  onResetAvatar(): void;
  onStartChallenge(id: ChallengeId): void;
  onRetryChallenge(): void;
  onExitChallenge(): void;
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
  private readonly challengeBtn: BigButton;
  private readonly liveryBtn: BigButton;
  private readonly mapPanel: HTMLDivElement;
  private readonly challengePanel: HTMLDivElement;
  private readonly challengeTotalEl: HTMLDivElement;
  private readonly challengeRows = new Map<ChallengeId, { stars: HTMLSpanElement; meta: HTMLSpanElement }>();
  private readonly rewardChips: Array<{ need: number; el: HTMLSpanElement }> = [];
  private readonly missionBar: HTMLDivElement;
  private readonly missionTitle: HTMLSpanElement;
  private readonly missionProg: HTMLSpanElement;
  private readonly missionTime: HTMLSpanElement;
  private readonly missionTip: HTMLDivElement;
  private readonly victoryOverlay: HTMLDivElement;
  private readonly victoryStars: HTMLDivElement;
  private readonly victoryTitle: HTMLHeadingElement;
  private readonly victoryMeta: HTMLParagraphElement;
  private readonly victoryUnlock: HTMLDivElement;
  private readonly victoryNextBtn: HTMLButtonElement;
  private lastVictoryId: ChallengeId | null = null;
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
  private readonly qualityBtns = new Map<QualityMode, HTMLButtonElement>();
  private readonly musicBtn: HTMLButtonElement;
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
    this.challengeBtn = this.button('🏆', '闯关', () => this.togglePanel('challenge'));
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
      this.challengeBtn.btn,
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

    // 冒险闯关面板
    this.challengePanel = el('div', 'panel challenge-panel hidden');
    this.challengePanel.append(el('div', 'panel-title', '🏆 云端闯关大冒险'));
    this.challengeTotalEl = el('div', 'challenge-summary', '累计闯关星：0 / 12 ⭐');
    const rewardRow = el('div', 'reward-row');
    for (const [need, label] of [
      [6, '6★ ✨极光尾迹'],
      [9, '9★ 👑星光披风'],
      [12, '12★ 🐋星光小鲸'],
    ] as const) {
      const chip = el('span', 'reward-chip', label);
      this.rewardChips.push({ need, el: chip });
      rewardRow.append(chip);
    }
    this.challengePanel.append(this.challengeTotalEl, rewardRow);

    for (const spec of CHALLENGES) {
      const card = el('div', 'challenge-card');
      const head = el('div', 'challenge-head');
      const name = el('span', 'challenge-name', `${spec.emoji} ${spec.order}. ${spec.name}`);
      const stars = el('span', 'challenge-stars', '☆☆☆');
      head.append(name, stars);
      const desc = el('div', 'challenge-desc', spec.summary);
      const foot = el('div', 'challenge-foot');
      const meta = el('span', 'challenge-meta', '未挑战');
      const goBtn = el('button', 'challenge-go', '出发 🚀');
      goBtn.type = 'button';
      this.noFocus(goBtn);
      goBtn.addEventListener('click', () => {
        cb.onUiClick();
        cb.onStartChallenge(spec.id);
      });
      foot.append(meta, goBtn);
      card.append(head, desc, foot);
      this.challengeRows.set(spec.id, { stars, meta });
      this.challengePanel.append(card);
    }
    this.root.append(this.challengePanel);

    // 闯关进行中顶部任务条
    this.missionBar = el('div', 'mission-bar hidden');
    const mTop = el('div', 'mission-top');
    this.missionTitle = el('span', 'mission-title', '');
    this.missionProg = el('span', 'mission-prog', '');
    this.missionTime = el('span', 'mission-time', '');
    const mRetry = el('button', 'mission-btn', '重玩');
    mRetry.type = 'button';
    this.noFocus(mRetry);
    mRetry.addEventListener('click', () => {
      cb.onUiClick();
      cb.onRetryChallenge();
    });
    const mExit = el('button', 'mission-btn secondary', '退出');
    mExit.type = 'button';
    this.noFocus(mExit);
    mExit.addEventListener('click', () => {
      cb.onUiClick();
      cb.onExitChallenge();
    });
    mTop.append(this.missionTitle, this.missionProg, this.missionTime, mRetry, mExit);
    this.missionTip = el('div', 'mission-tip', '');
    this.missionBar.append(mTop, this.missionTip);
    this.root.append(this.missionBar);

    // 三星通关结算弹窗
    this.victoryOverlay = el('div', 'victory hidden');
    const vCard = el('div', 'victory-card');
    this.victoryStars = el('div', 'victory-stars', '⭐⭐⭐');
    this.victoryTitle = el('h2', '', '闯关成功！');
    this.victoryMeta = el('p', 'victory-meta', '');
    this.victoryUnlock = el('div', 'victory-unlock hidden', '');
    const vActions = el('div', 'victory-actions');
    this.victoryNextBtn = el('button', 'victory-btn primary', '下一关 🚀');
    this.victoryNextBtn.type = 'button';
    this.noFocus(this.victoryNextBtn);
    this.victoryNextBtn.addEventListener('click', () => {
      cb.onUiClick();
      const idx = CHALLENGES.findIndex((c) => c.id === this.lastVictoryId);
      const next = CHALLENGES[(idx + 1) % CHALLENGES.length];
      this.hideVictory();
      cb.onStartChallenge(next.id);
    });
    const vAgain = el('button', 'victory-btn', '再刷一次');
    vAgain.type = 'button';
    this.noFocus(vAgain);
    vAgain.addEventListener('click', () => {
      cb.onUiClick();
      const id = this.lastVictoryId;
      this.hideVictory();
      if (id) cb.onStartChallenge(id);
    });
    const vFree = el('button', 'victory-btn', '继续自由飞');
    vFree.type = 'button';
    this.noFocus(vFree);
    vFree.addEventListener('click', () => {
      cb.onUiClick();
      this.hideVictory();
    });
    vActions.append(this.victoryNextBtn, vAgain, vFree);
    vCard.append(this.victoryStars, this.victoryTitle, this.victoryMeta, this.victoryUnlock, vActions);
    this.victoryOverlay.append(vCard);
    this.root.append(this.victoryOverlay);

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

    const qualLabel = el('div', 'section-label', '✨ 画面品质');
    const qualRow = el('div', 'seg-row');
    for (const [q, label] of [
      ['high', '✨ 绘本高画质'],
      ['fast', '⚡ 极速流畅'],
    ] as const) {
      const b = el('button', 'seg-btn', label);
      b.type = 'button';
      this.noFocus(b);
      b.addEventListener('click', () => {
        cb.onUiClick();
        cb.onSelectQuality(q);
      });
      this.qualityBtns.set(q, b);
      qualRow.append(b);
    }

    this.musicBtn = el('button', 'chip-btn music-btn', '🎵 八音盒背景音乐：开');
    this.musicBtn.type = 'button';
    this.noFocus(this.musicBtn);
    this.musicBtn.addEventListener('click', () => {
      cb.onUiClick();
      cb.onToggleMusic();
    });

    const sens = el('label', 'sens');
    sens.append(el('span', '', '🐢 鼠标灵敏度 🐇'));
    this.slider = el('input');
    this.slider.type = 'range';
    this.slider.min = '0.0008';
    this.slider.max = '0.005';
    this.slider.step = '0.0002';
    this.slider.addEventListener('input', () => cb.onSensitivity(Number(this.slider.value)));
    sens.append(this.slider);
    this.drawer.append(this.heroSection, this.planeSection, skyLabel, skyGrid, qualLabel, qualRow, this.musicBtn, sens);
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

    // 触屏虚拟摇杆与大圆钮（仅在 iPad / 手机等触摸设备上自动显示）
    this.buildTouchControls();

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

  private buildTouchControls(): void {
    const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (!isTouch) return;
    this.root.classList.add('touch-device');
    const layer = el('div', 'touch-controls');

    // 左侧虚拟飞行摇杆
    const pad = el('div', 'touch-pad');
    const knob = el('div', 'touch-knob');
    pad.append(knob);
    let stickId: number | null = null;
    const maxR = 44;
    const updateStick = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      this.cb.onTouchStick(-dy / maxR, dx / maxR);
    };
    pad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const t = e.changedTouches[0];
      if (!t || stickId !== null) return;
      stickId = t.identifier;
      updateStick(t.clientX, t.clientY);
    }, { passive: false });
    pad.addEventListener('touchmove', (e) => {
      if (stickId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === stickId) {
          e.preventDefault();
          e.stopPropagation();
          updateStick(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });
    const resetStick = (e: TouchEvent) => {
      if (stickId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === stickId) {
          stickId = null;
          knob.style.transform = 'translate(0px, 0px)';
          this.cb.onTouchStick(0, 0);
          break;
        }
      }
    };
    pad.addEventListener('touchend', resetStick);
    pad.addEventListener('touchcancel', resetStick);

    // 右侧升降与泡泡按钮
    const right = el('div', 'touch-actions');
    const holdBtn = (label: string, lift: number) => {
      const b = el('button', 'touch-btn', label);
      b.type = 'button';
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.cb.onTouchLift(lift);
      }, { passive: false });
      const end = (e: TouchEvent) => {
        e.stopPropagation();
        this.cb.onTouchLift(0);
      };
      b.addEventListener('touchend', end);
      b.addEventListener('touchcancel', end);
      return b;
    };
    const bubbleBtn = el('button', 'touch-btn bubble', '🫧');
    bubbleBtn.type = 'button';
    bubbleBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onInteract();
    }, { passive: false });

    right.append(holdBtn('⬆️', 1), bubbleBtn, holdBtn('⬇️', -1));
    layer.append(pad, right);
    this.root.append(layer);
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

  private togglePanel(which: 'map' | 'drawer' | 'challenge'): void {
    const wasDrawerOpen = !this.drawer.classList.contains('hidden');
    const panels: Array<['map' | 'drawer' | 'challenge', HTMLDivElement]> = [
      ['map', this.mapPanel],
      ['drawer', this.drawer],
      ['challenge', this.challengePanel],
    ];
    for (const [key, panel] of panels) {
      if (key === which) panel.classList.toggle('hidden');
      else panel.classList.add('hidden');
    }
    const isDrawerOpen = !this.drawer.classList.contains('hidden');
    this.mapBtn.btn.classList.toggle('active', !this.mapPanel.classList.contains('hidden'));
    this.challengeBtn.btn.classList.toggle('active', !this.challengePanel.classList.contains('hidden'));
    this.liveryBtn.btn.classList.toggle('active', isDrawerOpen);
    if (isDrawerOpen !== wasDrawerOpen) this.cb.onDrawerToggle(isDrawerOpen);
  }

  closePanels(): void {
    const wasDrawerOpen = !this.drawer.classList.contains('hidden');
    this.mapPanel.classList.add('hidden');
    this.challengePanel.classList.add('hidden');
    this.drawer.classList.add('hidden');
    this.mapBtn.btn.classList.remove('active');
    this.challengeBtn.btn.classList.remove('active');
    this.liveryBtn.btn.classList.remove('active');
    if (wasDrawerOpen) this.cb.onDrawerToggle(false);
  }

  setChallengeProgress(save: ChallengeSave, totalStars: number): void {
    this.challengeTotalEl.textContent = `累计闯关星：${totalStars} / ${CHALLENGES.length * 3} ⭐`;
    for (const r of this.rewardChips) {
      r.el.classList.toggle('unlocked', totalStars >= r.need);
    }
    for (const spec of CHALLENGES) {
      const row = this.challengeRows.get(spec.id);
      if (!row) continue;
      const rec = save[spec.id];
      const s = rec?.stars ?? 0;
      row.stars.textContent = '⭐'.repeat(s) + '☆'.repeat(3 - s);
      row.meta.textContent = rec?.bestTime != null ? `最快 ${rec.bestTime.toFixed(1)} 秒` : '飞进光柱或点出发开玩';
    }
    // 同步装扮抽屉中的阶梯解锁状态
    for (const item of ACCESSORIES) {
      const b = this.accBtns.get(item.id);
      if (!b || !item.unlockStars) continue;
      const locked = totalStars < item.unlockStars;
      b.classList.toggle('locked', locked);
      b.textContent = locked ? `🔒 ${item.unlockStars}★ ${item.name}` : `${item.emoji} ${item.name}`;
    }
    for (const item of COMPANIONS) {
      const b = this.petBtns.get(item.id);
      if (!b || !item.unlockStars) continue;
      const locked = totalStars < item.unlockStars;
      b.classList.toggle('locked', locked);
      b.textContent = locked ? `🔒 ${item.unlockStars}★ ${item.name}` : `${item.emoji} ${item.name}`;
    }
    for (const item of LIVERIES) {
      if (!item.unlockStars) continue;
      const locked = totalStars < item.unlockStars;
      const tb = this.trailBtns.get(item.id);
      if (tb) {
        tb.classList.toggle('locked', locked);
        tb.textContent = locked ? `🔒 ${item.unlockStars}★ ${item.name}` : `${item.emoji} ${item.name}`;
      }
      const sw = this.swatches.get(item.id);
      if (sw) {
        sw.classList.toggle('locked', locked);
        const nameEl = sw.querySelector('.swatch-name');
        if (nameEl) nameEl.textContent = locked ? `🔒 ${item.unlockStars}★ ${item.name}` : `${item.emoji} ${item.name}`;
      }
    }
  }

  setChallengeHud(state: ChallengeHudState): void {
    const active = state.activeId !== null;
    this.root.classList.toggle('in-challenge', active);
    this.missionBar.classList.toggle('hidden', !active);
    if (!active) return;
    this.missionTitle.textContent = `${state.emoji} ${state.name}`;
    this.missionProg.textContent = `${state.progress} / ${state.target}`;
    this.missionTime.textContent = `⏱ ${state.elapsed.toFixed(1)}s`;
    this.missionTip.textContent = state.tip;
  }

  showVictory(res: ChallengeResult): void {
    this.lastVictoryId = res.id;
    this.victoryStars.textContent = '⭐'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    this.victoryTitle.textContent = `${res.emoji} ${res.name} 通关！`;
    this.victoryMeta.textContent = `用时 ${res.elapsed.toFixed(1)} 秒 · 累计闯关星 ${res.totalStars} / 12 ⭐${res.isNewBest ? ' · 新纪录！' : ''}`;
    if (res.newlyUnlocked.length > 0) {
      this.victoryUnlock.textContent = `🎁 新解锁：${res.newlyUnlocked.join('、')}`;
      this.victoryUnlock.classList.remove('hidden');
    } else {
      this.victoryUnlock.classList.add('hidden');
    }
    const idx = CHALLENGES.findIndex((c) => c.id === res.id);
    this.victoryNextBtn.textContent = idx < CHALLENGES.length - 1 ? '下一关 🚀' : '再闯第 1 关 🚀';
    this.victoryOverlay.classList.remove('hidden');
  }

  hideVictory(): void {
    this.victoryOverlay.classList.add('hidden');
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

  setMusic(on: boolean): void {
    this.musicBtn.textContent = on ? '🎵 八音盒背景音乐：开' : '🔇 八音盒背景音乐：关';
    this.musicBtn.classList.toggle('active', on);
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

  setQuality(q: QualityMode): void {
    for (const [k, b] of this.qualityBtns) b.classList.toggle('active', k === q);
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
