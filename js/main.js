/* ============================================================
 * 方块市长 BLOCK MAYOR —— main.js
 * 输入（建造/相机/快捷键）、工具应用、主循环、系统集成
 * ============================================================ */
'use strict';

const Main = {
  city: null, traffic: null,
  started: false, speed: 1,
  monthProgress: 0.30,          // 0..1，一昼夜=一月
  tool: null,
  heatView: false,
  cityDirty: false,
  _keys: {}, _drag: null, _lastHover: 0, _hudT: 0, _mmT: 0, _heatT: 0,

  /* ============================================================
   * 启动
   * ============================================================ */
  boot() {
    UI.init();
    this.city = new City((Math.random() * 0xffffffff) >>> 0);
    World.init(UI.els.canvas, this.city);
    FX.init(World);
    this.traffic = new TrafficManager(this.city);
    this.airTraffic = new AirTrafficManager(this.city);
    this.citizenMgr = new CitizenManager(this.city);
    /* 外部 GLB 模型开关：false = 全部使用程序化体素（统一方块风、零外部资源加载）
       想恢复 Kenney 模型，把这里改成 true 即可 */
    const USE_GLB = false;
    if (USE_GLB) {
      Models.onProgress = (n, total) => {
        const chip = document.getElementById('assetChip');
        const ok = n - Models.failed;
        if (chip) {
          chip.textContent = `🧱 ${ok}/${total}` + (n === total && Models.failed ? ' ⚠' : '');
          chip.style.color = (n === total && Models.failed) ? 'var(--red)' : 'var(--text-mute)';
        }
        if (n === total) {
          if (Models.failed) {
            UI.toast('⚠️', `模型加载失败 ${Models.failed}/${total}，已回落程序化方块（F12 控制台看原因）`, 'bad');
          } else {
            UI.toast('📦', `模型库加载完成（${total} 个 Kenney 模型）`, 'good');
          }
          this.cityDirty = true;
        }
      };
      Models.init(World.scene);
      /* file:// 打开时浏览器会拦截 GLB，模型必然回落 */
      if (location.protocol === 'file:') {
        UI.toast('⚠️', '当前是 file:// 打开，模型会被浏览器拦截；请双击 start.bat 或运行 python server.py', 'bad');
      }
    } else {
      const chip = document.getElementById('assetChip');
      if (chip) chip.textContent = '🧱 程序化';
    }
    this.bindInput();
    this.selectTool('inspect');
    UI.refreshHUD(this.city);
    UI.refreshRCI(this.city);
    UI.drawMinimap(this.city, false);
    World.engine.runRenderLoop(() => this.tick());
    window.addEventListener('resize', () => World.engine.resize());
  },

  onRocketLaunch(gx, gy) {
    UI.toast('🚀', '火箭发射！穿梭班次已离港，目的地：近地轨道', 'gold');
    this.cityDirty = true;
  },

  start() {
    this.started = true;
    this.setSpeed(1);
    UI.toast('🎉', `${UI.els.cityName.textContent} 市正式挂牌！先修路，再通电通水，市民会闻讯而来`, 'gold');
  },

  /* ============================================================
   * 工具
   * ============================================================ */
  selectTool(id) {
    const T = TOOLS[id];
    if (T && T.levelReq && this.city.level < T.levelReq) {
      const cd = CITY_LEVELS[T.levelReq - 1];
      UI.toast('🔒', `${T.name} 需要【${cd.name}】（人口 ${cd.pop}+）解锁`, 'bad');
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

  toggleHeatView() {
    this.heatView = !this.heatView;
    World.setHeatView(this.heatView);
    UI.els.btnTraffic.classList.toggle('active', this.heatView);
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
    if (city.money < T.cost) { AudioSys.play('error'); UI.toast('💰', '资金不足！', 'bad'); return false; }
    const ok = city.place(this.tool, gx, gy);
    if (!ok) return false;
    city.fullSim();
    this.cityDirty = true;
    World.setFlash(gx, gy);   // 建造落点闪光（低视角下明确位置）
    if (this.tool === 'bulldoze') { AudioSys.play('bulldoze'); FX.rubbleBurst(gx, gy); }
    else if (T.shape === 'zone') { AudioSys.play('zone'); }
    else { AudioSys.play('build'); FX.buildDust(gx, gy); }
    UI.refreshHUD(city);
    UI.refreshRCI(city);
    return true;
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
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        UI.closePanels();
        UI.els.modalHelp.style.display = 'none';
        this.selectTool('inspect');   // Esc = 回到浏览模式
        return;
      }
      /* 工具快捷键 */
      for (const id in TOOLS) {
        if (TOOLS[id].key === k) { this.selectTool(id); AudioSys.play('click'); return; }
      }
      if (k === ',') World.camera.alpha -= 0.15;
      if (k === '.') World.camera.alpha += 0.15;
      if (e.key === 'Home') { World.resetCamera(); UI.toast('已回到开局视角', 'info'); }
      if (k === 'p') { UI.toggleCatalog(); AudioSys.play('click'); }
      if (k === 'h') this.toggleHeatView();
      if (e.key === 'F2') { this.setSpeed(this.speed === 0 ? 1 : 0); }
    });
    window.addEventListener('keyup', e => { this._keys[e.key] = false; });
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
    const t = World.pickTile(px, py);
    if (!t) { this.clearOverlay(); UI.showTooltip(''); return; }
    UI.showTooltip(this.city.tileInfo(t.x, t.y), px, py);
    if (!this.tool || this.tool === 'inspect') { this.clearOverlay(); return; }
    const T = TOOLS[this.tool];
    const okList = [], badList = [], fillList = [];
    const canPlace = this.city.canPlace(this.tool, t.x, t.y).ok;
    if (T.footprint && T.footprint.length > 1) {
      /* 多格建筑：预览按邻路自动旋转后的实际占格，让用户看清会朝哪边展开 */
      const foot = this.city.resolveFoot(this.tool, t.x, t.y) || T.footprint;
      for (const [fx, fy] of foot) {
        const px = t.x + fx, py = t.y + fy;
        if (px < 0 || py < 0 || px >= MAP_W || py >= MAP_H) continue;
        (canPlace ? okList : badList).push([px, py]);
        fillList.push([px, py]);
      }
    } else {
      (canPlace ? okList : badList).push([t.x, t.y]);
    }
    if (T.radius) {
      /* 服务建筑：叠加覆盖圈（边缘亮线 + 内部淡填充） */
      const R = T.radius;
      for (let y = Math.max(0, t.y - R); y <= Math.min(MAP_H - 1, t.y + R); y++) {
        for (let x = Math.max(0, t.x - R); x <= Math.min(MAP_W - 1, t.x + R); x++) {
          const d = Math.hypot(x - t.x, y - t.y);
          if (d <= R && !fillList.some(([fx, fy]) => fx === x && fy === y)) fillList.push([x, y]);
          if (Math.abs(d - R) < 0.55) okList.push([x, y]);
        }
      }
    }
    World.syncOverlay(okList, badList, fillList);
  },
  clearOverlay() { World.syncOverlay([], [], []); },

  /* ============================================================
   * 主循环
   * ============================================================ */
  tick() {
    const dt = Math.min(World.engine.getDeltaTime() / 1000, 0.1);
    const city = this.city;
    const spd = this.started ? this.speed : 0;

    /* 时间与月度模拟 */
    const adv = dt * (this.started ? this.speed : 1) / MONTH_SECONDS;
    this.monthProgress += adv;
    if (this.monthProgress >= 1) {
      this.monthProgress -= 1;
      if (this.started && this.speed > 0) this.monthTick();
    }
    World.updateDayNight(this.monthProgress);

    /* 交通（含拥堵回写） */
    if (this.started) {
      World.syncCars(this.traffic.cars);
    } else {
      World.syncCars([]);
    }
    /* 航空：航班起降 */
    if (this.started && this.speed > 0) {
      this.airTraffic.update(dt * this.speed);
      World.syncPlanes(this.airTraffic.planes);
    } else {
      World.syncPlanes([]);
    }
    /* 火箭发射循环（不受暂停影响——远景演出） */
    World.updateRocket(dt);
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
    FX.coalSmoke(city, dt);
    FX.update(dt);

    /* 城市重 sync（每帧最多一次） */
    if (this.cityDirty) {
      this.cityDirty = false;
      World.syncCity();
      UI.drawMinimap(city, this.heatView);
    }

    /* 热力视图低频刷新 */
    if (this.heatView) {
      this._heatT += dt;
      if (this._heatT > 0.5) { this._heatT = 0; this.cityDirty = true; }
    }

    /* 键盘平移相机 */
    const k = this._keys;
    const pan = 24 * dt * (World.camera.radius / 34);
    if (k['ArrowUp']) World.camPanDir(Math.sin(World.camera.alpha), Math.cos(World.camera.alpha), pan);
    if (k['ArrowDown']) World.camPanDir(-Math.sin(World.camera.alpha), -Math.cos(World.camera.alpha), pan);
    if (k['ArrowLeft']) World.camPanDir(-Math.cos(World.camera.alpha), Math.sin(World.camera.alpha), pan);
    if (k['ArrowRight']) World.camPanDir(Math.cos(World.camera.alpha), -Math.sin(World.camera.alpha), pan);

    /* HUD 低频刷新 */
    this._hudT += dt;
    if (this._hudT > 0.25) {
      this._hudT = 0;
      UI.refreshHUD(city);
      UI.refreshRCI(city);
      if (UI.els.panelStats.classList.contains('show')) UI.refreshStats();
      if (UI.els.panelBudget.classList.contains('show')) UI.refreshBudget();
      UI.els.fps.textContent = World.engine.getFps().toFixed(0) + ' FPS';
    }
    /* 小地图 */
    this._mmT += dt;
    if (this._mmT > 1) { this._mmT = 0; UI.drawMinimap(city, this.heatView); }

    World.scene.render();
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
    }
    /* 灾害警报音 */
    for (const ev of city.events) {
      if (ev.icon === '🔥' || ev.icon === '⚡' || ev.icon === '🦠') { AudioSys.play('alarm'); break; }
    }
    if (st.net > 0 && city.money > 0 && city.stats.pop > 50 && Math.random() < 0.5) AudioSys.play('cash');
    return st;
  },
};

/* 启动 */
window.addEventListener('DOMContentLoaded', () => Main.boot());
