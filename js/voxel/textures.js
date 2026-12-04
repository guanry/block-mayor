/* 方块市长 · 方块纹理与方块定义（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 程序化像素纹理（16×16）+ 方块定义
 * 纯 JS：返回 RGBA 数组，浏览器与 Node 预览共用
 * ============================================================ */
const TEX = (() => {
  const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const cl = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  const sh = (c, f) => [cl(c[0] * f), cl(c[1] * f), cl(c[2] * f)];
  const mix = (a, b, t) => [cl(a[0] + (b[0] - a[0]) * t), cl(a[1] + (b[1] - a[1]) * t), cl(a[2] + (b[2] - a[2]) * t)];
  function rnd(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function tile() {
    const d = new Uint8ClampedArray(16 * 16 * 4);
    const t = {
      d,
      px(x, y, c, a) { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a == null ? 255 : a; },
      get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; },
      fill(fn) { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = fn(x, y); if (r) t.px(x, y, r[0], r[1]); } return t; },
    };
    return t;
  }
  const seedOf = s => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  /* 基础：带明暗噪点的纯色 */
  const noise = (base, amp, seed, specks) => {
    const r = rnd(seed), c = hex(base);
    return tile().fill(() => {
      let col = sh(c, 1 + (r() - 0.5) * amp);
      if (specks) for (const [sc, p] of specks) if (r() < p) col = sh(hex(sc), 1 + (r() - 0.5) * amp * 0.6);
      return [col];
    });
  };
  /* 砖缝图案：w×h 砖，奇数行错缝 */
  const bricksPat = (brick, mortar, w, h, amp, seed, vary) => {
    const r = rnd(seed), b = hex(brick), m = hex(mortar), shades = {};
    return tile().fill((x, y) => {
      const row = Math.floor(y / h), off = row % 2 ? w / 2 : 0, col = Math.floor((x + off) / w);
      if (y % h === h - 1 || (x + off) % w === w - 1) return [sh(m, 1 + (r() - 0.5) * 0.15)];
      const k = row + ',' + col; if (!(k in shades)) shades[k] = 1 + (r() - 0.5) * (vary || 0.18);
      return [sh(b, shades[k] * (1 + (r() - 0.5) * amp))];
    });
  };
  const planks = (base, seed) => {
    const r = rnd(seed), c = hex(base), seams = [3, 11, 7, 14].map(s => (s + Math.floor(r() * 3)) % 16);
    return tile().fill((x, y) => {
      const row = Math.floor(y / 4);
      if (y % 4 === 3) return [sh(c, 0.68)];
      if (x === seams[row]) return [sh(c, 0.74)];
      const grain = Math.sin((x + row * 5) * 0.9) * 0.04;
      return [sh(c, 1 + grain + (r() - 0.5) * 0.1)];
    });
  };
  const P = {};
  /* —— 自然 —— */
  P.grass_top = () => noise('#7ab64a', 0.22, 1, [['#5f9a37', 0.18], ['#8fcb5a', 0.1]]);
  P.dirt = () => noise('#8b6240', 0.28, 2, [['#6d4b30', 0.16], ['#a37a52', 0.1]]);
  P.grass_side = () => { const t = P.dirt(), r = rnd(3), g = hex('#7ab64a');
    for (let x = 0; x < 16; x++) { const h = 2 + Math.floor(r() * 3); for (let y = 0; y < h; y++) t.px(x, y, sh(g, 0.85 + r() * 0.25)); } return t; };
  P.stone = () => noise('#8a8a8a', 0.18, 4, [['#767676', 0.18], ['#9c9c9c', 0.1]]);
  P.gravel = () => noise('#878079', 0.35, 5, [['#6a6460', 0.25], ['#a59d95', 0.2]]);
  P.path_top = () => noise('#a68a58', 0.2, 6, [['#917548', 0.2], ['#b89c68', 0.12]]);
  P.farmland = () => { const r = rnd(7), c = hex('#5c3e27'); return tile().fill((x, y) => [sh(c, (y % 4 === 0 ? 0.75 : 1) * (1 + (r() - 0.5) * 0.25))]); };
  P.leaves = () => noise('#4d8a31', 0.35, 8, [['#356624', 0.22], ['#68a845', 0.14]]);
  P.leaves_bright = () => noise('#5fae4a', 0.32, 9, [['#3f8a3a', 0.2], ['#86cf6a', 0.16]]);
  P.hedge = () => noise('#3f7a2c', 0.3, 10, [['#2c5a20', 0.25], ['#5a9a40', 0.12]]);
  P.water = () => { const r = rnd(11), c = hex('#3a72d8'); return tile().fill((x, y) => [sh(c, 1 + (Math.sin((x + y * 2) * 0.7) * 0.08) + (r() - 0.5) * 0.08), 190]); };
  P.wheat = () => { const r = rnd(12); return tile().fill((x, y) => [x % 3 === 0 ? sh(hex('#c9a83c'), 1 + (r() - 0.5) * 0.2) : sh(hex('#a5b84a'), 0.9 + r() * 0.2)]); };
  P.carrot = () => { const r = rnd(13); return tile().fill((x, y) => [y < 6 ? sh(hex('#ff8a2a'), 0.9 + r() * 0.2) : sh(hex('#4f9a35'), 0.9 + r() * 0.2)]); };
  P.flower_red = () => noise('#d8343a', 0.2, 14, [['#f0d040', 0.08]]);
  P.flower_yellow = () => noise('#f2cf3a', 0.2, 15, [['#e08a2a', 0.08]]);
  /* —— 木材 —— */
  P.log = () => { const r = rnd(16), c = hex('#6b4f33'); const cols = Array.from({ length: 16 }, () => 0.8 + r() * 0.35);
    return tile().fill((x, y) => [sh(c, cols[x] * (1 + (r() - 0.5) * 0.12) * (((x * 7 + y * 3) % 11 === 0) ? 0.7 : 1))]); };
  P.log_h = () => { const t = tile(), s = P.log(); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t.px(x, y, s.get(y, x)); return t; };
  P.log_top = () => { const a = hex('#b08a56'), b = hex('#94703f'), bark = hex('#5a4229'), r = rnd(17);
    return tile().fill((x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (d > 6.6) return [sh(bark, 0.9 + r() * 0.2)];
      return [sh(Math.floor(d) % 2 ? a : b, 1 + (r() - 0.5) * 0.08)]; }); };
  P.birch_log = () => { const r = rnd(18); return tile().fill((x, y) => [r() < 0.12 || ((x * 5 + y * 11) % 17 === 0) ? sh(hex('#3a3a36'), 1) : sh(hex('#e2ddd2'), 0.92 + r() * 0.1)]); };
  P.oak_planks = () => planks('#b08a52', 19);
  P.spruce_planks = () => planks('#7a5634', 20);
  P.birch_planks = () => planks('#d6c48c', 21);
  P.bookshelf = () => { const t = P.oak_planks(), r = rnd(22), books = ['#a8322e', '#2f5fa8', '#3f8a3a', '#c8a23a', '#6a3f8a', '#e8e0d0'];
    for (const y0 of [1, 9]) { let x = 1; while (x < 15) { const w = 1 + Math.floor(r() * 2), c = hex(books[Math.floor(r() * books.length)]), h = 5 + Math.floor(r() * 2);
      for (let k = 0; k < w && x < 15; k++, x++) for (let y = y0 + 6 - h; y < y0 + 6; y++) t.px(x, y, sh(c, k ? 0.85 : 1)); x += r() < 0.2 ? 1 : 0; } } return t; };
  P.wood_clad = () => { const r = rnd(23), c = hex('#b37a46'); return tile().fill((x) => [x % 4 === 3 ? sh(c, 0.55) : sh(c, 1 + Math.sin(x * 2.1) * 0.05 + (r() - 0.5) * 0.08)]); };
  P.door_b = () => { const t = planks('#9a7440', 24); for (let y = 0; y < 16; y++) { t.px(0, y, hex('#5a4028')); t.px(15, y, hex('#5a4028')); } for (let x = 0; x < 16; x++) t.px(x, 15, hex('#5a4028')); t.px(12, 3, hex('#d8c060')); t.px(12, 4, hex('#d8c060')); return t; };
  P.door_t = () => { const t = P.door_b(); for (let x = 3; x <= 12; x++) for (let y = 3; y <= 10; y++) t.px(x, y, (x === 7 || x === 8 || y === 6) ? hex('#5a4028') : hex('#a8d8e8')); for (let x = 0; x < 16; x++) t.px(x, 0, hex('#5a4028')); t.px(12, 3, hex('#a8d8e8')); t.px(12, 4, hex('#a8d8e8')); return t; };
  P.chalkboard = () => { const r = rnd(25), t = noise('#2f4434', 0.1, 25); for (let i = 0; i < 16; i++) { t.px(i, 0, hex('#7a5a34')); t.px(i, 15, hex('#7a5a34')); }
    for (let k = 0; k < 3; k++) { const y = 4 + k * 4; for (let x = 2; x < 6 + Math.floor(r() * 8); x++) if (r() < 0.8) t.px(x, y, hex('#e6ede6')); } return t; };
  /* —— 石材 —— */
  P.cobble = () => { const r = rnd(26), pts = Array.from({ length: 9 }, () => [r() * 16, r() * 16, 0.8 + r() * 0.35]);
    return tile().fill((x, y) => { let d1 = 99, d2 = 99, k = 0;
      for (let i = 0; i < pts.length; i++) for (const ox of [-16, 0, 16]) for (const oy of [-16, 0, 16]) { const d = Math.hypot(x - pts[i][0] - ox, y - pts[i][1] - oy); if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d; }
      if (d2 - d1 < 1.1) return [sh(hex('#5c5c5c'), 0.9 + r() * 0.15)];
      return [sh(hex('#8e8e8e'), pts[k][2] * (1 - d1 * 0.02) * (1 + (r() - 0.5) * 0.12))]; }); };
  P.stone_bricks = () => bricksPat('#8a8a88', '#666664', 8, 8, 0.12, 27, 0.12);
  P.bricks = () => bricksPat('#9c4a36', '#b6aa98', 8, 4, 0.14, 28, 0.2);
  P.mud = () => noise('#9b7a55', 0.2, 29, [['#c4a46a', 0.12], ['#7b5d40', 0.12]]);
  P.slate = () => { const r = rnd(30), c = hex('#4a5060'); return tile().fill((x, y) => { const row = Math.floor(y / 4), off = row % 2 ? 2 : 0;
      if (y % 4 === 3 || (x + off) % 4 === 3) return [sh(c, 0.7)]; return [sh(c, 1 + (r() - 0.5) * 0.16 + (y % 4 === 0 ? 0.08 : 0))]; }); };
  P.quartz = () => noise('#eeebe4', 0.035, 31);
  P.quartz_pillar = () => { const r = rnd(32); return tile().fill((x) => [sh(hex('#ece8e0'), (x % 4 === 0 ? 0.9 : 1) * (1 + (r() - 0.5) * 0.03))]); };
  P.paving = () => bricksPat('#c9c6bf', '#a9a69f', 8, 8, 0.05, 33, 0.06);
  /* —— 金属 / 混凝土 —— */
  P.iron = () => { const t = noise('#dcdcdc', 0.05, 34); for (let i = 0; i < 16; i++) { t.px(i, 0, hex('#b4b4b4')); t.px(0, i, hex('#b4b4b4')); t.px(i, 15, hex('#a0a0a0')); t.px(15, i, hex('#a0a0a0')); } return t; };
  P.dark_iron = () => noise('#3a3d42', 0.12, 35);
  P.gold = () => { const t = noise('#f2c94c', 0.08, 36); for (let i = 0; i < 16; i++) { t.px(i, 15, hex('#c99a2e')); t.px(15, i, hex('#c99a2e')); t.px(i, 0, hex('#fff0a0')); t.px(0, i, hex('#fff0a0')); } for (let k = 3; k < 8; k++) t.px(k, k - 1, hex('#fff6c8')); return t; };
  P.copper = () => noise('#5aa894', 0.22, 37, [['#3f8a78', 0.2], ['#86c8b4', 0.1]]);
  for (const [n, c] of [['white_concrete', '#e9ecec'], ['light_gray_concrete', '#9ea0a0'], ['gray_concrete', '#5f6266'], ['blue_concrete', '#2d4fa0']]) P[n] = (s => () => noise(c, 0.03, s))(seedOf(n));
  for (const [n, c] of [['wool_red', '#c03a33'], ['wool_orange', '#ef7a1e']]) P[n] = (s => () => { const r = rnd(s); return tile().fill((x, y) => [sh(hex(c), 1 + ((x + y) % 3 === 0 ? -0.06 : 0) + (r() - 0.5) * 0.1)]); })(seedOf(n));
  P.court = () => noise('#3a7ea0', 0.04, 38);
  P.court_key = () => noise('#c9563e', 0.04, 39);
  P.court_line = () => noise('#f2f2ee', 0.03, 40);
  P.asphalt = () => noise('#3b3e43', 0.25, 41, [['#2c2e32', 0.15], ['#54575c', 0.1]]);
  P.asphalt_dark = () => noise('#25272d', 0.2, 42, [['#1c1d22', 0.15], ['#3a3c44', 0.08]]);
  P.road_line = () => { const t = P.asphalt(); for (let x = 0; x < 16; x++) for (let y = 6; y <= 9; y++) t.px(x, y, hex('#f2f0e8')); return t; };
  P.solar = () => { const r = rnd(43); return tile().fill((x, y) => [x % 4 === 0 || y % 5 === 0 ? sh(hex('#a8b8cc'), 1) : sh(hex('#1d3566'), 1 + (x + y > 18 && x + y < 21 ? 0.5 : 0) + (r() - 0.5) * 0.06)]); };
  P.pad = () => noise('#3c4048', 0.08, 44);
  P.pad_mark = () => noise('#f2c13a', 0.06, 45);
  P.pad_h = () => noise('#f2f2f2', 0.03, 46);
  /* —— 玻璃（半透明）—— */
  P.glass_framed = () => tile().fill((x, y) => { if (x === 0 || x === 15 || y === 0 || y === 15) return [hex('#f4f1ea'), 255]; if (x === 7 || x === 8) return [hex('#f4f1ea'), 255];
      if ((x + y) % 13 === 0 || (x + y) % 13 === 1) return [hex('#ffffff'), 150]; return [hex('#bfdce8'), 80]; });
  P.glass_clear = () => tile().fill((x, y) => { if (x === 0 || x === 15) return [hex('#d8dee4'), 255]; if (y === 0 || y === 15) return [hex('#d8dee4'), 255];
      if ((x + y) % 17 === 0 || (x + y) % 17 === 1) return [hex('#ffffff'), 140]; return [hex('#a8d0e0'), 70]; });
  P.glass_door = () => { const t = P.glass_clear(); for (let y = 6; y <= 9; y++) { t.px(6, y, hex('#9aa0a6')); t.px(9, y, hex('#9aa0a6')); } for (let y = 0; y < 16; y++) t.px(7, y, hex('#d8dee4')), t.px(8, y, hex('#d8dee4')); return t; };
  P.glass_curtain = () => tile().fill((x, y) => { if (y === 0 || y === 15) return [hex('#cfd6dc'), 255]; if (x === 0 || x === 15) return [hex('#e6eaee'), 255];
      if ((x + y) % 15 === 0 || (x + y) % 15 === 1) return [hex('#e8f4ff'), 170]; return [hex('#6f9cbc'), 140]; });
  P.glass_blue = () => tile().fill((x, y) => { if (y === 0 || y === 15) return [hex('#e8f4f8'), 230]; if ((x + y) % 11 === 0) return [hex('#ffffff'), 130]; return [hex('#5fb4d8'), 95]; });
  P.dark_glass = () => noise('#22303a', 0.08, 47);
  /* —— 发光 —— */
  P.lantern = () => tile().fill((x, y) => { if (y < 2 || y > 13 || x < 2 || x > 13) return [hex('#3a3632')]; if (x === 7 || x === 8) return [hex('#5a524a')]; return [sh(hex('#ffc860'), 1 + (6 - Math.abs(y - 7.5)) * 0.03)]; });
  P.sea_lantern = () => { const r = rnd(48); return tile().fill((x, y) => [x % 5 === 0 || y % 5 === 0 ? hex('#a8e0d8') : sh(hex('#e8fbf6'), 0.95 + r() * 0.08)]); };
  P.cyan_light = () => tile().fill((x, y) => [sh(hex('#5ff2ff'), 0.9 + 0.1 * Math.sin(x * 0.4))]);
  P.red_light = () => noise('#ff4a4a', 0.06, 49);
  /* 钟面 32×32 切 4 块 */
  const dial = (() => { const d = []; for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const dx = x - 15.5, dy = y - 15.5, r = Math.hypot(dx, dy); let c = hex('#9c4a36');
      if (r < 14.5) c = hex('#f2eee2'); if (r >= 12.8 && r < 14.5) c = hex('#c9a23a');
      const a = Math.atan2(dy, dx); if (r > 10 && r < 12.5 && Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) > 0.42) c = hex('#2a2a2a');
      const along = (ang, len, w) => { const ux = Math.cos(ang), uy = Math.sin(ang), t = dx * ux + dy * uy, n = Math.abs(-dx * uy + dy * ux); return t > -1 && t < len && n < w; };
      if (along(-Math.PI / 2 - 0.5236 * 2, 7.5, 1.1) || along(-Math.PI / 2 + 0.5236 * 2, 10.5, 0.8)) c = hex('#1e1e1e');
      if (r < 1.6) c = hex('#c9a23a'); d.push(c); } return d; })();
  for (const [q, ox, oy] of [['tl', 0, 0], ['tr', 16, 0], ['bl', 0, 16], ['br', 16, 16]])
    P['clock_' + q] = () => tile().fill((x, y) => [dial[(oy + y) * 32 + ox + x]]);
  /* 平均色（Node 预览、材料色块用） */
  const avg = t => { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < t.d.length; i += 4) { if (t.d[i + 3] < 128) continue; r += t.d[i]; g += t.d[i + 1]; b += t.d[i + 2]; n++; }
    if (!n) { for (let i = 0; i < t.d.length; i += 4) { r += t.d[i]; g += t.d[i + 1]; b += t.d[i + 2]; n++; } } return [r / n, g / n, b / n]; };
  return { P, avg, hex };
})();

