/* 方块市长 · 医院 / 警察局 / 消防局四个时代的体素模型（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 医院（3×3 = 24×24 体素）/ 警察局（2×2 = 16×16）/ 消防局（2×2 = 16×16），各四个时代
 * 依赖 school.js 里的通用构件：Vox / vrng / tree / gableX / hipRoof / inEll
 * 坐标：x 0..W-1、z 0..W-1 为占地，+z 为正面（朝路），y = 0 是草地上第一层；z ≥ W 是门前道路（游戏里裁掉）
 * signs：[招牌网格, x, y, z, 宽, 高, 绕 y 旋转]（连续体素坐标，正面朝 +z）；招牌贴图沿用游戏原有的
 * ============================================================ */

/* 任意宽度的地块：草皮 + 泥土 + 石头，前方 5 排道路 */
function plotN(v, W, road, edge) {
  for (let x = 0; x < W; x++) for (let z = 0; z < W + 5; z++) {
    const isRoad = z >= W;
    v.set(x, -1, z, isRoad ? road : 'grass');
    v.set(x, -2, z, isRoad ? (edge || 'dirt') : 'dirt');
    v.set(x, -3, z, 'dirt');
    v.set(x, -4, z, 'stone');
  }
}
/* 双坡顶（屋脊沿 z）：x0/x1 两侧向中间逐级升高；wz0/wz1 两端补三角山墙 */
function gableZ(v, z0, z1, x0, x1, y, b, wall, wz0, wz1) {
  let i = 0;
  for (; x0 + i < x1 - i; i++) {
    for (let z = z0; z <= z1; z++) { v.set(x0 + i, y + i, z, b, 'stair', 1); v.set(x1 - i, y + i, z, b, 'stair', 3); }
    if (wall) for (let x = x0 + i + 1; x <= x1 - i - 1; x++) { v.set(x, y + i, wz0, wall); v.set(x, y + i, wz1, wall); }
  }
  if (x0 + i === x1 - i) for (let z = z0; z <= z1; z++) v.set(x0 + i, y + i, z, b, 'slab');
  return y + i;
}
/* 车辆（车头朝 +z）：o = { len, wid, body, stripe, box(厢式), cross(车厢红十字), ladder(云梯), lights:[左,右] } */
function vehicle(v, x0, z0, o) {
  const L = o.len || 4, Wd = o.wid || 2, x1 = x0 + Wd - 1, z1 = z0 + L - 1, B = o.body || 'white_concrete';
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const wheel = (x === x0 || x === x1) && (z === z0 + 1 || z === z1 - 1);
    v.set(x, 0, z, wheel ? 'tire' : B, wheel ? 'full' : 'slabT');
    v.set(x, 1, z, o.stripe && (x === x0 || x === x1) ? o.stripe : B);
  }
  const lights = o.lights || [];
  if (o.box) {
    for (let z = z0; z <= z1 - 2; z++) for (let x = x0; x <= x1; x++) v.set(x, 2, z, B);
    for (let x = x0; x <= x1; x++) { v.set(x, 2, z1 - 1, B); v.set(x, 2, z1, 'dark_glass'); }
    if (o.cross) { v.set(x0, 2, z0 + 1, 'cross_panel'); v.set(x1, 2, z0 + 1, 'cross_panel'); }
    if (o.ladder) for (let z = z0; z <= z1 - 2; z++) v.set(x0 + (Wd >> 1), 3, z, 'iron', 'carpet');
    if (lights[0]) v.set(x0, 3, z1 - 1, lights[0], 'carpet');
    if (lights[1]) v.set(x1, 3, z1 - 1, lights[1], 'carpet');
  } else {
    for (let z = z0 + 1; z <= z1 - 1; z++) for (let x = x0; x <= x1; x++) v.set(x, 2, z, 'dark_glass');
    if (lights[0]) v.set(x0, 3, z0 + 1, lights[0], 'carpet');
    if (lights[1]) v.set(x1, 3, z0 + 1, lights[1], 'carpet');
  }
}
/* 旋翼 / 雷达等转动部件的体素组（以原点为轴心） */
function rotorVox(r, b) { const g = Vox(); for (let k = -r; k <= r; k++) { g.set(k, 0, 0, b, 'carpet'); g.set(0, 0, k, b, 'carpet'); } g.set(0, 0, 0, 'iron', 'carpet'); return g; }
function droneVox(core, glow) {
  const d = Vox();
  d.set(0, 0, 0, core); d.set(0, 1, 0, 'glass_blue', 'slab');
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) d.set(dx, 0, dz, 'dark_glass', 'carpet');
  d.set(0, -1, 0, glow, 'lantern');
  return d;
}
/* 圆角方形基座（未来时代）：石英面 + 一圈灯带 */
function futureBase(v, W, light) {
  const C = (W - 1) / 2, r = W / 2 - 0.2;
  const sq = (x, z, rr) => Math.pow(Math.abs(x - C) / rr, 4) + Math.pow(Math.abs(z - C) / rr, 4) <= 1;
  for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) {
    if (!sq(x, z, r)) continue;
    const edge = !sq(x, z, r - 0.9);
    v.set(x, 0, z, edge ? light : ((x + z) % 6 === 0 ? 'paving' : 'quartz'), edge ? 'slab' : 'full');
  }
}
const flagVox = (cells) => { const f = Vox(); for (const [x, y, z, b] of cells) f.set(x, y, z, b, 'pane', 0); return f; };

/* ============================================================
 * 医院 · 草创 · 乡村卫生所
 * ============================================================ */
