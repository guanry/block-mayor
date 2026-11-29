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
      statMoney: $('statMoney'), statHappy: $('statHappy'), statEmp: $('statEmp'),
      popVal: $('popVal'), happyVal: $('happyVal'), empVal: $('empVal'),
      spd: [$('spd0'), $('spd1'), $('spd2'), $('spd3')],
      btnTraffic: $('btnTraffic'), btnBudget: $('btnBudget'), btnStats: $('btnStats'),
      btnAch: $('btnAch'), btnHelp: $('btnHelp'), btnMute: $('btnMute'),
      toolbar: $('toolbar'), rciBox: null,
      minimap: $('minimap'), tooltip: $('tooltip'),
      panelBudget: $('panelBudget'), panelStats: $('panelStats'), panelAch: $('panelAch'),
      achGrid: $('achGrid'),
      taxSlider: $('taxSlider'), taxLabel: $('taxLabel'),
      toasts: $('toasts'),
      modalStart: $('modalStart'), modalHelp: $('modalHelp'),
      cityNameInput: $('cityNameInput'), btnStart: $('btnStart'), btnHelpClose: $('btnHelpClose'),
      incR: $('incR'), incC: $('incC'), incI: $('incI'), incT: $('incT'), expT: $('expT'), netT: $('netT'),
      vEdu: $('vEdu'), vHealth: $('vHealth'), vSafety: $('vSafety'), vLeisure: $('vLeisure'), vPol: $('vPol'), vCong: $('vCong'),
      bEdu: $('bEdu'), bHealth: $('bHealth'), bSafety: $('bSafety'), bLeisure: $('bLeisure'), bPol: $('bPol'), bCong: $('bCong'),
      powerT: $('powerT'), waterT: $('waterT'), jobsT: $('jobsT'), unempT: $('unempT'), bldT: $('bldT'),
    };
    this.mmCtx = this.els.minimap.getContext('2d');
    this.buildToolbar();
    this.buildAchievements();
    this.bindTop();
    return this;
  },

  /* ---------- 工具栏 ---------- */
  buildToolbar() {
    const bar = this.els.toolbar;
    bar.innerHTML = '';
    const icons = {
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
        const b = document.createElement('button');
        b.className = 'toolBtn';
        b.innerHTML = `<span class="icon">${icons[id] || '▪'}</span><span class="tname">${T.name}</span><span class="price">¥${T.cost}${T.shape === 'building' ? '' : '/格'}</span><span class="key">${T.key.toUpperCase()}</span>`;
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
    ti.querySelector('.ti-cost').textContent = `建造 ¥${T.cost}${unit}${up}`;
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
    /* 小地图点击跳转 */
    e.minimap.addEventListener('click', ev => {
      const r = e.minimap.getBoundingClientRect();
      const gx = Math.floor((ev.clientX - r.left) / r.width * MAP_W);
      const gy = Math.floor((ev.clientY - r.top) / r.height * MAP_H);
      World.focusTile(gx, gy);
      AudioSys.play('click');
    });
  },

  startGame() {
    AudioSys.init();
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
    e.popVal.textContent = city.stats.pop.toLocaleString('en-US');
    const hp = Math.round(city.happiness);
    e.happyVal.textContent = hp;
    e.happyVal.className = 'val ' + (hp >= 70 ? 'good' : hp >= 45 ? 'warn' : 'bad');
    const emp = Math.round(city.stats.employment * 100);
    e.empVal.textContent = emp + '%';
    e.empVal.style.color = emp >= 85 ? 'var(--green)' : emp >= 60 ? 'var(--gold)' : 'var(--red)';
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
    for (const t of c.tiles) {
      const b = t.bld;
      if (!b || b.offline > 0) continue;
      if (TOOLS[b.type] && TOOLS[b.type].power) powerCap += TOOLS[b.type].power;
      if (b.type === 'water_plant') waterCap += TOOLS.water_plant.water;
    }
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
    for (const a of ACHIEVEMENTS) {
      const d = document.getElementById('ach_' + a.id);
      if (!d) continue;
      const got = !!c.achievements[a.id];
      d.classList.toggle('locked', !got);
      d.querySelector('.ico').textContent = got ? '🏆' : '🔒';
    }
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

  /* ---------- Tooltip ---------- */
  showTooltip(text) {
    const tt = this.els.tooltip;
    if (!text) { tt.style.display = 'none'; return; }
    const lines = text.split('\n');
    tt.innerHTML = `<div class="tt-title">${lines[0]}</div>` + lines.slice(1).join('<br>');
    tt.style.display = 'block';
  },

  /* ---------- 小地图 ---------- */
  drawMinimap(city, heat) {
    const ctx = this.mmCtx, S = 148, n = MAP_W;
    const px = S / n;
    const M = PALETTE.minimap;
    ctx.fillStyle = '#10141f';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < n; x++) {
        const t = city.tiles[y * n + x];
        let c = M.grass;
        if (t.bld) c = t.bld.type === 'ruin' ? M.ruin : (t.bld.zone ? M.bld : M.bld);
        else if (t.road) c = heat && t.congestion > 0.25 ? M.burning : M.road;
        else if (t.zone) c = M[['', 'R', 'C', 'I'][t.zone]];
        else if (t.terrain === T_WATER) c = M.water;
        else if (t.terrain === T_TREE) c = M.tree;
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
    /* 相机位置 */
    const tx = (World.camera.target.x + MAP_W / 2) / MAP_W * S;
    const ty = (World.camera.target.z + MAP_H / 2) / MAP_H * S;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tx - 9, ty - 9, 18, 18);
  },
};
