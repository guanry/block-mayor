/* ============================================================
 * 方块市长 BLOCK MAYOR —— photo.js
 * 拍照模式（F 键 / 顶栏 📷）：隐藏全部界面，镜头可以贴近街道、压到接近水平；
 * 可定格时刻（拖动时间轴看日出 / 黄昏 / 夜景）、定格画面（车和行人停下）、滤镜、画幅、暗角、水印、环绕运镜。
 * 拍照 = 下一帧渲染完立刻把 WebGL 画布读进 2D 画布（不需要 preserveDrawingBuffer），
 * 高清模式临时把渲染分辨率提到 2 倍再画一帧；加滤镜 / 暗角 / 水印后存成 PNG 下载。
 * 依赖：World（engine / scene / camera / canvas）、Main（dayProgress / speed / view）、UI、AudioSys
 * ============================================================ */
'use strict';

const PHOTO_FILTERS = [
  { name: TR('原色'), css: '' },
  { name: TR('暖阳'), css: 'sepia(0.2) saturate(1.25) brightness(1.04) contrast(1.05)' },
  { name: TR('清新'), css: 'saturate(1.35) brightness(1.06) contrast(1.02)' },
  { name: TR('胶片'), css: 'contrast(1.12) saturate(0.8) sepia(0.14) brightness(1.03)' },
  { name: TR('冷调'), css: 'saturate(0.92) hue-rotate(10deg) brightness(0.98) contrast(1.08)' },
  { name: TR('黑白'), css: 'grayscale(1) contrast(1.18)' },
];
/* 画幅：ratio = 宽 / 高，0 = 跟屏幕一样 */
const PHOTO_FRAMES = [
  { name: TR('全屏'), ratio: 0 },
  { name: TR('宽银幕'), ratio: 2.35 },
  { name: '16:9', ratio: 16 / 9 },
  { name: TR('方形'), ratio: 1 },
  { name: TR('竖屏'), ratio: 9 / 16 },
];
/* 拍照时放宽的镜头限制：可以贴近、压低到快水平 */
const PHOTO_CAM = { lowerRadius: 1.6, lowerBeta: 0.05, upperBeta: 1.54, minZ: 0.12 };

