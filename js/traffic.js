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

/* ---------- 飞机（机场航班：进近 → 接地滑跑 → 滑行 → 靠桥停靠 → 推出 → 滑行 → 起飞） ----------
   地面动作都在"机场本地坐标"里算（机场中心为原点，+x 沿跑道，-z 为临路航站楼一侧，布局常量 AIRPORT_*），
   每帧换算成网格坐标 x/y（格中心 = 下标 + 0.5）与机头朝向 hx/hz 交给 World.syncPlanes。
   rot 2 的机场整体转 180°：本地 (x,z) → (-x,-z)。旧存档的 4×2 机场没有机位，只在跑道上起降。 */
const AIR_LIVERY = ['#d94f4f', '#2f6fd0', '#2fae7a', '#e8a23a', '#8a5fd0', '#1aa3b8'];

function airportLayout(tile) {
  const b = tile.bld, fb = footBounds(b.foot && b.foot.length ? b.foot : [[0, 0]]);
  const full = fb.w >= 8 && fb.h >= 6;
  return {
    cx: tile.x + fb.cx + 0.5, cy: tile.y + fb.cy + 0.5, s: b.rot === 2 ? -1 : 1,
    hw: fb.w / 2, runZ: full ? AIRPORT_RUN_Z : fb.h / 2 - 0.5, taxiZ: AIRPORT_TAXI_Z, parkZ: AIRPORT_PARK_Z,
    gates: full ? AIRPORT_GATES : [], full,
  };
}

class Airplane {
  /* mode: 'parked'（停在机位 gate）/ 'landing'（远处进近，落地后去机位 gate；旧机场 gate=-1 落地即结束）/ 'takeoff'（旧机场：跑道头直接起飞） */
  constructor(L, mode, gate) {
    const A = AVIATION;
    this.L = L; this.gate = gate; this.holdsGate = gate >= 0;
    this.color = AIR_LIVERY[Math.floor(Math.random() * AIR_LIVERY.length)];
    this.alt = A.groundY; this.pitch = 0; this.v = 0; this.done = false; this.parkT = 0; this.path = null;
    if (mode === 'parked') {
      this.lx = L.gates[gate]; this.lz = L.parkZ; this.ang = -Math.PI / 2; this.phase = 'park';
    } else if (mode === 'landing') {
      this.xT = -L.hw + 1.0;                       // 接地点：跑道西头往里半格
      this.lx = this.xT - 36; this.lz = L.runZ; this.ang = 0;
      this.v = A.approachSpeed; this.alt = A.cruiseY; this.phase = 'approach';
    } else {
      this.lx = -L.hw + 0.5; this.lz = L.runZ; this.ang = 0; this.v = A.taxiSpeed; this.phase = 'roll';
    }
    this._sync();
  }

  /* 推出（倒退到滑行道）→ 沿滑行道到西头 → 联络道进跑道 → 对准 → 起飞 */
  depart() {
    const L = this.L, e = -L.hw + 0.5;
    this.path = [{ x: this.lx, z: L.taxiZ, rev: true }, { x: e, z: L.taxiZ }, { x: e, z: L.runZ }];
    this.after = 'lineup'; this.phase = 'path';
  }

  _turnTo(target, dt) {
    let d = target - this.ang;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const m = AVIATION.turnRate * dt;
    this.ang += Math.max(-m, Math.min(m, d));
    return Math.abs(d) <= m;
  }
  _pitchTo(target, dt) { this.pitch += (target - this.pitch) * Math.min(1, dt * 4); }