/* 方块定义：all / top / side / bottom 或逐面 px nx py ny pz nz；mat: solid / glass / water / emit */
const BLOCKS = {
  grass: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, dirt: { all: 'dirt' }, stone: { all: 'stone' }, gravel: { all: 'gravel' },
  path: { top: 'path_top', side: 'dirt', bottom: 'dirt' }, farmland: { top: 'farmland', side: 'dirt', bottom: 'dirt' },
  leaves: { all: 'leaves' }, leaves_bright: { all: 'leaves_bright' }, hedge: { all: 'hedge' }, water: { all: 'water', mat: 'water' },
  wheat: { all: 'wheat' }, carrot: { all: 'carrot' }, flower_red: { all: 'flower_red' }, flower_yellow: { all: 'flower_yellow' },
  oak_log: { top: 'log_top', side: 'log', bottom: 'log_top' }, log_y: { top: 'log_top', side: 'log', bottom: 'log_top' },
  log_x: { px: 'log_top', nx: 'log_top', py: 'log_h', ny: 'log_h', pz: 'log_h', nz: 'log_h' },
  log_z: { pz: 'log_top', nz: 'log_top', py: 'log', ny: 'log', px: 'log_h', nx: 'log_h' },
  birch_log: { top: 'log_top', side: 'birch_log', bottom: 'log_top' },
  oak_planks: { all: 'oak_planks' }, spruce_planks: { all: 'spruce_planks' }, birch_planks: { all: 'birch_planks' },
  oak_fence: { all: 'oak_planks' }, spruce_fence: { all: 'spruce_planks' },
  bookshelf: { top: 'oak_planks', side: 'bookshelf', bottom: 'oak_planks' }, wood_clad: { all: 'wood_clad' },
  door_b: { all: 'oak_planks', pz: 'door_b', nz: 'door_b' }, door_t: { all: 'oak_planks', pz: 'door_t', nz: 'door_t' },
  chalkboard: { all: 'mud', pz: 'chalkboard' }, hay: { top: 'hay_top', side: 'hay_side', bottom: 'hay_top' },
  cobble: { all: 'cobble' }, stone_bricks: { all: 'stone_bricks' }, bricks: { all: 'bricks' }, mud: { all: 'mud' }, slate: { all: 'slate' },
  quartz: { all: 'quartz' }, quartz_pillar: { top: 'quartz', side: 'quartz_pillar', bottom: 'quartz' }, paving: { all: 'paving' },
  iron: { all: 'iron' }, dark_iron: { all: 'dark_iron' }, gold: { all: 'gold' }, bell: { all: 'gold' }, copper: { all: 'copper' },
  white_concrete: { all: 'white_concrete' }, light_gray_concrete: { all: 'light_gray_concrete' }, gray_concrete: { all: 'gray_concrete' }, blue_concrete: { all: 'blue_concrete' },
  wool_red: { all: 'wool_red' }, wool_orange: { all: 'wool_orange' },
  court: { all: 'court' }, court_key: { all: 'court_key' }, court_line: { all: 'court_line' },
  asphalt: { all: 'asphalt' }, asphalt_dark: { all: 'asphalt_dark' }, road_line: { top: 'road_line', side: 'asphalt', bottom: 'asphalt' },
  solar: { top: 'solar', side: 'iron', bottom: 'iron' }, pad: { all: 'pad' }, pad_mark: { all: 'pad_mark' }, pad_h: { all: 'pad_h' },
  glass_framed: { all: 'glass_framed', mat: 'glass', lit: true }, glass_clear: { all: 'glass_clear', mat: 'glass' }, glass_door: { all: 'glass_door', mat: 'glass' },
  glass_blue: { all: 'glass_blue', mat: 'glass', lit: true }, glass_curtain: { all: 'glass_curtain', mat: 'glass', lit: true }, dark_glass: { all: 'dark_glass' },
  lantern: { all: 'lantern', mat: 'emit', glow: '#ffb24a' }, sea_lantern: { all: 'sea_lantern', mat: 'emit', glow: '#bff8f0' },
  cyan_light: { all: 'cyan_light', mat: 'emit', glow: '#5ff2ff' }, red_light: { all: 'red_light', mat: 'emit', glow: '#ff4a4a' },
};
/* 茅草（干草块）纹理 */
TEX.P.hay_side = () => { const h = TEX.hex; let s = 50; const r = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
  const cols = Array.from({ length: 16 }, () => 0.85 + r() * 0.3), d = new Uint8ClampedArray(1024);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const band = y === 2 || y === 3 || y === 12 || y === 13; const c = band ? h('#9c7620') : h('#d6b23c');
    const f = cols[x] * (1 + (r() - 0.5) * 0.12), i = (y * 16 + x) * 4; d[i] = Math.min(255, c[0] * f); d[i + 1] = Math.min(255, c[1] * f); d[i + 2] = Math.min(255, c[2] * f); d[i + 3] = 255; }
  return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