function hospitalHut() {
  const v = Vox(), R = vrng(511);
  plotN(v, 24, 'path');
  for (let z = 14; z <= 23; z++) for (let x = 11; x <= 12; x++) v.set(x, -1, z, 'path');
  for (let x = 4; x <= 19; x++) v.set(x, -1, 15, 'path');
  /* 木栅栏院子 + 院门灯笼 */
  for (let x = 1; x <= 22; x++) { v.set(x, 0, 2, 'oak_fence', 'fence'); if (x < 10 || x > 13) v.set(x, 0, 22, 'oak_fence', 'fence'); }
  for (let z = 2; z <= 22; z++) { v.set(1, 0, z, 'oak_fence', 'fence'); v.set(22, 0, z, 'oak_fence', 'fence'); }
  for (const x of [10, 13]) { v.box(x, 0, 22, x, 1, 22, 'oak_log'); v.set(x, 2, 22, 'lantern', 'lantern'); }
  /* 主屋：卵石墙基 + 白灰墙 + 原木框架 */
  const X0 = 6, X1 = 17, Z0 = 6, Z1 = 13;
  v.walls(X0, 0, Z0, X1, 0, Z1, 'cobble');
  v.box(X0 + 1, 0, Z0 + 1, X1 - 1, 0, Z1 - 1, 'spruce_planks');
  v.walls(X0, 1, Z0, X1, 4, Z1, 'white_plaster');
  for (let x = X0; x <= X1; x++) { v.set(x, 4, Z0, 'log_x'); v.set(x, 4, Z1, 'log_x'); }
  for (let z = Z0; z <= Z1; z++) { v.set(X0, 4, z, 'log_z'); v.set(X1, 4, z, 'log_z'); }
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1], [10, Z1], [13, Z1], [10, Z0], [13, Z0], [X0, 10], [X1, 10]]) v.box(x, 0, z, x, 4, z, 'oak_log');
  for (const x of [11, 12]) { v.set(x, 1, Z1, 'door_b'); v.set(x, 2, Z1, 'door_t'); v.set(x, 3, Z1, 'log_x'); }
  /* 门右侧墙上的红十字 */
  for (const [x, y] of [[15, 1], [15, 2], [15, 3], [14, 2], [16, 2]]) v.set(x, y, Z1, 'wool_red');
  /* 木窗棂 */
  for (let x = 7; x <= 8; x++) for (let y = 2; y <= 3; y++) v.set(x, y, Z1, 'spruce_fence', 'pane', 0);
  for (const xa of [8, 14]) for (let x = xa; x <= xa + 1; x++) for (let y = 2; y <= 3; y++) v.set(x, y, Z0, 'spruce_fence', 'pane', 0);
  for (const x of [X0, X1]) for (let z = 7; z <= 8; z++) for (let y = 2; y <= 3; y++) v.set(x, y, z, 'spruce_fence', 'pane', 1);
  /* 屋内：两张病床 + 药柜 */
  for (const x of [7, 8, 15, 16]) v.set(x, 1, 7, 'wool_white', 'slab');
  for (let x = 11; x <= 13; x++) v.set(x, 1, 7, 'bookshelf');
  /* 茅草双坡顶 + 原木屋脊 + 檐下灯笼 */
  const ridge = gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 5, 'hay', 'white_plaster', X0, X1);
  for (let x = X0 - 1; x <= X1 + 1; x++) for (const z of [9, 10]) v.set(x, ridge, z, 'log_x', 'slab');
  for (const x of [8, 15]) v.set(x, 4, 14, 'lantern', 'lantern');
  /* 晾药架 + 药圃 + 水井 + 药桶 */
  for (const x of [3, 7]) v.box(x, 0, 18, x, 2, 18, 'spruce_fence', 'post');
  for (let x = 3; x <= 7; x++) v.set(x, 3, 18, 'log_x');
  for (let x = 4; x <= 6; x++) v.set(x, 2, 18, 'wheat', 'crop');
  for (let x = 15; x <= 20; x++) for (let z = 17; z <= 20; z++) { v.set(x, -1, z, 'farmland'); v.set(x, 0, z, (x + z) % 3 ? 'herb' : 'carrot', 'crop'); }
  v.walls(2, 0, 9, 4, 0, 11, 'cobble'); v.set(3, 0, 10, 'water');
  for (const [x, z] of [[2, 9], [4, 9], [2, 11], [4, 11]]) v.box(x, 1, z, x, 2, z, 'spruce_fence', 'post');
  v.box(2, 3, 9, 4, 3, 11, 'spruce_planks', 'slab');
  v.set(18, 0, 11, 'barrel'); v.set(18, 0, 12, 'barrel'); v.set(18, 1, 12, 'barrel');
  tree(v, R, 20, 0, 5, 5, 2.6);
  tree(v, R, 3, 0, 5, 4, 2.0);
  for (const [x, z] of [[6, 20], [9, 17], [20, 14], [3, 14], [14, 4]]) v.put(x, 0, z, R() < 0.5 ? 'flower_red' : 'flower_yellow', 'flower');
  /* 红十字旗 */
  v.box(19, 0, 14, 19, 8, 14, 'oak_log', 'post');
  const W_ = 'wool_white', Rd = 'wool_red';
  const flag = flagVox([[20, 6, 14, W_], [21, 6, 14, Rd], [22, 6, 14, W_], [20, 7, 14, Rd], [21, 7, 14, Rd], [22, 7, 14, Rd], [20, 8, 14, W_], [21, 8, 14, Rd], [22, 8, 14, W_]]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [19.5, 0, 14.5] }] };
}

/* ============================================================
 * 医院 · 小镇 · 社区医院
 * ============================================================ */
function hospitalTown() {
  const v = Vox(), R = vrng(522);
  plotN(v, 24, 'cobble');
  const X0 = 2, X1 = 21, Z0 = 4, Z1 = 11;
  /* 两层白灰墙主楼：石砌台基、石腰线、转角隅石、红瓦双坡顶 */
  v.box(X0, 0, Z0, X1, 0, Z1, 'stone_bricks');
  v.walls(X0, 1, Z0, X1, 9, Z1, 'white_plaster');
  v.walls(X0, 5, Z0, X1, 5, Z1, 'stone_bricks');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) for (let y = 1; y <= 9; y += 2) v.set(x, y, z, 'stone_bricks');
  const win = (x, y, z) => { v.set(x, y, z, 'glass_framed'); v.set(x, y + 1, z, 'glass_framed'); };
  for (const xa of [4, 7, 15, 18]) for (const x of [xa, xa + 1]) { win(x, 6, Z1); win(x, 6, Z0); win(x, 2, Z0); }
  for (const xa of [4, 7, 15]) for (const x of [xa, xa + 1]) win(x, 2, Z1);
  for (const x of [X0, X1]) for (let z = 7; z <= 8; z++) { win(x, 2, z); win(x, 6, z); }
  for (const xa of [4, 7, 15]) for (const x of [xa, xa + 1]) v.set(x, 1, Z1 + 1, 'stone_bricks', 'slabT');
  for (let x = X0 - 1; x <= X1 + 1; x++) { v.set(x, 10, Z0 - 1, 'stone_bricks', 'slab'); v.set(x, 10, Z1 + 1, 'stone_bricks', 'slab'); }
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 10, 'roof_red', 'white_plaster', X0, X1);
  /* 中央门楼：凸出两格，前山墙朝路，大红十字 */
  const PX0 = 9, PX1 = 14, PZ0 = 11, PZ1 = 15;
  v.box(PX0, 0, PZ0, PX1, 0, PZ1, 'stone_bricks');
  v.walls(PX0, 1, PZ0, PX1, 11, PZ1, 'white_plaster');
  for (const [x, z] of [[PX0, PZ1], [PX1, PZ1], [PX0, PZ0], [PX1, PZ0]]) for (let y = 1; y <= 11; y += 2) v.set(x, y, z, 'stone_bricks');
  v.walls(PX0, 5, PZ0, PX1, 5, PZ1, 'stone_bricks');
  for (const x of [PX0, PX1]) for (const y of [2, 7]) win(x, y, 13);
  for (const x of [11, 12]) { v.set(x, 1, PZ1, 'glass_door'); v.set(x, 2, PZ1, 'glass_door'); v.set(x, 3, PZ1, 'glass_framed'); v.set(x, 4, PZ1, 'stone_bricks'); }
  for (let y = 6; y <= 9; y++) for (const x of [11, 12]) v.set(x, y, PZ1, 'wool_red');
  for (const y of [7, 8]) for (const x of [10, 13]) v.set(x, y, PZ1, 'wool_red');
  gableZ(v, PZ0, PZ1 + 1, PX0 - 1, PX1 + 1, 12, 'roof_red', 'white_plaster', PZ1, PZ1);
  for (const x of [11, 12]) for (const y of [13, 14]) v.set(x, y, PZ1, 'glass_framed');
  /* 门廊：石柱 + 雨棚 + 台阶 */
  for (let x = 10; x <= 13; x++) { v.set(x, 0, PZ1 + 1, 'stone_bricks', 'stair', 0); for (let z = 16; z <= 17; z++) v.set(x, 4, z, 'stone_bricks', 'slab'); }
  for (const x of [10, 13]) v.box(x, 1, 17, x, 3, 17, 'quartz_pillar', 'post');
  /* 东翼急诊：红雨棚 + 玻璃门 */
  for (const x of [18, 19]) for (let y = 1; y <= 3; y++) v.set(x, y, Z1, 'glass_door');
  v.box(17, 4, 12, 20, 4, 13, 'red_concrete', 'slab');
  for (let x = 17; x <= 20; x++) v.set(x, 4, 14, 'red_concrete');
  for (const x of [17, 20]) v.box(x, 0, 14, x, 3, 14, 'iron', 'post');
  /* 老式救护车 */
  vehicle(v, 21, 15, { len: 5, wid: 2, body: 'white_concrete', box: true, cross: true, lights: ['red_light', 'red_light'] });
  /* 前院：石甬道、花坛、绿篱、矮石墙、路灯、长椅、树 */
  for (let z = 18; z <= 23; z++) for (let x = 10; x <= 13; x++) v.set(x, -1, z, 'cobble');
  for (let x = 3; x <= 8; x++) { v.set(x, 0, 13, x % 2 ? 'flower_red' : 'flower_yellow', 'flower'); v.set(x, 0, 14, 'hedge'); }
  for (let x = 1; x <= 22; x++) if (x < 9 || x > 14) { v.set(x, 0, 22, 'stone_bricks'); v.set(x, 1, 22, 'stone_bricks', 'slab'); }
  for (const x of [9, 14]) { v.box(x, 0, 22, x, 2, 22, 'stone_bricks'); v.set(x, 3, 22, 'lantern', 'lantern'); }
  for (const x of [8, 15]) { v.box(x, 0, 19, x, 2, 19, 'dark_iron', 'post'); v.set(x, 3, 19, 'lantern', 'lantern'); }
  for (const x of [4, 5]) v.set(x, 0, 19, 'spruce_planks', 'slab');
  tree(v, R, 3, 0, 18, 4, 2.0);
  tree(v, R, 22, 0, 2, 4, 1.8);
  tree(v, R, 1, 0, 2, 4, 1.6);
  return { v, anims: [] };
}