  update(dt) {
    const A = AVIATION, L = this.L;
    switch (this.phase) {
      case 'park':
        this.parkT += dt;
        break;
      case 'path': {
        let move = A.taxiSpeed * dt, turned = false;
        while (move > 1e-9 && this.path.length) {
          const wp = this.path[0], dx = wp.x - this.lx, dz = wp.z - this.lz, d = Math.hypot(dx, dz);
          if (!turned && d > 1e-6) { this._turnTo(wp.rev ? Math.atan2(-dz, -dx) : Math.atan2(dz, dx), dt); turned = true; }
          if (d <= move) { this.lx = wp.x; this.lz = wp.z; move -= d; this.path.shift(); }
          else { this.lx += dx / d * move; this.lz += dz / d * move; move = 0; }
        }
        if (!this.path.length) {
          if (this.after === 'lineup') this.phase = 'lineup';
          else { this.phase = 'dock'; this.parkT = 0; this.v = 0; }
        }
        break;
      }
      case 'dock':                                    // 到位后把机头摆正对准航站楼
        this.parkT += dt;
        if (this._turnTo(-Math.PI / 2, dt)) { this.ang = -Math.PI / 2; this.phase = 'park'; }
        break;
      case 'lineup':                                  // 原地转向对准跑道
        if (this._turnTo(0, dt)) {
          this.ang = 0; this.phase = 'roll'; this.v = A.taxiSpeed; this.holdsGate = false;   // 起降无音效
        }
        break;
      case 'roll':                                    // 起飞滑跑加速
        this.v += 1.8 * dt; this.lx += this.v * dt; this.alt = A.groundY;
        if (this.v >= A.rotateSpeed) this.phase = 'climb';
        break;
      case 'climb':                                   // 抬头爬升，飞出地图后结束
        this.v = Math.min(A.speed, this.v + 1.0 * dt);
        this.lx += this.v * dt;
        this.alt = Math.min(A.cruiseY, this.alt + this.v * 0.3 * dt);
        this._pitchTo(this.alt < A.cruiseY - 0.05 ? 0.28 : 0, dt);
        break;
      case 'approach': {                              // 沿 0.14 下滑道进近，接地后转滑跑
        this.lx += this.v * dt;
        const g = A.groundY + (this.xT - this.lx) * 0.14;
        this.alt = Math.max(A.groundY, Math.min(A.cruiseY, g));
        this._pitchTo(g < A.cruiseY && this.alt > A.groundY + 0.03 ? -0.08 : 0, dt);
        if (this.lx >= this.xT) { this.lx = this.xT; this.alt = A.groundY; this.phase = 'rollout'; }
        break;
      }
      case 'rollout': {                               // 减速滑跑到跑道东头，转入联络道 → 滑行道 → 机位
        this._pitchTo(0, dt);
        this.v = Math.max(A.taxiSpeed, this.v - 1.5 * dt);
        this.lx += this.v * dt;
        const exitX = L.hw - 0.5;
        if (this.lx >= exitX) {
          this.lx = exitX;
          if (L.full && this.gate >= 0) {
            const gx = L.gates[this.gate];
            this.path = [{ x: exitX, z: L.taxiZ }, { x: gx, z: L.taxiZ }, { x: gx, z: L.parkZ }];
            this.after = 'park'; this.phase = 'path'; this.v = A.taxiSpeed;
          } else this.done = true;
        }
        break;
      }
    }
    this._sync();
    if (this.phase === 'climb' && (this.x < -8 || this.x > MAP_W + 8 || this.y < -8 || this.y > MAP_H + 8)) this.done = true;
  }

  /* 本地 → 网格坐标与朝向（渲染读 x/y/alt/hx/hz/pitch） */
  _sync() {
    const L = this.L;
    this.x = L.cx + L.s * this.lx; this.y = L.cy + L.s * this.lz;
    this.hx = L.s * Math.cos(this.ang); this.hz = L.s * Math.sin(this.ang);
  }
}

class AirTrafficManager {
  constructor(city) {
    this.city = city;
    this.planes = [];
    this.timer = 3;
    this.nextTakeoff = false;
    this.aptKey = null;
    this.L = null;
  }

  findAirport() {
    for (const t of this.city.tiles) {
      const b = t.bld;
      if (b && b.type === 'airport' && b.powered && b.watered && !b.onFire) return t;
    }
    return null;
  }

  /* 跑道/滑行道上有飞机（滑行、滑跑、进近）时不安排下一架；停靠与爬升离场不占用 */
  busy() { return this.planes.some(p => p.phase !== 'park' && p.phase !== 'climb'); }

  update(dt) {
    const apt = this.findAirport();
    const key = apt ? apt.i + ':' + (apt.bld.rot || 0) + ':' + (apt.bld.foot ? apt.bld.foot.length : 1) : null;
    if (key !== this.aptKey) {
      /* 机场建成/拆除/停电：重置航班；新机场先停 2 架客机，马上有生气 */
      this.aptKey = key; this.planes = []; this.timer = 3;
      this.L = apt ? airportLayout(apt) : null;
      if (this.L && this.L.full) {
        for (const g of [0, 2]) { const p = new Airplane(this.L, 'parked', g); p.parkT = g * 4; this.planes.push(p); }
      }
    }
    if (!this.L) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 1;
      if (!this.busy() && this.planes.length < AVIATION.maxPlanes) {
        const L = this.L;
        if (L.full) {
          const ready = this.planes.filter(p => p.phase === 'park' && p.parkT >= AVIATION.minPark).sort((a, b) => b.parkT - a.parkT);
          const used = new Set(this.planes.filter(p => p.holdsGate).map(p => p.gate));
          const free = L.gates.map((_, g) => g).filter(g => !used.has(g));
          if (ready.length && (this.nextTakeoff || !free.length)) {
            ready[0].depart(); this.nextTakeoff = false; this.timer = AVIATION.spawnEvery;
          } else if (free.length) {
            this.planes.push(new Airplane(L, 'landing', free[Math.floor(Math.random() * free.length)]));
            this.nextTakeoff = true; this.timer = AVIATION.spawnEvery;
          }
        } else {
          this.planes.push(new Airplane(L, this.nextTakeoff ? 'takeoff' : 'landing', -1));
          this.nextTakeoff = !this.nextTakeoff; this.timer = AVIATION.spawnEvery;
        }
      }
    }
    for (let i = this.planes.length - 1; i >= 0; i--) {
      const p = this.planes[i];
      p.update(dt);
      if (p.done) this.planes.splice(i, 1);
    }
  }

  clear() { this.planes = []; this.aptKey = null; this.L = null; }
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