TEX.P.hay_top = () => { const h = TEX.hex; let s = 51; const r = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296; const d = new Uint8ClampedArray(1024);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const ring = Math.floor(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))) % 3 === 0;
    const c = ring ? h('#b8902c') : h('#dcb946'), f = 1 + (r() - 0.5) * 0.16, i = (y * 16 + x) * 4; d[i] = Math.min(255, c[0] * f); d[i + 1] = Math.min(255, c[1] * f); d[i + 2] = Math.min(255, c[2] * f); d[i + 3] = 255; }
  return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
/* 钟面方块：逐面贴钟，其余面红砖 */
for (const face of ['pz', 'px', 'nx']) for (const q of ['tl', 'tr', 'bl', 'br']) BLOCKS['clock_' + face + '_' + q] = { all: 'bricks', [face]: 'clock_' + q };

const FACE_KEYS = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
function blockTex(b, f) {
  const d = BLOCKS[b]; if (!d) return 'stone';
  const k = FACE_KEYS[f];
  return d[k] || (f === 2 ? d.top : f === 3 ? d.bottom : d.side) || d.all || d.side || d.top;
}

/* ---------- 医院 / 警察局 / 消防局 用到的方块 ---------- */
(() => {
  const P = TEX.P, hex = TEX.hex;
  const mk = fn => {
    const d = new Uint8ClampedArray(1024);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const [c, a] = fn(x, y), i = (y * 16 + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a == null ? 255 : a;
    }
    return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } };
  };
  const rnd = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
  const noise = (h, amp, seed) => () => { const r = rnd(seed), c = hex(h); return mk(() => [sh(c, 1 + (r() - 0.5) * amp)]); };
  P.white_plaster = noise('#ece6da', 0.08, 61);
  P.red_concrete = noise('#a8302c', 0.05, 62);
  P.tire = noise('#26262a', 0.18, 63);
  P.roof_red = () => { const r = rnd(66), c = hex('#b04a32'); return mk((x, y) => { const off = (y >> 2) % 2 ? 2 : 0; if (y % 4 === 3 || (x + off) % 4 === 3) return [sh(c, 0.66)]; return [sh(c, 1 + (r() - 0.5) * 0.14 + (y % 4 === 0 ? 0.1 : 0))]; }); };
  P.garage_door = () => mk((x, y) => [y % 3 === 2 ? hex('#8e949c') : sh(hex('#d6dade'), y % 3 === 0 ? 1.04 : 0.97)]);
  P.garage_door_red = () => mk((x, y) => [y % 3 === 2 ? hex('#6e1e1a') : sh(hex('#c63a30'), y % 3 === 0 ? 1.06 : 0.96)]);
  P.cross_panel = () => mk((x, y) => [((x >= 6 && x <= 9 && y >= 2 && y <= 13) || (y >= 6 && y <= 9 && x >= 2 && x <= 13)) ? hex('#d8302c') : hex('#f4f2ec')]);
  P.hazard = () => mk((x, y) => [((x + y) >> 2) % 2 ? hex('#1e1e20') : hex('#f2c230')]);
  P.glass_green = () => mk((x, y) => { if (y === 0 || y === 15) return [hex('#e8f8f0'), 235]; if ((x + y) % 11 === 0) return [hex('#ffffff'), 130]; return [hex('#5fd0a8'), 100]; });
  P.blue_light = noise('#4a8cff', 0.05, 67);
  P.green_light = noise('#4fff8f', 0.05, 68);
  P.orange_light = noise('#ff9a30', 0.05, 69);
  P.herb = () => { const r = rnd(70); return mk((x, y) => [sh(hex(y < 7 && x % 4 === 1 ? '#e8e0f8' : '#5a9a45'), 0.85 + r() * 0.3)]); };
  P.barrel = () => mk((x, y) => [y === 2 || y === 13 ? hex('#4a4a4e') : sh(hex('#8a5a34'), x % 4 === 0 ? 0.8 : 1)]);
  P.wool_white = noise('#f2f2ee', 0.06, 71);
  P.wool_blue = noise('#3a5ec0', 0.06, 72);
})();
Object.assign(BLOCKS, {
  white_plaster: { all: 'white_plaster' }, red_concrete: { all: 'red_concrete' }, tire: { all: 'tire' }, roof_red: { all: 'roof_red' },
  garage_door: { all: 'light_gray_concrete', pz: 'garage_door', nz: 'garage_door' },
  garage_door_red: { all: 'red_concrete', pz: 'garage_door_red', nz: 'garage_door_red' },
  cross_panel: { all: 'cross_panel', top: 'white_concrete', bottom: 'white_concrete' }, hazard: { all: 'hazard' },
  glass_green: { all: 'glass_green', mat: 'glass', lit: true },
  blue_light: { all: 'blue_light', mat: 'emit', glow: '#4a8cff' }, green_light: { all: 'green_light', mat: 'emit', glow: '#4fff8f' },
  orange_light: { all: 'orange_light', mat: 'emit', glow: '#ff9a30' },
  herb: { all: 'herb' }, barrel: { top: 'spruce_planks', side: 'barrel', bottom: 'spruce_planks' },
  wool_white: { all: 'wool_white' }, wool_blue: { all: 'wool_blue' },
});