/* ============================================================
 * 医院 · 现代 · 现代医院
 * ============================================================ */
function hospitalModern() {
  const v = Vox(), R = vrng(533);
  plotN(v, 24, 'asphalt', 'gravel');
  for (let x = 0; x < 24; x++) { v.set(x, -1, 24, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, 26, 'road_line'); }
  /* 两层裙楼：幕墙 + 白色楼板与柱 */
  const PX0 = 2, PX1 = 21, PZ0 = 3, PZ1 = 14;
  v.box(PX0, 0, PZ0, PX1, 0, PZ1, 'light_gray_concrete');
  v.walls(PX0, 1, PZ0, PX1, 7, PZ1, 'glass_curtain');
  for (const y of [4, 8]) v.box(PX0, y, PZ0, PX1, y, PZ1, 'white_concrete');
  for (const x of [PX0, 6, 10, 14, 18, PX1]) for (const z of [PZ0, PZ1]) v.box(x, 1, z, x, 7, z, 'white_concrete');
  for (const z of [PZ0, 8, PZ1]) for (const x of [PX0, PX1]) v.box(x, 1, z, x, 7, z, 'white_concrete');
  /* 病房塔楼：白色横带 + 蓝玻璃带窗，正面大红十字 */
  const TX0 = 3, TX1 = 12, TZ0 = 3, TZ1 = 10, TY0 = 9, TY1 = 23;
  for (let y = TY0; y <= TY1; y++) {
    v.walls(TX0, y, TZ0, TX1, y, TZ1, (y - TY0) % 3 === 0 ? 'white_concrete' : 'glass_blue');
    for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) v.set(x, y, z, 'white_concrete');
  }
  for (let y = 18; y <= 21; y++) for (const x of [7, 8]) v.set(x, y, TZ1, 'red_concrete');
  for (const y of [19, 20]) for (const x of [6, 9]) v.set(x, y, TZ1, 'red_concrete');
  /* 屋顶停机坪 + 直升机 */
  v.box(TX0, TY1 + 1, TZ0, TX1, TY1 + 1, TZ1, 'white_concrete');
  v.box(TX0 + 1, TY1 + 1, TZ0 + 1, TX1 - 1, TY1 + 1, TZ1 - 1, 'pad');
  for (const z of [5, 6, 7, 8]) { v.set(5, TY1 + 1, z, 'pad_h'); v.set(10, TY1 + 1, z, 'pad_h'); }
  for (const x of [6, 7, 8, 9]) for (const z of [6, 7]) v.set(x, TY1 + 1, z, 'pad_h');
  for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) v.set(x, TY1 + 2, z, 'red_light', 'slab');
  const HY = TY1 + 2;
  for (let x = 6; x <= 8; x++) for (const z of [6, 7]) { v.set(x, HY, z, 'red_concrete'); v.set(x, HY + 1, z, x === 8 ? 'dark_glass' : 'white_concrete'); }
  for (let x = 3; x <= 5; x++) v.set(x, HY + 1, 6, 'white_concrete', 'slab');
  v.set(3, HY + 2, 6, 'red_concrete', 'post');
  v.set(7, HY + 2, 6, 'iron', 'post');
  /* 裙楼东侧屋顶绿化 + 空调机组 */
  for (let x = 14; x <= 20; x++) for (let z = 4; z <= 13; z++) v.set(x, 9, z, 'grass');
  for (const [x, z] of [[15, 11], [18, 12], [20, 9]]) v.set(x, 10, z, 'hedge');
  v.box(16, 10, 4, 18, 11, 6, 'iron'); v.box(16, 12, 4, 18, 12, 6, 'gray_concrete', 'slab');
  /* 急诊：红色雨棚 + 救护车 */
  for (let x = 16; x <= 19; x++) for (let y = 1; y <= 3; y++) v.set(x, y, PZ1, 'glass_door');
  v.box(14, 4, 15, 21, 4, 17, 'red_concrete', 'slab');
  for (let x = 14; x <= 21; x++) v.set(x, 4, 18, 'red_concrete');
  for (const x of [14, 21]) v.box(x, 0, 18, x, 3, 18, 'white_concrete', 'post');
  vehicle(v, 16, 15, { len: 5, wid: 2, body: 'white_concrete', stripe: 'red_concrete', box: true, cross: true, lights: ['red_light', 'blue_light'] });
  /* 门诊主入口：玻璃门 + 白雨棚 */
  for (let x = 5; x <= 8; x++) for (let y = 1; y <= 3; y++) v.set(x, y, PZ1, 'glass_door');
  v.box(4, 4, 15, 9, 4, 16, 'white_concrete', 'slab');
  /* 落客区、步道、树池、路灯 */
  for (let x = 2; x <= 12; x++) for (let z = 15; z <= 23; z++) v.set(x, -1, z, (z === 19 && x % 2) ? 'court_line' : 'paving');
  for (const [x, z] of [[2, 21], [22, 21], [12, 21]]) { v.walls(x - 1, 0, z - 1, x + 1, 0, z + 1, 'white_concrete', 'slab'); tree(v, R, x, 0, z, 4, 1.7); }
  for (const [x, z] of [[8, 22], [17, 22]]) { v.box(x, 0, z, x, 3, z, 'dark_iron', 'post'); v.set(x, 4, z, 'sea_lantern', 'slab'); }
  /* 直升机旋翼（高速转动） */
  return { v, anims: [{ vox: rotorVox(4, 'dark_iron'), kind: 'spin', pivot: [7.5, HY + 3, 6.5], speed: 7, bob: 0 }] };
}

/* ============================================================
 * 医院 · 航空 · 医疗中心
 * ============================================================ */
