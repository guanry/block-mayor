/* ============================================================
 * 方块市长 BLOCK MAYOR —— traffic.js
 * 交通模拟：路网 A* 寻路（拥堵加权）、车辆行驶（右行车道偏移）、
 * 路块占用率拥堵、城市拥堵指标回写
 * 【纯逻辑，不依赖 BABYLON，可在 Node 下单测】
 * ============================================================ */
'use strict';

/* ---------- A* 寻路（路网，拥堵加权） ---------- */
class PathFinder {
  constructor(city) { this.city = city; }

  /* 返回 [{x,y},...] 含起终点；不通返回 null */
  findPath(sx, sy, tx, ty) {
    const city = this.city;
    const start = city.tile(sx, sy), goal = city.tile(tx, ty);
    if (!start || !goal || !start.road || !goal.road) return null;
    if (start.i === goal.i) return [{ x: sx, y: sy }];
    const open = [start.i];
    const gScore = new Map(), fScore = new Map(), came = new Map(), closed = new Set();
    const h = i => Math.abs((i % MAP_W) - tx) + Math.abs(Math.floor(i / MAP_W) - ty);
    gScore.set(start.i, 0); fScore.set(start.i, h(start.i));
    came.set(start.i, -1);
    while (open.length) {
      /* 取 f 最小 */
      let bi = 0, bv = Infinity;
      for (let k = 0; k < open.length; k++) { const f = fScore.get(open[k]) ?? Infinity; if (f < bv) { bv = f; bi = k; } }
      const cur = open.splice(bi, 1)[0];
      if (cur === goal.i) {
        const path = [];
        let n = cur;
        while (n >= 0) { path.push({ x: n % MAP_W, y: Math.floor(n / MAP_W) }); n = came.get(n); }
        return path.reverse();
      }
      closed.add(cur);
      const cx = cur % MAP_W, cy = Math.floor(cur / MAP_W);
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx, ny = cy + dy;
        if (!city.inMap(nx, ny)) continue;
        const ni = city.idx(nx, ny);
        const nt = city.tiles[ni];
        if (!nt.road || closed.has(ni)) continue;
        const step = 1 + nt.congestion * 3;          // 拥堵绕行
        const tg = (gScore.get(cur) ?? Infinity) + step;
        if (tg < (gScore.get(ni) ?? Infinity)) {
          came.set(ni, cur); gScore.set(ni, tg); fScore.set(ni, tg + h(ni));
          if (!open.includes(ni)) open.push(ni);
        }
      }
    }
    return null;
  }
}

/* ---------- 车辆 ---------- */
const CAR_COLORS = ['#d94f4f', '#4f8fd9', '#e8c840', '#59d95c', '#e8e8e8', '#8f6fd9', '#e07f30', '#556'];
class Car {
  constructor(path, colorIdx) {
    this.path = path;            // [{x,y}] 路块中心序列
    this.seg = 0;                // 当前段（path[seg] → path[seg+1]）
    this.prog = 0;               // 段内进度 0..1
    this.colorIdx = colorIdx !== undefined ? colorIdx : Math.floor(Math.random() * CAR_COLORS.length);
    this.x = path[0].x; this.y = path[0].y;
    this.yaw = 0;
    this.done = false;
    this.speedFactor = 1;
    this._calcSegment();
  }

  /* 计算当前段的世界坐标起止（含右行车道偏移） */
  _calcSegment() {
    const a = this.path[this.seg], b = this.path[this.seg + 1];
    const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
    this.dx = dx; this.dy = dy;
    /* 右手侧偏移：东行靠南、南行靠西 … */
    const ox = -dy * TRAFFIC.laneOffset, oy = dx * TRAFFIC.laneOffset;
    this.ax = a.x + 0.5 + ox; this.ay = a.y + 0.5 + oy;
    this.bx = b.x + 0.5 + ox; this.by = b.y + 0.5 + oy;
    this.yaw = Math.atan2(dx, dy);   // 渲染层换算
  }

