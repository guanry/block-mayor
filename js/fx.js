/* ============================================================
 * 方块市长 BLOCK MAYOR —— fx.js
 * 体素粒子特效：火灾火焰/烟雾、施工烟尘、推平碎屑
 * 使用与车辆相同的动态 thin-instance 方案
 * ============================================================ */
'use strict';

const FX = {
  MAX: 320,
  parts: [],           // {x,y,z,vx,vy,vz,age,life,s0,s1,c0,c1,grav}
  _mesh: null,

  init(world) {
    this.world = world;
    const mesh = world._makeCube('cubeFx', world._matSolid);
    this._mat = new Float32Array(this.MAX * 16);
    this._col = new Float32Array(this.MAX * 4);
    mesh.thinInstanceSetBuffer('matrix', this._mat, 16, false);
    mesh.thinInstanceSetBuffer('color', this._col, 4, false);
    mesh.thinInstanceCount = 0;
    this._mesh = mesh;
  },

  /* 通用发射 */
  emit(x, y, z, o) {
    if (this.parts.length >= this.MAX - o.count) return;
    for (let i = 0; i < o.count; i++) {
      this.parts.push({
        x: x + (Math.random() - 0.5) * (o.spread || 0.3),
        y: y + Math.random() * (o.jitter || 0.1),
        z: z + (Math.random() - 0.5) * (o.spread || 0.3),
        vx: (Math.random() - 0.5) * (o.vx || 0.3),
        vy: (o.vy || 0.8) * (0.6 + Math.random() * 0.8),
        vz: (Math.random() - 0.5) * (o.vz || 0.3),
        age: 0,
        life: (o.life || 1) * (0.7 + Math.random() * 0.6),
        s0: o.s0 || 0.12, s1: o.s1 || 0.18,
        c0: o.c0 || '#ffb050', c1: o.c1 || '#555555',
        grav: o.grav || 0,
      });
    }
  },

  /* 火灾：持续从着火格冒火苗+烟 */
  fireTile(gx, gy, dt) {
    if (Math.random() < dt * 22) {
      this.emit(World.g2w(gx), 0.5 + Math.random() * 0.5, World.g2wz(gy), {
        count: 1, spread: 0.34, vy: 1.1, life: 0.6, s0: 0.16, s1: 0.1,
        c0: '#ff9a30', c1: '#e05a20',
      });
    }
    if (Math.random() < dt * 9) {
      this.emit(World.g2w(gx), 0.8 + Math.random() * 0.6, World.g2wz(gy), {
        count: 1, spread: 0.3, vy: 0.7, life: 1.6, s0: 0.2, s1: 0.42,
        c0: '#8a8a8a', c1: '#3a3a3a',
      });
    }
  },

  /* 施工烟尘 */
  buildDust(gx, gy) {
    this.emit(World.g2w(gx), 0.15, World.g2wz(gy), {
      count: 8, spread: 0.5, vy: 0.5, vx: 0.6, vz: 0.6, life: 0.7, s0: 0.14, s1: 0.3,
      c0: '#d8cfb8', c1: '#a8a08a', grav: -0.5,
    });
  },

  /* 城市进化彩屑（市政厅上空喷发） */
  levelBurst(gx, gy) {
    for (let i = 0; i < 26; i++) {
      this.emit(World.g2w(gx), 1.4, World.g2wz(gy), {
        count: 1, spread: 0.15, vy: 1.7 + Math.random() * 0.8, vx: 1.1, vz: 1.1,
        life: 1.15, s0: 0.12, s1: 0.08, grav: -2.4,
        c0: NEONS[i % NEONS.length], c1: NEONS[(i + 3) % NEONS.length],
      });
    }
  },

  /* 火箭发射：喷口火焰 + 发射台烟云 */
  rocketFlame(gx, gy, rocketY) {
    const wx = World.g2w(gx), wz = World.g2wz(gy);
    if (Math.random() < 0.85) {
      this.emit(wx + (Math.random() - 0.5) * 0.2, Math.max(0.3, 0.3 + rocketY * 0.6), wz + (Math.random() - 0.5) * 0.2, {
        count: 1, spread: 0.06, vy: -1.4, life: 0.4, s0: 0.2, s1: 0.1,
        c0: '#ffd977', c1: '#ff7a30',
      });
    }
    if (Math.random() < 0.7) {
      this.emit(wx + (Math.random() - 0.5) * 0.7, 0.25, wz + (Math.random() - 0.5) * 0.7, {
        count: 1, spread: 0.2, vy: 0.6, vx: 0.9, vz: 0.9, life: 1.8, s0: 0.18, s1: 0.55,
        c0: '#d8d8d8', c1: '#8a8a8a',
      });
    }
  },

  /* 火电厂烟囱持续冒烟（故障中不冒） */
  /* 火电厂列表由 World.syncCity 维护（城市变化时才重扫），这里每帧只遍历几座电厂 */
  coalSmoke(dt) {
    for (const t of World._coalPlants || []) {
      const b = t.bld;
      if (!b || b.type !== 'power_coal' || b.offline > 0) continue;
      if (Math.random() < dt * 2.6) {
        const wx = World.g2w(t.x) + (Math.random() < 0.5 ? -0.22 : 0.1);
        this.emit(wx, 1.5, World.g2wz(t.y) + 0.24, {
          count: 1, spread: 0.03, vy: 0.22, vx: 0.16, vz: 0.12, life: 1.6, s0: 0.08, s1: 0.2,
          c0: '#8f8f8f', c1: '#555555',
        });
      }
    }
  },
  /* 推平碎屑 */
  rubbleBurst(gx, gy) {
    this.emit(World.g2w(gx), 0.2, World.g2wz(gy), {
      count: 12, spread: 0.4, vy: 1.4, vx: 1.0, vz: 1.0, life: 0.8, s0: 0.12, s1: 0.08,
      c0: '#b8b0a0', c1: '#787068', grav: -2.2,
    });
  },

  update(dt) {
    const mats = this._mat, cols = this._col;
    let n = 0;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age >= p.life) { this.parts.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy = 0; }
      if (n >= this.MAX) continue;
      const f = p.age / p.life;
      const s = p.s0 + (p.s1 - p.s0) * f;
      const o = n * 16;
      mats[o] = s; mats[o + 1] = 0; mats[o + 2] = 0; mats[o + 3] = 0;
      mats[o + 4] = 0; mats[o + 5] = s; mats[o + 6] = 0; mats[o + 7] = 0;
      mats[o + 8] = 0; mats[o + 9] = 0; mats[o + 10] = s; mats[o + 11] = 0;
      mats[o + 12] = p.x; mats[o + 13] = p.y; mats[o + 14] = p.z; mats[o + 15] = 1;
      const a = _COLORS(p.c0), b = _COLORS(p.c1);
      const co = n * 4;
      cols[co] = a[0] + (b[0] - a[0]) * f;
      cols[co + 1] = a[1] + (b[1] - a[1]) * f;
      cols[co + 2] = a[2] + (b[2] - a[2]) * f;
      cols[co + 3] = 1;
      n++;
    }
    this._mesh.thinInstanceCount = n;
    if (n > 0) {
      this._mesh.thinInstanceBufferUpdated('matrix');
      this._mesh.thinInstanceBufferUpdated('color');
    }
  },

  clear() { this.parts = []; },
};