function hospitalFuture() {
  const v = Vox(), R = vrng(544);
  plotN(v, 24, 'asphalt_dark', 'gravel');
  for (let x = 0; x < 24; x++) { v.set(x, -1, 24, 'quartz'); if (x % 3 === 0) v.set(x, -1, 26, 'green_light'); }
  futureBase(v, 24, 'green_light');
  /* 主塔：椭圆白塔，每 4 层一道石英环，正面一条竖向绿色灯脊，顶部收分 */
  const T = { cx: 7.5, cz: 8, rx: 5.2, rz: 4.6, h: 26 };
  for (let y = 1; y <= T.h; y++) {
    const s = 1 - Math.max(0, y - (T.h - 5)) * 0.1;
    const rx = T.rx * s, rz = T.rz * s;
    for (let x = Math.floor(T.cx - rx - 1); x <= Math.ceil(T.cx + rx + 1); x++)
      for (let z = Math.floor(T.cz - rz - 1); z <= Math.ceil(T.cz + rz + 1); z++) {
        if (!inEll(x, z, T.cx, T.cz, rx, rz)) continue;
        const shell = !inEll(x, z, T.cx, T.cz, rx - 1, rz - 1);
        if (y === T.h) { v.set(x, y, z, 'quartz'); continue; }
        if (!shell) { if (y % 4 === 1) v.set(x, y, z, 'quartz'); continue; }
        const spine = Math.abs(x - T.cx) < 1 && z > T.cz;
        v.set(x, y, z, spine ? 'green_light' : y % 4 === 1 ? 'quartz' : ((x + z) % 4 === 0 ? 'quartz_pillar' : 'glass_green'));
      }
  }
  /* 胶囊形门诊翼楼：绿玻璃 + 石英楼板，屋顶花园与空中救护停机坪 */
  const inPill = (x, z, d) => (x >= 14 && x <= 18 && z >= 11 + d && z <= 17 - d) || Math.hypot(x - 14, z - 14) <= 3.5 - d || Math.hypot(x - 18, z - 14) <= 3.5 - d;
  for (let y = 1; y <= 8; y++) for (let x = 10; x <= 22; x++) for (let z = 10; z <= 18; z++) {
    if (!inPill(x, z, 0)) continue;
    const shell = !inPill(x, z, 1);
    if (y === 8) { v.set(x, y, z, shell ? 'quartz' : 'quartz'); continue; }
    if (!shell) { if (y === 4) v.set(x, y, z, 'quartz'); continue; }
    v.set(x, y, z, y === 4 ? 'quartz' : 'glass_green');
  }
  v.clear(15, 1, 16, 17, 3, 18);
  for (const x of [14, 18]) v.box(x, 1, 17, x, 3, 17, 'quartz');
  for (let x = 14; x <= 18; x++) v.set(x, 4, 17, 'quartz');
  for (let z = 18; z <= 23; z++) { v.set(14, 0, z, 'green_light', 'slab'); v.set(18, 0, z, 'green_light', 'slab'); }
  for (let x = 11; x <= 14; x++) for (let z = 12; z <= 16; z++) if (inPill(x, z, 1)) v.set(x, 9, z, 'grass');
  for (const [x, z] of [[12, 13], [13, 15]]) v.set(x, 10, z, 'hedge');
  for (let x = 15; x <= 21; x++) for (let z = 11; z <= 17; z++) {
    const d = Math.hypot(x - 18, z - 14);
    if (d <= 3.1) v.set(x, 9, z, d > 2.3 ? 'pad_mark' : 'pad', 'slab');
  }
  /* 空中救护舱（停在翼楼顶） */
  for (let x = 17; x <= 19; x++) { v.set(x, 10, 13, 'quartz'); v.set(x, 10, 14, x === 19 ? 'dark_glass' : 'red_concrete'); v.set(x, 10, 15, 'quartz'); }
  v.set(18, 11, 14, 'glass_blue', 'slab');
  for (const [x, z] of [[16, 12], [20, 12], [16, 16], [20, 16]]) v.set(x, 10, z, 'green_light', 'carpet');
  /* 树池、长椅 */
  for (const [x, z] of [[2, 18], [3, 21], [21, 21], [21, 5]]) { v.set(x, 1, z, 'quartz', 'slab'); tree(v, R, x, 2, z, 3, 1.5, 'leaves_bright', 'birch_log'); }
  for (const x of [8, 9]) v.set(x, 1, 20, 'quartz', 'slab');
  /* 塔顶全息十字（缓慢自转）+ 医疗无人机绕飞 */
  const cross = Vox();
  for (let j = 0; j <= 4; j++) cross.set(0, j, 0, 'green_light');
  for (const k of [-2, -1, 1, 2]) cross.set(k, 2, 0, 'green_light');
  return { v, anims: [
    { vox: cross, kind: 'spin', pivot: [8, T.h + 2, 8.5], speed: 0.6, bob: 0.3 },
    { vox: droneVox('cross_panel', 'green_light'), kind: 'orbit', pivot: [12, 20, 12], radius: 15 },
  ] };
}

/* ============================================================
 * 警察局 · 草创 · 治安岗哨
 * ============================================================ */
function policeHut() {
  const v = Vox(), R = vrng(611);
  plotN(v, 16, 'path');
  for (let z = 11; z <= 15; z++) for (const x of [5, 6]) v.set(x, -1, z, 'path');
  for (let x = 0; x <= 15; x++) { v.set(x, 0, 1, 'oak_fence', 'fence'); if (x < 4 || x > 7) v.set(x, 0, 14, 'oak_fence', 'fence'); }
  for (let z = 1; z <= 14; z++) { v.set(0, 0, z, 'oak_fence', 'fence'); v.set(15, 0, z, 'oak_fence', 'fence'); }
  for (const x of [4, 7]) { v.box(x, 0, 14, x, 1, 14, 'oak_log'); v.set(x, 2, 14, 'lantern', 'lantern'); }
  /* 原木小屋 */
  const X0 = 1, X1 = 9, Z0 = 4, Z1 = 10;
  v.walls(X0, 0, Z0, X1, 0, Z1, 'cobble');
  v.box(X0 + 1, 0, Z0 + 1, X1 - 1, 0, Z1 - 1, 'spruce_planks');
  v.walls(X0, 1, Z0, X1, 3, Z1, 'spruce_planks');
  for (let x = X0; x <= X1; x++) { v.set(x, 4, Z0, 'log_x'); v.set(x, 4, Z1, 'log_x'); }
  for (let z = Z0; z <= Z1; z++) { v.set(X0, 4, z, 'log_z'); v.set(X1, 4, z, 'log_z'); }
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1], [4, Z1], [7, Z1]]) v.box(x, 0, z, x, 4, z, 'oak_log');
  for (const x of [5, 6]) { v.set(x, 1, Z1, 'door_b'); v.set(x, 2, Z1, 'door_t'); v.set(x, 3, Z1, 'log_x'); }
  for (const x of [2, 3, 8]) v.set(x, 2, Z1, 'spruce_fence', 'pane', 0);
  for (const z of [6, 7, 8]) { v.set(X0, 2, z, 'spruce_fence', 'pane', 1); v.set(X1, 2, z, 'spruce_fence', 'pane', 1); }
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 5, 'spruce_planks', 'spruce_planks', X0, X1);
  v.set(3, 4, 11, 'lantern', 'lantern');
  /* 瞭望塔：四根原木柱、平台、栏杆、茅草顶、灯笼 */
  for (const [x, z] of [[11, 3], [14, 3], [11, 6], [14, 6]]) v.box(x, 0, z, x, 8, z, 'oak_log');
  v.box(11, 6, 3, 14, 6, 6, 'spruce_planks', 'slabT');
  for (let x = 11; x <= 14; x++) for (const z of [3, 6]) v.put(x, 7, z, 'oak_fence', 'fence');
  for (let z = 3; z <= 6; z++) for (const x of [11, 14]) v.put(x, 7, z, 'oak_fence', 'fence');
  hipRoof(v, 10, 15, 2, 7, 9, 'hay');
  v.set(12, 7, 4, 'lantern', 'lantern');
  for (let y = 0; y <= 5; y++) v.set(12, y, 7, 'oak_fence', 'post');
  /* 拴马桩 + 草垛 + 树 */
  for (const x of [10, 13]) v.set(x, 0, 11, 'spruce_fence', 'post');
  for (let x = 10; x <= 13; x++) v.set(x, 1, 11, 'log_x', 'slab');
  v.set(14, 0, 12, 'hay'); v.set(13, 0, 13, 'hay', 'slab');
  tree(v, R, 2, 0, 12, 3, 1.4);
  for (const [x, z] of [[9, 12], [12, 9], [3, 2]]) v.put(x, 0, z, 'flower_yellow', 'flower');
  /* 蓝旗：瞭望塔顶 */
  v.box(12, 12, 4, 12, 14, 4, 'oak_log', 'post');
  const flag = flagVox([[13, 13, 4, 'wool_blue'], [14, 13, 4, 'wool_blue'], [15, 13, 4, 'wool_blue'], [13, 14, 4, 'wool_blue'], [14, 14, 4, 'wool_white'], [15, 14, 4, 'wool_blue']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [12.5, 0, 4.5] }] };
}