  update(dt, city) {
    if (this.done || this.seg >= this.path.length - 1) { this.done = true; return; }
    const b = this.path[this.seg + 1];
    const bt = city.tile(b.x, b.y);
    if (!bt || !bt.road) { this.done = true; return; }   // 路被拆了
    /* 拥堵减速 */
    const occ = bt.carCount || 0;
    const over = Math.max(0, occ - TRAFFIC.tileCapacity);
    this.speedFactor = clamp(1 - over / TRAFFIC.tileCapacity * (1 - TRAFFIC.congestionSlow), TRAFFIC.congestionSlow, 1);
    this.prog += dt * TRAFFIC.carSpeed * this.speedFactor;
    while (this.prog >= 1) {
      this.prog -= 1;
      this.seg++;
      if (this.seg >= this.path.length - 1) { this.done = true; this._place(city); return; }
      this._calcSegment();
    }
    this.x = this.ax + (this.bx - this.ax) * this.prog;
    this.y = this.ay + (this.by - this.ay) * this.prog;
    this._place(city);
  }

  _place(city) {
    const tx = Math.round(this.x - 0.5), ty = Math.round(this.y - 0.5);
    this.tileIdx = city.inMap(tx, ty) ? city.idx(tx, ty) : -1;
  }
}

/* ---------- 飞机（机场航班起降） ---------- */
class Airplane {
  constructor(mode, airport) {
    this.mode = mode;                       // takeoff / landing
    this.ax = airport.x; this.ay = airport.y;
    /* 4×2 机场：跑道在非锚点那一排（向南展开 +1 / 向北展开 -1），y 取跑道中心线 */
    const foot = (airport.bld && airport.bld.foot) || [];
    const runRow = foot.some(f => f[1] < 0) ? airport.y - 1 : foot.some(f => f[1] > 0) ? airport.y + 1 : airport.y;
    this.color = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
    if (mode === 'takeoff') {
      this.x = airport.x + 1.1; this.y = runRow + 0.5;
      this.alt = 0.28; this.vspeed = 0;
      this.dirX = 1;                        // 向东起飞
    } else {
      this.x = MAP_W + 5; this.y = runRow + 0.5;
      this.alt = AVIATION.cruiseY;
      this.dirX = -1;                       // 从东面进场
    }
    this.yaw = this.dirX > 0 ? Math.PI / 2 : -Math.PI / 2;   // 渲染朝向
    this.pitch = 0;
    this.speed = AVIATION.speed;
    this.done = false;
  }

  update(dt) {
    const sp = this.speed * dt * this.dirX;
    if (this.mode === 'takeoff') {
      this.x += sp;
      const runwayEnd = this.ax + 3.4;
      if (this.x > runwayEnd) {
        /* 离地爬升 */
        this.alt = Math.min(AVIATION.cruiseY, this.alt + dt * 1.6);
        this.pitch = this.alt >= AVIATION.cruiseY ? 0 : 0.35;
      } else {
        this.pitch = 0;
        this.alt = 0.28 + Math.sin(this.x * 6) * 0.01;   // 滑跑微颠
      }
      if (this.x > MAP_W + 6) this.done = true;
    } else {
      this.x += sp;
      const glideStart = this.ax + 3.6;
      if (this.x < glideStart) {
        /* 下滑接地 */
        this.alt = Math.max(0.28, this.alt - dt * 1.9);
        this.pitch = this.alt > 0.32 ? -0.3 : 0;
        if (this.alt <= 0.29 && this.x < this.ax + 1.0) this.done = true;   // 刹车滑跑结束
      } else {
        this.alt = Math.max(AVIATION.cruiseY, this.alt - dt * 0.4);
        this.pitch = 0;
      }
      if (this.x < this.ax - 2) this.done = true;
    }
  }
}

class AirTrafficManager {
  constructor(city) {
    this.city = city;
    this.planes = [];
    this.timer = 6;
    this.nextTakeoff = true;
  }

