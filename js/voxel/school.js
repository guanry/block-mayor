/* 方块市长 · 学校四个时代的体素模型（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 方块市长 · 体素学校
 * 1 格地块 = 8 体素；学校 3×3 格 = 24×24 体素。+z 为正门朝路一侧（z 24~28 是门前道路，不属于占地）
 * 每个体素 {b: 方块, s: 形状, f: 朝向}
 *   形状：full 整块 / slab 下半砖 / slabT 上半砖 / stair 楼梯(f=高侧 0北-z 1东+x 2南+z 3西-x) /
 *         pane 薄板(f=0 沿 x, 1 沿 z) / post 立柱 / fence 栅栏(自动连接) / carpet 地毯 /
 *         lantern 灯笼 / flower 花 / crop 作物 / bell 钟
 * ============================================================ */
function vrng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function Vox() {
  const m = new Map();
  const K = (x, y, z) => ((y + 16) * 512 + (z + 64)) * 512 + (x + 64);
  const v = {
    m,
    set(x, y, z, b, s, f) {
      x = Math.round(x); y = Math.round(y); z = Math.round(z);
      if (b == null) { m.delete(K(x, y, z)); return; }
      m.set(K(x, y, z), { x, y, z, b, s: s || 'full', f: f || 0 });
    },
    put(x, y, z, b, s, f) { if (!v.get(x, y, z)) v.set(x, y, z, b, s, f); },   // 只填空位
    get(x, y, z) { return m.get(K(x, y, z)); },
    box(x0, y0, z0, x1, y1, z1, b, s, f) {
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
          for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) v.set(x, y, z, b, s, f);
    },
    walls(x0, y0, z0, x1, y1, z1, b, s, f) {
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++)
        if (x === x0 || x === x1 || z === z0 || z === z1) v.set(x, y, z, b, s, f);
    },
    clear(x0, y0, z0, x1, y1, z1) { v.box(x0, y0, z0, x1, y1, z1, null); },
  };
  return v;
}

/* ---------- 通用构件 ---------- */
/* 地块：草皮 + 两层泥土 + 一层石头（漂浮立体沙盘），前方 5 排道路 */
function plot(v, road, edge) {
  for (let x = 0; x < 24; x++) for (let z = 0; z < 29; z++) {
    const isRoad = z >= 24;
    v.set(x, -1, z, isRoad ? road : 'grass');
    v.set(x, -2, z, isRoad ? (edge || 'dirt') : 'dirt');
    v.set(x, -3, z, 'dirt');
    v.set(x, -4, z, 'stone');
  }
}
/* 双坡屋顶（屋脊沿 x）：z0/z1 两侧向中间逐级升高，x 端墙补三角山墙 */
function gableX(v, x0, x1, z0, z1, y, b, wall, wx0, wx1) {
  let i = 0;
  for (; z0 + i < z1 - i; i++) {
    for (let x = x0; x <= x1; x++) { v.set(x, y + i, z0 + i, b, 'stair', 2); v.set(x, y + i, z1 - i, b, 'stair', 0); }
    if (wall) for (let z = z0 + i + 1; z <= z1 - i - 1; z++) { v.set(wx0, y + i, z, wall); v.set(wx1, y + i, z, wall); }
  }
  if (z0 + i === z1 - i) for (let x = x0; x <= x1; x++) v.set(x, y + i, z0 + i, b, 'slab');
  return y + i;
}
/* 四坡攒尖顶 */
function hipRoof(v, x0, x1, z0, z1, y, b) {
  for (let i = 0; ; i++) {
    const a = x0 + i, c = x1 - i, d = z0 + i, e = z1 - i;
    if (a > c || d > e) return y + i - 1;
    if (a === c || d === e) { v.box(a, y + i, d, c, y + i, e, b, 'slab'); return y + i; }
    for (let x = a; x <= c; x++) { v.set(x, y + i, d, b, 'stair', 2); v.set(x, y + i, e, b, 'stair', 0); }
    for (let z = d + 1; z < e; z++) { v.set(a, y + i, z, b, 'stair', 1); v.set(c, y + i, z, b, 'stair', 3); }
  }
}
/* 树：树干 + 椭球树冠（随机缺角，更像手搭） */
function tree(v, R, x, y, z, h, r, leaf, log) {
  for (let k = 0; k < h; k++) v.set(x, y + k, z, log || 'oak_log');
  const cy = y + h - 1;
  for (let dy = -Math.ceil(r * 0.7); dy <= Math.ceil(r); dy++)
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++)
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const d = (dx * dx + dz * dz) / (r * r) + (dy * dy) / ((r * 0.85) * (r * 0.85));
        if (d > 1.02) continue;
        if (d > 0.7 && R() < 0.35) continue;
        v.put(x + dx, cy + dy, z + dz, leaf || 'leaves');
      }
}
/* 2×2 钟面：face = pz(朝南) / px(朝东) / nx(朝西)；(x,y,z) 为左下块 */
function clock2(v, face, x, y, z) {
  const q = [['bl', 0, 0], ['br', 1, 0], ['tl', 0, 1], ['tr', 1, 1]];
  for (const [n, a, b] of q) {
    if (face === 'pz') v.set(x + a, y + b, z, 'clock_pz_' + n);
    if (face === 'px') v.set(x, y + b, z - a, 'clock_px_' + n);   // 从东面看，左侧是 +z
    if (face === 'nx') v.set(x, y + b, z + a, 'clock_nx_' + n);   // 从西面看，左侧是 -z
  }
}
const inEll = (x, z, cx, cz, rx, rz) => ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1;

