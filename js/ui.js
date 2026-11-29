/* ============================================================
 * 方块市长 BLOCK MAYOR —— ui.js
 * 中文 HUD：顶栏/工具栏/RCI 条/面板/小地图/tooltip/toast/弹窗
 * ============================================================ */
'use strict';

const UI = {
  els: {},
  toolBtns: {},
  minimapTimer: 0,

  init() {
    const $ = id => document.getElementById(id);
    this.els = {
      canvas: $('renderCanvas'), fps: $('fps'),
      cityName: $('cityName'), levelBadge: $('levelBadge'), seasonChip: $('seasonChip'), dateVal: $('dateVal'), moneyVal: $('moneyVal'),
      lvFill: $('lvFill'), netDelta: $('netDelta'),
      statMoney: $('statMoney'), statHappy: $('statHappy'), statEmp: $('statEmp'), statPop: $('statPop'),
      bbInc: $('bbInc'), bbExp: $('bbExp'), achCount: $('achCount'), achBar: $('achBar'),
      popVal: $('popVal'), happyVal: $('happyVal'), empVal: $('empVal'),
      spd: [$('spd0'), $('spd1'), $('spd2'), $('spd3')],
      btnTraffic: $('btnTraffic'), btnBudget: $('btnBudget'), btnStats: $('btnStats'),
      btnAch: $('btnAch'), btnHelp: $('btnHelp'), btnMute: $('btnMute'),
      toolbar: $('toolbar'), rciBox: null,
      minimap: $('minimap'), tooltip: $('tooltip'),
      panelBudget: $('panelBudget'), panelStats: $('panelStats'), panelAch: $('panelAch'),
      achGrid: $('achGrid'),
      btnCatalog: $('btnCatalog'), modalCatalog: $('modalCatalog'),
      catalogGrid: $('catalogGrid'), btnCatalogClose: $('btnCatalogClose'),
      taxSlider: $('taxSlider'), taxLabel: $('taxLabel'),
      toasts: $('toasts'),
      modalStart: $('modalStart'), modalHelp: $('modalHelp'),
      cityNameInput: $('cityNameInput'), btnStart: $('btnStart'), btnHelpClose: $('btnHelpClose'),
      btnStep1: $('btnStep1'), btnStep2: $('btnStep2'),
      incR: $('incR'), incC: $('incC'), incI: $('incI'), incT: $('incT'), expT: $('expT'), netT: $('netT'),
      vEdu: $('vEdu'), vHealth: $('vHealth'), vSafety: $('vSafety'), vLeisure: $('vLeisure'), vPol: $('vPol'), vCong: $('vCong'),
      bEdu: $('bEdu'), bHealth: $('bHealth'), bSafety: $('bSafety'), bLeisure: $('bLeisure'), bPol: $('bPol'), bCong: $('bCong'),
      powerT: $('powerT'), waterT: $('waterT'), jobsT: $('jobsT'), unempT: $('unempT'), bldT: $('bldT'),
    };
    this.mmCtx = this.els.minimap.getContext('2d');
    this.buildToolbar();
    this.buildAchievements();
    this.buildCatalog();
    this.bindTop();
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
    const icons = {
      inspect: '👁️', road: '🛣️', bridge: '🌉', bulldoze: '💥',
      zoneR: '🏘️', zoneC: '🏬', zoneI: '🏭',
    };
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
        cs.textContent = T.shape === 'inspect' ? '免费' : `¥${T.cost}${T.shape === 'building' ? '' : '/格'}`;
        card.appendChild(cs);
        const sz = document.createElement('div');
        sz.className = 'catSize';
        let sizeTxt = '';
        if (T.footprint && T.footprint.length > 1) {
          let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
          for (const [fx, fy] of T.footprint) {
            if (fx < mnx) mnx = fx; if (fx > mxx) mxx = fx;
            if (fy < mny) mny = fy; if (fy > mxy) mxy = fy;
          }
          sizeTxt = `占地 ${mxx - mnx + 1}×${mxy - mny + 1}`;
        } else if (T.shape === 'zone' || T.shape === 'road') sizeTxt = '按格拖画';
        else if (T.shape !== 'inspect') sizeTxt = '占地 1×1';
        sz.textContent = sizeTxt; card.appendChild(sz);
        card.title = T.desc || '';
        if (locked) {
          const lk = document.createElement('div');
          lk.className = 'catLock'; lk.textContent = `🔒Lv${T.levelReq}`; card.appendChild(lk);
        }
        card.addEventListener('click', () => {
          if (locked && Main.city.level < T.levelReq) {
            UI.toast(`🔒 ${T.name} 需城市 Lv${T.levelReq} 解锁`, 'bad'); return;
          }
          Main.selectTool(id);
          AudioSys.play('click');
          this.els.modalCatalog.style.display = 'none';
        });
        grid.appendChild(card);
        /* 渲染缩略图（等距体素；工具型用大图标） */
        const preview = World.previewParts(id);
        if (preview && preview.parts && preview.parts.length) {
          this._drawVoxel(cv, preview, id);
        } else {
          ctxText(cv, icons[id] || '▪');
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

  /* ---------- 工具栏 ---------- */
  buildToolbar() {
    const bar = this.els.toolbar;
    bar.innerHTML = '';
    const icons = {
      inspect: '👁️',
      road: '🛣️', bridge: '🌉', bulldoze: '💥',
      zoneR: '🏘️', zoneC: '🏬', zoneI: '🏭',
      power_coal: '⚡', power_wind: '🌀', water_plant: '💧', solar: '🔆',
      school: '🏫', hospital: '🏥', police: '🚓', fire: '🚒', park: '🌳',
      plaza: '⛲', landmark: '🗼', airport: '✈️', spaceport: '🚀',
    };
    const wrap = document.createElement('div');
    wrap.id = 'toolGroupWrap';
    for (const g of TOOL_GROUPS) {
      const gd = document.createElement('div');
      gd.className = 'toolGroup';
      const gn = document.createElement('div');
      gn.className = 'gname'; gn.textContent = g.name;
      const gb = document.createElement('div');
      gb.className = 'gbtns';
      for (const id of g.ids) {
        const T = TOOLS[id];
        const priceTxt = T.shape === 'inspect' ? '查看' : `¥${T.cost}${T.shape === 'building' ? '' : '/格'}`;
        const b = document.createElement('button');
        b.className = 'toolBtn';
        b.innerHTML = `<span class="icon">${icons[id] || '▪'}</span><span class="tname">${T.name}</span><span class="price">${priceTxt}</span><span class="key">${T.key.toUpperCase()}</span>`;
        b.title = `${T.name} · ${T.desc}`;
        b.setAttribute('aria-label', T.name);
        if (T.levelReq && T.levelReq > 1) {
          b.classList.add('locked');
          b.insertAdjacentHTML('beforeend', `<span class="lockTag">🔒${T.levelReq}</span>`);
        }
        b.addEventListener('click', () => { Main.selectTool(id); });
        this.toolBtns[id] = b;
        gb.appendChild(b);
      }
      gd.appendChild(gn); gd.appendChild(gb);
      wrap.appendChild(gd);
    }
    bar.appendChild(wrap);
    /* RCI 需求条 */
    const rci = document.createElement('div');
    rci.id = 'rciBox';
    rci.title = '分区需求：住宅 / 商业 / 工业';
    rci.innerHTML = `
      <div class="rci"><span class="r">宅</span><div class="bar"><div class="fill" id="rciR" style="background:var(--green)"></div></div></div>
      <div class="rci"><span class="c">商</span><div class="bar"><div class="fill" id="rciC" style="background:var(--blue)"></div></div></div>
      <div class="rci"><span class="i">工</span><div class="bar"><div class="fill" id="rciI" style="background:var(--gold)"></div></div></div>`;
    bar.appendChild(rci);
    this.els.rciR = document.getElementById('rciR');
    this.els.rciC = document.getElementById('rciC');
    this.els.rciI = document.getElementById('rciI');
    /* 当前工具信息块 */
    const ti = document.createElement('div');
    ti.id = 'toolInfo';
    ti.innerHTML = '<div class="ti-name">未选择</div><div class="ti-cost"></div><div class="ti-desc"></div>';
    bar.appendChild(ti);
    this.els.toolInfo = ti;
    this.updateToolInfo(null);
  },

  updateToolInfo(id) {
    const ti = this.els.toolInfo;
    if (!ti) return;
    const T = id && TOOLS[id];
    if (!T) {
      ti.querySelector('.ti-name').textContent = '未选择工具';
      ti.querySelector('.ti-cost').textContent = '';
      ti.querySelector('.ti-desc').textContent = '从左侧选择要建造的内容';
      return;
    }
    const unit = T.shape === 'building' ? '' : '/格';
    const up = T.upkeep ? ` · 维护 ¥${T.upkeep}/月` : '';
    ti.querySelector('.ti-name').textContent = T.name;
    ti.querySelector('.ti-cost').textContent = T.shape === 'inspect'
      ? '免费 · 左键拖动平移'
      : `建造 ¥${T.cost}${unit}${up}`;
    ti.querySelector('.ti-desc').textContent = T.desc || '';
  },

  selectToolBtn(id) {
    for (const k in this.toolBtns) this.toolBtns[k].classList.toggle('active', k === id);
    this.updateToolInfo(id);
  },

  /* ---------- 顶栏按钮 ---------- */
  bindTop() {
    const e = this.els;
    e.spd.forEach((b, i) => b.addEventListener('click', () => { AudioSys.play('click'); Main.setSpeed(i); }));
    e.btnTraffic.addEventListener('click', () => { AudioSys.play('click'); Main.toggleHeatView(); });
    e.btnBudget.addEventListener('click', () => { AudioSys.play('click'); this.togglePanel(e.panelBudget); });
    e.btnStats.addEventListener('click', () => { AudioSys.play('click'); this.togglePanel(e.panelStats); });
    e.btnAch.addEventListener('click', () => { AudioSys.play('click'); this.togglePanel(e.panelAch); this.refreshAchievements(); });
    e.btnCatalog.addEventListener('click', () => { AudioSys.play('click'); this.toggleCatalog(); });
    e.btnCatalogClose.addEventListener('click', () => { AudioSys.play('click'); e.modalCatalog.style.display = 'none'; });
    e.btnHelp.addEventListener('click', () => { AudioSys.play('click'); e.modalHelp.style.display = 'flex'; });
    e.btnHelpClose.addEventListener('click', () => e.modalHelp.style.display = 'none');
    e.btnMute.addEventListener('click', () => {
      AudioSys.init();
      AudioSys.setMuted(!AudioSys.muted);
      e.btnMute.textContent = AudioSys.muted ? '🔇' : '🔊';
    });
    e.taxSlider.addEventListener('input', () => {
      Main.city.taxRate = +e.taxSlider.value;
      e.taxLabel.textContent = e.taxSlider.value;
      this.refreshBudget();
    });
    /* 开局三步引导 */
    const goStep = n => {
      document.querySelectorAll('#modalStart .step').forEach(s => {
        s.style.display = (+s.dataset.step === n) ? 'block' : 'none';
      });
      document.querySelectorAll('#modalStart .stepDots i').forEach((d, i) => d.classList.toggle('on', i === n - 1));
      if (n === 1) e.cityNameInput.focus();
    };
    if (e.btnStep1) e.btnStep1.addEventListener('click', () => { AudioSys.play('click'); goStep(2); });
    if (e.btnStep2) e.btnStep2.addEventListener('click', () => { AudioSys.play('click'); goStep(3); });
    goStep(1);
    e.btnStart.addEventListener('click', () => this.startGame());
    e.cityNameInput.addEventListener('keydown', ev => { if (ev.key === 'Enter') this.startGame(); });
    /* 面板关闭按钮 */
    document.querySelectorAll('.panelClose').forEach(b => {
      b.addEventListener('click', () => {
        const p = document.getElementById(b.dataset.panel);
        if (p) p.classList.remove('show');
        AudioSys.play('click');
      });
    });
  },

  startGame() {
    AudioSys.init();
    AudioSys.startMusic();
    const name = (this.els.cityNameInput.value || '').trim() || '新城';
    this.els.cityName.textContent = name;
    this.els.modalStart.style.display = 'none';
    Main.start();
  },

  togglePanel(p) {
    for (const q of [this.els.panelBudget, this.els.panelStats, this.els.panelAch]) {
      q.classList.toggle('show', q === p && !q.classList.contains('show'));
    }
  },
  closePanels() {
    for (const q of [this.els.panelBudget, this.els.panelStats, this.els.panelAch]) q.classList.remove('show');
  },

  /* ---------- HUD 刷新（低频） ---------- */
  refreshHUD(city) {
    const e = this.els;
    const cd = CITY_LEVELS[city.level - 1];
    e.levelBadge.innerHTML = `${LEVEL_ICONS[city.level - 1]} Lv${city.level} ${cd.name}`;
    e.levelBadge.className = 'lv lv' + city.level;
    /* 等级进度微条 */
    if (e.lvFill) {
      const nx = CITY_LEVELS[city.level] || null;
      const f = nx ? clamp((city.stats.pop - cd.pop) / Math.max(1, nx.pop - cd.pop), 0, 1) : 1;
      e.lvFill.style.width = (f * 100) + '%';
    }
    /* 工具栏锁标随等级动态解锁 */
    for (const id in this.toolBtns) {
      const T = TOOLS[id];
      if (!T || !T.levelReq) continue;
      const unlocked = city.level >= T.levelReq;
      this.toolBtns[id].classList.toggle('locked', !unlocked);
      const tag = this.toolBtns[id].querySelector('.lockTag');
      if (tag) tag.textContent = unlocked ? '' : '🔒' + T.levelReq;
    }
    e.dateVal.textContent = `${city.year}.${String(city.month || 1).padStart(2, '0')}`;
    const sd = SEASONS[city.season], wi = WEATHER_INFO[city.weather.type] || WEATHER_INFO.clear;
    e.seasonChip.innerHTML = `${sd.icon}${sd.name} ${wi.icon}${wi.name}`;
    const money = Math.floor(city.money);
    e.moneyVal.textContent = '¥' + money.toLocaleString('en-US');
    e.moneyVal.classList.toggle('bad', money < 0);
    /* 资金变化浮动数字 */
    if (this._prevMoney !== undefined && money !== this._prevMoney && e.statMoney) {
      const d = money - this._prevMoney;
      const tag = document.createElement('span');
      tag.className = 'floatNum ' + (d >= 0 ? 'up' : 'down');
      tag.textContent = (d >= 0 ? '+' : '−') + '¥' + Math.abs(d).toLocaleString('en-US');
      e.statMoney.appendChild(tag);
      setTimeout(() => tag.remove(), 1200);
    }
    this._prevMoney = money;
    const pop = city.stats.pop;
    e.popVal.textContent = pop.toLocaleString('en-US');
    if (this._prevPop !== undefined && e.statPop) {
      const d = pop - this._prevPop;
      e.statPop.classList.toggle('trend-up', d > 0);
      e.statPop.classList.toggle('trend-down', d < 0);
    }
    this._prevPop = pop;
    const hp = Math.round(city.happiness);
    e.happyVal.textContent = hp;
    e.happyVal.className = 'val ' + (hp >= 70 ? 'good' : hp >= 45 ? 'warn' : 'bad');
    if (this._prevHappy !== undefined && e.statHappy) {
      const dh = hp - this._prevHappy;
      e.statHappy.classList.toggle('trend-up', dh > 0);
      e.statHappy.classList.toggle('trend-down', dh < 0);
    }
    this._prevHappy = hp;
    const emp = Math.round(city.stats.employment * 100);
    e.empVal.textContent = emp + '%';
    e.empVal.style.color = emp >= 85 ? 'var(--green)' : emp >= 60 ? 'var(--gold)' : 'var(--red)';
    /* 功能按钮告警红点：缺电 / 缺水 / 高失业 */
    const sup = this.supplyCaps(city);
    const warn = city.stats.powerUse > sup.powerCap + 0.01 ||
                 city.stats.waterUse > sup.waterCap + 0.01 ||
                 (city.stats.pop >= 100 && city.stats.unemployment > 0.3);
    if (e.btnStats) e.btnStats.classList.toggle('badge', warn);
  },

  /* 发电/供水容量（扫全图建筑，低频调用） */
  supplyCaps(city) {
    let powerCap = 0, waterCap = 0;
    for (const t of city.tiles) {
      const b = t.bld;
      if (!b || b.offline > 0) continue;
      if (TOOLS[b.type] && TOOLS[b.type].power) powerCap += TOOLS[b.type].power;
      if (b.type === 'water_plant') waterCap += TOOLS.water_plant.water;
    }
    return { powerCap, waterCap };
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
  },

  /* ---------- 面板刷新 ---------- */
  refreshBudget() {
    const c = Main.city, e = this.els;
    const s = c.stats;
    e.incR.textContent = '¥' + Math.round(s.pop * c.taxRate * ECON.incomeResPerPop);
    e.incC.textContent = '¥' + Math.round(s.jobsC * 0 + (c.employment?.employedC || 0) * c.taxRate * ECON.incomeComPerJob);
    e.incI.textContent = '¥' + Math.round((c.employment?.employedI || 0) * c.taxRate * ECON.incomeIndPerJob);
    e.incT.textContent = '¥' + Math.round(c.lastIncome || 0);
    e.expT.textContent = '¥' + Math.round(c.lastExpense || 0);
    const net = Math.round(c.lastNet || 0);
    e.netT.textContent = (net >= 0 ? '+' : '') + '¥' + net;
    e.netT.style.color = net >= 0 ? 'var(--green)' : 'var(--red)';
    /* 收支比例条 */
    const inc = Math.round(c.lastIncome || 0), exp = Math.round(c.lastExpense || 0);
    const mx = Math.max(1, inc, exp);
    if (e.bbInc) e.bbInc.style.width = (inc / mx * 100) + '%';
    if (e.bbExp) e.bbExp.style.width = (exp / mx * 100) + '%';
    /* 较上月（只在月结后更新基准） */
    if (e.netDelta) {
      if (this._lastMonthNet === undefined) {
        e.netDelta.textContent = '—';
        e.netDelta.style.color = 'var(--text-mute)';
      } else {
        const d = net - this._lastMonthNet;
        e.netDelta.textContent = (d >= 0 ? '+' : '−') + '¥' + Math.abs(d).toLocaleString('en-US');
        e.netDelta.style.color = d >= 0 ? 'var(--green)' : 'var(--red)';
      }
    }
  },

  /* 月结：记录上个月结余作为"较上月"基准 */
  noteMonthEnd(city) {
    this._lastMonthNet = Math.round(city.lastNet || 0);
    this.refreshBudget();
  },

  refreshStats() {
    const c = Main.city, e = this.els, d = c.happyDetail;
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
    let powerCap = 0, waterCap = 0;
    ({ powerCap, waterCap } = this.supplyCaps(c));
    e.powerT.textContent = `${Math.round(c.stats.powerUse)} / ${powerCap}`;
    e.powerT.style.color = c.stats.powerUse > powerCap ? 'var(--red)' : 'var(--text)';
    e.waterT.textContent = `${Math.round(c.stats.waterUse)} / ${waterCap}`;
    e.waterT.style.color = c.stats.waterUse > waterCap ? 'var(--red)' : 'var(--text)';
    e.jobsT.textContent = `${c.stats.jobs} / ${c.stats.workforce}`;
    e.unempT.textContent = Math.round(c.stats.unemployment * 100) + '%';
    let nR = 0, nC = 0, nI = 0;
    for (const t of c.tiles) {
      const b = t.bld;
      if (b && b.zone && b.level > 0 && b.type !== 'ruin') { if (b.zone === 1) nR++; else if (b.zone === 2) nC++; else nI++; }
    }
    e.bldT.textContent = `${nR} / ${nC} / ${nI}`;
    /* 等级进度 */
    const lvEl = document.getElementById('lvStat'), bLv = document.getElementById('bLv'), vLv = document.getElementById('vLv');
    if (lvEl) {
      const cd = CITY_LEVELS[c.level - 1], nx = CITY_LEVELS[c.level] || null;
      lvEl.textContent = `Lv${c.level} ${cd.name}`;
      if (nx) {
        const prev = cd.pop, f = clamp((c.stats.pop - prev) / Math.max(1, nx.pop - prev), 0, 1);
        bLv.style.width = (f * 100) + '%';
        vLv.textContent = `${c.stats.pop} / ${nx.pop}`;
      } else { bLv.style.width = '100%'; vLv.textContent = 'MAX'; }
    }
  },

  buildAchievements() {
    const g = this.els.achGrid;
    g.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const d = document.createElement('div');
      d.className = 'achItem locked';
      d.id = 'ach_' + a.id;
      d.innerHTML = `<span class="ico">🔒</span><span><div class="an">${a.name}</div><div class="ad">${a.desc}</div></span><span class="ab">+¥${a.bonus}</span>`;
      g.appendChild(d);
    }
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
    if (this.els.achCount) this.els.achCount.textContent = got;
    if (this.els.achBar) this.els.achBar.style.width = (got / ACHIEVEMENTS.length * 100) + '%';
  },

  /* ---------- Toast ---------- */
  drainEvents(city) {
    let ding = false;
    while (city.events.length) {
      const ev = city.events.shift();
      this.toast(ev.icon, ev.text, ev.kind);
      if (ev.ding) ding = true;
    }
    if (ding) AudioSys.play('achievement');
  },
  toast(icon, text, kind) {
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.innerHTML = `<span>${icon}</span><span>${text}</span>`;
    this.els.toasts.appendChild(t);
    while (this.els.toasts.children.length > 5) this.els.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, 4200);
  },

  /* ---------- Tooltip（跟随鼠标） ---------- */
  /* 状态关键词着色：异常红 / 正常绿 / 警告橙 */
  _ttColor(s) {
    return s
      .replace(/(停水停电|停电|停水|🔥着火|故障中|已废弃|需推平重建)/g, '<span style="color:#ff6b5e">$1</span>')
      .replace(/(苦闷\d+\/\d+)/g, '<span style="color:#ffc857">$1</span>')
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

  /* 拖画费用实时显示（n=0 恢复单价） */
  updatePaintCost(n, total) {
    const ti = this.els.toolInfo;
    if (!ti) return;
    const cost = ti.querySelector('.ti-cost');
    if (!cost) return;
    const T = Main.tool && TOOLS[Main.tool];
    if (!T) return;
    if (!n) {
      const unit = T.shape === 'building' ? '' : '/格';
      const up = T.upkeep ? ` · 维护 ¥${T.upkeep}/月` : '';
      cost.textContent = `建造 ¥${T.cost}${unit}${up}`;
      return;
    }
    cost.textContent = `已画 ${n} 格 · ¥${total.toLocaleString('en-US')}`;
  },

  /* 月结简报（低频，不打断操作） */
  showMonthBrief(info) {
    let el = document.getElementById('monthBrief');
    if (!el) {
      el = document.createElement('div');
      el.id = 'monthBrief';
      el.className = 'hud card';
      document.body.appendChild(el);
    }
    const nc = info.net >= 0 ? 'var(--green)' : 'var(--red)';
    const pc = info.popDelta >= 0 ? 'var(--green)' : 'var(--red)';
    el.innerHTML = `<h4>📅 ${info.date} 月报</h4>
      <div class="mb-row"><span>收入</span><b style="color:var(--green)">+¥${info.income.toLocaleString('en-US')}</b></div>
      <div class="mb-row"><span>支出</span><b style="color:var(--red)">−¥${info.expense.toLocaleString('en-US')}</b></div>
      <div class="mb-row"><span>结余</span><b style="color:${nc}">${info.net >= 0 ? '+' : '−'}¥${Math.abs(info.net).toLocaleString('en-US')}</b></div>
      <div class="mb-row"><span>人口</span><b>${info.pop.toLocaleString('en-US')} <span style="color:${pc}">(${info.popDelta >= 0 ? '+' : ''}${info.popDelta})</span></b></div>`;
    el.classList.add('show');
    clearTimeout(this._mbTimer);
    this._mbTimer = setTimeout(() => el.classList.remove('show'), 3200);
  },

  /* ---------- 小地图 2.0：分层着色 + 视野框 + 拖拽 ---------- */
  drawMinimap(city, heat) {
    const mm = this.els.minimap;
    const ctx = this.mmCtx, S = mm.width, n = MAP_W;
    const px = S / n;
    const M = PALETTE.minimap;
    const bldColor = (b) => {
      if (b.type === 'ruin') return M.ruin;
      if (b.zone) return [M.R, M.C, M.I][b.zone - 1];
      return M.bld;
    };
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < n; x++) {
        const t = city.tiles[y * n + x];
        let c = t.terrain === T_WATER ? M.water : t.terrain === T_TREE ? M.tree : M.grass;
        if (t.road) c = (heat && (t.congestion || 0) > 0.25) ? M.burning : M.road;
        if (t.zone && !t.bld) c = M[['', 'R', 'C', 'I'][t.zone]];
        if (t.bld) c = bldColor(t.bld);
        /* 多格建筑附属格：跟随锚点建筑着色，保证整块地形状可见 */
        if (!t.bld && t.hold && t.partOf !== undefined && t.partOf !== null) {
          const at = city.tiles[t.partOf], ab = at && at.bld;
          if (ab) c = bldColor(ab);
        }
        ctx.fillStyle = c;
        ctx.fillRect(x * px, y * px, px + 0.5, px + 0.5);
      }
    }
    /* 着火点闪烁 */
    if (Math.floor(performance.now() / 300) % 2 === 0) {
      ctx.fillStyle = M.burning;
      for (const i of city.burning) {
        const t = city.tiles[i];
        ctx.fillRect(t.x * px, t.y * px, px + 0.5, px + 0.5);
      }
    }
    /* 相机视野框 + 朝向 */
    const cam = World.camera;
    if (cam) {
      const tx = (cam.target.x + MAP_W / 2) / MAP_W * S;
      const ty = (cam.target.z + MAP_H / 2) / MAP_H * S;
      const half = clamp(cam.radius * 0.5 / MAP_W * S, 7, S * 0.45);
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 1.2;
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
      mm.addEventListener('pointerdown', ev => {
        dragging = true;
        mm.setPointerCapture(ev.pointerId);
        jump(ev);
        AudioSys.play('click');
      });
      mm.addEventListener('pointermove', ev => { if (dragging) jump(ev); });
      mm.addEventListener('pointerup', () => { dragging = false; });
      mm.addEventListener('pointercancel', () => { dragging = false; });
    }
  },
};