  findAirport() {
    for (const t of this.city.tiles) {
      const b = t.bld;
      if (b && b.type === 'airport' && b.powered && b.watered && !b.onFire) return t;
    }
    return null;
  }

  update(dt) {
    const apt = this.findAirport();
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = AVIATION.spawnEvery;
      if (apt && this.planes.length < AVIATION.maxPlanes) {
        const mode = this.nextTakeoff ? 'takeoff' : 'landing';
        this.planes.push(new Airplane(mode, apt));
        this.nextTakeoff = !this.nextTakeoff;
        AudioSys.play('jet');
      }
    }
    for (let i = this.planes.length - 1; i >= 0; i--) {
      const p = this.planes[i];
      p.update(dt);
      if (p.done) this.planes.splice(i, 1);
    }
  }

  clear() { this.planes = []; }
}

/* ---------- 市民小人（沿街漫步） ---------- */
class Citizen {
  constructor(tile) {
    this.x = tile.x + 0.3 + Math.random() * 0.4;
    this.y = tile.y + 0.3 + Math.random() * 0.4;
    this.tile = { x: tile.x, y: tile.y };
    this.dx = 0; this.dy = 1;
    this.speed = 0.5 + Math.random() * 0.25;
    this.phase = Math.random() * Math.PI * 2;
    this.model = Math.floor(Math.random() * 5);
    this.done = false;
    this.city = null;
  }

  /* 选取下一个相邻路块（偏好不走回头路） */
  _next(city) {
    const opts = [];
    for (const [dx, dy] of DIRS4) {
      const nb = city.tile(this.tile.x + dx, this.tile.y + dy);
      if (nb && nb.road) opts.push([dx, dy, nb]);
    }
    if (!opts.length) return null;
    const fwd = opts.filter(o => !(o[0] === -Math.sign(this.dx || 0.001) && o[1] === -Math.sign(this.dy || 0.001)));
    const pool = fwd.length ? fwd : opts;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  update(dt, city) {
    this.city = city;
    this.phase += dt * this.speed * 3;
    /* 目标：当前路块中心附近 → 到达后选下一块 */
    const cx = this.tile.x + 0.5, cy = this.tile.y + 0.5;
    const dx = cx - this.x, dy = cy - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.18) {
      const nxt = this._next(city);
      if (!nxt) return;
      this.dx = nxt[0]; this.dy = nxt[1];
      this.x = cx; this.y = cy;
      this.tile = { x: nxt[2].x, y: nxt[2].y };
      return;
    }
    const step = Math.min(this.speed * dt, dist);
    this.x += dx / dist * step;
    this.y += dy / dist * step;
  }
}

class CitizenManager {
  constructor(city) {
    this.city = city;
    this.citizens = [];
    this.timer = 0;
  }

  targetCount() {
    return Math.max(0, Math.min(20, Math.floor((this.city.stats.pop || 0) / 30)));
  }

  _spawnHome() {
    /* 从住宅邻路格出生 */
    const homes = [];
    for (const t of this.city.tiles) {
      const b = t.bld;
      if (b && b.zone === Z_RES && b.level > 0 && b.pop > 0) {
        for (const [dx, dy] of DIRS4) {
          const nb = this.city.tile(t.x + dx, t.y + dy);
          if (nb && nb.road) homes.push(nb);
        }
      }
      if (homes.length > 12) break;
    }
    return homes.length ? homes[Math.floor(Math.random() * homes.length)] : this.city.tiles.find(t => t.road);
  }

  update(dt) {
    const target = this.targetCount();
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 1.2;
      if (this.citizens.length < target) {
        const t = this._spawnHome();
        if (t) this.citizens.push(new Citizen(t));
      } else if (this.citizens.length > target + 2) {
        this.citizens.pop();
      }
    }
    for (const cz of this.citizens) cz.update(dt, this.city);
  }

  clear() { this.citizens = []; }
}

/* ---------- 交通管理器 ---------- */
class TrafficManager {
  constructor(city) {
    this.city = city;
    this.cars = [];
    this.spawnTimer = 0;
    this.pf = new PathFinder(city);
    this._busy = [];          // 上一帧有车的路块下标（占用/拥堵只清这些，不再每帧扫全图）
  }

