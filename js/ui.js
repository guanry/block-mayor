/* ============================================================
 * 方块市长 BLOCK MAYOR —— ui.js
 * 中文 HUD：顶栏/告警/目标/分类工具栏/面板/消息中心/小地图/设置
 * ============================================================ */
'use strict';

/* 小地图用到的固定颜色 / 查表（模块级，避免逐格新建数组） */
const MM = {
  GRAY: [90, 94, 100], RED: [255, 59, 48], AMBER: [255, 179, 71], GREEN: [111, 211, 111], OFF: [70, 70, 70],
  LOW: [224, 82, 63], MID: [242, 201, 76], HIGH: [63, 191, 90],
  POW_ROAD: [255, 224, 138], WAT_ROAD: [159, 216, 255], POW_SRC: [255, 213, 74], WAT_SRC: [79, 196, 255],
  POW_OK: [63, 214, 90], WAT_OK: [63, 168, 255], POL_A: [242, 209, 107], POL_B: [122, 63, 26],
  ZKEY: ['', 'R', 'C', 'I'],
};

const UI = {
  els: {},
  toolBtns: {},
  catBtns: [],

  init() {
    const $ = id => document.getElementById(id);
    const ids = ['renderCanvas', 'fps', 'topbar', 'cityName', 'levelBadge', 'lvFill', 'lvText', 'seasonChip', 'dateVal',
      'statMoney', 'statPop', 'statHappy', 'statEmp', 'moneyVal', 'moneySub', 'popVal', 'popSub', 'happyVal', 'happySub', 'empVal', 'empSub',
      'btnView', 'viewName', 'viewMenu', 'btnBudget', 'btnStats', 'btnAch', 'btnMsgs', 'msgDot', 'btnCatalog', 'btnSettings', 'btnHelp', 'btnMute',
      'alerts', 'goals', 'goalsHead', 'goalList', 'toolbar', 'flyout', 'toolCard',
      'minimap', 'minimapTitle', 'minimapLegend', 'tooltip',
      'panelBudget', 'panelStats', 'panelAch', 'panelMsgs', 'msgList', 'achGrid', 'achCount', 'achTotal', 'achBar',
      'modalCatalog', 'catalogGrid', 'btnCatalogClose', 'modalHelp', 'helpKeys', 'btnHelpClose', 'modalSettings', 'btnSettingsClose',
      'taxSlider', 'taxLabel', 'toasts', 'modalStart', 'cityNameInput', 'btnStart', 'btnStep1', 'btnStep2',
      'incR', 'incC', 'incI', 'incT', 'expT', 'netT', 'netDelta', 'bbInc', 'bbExp',
      'spPop', 'spPopV', 'spMoney', 'spMoneyV', 'spHappy', 'spHappyV', 'spNet', 'spNetV', 'sparkNote',
      'lvStat', 'bLv', 'vLv',
      'vEdu', 'vHealth', 'vSafety', 'vLeisure', 'vPol', 'vCong', 'bEdu', 'bHealth', 'bSafety', 'bLeisure', 'bPol', 'bCong',
      'powerT', 'waterT', 'jobsT', 'unempT', 'bldT',
      'btnSaveNow', 'btnLoadSave', 'btnDelSave', 'saveInfo', 'continueBox', 'btnContinue'];
    for (const id of ids) this.els[id] = $(id);
    this.els.canvas = this.els.renderCanvas;
    this.els.spd = [$('spd0'), $('spd1'), $('spd2'), $('spd3')];
    this.mmCtx = this.els.minimap.getContext('2d');
    this.mmImg = this.mmCtx.createImageData(MAP_W, MAP_H);
    this.buildToolbar();
    this.buildViewMenu();
    this.setView(null);
    this.buildAchievements();
    this.buildCatalog();
    this.buildHelpKeys();
    this.bindTop();
    this.bindSettings();
    this.loadSettings();
    return this;
  },

  /* ---------- 建筑图鉴 ---------- */
  /* 等距体素渲染：把 World.previewParts 的部件画进 2D canvas。
     部件坐标以占地中心为原点、y 为中心高度，按 x+z 深度排序后 painter 绘制。 */
  _drawVoxel(canvas, preview, toolId) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const parts = preview.parts;
    if (!parts || !parts.length) return;
    /* 找包围盒（等距投影后的平面范围） */
    let maxY = 0;
    for (const p of parts) maxY = Math.max(maxY, (p.y || 0) + (p.h || 0) / 2);
    const spanX = preview.fw || 1, spanZ = preview.fh || 1;
    /* 等距基向量：x→(+1,+0.5)，z→(-1,+0.5)，y→(0,-1) */
    const iso = (x, y, z) => ({ x: (x - z) * 0.866, y: (x + z) * 0.5 - y });
    /* 计算投影包围盒 */
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    for (const p of parts) {
      const hw = (p.w || 0.1) / 2, hd = (p.d || 0.1) / 2, hh = (p.h || 0.1) / 2;
      const px = p.x || 0, py = p.y || 0, pz = p.z || 0;
      for (const dx of [-hw, hw]) for (const dz of [-hd, hd]) for (const dy of [-hh, hh]) {
        const q = iso(px + dx, py + dy, pz + dz);
        if (q.x < bx0) bx0 = q.x; if (q.x > bx1) bx1 = q.x;
        if (q.y < by0) by0 = q.y; if (q.y > by1) by1 = q.y;
      }
    }
    const pad = 8;
    const bw = bx1 - bx0 || 1, bh = by1 - by0 || 1;
    const scale = Math.min((W - pad * 2) / bw, (H - pad * 2) / bh);
    const ox = W / 2 - (bx0 + bx1) / 2 * scale;
    const oy = H / 2 - (by0 + by1) / 2 * scale;
    const P = (x, y, z) => { const q = iso(x, y, z); return [ox + q.x * scale, oy + q.y * scale]; };
    /* 颜色明暗 */
    const shade = (hex, f) => {
      const m = /^#([0-9a-f]{6})$/i.exec(hex || '#888888');
      if (!m) return hex;
      const v = parseInt(m[1], 16);
      const r = Math.min(255, Math.round(((v >> 16) & 255) * f));
      const g = Math.min(255, Math.round(((v >> 8) & 255) * f));
      const b = Math.min(255, Math.round((v & 255) * f));
      return `rgb(${r},${g},${b})`;
    };
    /* 按深度排序（远 → 近）：x+z 小者先画；再按 y 低者先画 */
    const sorted = parts.slice().sort((a, b) => ((a.x || 0) + (a.z || 0) + (a.y || 0) * 0.01) - ((b.x || 0) + (b.z || 0) + (b.y || 0) * 0.01));
    const face = (pts, fill) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    };
    for (const p of sorted) {
      const hw = (p.w || 0.1) / 2, hd = (p.d || 0.1) / 2, hh = (p.h || 0.1) / 2;
      const px = p.x || 0, py = p.y || 0, pz = p.z || 0;
      const x0 = px - hw, x1 = px + hw, y0 = py - hh, y1 = py + hh, z0 = pz - hd, z1 = pz + hd;
      const col = p.c || '#888888';
      const bright = p.glass ? 1.25 : p.neon ? 1.3 : p.win ? 1.15 : 1;
      /* 右侧面 (x+)：暗；左侧面 (z+)：中；顶面：亮 */
      face([P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)], shade(col, 0.62 * bright));
      face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], shade(col, 0.82 * bright));
      face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], shade(col, 1.06 * bright));
      if (p.win || p.glass || p.neon) {
        /* 正面板上的高光窗格 */
        ctx.globalAlpha = p.glass ? 0.5 : 0.35;
        face([P(x0 + hw * 0.3, y0 + hh * 0.4, z1 + 0.001), P(x1 - hw * 0.3, y0 + hh * 0.4, z1 + 0.001),
              P(x1 - hw * 0.3, y1 - hh * 0.3, z1 + 0.001), P(x0 + hw * 0.3, y1 - hh * 0.3, z1 + 0.001)],
             p.neon ? '#fff8c0' : p.glass ? '#dff4ff' : '#bfe4ff');
        ctx.globalAlpha = 1;
      }
    }
    /* 地面投影阴影线 */
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1;
    const g = (x, z) => P(x, 0, z);
    ctx.beginPath();
    const hw = spanX / 2, hd = spanZ / 2;
    let q = g(-hw, -hd); ctx.moveTo(q[0], q[1]);
    q = g(hw, -hd); ctx.lineTo(q[0], q[1]);
    q = g(hw, hd); ctx.lineTo(q[0], q[1]);
    q = g(-hw, hd); ctx.lineTo(q[0], q[1]);
    ctx.closePath(); ctx.stroke();
  },

  buildCatalog() {
    const grid = this.els.catalogGrid;
    grid.innerHTML = '';
    for (const g of TOOL_GROUPS) {
      const head = document.createElement('div');
      head.className = 'catGroup'; head.textContent = g.name;
      grid.appendChild(head);
      for (const id of g.ids) {
        const T = TOOLS[id];
        const card = document.createElement('div');
        card.className = 'catCard';
        card.dataset.id = id;
        const locked = T.levelReq && T.levelReq > 1;
        if (locked) card.classList.add('locked');
        const cv = document.createElement('canvas');
        cv.width = 200; cv.height = 150;
        card.appendChild(cv);
        const nm = document.createElement('div');
        nm.className = 'catName'; nm.textContent = T.name; card.appendChild(nm);
        const cs = document.createElement('div');
        cs.className = 'catCost';
        cs.textContent = T.shape === 'inspect' ? TR('免费') : `¥${T.cost}${T.shape === 'building' ? '' : TR('/格')}`;
        card.appendChild(cs);
        const sz = document.createElement('div');
        sz.className = 'catSize';
        let sizeTxt = '';
        if (T.footprint && T.footprint.length > 1) {
          const fb = footBounds(T.footprint);
          sizeTxt = TR('占地 {0}×{1}', fb.w, fb.h);
        } else if (T.shape === 'zone' || T.shape === 'road') sizeTxt = TR('按格拖画');
        else if (T.shape !== 'inspect') sizeTxt = TR('占地 1×1');
        sz.textContent = sizeTxt; card.appendChild(sz);
        card.title = T.desc || '';
        if (locked) {
          const lk = document.createElement('div');
          lk.className = 'catLock'; lk.textContent = `🔒Lv${T.levelReq}`; card.appendChild(lk);
        }
        card.addEventListener('click', () => {
          if (locked && Main.city.level < T.levelReq) {
            UI.toast('🔒', TR('{0} 需城市 Lv{1} 解锁', T.name, T.levelReq), 'bad'); return;
          }
          Main.selectTool(id);
          AudioSys.play('click');
          this.els.modalCatalog.style.display = 'none';
        });
        grid.appendChild(card);
        /* 渲染缩略图（等距体素；工具型用大图标） */
        const voxDone = World.voxThumb(cv, id);   // 有体素模型的建筑（学校）画体素贴图
        const preview = voxDone ? null : World.previewParts(id);
        if (voxDone) { /* 已画好 */ }
        else if (preview && preview.parts && preview.parts.length) {
          this._drawVoxel(cv, preview, id);
        } else {
          ctxText(cv, T.icon || '▪');
        }
      }
    }
    function ctxText(canvas, ch) {
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.font = '64px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(ch, canvas.width / 2, canvas.height / 2);
    }
    this.catalogReady = true;
  },

  toggleCatalog() {
    const m = this.els.modalCatalog;
    m.style.display = m.style.display === 'none' ? 'flex' : 'none';
    if (m.style.display === 'flex') {
      /* 刷新锁定状态与当前工具高亮 */
      for (const card of this.els.catalogGrid.querySelectorAll('.catCard')) {
        const T = TOOLS[card.dataset.id];
        const locked = T.levelReq && T.levelReq > 1 && Main.city.level < T.levelReq;
        card.classList.toggle('locked', !!locked);
        card.classList.toggle('active', Main.tool === card.dataset.id);
      }
    }
  },

  /* ============================================================
   * 覆盖视图
   * ============================================================ */
  VIEWS: [
    { id: null,        name: TR('常规'),     icon: '🗺️' },
    { id: 'traffic',   name: TR('交通拥堵'), icon: '🚗' },
    { id: 'power',     name: TR('电力覆盖'), icon: '⚡' },
    { id: 'water',     name: TR('供水覆盖'), icon: '💧' },
    { id: 'value',     name: TR('地价'),     icon: '💎' },
    { id: 'pollution', name: TR('污染'),     icon: '🏭' },
  ],
  view: null,

  buildViewMenu() {
    const m = this.els.viewMenu;
    m.innerHTML = '';
    for (const v of this.VIEWS) {
      const b = document.createElement('button');
      b.dataset.v = v.id || '';
      b.textContent = `${v.icon} ${v.name}`;
      b.addEventListener('click', () => {
        AudioSys.play('click');
        Main.setView(v.id);
        m.classList.remove('show');
      });
      m.appendChild(b);
    }
  },

  setView(id) {
    this.view = id || null;
    const v = this.VIEWS.find(x => x.id === this.view) || this.VIEWS[0];
    this.els.viewName.textContent = v.name;
    this.els.btnView.classList.toggle('active', !!this.view);
    for (const b of this.els.viewMenu.children) b.classList.toggle('on', (b.dataset.v || null) === this.view);
    this.els.minimapTitle.textContent = TR('城市地图 · ') + v.name;
    const L = {
      null: [['#3faf49', TR('住宅')], ['#3f8fd9', TR('商业')], ['#c9a52f', TR('工业')], ['#8b8f95', TR('道路')]],
      traffic: [['#6fd36f', TR('畅通')], ['#ffb347', TR('缓行')], ['#ff3524', TR('拥堵')]],
      power: [['#3fd65a', TR('有电')], ['#ff3b30', TR('停电')], ['#ffd54a', TR('电厂')]],
      water: [['#3fa8ff', TR('有水')], ['#ff3b30', TR('停水')], ['#4fc4ff', TR('水厂')]],
      value: [['#e0523f', TR('低')], ['#f2c94c', TR('中')], ['#3fbf5a', TR('高')]],
      pollution: [['#f2d16b', TR('轻')], ['#7a3f1a', TR('重')]],
    }[this.view];
    this.els.minimapLegend.innerHTML = L.map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('');
  },

  cycleView() {
    const i = this.VIEWS.findIndex(x => x.id === this.view);
    Main.setView(this.VIEWS[(i + 1) % this.VIEWS.length].id);
  },

  /* ============================================================
   * 布局：顶栏高度随缩放/换行变化，告警与面板跟随其底边
   * ============================================================ */
  layout() {
    const tb = this.els.topbar.getBoundingClientRect();
    const top = tb.bottom + 6;
    this.els.alerts.style.top = top + 'px';
    const ah = this.els.alerts.offsetHeight;
    const pTop = top + (ah ? ah + 6 : 0);
    for (const p of this.panels()) p.style.top = pTop + 'px';
    const vb = this.els.btnView.getBoundingClientRect();
    this.els.viewMenu.style.top = (vb.bottom + 4) + 'px';
    this.els.viewMenu.style.left = vb.left + 'px';
    /* 工具卡与子菜单跟随底栏高度 */
    const bar = this.els.toolbar.getBoundingClientRect();
    const fh = this.els.flyout.offsetHeight;
    this.els.flyout.style.bottom = (window.innerHeight - bar.top + 6) + 'px';
    this.els.toolCard.style.bottom = (window.innerHeight - bar.top + 6 + (fh ? fh + 6 : 0)) + 'px';
  },

  /* ============================================================
   * 设置（localStorage 持久化）
   * ============================================================ */
  settings: { scale: 1, vol: 0.5, debug: 0, shadow: 2048, dayLen: 60, voxel: 2, night: 1 },
  loadSettings() {
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem('blockmayor.settings') || '{}')); } catch (e) {}
    if (!(+this.settings.voxel >= 1)) this.settings.voxel = 1;   // BUILD 3.14 起没有"关"（旧方块公共建筑已删除）
    this.applySettings();
  },
  saveSettings() {
    try { localStorage.setItem('blockmayor.settings', JSON.stringify(this.settings)); } catch (e) {}
  },
  applySettings() {
    const s = this.settings;
    document.documentElement.style.setProperty('--ui', s.scale);
    document.body.classList.toggle('debug', !!s.debug);
    if (AudioSys.setVolume) AudioSys.setVolume(s.vol);
    if (typeof World !== 'undefined' && World.scene && World._shadowSize !== s.shadow) World.setShadowQuality(s.shadow);
    if (typeof World !== 'undefined' && World.scene && World.setVoxMode) World.setVoxMode(s.voxel);
    const mark = (id, v) => { for (const b of document.querySelectorAll(`#${id} button`)) b.classList.toggle('on', +b.dataset.v === +v); };
    mark('optScale', s.scale); mark('optVol', s.vol); mark('optShadow', s.shadow); mark('optVoxel', s.voxel); mark('optDay', s.dayLen); mark('optDebug', s.debug ? 1 : 0); mark('optNight', s.night);
    if (this.els.btnMute) this.els.btnMute.textContent = s.vol > 0 ? '🔊' : '🔇';
    requestAnimationFrame(() => this.layout());
  },
  bindSettings() {
    const set = (id, key) => {
      for (const b of document.querySelectorAll(`#${id} button`)) {
        b.addEventListener('click', () => {
          AudioSys.init();
          this.settings[key] = +b.dataset.v;
          this.applySettings(); this.saveSettings();
          AudioSys.play('click');
        });
      }
    };
    set('optScale', 'scale'); set('optVol', 'vol'); set('optShadow', 'shadow'); set('optVoxel', 'voxel'); set('optDay', 'dayLen'); set('optDebug', 'debug'); set('optNight', 'night');
  },
  toggleDebug() { this.settings.debug = this.settings.debug ? 0 : 1; this.applySettings(); this.saveSettings(); },

  /* ============================================================
   * 底部工具栏：分类按钮 → 向上弹出子菜单 → 工具卡
   * ============================================================ */
  curCat: -1,
  _hoverTool: null,

  buildToolbar() {
    const bar = this.els.toolbar;
    bar.innerHTML = '';
    const cats = document.createElement('div');
    cats.id = 'catBtns';
    TOOL_GROUPS.forEach((g, i) => {
      const b = document.createElement('button');
      b.className = 'catBtn';
      const single = g.ids.length === 1;
      const key = single ? TOOLS[g.ids[0]].key.toUpperCase() : '';
      b.innerHTML = `<span class="ci">${g.icon}</span><span>${g.name}</span>${key ? `<span class="ck">${key}</span>` : ''}`;
      b.title = single ? TOOLS[g.ids[0]].name : g.ids.map(id => TOOLS[id].name).join(' / ');
      b.addEventListener('click', () => {
        AudioSys.play('click');
        if (single) { this.openCat(-1); Main.selectTool(g.ids[0]); return; }
        this.openCat(this.curCat === i ? -1 : i);
      });
      this.catBtns.push(b);
      cats.appendChild(b);
    });
    bar.appendChild(cats);
    /* RCI 需求条（双向，中线为 0） */
    const rci = document.createElement('div');
    rci.id = 'rciBox';
    rci.title = TR('分区需求：中线右侧为需求、左侧为过剩');
    rci.innerHTML = TR('\n      <div class="rci"><span class="r">宅</span><div class="bar slot"><div class="fill" id="rciR" style="background:var(--green)"></div></div></div>\n      <div class="rci"><span class="c">商</span><div class="bar slot"><div class="fill" id="rciC" style="background:var(--blue)"></div></div></div>\n      <div class="rci"><span class="i">工</span><div class="bar slot"><div class="fill" id="rciI" style="background:var(--gold)"></div></div></div>');
    bar.appendChild(rci);
    this.els.rciBox = rci;
    this.els.rciR = document.getElementById('rciR');
    this.els.rciC = document.getElementById('rciC');
    this.els.rciI = document.getElementById('rciI');
  },

  catOf(id) { return TOOL_GROUPS.findIndex(g => g.ids.includes(id)); },

  openCat(i) {
    this.curCat = i;
    const fly = this.els.flyout;
    fly.innerHTML = '';
    this.toolBtns = {};
    this.catBtns.forEach((b, k) => b.classList.toggle('on', k === i || (i < 0 && k === this.catOf(Main.tool))));
    if (i < 0 || !TOOL_GROUPS[i] || TOOL_GROUPS[i].ids.length < 2) { this.renderToolCard(); this.layout(); return; }
    for (const id of TOOL_GROUPS[i].ids) {
      const T = TOOLS[id];
      const b = document.createElement('button');
      b.className = 'toolBtn';
      b.innerHTML = `<span class="key">${T.key.toUpperCase()}</span><span class="icon">${T.icon || '▪'}</span><span class="tname">${T.name}</span><span class="price num"></span>`;
      b.setAttribute('aria-label', T.name);
      b.addEventListener('click', () => Main.selectTool(id));
      b.addEventListener('mouseenter', () => { this._hoverTool = id; this.renderToolCard(); });
      b.addEventListener('mouseleave', () => { this._hoverTool = null; this.renderToolCard(); });
      this.toolBtns[id] = b;
      fly.appendChild(b);
    }
    this.refreshToolStates(Main.city);
    this.renderToolCard();
    this.layout();
  },

  /* 价格/锁定/买不起 状态（低频刷新） */
  refreshToolStates(city) {
    if (!city) return;
    for (const id in this.toolBtns) {
      const T = TOOLS[id], b = this.toolBtns[id];
      const locked = !!(T.levelReq && city.level < T.levelReq);
      const poor = !locked && T.cost > 0 && city.money < T.cost;
      b.classList.toggle('locked', locked);
      b.classList.toggle('poor', poor);
      b.classList.toggle('active', Main.tool === id);
      const pr = b.querySelector('.price');
      this._setText(pr, locked ? `🔒Lv${T.levelReq}` : T.shape === 'inspect' ? TR('免费') : `¥${T.cost.toLocaleString('en-US')}${T.shape === 'building' ? '' : TR('/格')}`);
      pr.classList.toggle('no', poor);
    }
  },

  /* 工具卡：悬停的工具优先，否则显示当前工具 */
  renderToolCard(paint) {
    const card = this.els.toolCard;
    /* 只在鼠标悬停子菜单按钮、或拖画计费时显示，选完工具后收起，不挡地图 */
    const id = this._hoverTool || (paint && paint.n ? Main.tool : null);
    const T = id && TOOLS[id];
    if (!T) { card.classList.remove('show'); return; }
    const city = Main.city;
    const unit = T.shape === 'building' ? '' : TR('/格');
    const poor = city && T.cost > city.money;
    let lock = '';
    if (T.levelReq && city && city.level < T.levelReq) {
      const need = CITY_LEVELS[T.levelReq - 1];
      const gap = Math.max(0, need.pop - city.stats.pop);
      lock = TR('<div class="tc-lock">🔒 Lv{0}【{1}】解锁 · 还差 {2} 人口</div>', T.levelReq, need.name, gap.toLocaleString('en-US'));
    }
    let size = '';
    if (T.footprint && T.footprint.length > 1) {
      const fb = footBounds(T.footprint);
      size = TR('占地 {0}×{1}', fb.w, fb.h);
    } else if (T.shape === 'zone' || T.shape === 'road' || T.shape === 'bulldoze') size = TR('按住拖画');
    const costLine = paint && paint.n
      ? TR('已画 {0} 格 · ¥{1}', paint.n, paint.total.toLocaleString('en-US'))
      : `¥${T.cost.toLocaleString('en-US')}${unit}${poor ? TR(' · 还差 ¥{0}', (T.cost - Math.floor(city.money)).toLocaleString('en-US')) : ''}`;
    card.innerHTML = TR('\n      <div class="tc-head"><span class="tc-name sh">{0} {1}</span><span class="num" style="color:var(--text-mute)">快捷键 {2}</span></div>\n      {3}\n      {4}\n      {5}\n      {6}\n      <div>{7}</div>', T.icon || '', T.name, T.key.toUpperCase(), T.shape === 'inspect' ? '' : TR('<div class="tc-row"><span>建造</span><span class="num tc-cost" style="color:{0}">{1}</span></div>', poor ? 'var(--red)' : 'var(--gold)', costLine), T.upkeep ? TR('<div class="tc-row"><span>维护</span><span class="num">¥{0}/月</span></div>', T.upkeep) : '', size ? TR('<div class="tc-row"><span>尺寸</span><span>{0}</span></div>', size) : '', lock, T.desc || '');
    card.classList.add('show');
    this.layout();
  },

  /* 选中工具（点子菜单、快捷键都会走这里）：收起子菜单与工具卡，分类按钮保持高亮当前工具所在类 */
  selectToolBtn(id) {
    this._hoverTool = null;
    this.openCat(-1);
  },

  /* 拖画费用实时显示（n=0 恢复单价） */
  /* 拖画计费：卡片已显示时只改费用文字（不重建 DOM、不触发布局），每画一格都会调用 */
  updatePaintCost(n, total) {
    const card = this.els.toolCard;
    const el = n && card.classList.contains('show') && card.querySelector('.tc-cost');
    if (el) { el.textContent = TR('已画 {0} 格 · ¥{1}', n, total.toLocaleString('en-US')); return; }
    this.renderToolCard(n ? { n, total } : null);
  },

  /* ============================================================
   * 顶栏按钮与弹窗
   * ============================================================ */
  panels() { return [this.els.panelBudget, this.els.panelStats, this.els.panelAch, this.els.panelMsgs]; },

  bindTop() {
    const e = this.els;
    e.spd.forEach((b, i) => b.addEventListener('click', () => { AudioSys.play('click'); Main.setSpeed(i); }));
    e.btnView.addEventListener('click', ev => { ev.stopPropagation(); AudioSys.play('click'); this.layout(); e.viewMenu.classList.toggle('show'); });
    document.addEventListener('pointerdown', ev => {
      if (!e.viewMenu.contains(ev.target) && !e.btnView.contains(ev.target)) e.viewMenu.classList.remove('show');
      /* 子菜单打开时点到底栏和子菜单以外的地方（如地图）就收起 */
      if (this.curCat >= 0 && !e.toolbar.contains(ev.target) && !e.flyout.contains(ev.target)) { this._hoverTool = null; this.openCat(-1); }
    });
    const open = (p, fn) => () => { AudioSys.play('click'); this.togglePanel(p); if (fn) fn(); };
    e.btnBudget.addEventListener('click', open(e.panelBudget, () => this.refreshBudget()));
    e.btnStats.addEventListener('click', open(e.panelStats, () => this.refreshStats()));
    e.btnAch.addEventListener('click', open(e.panelAch, () => this.refreshAchievements()));
    e.btnMsgs.addEventListener('click', open(e.panelMsgs, () => this.renderMsgs(true)));
    e.statMoney.addEventListener('click', () => { this.openPanel(e.panelBudget); this.refreshBudget(); });
    for (const s of [e.statPop, e.statHappy, e.statEmp]) s.addEventListener('click', () => { this.openPanel(e.panelStats); this.refreshStats(); });
    e.btnCatalog.addEventListener('click', () => { AudioSys.play('click'); this.toggleCatalog(); });
    e.btnCatalogClose.addEventListener('click', () => { AudioSys.play('click'); e.modalCatalog.style.display = 'none'; });
    e.btnHelp.addEventListener('click', () => { AudioSys.play('click'); e.modalHelp.style.display = 'flex'; });
    e.btnHelpClose.addEventListener('click', () => e.modalHelp.style.display = 'none');
    e.btnSettings.addEventListener('click', () => { AudioSys.play('click'); e.modalSettings.style.display = 'flex'; });
    e.btnSettingsClose.addEventListener('click', () => e.modalSettings.style.display = 'none');
    /* 点击弹窗遮罩关闭（开局弹窗除外） */
    for (const m of [e.modalHelp, e.modalSettings, e.modalCatalog]) {
      m.addEventListener('pointerdown', ev => { if (ev.target === m) m.style.display = 'none'; });
    }
    e.btnMute.addEventListener('click', () => {
      AudioSys.init();
      if (this.settings.vol > 0) { this._lastVol = this.settings.vol; this.settings.vol = 0; }
      else this.settings.vol = this._lastVol || 0.5;
      this.applySettings(); this.saveSettings();
    });
    e.goalsHead.addEventListener('click', () => e.goals.classList.toggle('min'));
    /* 存档 */
    e.btnSaveNow.addEventListener('click', () => {
      AudioSys.play('click');
      if (!Main.started) { this.toast('💾', TR('先就职开市才能保存'), 'bad'); return; }
      Main.save(false);
    });
    e.btnLoadSave.addEventListener('click', () => {
      AudioSys.play('click');
      if (Main.started && !window.confirm(TR('读取存档会丢失当前未保存的进度，确定吗？'))) return;
      Main.loadSave();
    });
    e.btnDelSave.addEventListener('click', () => {
      AudioSys.play('click');
      if (!Main.saveMeta()) { this.toast('🗑️', TR('还没有存档')); return; }
      if (window.confirm(TR('确定删除存档吗？此操作不能撤销。'))) Main.deleteSave();
    });
    e.btnContinue.addEventListener('click', () => { AudioSys.play('click'); Main.loadSave(); });
    e.taxSlider.addEventListener('input', () => {
      Main.city.taxRate = +e.taxSlider.value;
      e.taxLabel.textContent = e.taxSlider.value;
      this.refreshBudget();
    });
    /* 开局三步引导 */
    const goStep = n => {
      document.querySelectorAll('#modalStart .step').forEach(s => { s.style.display = (+s.dataset.step === n) ? 'block' : 'none'; });
      document.querySelectorAll('#modalStart .stepDots i').forEach((d, i) => d.classList.toggle('on', i === n - 1));
      if (n === 1) e.cityNameInput.focus();
    };
    e.btnStep1.addEventListener('click', () => { AudioSys.play('click'); goStep(2); });
    e.btnStep2.addEventListener('click', () => { AudioSys.play('click'); goStep(3); });
    goStep(1);
    e.btnStart.addEventListener('click', () => this.startGame());
    e.cityNameInput.addEventListener('keydown', ev => { if (ev.key === 'Enter') this.startGame(); });
    document.querySelectorAll('.panelClose').forEach(b => {
      b.addEventListener('click', () => {
        const p = document.getElementById(b.dataset.panel);
        if (p) p.classList.remove('show');
        AudioSys.play('click');
      });
    });
    window.addEventListener('resize', () => this.layout());
  },

  buildHelpKeys() {
    const box = this.els.helpKeys;
    box.innerHTML = '';
    for (const g of TOOL_GROUPS) for (const id of g.ids) {
      const T = TOOLS[id];
      box.insertAdjacentHTML('beforeend', `<span class="kbd">${T.key.toUpperCase()}</span><span>${T.icon || ''} ${T.name}${T.levelReq ? ` <span style="color:var(--text-mute)">Lv${T.levelReq}</span>` : ''}</span>`);
    }
  },

  /* Esc：弹窗 → 下拉 → 面板，全部关着时返回 false（由 Main 退回浏览工具） */
  handleEscape() {
    const e = this.els;
    for (const m of [e.modalCatalog, e.modalHelp, e.modalSettings]) {
      if (m.style.display === 'flex') { m.style.display = 'none'; return true; }
    }
    if (e.viewMenu.classList.contains('show')) { e.viewMenu.classList.remove('show'); return true; }
    if (this.panels().some(p => p.classList.contains('show'))) { this.closePanels(); return true; }
    if (this.curCat >= 0) { this.openCat(-1); return true; }
    return false;
  },

  /* 存档信息：设置弹窗说明行 + 开局弹窗"继续"按钮 */
  refreshSaveInfo() {
    const m = Main.saveMeta();
    const e = this.els;
    if (!m) {
      e.saveInfo.textContent = TR('还没有存档');
      e.continueBox.style.display = 'none';
      return;
    }
    const when = new Date(m.savedAt);
    const ts = `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    const desc = TR('{0} · {1} · Lv{2} · 人口 {3}', m.name, m.date, m.level, (m.pop || 0).toLocaleString('en-US'));
    e.saveInfo.textContent = TR('当前存档：{0}（{1} 保存）', desc, ts);
    e.btnContinue.textContent = TR('继续：{0}', desc);
    e.continueBox.style.display = Main.started ? 'none' : 'block';
  },

  /* 读档后恢复趋势与消息（"较上月"基准取最近两次月结） */
  restore(ui) {
    this.history = Array.isArray(ui.history) ? ui.history.slice(-24) : [];
    this.log = Array.isArray(ui.log) ? ui.log.slice(0, 50) : [];
    const h = this.history;
    const snap = x => x && { pop: x.pop, happy: x.happy, emp: this._curSnap ? this._curSnap.emp : 100 };
    if (h.length) this._curSnap = { pop: h[h.length - 1].pop, happy: h[h.length - 1].happy, emp: Math.round((Main.city.stats.employment ?? 1) * 100) };
    if (h.length >= 2) this._monthSnap = Object.assign(snap(h[h.length - 2]), { emp: this._curSnap.emp });
    this.unread = 0;
    this.renderMsgs(false);
  },

  startGame() {
    AudioSys.init();
    if (AudioSys.setVolume) AudioSys.setVolume(this.settings.vol);
    AudioSys.startMusic();
    const name = (this.els.cityNameInput.value || '').trim() || TR('新城');
    this.els.cityName.textContent = name;
    this.els.modalStart.style.display = 'none';
    Main.start();
    this.refreshSaveInfo();
    this.layout();
  },

  togglePanel(p) {
    for (const q of this.panels()) q.classList.toggle('show', q === p && !q.classList.contains('show'));
    this.layout();
  },
  openPanel(p) {
    AudioSys.play('click');
    for (const q of this.panels()) q.classList.toggle('show', q === p);
    this.layout();
  },
  closePanels() { for (const q of this.panels()) q.classList.remove('show'); },

  /* ============================================================
   * HUD 刷新（0.25s 一次）
   * ============================================================ */
  _fmtSigned(v, money) {
    const s = (money ? '¥' : '') + Math.abs(Math.round(v)).toLocaleString('en-US');
    return (v > 0 ? '+' : v < 0 ? '−' : '±') + s;
  },
  _setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; },
  _setClass(el, cls) { if (el && el.className !== cls) el.className = cls; },

  refreshHUD(city) {
    const e = this.els;
    const cd = CITY_LEVELS[city.level - 1], nx = CITY_LEVELS[city.level] || null;
    this._setText(e.levelBadge, `${LEVEL_ICONS[city.level - 1]} Lv${city.level} ${cd.name}`);
    this._setClass(e.levelBadge, 'lv' + city.level);
    const pop = city.stats.pop || 0;
    const f = nx ? clamp((pop - cd.pop) / Math.max(1, nx.pop - cd.pop), 0, 1) : 1;
    e.lvFill.style.width = (f * 100) + '%';
    this._setText(e.lvText, nx ? `${pop.toLocaleString('en-US')}/${nx.pop.toLocaleString('en-US')}` : 'MAX');
    this._setText(e.dateVal, `${city.year}.${String(city.month || 1).padStart(2, '0')}`);
    const sd = SEASONS[city.season], wi = WEATHER_INFO[city.weather.type] || WEATHER_INFO.clear;
    this._setText(e.seasonChip, `${sd.icon}${sd.name} ${wi.icon}${wi.name}`);

    const money = Math.floor(city.money);
    this._setText(e.moneyVal, '¥' + money.toLocaleString('en-US'));
    e.moneyVal.classList.toggle('bad', money < 0);
    const snap = this._monthSnap;
    if (snap) {
      const net = Math.round(city.lastNet || 0);
      this._setText(e.moneySub, TR('本月 ') + this._fmtSigned(net, true));
      this._setClass(e.moneySub, 'sub num ' + (net >= 0 ? 'up' : 'dn'));
    }
    this._setText(e.popVal, pop.toLocaleString('en-US'));
    const hp = Math.round(city.happiness);
    this._setText(e.happyVal, String(hp));
    this._setClass(e.happyVal, 'val num ' + (hp >= 70 ? 'up' : hp >= 45 ? 'warn' : 'dn'));
    const emp = Math.round((city.stats.employment ?? 1) * 100), noWork = !(city.stats.workforce > 0);
    /* 还没有劳动人口时就业率没有意义：显示 —，不显示 100% */
    this._setText(e.empVal, noWork ? '—' : emp + '%');
    this._setClass(e.empVal, 'val num ' + (noWork ? '' : emp >= 85 ? 'up' : emp >= 60 ? 'warn' : 'dn'));
    /* 较上月：▲▼ 符号 + 颜色（色弱也能分辨） */
    const delta = (el, d, unit) => {
      if (!snap) return;
      this._setText(el, d === 0 ? TR('持平') : (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toLocaleString('en-US') + (unit || ''));
      this._setClass(el, 'sub num ' + (d > 0 ? 'up' : d < 0 ? 'dn' : ''));
    };
    if (snap) {
      delta(e.popSub, pop - snap.pop);
      delta(e.happySub, hp - snap.happy);
      if (noWork) { this._setText(e.empSub, '—'); this._setClass(e.empSub, 'sub num'); }
      else delta(e.empSub, emp - snap.emp, '%');
    }
    e.statMoney.classList.toggle('alert', money < 0);
    this.refreshToolStates(city);
    /* 告警与目标 1s 一次 */
    const now = performance.now();
    if (!this._alertT || now - this._alertT > 1000) {
      this._alertT = now;
      this.refreshAlerts(city);
      this.refreshGoals(city);
    }
  },

  /* 近 12 个月月报（预算面板底部；旧存档没有收支记录的月份显示 —） */
  _renderMonthTable() {
    const box = document.getElementById('monthTable');
    if (!box) return;
    const H = this.history.slice(-12).reverse();
    if (!H.length) { box.innerHTML = `<div class="hpNote">${TR('月结后开始记录')}</div>`; return; }
    const f = v => v == null ? '—' : Math.round(v).toLocaleString('en-US');
    const sg = v => v == null ? '—' : this._fmtSigned(Math.round(v), true);
    box.innerHTML = `<table><tr><th>${TR('月份')}</th><th>${TR('收入')}</th><th>${TR('支出')}</th><th>${TR('结余')}</th><th>${TR('人口')}</th></tr>`
      + H.map(h => `<tr><td>${h.date || '—'}</td><td class="num">${f(h.income)}</td><td class="num">${f(h.expense)}</td>`
        + `<td class="num" style="color:${(h.net || 0) >= 0 ? 'var(--green)' : 'var(--red)'}">${sg(h.net)}</td><td class="num">${f(h.pop)}</td></tr>`).join('')
      + '</table>';
  },

  /* 幸福度构成：目标 = 基础 50 + 各项加减；当前值每月向目标靠近 28% */
  _renderHappyParts(c) {
    const box = document.getElementById('happyParts');
    if (!box) return;
    const P = c.happyParts;
    if (!P) { box.innerHTML = `<div class="hpNote">${TR('第一次月结后显示')}</div>`; return; }
    const NAMES = {
      base: TR('基础'), edu: TR('教育覆盖'), health: TR('医疗覆盖'), safety: TR('治安覆盖'), leisure: TR('休闲覆盖'),
      tax: TR('税率'), unemployment: TR('失业'), congestion: TR('交通拥堵'), pollution: TR('污染'), shortage: TR('停水停电'),
      outbreak: TR('疫情'), bankrupt: TR('财政赤字'), season: TR('季节'), weather: TR('天气'),
    };
    const rows = P.filter(([k, v]) => k === 'base' || Math.abs(v) >= 0.5)
      .sort((a, b) => (a[0] === 'base' ? -1 : b[0] === 'base' ? 1 : b[1] - a[1]));
    const cur = Math.round(c.happiness), tg = Math.round(c.happyTarget ?? c.happiness);
    const trend = tg > cur ? '▲' : tg < cur ? '▼' : '=';
    box.innerHTML = `<div class="hpHead"><span>${TR('目标 {0} · 当前 {1} {2}', tg, cur, trend)}</span></div>`
      + rows.map(([k, v]) => {
        const r = Math.round(v), col = k === 'base' ? 'var(--text-dim)' : r > 0 ? 'var(--green)' : r < 0 ? 'var(--red)' : 'var(--text-mute)';
        return `<div class="hpRow"><span>${NAMES[k] || k}</span><b class="num" style="color:${col}">${k === 'base' ? r : (r > 0 ? '+' : '') + r}</b></div>`;
      }).join('')
      + `<div class="hpNote">${TR('当前值每月向目标靠近约 1/4；覆盖率按住宅所在格子计算')}</div>`;
  },

  /* 发电/供水容量（扫全图建筑） */
  supplyCaps(city) {
    let powerCap = 0, waterCap = 0;
    for (const t of city.tiles) {
      const b = t.bld;
      if (!b || b.offline > 0) continue;
      if (TOOLS[b.type] && TOOLS[b.type].power && b.type !== 'airport' && b.type !== 'spaceport') powerCap += TOOLS[b.type].power;
      if (b.type === 'water_plant') waterCap += TOOLS.water_plant.water;
    }
    return { powerCap, waterCap };
  },

  /* ---------- 告警胶囊：说清问题与位置，点击切视图并定位 ---------- */
  refreshAlerts(city) {
    const list = [];
    let noPow = 0, noWat = 0, firstPow = null, firstWat = null, jam = 0, worstJam = null, worstC = 0;
    for (const t of city.tiles) {
      const b = t.bld;
      if (b && b.type !== 'ruin' && !b.abandoned) {
        if (city.bldPowerUse(b) > 0 && !b.powered) { noPow++; if (!firstPow) firstPow = t; }
        if (city.bldWaterUse(b) > 0 && !b.watered) { noWat++; if (!firstWat) firstWat = t; }
      }
      if (t.road && (t.congestion || 0) > 0.6) { jam++; if (t.congestion > worstC) { worstC = t.congestion; worstJam = t; } }
    }
    if (city.burning.size) {
      const t = city.tiles[city.burning.values().next().value];
      list.push({ k: 'r fire', text: TR('🔥 火灾 {0} 处', city.burning.size), view: null, at: t });
    }
    if (noPow) list.push({ k: 'r', text: TR('⚡ 停电 {0} 栋', noPow), view: 'power', at: firstPow });
    if (noWat) list.push({ k: 'r', text: TR('💧 停水 {0} 栋', noWat), view: 'water', at: firstWat });
    if (city.bankruptMonths > 0) list.push({ k: 'r', text: TR('⚠️ 财政赤字 · 服务停摆'), panel: 'panelBudget' });
    if (city.outbreakMonths > 0) list.push({ k: 'r', text: TR('🦠 疫情中'), panel: 'panelStats' });
    const un = city.stats.unemployment || 0;
    if (city.stats.pop >= 100 && un > 0.3) list.push({ k: 'a', text: TR('💼 失业 {0}%', Math.round(un * 100)), panel: 'panelStats' });
    if (jam >= 3) list.push({ k: 'a', text: TR('🚗 拥堵 {0} 处', jam), view: 'traffic', at: worstJam });
    const sig = list.map(a => a.text).join('|');
    if (sig === this._alertSig) return;
    this._alertSig = sig;
    const box = this.els.alerts;
    box.innerHTML = '';
    for (const a of list) {
      const b = document.createElement('button');
      b.className = 'chip ' + a.k;
      b.textContent = a.text;
      b.title = a.at ? TR('点击切换视图并定位') : TR('点击查看详情');
      b.addEventListener('click', () => {
        AudioSys.play('click');
        if (a.view !== undefined && a.view !== (this.view || null)) Main.setView(a.view);
        if (a.at) Main.locate(a.at.x, a.at.y);
        if (a.panel) { this.openPanel(this.els[a.panel]); if (a.panel === 'panelBudget') this.refreshBudget(); else this.refreshStats(); }
      });
      box.appendChild(b);
    }
    this.layout();
  },

  /* ---------- 市长目标：延续开局引导，后期跟随等级与成就 ---------- */
  refreshGoals(city) {
    const goals = [];
    const has = type => city.countByType(type) > 0;
    let zones = 0, unpowered = 0;
    for (const t of city.tiles) {
      if (t.zone) zones++;
      const b = t.bld;
      if (b && b.zone && b.level > 0 && (!b.powered || !b.watered)) unpowered++;
    }
    if (!has('power_coal') && !has('power_wind') && !has('solar')) goals.push({ t: TR('在路边建一座电厂'), h: TR('A 火电厂 / S 风电塔') });
    if (!has('water_plant')) goals.push({ t: TR('在路边建一座水厂'), h: TR('D 水厂') });
    if (zones < 6) goals.push({ t: TR('涂一片住宅区'), h: TR('Q 住宅区，按住拖画') });
    if (unpowered && goals.length < 3) goals.push({ t: TR('让 {0} 栋建筑恢复水电', unpowered), h: TR('加建设施或缩短到设施的路程') });
    /* 消防局：正在着火 → 顶到第一条；楼多了还没有 → 提前提醒 */
    if (!has('fire')) {
      const F = TOOLS.fire, g = { t: city.burning.size ? TR('🔥 着火了！建一座消防局灭火') : TR('建一座消防局，防止火灾蔓延'), h: TR('民生 → 消防局 · 快捷键 {0} · ¥{1}', F.key.toUpperCase(), F.cost) };
      let blds = 0;
      for (const t of city.tiles) if (t.bld && t.bld.zone && t.bld.level > 0) blds++;
      if (city.burning.size) goals.unshift(g);
      else if (blds >= 8 && goals.length < 3) goals.push(g);
    }
    const nx = CITY_LEVELS[city.level];
    if (nx && goals.length < 3) {
      const cd = CITY_LEVELS[city.level - 1];
      goals.push({ t: TR('人口达到 {0} 进化为【{1}】', nx.pop.toLocaleString('en-US'), nx.name), p: clamp((city.stats.pop - cd.pop) / Math.max(1, nx.pop - cd.pop), 0, 1), h: nx.unlock ? TR('解锁：') + nx.unlock : '' });
    }
    const popGoal = { pop100: 100, pop500: 500, pop2000: 2000, pop5000: 5000 };
    for (const a of ACHIEVEMENTS) {
      if (goals.length >= 3) break;
      if (city.achievements[a.id]) continue;
      goals.push({ t: TR('{0}：{1}', a.name, a.desc), p: popGoal[a.id] ? clamp(city.stats.pop / popGoal[a.id], 0, 1) : undefined, h: TR('奖励 ¥{0}', a.bonus.toLocaleString('en-US')) });
    }
    goals.length = Math.min(goals.length, 3);
    const html = goals.map(g => `<div class="goal"><div class="gl"><span>${g.t}</span>${g.p !== undefined ? `<span class="num">${Math.round(g.p * 100)}%</span>` : ''}</div>${g.p !== undefined ? `<div class="gbar slot"><i style="width:${g.p * 100}%"></i></div>` : ''}${g.h ? `<div style="color:var(--text-mute);font-size:var(--fs-xs)">${g.h}</div>` : ''}</div>`).join('');
    if (html !== this._goalHtml) { this._goalHtml = html; this.els.goalList.innerHTML = html; }
  },

  refreshRCI(city) {
    const set = (el, v) => {
      v = clamp(v, -1, 1);
      if (v >= 0) { el.style.left = '50%'; el.style.width = (v * 50) + '%'; }
      else { el.style.left = (50 + v * 50) + '%'; el.style.width = (-v * 50) + '%'; }
    };
    set(this.els.rciR, city.demand.R);
    set(this.els.rciC, city.demand.C);
    set(this.els.rciI, city.demand.I);
    const pct = v => (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
    const tip = TR('分区需求（中线右侧=需要更多）\n住宅 {0} · 商业 {1} · 工业 {2}', pct(city.demand.R), pct(city.demand.C), pct(city.demand.I));
    if (tip !== this._rciTip) { this._rciTip = tip; this.els.rciBox.title = tip; }
  },

  /* ============================================================
   * 面板刷新
   * ============================================================ */
  refreshBudget() {
    const c = Main.city, e = this.els;
    const s = c.stats;
    const fmt = v => '¥' + Math.round(v).toLocaleString('en-US');
    e.incR.textContent = fmt(s.pop * c.taxRate * ECON.incomeResPerPop);
    e.incC.textContent = fmt((c.employment?.employedC || 0) * c.taxRate * ECON.incomeComPerJob);
    e.incI.textContent = fmt((c.employment?.employedI || 0) * c.taxRate * ECON.incomeIndPerJob);
    e.incT.textContent = fmt(c.lastIncome || 0);
    e.expT.textContent = fmt(c.lastExpense || 0);
    /* 旅游收入（机场 / 穿梭站）与支出分项 */
    const av = document.getElementById('incAv');
    if (av) { av.style.display = c.lastAviation > 0 ? '' : 'none'; av.querySelector('.num').textContent = fmt(c.lastAviation || 0); }
    const ep = document.getElementById('expParts');
    if (ep) {
      const P = c.lastExpParts;
      if (!P) ep.innerHTML = `<div class="epRow"><span>${TR('第一次月结后显示')}</span></div>`;
      else {
        const rows = Object.entries(P).sort((a, b) => b[1][1] - a[1][1]);
        ep.innerHTML = rows.length ? rows.map(([k, [n, v]]) => {
          const name = k === 'road' ? TR('道路维护') : (TOOLS[k] ? TOOLS[k].name : k);
          const cnt = k === 'road' ? TR('{0} 格', n) : '×' + n;
          return `<div class="epRow"><span>${name} <i>${cnt}</i></span><span class="num">${fmt(v)}</span></div>`;
        }).join('') : `<div class="epRow"><span>${TR('没有支出')}</span></div>`;
      }
    }
    this._renderMonthTable();
    const net = Math.round(c.lastNet || 0);
    e.netT.textContent = this._fmtSigned(net, true);
    e.netT.style.color = net >= 0 ? 'var(--green)' : 'var(--red)';
    const inc = Math.round(c.lastIncome || 0), exp = Math.round(c.lastExpense || 0);
    const mx = Math.max(1, inc, exp);
    e.bbInc.style.width = (inc / mx * 100) + '%';
    e.bbExp.style.width = (exp / mx * 100) + '%';
    const h = this.history;
    if (h.length < 2) { e.netDelta.textContent = '—'; e.netDelta.style.color = 'var(--text-mute)'; }
    else {
      const d = h[h.length - 1].net - h[h.length - 2].net;
      e.netDelta.textContent = this._fmtSigned(d, true);
      e.netDelta.style.color = d >= 0 ? 'var(--green)' : 'var(--red)';
    }
  },

  /* 月结：记录趋势（最近 24 个月）与"较上月"基准 */
  history: [],
  noteMonthEnd(city) {
    const hp = Math.round(city.happiness);
    const emp = Math.round((city.stats.employment ?? 1) * 100);
    this._monthSnap = this._curSnap || { pop: city.stats.pop, happy: hp, emp };
    this._curSnap = { pop: city.stats.pop, happy: hp, emp };
    this.history.push({ pop: city.stats.pop, money: Math.floor(city.money), happy: hp, net: Math.round(city.lastNet || 0),
      income: Math.round(city.lastIncome || 0), expense: Math.round(city.lastExpense || 0),
      date: `${city.year}.${String(city.month || 1).padStart(2, '0')}` });
    if (this.history.length > 24) this.history.shift();
    this.refreshBudget();
    if (this.els.panelStats.classList.contains('show')) this.refreshStats();
  },

  _spark(svg, data, color) {
    if (!svg) return;
    if (data.length < 2) { svg.innerHTML = ''; return; }
    const w = 150, h = 28;
    let mn = Math.min(...data), mx = Math.max(...data);
    if (mx === mn) { mx += 1; mn -= 1; }
    const pts = data.map((v, i) => `${(i / (data.length - 1) * w).toFixed(1)},${(h - 3 - (v - mn) / (mx - mn) * (h - 6)).toFixed(1)}`);
    const zero = mn < 0 && mx > 0 ? `<line x1="0" x2="${w}" y1="${(h - 3 - (0 - mn) / (mx - mn) * (h - 6)).toFixed(1)}" y2="${(h - 3 - (0 - mn) / (mx - mn) * (h - 6)).toFixed(1)}" stroke="#555" stroke-width="1" stroke-dasharray="3 3"/>` : '';
    svg.innerHTML = `${zero}<polyline points="${pts.join(' ')}" fill="none" stroke="#6a6a6a" stroke-width="1.5"/><polyline points="${pts.slice(-4).join(' ')}" fill="none" stroke="${color}" stroke-width="2.2"/>`;
  },

  refreshStats() {
    const c = Main.city, e = this.els, d = c.happyDetail;
    /* 趋势 */
    const H = this.history;
    const trendCol = arr => arr.length < 2 ? '#9aa5b6' : arr[arr.length - 1] >= arr[Math.max(0, arr.length - 4)] ? '#59d95c' : '#ff6a5a';
    const pops = H.map(x => x.pop), mons = H.map(x => x.money), hps = H.map(x => x.happy), nets = H.map(x => x.net);
    this._spark(e.spPop, pops, trendCol(pops));
    this._spark(e.spMoney, mons, trendCol(mons));
    this._spark(e.spHappy, hps, trendCol(hps));
    this._spark(e.spNet, nets, (nets[nets.length - 1] || 0) >= 0 ? '#59d95c' : '#ff6a5a');
    e.spPopV.textContent = (c.stats.pop || 0).toLocaleString('en-US');
    e.spMoneyV.textContent = '¥' + Math.floor(c.money).toLocaleString('en-US');
    e.spHappyV.textContent = Math.round(c.happiness);
    e.spNetV.textContent = this._fmtSigned(Math.round(c.lastNet || 0), true);
    e.sparkNote.textContent = H.length < 2 ? TR('月结后开始记录趋势') : TR('近 {0} 个月 · 彩色段为最近 3 个月', H.length);
    const setBar = (bar, val, lab) => {
      val = clamp(val, 0, 1);
      bar.style.width = (val * 100) + '%';
      lab.textContent = Math.round(val * 100) + '%';
    };
    if (d) {
      setBar(e.bEdu, d.edu, e.vEdu);
      setBar(e.bHealth, d.health, e.vHealth);
      setBar(e.bSafety, d.safety, e.vSafety);
      setBar(e.bLeisure, d.leisure, e.vLeisure);
      setBar(e.bPol, d.pollution, e.vPol);
      setBar(e.bCong, d.congestion, e.vCong);
    }
    this._renderHappyParts(c);
    const { powerCap, waterCap } = this.supplyCaps(c);
    e.powerT.textContent = `${Math.round(c.stats.powerUse)} / ${powerCap}`;
    e.powerT.style.color = c.stats.powerUse > powerCap ? 'var(--red)' : 'var(--text)';
    e.waterT.textContent = `${Math.round(c.stats.waterUse)} / ${waterCap}`;
    e.waterT.style.color = c.stats.waterUse > waterCap ? 'var(--red)' : 'var(--text)';
    e.jobsT.textContent = `${c.stats.jobs} / ${c.stats.workforce}`;
    e.unempT.textContent = c.stats.workforce > 0 ? Math.round(c.stats.unemployment * 100) + '%' : '—';
    let nR = 0, nC = 0, nI = 0;
    for (const t of c.tiles) {
      const b = t.bld;
      if (b && b.zone && b.level > 0 && b.type !== 'ruin') { if (b.zone === 1) nR++; else if (b.zone === 2) nC++; else nI++; }
    }
    e.bldT.textContent = `${nR} / ${nC} / ${nI}`;
    const cd = CITY_LEVELS[c.level - 1], nx = CITY_LEVELS[c.level] || null;
    e.lvStat.textContent = `Lv${c.level} ${cd.name}`;
    if (nx) {
      const f = clamp((c.stats.pop - cd.pop) / Math.max(1, nx.pop - cd.pop), 0, 1);
      e.bLv.style.width = (f * 100) + '%';
      e.vLv.textContent = `${c.stats.pop} / ${nx.pop}`;
    } else { e.bLv.style.width = '100%'; e.vLv.textContent = 'MAX'; }
  },

  buildAchievements() {
    const g = this.els.achGrid;
    g.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const d = document.createElement('div');
      d.className = 'achItem locked';
      d.id = 'ach_' + a.id;
      d.innerHTML = `<span class="ico">🔒</span><span><div class="an">${a.name}</div><div class="ad">${a.desc}</div></span><span class="ab num">+¥${a.bonus.toLocaleString('en-US')}</span>`;
      g.appendChild(d);
    }
    this.els.achTotal.textContent = ACHIEVEMENTS.length;
  },
  refreshAchievements() {
    const c = Main.city;
    let got = 0;
    for (const a of ACHIEVEMENTS) {
      const d = document.getElementById('ach_' + a.id);
      if (!d) continue;
      const ok = !!c.achievements[a.id];
      if (ok) got++;
      d.classList.toggle('locked', !ok);
      d.querySelector('.ico').textContent = ok ? '🏆' : '🔒';
    }
    this.els.achCount.textContent = got;
    this.els.achBar.style.width = (got / ACHIEVEMENTS.length * 100) + '%';
  },

  /* ============================================================
   * 消息：toast（同文合并 ×N，严重的停留更久、可定位）+ 消息中心（最近 50 条）
   * ============================================================ */
  log: [],
  unread: 0,

  drainEvents(city) {
    let ding = false;
    while (city.events.length) {
      const ev = city.events.shift();
      if (ev.kind === 'info') { this._logPush(ev.icon, ev.text, ev.kind, ev, true); continue; }   // 天气 / 季节：只记消息中心，不弹窗
      this.toast(ev.icon, ev.text, ev.kind, ev);
      if (ev.ding) ding = true;
    }
    if (ding) AudioSys.play('achievement');
  },

  _logPush(icon, text, kind, ev, quiet) {
    const c = Main.city;
    const when = ev && ev.year ? `${ev.year}.${String(ev.month).padStart(2, '0')}` : c ? `${c.year}.${String(c.month || 1).padStart(2, '0')}` : '';
    const last = this.log[0];
    if (last && last.text === text && last.when === when) { last.n++; if (ev && ev.x !== undefined) { last.x = ev.x; last.y = ev.y; } }
    else this.log.unshift({ icon, text, kind: kind || '', when, n: 1, x: ev ? ev.x : undefined, y: ev ? ev.y : undefined });
    if (this.log.length > 50) this.log.pop();
    if (!quiet && !this.els.panelMsgs.classList.contains('show')) this.unread++;
    this.renderMsgs(this.els.panelMsgs.classList.contains('show'));
  },

  renderMsgs(markRead) {
    if (markRead) this.unread = 0;
    const dot = this.els.msgDot;
    dot.textContent = this.unread > 99 ? '99+' : this.unread;
    dot.classList.toggle('show', this.unread > 0);
    if (!this.els.panelMsgs.classList.contains('show')) return;
    const box = this.els.msgList;
    if (!this.log.length) { box.innerHTML = TR('<div class="msgEmpty">暂无消息</div>'); return; }
    box.innerHTML = '';
    for (const m of this.log) {
      const d = document.createElement('div');
      d.className = 'msgItem ' + (m.kind === 'fire' ? 'bad' : m.kind);
      d.innerHTML = `<span class="mbar"></span><span class="mt">${m.icon} ${m.text}${m.n > 1 ? `<span class="x">×${m.n}</span>` : ''}<br><span class="when num">${m.when}</span></span>`;
      if (m.x !== undefined) {
        const b = document.createElement('button');
        b.textContent = TR('定位');
        b.addEventListener('click', () => { AudioSys.play('click'); Main.locate(m.x, m.y); });
        d.appendChild(b);
      }
      box.appendChild(d);
    }
  },

  toast(icon, text, kind, ev) {
    if (text === undefined) { text = icon; icon = 'ℹ️'; }   // 兼容 toast(text, kind)
    this._logPush(icon, text, kind, ev);
    const box = this.els.toasts;
    /* 同文合并 */
    for (const t of box.children) {
      if (t.dataset.text === text && !t.classList.contains('out')) {
        t._n = (t._n || 1) + 1;
        let x = t.querySelector('.tx');
        if (!x) { x = document.createElement('span'); x.className = 'tx num'; t.insertBefore(x, t.querySelector('button')); }
        x.textContent = '×' + t._n;
        clearTimeout(t._timer);
        t._timer = setTimeout(() => this._toastOut(t), kind === 'bad' ? 7000 : 4200);
        return;
      }
    }
    const t = document.createElement('div');
    t.className = 'toast card' + (kind === 'fire' ? ' bad fire' : kind ? ' ' + kind : '');
    t.dataset.text = text;
    t.innerHTML = `<span>${icon}</span><span>${text}</span>`;
    if (ev && ev.x !== undefined) {
      const b = document.createElement('button');
      b.textContent = TR('定位');
      b.addEventListener('click', () => { AudioSys.play('click'); Main.locate(ev.x, ev.y); });
      t.appendChild(b);
    }
    /* 火灾警告：红底置顶、停留更久，挤掉的是别的消息 */
    if (kind === 'fire') box.insertBefore(t, box.firstChild); else box.appendChild(t);
    while (box.children.length > 4) {
      const old = Array.from(box.children).find(x => !x.classList.contains('fire') && x !== t) || box.lastChild;
      old.remove();
    }
    t._timer = setTimeout(() => this._toastOut(t), kind === 'fire' ? 14000 : kind === 'bad' ? 7000 : kind === 'gold' ? 5500 : 4200);
  },
  _toastOut(t) { t.classList.add('out'); setTimeout(() => t.remove(), 400); },

  /* ---------- Tooltip（跟随鼠标） ---------- */
  /* 状态关键词着色：异常红 / 正常绿 / 警告橙 */
  _ttColor(s) {
    return s
      /* 中英两种说法都上色（英文见 i18n.js） */
      .replace(/(停水停电|停电|停水|🔥着火|故障中|已废弃|需推平重建|no power or water|no power|no water|🔥 on fire|broken down|abandoned|bulldoze to rebuild)/g, '<span style="color:#ff6b5e">$1</span>')
      .replace(/(苦闷\d+\/\d+|unhappy \d+\/\d+)/g, '<span style="color:#ffc857">$1</span>')
      .replace(/✗/g, '<span style="color:#ff6b5e">✗</span>')
      .replace(/✓/g, '<span style="color:#7dd87d">✓</span>');
  },
  showTooltip(text, x, y) {
    const tt = this.els.tooltip;
    if (!text) { tt.style.display = 'none'; return; }
    const lines = text.split('\n');
    tt.innerHTML = `<div class="tt-title">${lines[0]}</div>` + this._ttColor(lines.slice(1).join('<br>'));
    tt.style.display = 'block';
    const w = tt.offsetWidth, h = tt.offsetHeight;
    let left = (x || 0) + 16, top = (y || 0) + 18;
    if (left + w > window.innerWidth - 8) left = (x || 0) - w - 14;
    if (top + h > window.innerHeight - 8) top = (y || 0) - h - 14;
    tt.style.left = Math.max(8, left) + 'px';
    tt.style.top = Math.max(8, top) + 'px';
  },

  /* 月结简报（每季度，3.2s 淡出，不打断操作） */
  showMonthBrief(info) {
    let el = document.getElementById('monthBrief');
    if (!el) {
      el = document.createElement('div');
      el.id = 'monthBrief';
      el.className = 'hud card';
      el.title = TR('点击查看近 12 个月月报');
      el.addEventListener('click', () => { AudioSys.play('click'); this.openPanel(this.els.panelBudget); this.refreshBudget(); el.classList.remove('show'); });
      document.body.appendChild(el);
    }
    const nc = info.net >= 0 ? 'var(--green)' : 'var(--red)';
    const pc = info.popDelta >= 0 ? 'var(--green)' : 'var(--red)';
    el.innerHTML = TR('<h4>📅 {0} 月报</h4>\n      <div class="mb-row"><span>收入</span><b class="num" style="color:var(--green)">+¥{1}</b></div>\n      <div class="mb-row"><span>支出</span><b class="num" style="color:var(--red)">−¥{2}</b></div>\n      <div class="mb-row"><span>结余</span><b class="num" style="color:{3}">{4}</b></div>\n      <div class="mb-row"><span>人口</span><b class="num">{5} <span style="color:{6}">({7}{8})</span></b></div>', info.date, info.income.toLocaleString('en-US'), info.expense.toLocaleString('en-US'), nc, this._fmtSigned(info.net, true), info.pop.toLocaleString('en-US'), pc, info.popDelta >= 0 ? '+' : '', info.popDelta);
    el.classList.add('show');
    clearTimeout(this._mbTimer);
    this._mbTimer = setTimeout(() => el.classList.remove('show'), 6000);
  },

  /* ============================================================
   * 小地图：按当前覆盖视图着色，ImageData 一次写入 + 视野框 + 拖拽
   * ============================================================ */
  drawMinimap(city, view) {
    if (view === true) view = 'traffic';
    if (view === false) view = null;
    const mm = this.els.minimap, ctx = this.mmCtx;
    const M = PALETTE.minimap;
    const hex = h => { let s = (h || '#000000').slice(1); if (s.length === 3) s = s.replace(/./g, ch => ch + ch); const v = parseInt(s.slice(0, 6), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
    if (!this._mmCache) {
      this._mmCache = {};
      for (const k in M) this._mmCache[k] = hex(M[k]);
    }
    const P = this._mmCache;
    /* mix 把结果写进同一个暂存数组（调用方立刻读走），整张图不再逐格分配 */
    const S = this._mmS || (this._mmS = [0, 0, 0]);
    const mix = (a, b, f) => { S[0] = a[0] + (b[0] - a[0]) * f; S[1] = a[1] + (b[1] - a[1]) * f; S[2] = a[2] + (b[2] - a[2]) * f; return S; };
    const { GRAY, RED, LOW, MID, HIGH } = MM;
    const bldColor = b => b.type === 'ruin' ? P.ruin : b.zone === 1 ? P.R : b.zone === 2 ? P.C : b.zone === 3 ? P.I : P.bld;
    const data = this.mmImg.data;
    for (let i = 0; i < MAP_W * MAP_H; i++) {
      const t = city.tiles[i];
      let b = t.bld;
      if (!b && t.hold && t.partOf !== undefined && t.partOf !== null) { const at = city.tiles[t.partOf]; b = at && at.bld; }
      let c = t.terrain === T_WATER ? P.water : t.terrain === T_TREE ? P.tree : P.grass;
      if (t.road) c = P.road;
      if (t.zone && !b) c = P[MM.ZKEY[t.zone]];
      if (b) c = bldColor(b);
      if (view && t.terrain !== T_WATER) {
        if (view === 'traffic') {
          c = t.road ? (t.congestion > 0.6 ? RED : t.congestion > 0.3 ? MM.AMBER : MM.GREEN) : mix(c, GRAY, 0.7);
        } else if (view === 'power' || view === 'water') {
          const pw = view === 'power';
          if (t.road) c = (pw ? t.rpower : t.rwater) ? (pw ? MM.POW_ROAD : MM.WAT_ROAD) : MM.OFF;
          else if (b) {
            const src = pw ? (b.type === 'power_coal' || b.type === 'power_wind' || b.type === 'solar') : b.type === 'water_plant';
            const use = pw ? city.bldPowerUse(b) : city.bldWaterUse(b);
            c = src ? (pw ? MM.POW_SRC : MM.WAT_SRC) : !use ? GRAY : (pw ? b.powered : b.watered) ? (pw ? MM.POW_OK : MM.WAT_OK) : RED;
          } else c = mix(c, GRAY, 0.75);
        } else if (view === 'value') {
          const v = city.landValue[i];
          c = v < 50 ? mix(LOW, MID, clamp(v / 50, 0, 1)) : mix(MID, HIGH, clamp((v - 50) / 40, 0, 1));
        } else if (view === 'pollution') {
          const p = city.pollution[i];
          c = p > 0.04 ? mix(MM.POL_A, MM.POL_B, clamp(p / 1.2, 0, 1)) : mix(c, GRAY, 0.75);
        }
      }
      const o = i * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
    /* 着火点闪烁 */
    if (Math.floor(performance.now() / 300) % 2 === 0) {
      for (const i of city.burning) { const o = i * 4; data[o] = 255; data[o + 1] = 112; data[o + 2] = 48; }
    }
    if (mm.width !== MAP_W) { mm.width = MAP_W; mm.height = MAP_H; }
    ctx.putImageData(this.mmImg, 0, 0);
    /* 相机视野框 + 朝向 */
    const cam = World.camera;
    if (cam) {
      const S = MAP_W;
      const tx = (cam.target.x + MAP_W / 2), ty = (cam.target.z + MAP_H / 2);
      const half = clamp(cam.radius * 0.5, 3.5, S * 0.45);
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(tx - half, ty - half, half * 2, half * 2);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(cam.alpha) * half * 0.85, ty - Math.sin(cam.alpha) * half * 0.85);
      ctx.strokeStyle = 'rgba(255,207,94,.95)';
      ctx.stroke();
    }
    /* 点击 / 拖拽平移（只绑定一次） */
    if (!this._mmBound) {
      this._mmBound = true;
      let dragging = false;
      const jump = ev => {
        const r = mm.getBoundingClientRect();
        const gx = clamp(Math.floor((ev.clientX - r.left) / r.width * MAP_W), 0, MAP_W - 1);
        const gy = clamp(Math.floor((ev.clientY - r.top) / r.height * MAP_H), 0, MAP_H - 1);
        World.focusTile(gx, gy);
      };
      mm.addEventListener('pointerdown', ev => { dragging = true; mm.setPointerCapture(ev.pointerId); jump(ev); AudioSys.play('click'); });
      mm.addEventListener('pointermove', ev => { if (dragging) jump(ev); });
      mm.addEventListener('pointerup', () => { dragging = false; });
      mm.addEventListener('pointercancel', () => { dragging = false; });
    }
  },
};
