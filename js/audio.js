/* ============================================================
 * 方块市长 BLOCK MAYOR —— audio.js
 * WebAudio 全合成音效（无音频文件）：建造/推平/月结/警报/成就
 * 首次交互后解锁 AudioContext（浏览器自动播放策略）
 * ============================================================ */
'use strict';

/* 治愈系和弦进行：C → Am → F → G（每 8 秒一个，32 秒一轮） */
const MUSIC_CHORDS = [
  { root: 130.81, notes: [130.81, 196.00, 261.63, 329.63] },   // C
  { root: 110.00, notes: [110.00, 164.81, 220.00, 261.63] },   // Am
  { root: 87.31,  notes: [87.31, 130.81, 174.61, 220.00] },    // F
  { root: 98.00,  notes: [98.00, 146.83, 196.00, 246.94] },    // G
];
/* 旋律用 C 大调五声音阶，怎么随机都不会难听 */
const MUSIC_SCALE = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50];

const AudioSys = {
  ctx: null, master: null, muted: false,

  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.vol;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },

  vol: 0.5,
  /* 音量 0~1；0 等同静音 */
  setVolume(v) {
    this.vol = Math.max(0, Math.min(1, v));
    this.setMuted(this.vol <= 0);
  },
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.vol;
    if (this._rainGain) this._rainGain.gain.value = m ? 0 : 0.09;
  },

  /* 单音 */
  tone(freq, dur, type, vol, delay, slideTo) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol || 0.2, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },

  /* 噪声 */
  noise(dur, vol, filterHz, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = filterHz || 800;
    const g = this.ctx.createGain();
    g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
  },

  /* 雨声循环（天气切换时开/关） */
  setRain(on) {
    if (!this.ctx) return;
    if (on && !this._rainSrc) {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.55;
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1100;
      const g = this.ctx.createGain();
      g.gain.value = this.muted ? 0 : 0.09;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start();
      this._rainSrc = src; this._rainGain = g;
    } else if (!on && this._rainSrc) {
      try { this._rainSrc.stop(); } catch (e) {}
      this._rainSrc = null; this._rainGain = null;
    }
  },

  /* ============================================================
   * 治愈系环境配乐（程序化生成，无音频文件）
   * 慢和弦垫 + 稀疏五声音阶铃音 + 长混响
   * ============================================================ */
  musicOn: false,
  _musicTimer: null,
  _nextChord: 0,
  _nextNote: 0,
  _chordIdx: 0,

  _impulse(dur, decay) {
    const sr = this.ctx.sampleRate, len = Math.max(1, Math.floor(sr * dur));
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  },

  /* 噪声缓冲：pink = 风，brown = 水 */
  _noiseBuf(dur, type) {
    const sr = this.ctx.sampleRate, len = Math.floor(sr * dur);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (type === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
          b6 = white * 0.115926;
        } else {
          b0 = (b0 + 0.02 * white) / 1.02;
          d[i] = b0 * 3.5;
        }
      }
    }
    return buf;
  },

  /* 环境层：极轻的风 + 远处水声，缓慢起伏 */
  _startAmbience() {
    if (this.ambBus) { this.ambBus.gain.value = 0.45; return; }
    const bus = this.ctx.createGain();
    bus.gain.value = 0.45;
    bus.connect(this.master);
    this.ambBus = bus;

    /* 风：粉红噪声 → 低通，两个慢 LFO 分别摆音量和滤波频率 */
    const wind = this.ctx.createBufferSource();
    wind.buffer = this._noiseBuf(6, 'pink'); wind.loop = true;
    const windLP = this.ctx.createBiquadFilter();
    windLP.type = 'lowpass'; windLP.frequency.value = 520; windLP.Q.value = 0.3;
    const windG = this.ctx.createGain(); windG.gain.value = 0.055;
    const lfoW = this.ctx.createOscillator(); lfoW.frequency.value = 0.06;
    const lfoWA = this.ctx.createGain(); lfoWA.gain.value = 0.026;
    const lfoWF = this.ctx.createGain(); lfoWF.gain.value = 220;
    lfoW.connect(lfoWA); lfoWA.connect(windG.gain);
    lfoW.connect(lfoWF); lfoWF.connect(windLP.frequency);
    wind.connect(windLP); windLP.connect(windG); windG.connect(bus);

    /* 水：棕噪声 → 带通，更慢的起伏 */
    const water = this.ctx.createBufferSource();
    water.buffer = this._noiseBuf(6, 'brown'); water.loop = true;
    const waterBP = this.ctx.createBiquadFilter();
    waterBP.type = 'bandpass'; waterBP.frequency.value = 760; waterBP.Q.value = 0.7;
    const waterG = this.ctx.createGain(); waterG.gain.value = 0.024;
    const lfoR = this.ctx.createOscillator(); lfoR.frequency.value = 0.045;
    const lfoRA = this.ctx.createGain(); lfoRA.gain.value = 0.011;
    lfoR.connect(lfoRA); lfoRA.connect(waterG.gain);
    water.connect(waterBP); waterBP.connect(waterG); waterG.connect(bus);

    wind.start(); lfoW.start(); water.start(); lfoR.start();
    this._ambNodes = [wind, lfoW, water, lfoR];
  },

  _stopAmbience() {
    if (this._ambNodes) {
      for (const n of this._ambNodes) { try { n.stop(); } catch (e) {} }
      this._ambNodes = null;
    }
    if (this.ambBus) { try { this.ambBus.disconnect(); } catch (e) {} this.ambBus = null; }
  },

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    if (!this.musicBus) {
      const bus = this.ctx.createGain();
      bus.gain.value = 0.22;
      /* 柔化整体音色 */
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.4;
      /* 干湿两路：干声贴耳，湿声拉空间 */
      const dry = this.ctx.createGain(); dry.gain.value = 0.55;
      const wet = this.ctx.createGain(); wet.gain.value = 0.5;
      const conv = this.ctx.createConvolver();
      conv.buffer = this._impulse(3.2, 2.6);
      bus.connect(lp);
      lp.connect(dry); dry.connect(this.master);
      lp.connect(conv); conv.connect(wet); wet.connect(this.master);
      this.musicBus = bus;
    } else {
      this.musicBus.gain.value = this.muted ? 0 : 0.22;
    }
    this._startAmbience();
    const now = this.ctx.currentTime;
    this._nextChord = now + 0.2;
    this._nextNote = now + 1.6;
    this._chordIdx = 0;
    this._musicTimer = setInterval(() => this._musicTick(), 400);
    this._musicTick();
  },

  _musicTick() {
    if (!this.ctx || !this.musicOn) return;
    const now = this.ctx.currentTime;
    /* 静音时跳过排程，避免静音期间堆积振荡器 */
    if (this.muted) { this._nextChord = now + 0.6; this._nextNote = now + 1.4; return; }
    while (this._nextChord < now + 2.5) {
      this._scheduleChord(this._nextChord, MUSIC_CHORDS[this._chordIdx % MUSIC_CHORDS.length]);
      this._chordIdx++;
      this._nextChord += 8;
    }
    while (this._nextNote < now + 2.5) {
      if (Math.random() < 0.78) this._scheduleNote(this._nextNote);
      this._nextNote += 2.4 + Math.random() * 2.8;
    }
  },

  /* 和弦垫：每个音双振荡器微失谐，慢起音慢收尾 */
  _scheduleChord(t, ch) {
    const dur = 8.6;
    for (let i = 0; i < ch.notes.length; i++) {
      const f = ch.notes[i];
      for (const det of [-4, 4]) {
        const o = this.ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = f * (1 + det / 1200);
        const g = this.ctx.createGain();
        const peak = 0.055 / (i + 1);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 2.9);
        g.gain.setValueAtTime(peak, t + dur - 2.8);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(this.musicBus);
        o.start(t); o.stop(t + dur + 0.15);
      }
    }
    /* 低音根音 */
    const b = this.ctx.createOscillator();
    b.type = 'sine'; b.frequency.value = ch.root / 2;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.045, t + 3.2);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    b.connect(bg); bg.connect(this.musicBus);
    b.start(t); b.stop(t + dur + 0.15);
  },

  /* 铃音：长衰减，偶尔叠一个高八度泛音 */
  _scheduleNote(t) {
    const f = MUSIC_SCALE[Math.floor(Math.random() * MUSIC_SCALE.length)];
    const mk = (freq, vol, dur) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + dur + 0.1);
    };
    mk(f, 0.04, 2.6);
    if (Math.random() < 0.3) mk(f * 2, 0.014, 1.8);
  },

  play(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'build':      this.tone(520, 0.07, 'square', 0.16); this.tone(340, 0.09, 'square', 0.14, 0.06); this.noise(0.08, 0.12, 900); break;
      case 'zone':       this.noise(0.04, 0.1, 2200); this.tone(760, 0.05, 'triangle', 0.08); break;
      case 'bulldoze':   this.noise(0.28, 0.3, 500); this.tone(140, 0.2, 'sawtooth', 0.12, 0, 60); break;
      case 'cash':       this.tone(660, 0.09, 'sine', 0.16); this.tone(880, 0.12, 'sine', 0.16, 0.08); break;
      case 'debt':       this.tone(300, 0.14, 'sine', 0.16); this.tone(210, 0.18, 'sine', 0.16, 0.12); break;
      case 'error':      this.tone(160, 0.1, 'square', 0.15); this.tone(160, 0.1, 'square', 0.15, 0.13); break;
      case 'click':      this.tone(980, 0.03, 'triangle', 0.1); break;
      case 'shutter':    this.noise(0.05, 0.24, 3200); this.tone(2400, 0.02, 'square', 0.05, 0.07); this.noise(0.07, 0.14, 1400, 0.08); break;
      case 'alarm':      for (let i = 0; i < 3; i++) { this.tone(720, 0.14, 'triangle', 0.14, i * 0.22); this.tone(920, 0.14, 'triangle', 0.14, i * 0.22 + 0.11); } break;
      case 'achievement': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.18, i * 0.11)); break;
      case 'levelup': [523, 659, 784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.2, i * 0.09)); this.noise(0.5, 0.08, 3000, 0.5); break;
      case 'leveldown': [400, 340, 280].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.14, i * 0.12)); break;
      case 'month':      this.noise(0.03, 0.06, 1200); break;
      case 'jet':        this.noise(1.2, 0.14, 900); this.tone(220, 1.0, 'sawtooth', 0.05, 0, 480); break;
      case 'rocket':     this.noise(2.8, 0.3, 320); this.tone(90, 2.4, 'sawtooth', 0.12, 0, 55); this.noise(1.6, 0.12, 1400, 0.4); break;
      case 'zoom':       break;
      default: break;
    }
  },
};
