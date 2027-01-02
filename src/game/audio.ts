// Web Audio 程序化音效：随空速变化的风声、引擎轻哼，以及收集/穿环/起飞/弹开/溅水等反馈音，无需外部音频文件。

type Wave = OscillatorType;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private musicEnabled = true;
  private bgmTimer = 0;
  private bgmStep = 0;

  // 吉卜力风温柔五声音阶八音盒循环（Hz，0 = 柔和留白）
  private readonly melody = [
    523.25, 659.25, 783.99, 0,
    880.0, 783.99, 659.25, 587.33,
    523.25, 587.33, 659.25, 783.99,
    1046.5, 880.0, 783.99, 0,
    659.25, 783.99, 880.0, 1046.5,
    880.0, 783.99, 659.25, 0,
    587.33, 659.25, 783.99, 587.33,
    523.25, 0, 0, 0,
  ];
  private readonly bass = [261.63, 220.0, 174.61, 196.0];

  /** 必须在用户手势中调用（点击“开始飞行”） */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.build(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private build(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(comp);

    // 柔化的布朗噪声作为风声源
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.2;
    }
    this.noiseBuffer = buf;
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = buf;
    this.windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 350;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.windSource.start();

    this.humOsc = ctx.createOscillator();
    this.humOsc.type = 'triangle';
    this.humOsc.frequency.value = 75;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 320;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humOsc.connect(humFilter).connect(this.humGain).connect(this.master);
    this.humOsc.start();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  setMusicEnabled(on: boolean): void {
    this.musicEnabled = on;
  }

  /** 建议 ~10Hz 调用；同步风声与温柔八音盒氛围旋律 */
  updateFlight(speed01: number, dt = 0.1, nightMode = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.windFilter || !this.windGain || !this.humOsc || !this.humGain) return;
    const t = ctx.currentTime;
    this.windFilter.frequency.setTargetAtTime(280 + speed01 * 1100, t, 0.25);
    this.windGain.gain.setTargetAtTime(0.03 + speed01 * 0.15, t, 0.3);
    this.humOsc.frequency.setTargetAtTime(70 + speed01 * 55, t, 0.3);
    this.humGain.gain.setTargetAtTime(0.014 + speed01 * 0.03, t, 0.3);

    if (this.musicEnabled && !this.muted && ctx.state === 'running') {
      this.bgmTimer += dt;
      const stepSec = nightMode ? 0.68 : 0.56;
      if (this.bgmTimer >= stepSec) {
        this.bgmTimer -= stepSec;
        const step = this.bgmStep % this.melody.length;
        const note = this.melody[step];
        if (note > 0) {
          const pitch = nightMode ? note * 0.5 : note;
          this.tone(pitch, t + 0.02, 0.95, 'sine', 0.036);
          this.tone(pitch * 2, t + 0.02, 0.35, 'triangle', 0.011);
        }
        if (step % 8 === 0) {
          const root = this.bass[(step / 8) % this.bass.length];
          this.tone(root, t + 0.02, 2.2, 'sine', 0.028);
        }
        this.bgmStep++;
      }
    }
  }

  private tone(freq: number, when: number, dur: number, type: Wave, vol: number, glideTo?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(this.master);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  private noise(when: number, dur: number, type: BiquadFilterType, freq: number, vol: number, sweepTo?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, when);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(when, Math.random());
    src.stop(when + dur + 0.05);
  }

  private get now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** 收集星星：清脆五声音阶琶音，连击时音高逐级升高 */
  playCollect(combo: number): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const base = scale[combo % scale.length];
    const t = this.now;
    this.tone(base, t, 0.25, 'sine', 0.22);
    this.tone(base * 1.25, t + 0.06, 0.25, 'sine', 0.18);
    this.tone(base * 1.5, t + 0.12, 0.35, 'triangle', 0.14);
  }

  /** 穿环：大三和弦 + 上滑闪光 */
  playRing(big = false): void {
    const t = this.now;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => this.tone(f, t + i * 0.03, 0.6, 'triangle', 0.13));
    this.tone(1046.5, t + 0.1, 0.35, 'sine', 0.1, 2093);
    if (big) {
      [1174.66, 1318.5, 1567.98, 2093].forEach((f, i) => this.tone(f, t + 0.25 + i * 0.08, 0.4, 'sine', 0.1));
    }
  }

  playRainbow(): void {
    const t = this.now;
    [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77, 1046.5].forEach((f, i) => this.tone(f, t + i * 0.07, 0.45, 'triangle', 0.13));
    this.noise(t, 1.2, 'bandpass', 2000, 0.05, 6000);
  }

  playTakeoff(): void {
    const t = this.now;
    this.noise(t, 1.1, 'bandpass', 300, 0.18, 1600);
    this.tone(220, t, 0.9, 'sine', 0.08, 440);
  }

  playBump(): void {
    const t = this.now;
    this.tone(200, t, 0.22, 'sine', 0.18, 95);
    this.noise(t, 0.15, 'lowpass', 500, 0.08);
  }

  playSplash(): void {
    const t = this.now;
    this.noise(t, 0.5, 'bandpass', 1200, 0.2, 280);
    this.tone(600, t + 0.05, 0.15, 'sine', 0.05, 1200);
  }

  playBubbles(): void {
    const t = this.now;
    for (let i = 0; i < 6; i++) {
      const f = 500 + Math.random() * 700;
      this.tone(f, t + i * 0.06, 0.12, 'sine', 0.1, f * 1.8);
    }
  }

  playWhoosh(): void {
    this.noise(this.now, 0.35, 'bandpass', 600, 0.1, 1800);
  }

  playClick(): void {
    this.tone(880, this.now, 0.07, 'sine', 0.1, 1320);
  }

  /** 加速风环冲刺音 */
  playBoost(step: number): void {
    const t = this.now;
    const base = 440 * Math.pow(1.06, step % 8);
    this.noise(t, 0.35, 'bandpass', 900, 0.14, 2800);
    this.tone(base, t, 0.25, 'triangle', 0.16, base * 1.5);
    this.tone(base * 1.5, t + 0.05, 0.28, 'sine', 0.12, base * 2);
  }

  /** 戳破大气球：清脆啵声 + 渐高音阶 */
  playPop(combo: number): void {
    const t = this.now;
    const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
    const f = notes[combo % notes.length];
    this.tone(260, t, 0.08, 'sine', 0.22, 720);
    this.tone(f, t + 0.04, 0.22, 'triangle', 0.16);
    this.tone(f * 1.25, t + 0.09, 0.24, 'sine', 0.12);
  }

  /** 乘上升暖气流的风铃声 */
  playUpdraft(): void {
    const t = this.now;
    this.noise(t, 0.4, 'bandpass', 700, 0.08, 1900);
    [783.99, 987.77, 1174.66].forEach((f, i) => this.tone(f, t + i * 0.06, 0.28, 'sine', 0.09));
  }

  /** 快递投递成功音效 */
  playDeliver(): void {
    const t = this.now;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, t + i * 0.07, 0.35, 'triangle', 0.16));
  }

  /** 三星通关胜利号角 */
  playVictory(stars: number): void {
    const t = this.now;
    const notes = stars >= 3 ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, t + i * 0.09, 0.45, 'triangle', 0.16);
      this.tone(f * 0.5, t + i * 0.09, 0.45, 'sine', 0.09);
    });
  }

  dispose(): void {
    if (this.ctx) {
      try {
        this.windSource?.stop();
        this.humOsc?.stop();
      } catch {
        /* 已停止 */
      }
      void this.ctx.close();
    }
    this.ctx = null;
  }
}