  targetCount() {
    const c = this.city, s = c.stats || {};
    return Math.min(TRAFFIC.maxCars, Math.floor((s.pop || 0) * TRAFFIC.carPerPop + (s.jobs || 0) * 0.04));
  }

  /* 收集可选起终点（通电通水在用建筑） */
  collectEndpoints() {
    const c = this.city;
    const homes = [], works = [], svc = [];
    for (const t of c.tiles) {
      const b = t.bld;
      if (!b || b.abandoned || b.onFire) continue;
      const roadAdj = this._roadAdj(t);
      if (!roadAdj) continue;
      if (b.zone === Z_RES && b.level > 0 && b.pop > 0 && b.powered && b.watered) homes.push({ t, w: b.pop });
      else if (b.zone === Z_COM && b.level > 0 && b.powered && b.watered) works.push({ t, w: 10 });
      else if (b.zone === Z_IND && b.level > 0 && b.powered && b.watered) works.push({ t, w: 8 });
      else if ((b.type === 'school' || b.type === 'hospital') && b.powered && b.watered) svc.push({ t, w: 3 });
    }
    return { homes, works, svc };
  }

  _roadAdj(t) {
    for (const [dx, dy] of DIRS4) {
      const nb = this.city.tile(t.x + dx, t.y + dy);
      if (nb && nb.road) return nb;
    }
    return null;
  }

  _pick(list) {
    let sum = 0;
    for (const it of list) sum += it.w;
    let r = Math.random() * sum;
    for (const it of list) { r -= it.w; if (r <= 0) return it.t; }
    return list[list.length - 1].t;
  }

  _roadTileNear(t) {
    const nb = this._roadAdj(t);
    return nb ? { x: nb.x, y: nb.y } : null;
  }

  trySpawn() {
    const eps = this.collectEndpoints();
    if (!eps.homes.length || (!eps.works.length && !eps.svc.length)) return;
    const home = this._pick(eps.homes);
    const dstPool = Math.random() < 0.85 || !eps.svc.length ? eps.works : eps.svc;
    if (!dstPool.length) return;
    const dst = this._pick(dstPool);
    const a = this._roadTileNear(home), b = this._roadTileNear(dst);
    if (!a || !b) return;
    const path = this.pf.findPath(a.x, a.y, b.x, b.y);
    if (!path || path.length < 2) return;
    this.cars.push(new Car(path));
  }

  update(dt) {
    const c = this.city, tiles = c.tiles;
    /* 出车节奏 */
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.45;
      if (this.cars.length < this.targetCount()) this.trySpawn();
    }
    /* 重置占用：只清上一帧有车的路块（其余路块的 carCount/congestion 本来就是 0），不再每帧扫 4096 格 */
    const prev = this._busy;
    for (let k = 0; k < prev.length; k++) tiles[prev[k]].carCount = 0;
    /* 行驶 */
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      car.update(dt, c);
      if (car.done || car.tileIdx < 0) { this.cars.splice(i, 1); continue; }
    }
    /* 占用与拥堵统计 */
    const busy = [];
    let pain = 0;
    for (const car of this.cars) {
      if (car.tileIdx >= 0) {
        const t = tiles[car.tileIdx];
        if (!t.carCount) busy.push(car.tileIdx);
        t.carCount = (t.carCount || 0) + 1;
        t.congestion = clamp(t.carCount / TRAFFIC.tileCapacity, 0, 1.5);
      }
      pain += 1 - car.speedFactor;
    }
    /* 上一帧有车、这一帧没车的路块：拥堵清零 */
    for (let k = 0; k < prev.length; k++) { const t = tiles[prev[k]]; if (!t.carCount) t.congestion = 0; }
    this._busy = busy;
    c.congestion = this.cars.length ? clamp(pain / this.cars.length, 0, 1) : 0;
  }

  clear() { this.cars = []; }
}
