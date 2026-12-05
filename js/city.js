/* ============================================================
 * 方块市长 BLOCK MAYOR —— city.js
 * 城市模拟核心：网格、放置规则、路网水电、RCI 需求、
 * 生长升级、幸福度/地价、预算、灾害、成就
 * 【纯逻辑，不依赖 BABYLON，可在 Node 下单测】
 * ============================================================ */
'use strict';

/* ---------- 随机数 ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
/* 2D 值噪声（双线性，两八度） */
function valueNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const s = t => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed) {
  return valueNoise(x, y, seed) * 0.62 + valueNoise(x * 2.7, y * 2.7, seed ^ 0x9e37) * 0.38;
}

/* 消耗量表（服务建筑水电） */
const SVC_USE = {
  hall: 0, power_coal: 0, power_wind: 0, solar: 0, water_plant: 0, park: 0,
  school: 30, hospital: 35, police: 20, fire: 20, plaza: 10, landmark: 18,
  airport: 150, spaceport: 220,
};
SVC_USE.water = { school: 20, hospital: 25, police: 10, fire: 15, plaza: 6, landmark: 12, airport: 100, spaceport: 130 };

/* ============================================================ */
class City {
  constructor(seed) {
    this.seed = seed >>> 0 || 20261128;
    this.rng = mulberry32(this.seed);
    this.tiles = new Array(TILE_COUNT);
    this.money = START_MONEY;
    this.month = 0;               // 从 0 起；1 年 = 12 月
    this.year = 2027;
    this.taxRate = ECON.taxDefault;
    this.speed = 1;
    this.happiness = 55;
    this.level = 1;                 // 城市进化等级 1~7
    this._levelChanged = null;      // 本月是否升降级（up/down，供特效）
    this.season = 0;                // 0春 1夏 2秋 3冬
    this.weather = { type: 'clear', monthsLeft: 0 };
    this.demand = { R: 0.6, C: 0.25, I: 0.45 };  // RCI 需求条 -1..1
    this.stats = {};
    this.events = [];             // 待 UI 消费的消息 {icon,text,kind}
    this.achievements = {};       // id -> month
    this.surplusStreak = 0;
    this.bankruptMonths = 0;
    this.outbreakMonths = 0;
    this.bridgeBuilt = false;
    this.fireExtinguishedClean = false;
    this.burning = new Set();     // 起火地块索引
    this.congestion = 0;          // 由 traffic.js 每帧回写 0..1
    this.buildId = 1;
    /* 覆盖/污染/犯罪/地价 网格 */
    this.cov = { edu: new Float32Array(TILE_COUNT), health: new Float32Array(TILE_COUNT),
                 safety: new Float32Array(TILE_COUNT), firecover: new Float32Array(TILE_COUNT),
                 leisure: new Float32Array(TILE_COUNT) };
    this.pollution = new Float32Array(TILE_COUNT);
    this.crime = new Float32Array(TILE_COUNT);
    this.landValue = new Float32Array(TILE_COUNT);
    this.generate();
    this.fullSim();               // 开局先跑一遍建立基线
  }

  idx(x, y) { return y * MAP_W + x; }
  inMap(x, y) { return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H; }
  tile(x, y) { return this.inMap(x, y) ? this.tiles[this.idx(x, y)] : null; }
  isRoad(x, y) { const t = this.tile(x, y); return !!(t && t.road); }