/* ============================================================
 * 警察局 · 小镇 · 警察所
 * ============================================================ */
function policeTown() {
  const v = Vox(), R = vrng(622);
  plotN(v, 16, 'cobble');
  const X0 = 1, X1 = 14, Z0 = 3, Z1 = 10;
  v.box(X0, 0, Z0, X1, 0, Z1, 'stone_bricks');
  v.walls(X0, 1, Z0, X1, 4, Z1, 'stone_bricks');
  v.walls(X0, 5, Z0, X1, 8, Z1, 'white_plaster');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) for (let y = 5; y <= 8; y += 2) v.set(x, y, z, 'stone_bricks');
  const win = (x, y, z) => { v.set(x, y, z, 'glass_framed'); v.set(x, y + 1, z, 'glass_framed'); };
  for (const xa of [2, 11]) for (const x of [xa, xa + 1]) { win(x, 2, Z1); win(x, 6, Z1); win(x, 2, Z0); win(x, 6, Z0); }
  for (const x of [7, 8]) win(x, 6, Z1);
  for (const x of [X0, X1]) for (const z of [6, 7]) { win(x, 2, z); win(x, 6, z); }
  /* 深蓝大门 + 气窗 + 台阶 + 两盏蓝色门灯 */
  for (const x of [7, 8]) { v.set(x, 1, Z1, 'wool_blue'); v.set(x, 2, Z1, 'wool_blue'); v.set(x, 3, Z1, 'glass_framed'); }
  for (let x = 6; x <= 9; x++) v.set(x, 0, Z1 + 1, 'stone_bricks', 'stair', 0);
  for (const x of [5, 10]) { v.box(x, 0, 11, x, 1, 11, 'dark_iron', 'post'); v.set(x, 2, 11, 'blue_light', 'lantern'); }
  /* 深板岩四坡顶 + 烟囱 */
  for (let x = X0 - 1; x <= X1 + 1; x++) { v.set(x, 9, Z0 - 1, 'stone_bricks', 'slab'); v.set(x, 9, Z1 + 1, 'stone_bricks', 'slab'); }
  hipRoof(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 9, 'slate');
  v.box(12, 9, 5, 12, 13, 5, 'bricks'); v.set(12, 14, 5, 'stone_bricks', 'slab');
  /* 院子：矮石墙、绿篱、长椅、路灯、旗杆 */
  for (let x = 0; x <= 15; x++) if (x < 6 || x > 9) { v.set(x, 0, 14, 'stone_bricks'); v.set(x, 1, 14, 'stone_bricks', 'slab'); }
  for (const x of [1, 2, 3, 12]) v.set(x, 0, 12, 'hedge');
  for (const x of [3, 4]) v.set(x, 0, 13, 'spruce_planks', 'slab');
  for (let z = 11; z <= 15; z++) for (const x of [7, 8]) v.set(x, -1, z, 'cobble');
  tree(v, R, 1, 0, 1, 3, 1.5);
  v.box(14, 0, 12, 14, 9, 12, 'iron', 'post'); v.set(14, 10, 12, 'gold', 'post');
  const flag = flagVox([[11, 8, 12, 'wool_blue'], [12, 8, 12, 'wool_blue'], [13, 8, 12, 'wool_blue'], [11, 9, 12, 'wool_blue'], [12, 9, 12, 'wool_white'], [13, 9, 12, 'wool_blue']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [14.5, 0, 12.5] }] };
}

/* ============================================================
 * 警察局 · 现代 · 公安局
 * ============================================================ */
function policeModern() {
  const v = Vox(), R = vrng(633);
  plotN(v, 16, 'asphalt', 'gravel');
  for (let x = 0; x < 16; x++) { v.set(x, -1, 16, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, 18, 'road_line'); }
  const X0 = 1, X1 = 12, Z0 = 2, Z1 = 8;
  /* 三层白楼：幕墙带窗 + 蓝色女儿墙 */
  v.box(X0, 0, Z0, X1, 0, Z1, 'light_gray_concrete');
  v.walls(X0, 1, Z0, X1, 9, Z1, 'white_concrete');
  for (const y of [2, 3, 5, 6, 8]) {
    for (let x = X0 + 1; x <= X1 - 1; x++) if ((x - X0) % 4) { v.set(x, y, Z0, 'glass_curtain'); v.set(x, y, Z1, 'glass_curtain'); }
    for (let z = Z0 + 1; z <= Z1 - 1; z++) if (z !== 5) { v.set(X0, y, z, 'glass_curtain'); v.set(X1, y, z, 'glass_curtain'); }
  }
  v.walls(X0, 9, Z0, X1, 9, Z1, 'blue_concrete');
  v.box(X0 + 1, 9, Z0 + 1, X1 - 1, 9, Z1 - 1, 'light_gray_concrete');
  /* 入口：玻璃门 + 雨棚 */
  for (let x = 5; x <= 8; x++) for (let y = 1; y <= 3; y++) v.set(x, y, Z1, 'glass_door');
  v.box(4, 4, 9, 9, 4, 10, 'white_concrete', 'slab');
  for (const x of [4, 9]) v.box(x, 0, 10, x, 3, 10, 'iron', 'post');
  /* 楼顶通信天线 + 空调 */
  v.box(11, 10, 4, 11, 15, 4, 'iron', 'post'); v.set(11, 16, 4, 'red_light', 'lantern');
  v.box(3, 10, 3, 4, 10, 4, 'iron');
  /* 停车场：两辆警车 */
  for (let z = 11; z <= 15; z++) for (const x of [1, 4, 10, 13]) v.set(x, -1, z, 'court_line');
  vehicle(v, 2, 11, { len: 4, wid: 2, body: 'white_concrete', stripe: 'blue_concrete', lights: ['red_light', 'blue_light'] });
  vehicle(v, 11, 11, { len: 4, wid: 2, body: 'white_concrete', stripe: 'blue_concrete', lights: ['red_light', 'blue_light'] });
  for (const [x, z] of [[6, 13], [7, 13]]) v.set(x, 0, z, 'hedge');
  v.box(14, 0, 9, 14, 9, 9, 'iron', 'post'); v.set(14, 10, 9, 'gold', 'post');
  const flag = flagVox([[11, 8, 9, 'wool_red'], [12, 8, 9, 'wool_red'], [13, 8, 9, 'wool_red'], [11, 9, 9, 'wool_red'], [12, 9, 9, 'wool_red'], [13, 9, 9, 'wool_red']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [14.5, 0, 9.5] }] };
}

/* ============================================================
 * 警察局 · 航空 · 安全中心
 * ============================================================ */