const Photo = {
  active: false,
  hour: 12,                 // 时间轴（0~24 点）
  timeLock: false,          // 定格时刻：昼夜不再流动
  freeze: false,            // 定格画面：游戏暂停（车、行人、飞机停下）
  filter: 0, frame: 0,
  vignette: true, mark: true, hd: true, orbit: false,
  pending: false, _prev: null, _shotT: 0, els: {},

  /* 昼夜相位 ↔ 钟点：dayProgress 0.25 = 正午 */
  _p2h(p) { return ((p * 24 + 6) % 24 + 24) % 24; },
  _h2p(h) { return (((h - 6) / 24) % 1 + 1) % 1; },

  init() {
    const bar = document.createElement('div');
    bar.id = 'photoBar'; bar.className = 'card';
    bar.innerHTML = TR('\n      <button id="phShoot" class="phMain" title="拍照（空格 / 回车）">📸 拍照</button>\n      <span class="phSep"></span>\n      <span class="phGroup" title="拖动定格时刻（[ ] 键微调）"><span id="phClock" class="num">12:00</span>\n        <input id="phHour" type="range" min="0" max="24" step="0.25" value="12"><button id="phLock" title="定格时刻：昼夜不再流动">🔒 定格时刻</button></span>\n      <button id="phFreeze" title="定格画面：车辆、行人、飞机停下">⏸ 定格画面</button>\n      <span class="phSep"></span>\n      <button id="phFilter" title="滤镜（G）">🎨 <b>原色</b></button>\n      <button id="phFrame" title="画幅（R）">🖼️ <b>全屏</b></button>\n      <button id="phVig" title="暗角">◐ 暗角</button>\n      <button id="phMark" title="右下角水印：城市名、日期、人口">🏷️ 水印</button>\n      <button id="phHd" title="高清：按 2 倍分辨率出图">HD 2×</button>\n      <button id="phOrbit" title="环绕运镜：镜头慢慢绕着当前中心转">🌀 环绕</button>\n      <span class="phSep"></span>\n      <button id="phExit" title="退出拍照模式（Esc / F）">✕ 退出</button>\n      <div id="phHint">右键拖动旋转 · 滚轮缩放可贴近街道 · 方向键平移 · <span class="kbd">Tab</span> 隐藏工具条</div>');
    document.body.appendChild(bar);
    const fr = document.createElement('div');
    fr.id = 'photoFrame';
    fr.innerHTML = '<div id="photoMark"></div>';
    document.body.appendChild(fr);
    const fl = document.createElement('div'); fl.id = 'photoFlash'; document.body.appendChild(fl);
    const sh = document.createElement('a'); sh.id = 'photoShot'; sh.className = 'card'; sh.target = '_blank';
    sh.innerHTML = '<img alt=""><div class="cap"></div>';
    document.body.appendChild(sh);
    const $ = id => document.getElementById(id);
    this.els = { bar, frame: fr, markEl: $('photoMark'), flash: fl, shot: sh, clock: $('phClock'), hourIn: $('phHour'),
      lock: $('phLock'), freeze: $('phFreeze'), filter: $('phFilter'), frameBtn: $('phFrame'), vig: $('phVig'),
      markBtn: $('phMark'), hdBtn: $('phHd'), orbit: $('phOrbit') };
    const click = (id, fn) => $(id).addEventListener('click', () => { fn(); AudioSys.play('click'); this.refresh(); });
    $('phShoot').addEventListener('click', () => this.shoot());
    click('phLock', () => { this.timeLock = !this.timeLock; });
    click('phFreeze', () => this.setFreeze(!this.freeze));
    click('phFilter', () => { this.filter = (this.filter + 1) % PHOTO_FILTERS.length; });
    click('phFrame', () => { this.frame = (this.frame + 1) % PHOTO_FRAMES.length; });
    click('phVig', () => { this.vignette = !this.vignette; });
    click('phMark', () => { this.mark = !this.mark; });
    click('phHd', () => { this.hd = !this.hd; });
    click('phOrbit', () => { this.orbit = !this.orbit; });
    $('phExit').addEventListener('click', () => this.exit());
    this.els.hourIn.addEventListener('input', () => { this.hour = +this.els.hourIn.value; this.timeLock = true; this.refresh(); });
    /* 工具条上的滚轮 / 拖动不要漏到 3D 画布 */
    for (const ev of ['pointerdown', 'wheel']) bar.addEventListener(ev, e => e.stopPropagation());
    const btn = $('btnPhoto');
    if (btn) btn.addEventListener('click', () => { this.toggle(); });
    window.addEventListener('resize', () => { if (this.active) this.refresh(); });
    return this;
  },

  toggle() { if (this.active) this.exit(); else this.enter(); },

  enter() {
    if (this.active || typeof World === 'undefined' || !World.camera) return;
    if (UI.els.modalStart && UI.els.modalStart.style.display !== 'none') return;   // 开局引导时不进
    this.active = true;
    const cam = World.camera;
    this._prev = { view: Main.view, speed: Main.speed, tool: Main.tool,
      lr: cam.lowerRadiusLimit, lb: cam.lowerBetaLimit, ub: cam.upperBetaLimit, minZ: cam.minZ };
    if (Main.view) Main.setView(null);                       // 覆盖视图不适合拍照
    if (Main.tool !== 'inspect') Main.selectTool('inspect');
    for (let i = 0; i < 6 && UI.handleEscape(); i++);         // 收起弹窗 / 面板 / 子菜单
    UI.showTooltip(''); Main.clearOverlay();
    cam.lowerRadiusLimit = PHOTO_CAM.lowerRadius; cam.lowerBetaLimit = PHOTO_CAM.lowerBeta;
    cam.upperBetaLimit = PHOTO_CAM.upperBeta; cam.minZ = PHOTO_CAM.minZ;
    this.hour = Math.round(this._p2h(Main.dayProgress) * 4) / 4;
    this.timeLock = false; this.orbit = false; this.freeze = false;
    document.body.classList.add('photo');
    document.body.classList.remove('photoClean');
    AudioSys.play('click');
    this.refresh();
  },

  exit() {
    if (!this.active) return;
    this.active = false; this.orbit = false; this.timeLock = false;
    const cam = World.camera, p = this._prev || {};
    cam.lowerRadiusLimit = p.lr != null ? p.lr : 7; cam.lowerBetaLimit = p.lb != null ? p.lb : 0.12;
    cam.upperBetaLimit = p.ub != null ? p.ub : 1.42; cam.minZ = p.minZ != null ? p.minZ : 0.5;
    cam.radius = Math.max(cam.radius, cam.lowerRadiusLimit);
    cam.beta = Math.min(Math.max(cam.beta, cam.lowerBetaLimit + 0.02), cam.upperBetaLimit - 0.02);
    if (this.freeze) { this.freeze = false; Main.setSpeed(p.speed || 1); }
    if (p.view) Main.setView(p.view);
    World.canvas.style.filter = '';
    document.body.classList.remove('photo', 'photoClean');
    this.els.shot.classList.remove('show');
    AudioSys.play('click');
  },

  setFreeze(on) {
    if (on === this.freeze) return;
    this.freeze = on;
    if (on) { this._prev.speed = Main.speed || this._prev.speed || 1; Main.setSpeed(0); }
    else Main.setSpeed(this._prev.speed || 1);
  },

  /* 每帧（Main.tick 里，昼夜计算之后、updateDayNight 之前） */
  update(dt) {
    if (!this.active) return;
    if (this.timeLock) Main.dayProgress = this._h2p(this.hour);
    else {
      this.hour = this._p2h(Main.dayProgress);
      this._clockT = (this._clockT || 0) + dt;
      if (this._clockT > 0.25) { this._clockT = 0; this._refreshClock(); }
    }
    if (this.orbit) World.camera.alpha -= dt * 0.12;
    if (this._shotT > 0 && (this._shotT -= dt) <= 0) this.els.shot.classList.remove('show');
  },

  /* 每帧渲染之后：有待拍的照片就在这一帧读画布 */
  afterRender() { if (this.pending) { this.pending = false; this._grab(); } },

  /* 键盘：返回 true 表示已处理（拍照模式里屏蔽工具快捷键；镜头键照常） */
  onKey(e) {
    if (!this.active) return false;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape' || k === 'f') { this.exit(); return true; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) this.shoot(); return true; }
    if (e.key === 'Tab') { e.preventDefault(); document.body.classList.toggle('photoClean'); return true; }
    if (k === '[' || k === ']') { this.hour = ((this.hour + (k === ']' ? 0.5 : -0.5)) % 24 + 24) % 24; this.timeLock = true; this.refresh(); return true; }
    if (k === 'g') { this.filter = (this.filter + 1) % PHOTO_FILTERS.length; this.refresh(); return true; }
    if (k === 'r') { this.frame = (this.frame + 1) % PHOTO_FRAMES.length; this.refresh(); return true; }
    if (k === ',' || k === '.' || e.key === 'Home' || e.key === 'F2' || e.key === 'F3' || e.key.startsWith('Arrow')) return false;
    return true;
  },

  /* 画幅在屏幕上的区域（CSS 像素）：按比例在整屏里居中取最大 */
  _frameRect(W, H) {
    const r = PHOTO_FRAMES[this.frame].ratio;
    if (!r) return { x: 0, y: 0, w: W, h: H };
    let w = W, h = W / r;
    if (h > H) { h = H; w = H * r; }
    return { x: (W - w) / 2, y: (H - h) / 2, w, h };
  },

  _markText() {
    const c = Main.city, name = (UI.els.cityName && UI.els.cityName.textContent) || TR('方块');
    const era = ERAS[cityEra(c.level)], cl = CITY_LEVELS[c.level - 1];
    return [TR('方块市长 · {0}市', name),
      TR('{0}.{1} · {2} · 人口 {3}', c.year, String(c.month || 1).padStart(2, '0'), cl ? cl.name : 'Lv' + c.level, (c.stats.pop || 0).toLocaleString('en-US')),
      TR('{0} {1}时代 · {2}:{3}', era.icon, era.name, String(Math.floor(this.hour)).padStart(2, '0'), String(Math.round(this.hour % 1 * 60) % 60).padStart(2, '0'))];
  },

  _refreshClock() {
    const h = this.hour, s = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round(h % 1 * 60) % 60).padStart(2, '0')}`;
    const icon = h >= 5 && h < 7 ? '🌅' : h >= 7 && h < 17 ? '☀️' : h >= 17 && h < 19.5 ? '🌇' : '🌙';
    this.els.clock.textContent = icon + ' ' + s;
    if (document.activeElement !== this.els.hourIn) this.els.hourIn.value = h;
  },

  refresh() {
    const e = this.els;
    if (!e.bar) return;
    this._refreshClock();
    e.lock.classList.toggle('on', this.timeLock);
    e.freeze.classList.toggle('on', this.freeze);
    e.filter.querySelector('b').textContent = PHOTO_FILTERS[this.filter].name;
    e.frameBtn.querySelector('b').textContent = PHOTO_FRAMES[this.frame].name;
    e.vig.classList.toggle('on', this.vignette);
    e.markBtn.classList.toggle('on', this.mark);
    e.hdBtn.classList.toggle('on', this.hd);
    e.orbit.classList.toggle('on', this.orbit);
    if (!this.active) return;
    World.canvas.style.filter = PHOTO_FILTERS[this.filter].css;
    const R = this._frameRect(window.innerWidth, window.innerHeight), fs = e.frame.style;
    fs.left = R.x + 'px'; fs.top = R.y + 'px'; fs.width = R.w + 'px'; fs.height = R.h + 'px';
    e.frame.classList.toggle('vig', this.vignette);
    e.frame.classList.toggle('masked', !!PHOTO_FRAMES[this.frame].ratio);
    e.markEl.style.display = this.mark ? '' : 'none';
    if (this.mark) {
      const t = this._markText();
      e.markEl.innerHTML = `<b>${t[0]}</b><br>${t[1]}<br>${t[2]}`;
      e.markEl.style.fontSize = Math.max(11, R.h * 0.019) + 'px';
    }
  },

  shoot() {
    if (!this.active || this.pending) return;
    this.refresh();                                            // 水印里的日期 / 时刻取拍照这一刻
    this.pending = true;
  },

  /* 读画布 → 加滤镜 / 暗角 / 水印 → 下载 */
  _grab() {
    const eng = World.engine, cv = World.canvas, old = eng.getHardwareScalingLevel();
    let hd = false;
    try {
      if (this.hd) {
        /* 2 倍分辨率（长边不超过 4096），当帧重画一遍 */
        const k = Math.min(2 / old, 4096 / Math.max(cv.width, cv.height) / old);
        if (k > 1.05) { eng.setHardwareScalingLevel(old / k); eng.resize(); World.scene.render(); hd = true; }
      }
      const W = cv.width, H = cv.height, sx = W / cv.clientWidth, sy = H / cv.clientHeight;
      const R = this._frameRect(cv.clientWidth, cv.clientHeight);
      const out = document.createElement('canvas');
      out.width = Math.round(R.w * sx); out.height = Math.round(R.h * sy);
      const g = out.getContext('2d');
      g.filter = PHOTO_FILTERS[this.filter].css || 'none';
      g.drawImage(cv, R.x * sx, R.y * sy, R.w * sx, R.h * sy, 0, 0, out.width, out.height);
      g.filter = 'none';
      if (hd) { eng.setHardwareScalingLevel(old); eng.resize(); hd = false; }
      const ow = out.width, oh = out.height;
      if (this.vignette) {
        const vg = g.createRadialGradient(ow / 2, oh / 2, Math.min(ow, oh) * 0.35, ow / 2, oh / 2, Math.hypot(ow, oh) / 2);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.42)');
        g.fillStyle = vg; g.fillRect(0, 0, ow, oh);
      }
      if (this.mark) {
        const t = this._markText(), fs = Math.max(12, Math.round(oh * 0.019)), pad = Math.round(fs * 1.1);
        g.textAlign = 'right'; g.textBaseline = 'bottom';
        g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowOffsetX = g.shadowOffsetY = Math.max(1, fs / 12); g.shadowBlur = fs / 4;
        for (let i = 0; i < 3; i++) {
          g.font = `${i === 0 ? '700 ' : ''}${Math.round(fs * (i === 0 ? 1.25 : 1))}px "Microsoft YaHei", "PingFang SC", sans-serif`;
          g.fillStyle = i === 0 ? '#ffffff' : 'rgba(255,255,255,0.86)';
          g.fillText(t[i], ow - pad, oh - pad - (2 - i) * fs * 1.45);
        }
        g.shadowColor = 'transparent';
      }
      const c = Main.city, name = ((UI.els.cityName && UI.els.cityName.textContent) || 'city').replace(/[\\/:*?"<>|\s]/g, '');
      const d = new Date(), stamp = [d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join('');
      const file = TR('方块市长_{0}_{1}-{2}_{3}.png', name, c.year, String(c.month || 1).padStart(2, '0'), stamp);
      out.toBlob(blob => {
        if (!blob) { this._fail(TR('浏览器没能生成图片')); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
        const s = this.els.shot;
        if (s._url) URL.revokeObjectURL(s._url);
        s._url = url; s.href = url;
        s.querySelector('img').src = url;
        s.querySelector('.cap').textContent = TR('已保存 {0}×{1} · {2}', ow, oh, file);
        s.classList.add('show'); this._shotT = 4;
      }, 'image/png');
      /* 闪光 + 快门声 */
      const f = this.els.flash;
      f.style.transition = 'none'; f.style.opacity = '0.85';
      requestAnimationFrame(() => { f.style.transition = 'opacity .45s'; f.style.opacity = '0'; });
      AudioSys.play('shutter');
    } catch (err) {
      console.warn('[photo] 拍照失败', err);
      this._fail(err.message || String(err));
    } finally {
      if (hd) { eng.setHardwareScalingLevel(old); eng.resize(); }
    }
  },

  _fail(msg) {
    const s = this.els.shot;
    s.removeAttribute('href'); s.querySelector('img').removeAttribute('src');
    s.querySelector('.cap').textContent = TR('⚠️ 拍照失败：') + msg;
    s.classList.add('show'); this._shotT = 4;
  },
};