/* ---------- 公园 / 广场 / 市政厅 用到的方块 ---------- */
(() => {
  const P = TEX.P, hex = TEX.hex;
  const mk = fn => {
    const d = new Uint8ClampedArray(1024);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const [c, a] = fn(x, y), i = (y * 16 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a == null ? 255 : a; }
    return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } };
  };
  const rnd = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
  const noise = (h, amp, seed) => () => { const r = rnd(seed), c = hex(h); return mk(() => [sh(c, 1 + (r() - 0.5) * amp)]); };
  P.wool_yellow = noise('#e8c230', 0.06, 81);
  P.wool_green = noise('#5f9a3a', 0.06, 82);
  P.yellow_concrete = noise('#f0c020', 0.04, 83);
  P.sand = noise('#dccb8f', 0.14, 86);
  P.cherry_leaves = () => { const r = rnd(84); return mk(() => { const q = r(); return [sh(hex(q < 0.2 ? '#f8d2e2' : q < 0.55 ? '#e89abd' : '#f2b2cf'), 0.9 + r() * 0.2)]; }); };
  P.lily_pad = () => mk((x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); if (d > 7.2 || (x > 8 && Math.abs(y - 7.5) < 1.2)) return [hex('#3a72d8')]; return [sh(hex('#3f8f3a'), 0.9 + ((x + y) % 3) * 0.05)]; });
  P.reed = () => { const r = rnd(85); return mk((x, y) => [y < 4 && x % 5 === 2 ? hex('#7a5a34') : sh(hex('#6f9a3a'), (x % 3 === 0 ? 0.8 : 1) + (r() - 0.5) * 0.2)]); };
})();
Object.assign(BLOCKS, {
  wool_yellow: { all: 'wool_yellow' }, wool_green: { all: 'wool_green' }, yellow_concrete: { all: 'yellow_concrete' }, sand: { all: 'sand' },
  cherry_leaves: { all: 'cherry_leaves' }, lily_pad: { all: 'lily_pad' }, reed: { all: 'reed' },
});