/* ============================================================
 * 草创 · 茅草学堂（Lv1–2）
 * ============================================================ */
function schoolHut() {
  const v = Vox(), R = vrng(101);
  plot(v, 'path');
  /* 院子：土路从院门通到檐廊 */
  for (let z = 16; z <= 23; z++) for (let x = 11; x <= 12; x++) v.set(x, -1, z, 'path');
  for (let x = 8; x <= 15; x++) v.set(x, -1, 16, 'path');
  for (let z = 16; z <= 18; z++) v.set(4, -1, z, 'path');
  /* 竹木栅栏围院，院门两侧立柱挂灯 */
  for (let x = 1; x <= 22; x++) { v.set(x, 0, 2, 'oak_fence', 'fence'); if (x < 10 || x > 13) v.set(x, 0, 22, 'oak_fence', 'fence'); }
  for (let z = 2; z <= 22; z++) { v.set(1, 0, z, 'oak_fence', 'fence'); v.set(22, 0, z, 'oak_fence', 'fence'); }
  /* 院门：两根原木门柱 + 横梁 + 茅草小顶，横梁下挂校名木牌（招牌由游戏绘制，见 SCHOOL_ERAS.signs）；栅栏头上两盏灯笼 */
  for (const x of [9, 14]) v.box(x, 0, 22, x, 3, 22, 'oak_log');
  for (let x = 8; x <= 15; x++) v.set(x, 4, 22, 'log_x');
  for (let x = 7; x <= 16; x++) v.set(x, 5, 22, 'hay', 'slab');
  for (const x of [8, 15]) v.set(x, 1, 22, 'lantern', 'lantern');

  /* 主屋：卵石墙基 + 夯土墙 + 原木框架 */
  const X0 = 5, X1 = 18, Z0 = 5, Z1 = 12;
  v.walls(X0, 0, Z0, X1, 0, Z1, 'cobble');
  v.box(X0 + 1, 0, Z0 + 1, X1 - 1, 0, Z1 - 1, 'spruce_planks');
  v.walls(X0, 1, Z0, X1, 4, Z1, 'mud');
  for (let x = X0; x <= X1; x++) { v.set(x, 4, Z0, 'log_x'); v.set(x, 4, Z1, 'log_x'); }
  for (let z = Z0; z <= Z1; z++) { v.set(X0, 4, z, 'log_z'); v.set(X1, 4, z, 'log_z'); }
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1], [9, Z0], [14, Z0], [9, Z1], [13, Z1], [X0, 8], [X1, 8]])
    v.box(x, 0, z, x, 4, z, 'oak_log');
  /* 门（对开木门）、窗洞（木窗棂）、黑板 */
  for (const x of [11, 12]) { v.set(x, 1, Z1, 'door_b'); v.set(x, 2, Z1, 'door_t'); v.set(x, 3, Z1, 'log_x'); }
  for (const [xa, xb, z] of [[6, 7, Z1], [7, 8, Z0], [15, 16, Z0]]) for (let x = xa; x <= xb; x++) for (let y = 2; y <= 3; y++) v.set(x, y, z, 'spruce_fence', 'pane', 0);
  for (const x of [X0, X1]) for (let z = 6; z <= 7; z++) for (let y = 2; y <= 3; y++) v.set(x, y, z, 'spruce_fence', 'pane', 1);
  for (let x = 14; x <= 16; x++) for (let y = 2; y <= 3; y++) v.set(x, y, Z1, 'chalkboard');
  /* 屋内：课桌 + 书架 */
  for (const x of [7, 10, 13, 16]) for (const z of [7, 9]) v.set(x, 1, z, 'spruce_planks', 'slab');
  for (let x = 6; x <= 9; x++) v.set(x, 1, 6, 'bookshelf');

  /* 檐廊：木地板 + 立柱（户外课堂） */
  for (let x = X0; x <= X1; x++) for (let z = 13; z <= 15; z++) v.set(x, 0, z, 'spruce_planks', 'slab');
  for (const x of [X0, 9, 14, X1]) v.box(x, 0, 15, x, 5, 15, 'oak_log');
  for (const x of [7, 8, 15, 16]) v.set(x, 1, 14, 'spruce_planks', 'slab');          // 檐下长凳
  /* 厚茅草双坡顶 + 原木屋脊 */
  const ridge = gableX(v, X0 - 1, X1 + 1, 4, 16, 5, 'hay', 'mud', X0, X1);
  for (let x = X0 - 1; x <= X1 + 1; x++) v.set(x, ridge, 10, 'log_x');
  for (const x of [X0 - 1, X1 + 1]) v.set(x, ridge, 10, 'log_x');
  for (const x of [7, 16]) v.set(x, 5, 15, 'lantern', 'lantern');                    // 檐下灯笼

  /* 上课钟：原木钟架 + 铜钟 + 茅草小顶 */
  v.box(7, 0, 18, 7, 5, 18, 'oak_log'); v.box(9, 0, 18, 9, 5, 18, 'oak_log');
  v.set(8, 5, 18, 'log_x'); v.set(8, 4, 18, 'bell', 'bell');
  v.box(6, 6, 17, 10, 6, 19, 'hay', 'slab');
  /* 旗杆 + 红旗（动画：另一组） */
  v.box(3, 0, 20, 3, 8, 20, 'oak_log', 'post');
  /* 水井 */
  v.walls(2, 0, 13, 4, 0, 15, 'cobble'); v.set(3, 0, 14, 'water');
  for (const [x, z] of [[2, 13], [4, 13], [2, 15], [4, 15]]) v.box(x, 1, z, x, 2, z, 'spruce_fence', 'post');
  v.box(2, 3, 13, 4, 3, 15, 'spruce_planks', 'slab');
  /* 菜畦 */
  for (let x = 15; x <= 20; x++) for (let z = 18; z <= 20; z++) { v.set(x, -1, z, 'farmland'); v.set(x, 0, z, (x + z) % 3 ? 'wheat' : 'carrot', 'crop'); }
  /* 草垛、树桩凳、老橡树 */
  v.box(19, 0, 13, 20, 0, 14, 'hay'); v.set(19, 1, 13, 'hay');
  v.set(11, 0, 19, 'log_y', 'slab'); v.set(13, 0, 19, 'log_y', 'slab');
  tree(v, R, 20, 0, 6, 6, 3.2);
  tree(v, R, 3, 0, 5, 4, 2.2);
  for (const [x, z] of [[6, 20], [17, 16], [20, 16], [3, 10], [12, 4], [16, 3]]) v.put(x, 0, z, R() < 0.5 ? 'flower_red' : 'flower_yellow', 'flower');

  /* 红旗：另一组，绕旗杆摆动 */
  const flag = Vox();
  for (let x = 4; x <= 6; x++) for (let y = 6; y <= 7; y++) flag.set(x, y, 20, 'wool_red', 'pane', 0);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [3.5, 0, 20.5] }] };
}