function policeFuture() {
  const v = Vox(), R = vrng(644);
  plotN(v, 16, 'asphalt_dark', 'gravel');
  for (let x = 0; x < 16; x++) { v.set(x, -1, 16, 'quartz'); if (x % 3 === 0) v.set(x, -1, 18, 'blue_light'); }
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) v.set(x, -1, z, (x + z) % 5 === 0 ? 'paving' : 'quartz');
  const X0 = 1, X1 = 12, Z0 = 2, Z1 = 8;
  /* 蓝玻璃主体 + 石英竖鳍 + 每 4 层石英楼板 */
  for (let y = 1; y <= 12; y++) for (let x = X0; x <= X1; x++) for (let z = Z0; z <= Z1; z++) {
    const shell = x === X0 || x === X1 || z === Z0 || z === Z1;
    if (y % 4 === 0) { v.set(x, y, z, 'quartz'); continue; }
    if (!shell) continue;
    const fin = (x - X0) % 3 === 0 && (z === Z0 || z === Z1) || ((x === X0 || x === X1) && (z === Z0 || z === Z1));
    v.set(x, y, z, fin ? 'quartz_pillar' : 'glass_blue');
  }
  /* 顶部三层向前悬挑 */
  for (let y = 9; y <= 12; y++) for (let x = 2; x <= 11; x++) for (const z of [9, 10]) v.set(x, y, z, y === 9 || y === 12 ? 'quartz' : (z === 10 ? 'glass_blue' : 'quartz'));
  for (let x = 2; x <= 11; x++) v.set(x, 9, 11, 'blue_light', 'slab');
  v.box(X0, 13, Z0, X1, 13, 10, 'quartz');
  for (let x = X0; x <= X1; x++) v.set(x, 14, 10, 'blue_light', 'slab');
  /* 入口 + 地面灯带 */
  for (let x = 5; x <= 8; x++) for (let y = 1; y <= 3; y++) v.set(x, y, Z1, 'glass_door');
  for (let z = 9; z <= 15; z++) { v.set(4, 0, z, 'blue_light', 'carpet'); v.set(9, 0, z, 'blue_light', 'carpet'); }
  /* 雷达桅杆 */
  v.box(9, 14, 5, 9, 15, 5, 'iron', 'post');
  /* 悬浮巡逻车 */
  for (let z = 11; z <= 14; z++) for (const x of [1, 2]) { v.set(x, 0, z, 'blue_light', 'carpet'); v.set(x, 1, z, 'quartz'); }
  for (let z = 12; z <= 13; z++) for (const x of [1, 2]) v.set(x, 2, z, 'dark_glass');
  v.set(1, 3, 12, 'red_light', 'carpet'); v.set(2, 3, 12, 'blue_light', 'carpet');
  /* 无人机停机坪 */
  for (let x = 11; x <= 14; x++) for (let z = 11; z <= 14; z++) v.set(x, 0, z, (x === 11 || x === 14 || z === 11 || z === 14) ? 'pad_mark' : 'pad', 'slab');
  tree(v, R, 14, 0, 2, 3, 1.3, 'leaves_bright', 'birch_log');
  const radar = Vox();
  for (let k = -2; k <= 2; k++) radar.set(k, 0, 0, 'quartz', 'slab');
  radar.set(-2, 1, 0, 'quartz', 'slab'); radar.set(2, 1, 0, 'quartz', 'slab'); radar.set(0, 0, 0, 'blue_light', 'slab');
  return { v, anims: [
    { vox: radar, kind: 'spin', pivot: [9.5, 16, 5.5], speed: 0.9, bob: 0 },
    { vox: droneVox('blue_concrete', 'blue_light'), kind: 'orbit', pivot: [8, 17, 8], radius: 10 },
  ] };
}

/* ============================================================
 * 消防局 · 草创 · 救火会
 * ============================================================ */
function fireHut() {
  const v = Vox(), R = vrng(711);
  plotN(v, 16, 'path');
  for (let z = 10; z <= 15; z++) for (let x = 3; x <= 7; x++) v.set(x, -1, z, 'path');
  /* 木板棚屋：原木柱 + 宽敞的大门洞 */
  const X0 = 1, X1 = 11, Z0 = 3, Z1 = 9;
  v.box(X0, 0, Z0, X1, 0, Z1, 'spruce_planks', 'slab');
  v.walls(X0, 1, Z0, X1, 3, Z1, 'spruce_planks');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1], [2, Z1], [8, Z1], [6, Z0]]) v.box(x, 0, z, x, 3, z, 'oak_log');
  v.clear(3, 1, Z1, 7, 2, Z1);
  for (let x = 2; x <= 8; x++) v.set(x, 3, Z1, 'log_x');
  for (const z of [5, 6, 7]) v.set(X1, 2, z, 'spruce_fence', 'pane', 1);
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 4, 'hay', 'spruce_planks', X0, X1);
  /* 棚内：红色手压水车（水桶 + 木轮） */
  for (let z = 5; z <= 8; z++) for (const x of [4, 5]) { const wheel = z === 6 || z === 7; v.set(x, 0, z, wheel ? 'tire' : 'red_concrete', wheel ? 'full' : 'slabT'); v.set(x, 1, z, 'red_concrete', 'slab'); }
  v.set(4, 1, 6, 'barrel'); v.set(5, 1, 6, 'barrel');
  for (let z = 9; z <= 10; z++) v.set(4, 0, z, 'spruce_fence', 'post');
  /* 钟架：原木四柱 + 铜钟 + 茅草小顶 */
  for (const [x, z] of [[12, 3], [14, 3], [12, 5], [14, 5]]) v.box(x, 0, z, x, 6, z, 'oak_log');
  for (let x = 12; x <= 14; x++) v.set(x, 7, 4, 'log_x');
  v.set(13, 6, 4, 'bell', 'bell');
  hipRoof(v, 11, 15, 2, 6, 8, 'hay');
  /* 水桶、水缸、梯子、栅栏、灯笼 */
  for (const [x, z] of [[9, 11], [10, 11], [10, 12]]) v.set(x, 0, z, 'barrel');
  v.set(12, 0, 8, 'water'); v.walls(11, 0, 7, 13, 0, 9, 'cobble'); v.set(12, 0, 8, 'water');
  for (let x = 0; x <= 15; x++) if (x < 3 || x > 7) v.set(x, 0, 14, 'oak_fence', 'fence');
  for (const x of [2, 8]) { v.box(x, 0, 14, x, 1, 14, 'oak_log'); v.set(x, 2, 14, 'lantern', 'lantern'); }
  v.set(6, 3, 10, 'lantern', 'lantern');
  tree(v, R, 14, 0, 11, 3, 1.4);
  for (const [x, z] of [[1, 11], [12, 13]]) v.put(x, 0, z, 'flower_red', 'flower');
  /* 红色号旗 */
  v.box(1, 0, 12, 1, 7, 12, 'oak_log', 'post');
  const flag = flagVox([[2, 6, 12, 'wool_red'], [3, 6, 12, 'wool_red'], [4, 6, 12, 'wool_red'], [2, 7, 12, 'wool_red'], [3, 7, 12, 'wool_orange'], [4, 7, 12, 'wool_red']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [1.5, 0, 12.5] }] };
}

/* ============================================================
 * 消防局 · 小镇 · 消防局（红砖车库 + 晾水带塔）
 * ============================================================ */