/* ---------- 设施类建筑用到的方块 ---------- */
TEX.P.coal = () => { let s = 91; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296, d = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) { const q = r(), v = q < 0.15 ? 70 : 28 + r() * 22; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v + 4; d[i * 4 + 3] = 255; }
  return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
BLOCKS.coal = { all: 'coal' };

/* ---------- 分区楼房用到的方块 ---------- */
(() => {
  const P = TEX.P, hex = TEX.hex;
  const mk = fn => {
    const d = new Uint8ClampedArray(1024);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const [c, a] = fn(x, y), i = (y * 16 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a == null ? 255 : a; }
    return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } };
  };
  const rnd = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
  const noise = (h, amp, seed) => () => { const r = rnd(seed), c = hex(h); return mk(() => [sh(c, 1 + (r() - 0.5) * amp)]); };
  const tiles = (h, seed) => () => { const r = rnd(seed), c = hex(h); return mk((x, y) => { const off = (y >> 2) % 2 ? 2 : 0; if (y % 4 === 3 || (x + off) % 4 === 3) return [sh(c, 0.66)]; return [sh(c, 1 + (r() - 0.5) * 0.14 + (y % 4 === 0 ? 0.1 : 0))]; }); };
  const stripes = (h, seed) => () => { const r = rnd(seed), c = hex(h), w = hex('#f4f1ea'); return mk((x) => [sh((x >> 2) % 2 ? w : c, 0.96 + r() * 0.08)]); };
  const ribs = (h, seed) => () => { const r = rnd(seed), c = hex(h); return mk((x) => [sh(c, (x % 4 === 0 ? 0.72 : x % 4 === 1 ? 1.08 : 1) * (0.97 + r() * 0.06))]); };
  P.roof_blue = tiles('#4a6fa8', 101); P.roof_green = tiles('#4f8a4a', 102);
  P.terracotta = noise('#b5674a', 0.08, 103); P.terracotta_cream = noise('#e6d2ab', 0.07, 104);
  P.cyan_concrete = noise('#2f8f9a', 0.04, 105); P.orange_concrete = noise('#e07a28', 0.04, 106);
  P.awning_red = stripes('#d0383a', 107); P.awning_green = stripes('#3f9a4a', 108); P.awning_blue = stripes('#3a6ac8', 109); P.awning_yellow = stripes('#e8b828', 110);
  P.pink_light = noise('#ff6fb0', 0.05, 111); P.yellow_light = noise('#ffe14f', 0.05, 112); P.purple_light = noise('#b46aff', 0.05, 113);
  P.corrugated = ribs('#a2a8ae', 114); P.corrugated_blue = ribs('#4a78a8', 115); P.rust = ribs('#94553a', 116);
  P.crate = () => mk((x, y) => [(x === 0 || x === 15 || y === 0 || y === 15 || x === y || x === 15 - y) ? hex('#7a5530') : sh(hex('#b48a52'), y % 5 === 0 ? 0.85 : 1)]);
  P.led_screen = () => { const r = rnd(117), cols = ['#ff4f6a', '#4fc4ff', '#ffe14f', '#4fff8f', '#c46aff', '#ffffff']; const cells = Array.from({ length: 16 }, () => hex(cols[Math.floor(r() * cols.length)]));
    return mk((x, y) => [(x % 4 === 3 || y % 4 === 3) ? hex('#14161c') : cells[(y >> 2) * 4 + (x >> 2)]]); };
  P.dark_glass_lit = () => mk((x, y) => { if (y === 0 || y === 15) return [hex('#7a6a4a'), 255]; if ((x + y) % 13 === 0) return [hex('#e8e0c8'), 140]; return [hex('#3a4a54'), 170]; });
})();
Object.assign(BLOCKS, {
  roof_blue: { all: 'roof_blue' }, roof_green: { all: 'roof_green' }, terracotta: { all: 'terracotta' }, terracotta_cream: { all: 'terracotta_cream' },
  cyan_concrete: { all: 'cyan_concrete' }, orange_concrete: { all: 'orange_concrete' },
  awning_red: { all: 'awning_red' }, awning_green: { all: 'awning_green' }, awning_blue: { all: 'awning_blue' }, awning_yellow: { all: 'awning_yellow' },
  pink_light: { all: 'pink_light', mat: 'emit', glow: '#ff6fb0' }, yellow_light: { all: 'yellow_light', mat: 'emit', glow: '#ffe14f' }, purple_light: { all: 'purple_light', mat: 'emit', glow: '#b46aff' },
  corrugated: { all: 'corrugated' }, corrugated_blue: { all: 'corrugated_blue' }, rust: { all: 'rust' },
  crate: { all: 'crate' }, led_screen: { all: 'led_screen', mat: 'emit', glow: '#4fc4ff' },
  dark_glass_lit: { all: 'dark_glass_lit', mat: 'glass', lit: true },
});