/* ============================================================
 * 小镇 · 红砖学堂（Lv3）
 * ============================================================ */
function schoolTown() {
  const v = Vox(), R = vrng(202);
  plot(v, 'cobble');
  const X0 = 3, X1 = 20, Z0 = 4, Z1 = 12;
  /* 石砌台基 + 红砖墙 + 石腰线 + 转角隅石 */
  v.box(X0, 0, Z0, X1, 0, Z1, 'stone_bricks');
  v.walls(X0, 1, Z0, X1, 9, Z1, 'bricks');
  v.walls(X0, 5, Z0, X1, 5, Z1, 'stone_bricks');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) for (let y = 1; y <= 9; y += 2) v.set(x, y, z, 'stone_bricks');
  /* 白框长窗：每层 4 组，窗楣石 + 出挑窗台 */
  for (const xa of [5, 8, 14, 17]) for (const [ya, yb] of [[2, 3], [7, 8]]) for (const z of [Z0, Z1]) {
    for (let x = xa; x <= xa + 1; x++) { for (let y = ya; y <= yb; y++) v.set(x, y, z, 'glass_framed'); v.set(x, yb + 1, z, 'stone_bricks'); }
    const out = z === Z1 ? z + 1 : z - 1;
    for (let x = xa; x <= xa + 1; x++) v.set(x, ya - 1, out, 'stone_bricks', 'slabT');
  }
  for (const x of [X0, X1]) for (const za of [6, 9]) for (const [ya, yb] of [[2, 3], [7, 8]])
    for (let z = za; z <= za + 1; z++) for (let y = ya; y <= yb; y++) v.set(x, y, z, 'glass_framed');
  /* 深石板瓦双坡顶 + 山墙圆窗 + 檐口 */
  for (let x = X0 - 1; x <= X1 + 1; x++) { v.set(x, 10, Z0 - 1, 'stone_bricks', 'slab'); v.set(x, 10, Z1 + 1, 'stone_bricks', 'slab'); }
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 10, 'slate', 'bricks', X0, X1);
  for (const x of [X0, X1]) { v.set(x, 12, 8, 'glass_framed'); v.set(x, 13, 8, 'glass_framed'); }
  /* 两根烟囱 */
  for (const x of [6, 17]) { v.box(x, 10, 6, x, 15, 6, 'bricks'); v.set(x, 16, 6, 'stone_bricks', 'slab'); }

  /* 中央钟楼：凸出正立面 2 格 */
  const TX0 = 10, TX1 = 13, TZ0 = 11, TZ1 = 14;
  v.box(TX0, 0, TZ0, TX1, 0, TZ1, 'stone_bricks');
  v.walls(TX0, 1, TZ0, TX1, 16, TZ1, 'bricks');
  v.clear(TX0 + 1, 1, TZ0 + 1, TX1 - 1, 15, TZ1 - 1);
  for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) for (let y = 1; y <= 16; y++) v.set(x, y, z, y % 2 ? 'stone_bricks' : 'bricks');
  for (const y of [5, 10, 16]) v.walls(TX0, y, TZ0, TX1, y, TZ1, 'stone_bricks');
  v.box(TX0, 16, TZ0, TX1, 16, TZ1, 'stone_bricks');
  /* 正门：对开木门 + 气窗 + 石拱 + 台阶 */
  for (const x of [11, 12]) { v.set(x, 1, TZ1, 'door_b'); v.set(x, 2, TZ1, 'door_t'); v.set(x, 3, TZ1, 'glass_framed'); }
  for (let x = TX0; x <= TX1; x++) { v.set(x, 4, TZ1, 'stone_bricks'); v.set(x, 0, TZ1 + 1, 'stone_bricks', 'stair', 0); }
  for (const x of [11, 12]) for (const y of [7, 8]) v.set(x, y, TZ1, 'glass_framed');
  /* 钟面（正面 + 两侧） */
  clock2(v, 'pz', 11, 12, TZ1);
  clock2(v, 'px', TX1, 12, 13);
  clock2(v, 'nx', TX0, 12, 12);
  /* 钟亭：四角石柱 + 铜钟 + 出檐 + 铜绿攒尖顶 + 金顶 */
  for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) v.box(x, 17, z, x, 18, z, 'stone_bricks');
  v.set(11, 18, 12, 'bell', 'bell');
  v.box(TX0 - 1, 19, TZ0 - 1, TX1 + 1, 19, TZ1 + 1, 'stone_bricks', 'slab');
  v.box(TX0, 19, TZ0, TX1, 19, TZ1, 'stone_bricks');
  const top = hipRoof(v, TX0, TX1, TZ0, TZ1, 20, 'copper');
  v.box(11, top + 1, 12, 11, top + 2, 12, 'iron', 'post');
  v.set(11, top + 3, 12, 'gold');

  /* 前院：卵石甬道、花坛与矮绿篱、砖围墙、门柱灯、路灯、旗杆、长椅、树 */
  for (let z = 15; z <= 23; z++) for (let x = 10; x <= 13; x++) v.set(x, -1, z, 'cobble');
  for (const [xa, xb] of [[4, 9], [14, 19]]) for (let x = xa; x <= xb; x++) {
    v.set(x, 0, 13, (x % 2) ? 'flower_red' : 'flower_yellow', 'flower');
    v.set(x, 0, 14, 'hedge');
  }
  for (let x = 1; x <= 22; x++) if (x < 9 || x > 14) { v.set(x, 0, 22, 'bricks'); v.set(x, 1, 22, 'stone_bricks', 'slab'); }
  for (const x of [9, 14]) { v.box(x, 0, 22, x, 2, 22, 'stone_bricks'); v.set(x, 3, 22, 'lantern', 'lantern'); }
  for (const x of [9, 14]) { v.box(x, 0, 17, x, 2, 17, 'dark_iron', 'post'); v.set(x, 3, 17, 'lantern', 'lantern'); }
  v.box(18, 0, 17, 18, 10, 17, 'iron', 'post');
  for (const z of [7, 13]) for (let k = 0; k < 2; k++) v.set(k ? 3 : 20, 0, z, 'hedge');
  for (const x of [5, 6, 17]) v.set(x, 0, 20, 'spruce_planks', 'slab');
  tree(v, R, 3, 0, 18, 5, 2.6);
  tree(v, R, 21, 0, 19, 4, 2.2);
  tree(v, R, 1, 0, 3, 5, 2.4);
  for (let z = 3; z <= 21; z += 2) { v.put(0, 0, z, 'hedge'); v.put(23, 0, z, 'hedge'); }

  const flag = Vox();
  for (let x = 19; x <= 21; x++) for (let y = 8; y <= 9; y++) flag.set(x, y, 17, 'wool_red', 'pane', 0);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [18.5, 0, 17.5] }] };
}

