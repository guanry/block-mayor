/* ============================================================
 * 方块市长 BLOCK MAYOR —— main.js
 * 输入（建造/相机/快捷键）、工具应用、主循环、系统集成
 * ============================================================ */
'use strict';

const SAVE_KEY = 'blockmayor.save', SAVE_META_KEY = 'blockmayor.saveMeta', SAVE_FLAG = 'blockmayor.loadOnBoot';

const Main = {
  city: null, traffic: null,
  started: false, speed: 1,
  monthProgress: 0.30,          // 0..1，月结算进度（MONTH_SECONDS）
  dayProgress: 0.30,            // 0..1，昼夜循环相位（0.25=正午，与月份无关；dayLen 秒一圈）
  tool: null,
  view: null,                  // 覆盖视图：null/traffic/power/water/value/pollution
  cityDirty: false,
  _hoverKey: '', _simPending: false,   // 悬停预览缓存键 / 拖画后待重算
  _keys: {}, _drag: null, _lastHover: 0, _hudT: 0, _mmT: 0, _heatT: 0,
  _carSyncState: '', _carSyncDirty: true,   // 车辆同步：上次状态 / 是否需要强制重同步

  /* ============================================================
   * 启动
   * ============================================================ */
  boot() {
    UI.init();
    /* 读档走"刷新页面 + 启动时载入"：地形/水面网格在 World.init 时按存档一次建好 */
    let loaded = null;
    try {
      if (sessionStorage.getItem(SAVE_FLAG)) {
        sessionStorage.removeItem(SAVE_FLAG);
        loaded = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
        if (loaded) this.city = City.fromSave(loaded.city);
      }
    } catch (err) {
      console.error('[save] 读档失败', err);
      this._loadError = String(err.message || err);
      loaded = null;
    }
    if (!this.city) this.city = new City((Math.random() * 0xffffffff) >>> 0);
    World.init(UI.els.canvas, this.city);
    this._era = cityEra(this.city.level);
    if (this._era) UI.buildCatalog();       // 读档进入后期时代：图鉴缩略图用当前时代外观
    FX.init(World);
    this.traffic = new TrafficManager(this.city);
    this.airTraffic = new AirTrafficManager(this.city);
    this.citizenMgr = new CitizenManager(this.city);
    this.bindInput();
    Photo.init();
    this.selectTool('inspect');
    UI.refreshHUD(this.city);
    UI.refreshRCI(this.city);
    UI.drawMinimap(this.city, false);
    World.engine.runRenderLoop(() => this.tick());
    window.addEventListener('resize', () => World.engine.resize());
    window.addEventListener('beforeunload', () => { if (this.started && !this._skipAutosave) this.save(true); });
    if (loaded) this.resumeFrom(loaded);
    else if (this._loadError) UI.toast('⚠️', TR('存档读取失败，已开新城：') + this._loadError, 'bad');
    UI.refreshSaveInfo();
  },

  /* ============================================================
   * 存档 / 读档（localStorage；每月月结与关闭页面时自动保存）
   * ============================================================ */
  save(silent) {
    if (!this.started) return false;
    const c = this.city;
    const data = {
      city: c.toSave(),
      name: UI.els.cityName.textContent,
      ui: { history: UI.history, log: UI.log.slice(0, 50) },
      cam: { a: World.camera.alpha, b: World.camera.beta, r: World.camera.radius, x: World.camera.target.x, z: World.camera.target.z },
      savedAt: Date.now(),
    };
    const meta = { name: data.name, date: `${c.year}.${String(c.month || 1).padStart(2, '0')}`, pop: c.stats.pop || 0, level: c.level, savedAt: data.savedAt };
    /* 两个 key 分两次写，中间可能因配额不足失败。任一步失败都必须回滚，
       否则会出现"主存档已更新、meta 还是旧日期/人口"的半截状态。 */
    const prevSave = localStorage.getItem(SAVE_KEY);
    const prevMeta = localStorage.getItem(SAVE_META_KEY);
    const restore = () => {
      try {
        if (prevSave == null) localStorage.removeItem(SAVE_KEY); else localStorage.setItem(SAVE_KEY, prevSave);
        if (prevMeta == null) localStorage.removeItem(SAVE_META_KEY); else localStorage.setItem(SAVE_META_KEY, prevMeta);
      } catch (e) { /* 配额已满时连回滚都写不进去，尽力而为 */ }
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      localStorage.setItem(SAVE_META_KEY, JSON.stringify(meta));
    } catch (err) {
      restore();
      UI.refreshSaveInfo();
      UI.toast('⚠️', TR('保存失败：浏览器存储空间不足或被禁用'), 'bad');
      return false;
    }
    UI.refreshSaveInfo();
    if (!silent) UI.toast('💾', TR('已保存：{0} · {1}', meta.name, meta.date), 'good');
    return true;
  },
  saveMeta() {
    try { return JSON.parse(localStorage.getItem(SAVE_META_KEY) || 'null'); } catch (e) { return null; }
  },
  /* 读档：打标记后刷新，启动时由 boot 载入 */
  loadSave() {
    if (!this.saveMeta()) { UI.toast('📂', TR('还没有存档'), 'bad'); return; }
    sessionStorage.setItem(SAVE_FLAG, '1');
    this._skipAutosave = true;
    location.reload();
  },
  deleteSave() {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(SAVE_META_KEY);
    UI.refreshSaveInfo();
    UI.toast('🗑️', TR('存档已删除'));
  },
  /* 读档后直接进入游戏（跳过开局引导），恢复趋势/消息与镜头 */
  resumeFrom(d) {
    const c = this.city;
    UI.els.cityName.textContent = d.name || TR('新城');
    UI.els.cityNameInput.value = d.name || TR('新城');
    UI.els.modalStart.style.display = 'none';
    UI.restore(d.ui || {});
    if (d.cam) {
      const cam = World.camera;
      cam.alpha = d.cam.a; cam.beta = d.cam.b; cam.radius = d.cam.r;
      cam.target.x = d.cam.x; cam.target.z = d.cam.z;
    }
    World.applyLevelVisuals(c.level);
    this._prevPop = c.stats.pop;
    this.started = true;
    this.setSpeed(1);
    this.cityDirty = true;
    /* 浏览器要求用户手势后才能出声：第一次点击时再启动音频 */
    const startAudio = () => {
      window.removeEventListener('pointerdown', startAudio);
      AudioSys.init();
      if (AudioSys.setVolume) AudioSys.setVolume(UI.settings.vol);
      AudioSys.startMusic();
    };
    window.addEventListener('pointerdown', startAudio);
    UI.toast('📂', TR('已读取存档：{0} · {1}.{2} · 人口 {3}', d.name, c.year, String(c.month || 1).padStart(2, '0'), (c.stats.pop || 0).toLocaleString('en-US')), 'good');
  },

  onRocketLaunch(gx, gy) {
    UI.toast('🚀', TR('火箭发射！穿梭班次已离港，目的地：近地轨道'), 'gold');
    this.cityDirty = true;
  },

  start() {
    this.started = true;
    this.setSpeed(1);
    UI.toast('🎉', TR('{0} 市正式挂牌！先修路，再通电通水，市民会闻讯而来', UI.els.cityName.textContent), 'gold');
  },

  /* ============================================================
   * 工具
   * ============================================================ */
  selectTool(id) {
    const T = TOOLS[id];
    if (T && T.levelReq && this.city.level < T.levelReq) {
      const cd = CITY_LEVELS[T.levelReq - 1];
      UI.toast('🔒', TR('{0} 需要【{1}】（人口 {2}+）解锁', T.name, cd.name, cd.pop), 'bad');
      AudioSys.play('error');
      return;
    }
    AudioSys.play('click');
    this.tool = id;
    UI.selectToolBtn(id);
    this.clearOverlay();
    /* 浏览模式用手型光标，建造模式用准星 */
    if (UI.els.canvas) UI.els.canvas.style.cursor = id === 'inspect' ? 'grab' : 'crosshair';
  },

  setSpeed(i) {
    this.speed = i;
    this.city.speed = i;
    UI.els.spd.forEach((b, k) => b.classList.toggle('active', k === i));
  },

  /* 覆盖视图（3D 场景 + 小地图 + 顶栏按钮同步） */
  setView(v) {
    this.view = v || null;
    World.setOverlay(this.view);
    UI.setView(this.view);
    UI.drawMinimap(this.city, this.view);
  },
  toggleHeatView() { this.setView(this.view === 'traffic' ? null : 'traffic'); },

  /* 定位到地块：镜头移过去 + 落点闪光 */
  locate(x, y) {
    if (x === undefined || y === undefined) return;
    World.focusTile(x, y);
    World.setFlash(x, y);
  },

  /* 建造一格 */
  applyTool(gx, gy) {
    if (this.tool === 'inspect') return false;
    const city = this.city;
    const chk = city.canPlace(this.tool, gx, gy);
    if (!chk.ok) {
      /* 非法落点：红色闪光提示，不再静默（拖画连续失败时声音限频） */
      World.setFlash(gx, gy, true);
      const now = performance.now();
      if (now - (this._lastBadSnd || 0) > 250) { this._lastBadSnd = now; AudioSys.play('error'); }
      return false;
    }
    const T = TOOLS[this.tool];
    if (city.money < T.cost) {
      AudioSys.play('error');
      const now = performance.now();
      if (now - (this._lastPoorToast || 0) > 1500) { this._lastPoorToast = now; UI.toast('💰', TR('资金不足：{0}需要 ¥{1}', T.name, T.cost.toLocaleString('en-US')), 'bad'); }
      return false;
    }
    /* 拖画（道路/分区/推土机）每格都全量重算路网+覆盖+统计会很卡：
       拖画中只记账，松手（flushSim）后一次 fullSim；单点建造仍即时重算 */
    const painting = !!(this._drag && this._drag.mode === 'paint');
    city._deferNet = painting;
    const ok = city.place(this.tool, gx, gy);
    city._deferNet = false;
    if (!ok) return false;
    if (painting) this._simPending = true; else city.fullSim();
    this._hoverKey = '';
    this.cityDirty = true;
    World.setFlash(gx, gy);   // 建造落点闪光（低视角下明确位置）
    if (this.tool === 'bulldoze') { AudioSys.play('bulldoze'); FX.rubbleBurst(gx, gy); }
    else if (T.shape === 'zone') { AudioSys.play('zone'); }
    else { AudioSys.play('build'); FX.buildDust(gx, gy); }
    if (!painting) { UI.refreshHUD(city); UI.refreshRCI(city); }
    return true;
  },

  /* 拖画结束：补做被推迟的全量重算 */
  flushSim() {
    if (!this._simPending) return;
    this._simPending = false;
    this.city.fullSim();
    this.cityDirty = true;
    UI.refreshHUD(this.city);
    UI.refreshRCI(this.city);
  },

  /* ============================================================
   * 输入绑定
   * ============================================================ */
  bindInput() {
    const cv = UI.els.canvas;
    cv.addEventListener('contextmenu', e => e.preventDefault());

    cv.addEventListener('pointerdown', e => {
      AudioSys.init();
      cv.setPointerCapture(e.pointerId);
      /* 诊断日志：真实点击坐标与拾取结果（定位坐标映射问题） */
      try {
        const dt = World.pickTile(e.clientX, e.clientY);
        (window.__clickLog = window.__clickLog || []).push({
          clientX: e.clientX, clientY: e.clientY,
          rectL: cv.getBoundingClientRect().left, rectT: cv.getBoundingClientRect().top,
          rectW: cv.getBoundingClientRect().width,
          dpr: window.devicePixelRatio, hw: World.engine.getHardwareScalingLevel(),
          tool: this.tool, picked: dt ? [dt.x, dt.y] : null,
        });
        if (window.__clickLog.length > 30) window.__clickLog.shift();
      } catch (err) {}
      if (e.button === 2) this._drag = { mode: 'orbit', x: e.clientX, y: e.clientY };
      else if (e.button === 1 || (e.button === 0 && (this._keys[' '] || this.tool === 'inspect'))) this._drag = { mode: 'pan', x: e.clientX, y: e.clientY };
      else if (e.button === 0 && this.tool) {
        const t = World.pickTile(e.clientX, e.clientY);
        if (t) {
          const shape = TOOLS[this.tool].shape;
          if (shape === 'road' || shape === 'zone' || shape === 'bulldoze') {
            this._drag = { mode: 'paint', painted: new Set(), last: t };
            this.paintTile(t, this._drag.painted);
          } else {
            this.applyTool(t.x, t.y);
          }
          /* 点击瞬间把预览对齐到实际落点，避免上一次 move 的旧绿块留在别处 */
          this.hover(e.clientX, e.clientY);
        }
      }
      if (this._drag && this._drag.mode !== 'paint') cv.style.cursor = 'grabbing';
    });

    /* 鼠标移出 3D 画布（移到面板、菜单、按钮上）：收起悬停提示和放置预览 */
    cv.addEventListener('pointerleave', () => {
      if (this._drag && this._drag.mode === 'paint') return;
      UI.showTooltip(''); this.clearOverlay();
    });
    cv.addEventListener('pointermove', e => {
      this._lastClient = { x: e.clientX, y: e.clientY };
      const d = this._drag;
      if (d) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (d.mode === 'orbit') World.camOrbit(dx, dy);
        else if (d.mode === 'pan') World.camPanDrag(dx, dy);
        d.x = e.clientX; d.y = e.clientY;
        if (d.mode === 'paint') {
          const t = World.pickTile(e.clientX, e.clientY);
          if (t) {
            /* 线性插值补齐拖画路径中间格（pointermove 事件稀疏时防漏格） */
            if (!d.last) d.last = t;
            const steps = Math.max(Math.abs(t.x - d.last.x), Math.abs(t.y - d.last.y), 1);
            for (let s = 1; s <= steps; s++) {
              const ix = Math.round(d.last.x + (t.x - d.last.x) * s / steps);
              const iy = Math.round(d.last.y + (t.y - d.last.y) * s / steps);
              this.paintTile({ x: ix, y: iy }, d.painted);
            }
            d.last = t;
          }
        }
      } else {
        this.hover(e.clientX, e.clientY);
      }
    });

    window.addEventListener('pointerup', e => {
      this._drag = null;
      this.flushSim();
      cv.style.cursor = this.tool === 'inspect' ? 'grab' : 'crosshair';
      UI.updatePaintCost(0);
      /* 拖画/点击结束后立刻刷新悬停预览，清掉停留在旧位置的绿/红块 */
      this._lastHover = 0;
      const p = this._lastClient;
      if (p) this.hover(p.x, p.y);
    });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      World.camZoom(e.deltaY);
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      this._keys[e.key] = true;
      if (Photo.onKey(e)) return;           // 拍照模式：只留镜头键，其余快捷键交给拍照工具条
      const k = e.key.toLowerCase();
      /* Esc 依次关闭：弹窗 → 下拉/面板/子菜单 → 当前工具 */
      if (e.key === 'Escape') {
        if (!UI.handleEscape() && this.tool !== 'inspect') this.selectTool('inspect');
        return;
      }
      if (e.key === 'F3') { e.preventDefault(); UI.toggleDebug(); return; }
      if (UI.els.modalStart.style.display !== 'none') return;   // 开局引导时不响应快捷键
      /* 工具快捷键 */
      for (const id in TOOLS) {
        if (TOOLS[id].key === k) { this.selectTool(id); AudioSys.play('click'); return; }
      }
      if (k === ',') World.camera.alpha -= 0.15;
      if (k === '.') World.camera.alpha += 0.15;
      if (e.key === 'Home') { World.resetCamera(); UI.toast('🎥', TR('已回到开局视角')); }
      if (k === 'p') { UI.toggleCatalog(); AudioSys.play('click'); }
      if (k === 'f') { Photo.enter(); return; }
      if (k === 'h') this.toggleHeatView();
      if (k === 'o') UI.cycleView();
      if (e.key === 'F2') { this.setSpeed(this.speed === 0 ? 1 : 0); }
    });
    window.addEventListener('keyup', e => { this._keys[e.key] = false; });
    window.addEventListener('pointercancel', () => { this._drag = null; this.flushSim(); });
    window.addEventListener('blur', () => { this._drag = null; this.flushSim(); });
  },

  /* 拖画去重 */
  paintTile(t, painted) {
    const key = t.x + ',' + t.y;
    if (painted.has(key)) return;
    painted.add(key);
    if (this.applyTool(t.x, t.y) && this._drag) {
      this._drag.okCount = (this._drag.okCount || 0) + 1;
      const T = TOOLS[this.tool];
      UI.updatePaintCost(this._drag.okCount, this._drag.okCount * T.cost);
    }
  },

  /* 悬停：预览 + 信息（不节流——节流会丢掉最后一次 move，预览停在旧位置，看起来像"点偏了"） */
  hover(px, py) {
    if (Photo.active) return;            // 拍照模式不显示悬停信息
    const t = World.pickTile(px, py);
    if (!t) { this.clearOverlay(); UI.showTooltip(''); return; }
    UI.showTooltip(this.city.tileInfo(t.x, t.y), px, py);
    if (!this.tool || this.tool === 'inspect') { this.clearOverlay(); return; }
    /* 预览只取决于（工具, 地块）：鼠标仍在同一格内移动时不重算（建造/地图变化会清掉 _hoverKey） */
    const key = this.tool + ':' + t.x + ',' + t.y;
    if (key === this._hoverKey) return;
    this._hoverKey = key;
    const T = TOOLS[this.tool];
    const okList = [], badList = [], fillList = [], fillSet = new Set();
    const canPlace = this.city.canPlace(this.tool, t.x, t.y).ok;
    if (T.footprint && T.footprint.length > 1) {
      /* 多格建筑：预览按邻路自动旋转后的实际占格，让用户看清会朝哪边展开 */
      const foot = this.city.resolveFoot(this.tool, t.x, t.y) || T.footprint;
      for (const [fx, fy] of foot) {
        const px = t.x + fx, py = t.y + fy;
        if (px < 0 || py < 0 || px >= MAP_W || py >= MAP_H) continue;
        (canPlace ? okList : badList).push([px, py]);
        fillList.push([px, py]); fillSet.add(py * MAP_W + px);
      }
    } else {
      (canPlace ? okList : badList).push([t.x, t.y]);
    }
    if (T.radius) {
      /* 服务建筑：叠加覆盖圈（边缘亮线 + 内部淡填充）；占地格用 Set 去重（原来是逐格 some()，半径 18 时每次移动约 50 万次比较） */
      const R = T.radius;
      for (let y = Math.max(0, t.y - R); y <= Math.min(MAP_H - 1, t.y + R); y++) {
        for (let x = Math.max(0, t.x - R); x <= Math.min(MAP_W - 1, t.x + R); x++) {
          const d = Math.hypot(x - t.x, y - t.y);
          if (d <= R && !fillSet.has(y * MAP_W + x)) fillList.push([x, y]);
          if (Math.abs(d - R) < 0.55) okList.push([x, y]);
        }
      }
    }
    World.syncOverlay(okList, badList, fillList);
  },
  clearOverlay() { this._hoverKey = ''; World.syncOverlay([], [], []); },

  /* ============================================================
   * 主循环
   * ============================================================ */
  tick() {
    const dt = Math.min(World.engine.getDeltaTime() / 1000, 0.1);
    const city = this.city;

    /* 时间与月度模拟 */
    /* 月份与昼夜分开计时：月结算按 MONTH_SECONDS，昼夜按设置里的"一天时长"，都随游戏速度加速 */
    const dayLen = (typeof UI !== 'undefined' && UI.settings && +UI.settings.dayLen) || DAY_SECONDS;
    const step = dt * (this.started ? this.speed : 1);
    this.monthProgress += step / MONTH_SECONDS;
    if (this.monthProgress >= 1) {
      this.monthProgress -= 1;
      if (this.started && this.speed > 0) this.monthTick();
    }
    /* 开局引导期间停在上午（不让新玩家第一眼看到黑夜） */
    if (this.started) this.dayProgress = (this.dayProgress + step / dayLen) % 1;
    Photo.update(dt);                  // 拍照模式：定格时刻 / 环绕运镜
    World.updateDayNight(this.dayProgress);

    /* 交通（含拥堵回写）
       暂停时车辆位置不变，没必要每帧重算 thin instance 矩阵；
       仅在模拟运行、开局状态切换、或城市网格重建过后同步一次。 */
    const carState = this.started ? 'on' : 'off';
    if ((this.started && this.speed > 0) || this._carSyncState !== carState || this._carSyncDirty) {
      World.syncCars(this.started ? this.traffic.cars : []);
      this._carSyncState = carState;
      this._carSyncDirty = false;
    }
    /* 航空：航班起降 */
    /* 暂停时飞机停在原处（只停更新，照常绘制） */
    if (this.started && this.speed > 0) this.airTraffic.update(dt * this.speed);
    World.syncPlanes(this.started ? this.airTraffic.planes : []);
    /* 火箭发射循环（不受暂停影响——远景演出） */
    World.updateRocket(dt);
    World.updateWind(dt);
    World.updateVoxAnims(dt);          // 体素建筑：旗帜 / 光环 / 无人机
    World.updateTerrain(dt);           // 水面流动
    World.updateShadows(dt);
    /* 季节与天气：检测变化 → 应用视觉/音效；雨雪粒子 */
    if (city.season !== this._lastSeason) {
      this._lastSeason = city.season;
      World.applySeason(city.season);
      this.cityDirty = true;      // 树木换季重绘
    }
    if (city.weather.type !== this._lastWeather) {
      this._lastWeather = city.weather.type;
      World.applyWeather(city.weather.type);
    }
    World.updatePrecip(dt);
    World.updateFlash(dt);
    /* 雨雪天路面湿滑：车辆减速 */
    const wf = (WEATHER_INFO[city.weather.type] || WEATHER_INFO.clear).trafficMul;
    if (this.started && this.speed > 0) {
      this.traffic.update(dt * this.speed * wf);
      /* 市民小人 */
      this.citizenMgr.update(dt * this.speed);
    }
    World.syncCitizens(this.citizenMgr.citizens, performance.now() / 1000);

    /* 火焰粒子 */
    if (city.burning.size) {
      for (const i of city.burning) {
        const t = city.tiles[i];
        FX.fireTile(t.x, t.y, dt);
      }
      if (this._hudT % 0.9 < dt) this.cityDirty = true;   // 着火色同步
    }
    FX.coalSmoke(dt);
    FX.update(dt);

    /* 城市重 sync（每帧最多一次） */
    if (this._simPending && !this._drag) this.flushSim();   // 兜底：拖画没有正常收尾时
    if (this.cityDirty) {
      this.cityDirty = false;
      this._hoverKey = '';
      World.syncCity();
      this._carSyncDirty = true;      // 车辆 thin instance 模板随城市重建，需要补一次同步
      UI.drawMinimap(city, this.view);
    }

    /* 热力视图低频刷新 */
    if (this.view) {
      this._heatT += dt;
      if (this._heatT > (this.view === 'traffic' ? 0.5 : 1.5)) { this._heatT = 0; this.cityDirty = true; }
    }

    /* 键盘平移相机 */
    const k = this._keys;
    const pan = 24 * dt * (World.camera.radius / 34);
    if (k['ArrowUp'] || k['ArrowDown'] || k['ArrowLeft'] || k['ArrowRight']) {
      const A = World.camAxes();                       // 屏幕正上 / 正右在地面上的方向
      if (k['ArrowUp']) World.camPanDir(A.fx, A.fz, pan);
      if (k['ArrowDown']) World.camPanDir(-A.fx, -A.fz, pan);
      if (k['ArrowLeft']) World.camPanDir(-A.rx, -A.rz, pan);
      if (k['ArrowRight']) World.camPanDir(A.rx, A.rz, pan);
    }

    /* HUD 低频刷新 */
    this._hudT += dt;
    if (this._hudT > 0.25) {
      this._hudT = 0;
      UI.refreshHUD(city);
      UI.refreshRCI(city);
      if (UI.els.panelStats.classList.contains('show')) UI.refreshStats();
      if (UI.els.panelBudget.classList.contains('show')) UI.refreshBudget();
      if (UI.settings.debug) UI.els.fps.textContent = World.engine.getFps().toFixed(0) + ' FPS';
    }
    /* 小地图 */
    this._mmT += dt;
    if (this._mmT > 1) { this._mmT = 0; UI.drawMinimap(city, this.view); }

    World.scene.render();
    Photo.afterRender();               // 拍照：渲染完的这一帧立刻读画布
  },

  /* ============================================================
   * 月度结算
   * ============================================================ */
  monthTick() {
    const city = this.city;
    const st = city.simulateMonth();
    this.cityDirty = true;
    UI.refreshHUD(city);
    UI.refreshRCI(city);
    UI.noteMonthEnd(city);
    UI.drainEvents(city);
    /* 每季度一份月报（不打断操作） */
    const popDelta = st.pop - (this._prevPop === undefined ? st.pop : this._prevPop);
    this._prevPop = st.pop;
    if (city.month % 3 === 0) {
      UI.showMonthBrief({
        date: `${city.year}.${String(city.month).padStart(2, '0')}`,
        income: Math.round(st.income), expense: Math.round(st.expense), net: Math.round(st.net),
        pop: st.pop, popDelta,
      });
    }
    AudioSys.play('month');
    /* 城市进化：彩屑 + 音效 + 视觉升级 */
    if (city._levelChanged) {
      FX.levelBurst(city.hall.x, city.hall.y);
      AudioSys.play(city._levelChanged === 'up' ? 'levelup' : 'leveldown');
      World.applyLevelVisuals(city.level);
      city._levelChanged = null;
      /* 跨入新时代：学校等公共建筑一起换装，每座放一次彩屑 */
      const era = cityEra(city.level);
      if (era !== this._era) {
        const up = era > this._era;
        this._era = era;
        let n = 0;
        for (const t of city.tiles) {
          if (!t.bld || !ERA_TYPES.has(t.bld.type)) continue;
          const [cx, cy] = World._footCenter(t);
          FX.levelBurst(cx, cy); n++;
        }
        UI.buildCatalog();                     // 图鉴缩略图换成新时代外观
        if (up) UI.toast(ERAS[era].icon, TR('城市进入【{0}】时代{1}', ERAS[era].name, n ? TR('，{0} 座公共建筑焕然一新', n) : ''), 'gold');
      }
    }
    /* 灾害警报音 */
    for (const ev of city.events) {
      if (ev.icon === '🔥' || ev.icon === '⚡' || ev.icon === '🦠') { AudioSys.play('alarm'); break; }
    }
    if (st.net > 0 && city.money > 0 && city.stats.pop > 50 && Math.random() < 0.5) AudioSys.play('cash');
    this.save(true);   // 每月自动保存
    return st;
  },
};

/* 启动 */
window.addEventListener('DOMContentLoaded', () => Main.boot());