function fireTown() {
  const v = Vox(), R = vrng(722);
  plotN(v, 16, 'cobble');
  const X0 = 1, X1 = 10, Z0 = 3, Z1 = 10;
  v.box(X0, 0, Z0, X1, 0, Z1, 'stone_bricks');
  v.walls(X0, 1, Z0, X1, 8, Z1, 'bricks');
  v.walls(X0, 4, Z0, X1, 4, Z1, 'stone_bricks');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) for (let y = 1; y <= 8; y += 2) v.set(x, y, z, 'stone_bricks');
  /* 两扇红色车库门 + 石门楣 */
  for (const xa of [2, 6]) for (let x = xa; x <= xa + 2; x++) for (let y = 1; y <= 3; y++) v.set(x, y, Z1, 'garage_door_red');
  for (const xa of [2, 6]) { v.set(xa, 3, Z1, 'stone_bricks'); v.set(xa + 2, 3, Z1, 'stone_bricks'); }
  /* 二层白框窗 */
  for (const xa of [2, 7]) for (const x of [xa, xa + 1]) for (const y of [6, 7]) { v.set(x, y, Z1, 'glass_framed'); v.set(x, y, Z0, 'glass_framed'); }
  for (const z of [6, 7]) for (const y of [6, 7]) v.set(X0, y, z, 'glass_framed');
  for (let x = X0 - 1; x <= X1 + 1; x++) { v.set(x, 9, Z0 - 1, 'stone_bricks', 'slab'); v.set(x, 9, Z1 + 1, 'stone_bricks', 'slab'); }
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 9, 'slate', 'bricks', X0, X1);
  /* 晾水带塔：红砖方塔、石腰线、窄窗、雉堞 */
  const TX0 = 11, TX1 = 14, TZ0 = 3, TZ1 = 6;
  v.box(TX0, 0, TZ0, TX1, 0, TZ1, 'stone_bricks');
  v.walls(TX0, 1, TZ0, TX1, 15, TZ1, 'bricks');
  for (const y of [5, 10, 15]) v.walls(TX0, y, TZ0, TX1, y, TZ1, 'stone_bricks');
  for (const y of [7, 8, 12, 13]) for (const x of [12, 13]) v.set(x, y, TZ1, 'glass_framed');
  for (let x = TX0; x <= TX1; x++) for (const z of [TZ0, TZ1]) if ((x + z) % 2 === 0) v.set(x, 16, z, 'stone_bricks', 'slab');
  for (let z = TZ0; z <= TZ1; z++) for (const x of [TX0, TX1]) if ((x + z) % 2 === 0) v.set(x, 16, z, 'stone_bricks', 'slab');
  v.box(12, 16, 4, 12, 19, 4, 'iron', 'post');
  /* 门前老式消防车 + 消防栓 + 路灯 */
  vehicle(v, 2, 11, { len: 5, wid: 2, body: 'red_concrete', stripe: 'gold', box: true, ladder: true, lights: ['red_light', 'red_light'] });
  v.set(13, 0, 13, 'red_concrete', 'post'); v.set(13, 1, 13, 'gold', 'post');
  v.box(10, 0, 14, 10, 2, 14, 'dark_iron', 'post'); v.set(10, 3, 14, 'lantern', 'lantern');
  for (let z = 11; z <= 15; z++) for (let x = 5; x <= 9; x++) v.set(x, -1, z, 'cobble');
  tree(v, R, 14, 0, 10, 3, 1.4);
  const flag = flagVox([[13, 18, 4, 'wool_red'], [14, 18, 4, 'wool_red'], [15, 18, 4, 'wool_red'], [13, 19, 4, 'wool_red'], [14, 19, 4, 'wool_white'], [15, 19, 4, 'wool_red']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [12.5, 0, 4.5] }] };
}

/* ============================================================
 * 消防局 · 现代 · 消防站（车库 + 训练塔）
 * ============================================================ */
function fireModern() {
  const v = Vox(), R = vrng(733);
  plotN(v, 16, 'asphalt', 'gravel');
  for (let x = 0; x < 16; x++) { v.set(x, -1, 16, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, 18, 'road_line'); }
  for (let x = 1; x <= 10; x++) for (let z = 10; z <= 15; z++) v.set(x, -1, z, z === 10 ? 'hazard' : 'light_gray_concrete');
  const X0 = 1, X1 = 10, Z0 = 2, Z1 = 9;
  v.box(X0, 0, Z0, X1, 0, Z1, 'light_gray_concrete');
  v.walls(X0, 1, Z0, X1, 9, Z1, 'red_concrete');
  v.walls(X0, 5, Z0, X1, 5, Z1, 'white_concrete');
  v.walls(X0, 9, Z0, X1, 9, Z1, 'white_concrete');
  v.box(X0 + 1, 9, Z0 + 1, X1 - 1, 9, Z1 - 1, 'light_gray_concrete');
  for (const x of [X0, 5, X1]) v.box(x, 1, Z1, x, 4, Z1, 'white_concrete');
  /* 两个车库：左边卷帘门升起、消防车正往外开；右边卷帘门关着 */
  for (let x = 2; x <= 4; x++) { v.clear(x, 1, Z1, x, 3, Z1); v.set(x, 4, Z1, 'garage_door'); }
  for (let x = 6; x <= 9; x++) for (let y = 1; y <= 4; y++) v.set(x, y, Z1, 'garage_door');
  for (const y of [6, 7, 8]) for (let x = 2; x <= 9; x++) if (x !== 5) { v.set(x, y, Z1, 'glass_curtain'); v.set(x, y, Z0, 'glass_curtain'); }
  vehicle(v, 2, 7, { len: 6, wid: 3, body: 'red_concrete', stripe: 'white_concrete', box: true, ladder: true, lights: ['red_light', 'blue_light'] });
  /* 指挥车 */
  vehicle(v, 7, 11, { len: 4, wid: 2, body: 'red_concrete', stripe: 'white_concrete', lights: ['red_light', 'blue_light'] });
  /* 训练塔：白塔红带、开窗、阳台 */
  const TX0 = 12, TX1 = 14, TZ0 = 2, TZ1 = 4;
  v.walls(TX0, 0, TZ0, TX1, 16, TZ1, 'white_concrete');
  for (let y = 3; y <= 16; y += 4) v.walls(TX0, y, TZ0, TX1, y, TZ1, 'red_concrete');
  for (const y of [1, 5, 9, 13]) { v.clear(13, y, TZ1, 13, y + 1, TZ1); for (let x = TX0; x <= TX1; x++) v.set(x, y - 1, TZ1 + 1, 'iron', 'slabT'); }
  v.box(TX0, 17, TZ0, TX1, 17, TZ1, 'white_concrete', 'slab');
  v.set(TX1, 18, TZ0, 'red_light', 'lantern');
  /* 消防栓、旗杆 */
  v.set(12, 0, 14, 'red_concrete', 'post'); v.set(12, 1, 14, 'gold', 'post');
  v.box(15, 0, 12, 15, 9, 12, 'iron', 'post');
  tree(v, R, 13, 0, 9, 3, 1.3);
  const flag = flagVox([[12, 8, 12, 'wool_red'], [13, 8, 12, 'wool_red'], [14, 8, 12, 'wool_red'], [12, 9, 12, 'wool_red'], [13, 9, 12, 'wool_red'], [14, 9, 12, 'wool_red']]);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [15.5, 0, 12.5] }] };
}

/* ============================================================
 * 消防局 · 航空 · 应急中心
 * ============================================================ */