/* ============================================================
 * 现代 · 现代校园（Lv4–5）
 * ============================================================ */
function schoolModern() {
  const v = Vox(), R = vrng(303);
  plot(v, 'asphalt', 'gravel');
  for (let x = 0; x < 24; x++) if (x % 4 < 2) v.set(x, -1, 26, 'road_line');
  for (let x = 0; x < 24; x++) v.set(x, -1, 24, 'light_gray_concrete');            // 人行道

  /* 教学楼 A：沿后侧 4 层，白色框架 + 通高玻璃 + 水平遮阳板 */
  const AX0 = 2, AX1 = 21, AZ0 = 3, AZ1 = 9;
  v.box(AX0, 0, AZ0, AX1, 0, AZ1, 'light_gray_concrete');
  v.walls(AX0, 1, AZ0, AX1, 15, AZ1, 'glass_curtain');
  for (const y of [4, 8, 12, 16]) v.box(AX0, y, AZ0, AX1, y, AZ1, 'white_concrete');
  for (const x of [AX0, 6, 10, 14, 18, AX1]) for (const z of [AZ0, AZ1]) v.box(x, 1, z, x, 15, z, 'white_concrete');
  for (const z of [AZ0, 6, AZ1]) for (const x of [AX0, AX1]) v.box(x, 1, z, x, 15, z, 'white_concrete');
  for (const y of [7, 11, 15]) for (let x = AX0; x <= 14; x++) v.set(x, y, AZ1 + 1, 'white_concrete', 'slabT');
  for (const y of [1, 5, 9, 13]) for (let x = AX0 + 2; x <= AX1 - 2; x += 3) { v.set(x, y, 5, 'birch_planks', 'slab'); v.set(x, y, 7, 'birch_planks', 'slab'); v.set(x, y + 2, 6, 'sea_lantern', 'slabT'); }
  v.walls(AX0, 17, AZ0, AX1, 17, AZ1, 'white_concrete', 'slab');
  /* 楼梯间：高出屋面，竖向玻璃条 */
  v.box(AX0, 16, AZ0, AX0 + 3, 19, AZ0 + 3, 'white_concrete');
  for (let y = 16; y <= 19; y++) v.set(AX0 + 3, y, AZ0 + 1, 'glass_curtain');
  v.box(AX0, 20, AZ0, AX0 + 3, 20, AZ0 + 3, 'light_gray_concrete', 'slab');
  /* 屋面：太阳能板阵列 + 空调机组 */
  for (let x = 7; x <= 14; x++) for (const z of [4, 5, 7, 8]) v.set(x, 17, z, 'solar', 'slab');
  v.box(17, 17, 5, 19, 18, 7, 'iron');
  v.box(17, 19, 5, 19, 19, 7, 'gray_concrete', 'slab');

  /* 体育馆 B：沿东侧，下层通透玻璃、上层木饰面，屋顶绿化 */
  const BX0 = 15, BX1 = 21, BZ0 = 10, BZ1 = 17;
  v.box(BX0, 0, BZ0, BX1, 0, BZ1, 'light_gray_concrete');
  v.walls(BX0, 1, BZ0, BX1, 3, BZ1, 'glass_curtain');
  v.walls(BX0, 4, BZ0, BX1, 9, BZ1, 'wood_clad');
  for (const [x, z] of [[BX0, BZ1], [BX1, BZ1], [BX0, 13], [BX1, 13]]) v.box(x, 1, z, x, 3, z, 'white_concrete');
  v.box(BX0 - 1, 10, BZ0, BX1, 10, BZ1 + 1, 'white_concrete');
  v.box(BX0 + 1, 11, BZ0 + 1, BX1 - 1, 11, BZ1 - 1, 'grass');
  for (const [x, z] of [[17, 12], [19, 15], [20, 11]]) v.set(x, 12, z, 'hedge');
  /* 体育馆西墙：校徽蓝牌 */
  for (let z = 12; z <= 15; z++) for (let y = 6; y <= 8; y++) v.set(BX0, y, z, y === 7 && z > 12 && z < 15 ? 'white_concrete' : 'blue_concrete');

  /* 主入口：悬挑雨棚 + 细钢柱 */
  v.box(10, 4, 10, 14, 4, 13, 'white_concrete', 'slab');
  for (const x of [10, 14]) v.box(x, 0, 13, x, 3, 13, 'iron', 'post');
  for (let x = 11; x <= 13; x++) for (let y = 1; y <= 3; y++) v.set(x, y, AZ1, 'glass_door');

  /* 前院：篮球场 + 步道 + 树池 + 路灯 + 校名立牌 */
  for (let z = 10; z <= 23; z++) for (let x = 11; x <= 13; x++) v.set(x, -1, z, 'paving');
  for (let x = 2; x <= 10; x++) for (let z = 10; z <= 12; z++) v.set(x, -1, z, 'paving');
  for (let x = 3; x <= 10; x++) for (let z = 14; z <= 22; z++) {
    const line = x === 3 || x === 10 || z === 14 || z === 22 || z === 18;
    v.set(x, -1, z, line ? 'court_line' : (z < 16 || z > 20) && x > 4 && x < 9 ? 'court_key' : 'court');
  }
  for (const [z, bz] of [[13, 14], [23, 22]]) {
    v.box(6, 0, z, 6, 3, z, 'iron', 'post');
    for (let x = 5; x <= 7; x++) v.set(x, 4, bz, 'white_concrete', 'pane', 0);
    v.set(6, 3, bz, 'wool_orange', 'carpet');
  }
  for (const [x, z] of [[14, 19], [14, 22], [20, 20]]) { v.walls(x - 1, 0, z - 1, x + 1, 0, z + 1, 'white_concrete', 'slab'); tree(v, R, x, 0, z, 4, 1.8); }
  for (const [x, z] of [[10, 23], [14, 12]]) { v.box(x, 0, z, x, 3, z, 'dark_iron', 'post'); v.set(x, 4, z, 'sea_lantern', 'slab'); }
  v.box(16, 0, 22, 19, 1, 22, 'white_concrete');
  for (let x = 16; x <= 19; x++) v.set(x, 1, 22, 'blue_concrete');
  for (const [x, z] of [[1, 11], [1, 15], [1, 19], [22, 19]]) v.put(x, 0, z, 'hedge');
  for (const x of [2, 7]) v.set(x, 0, 2, 'hedge');
  /* 校门旁旗杆 + 红旗（旗面向西展开，绕旗杆摆动） */
  v.set(21, 0, 22, 'white_concrete', 'slab');
  v.box(21, 1, 22, 21, 10, 22, 'iron', 'post');
  v.set(21, 11, 22, 'gold', 'post');
  const flag = Vox();
  for (let x = 18; x <= 20; x++) for (let y = 9; y <= 10; y++) flag.set(x, y, 22, 'wool_red', 'pane', 0);
  return { v, anims: [{ vox: flag, kind: 'flag', pivot: [21.5, 0, 22.5] }] };
}