/* 室内：透过窗户看到的房间（暖灰墙面 + 下方深色地板线），楼板层更深 */
TEX.P.interior = () => { const d = new Uint8ClampedArray(1024); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const i = (y * 16 + x) * 4, c = y > 12 ? [70, 62, 54] : (x === 5 || x === 11) && y < 10 ? [128, 118, 104] : [150, 142, 128]; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
TEX.P.interior_floor = () => { const d = new Uint8ClampedArray(1024); for (let i = 0; i < 256; i++) { const v = 96 + ((i * 37) % 7) * 2; d[i * 4] = v; d[i * 4 + 1] = v - 8; d[i * 4 + 2] = v - 16; d[i * 4 + 3] = 255; }
  return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
BLOCKS.interior = { all: 'interior' }; BLOCKS.interior_floor = { all: 'interior_floor' };

/* ---------- 树木四季、积雪、云杉 ---------- */
(() => {
  const P = TEX.P, hex = TEX.hex;
  const mk = fn => {
    const d = new Uint8ClampedArray(1024);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const [c, a] = fn(x, y), i = (y * 16 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a == null ? 255 : a; }
    return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } };
  };
  const rnd = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
  const leafy = (a, b, c, seed) => () => { const r = rnd(seed), A = hex(a), Bc = hex(b), Cc = hex(c); return mk(() => { const q = r(); return [sh(q < 0.22 ? Bc : q < 0.36 ? Cc : A, 0.88 + r() * 0.24)]; }); };
  P.leaves_orange = leafy('#d98a32', '#b0602a', '#e8b040', 131);
  P.leaves_yellow = leafy('#e0c040', '#c09a2a', '#f0dc6a', 132);
  P.leaves_red = leafy('#c0442e', '#8e2e22', '#e07040', 133);
  P.spruce_leaves = leafy('#2f5a3a', '#203f2a', '#3f7048', 134);
  P.snow = () => { const r = rnd(135); return mk(() => [sh(hex('#f2f6f8'), 0.95 + r() * 0.06)]); };
  const snowSide = base => () => { const s = P[base](), r = rnd(136), w = hex('#f2f6f8'); return mk((x, y) => { const cap = y < 3 || (y === 3 && r() < 0.5); return [cap ? sh(w, 0.95 + r() * 0.05) : s.get(x, y)]; }); };
  P.leaves_snow_side = snowSide('leaves');
  P.spruce_snow_side = snowSide('spruce_leaves');
  P.spruce_log = () => { const r = rnd(137), c = hex('#4a3524'); const cols = Array.from({ length: 16 }, () => 0.8 + r() * 0.35); return mk((x, y) => [sh(c, cols[x] * (1 + (r() - 0.5) * 0.12))]); };
})();
Object.assign(BLOCKS, {
  leaves_orange: { all: 'leaves_orange' }, leaves_yellow: { all: 'leaves_yellow' }, leaves_red: { all: 'leaves_red' },
  spruce_leaves: { all: 'spruce_leaves' }, snow: { all: 'snow' },
  leaves_snow: { top: 'snow', side: 'leaves_snow_side', bottom: 'leaves' },
  spruce_snow: { top: 'snow', side: 'spruce_snow_side', bottom: 'spruce_leaves' },
  spruce_log: { top: 'log_top', side: 'spruce_log', bottom: 'log_top' },
});

/* ---------- 废墟：焦木、灰烬 ---------- */
(() => {
  const P = TEX.P, hex = TEX.hex;
  const mk = fn => { const d = new Uint8ClampedArray(1024); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = fn(x, y), i = (y * 16 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
    return { d, get(x, y) { const i = ((y & 15) * 16 + (x & 15)) * 4; return [d[i], d[i + 1], d[i + 2]]; } }; };
  const rnd = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  P.charred_log = () => { const r = rnd(141), cols = Array.from({ length: 16 }, () => 0.7 + r() * 0.5); return mk((x, y) => { const crack = ((x * 7 + y * 3) % 13 === 0); const k = cols[x] * (0.9 + r() * 0.2);
    return crack ? [150, 70, 30] : [42 * k, 34 * k, 30 * k]; }); };
  P.ash = () => { const r = rnd(142); return mk(() => { const q = r(), v = q < 0.15 ? 70 : 118 + r() * 40; return [v, v - 2, v - 6]; }); };
})();
Object.assign(BLOCKS, { charred_log: { all: 'charred_log' }, ash: { all: 'ash' } });