  /* ---------- 地形生成 ---------- */
  generate() {
    const S = this.seed;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      this.tiles[this.idx(x, y)] = {
        x, y, i: this.idx(x, y),
        terrain: T_GRASS, road: false, bridge: false,
        zone: Z_NONE, bld: null,
        rpower: false, rwater: false,   // 该路块是否被电网/水网覆盖
        congestion: 0,                  // 车流占用率 0..1（traffic 回写）
      };
    }
    /* 河流：从上缘蜿蜒到下缘 */
    const rx0 = 10 + Math.floor(this.rng() * 8);
    for (let y = 0; y < MAP_H; y++) {
      const cx = rx0 + Math.sin(y * 0.09 + S % 7) * 6 + Math.sin(y * 0.23 + 2) * 2.4;
      const w = 1 + (Math.sin(y * 0.31 + 5) > 0.35 ? 1 : 0);
      for (let dx = -w; dx <= w; dx++) {
        const xi = Math.round(cx + dx);
        if (this.inMap(xi, y)) this.tiles[this.idx(xi, y)].terrain = T_WATER;
      }
    }
    /* 湖泊点缀（噪声洼地，右半图） */
    for (let y = 2; y < MAP_H - 2; y++) for (let x = 2; x < MAP_W - 2; x++) {
      const t = this.tiles[this.idx(x, y)];
      if (t.terrain === T_GRASS && x > rx0 + 14 && fbm(x * 0.09, y * 0.09, S ^ 777) < 0.22) t.terrain = T_WATER;
    }
    /* 树木 */
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = this.tiles[this.idx(x, y)];
      if (t.terrain === T_GRASS && fbm(x * 0.18, y * 0.18, S ^ 333) > 0.72 && this.rng() < 0.55) t.terrain = T_TREE;
    }
    /* 市政厅：中心找一块够放 3×3 台基的非水草地（门前一行留给初始道路） */
    let hx = MAP_W >> 1, hy = MAP_H >> 1;
    outer: for (let r = 0; r < 24; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const cx = (MAP_W >> 1) + dx, cy = (MAP_H >> 1) + dy;
        let ok = true;
        for (const [fx, fy] of FOOT_HALL) {
          const t = this.tile(cx + fx, cy + fy);
          if (!t || t.terrain === T_WATER) { ok = false; break; }
        }
        if (ok) { hx = cx; hy = cy; break outer; }
      }
    }
    this.hall = { x: hx, y: hy };
    const hb = this.makeBld('hall', 0, 0);
    hb.foot = FOOT_HALL;
    hb.rot = 0;
    const anchor = this.tile(hx, hy);
    anchor.bld = hb;
    for (const [fx, fy] of FOOT_HALL) {
      const ft = this.tile(hx + fx, hy + fy);
      if (!ft) continue;
      if (ft.terrain === T_TREE) ft.terrain = T_GRASS;
      ft.partOf = anchor.i;
      if (fx || fy) ft.hold = true;
    }
    /* 起始道路：从市政厅门前经过（市政厅占路北侧一格）。
       遇水直接架桥——否则初始路会被河/湖截成几段，新手开局永远有一半城区断水断电 */
    for (let dx = -6; dx <= 6; dx++) {
      const t = this.tile(hx + dx, hy + 1);
      if (!t) continue;
      if (t.terrain === T_WATER) { t.road = true; t.bridge = true; }
      else { t.road = true; t.terrain = T_GRASS; }
    }
  }

  makeBld(type, level, zone) {
    return {
      id: this.buildId++, type, level: level || 0, zone: zone || 0,
      pop: 0, jobs: 0, variant: Math.floor(this.rng() * 997),
      powered: false, watered: false, onFire: false, burn: 0, spread: false,
      mood: 0, abandoned: false, abandonT: 0, offline: 0,
    };
  }

  /* ---------- 多格占地朝向 ----------
     根据锚点邻接道路自动旋转 footprint：门脸（本地 +z）朝路，主体落在路的对侧。
     这样医院/学校等公共建筑在道路四边都能放，而不是只能放北侧。
     返回旋转后的 footprint（相对锚点偏移），无合法朝向返回 null。 */
  _rotFoot(fp, r) {
    if (!r) return fp;
    return fp.map(([dx, dy]) => r === 1 ? [-dy, dx] : r === 2 ? [-dx, -dy] : [dy, -dx]);
  }
  _footFits(fp, x, y) {
    for (const [fx, fy] of fp) {
      const ft = this.tile(x + fx, y + fy);
      if (!ft || ft.terrain === T_WATER || ft.road || ft.bridge || ft.bld || ft.hold || ft.zone !== Z_NONE) return false;
    }
    return true;
  }
  /* 返回 { foot, rot }：rot 为选中的旋转序号（0/1/2/3），供渲染对齐门脸朝向 */
  resolveFootWithRot(toolId, x, y) {
    const T = TOOLS[toolId];
    if (!T || !T.footprint || T.footprint.length < 2) return null;
    const base = T.footprint;
    /* 机场：跑道始终沿 x 轴，只决定向南还是向北展开一排（锚点行=航站楼，背离道路一侧=跑道）。
       rot 0 = 向南展开，rot 2 = 向北展开（渲染时整体转 180°） */
    if (toolId === 'airport') {
      const south = base, north = base.map(([dx, dy]) => [dx, -dy]);
      const order = this.tile(x, y + 1)?.road ? [[north, 2], [south, 0]] : [[south, 0], [north, 2]];
      for (const [fp, rot] of order) if (this._footFits(fp, x, y)) return { foot: fp, rot };
      return null;
    }
    const rN = this.isRoad(x, y - 1), rS = this.isRoad(x, y + 1);
    const rW = this.isRoad(x - 1, y), rE = this.isRoad(x + 1, y);
    /* 优先让门脸朝有路的一侧；路在北/南/东/西分别对应旋转 2/0/3/1 */
    const order = rS ? [0, 2, 1, 3] : rN ? [2, 0, 3, 1] : rE ? [3, 1, 0, 2] : rW ? [1, 3, 0, 2] : [0, 2, 1, 3];
    for (const r of order) {
      const fp = this._rotFoot(base, r);
      if (this._footFits(fp, x, y)) return { foot: fp, rot: r };
    }
    return null;
  }
  resolveFoot(toolId, x, y) {
    const r = this.resolveFootWithRot(toolId, x, y);
    return r ? r.foot : null;
  }

  /* ---------- 放置规则 ---------- */
  canPlace(toolId, x, y) {
    const t = this.tile(x, y);
    if (!t) return { ok: false, reason: TR('超出城市边界') };
    const T = TOOLS[toolId];
    if (!T) return { ok: false, reason: TR('未知工具') };
    if (T.shape === 'inspect') return { ok: false, reason: TR('浏览模式') };
    if (toolId === 'road' || toolId === 'bridge') {
      if (t.hold) return { ok: false, reason: TR('机场设施占用') };
      const water = t.terrain === T_WATER;
      if (toolId === 'road') {
        if (t.road) return { ok: false, reason: t.bridge ? TR('已是桥梁') : TR('已有道路') };
        if (water) return { ok: false, reason: TR('水面请用桥梁') };
      } else {
        if (!water) return { ok: false, reason: TR('桥梁只能建在水面') };
        if (t.road) return { ok: false, reason: TR('已有桥梁') };
      }
      if (t.bld) return { ok: false, reason: TR('此处有建筑') };
      if (t.zone) return { ok: false, reason: TR('请先推平分区') };
      return { ok: true };
    }
    if (toolId === 'bulldoze') {
      if (t.bld && t.bld.type === 'hall') return { ok: false, reason: TR('市政厅不可拆除') };
      /* 多格附属格：推平任意一格会整体拆除，需同样校验锚点是不是市政厅 */
      if (t.hold) {
        const at = this.tiles[t.partOf], ab = at && at.bld;
        if (ab && ab.type === 'hall') return { ok: false, reason: TR('市政厅不可拆除') };
        return { ok: true };
      }
      if (t.bld || t.road || t.zone || t.terrain === T_TREE) return { ok: true };
      return { ok: false, reason: TR('空地无需推平') };
    }
    if (T.shape === 'zone') {
      if (t.hold) return { ok: false, reason: TR('机场设施占用') };
      if (t.terrain === T_WATER) return { ok: false, reason: TR('水面不可规划分区') };
      if (t.road || t.bridge) return { ok: false, reason: TR('道路不可规划分区') };
      if (t.bld) return { ok: false, reason: TR('此处已有建筑') };
      if (t.zone === T.zone) return { ok: false, reason: TR('已是该分区') };
      return { ok: true };
    }
    /* 单体/多格建筑 */
    if (t.terrain === T_WATER) return { ok: false, reason: TR('水面不可建造') };
    if (t.road || t.bridge) return { ok: false, reason: TR('道路不可建造') };
    if (t.bld || t.hold) return { ok: false, reason: TR('此处已有建筑') };
    if (t.zone !== Z_NONE) return { ok: false, reason: TR('请先推平分区') };
    /* 多格 footprint：按邻路自动选朝向，校验实际占格 */
    if (T.footprint && !this.resolveFoot(toolId, x, y)) {
      return { ok: false, reason: TR('占地范围内无可用空间（4 个朝向都放不下）') };
    }
    return { ok: true };
  }

  place(toolId, x, y, free) {
    const chk = this.canPlace(toolId, x, y);
    if (!chk.ok) return false;
    const t = this.tile(x, y);
    const T = TOOLS[toolId];
    const cost = free ? 0 : T.cost;
    if (this.money < cost) { this.msg('💰', TR('资金不足！'), 'bad'); return false; }
    this.money -= cost;
    if (toolId === 'road' || toolId === 'bridge') {
      t.road = true; t.bridge = toolId === 'bridge';
      if (!t.bridge) t.terrain = T_GRASS;      // 桥下保留水面
      if (t.bridge) this.bridgeBuilt = true;
      this.onNetworkChange();
      this.checkBuildAchievements();
      return true;
    }
    if (toolId === 'bulldoze') {
      /* 多格建筑：从任意格子推平整个设施 */
      if (t.hold && t.partOf !== undefined && t.partOf !== null) {
        const at = this.tiles[t.partOf];
        const ab = at.bld;
        if (ab && ab.foot) {
          for (const [fx, fy] of ab.foot) {
            const ft = this.tile(at.x + fx, at.y + fy);
            if (ft) { ft.hold = false; ft.partOf = null; }
          }
        }
        if (ab && ab.onFire) this.burning.delete(at.i);
        at.bld = null;
        this.onNetworkChange();
        return true;
      }
      if (t.bld) {
        if (t.bld.foot) {
          for (const [fx, fy] of t.bld.foot) {
            const ft = this.tile(t.x + fx, t.y + fy);
            if (ft) { ft.hold = false; ft.partOf = null; }
          }
        }
        if (t.bld.onFire) this.burning.delete(t.i);
        t.bld = null;
      }
      if (t.road) { t.road = false; t.bridge = false; }
      t.zone = Z_NONE;
      if (t.terrain === T_TREE) t.terrain = T_GRASS;
      this.onNetworkChange();
      return true;
    }
    if (T.shape === 'zone') {
      t.zone = T.zone;
      if (t.terrain === T_TREE) t.terrain = T_GRASS;
      return true;
    }
    /* 单体/多格建筑 */
    if (t.terrain === T_TREE) t.terrain = T_GRASS;
    const b = this.makeBld(toolId, 0, 0);
    if (T.footprint) {
      /* 记录实际朝向（依邻路旋转），后续渲染/推平都以它为准 */
      const info = this.resolveFootWithRot(toolId, x, y);
      b.foot = info.foot;
      b.rot = info.rot;
      for (const [fx, fy] of info.foot) {
        const ft = this.tile(x + fx, y + fy);
        if (ft.terrain === T_TREE) ft.terrain = T_GRASS;
        ft.partOf = t.i;
        ft.hold = true;   // 全部占格都锁定（含锚点），推平任一格整体拆除
      }
    }
    t.bld = b;
    this.onNetworkChange();
    this.checkBuildAchievements();
    return true;
  }

  /* _deferNet：UI 拖画时置位，路网等松手后由 fullSim 一次重算（见 Main.applyTool / flushSim） */
  onNetworkChange() { if (!this._deferNet) this.recomputeNetworks(); }

  /* ---------- 路网连通 + 水电传播 ---------- */
  /* 规则：电站/水厂注入容量到所在路网连通分量，沿路 BFS 传播，
     容量耗尽处截断 → 电网末端的建筑最先断电。 */
  recomputeNetworks() {
    /* 清空路块状态 */
    for (const t of this.tiles) { t.rpower = false; t.rwater = false; }
    for (const t of this.tiles) if (t.bld) { t.bld.powered = false; t.bld.watered = false; }
    /* 路网连通分量 */
    const comp = new Int16Array(TILE_COUNT).fill(-1);
    const comps = [];
    const stack = [];
    for (let i = 0; i < TILE_COUNT; i++) {
      const t = this.tiles[i];
      if (!t.road || comp[i] >= 0) continue;
      const id = comps.length;
      const list = [];
      stack.push(i); comp[i] = id;
      while (stack.length) {
        const ci = stack.pop(); const ct = this.tiles[ci]; list.push(ct);
        for (const [dx, dy] of DIRS4) {
          const nx = ct.x + dx, ny = ct.y + dy;
          if (!this.inMap(nx, ny)) continue;
          const ni = this.idx(nx, ny);
          if (this.tiles[ni].road && comp[ni] < 0) { comp[ni] = id; stack.push(ni); }
        }
      }
      comps.push(list);
    }
    for (const roadList of comps) {
      this.spreadUtility(roadList, 'power', 'rpower', 'powered');
      this.spreadUtility(roadList, 'water', 'rwater', 'watered');
    }
  }

  spreadUtility(roadList, kind, roadFlag, bldFlag) {
    /* 收集该分量内相邻的设施（电站/水厂），容量合计 */
    let cap = 0;
    const sources = [];
    for (const rt of roadList) {
      for (const [dx, dy] of DIRS4) {
        const nb = this.tile(rt.x + dx, rt.y + dy);
        if (!nb || !nb.bld) continue;
        const b = nb.bld;
        if (kind === 'power' && (b.type === 'power_coal' || b.type === 'power_wind' || b.type === 'solar') && b.offline <= 0) { cap += TOOLS[b.type].power; if (!sources.includes(rt.i)) sources.push(rt.i); }
        if (kind === 'water' && b.type === 'water_plant') { cap += TOOLS.water_plant.water; if (!sources.includes(rt.i)) sources.push(rt.i); }
      }
    }
    if (cap <= 0) return;
    /* 多源 BFS，按距离设施远近依次供电/供水 */
    const done = new Set();               // 已处理建筑 id
    const seen = new Uint8Array(TILE_COUNT);
    const q = sources.slice();
    for (const si of q) seen[si] = 1;
    let qi = 0;
    while (qi < q.length && cap > 0) {
      const ri = q[qi++]; const rt = this.tiles[ri];
      rt[roadFlag] = true;
      for (const [dx, dy] of DIRS4) {
        const nb = this.tile(rt.x + dx, rt.y + dy);
        if (!nb || !nb.bld || done.has(nb.bld.id)) continue;
        const b = nb.bld;
        const use = kind === 'power' ? this.bldPowerUse(b) : this.bldWaterUse(b);
        done.add(b.id);
        if (use <= cap) { cap -= use; b[bldFlag] = true; }
        else { cap = 0; }                 // 容量耗尽，此建筑与之后的都断供
      }
      for (const [dx, dy] of DIRS4) {
        const nx = rt.x + dx, ny = rt.y + dy;
        if (!this.inMap(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (this.tiles[ni].road && !seen[ni]) { seen[ni] = 1; q.push(ni); }
      }
    }
  }

  bldPowerUse(b) {
    if (b.type === 'hall') return 0;
    if (SVC_USE[b.type] !== undefined) return SVC_USE[b.type] || 0;
    if (b.zone) { const def = zoneDef(b.zone, b.level); return def ? def.power : 0; }
    return 0;
  }
  bldWaterUse(b) {
    if (b.type === 'hall') return 0;
    if (SVC_USE.water[b.type] !== undefined) return SVC_USE.water[b.type] || 0;
    if (b.zone) { const def = zoneDef(b.zone, b.level); return def ? def.water : 0; }
    return 0;
  }

  /* ---------- 覆盖网格（教育/医疗/治安/消防/休闲） ---------- */
  computeCoverage() {
    for (const k in this.cov) this.cov[k].fill(0);
    const offlineSvc = this.bankruptMonths > 0;   // 破产：民生服务停摆
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || !TOOLS[b.type] || !TOOLS[b.type].service) continue;
      if (offlineSvc) continue;
      if ((b.type !== 'park') && (!b.powered || !b.watered)) continue;   // 停水停电的服务失效（公园除外）
      const key = TOOLS[b.type].service;
      const R = TOOLS[b.type].radius;
      const x0 = Math.max(0, t.x - R), x1 = Math.min(MAP_W - 1, t.x + R);
      const y0 = Math.max(0, t.y - R), y1 = Math.min(MAP_H - 1, t.y + R);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - t.x, y - t.y);
        if (d > R) continue;
        const v = 1 - d / R;                     // 线性衰减
        const g = this.cov[key];
        g[this.idx(x, y)] = Math.max(g[this.idx(x, y)], v);   // 取最优覆盖
      }
    }
  }

  /* ---------- 污染/犯罪/地价 网格 ---------- */
  computeGrids() {
    this.pollution.fill(0);
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.abandoned || b.onFire) continue;
      let pol = 0, R = 0;
      if (b.type === 'power_coal') { pol = 5; R = 7; }
      else if (b.zone === Z_IND && b.level > 0) { const def = zoneDef(Z_IND, b.level); pol = def ? def.pollution : 0; R = 4 + b.level; }
      if (pol <= 0 || R <= 0) continue;
      const x0 = Math.max(0, t.x - R), x1 = Math.min(MAP_W - 1, t.x + R);
      const y0 = Math.max(0, t.y - R), y1 = Math.min(MAP_H - 1, t.y + R);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - t.x, y - t.y);
        if (d > R) continue;
        this.pollution[this.idx(x, y)] = Math.min(1.6, this.pollution[this.idx(x, y)] + pol * (1 - d / R) * 0.28);
      }
    }
    for (let i = 0; i < TILE_COUNT; i++) {
      this.crime[i] = Math.max(0, 0.6 - this.cov.safety[i]);
      const g = this.cov;
      this.landValue[i] = Math.max(0, Math.min(100,
        40 + g.edu[i] * 25 + g.health[i] * 18 + g.safety[i] * 12 + g.leisure[i] * 16
        - this.pollution[i] * 30 - this.crime[i] * 20
        - (this.tiles[i].congestion * 12)));
    }
  }

  /* ---------- 每月主模拟 ---------- */
  fullSim() {
    this.season = Math.max(0, Math.floor((this.month - 1) / 3));
    this.recomputeNetworks();
    this.computeCoverage();
    this.computeGrids();
    this.updateEmployment();
    this.updateDemand();
    this.updateLevel();
    this.updateHappiness();
    this.stats = this.snapshot();
  }

  simulateMonth() {
    this.month++;
    if (this.month > 12) { this.month = 1; this.year++; }
    /* 季节更替（1-3春 4-6夏 7-9秋 10-12冬） */
    const newSeason = Math.max(0, Math.floor((this.month - 1) / 3));
    if (newSeason !== this.season) {
      this.season = newSeason;
      const sd = SEASONS[this.season];
      this.msg(sd.icon, TR('{0}天来了', sd.name), 'info');
      this._seasonChanged = true;
    }
    this.rollWeather();
    this.recomputeNetworks();
    this.computeCoverage();
    this.computeGrids();
    this.fillBuildings();
    this.updateEmployment();
    this.updateDemand();
    this.growZones();
    this.updateLevel();
    this.updateHappiness();
    this.handleAbandonment();
    this.doEconomy();
    this.stats = this.snapshot();
    this.stepDisasters();
    this.checkMonthlyAchievements();
    return this.stats;
  }

  /* ---------- 住房入住/衰减 ---------- */
  fillBuildings() {
    const outbreak = this.outbreakMonths > 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.zone !== Z_RES || b.level < 1) continue;
      if (b.abandoned) continue;
      const cap = ZONE_BUILDINGS.R[b.level - 1].pop;
      if (!b.powered || !b.watered || outbreak) {
        b.pop = Math.max(0, b.pop - Math.ceil(cap * 0.12) - 1);   // 断供/疫情 → 人口流失
        continue;
      }
      if (b.pop < cap) b.pop = Math.min(cap, b.pop + Math.max(1, Math.ceil((cap - b.pop) * 0.35)));
      if (this.happiness < 30 && this.rng() < 0.25) b.pop = Math.max(0, b.pop - 2);
    }
  }

  /* ---------- 就业 ---------- */
  updateEmployment() {
    let jobsC = 0, jobsI = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.abandoned || !b.zone) continue;
      if (!b.powered || !b.watered) continue;
      const def = zoneDef(b.zone, b.level);
      if (!def || !def.jobs) continue;
      if (b.zone === Z_COM) jobsC += def.jobs; else jobsI += def.jobs;
    }
    /* 航空岗位（机场/穿梭站，需通电通水） */
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.onFire) continue;
      if (!b.powered || !b.watered) continue;
      if (b.type === 'airport') jobsC += TOOLS.airport.jobs;
      if (b.type === 'spaceport') jobsI += TOOLS.spaceport.jobs;
    }
    let pop = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (b && b.zone === Z_RES && b.level > 0 && !b.abandoned) pop += b.pop;
    }
    const workforce = Math.floor(pop * ECON.workforceRate);
    const jobs = jobsC + jobsI;
    const employed = Math.min(workforce, jobs);
    this.employment = {
      pop, workforce, jobs, employed, jobsC, jobsI,
      employedC: jobs > 0 ? Math.floor(employed * jobsC / jobs) : 0,
      employedI: jobs > 0 ? Math.floor(employed * jobsI / jobs) : 0,
      unemployment: workforce > 0 ? 1 - employed / workforce : 0,
    };
  }

  /* ---------- RCI 需求 ---------- */
  updateDemand() {
    const e = this.employment;
    const taxF = Math.max(0.35, 1.25 - Math.max(0, this.taxRate - 9) * 0.07 + Math.max(0, 9 - this.taxRate) * 0.01);
    /* 移民跟随岗位总数（人往有工作的地方去），幸福度调节移民意愿 */
    const immF = 0.5 + this.happiness / 100;
    const rTarget = e.jobs * 1.35 + e.employed * 0.2 + 30;
    const cTarget = e.pop * 0.32 + e.employed * 0.06 + 6;
    const iTarget = e.pop * 0.27 + 10;
    this.demand.R = clamp((rTarget * immF - e.pop) / 130, -1, 1) * taxF;
    this.demand.C = clamp((cTarget - e.jobsC) / 45, -1, 1) * taxF;
    this.demand.I = clamp((iTarget - e.jobsI) / 45, -1, 1) * taxF;
  }

  /* 升级用地价：工业不计污染扣分。工厂不嫌污染——否则作坊自己的污染会把脚下地价压到接近 0，
     永远够不到 L2 门槛 40（实测：配齐服务的工业区地价 0~5，不计污染约 48） */
  upgradeLand(t) {
    const v = this.landValue[t.i];
    return t.bld && t.bld.zone === Z_IND ? Math.min(100, v + this.pollution[t.i] * 30) : v;
  }

  /* ---------- 分区生长与升级 ---------- */
  growZones() {
    const maxBldLevel = this.level >= 5 ? 4 : 3;   // Lv5 起解锁摩天大楼（L4）
    const maxNew = Math.round(clamp(ECON.growthBase + this.employment.pop * ECON.growthPerPop, ECON.growthBase, ECON.growthMax));
    let grew = 0;
    /* 候选：空分区地块（邻 通电通水 的路） */
    const empty = { 1: [], 2: [], 3: [] };
    for (const t of this.tiles) {
      if (!t.zone || t.bld) continue;
      let ok = false;
      for (const [dx, dy] of DIRS4) {
        const nb = this.tile(t.x + dx, t.y + dy);
        if (nb && nb.road && nb.rpower && nb.rwater) { ok = true; break; }
      }
      if (ok) empty[t.zone].push(t);
    }
    /* 升级候选 */
    const upg = { 1: [], 2: [], 3: [] };
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || !b.zone || b.abandoned || b.level >= maxBldLevel) continue;
      if (!b.powered || !b.watered) continue;
      const def = zoneDef(b.zone, b.level); const cap = def ? (b.zone === Z_RES ? def.pop : def.jobs) : 0;
      const filled = b.zone === Z_RES ? b.pop / cap : 1;   // 商/工不填人口，视为已满
      if (filled < 0.8) continue;
      const next = zoneDef(b.zone, b.level + 1);
      if (this.upgradeLand(t) < (next.minLand || 0)) continue;
      if (b.zone === Z_RES && b.pop < cap * 0.8) continue;
      upg[b.zone].push(t);
    }
    /* 升级不必等空地长满：该类需求 > 0 时，每月升级 round(需求 × upgradePerMonth) 座（至少 1 座），
       地价最高的先升。新楼生长仍要需求 > 0.12；没有空地时，下面的循环还会用剩余预算继续升级 */
    for (const zi of [1, 2, 3]) {
      const d = this.demand[['', 'R', 'C', 'I'][zi]];
      if (d <= 0 || !upg[zi].length) continue;
      upg[zi].sort((a, b2) => this.upgradeLand(b2) - this.upgradeLand(a));
      let n = Math.min(upg[zi].length, Math.max(1, Math.round(d * ECON.upgradePerMonth)));
      while (n-- > 0) {
        const t = upg[zi].shift();
        t.bld.level++;
        if (t.bld.level >= 4) this.hasL4Building = true;
      }
    }
    let guard = 24;
    while (grew < maxNew && guard-- > 0) {
      /* 在正需求类型（>0.12）中按需求量加权随机选择，避免单一类型饿死其他 */
      const cand = [];
      for (const z of ['R', 'C', 'I']) {
        if (this.demand[z] > 0.12) cand.push({ z, v: this.demand[z] });
      }
      if (!cand.length) break;
      let sum = 0;
      for (const cd of cand) sum += cd.v;
      let rr = this.rng() * sum, best = cand[cand.length - 1].z;
      for (const cd of cand) { rr -= cd.v; if (rr <= 0) { best = cd.z; break; } }
      const zi = { R: 1, C: 2, I: 3 }[best];
      if (empty[zi].length) {
        const t = empty[zi].splice(Math.floor(this.rng() * empty[zi].length), 1)[0];
        const b = this.makeBld(best === 'R' ? 'house' : best === 'C' ? 'shop' : 'factory', 1, zi);
        b.pop = best === 'R' ? 2 : 0;
        t.bld = b;
        grew++;
      } else if (upg[zi].length) {
        upg[zi].sort((a, b2) => this.upgradeLand(b2) - this.upgradeLand(a));
        const t = upg[zi].shift();
        t.bld.level++;
        if (t.bld.level >= 4) this.hasL4Building = true;
        grew++;
      } else {
        this.demand[best] *= 0.5;    // 没地可长，压一压需求
        if (this.demand[best] < 0.12) this.demand[best] = 0;
      }
    }
  }

  /* ---------- 天气（按季节概率掷出，持续 1~2 个月） ---------- */
  rollWeather() {
    if (this.weather.monthsLeft > 0) { this.weather.monthsLeft--; return; }
    const probs = SEASONS[this.season].weather;
    const r = this.rng();
    let type = 'clear', acc = 0;
    for (const t of ['rain', 'snow', 'fog']) {
      acc += probs[t] || 0;
      if (r < acc) { type = t; break; }
    }
    if (type !== this.weather.type && type !== 'clear') {
      const wi = WEATHER_INFO[type];
      this.msg(wi.icon, type === 'rain' ? TR('降雨了，路面湿滑车速放缓') : type === 'snow' ? TR('降雪了，整个城市银装素裹') : TR('起雾了，能见度降低'), 'info');
    }
    this.weather = { type, monthsLeft: this.rng() < 0.4 ? 1 : 0 };
  }

  /* ---------- 城市进化等级 ---------- */
  updateLevel() {
    const pop = this.employment.pop;
    let target = 1;
    for (let i = CITY_LEVELS.length - 1; i >= 0; i--) {
      if (pop >= CITY_LEVELS[i].pop) { target = CITY_LEVELS[i].lv; break; }
    }
    /* 降级滞后：跌破升级线的 85% 才降，避免来回震荡 */
    if (target < this.level) {
      const th = CITY_LEVELS[this.level - 1].pop;
      if (pop >= th * DEMOTE_RATIO) target = this.level;
    }
    if (target !== this.level) {
      const up = target > this.level;
      this.level = target;
      this._levelChanged = up ? 'up' : 'down';
      const def = CITY_LEVELS[this.level - 1];
      if (up) this.msg('🌟', TR('城市进化！现在是【{0}】{1}', def.name, def.unlock ? TR(' · 解锁：') + def.unlock : ''), 'gold', true);
      else this.msg('📉', TR('城市规模回落为【{0}】', def.name), 'bad');
    }
  }

  /* ---------- 幸福度 ---------- */
  updateHappiness() {
    const e = this.employment;
    let edu = 0, health = 0, safety = 0, leisure = 0, pol = 0, n = 0;
    let unpowered = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.zone !== Z_RES || b.level < 1) continue;
      n++;
      edu += this.cov.edu[t.i]; health += this.cov.health[t.i];
      safety += this.cov.safety[t.i]; leisure += this.cov.leisure[t.i];
      pol += this.pollution[t.i];
      if (!b.powered || !b.watered) unpowered++;
    }
    const eduA = n ? edu / n : 0, healthA = n ? health / n : 0, safeA = n ? safety / n : 0, leiA = n ? leisure / n : 0;
    const polA = n ? pol / n : 0;
    const shortage = n ? unpowered / n : 0;
    /* 幸福度目标 = 基础 50 + 各项加减（逐项记在 happyParts，统计面板列出来给玩家看） */
    const parts = [
      ['base', 50],
      ['edu', eduA * SERVICE_WEIGHT.edu], ['health', healthA * SERVICE_WEIGHT.health],
      ['safety', safeA * SERVICE_WEIGHT.safety], ['leisure', leiA * SERVICE_WEIGHT.leisure],
      ['tax', -Math.max(0, this.taxRate - ECON.happyTaxNeutral) * 2.2 + Math.max(0, ECON.happyTaxNeutral - this.taxRate) * 0.5],
      ['unemployment', -e.unemployment * PENALTY.unemployment],
      ['congestion', -this.congestion * PENALTY.congestion],
      ['pollution', -Math.min(1, polA) * PENALTY.pollution],
      ['shortage', -shortage * PENALTY.shortage],
      ['outbreak', this.outbreakMonths > 0 ? -PENALTY.outbreak : 0],
      ['bankrupt', this.bankruptMonths > 0 ? -PENALTY.bankrupt : 0],
      ['season', SEASONS[this.season].happyMod],
      ['weather', WEATHER_INFO[this.weather.type].happyMod],
    ];
    let target = 0;
    for (const [, v] of parts) target += v;
    target = clamp(target, 5, 100);
    this.happyParts = parts;
    this.happyTarget = target;
    this.happiness += (target - this.happiness) * 0.28;
    this.happiness = clamp(this.happiness, 0, 100);
    this.happyDetail = { edu: eduA, health: healthA, safety: safeA, leisure: leiA, pollution: polA, shortage, congestion: this.congestion };
  }

  /* ---------- 废弃与废墟 ---------- */
  handleAbandonment() {
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || !b.zone || b.level < 1 || b.type === 'ruin') continue;
      const bad = b.abandoned || (!b.powered || !b.watered) || this.happiness < 25;
      if (b.abandoned) {
        b.abandonT++;
        b.pop = Math.max(0, b.pop - Math.ceil((zoneDef(b.zone, b.level)?.pop || 4) * 0.4));
        if (b.abandonT >= ECON.ruinAfterAbandon) {
          b.type = 'ruin'; b.level = 0; b.pop = 0; b.jobs = 0; b.abandoned = false; b.abandonT = 0;
          this.msg('🏚️', TR('一处废弃建筑已变成废墟。用推土机（快捷键 {0}）点一下即可清理重建', TOOLS.bulldoze.key), 'bad', false, t);
        }
        continue;
      }
      if (bad && (this.happiness < 25 || !b.powered || !b.watered)) b.mood++;
      else b.mood = Math.max(0, b.mood - 1);
      if (b.mood >= ECON.abandonMonths) {
        b.abandoned = true; b.mood = 0;
        this.msg('😟', TR('有建筑因长期苦闷而废弃了'), 'bad', false, t);
      }
    }
  }

  /* ---------- 预算 ---------- */
  doEconomy() {
    const e = this.employment;
    let income = e.pop * this.taxRate * ECON.incomeResPerPop
      + e.employedC * this.taxRate * ECON.incomeComPerJob
      + e.employedI * this.taxRate * ECON.incomeIndPerJob;
    let expense = 0, roads = 0;
    const exp = {};                                  // 支出分项：{ 类型: [座数, 金额] }，预算面板逐项列出
    for (const t of this.tiles) {
      if (t.road) { roads++; expense += ECON.roadUpkeep; }
      const b = t.bld;
      if (!b || !TOOLS[b.type]) continue;
      const u = b.offline > 0 ? TOOLS[b.type].upkeep * 0.4 : (TOOLS[b.type].upkeep || 0);
      if (!u) continue;
      expense += u;
      const r = exp[b.type] || (exp[b.type] = [0, 0]);
      r[0]++; r[1] += u;
    }
    if (roads) exp.road = [roads, roads * ECON.roadUpkeep];
    this.lastExpParts = exp;
    /* 航空/星际旅游收入 */
    let airports = 0, spaceports = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || b.onFire || !b.powered || !b.watered) continue;
      if (b.type === 'airport') airports++;
      if (b.type === 'spaceport') spaceports++;
    }
    income += airports * AVIATION.incomeAirport + spaceports * AVIATION.incomeSpaceport;
    this.lastAviation = airports * AVIATION.incomeAirport + spaceports * AVIATION.incomeSpaceport;
    const net = income - expense;
    this.money += net;
    if (net >= 0) this.surplusStreak++; else this.surplusStreak = 0;
    if (this.money < 0) {
      this.bankruptMonths++;
      if (this.bankruptMonths === 1) this.msg('⚠️', TR('财政赤字！民生服务已停摆，快提高税收或削减开支'), 'bad');
    } else if (this.bankruptMonths > 0) {
      this.bankruptMonths = 0;
      this.msg('✅', TR('财政恢复健康，民生服务重新运转'), 'good');
    }
    this.lastIncome = income; this.lastExpense = expense; this.lastNet = net;
  }

  /* ---------- 灾害 ---------- */
  stepDisasters() {
    /* 电厂故障 */
    const plants = [];
    for (const t of this.tiles) if (t.bld && (t.bld.type === 'power_coal') && t.bld.offline <= 0) plants.push(t);
    if (plants.length && this.rng() < DISASTER.outageChance) {
      const pt = plants[Math.floor(this.rng() * plants.length)], p = pt.bld;
      p.offline = DISASTER.outageMonths[0] + Math.floor(this.rng() * (DISASTER.outageMonths[1] - DISASTER.outageMonths[0] + 1));
      this.msg('⚡', TR('一座火电厂发生故障，将停电数月！建风电塔可作备用电源'), 'bad', false, pt);
    }
    for (const t of this.tiles) if (t.bld && t.bld.offline > 0) t.bld.offline--;
    /* 疫情 */
    if (this.outbreakMonths > 0) this.outbreakMonths--;
    else {
      const e = this.happyDetail;
      if (this.stats.pop > 300 && e && e.health < 0.35 && this.rng() < DISASTER.outbreakChance) {
        this.outbreakMonths = DISASTER.outbreakMonths[0] + Math.floor(this.rng() * 2);
        this.msg('🦠', TR('疫情爆发！多建医院提升医疗覆盖可更快平息'), 'bad');
      }
    }
    /* 火灾 */
    let bldCount = 0, indCount = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || !b.zone || b.level < 1 || b.type === 'ruin') continue;
      bldCount++;
      if (b.zone === Z_IND) indCount++;
    }
    if (bldCount === 0) { this.extinguishPass(); return; }
    if (this.rng() < DISASTER.fireChance * (1 + indCount * 0.1)) {
      /* 随机选楼起火（工业加权） */
      const pool = [];
      for (const t of this.tiles) {
        const b = t.bld;
        if (!b || b.type === 'ruin' || b.type === 'hall' || b.onFire) continue;
        let w = 1;
        if (b.zone === Z_IND) w = DISASTER.fireIndustryMul;
        for (let k = 0; k < w; k++) pool.push(t);
      }
      if (pool.length) {
        const t = pool[Math.floor(this.rng() * pool.length)];
        t.bld.onFire = true; t.bld.burn = 0; t.bld.spread = false;
        this.burning.add(t.i);
        const F = TOOLS.fire, nm = this.bldName(t.bld);
        const txt = this.countByType('fire') === 0
          ? TR('火灾！{0}着火了。快建消防局阻止蔓延：民生 → 消防局 ¥{1}（快捷键 {2}）', nm, F.cost, F.key.toUpperCase())
          : this.cov.firecover[t.i] > 0.35
            ? TR('火灾！{0}着火了，消防队正在赶去', nm)
            : TR('火灾！{0}着火了，这里不在消防局覆盖范围内，在附近再建一座（¥{1}）', nm, F.cost);
        this.msg('🔥', txt, 'fire', false, t);
      }
    }
    this.extinguishPass();
  }

  extinguishPass() {
    let anySpread = false;
    for (const i of Array.from(this.burning)) {
      const t = this.tiles[i];
      const b = t.bld;
      if (!b || !b.onFire) { this.burning.delete(i); continue; }
      const covered = this.cov.firecover[i] > 0.35;
      if (covered && this.rng() < DISASTER.extinguishCovered) {
        b.onFire = false;
        this.burning.delete(i);
        this.msg('🚒', TR('消防队扑灭了一场火灾'), 'good', false, t);
        if (!b.spread) this.fireExtinguishedClean = true;
        continue;
      }
      /* 蔓延 */
      for (const [dx, dy] of DIRS4) {
        const nb = this.tile(t.x + dx, t.y + dy);
        if (nb && nb.bld && !nb.bld.onFire && nb.bld.type !== 'ruin' && nb.bld.type !== 'hall'
            && this.cov.firecover[nb.i] <= 0.35 && this.rng() < DISASTER.fireSpread) {
          nb.bld.onFire = true; nb.bld.burn = 0; nb.bld.spread = true;
          this.burning.add(nb.i);
          b.spread = true;
          anySpread = true;
        }
      }
      b.burn++;
      if (b.burn >= DISASTER.fireBurnMonths) {
        b.onFire = false; b.burn = 0;
        b.type = 'ruin'; b.level = 0; b.pop = 0; b.abandoned = false; b.abandonT = 0;
        this.burning.delete(i);
        this.msg('🏚️', TR('一栋建筑被大火烧成了废墟。用推土机（快捷键 {0}）点一下即可清理重建', TOOLS.bulldoze.key), 'bad', false, t);
      }
    }
    return anySpread;
  }

  /* ---------- 成就 ---------- */
  checkBuildAchievements() {
    this.tryUnlock('bridge1');
    this.tryUnlock('edu3'); this.tryUnlock('med3'); this.tryUnlock('power5');
    this.tryUnlock('airport1'); this.tryUnlock('space1');
  }
  checkMonthlyAchievements() {
    if (this.hasL4Building) this.tryUnlock('sky1');
    for (const a of ACHIEVEMENTS) if (!this.achievements[a.id]) this.tryUnlock(a.id);
  }
  tryUnlock(id) {
    if (this.achievements[id]) return;
    const a = ACHIEVEMENTS.find(v => v.id === id);
    if (!a || !a.check(this)) return;
    this.achievements[id] = this.month;
    this.money += a.bonus;
    this.msg('🏆', TR('成就解锁【{0}】 +¥{1}', a.name, a.bonus), 'good', true);
  }

  countByType(type) {
    let n = 0;
    for (const t of this.tiles) if (t.bld && t.bld.type === type && t.bld.offline <= 0) n++;
    return n;
  }

  /* ---------- 统计快照（UI 用） ---------- */
  snapshot() {
    const e = this.employment || { pop: 0, workforce: 0, jobs: 0, employed: 0, jobsC: 0, jobsI: 0, employedC: 0, employedI: 0, unemployment: 0 };
    let powerUse = 0, waterUse = 0;
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b) continue;
      powerUse += this.bldPowerUse(b); waterUse += this.bldWaterUse(b);
    }
    return {
      pop: e.pop, jobs: e.jobs, jobsC: e.jobsC, jobsI: e.jobsI,
      workforce: e.workforce, employed: e.employed,
      employment: e.workforce > 0 ? e.employed / e.workforce : 1,
      unemployment: e.unemployment,
      income: this.lastIncome || 0, expense: this.lastExpense || 0, net: this.lastNet || 0,
      powerUse, waterUse,
    };
  }

  /* ---------- 存档 ----------
     地块压成三条等长字符串（地形 / 标志位 / 分区），只把有内容的地块写成列表；
     派生数据（水电网络、覆盖、地价、统计）读档后由 fullSim 重算 */
  toSave() {
    let terr = '', flags = '', zones = '';
    const parts = [], blds = [];
    for (const t of this.tiles) {
      terr += t.terrain;
      flags += (t.road ? 1 : 0) | (t.bridge ? 2 : 0) | (t.hold ? 4 : 0);
      zones += t.zone;
      if (t.partOf !== undefined && t.partOf !== null) parts.push(t.i, t.partOf);
      if (t.bld) blds.push([t.i, t.bld]);
    }
    const keep = ['seed', 'money', 'month', 'year', 'taxRate', 'happiness', 'level', 'season', 'weather', 'demand',
      'achievements', 'surplusStreak', 'bankruptMonths', 'outbreakMonths', 'bridgeBuilt', 'fireExtinguishedClean',
      'hasL4Building', 'buildId', 'hall', 'lastIncome', 'lastExpense', 'lastNet', 'lastAviation'];
    const d = { v: 1, w: MAP_W, h: MAP_H, terr, flags, zones, parts, blds };
    for (const k of keep) d[k] = this[k];
    return d;
  }

  static fromSave(d) {
    if (!d || d.v !== 1 || d.w !== MAP_W || d.h !== MAP_H) throw new Error(TR('存档版本或地图尺寸不匹配'));
    const c = new City(d.seed);
    for (const k in d) if (!['v', 'w', 'h', 'terr', 'flags', 'zones', 'parts', 'blds'].includes(k)) c[k] = d[k];
    for (const t of c.tiles) {
      const f = +d.flags[t.i];
      t.terrain = +d.terr[t.i];
      t.road = !!(f & 1); t.bridge = !!(f & 2); t.hold = !!(f & 4);
      t.zone = +d.zones[t.i];
      t.bld = null; t.partOf = null; t.congestion = 0; t.carCount = 0;
    }
    for (let i = 0; i < d.parts.length; i += 2) c.tiles[d.parts[i]].partOf = d.parts[i + 1];
    c.burning = new Set();
    for (const [i, b] of d.blds) {
      c.tiles[i].bld = b;
      if (b.onFire) c.burning.add(i);
    }
    c._migrateFootprints();
    /* 随机数状态无法还原：用种子 + 当前月份重新播种，保证读档后仍可复现 */
    c.rng = mulberry32((d.seed ^ Math.imul(d.year * 12 + d.month, 2654435761)) >>> 0);
    c.fullSim();
    c.events = [];
    c._levelChanged = null;
    return c;
  }

  /* 旧存档占地迁移：医院 4×4 → 3×3、公园 6×6 → 4×4（新占地是旧占地的子集，多出的格子释放成空地）。
     旧 4×2 机场不能原地变大（周围可能已有建筑），保留原样与旧外观，推平重建即为 8×6 */
  _migrateFootprints() {
    const OLD = { hospital: 16, park: 36 };
    for (const t of this.tiles) {
      const b = t.bld;
      if (!b || !OLD[b.type] || !b.foot || b.foot.length !== OLD[b.type]) continue;
      const nf = this._rotFoot(TOOLS[b.type].footprint, b.rot || 0);
      const keep = new Set(nf.map(([fx, fy]) => fx + ',' + fy));
      if (!nf.every(([fx, fy]) => b.foot.some(([ox, oy]) => ox === fx && oy === fy))) continue;
      for (const [fx, fy] of b.foot) {
        if (keep.has(fx + ',' + fy)) continue;
        const ft = this.tile(t.x + fx, t.y + fy);
        if (ft && ft.partOf === t.i) { ft.hold = false; ft.partOf = null; }
      }
      b.foot = nf;
    }
  }

  /* ---------- 提示消息 ---------- */
  msg(icon, text, kind, ding, at) {
    /* at：可选 {x,y}，UI 消息中心据此定位到地块 */
    this.events.push({ icon, text, kind, ding, month: this.month, year: this.year, x: at ? at.x : undefined, y: at ? at.y : undefined });
    if (this.events.length > 60) this.events.shift();
  }

  bldName(b) {
    if (b.type === 'ruin') return TR('废墟');
    if (TOOLS[b.type]) return TOOLS[b.type].name;
    if (b.zone) return zoneDef(b.zone, b.level)?.name || TR('建筑');
    return TR('建筑');
  }

  /* ---------- 悬停信息 ---------- */
  tileInfo(x, y) {
    const t = this.tile(x, y);
    if (!t) return '';
    const bits = [`(${x},${y})`];
    if (t.bld) {
      const b = t.bld;
      let s = this.bldName(b);
      if (b.type === 'ruin') s += TR(' · 需推平重建：推土机（快捷键 {0}）点一下即可清理，¥{1}', TOOLS.bulldoze.key, TOOLS.bulldoze.cost);
      else {
        if (b.zone === Z_RES) s += TR(' · 居民 {0}/{1}', b.pop, ZONE_BUILDINGS.R[b.level - 1].pop);
        if (b.zone === Z_COM || b.zone === Z_IND) s += TR(' · 岗位 {0}', zoneDef(b.zone, b.level)?.jobs || 0);
        s += b.powered && b.watered ? TR(' · 水电✓') : !b.powered && !b.watered ? TR(' · 停水停电') : !b.powered ? TR(' · 停电') : TR(' · 停水');
        if (b.offline > 0) s += TR(' · 故障中');
        if (b.abandoned) s += TR(' · 已废弃');
        if (b.onFire) s += TR(' · 🔥着火');
        if (b.mood > 0) s += TR(' · 苦闷{0}/{1}', b.mood, ECON.abandonMonths);
      }
      bits.push(s);
      bits.push(TR('地价 {0} · 污染 {1}%', Math.round(this.landValue[t.i]), (this.pollution[t.i] * 100 | 0)));
      /* 分区楼房：下一级的升级条件（工业按不计污染的地价） */
      if (b.zone && b.level > 0 && b.type !== 'ruin') {
        const maxLv = this.level >= 5 ? 4 : 3, next = zoneDef(b.zone, b.level + 1);
        if (!next) bits.push(TR('已是最高级'));
        else if (b.level >= maxLv) bits.push(TR('下一级 {0}：城市 Lv5 解锁', next.name));
        else {
          const need = next.minLand || 0, have = Math.round(this.upgradeLand(t));
          const conds = [TR('地价{0} {1}/{2} {3}', b.zone === Z_IND ? TR('（不计污染）') : '', have, need, have >= need ? '✓' : '✗')];
          if (b.zone === Z_RES) {
            const want = Math.ceil(zoneDef(b.zone, b.level).pop * 0.8);
            conds.push(TR('住满 {0}/{1} {2}', b.pop, want, b.pop >= want ? '✓' : '✗'));
          }
          conds.push(TR('{0}需求 {1}', ZONE_NAME[b.zone], this.demand[['', 'R', 'C', 'I'][b.zone]] > 0 ? '✓' : '✗'));
          if (!b.powered || !b.watered) conds.push(TR('水电 ✗'));
          bits.push(TR('下一级 {0}：{1}', next.name, conds.join(' · ')));
        }
      }
      return bits.join('\n');
    }
    if (t.hold && t.partOf !== undefined && t.partOf !== null) {
      const at = this.tiles[t.partOf], ab = at && at.bld;
      if (ab) return TR('({0},{1})\n{2} 占地 · 推平任意一格可整体拆除', x, y, this.bldName(ab));
    }
    if (t.road) {
      bits.push(t.bridge ? TR('桥梁') : TR('道路'));
      bits.push(TR('水电{0}{1} · 拥堵 {2}%', t.rpower ? '✓' : '✗', t.rwater ? '✓' : '✗', (t.congestion * 100 | 0)));
      return bits.join('\n');
    }
    if (t.zone) { bits.push(ZONE_NAME[t.zone] + TR('分区（待开发）')); bits.push(TR('需要邻接通电通水的道路')); return bits.join('\n'); }
    if (t.terrain === T_WATER) { bits.push(TR('河流')); bits.push(TR('可架桥（¥60/格）')); return bits.join('\n'); }
    if (t.terrain === T_TREE) { bits.push(TR('树林')); bits.push(TR('建造时会自动清理')); return bits.join('\n'); }
    bits.push(TR('草地')); bits.push(TR('地价 {0}', Math.round(this.landValue[t.i])));
    return bits.join('\n');
  }
}

/* ---------- 工具 ---------- */
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
/* 数字分区 → 等级定义 */
function zoneDef(zone, level) {
  const key = zone === Z_RES ? 'R' : zone === Z_COM ? 'C' : zone === Z_IND ? 'I' : null;
  if (!key || !ZONE_BUILDINGS[key]) return null;
  return ZONE_BUILDINGS[key][level - 1] || null;
}