/* ============================================================
 * 航空 · 未来学院（Lv6–7）
 * ============================================================ */
function schoolFuture() {
  const v = Vox(), R = vrng(404);
  plot(v, 'asphalt_dark', 'gravel');
  for (let x = 0; x < 24; x++) { v.set(x, -1, 24, 'quartz'); if (x % 3 === 0) v.set(x, -1, 26, 'cyan_light'); }
  /* 圆角方形白色基座，边缘一圈青色灯带 */
  const C = 11.5;
  const sq = (x, z, r) => Math.pow(Math.abs(x - C) / r, 4) + Math.pow(Math.abs(z - C) / r, 4) <= 1;
  for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) {
    if (!sq(x, z, 11.8)) continue;
    const edge = !sq(x, z, 10.9);
    v.set(x, 0, z, edge ? 'cyan_light' : ((x + z) % 6 === 0 ? 'paving' : 'quartz'), edge ? 'slab' : 'full');
  }

  /* 双曲面白塔：椭圆截面，楼板白带每 3 层，四道竖向白鳍，顶部收分 */
  const towers = [{ cx: 5, cz: 6, rx: 3.7, rz: 3.9, h: 25 }, { cx: 18, cz: 6, rx: 3.4, rz: 3.6, h: 20 }];
  for (const T of towers) {
    for (let y = 1; y <= T.h; y++) {
      const s = 1 - Math.max(0, y - (T.h - 4)) * 0.11 + Math.sin(y / T.h * Math.PI) * 0.06;
      const rx = T.rx * s, rz = T.rz * s;
      for (let x = Math.floor(T.cx - rx - 1); x <= Math.ceil(T.cx + rx + 1); x++)
        for (let z = Math.floor(T.cz - rz - 1); z <= Math.ceil(T.cz + rz + 1); z++) {
          if (!inEll(x, z, T.cx, T.cz, rx, rz)) continue;
          const shell = !inEll(x, z, T.cx, T.cz, rx - 1, rz - 1);
          if (y === T.h) { v.set(x, y, z, 'quartz'); continue; }
          if (!shell) { if ((y - 1) % 3 === 0) v.set(x, y, z, 'quartz'); continue; }
          const ang = Math.atan2(z - T.cz, x - T.cx), seg = Math.round((ang / Math.PI + 1) * 6) % 12;
          const fin = seg % 3 === 0;
          v.set(x, y, z, y === T.h - 1 ? 'cyan_light' : (y - 1) % 3 === 0 ? 'quartz' : fin ? 'quartz_pillar' : 'glass_blue');
        }
    }
  }
  /* 西塔顶：悬挑停机坪（H 标 + 黄圈 + 边灯） */
  const PY = towers[0].h + 1, PCX = 5, PCZ = 6;
  for (let x = PCX - 5; x <= PCX + 5; x++) for (let z = PCZ - 5; z <= PCZ + 5; z++) {
    const d = Math.hypot(x - PCX, z - PCZ);
    if (d > 4.6) continue;
    let b = 'pad';
    if (d > 3.9) b = (Math.round(Math.atan2(z - PCZ, x - PCX) * 4) % 2) ? 'cyan_light' : 'quartz';
    else if (d > 3.0 && d <= 3.6) b = 'pad_mark';
    v.set(x, PY, z, b, 'slab');
  }
  for (const [dx, dz] of [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1], [0, 0]]) v.set(PCX + dx, PY, PCZ + dz, 'pad_h', 'slab');
  /* 停机坪上的空中出租车 */
  const tx = PCX, tz = PCZ, ty = PY + 1;
  v.box(tx - 1, ty, tz - 1, tx + 1, ty, tz + 1, 'quartz', 'slab');
  v.box(tx - 1, ty, tz, tx + 1, ty, tz, 'quartz');
  v.set(tx + 1, ty + 1, tz, 'glass_blue'); v.set(tx, ty + 1, tz, 'glass_blue');
  v.set(tx - 1, ty + 1, tz, 'quartz', 'slab');
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { v.set(tx + dx, ty, tz + dz, 'dark_glass', 'carpet'); v.set(tx + dx / 2, ty, tz + dz / 2, 'cyan_light', 'carpet'); }
  /* 东塔顶：屋顶花园 + 天线 + 航空障碍灯 */
  const ET = towers[1];
  for (const [dx, dz] of [[-1, -1], [1, 0], [0, 1], [-1, 1]]) v.set(ET.cx + dx, ET.h + 1, ET.cz + dz, 'hedge');
  v.box(ET.cx + 1, ET.h + 1, ET.cz - 1, ET.cx + 1, ET.h + 5, ET.cz - 1, 'iron', 'post');
  v.set(ET.cx + 1, ET.h + 6, ET.cz - 1, 'red_light', 'lantern');

  /* 空中连廊：玻璃管廊，楼板边缘灯带 */
  for (let x = 8; x <= 15; x++) {
    for (const z of [5, 7]) { v.set(x, 13, z, 'cyan_light', 'slab'); v.set(x, 14, z, 'glass_blue'); v.set(x, 15, z, 'glass_blue'); }
    v.set(x, 13, 6, 'quartz'); v.set(x, 16, 5, 'quartz', 'slab'); v.set(x, 16, 6, 'quartz', 'slab'); v.set(x, 16, 7, 'quartz', 'slab');
  }

  /* 玻璃穹顶生态中庭：白色肋骨 + 底部白环 + 正门开口 */
  const DX = 11.5, DZ = 15.5, DR = 6.6;
  for (let y = 1; y <= 8; y++) for (let x = 4; x <= 19; x++) for (let z = 8; z <= 23; z++) {
    const dx = x - DX, dz = z - DZ, dy = y - 0.5, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > DR || d < DR - 1.15) continue;
    const rib = Math.abs(dx) < 0.5 || Math.abs(dz) < 0.5 || y === 1;
    v.put(x, y, z, rib ? 'quartz' : 'glass_clear');
  }
  v.clear(10, 1, 19, 13, 3, 23);
  for (const x of [9, 14]) for (let y = 1; y <= 3; y++) v.set(x, y, 20, 'quartz');
  for (let x = 9; x <= 14; x++) v.set(x, 4, 20, 'quartz', 'slab');
  for (let z = 17; z <= 23; z++) { v.set(10, 0, z, 'cyan_light', 'slab'); v.set(13, 0, z, 'cyan_light', 'slab'); }
  /* 中庭里的大树 + 地面一圈海晶灯（夜里从穹顶里透出光） */
  tree(v, R, 11, 1, 15, 4, 2.4, 'leaves_bright', 'birch_log');
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; v.set(Math.round(11.5 + Math.cos(a) * 4.2 - 0.5), 0, Math.round(15.5 + Math.sin(a) * 4.2 - 0.5), 'sea_lantern'); }

  /* 基座四角：白色树池 + 树；座椅 */
  for (const [x, z] of [[2, 17], [21, 17], [3, 21], [20, 21]]) { v.set(x, 1, z, 'quartz', 'slab'); tree(v, R, x, 2, z, 3, 1.5, 'leaves_bright', 'birch_log'); }
  for (const x of [6, 7, 16, 17]) v.set(x, 1, 21, 'quartz', 'slab');

  /* 悬浮光环（另一组，缓慢自转） */
  const ring = Vox();
  for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) {
    const d = Math.hypot(x, z);
    if (d < 5.1 || d > 6.2) continue;
    const seg = Math.floor((Math.atan2(z, x) / Math.PI + 1) * 12) % 2;
    ring.set(x, 0, z, seg ? 'cyan_light' : 'quartz', 'slab');
  }
  /* 巡航无人机（另一组，绕校园飞行） */
  const drone = Vox();
  drone.set(0, 0, 0, 'quartz'); drone.set(0, 1, 0, 'glass_blue', 'slab');
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { drone.set(dx, 0, dz, 'dark_glass', 'carpet'); }
  drone.set(0, -1, 0, 'cyan_light', 'lantern');
  return { v, anims: [
    { vox: ring, kind: 'spin', pivot: [DX, 10, DZ] },
    { vox: drone, kind: 'orbit', pivot: [11.5, 20, 12], radius: 15 },
  ] };
}