function fireFuture() {
  const v = Vox(), R = vrng(744);
  plotN(v, 16, 'asphalt_dark', 'gravel');
  for (let x = 0; x < 16; x++) { v.set(x, -1, 16, 'quartz'); if (x % 3 === 0) v.set(x, -1, 18, 'orange_light'); }
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) v.set(x, -1, z, z >= 10 && z <= 15 && x <= 10 ? (z === 10 ? 'hazard' : 'pad') : 'quartz');
  const X0 = 1, X1 = 10, Z0 = 2, Z1 = 9;
  /* 石英机库：两个大拱门（橙色灯框），上层蓝玻璃带 */
  v.box(X0, 0, Z0, X1, 0, Z1, 'quartz');
  v.walls(X0, 1, Z0, X1, 10, Z1, 'quartz');
  for (const y of [6, 7, 8]) { for (let x = X0 + 1; x <= X1 - 1; x++) { v.set(x, y, Z1, 'glass_blue'); v.set(x, y, Z0, 'glass_blue'); } for (let z = Z0 + 1; z <= Z1 - 1; z++) { v.set(X0, y, z, 'glass_blue'); v.set(X1, y, z, 'glass_blue'); } }
  v.box(X0 + 1, 10, Z0 + 1, X1 - 1, 10, Z1 - 1, 'quartz');
  for (const xa of [2, 6]) {
    v.clear(xa, 1, Z1, xa + 2, 4, Z1);
    for (let y = 1; y <= 5; y++) { v.set(xa - 1, y, Z1, y === 5 ? 'orange_light' : 'quartz'); v.set(xa + 3, y, Z1, y === 5 ? 'orange_light' : 'quartz'); }
    for (let x = xa; x <= xa + 2; x++) v.set(x, 5, Z1, 'orange_light');
  }
  for (let x = X0; x <= X1; x++) for (const z of [Z0, Z1]) v.set(x, 11, z, 'orange_light', 'slab');
  for (let z = Z0; z <= Z1; z++) for (const x of [X0, X1]) v.set(x, 11, z, 'orange_light', 'slab');
  /* 悬浮消防车：一辆半驶出机库，一辆在里面 */
  const hover = (x0, z0) => {
    for (let z = z0; z <= z0 + 4; z++) for (let x = x0; x <= x0 + 2; x++) {
      v.set(x, 0, z, 'orange_light', 'carpet');
      v.set(x, 1, z, x === x0 + 1 ? 'white_concrete' : 'red_concrete');
      if (z <= z0 + 2) v.set(x, 2, z, 'red_concrete');
      else v.set(x, 2, z, z === z0 + 4 ? 'dark_glass' : 'red_concrete');
    }
    for (let z = z0; z <= z0 + 2; z++) v.set(x0 + 1, 3, z, 'iron', 'carpet');
    v.set(x0, 3, z0 + 3, 'orange_light', 'carpet'); v.set(x0 + 2, 3, z0 + 3, 'blue_light', 'carpet');
  };
  hover(2, 7); hover(6, 4);
  /* 屋顶无人机坪 */
  for (let x = 2; x <= 9; x++) for (let z = 3; z <= 8; z++) { const d = Math.hypot(x - 5.5, z - 5.5); if (d <= 3.2) v.set(x, 11, z, d > 2.4 ? 'pad_mark' : 'pad', 'slab'); }
  /* 指挥塔：细长石英塔 + 蓝窗 + 顶部橙色光环与旋转警示灯 */
  for (let y = 0; y <= 15; y++) for (let x = 12; x <= 14; x++) for (let z = 2; z <= 4; z++) {
    const edge = x === 12 || x === 14 || z === 2 || z === 4;
    if (!edge) continue;
    v.set(x, y, z, (x === 13 && z === 4 && y % 4 >= 1 && y % 4 <= 2) ? 'glass_blue' : 'quartz');
  }
  v.box(12, 16, 2, 14, 16, 4, 'orange_light', 'slab');
  v.box(13, 16, 3, 13, 16, 3, 'iron', 'post');
  tree(v, R, 14, 0, 9, 3, 1.3, 'leaves_bright', 'birch_log');
  const beacon = Vox();
  for (let k = -1; k <= 1; k++) beacon.set(k, 0, 0, 'orange_light', 'slab');
  return { v, anims: [
    { vox: beacon, kind: 'spin', pivot: [13.5, 17, 3.5], speed: 2.2, bob: 0 },
    { vox: droneVox('red_concrete', 'orange_light'), kind: 'orbit', pivot: [8, 15, 8], radius: 10 },
  ] };
}

const HOSPITAL_ERAS = [
  { key: 'hut', era: '草创', name: '乡村卫生所', build: hospitalHut, desc: '白灰墙配原木框架和茅草顶，墙上一枚红十字。院里飘着红十字旗，有药圃、晾药架、水井和木桶。', signs: [['clinicName', 12, 3.5, 14.25, 3.6, 1.0]] },
  { key: 'town', era: '小镇', name: '社区医院', build: hospitalTown, desc: '两层白楼、红瓦坡顶，正中门楼凸出，山墙上一枚大红十字。东侧红雨棚是急诊口，门前停着老式救护车。', signs: [
    ['hospName', 12, 10.6, 16.25, 5.2, 1.3], ['hospPharm', 6.5, 5.5, 12.25, 5, 0.9], ['hospER', 19, 4.5, 15.25, 4, 0.8]] },
  { key: 'modern', era: '现代', name: '现代医院', build: hospitalModern, desc: '两层玻璃裙楼托起病房塔楼，正面一枚红十字。塔顶停机坪上的直升机旋翼高速转动，红色急诊雨棚下停着救护车。', signs: [
    ['hospName2', 8, 15.5, 11.25, 5, 1.6], ['hospER', 18, 4.5, 19.25, 4.5, 0.8]] },
  { key: 'future', era: '航空', name: '医疗中心', build: hospitalFuture, desc: '椭圆白塔正面一道绿色灯脊，胶囊形门诊翼楼顶停着空中救护舱。塔顶全息十字缓缓自转，医疗无人机绕楼巡航。', signs: [['hospName3', 16.5, 5.6, 18.25, 6, 1.3]] },
];
const POLICE_ERAS = [
  { key: 'hut', era: '草创', name: '治安岗哨', build: policeHut, desc: '原木小屋旁立着瞭望塔，塔顶飘着蓝旗。院门挂着灯笼，门口有拴马桩和草垛。', signs: [['policeName0', 6, 3.5, 11.25, 3.2, 1.0]] },
  { key: 'town', era: '小镇', name: '警察所', build: policeTown, desc: '石砌底层、白灰二层、深板岩四坡顶。深蓝大门两侧各一盏蓝色门灯，院里的旗杆飘着蓝旗。', signs: [['policeName1', 8, 4.5, 11.25, 3.6, 1.0]] },
  { key: 'modern', era: '现代', name: '公安局', build: policeModern, desc: '三层白楼配蓝色女儿墙和带形窗，楼顶立着通信天线，停车位上两辆警车，门前红旗飘扬。', signs: [['policeName2', 7, 6.5, 9.25, 4.4, 1.2]] },
  { key: 'future', era: '航空', name: '安全中心', build: policeFuture, desc: '蓝玻璃主体、石英竖鳍，顶部三层向前悬挑。楼顶雷达旋转，门前停着悬浮巡逻车，巡逻无人机绕楼飞行。', signs: [['policeName3', 7, 6.5, 9.25, 5.6, 1.2]] },
];
const FIRE_ERAS = [
  { key: 'hut', era: '草创', name: '救火会', build: fireHut, desc: '原木柱木板棚里停着红色手压水车，旁边是挂着铜钟的钟架，门前一排水桶，红色号旗随风摆动。', signs: [['fireName0', 5.5, 3.5, 10.25, 3.6, 1.0]] },
  { key: 'town', era: '小镇', name: '消防局', build: fireTown, desc: '红砖车库开两扇红门，旁边是带雉堞的晾水带塔，门前停着老式云梯消防车和消防栓。', signs: [['fireName1', 6, 4.5, 11.25, 4, 1.0]] },
  { key: 'modern', era: '现代', name: '消防站', build: fireModern, desc: '红白相间的车库，左边卷帘门升起、消防车正往外开，门前停着指挥车，旁边是红白训练塔。', signs: [['fireName2', 6, 5.5, 10.25, 5.6, 1.0]] },
  { key: 'future', era: '航空', name: '应急中心', build: fireFuture, desc: '石英机库的两个大门洞镶着橙色灯框，悬浮消防车一辆半驶出机库。指挥塔顶警示灯旋转，消防无人机绕飞。', signs: [['fireName3', 6, 9.5, 10.25, 6, 1.0]] },
];
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.hospital = HOSPITAL_ERAS;
VOXEL_MODELS.police = POLICE_ERAS;
VOXEL_MODELS.fire = FIRE_ERAS;
