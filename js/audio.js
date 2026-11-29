/* ============================================================
 * 方块市长 BLOCK MAYOR —— audio.js
 * WebAudio 全合成音效（无音频文件）：建造/推平/月结/警报/成就
 * 首次交互后解锁 AudioContext（浏览器自动播放策略）
 * ============================================================ */
'use strict';

const AudioSys = {
  ctx: null, master: null, muted: false,

  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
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