const SCHOOL_ERAS = [
  { key: 'hut', era: '草创', name: '茅草学堂', lv: 'Lv1–2 · 荒野营地 / 成长村庄', build: schoolHut,
    signs: [['schoolName', 12, 3.2, 22.5, 3.8, 1.3]],            // 院门横梁下的木牌
    desc: '原木框架、夯土墙、厚茅草双坡顶。檐下长廊就是教室，门口挂着上课钟，院里有水井、菜畦和一棵老橡树。' },
  { key: 'town', era: '小镇', name: '红砖学堂', lv: 'Lv3 · 繁华小镇', build: schoolTown,
    signs: [['schoolName1', 12, 5.5, 15.25, 3.4, 1.2]],          // 钟楼正门上方的石匾
    desc: '两层红砖校舍，石砌腰线与白框长窗，深石板瓦坡顶。中央钟楼三面钟、铜绿尖顶，矮砖墙围出前院花坛。' },
  { key: 'modern', era: '现代', name: '现代校园', lv: 'Lv4–5 · 现代都市 / 国际大都会', build: schoolModern,
    signs: [['schoolName2', 12.5, 5.2, 13.8, 4.6, 1.3]],         // 入口雨棚前沿的立牌
    desc: '四层白色框架教学楼，通高玻璃与水平遮阳板；木饰面体育馆顶上是绿化屋面。前院是篮球场、林荫步道和校门旁的旗杆。' },
  { key: 'future', era: '航空', name: '未来学院', lv: 'Lv6–7 · 航空时代 / 星际时代', build: schoolFuture,
    signs: [['schoolName3', 12, 15.0, 8.25, 5.6, 1.6]],          // 空中连廊正面的发光字牌
    desc: '双曲面白塔以空中连廊相接，玻璃穹顶罩着生态中庭，上空悬浮光环缓缓自转。塔顶停机坪停着空中出租车，无人机绕校巡航。' },
];

/* 体素建筑注册表：建筑类型 → 各时代模型（下标 = cityEra 时代序号），游戏 World._initVoxel 按它网格化 */
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.school = SCHOOL_ERAS;
