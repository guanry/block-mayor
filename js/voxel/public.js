/* 方块市长 · 公园 / 中央广场 / 市政厅四个时代的体素模型（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 公园 4×4（32×32 体素）/ 中央广场 3×3（24×24）/ 市政厅 3×3（24×24），各四个时代
 * 依赖 school.js / civic.js 里的通用构件：Vox / vrng / tree / gableX / gableZ / hipRoof / clock2 / plotN / futureBase / flagVox / droneVox
 * 坐标：x、z 0..W-1 为占地，+z 为正面（朝路），y = 0 是草地上第一层
 * ============================================================ */

/* 圆盘 / 圆环（以格子中心计距离，cx/cz 为连续坐标，W/2 即正中） */
function vxDisc(v, cx, cz, r, y, b, s, f) {
  for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++)
    for (let z = Math.floor(cz - r - 1); z <= Math.ceil(cz + r + 1); z++)
      if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 <= r * r) v.set(x, y, z, b, s, f);
}
function vxRing(v, cx, cz, r0, r1, y, b, s) {
  for (let x = Math.floor(cx - r1 - 1); x <= Math.ceil(cx + r1 + 1); x++)
    for (let z = Math.floor(cz - r1 - 1); z <= Math.ceil(cz + r1 + 1); z++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d >= r0 && d <= r1) v.set(x, y, z, b, s);
    }
}
/* 喷泉：圆池 + 中心 2×2 石柱 + 一至两层水盘 + 水柱（cx/cz 取整数 = 2×2 中心） */
function vxFountain(v, cx, cz, r, tiers, rim) {
  rim = rim || 'stone_bricks';
  vxDisc(v, cx, cz, r, -1, rim);
  vxDisc(v, cx, cz, r - 1, 0, 'water');
  vxRing(v, cx, cz, r - 1, r + 0.01, 0, rim);
  const x0 = cx - 1, z0 = cz - 1;
  v.box(x0, 0, z0, x0 + 1, 2, z0 + 1, rim);
  vxRing(v, cx, cz, 1.2, 2.5, 3, rim, 'slab');
  v.box(x0, 3, z0, x0 + 1, 3, z0 + 1, 'water');
  if (tiers >= 2) {
    v.box(x0, 3, z0, x0 + 1, 4, z0 + 1, rim);
    vxRing(v, cx, cz, 1.0, 1.9, 5, rim, 'slab');
    for (let x = x0; x <= x0 + 1; x++) for (let z = z0; z <= z0 + 1; z++) v.set(x, 5, z, 'water', 'post');
  } else for (let x = x0; x <= x0 + 1; x++) for (let z = z0; z <= z0 + 1; z++) v.set(x, 4, z, 'water', 'post');
}
function vxLamp(v, x, z, h, top) {
  v.box(x, 0, z, x, h - 1, z, 'dark_iron', 'post');
  if (top === 'lantern' || !top) v.set(x, h, z, 'lantern', 'lantern'); else v.set(x, h, z, top, 'slab');
}
function vxPlanter(v, R, x, z, rim, h, r, leaf, log) {
  v.walls(x - 1, 0, z - 1, x + 1, 0, z + 1, rim, 'slab');
  tree(v, R, x, 0, z, h, r, leaf, log);
}
/* 集市摊位：四根立柱 + 条纹布篷 + 前台面 */
function vxStall(v, x0, z0, w, d, cols) {
  const x1 = x0 + w - 1, z1 = z0 + d - 1;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) v.box(x, 0, z, x, 2, z, 'spruce_fence', 'post');
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) v.set(x, 3, z, cols[(x - x0) % cols.length], 'slab');
  for (let x = x0 + 1; x <= x1 - 1; x++) v.set(x, 1, z1, 'spruce_planks', 'slab');
  v.set(x0 + 1, 0, z0, 'barrel');
}
/* 旗杆 + 旗（返回动画项）：杆从 y0 起高 h，旗面 3×2 朝 dir 方向展开 */
function vxFlag(v, x, z, y0, h, cols, dir, pole) {
  v.box(x, y0, z, x, y0 + h - 1, z, pole || 'iron', 'post');
  v.set(x, y0 + h, z, 'gold', 'post');
  const cells = [];
  for (let k = 1; k <= 3; k++) for (const [y, row] of [[y0 + h - 2, 0], [y0 + h - 1, 1]]) cells.push([x + (dir || 1) * k, y, z, cols[(row * 3 + k - 1) % cols.length]]);
  return { vox: flagVox(cells), kind: 'flag', pivot: [x + 0.5, 0, z + 0.5] };
}
const vxHaloVox = (r0, r1, a, b) => {
  const g = Vox();
  for (let x = -Math.ceil(r1); x <= Math.ceil(r1); x++) for (let z = -Math.ceil(r1); z <= Math.ceil(r1); z++) {
    const d = Math.hypot(x, z);
    if (d < r0 || d > r1) continue;
    g.set(x, 0, z, Math.floor((Math.atan2(z, x) / Math.PI + 1) * 12) % 2 ? a : b, 'slab');
  }
  return g;
};
const vxRoadFront = (v, W, kind) => {
  for (let x = 0; x < W; x++) {
    if (kind === 'modern') { v.set(x, -1, W, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, W + 2, 'road_line'); }
    else if (kind === 'future') { v.set(x, -1, W, 'quartz'); if (x % 3 === 0) v.set(x, -1, W + 2, 'cyan_light'); }
  }
};
function vxScatterFlowers(v, R, W, n) {
  for (let k = 0, tries = 0; k < n && tries < n * 20; tries++) {
    const x = 1 + Math.floor(R() * (W - 2)), z = 1 + Math.floor(R() * (W - 2));
    const g = v.get(x, -1, z);
    if (!g || g.b !== 'grass' || v.get(x, 0, z)) continue;
    v.set(x, 0, z, R() < 0.5 ? 'flower_red' : 'flower_yellow', 'flower'); k++;
  }
}

/* ============================================================
 * 公园 · 草创 · 村头林地
 * ============================================================ */
function parkHut() {
  const W = 32, v = Vox(), R = vrng(811);
  plotN(v, W, 'path');
  for (let z = 18; z < W; z++) for (const x of [15, 16]) v.set(x, -1, z, 'path');
  for (let x = 5; x <= 26; x++) for (const z of [18, 19]) v.set(x, -1, z, 'path');
  /* 荷塘：芦苇、睡莲 */
  const pond = (x, z, d) => ((x + 0.5 - 10) / (5.5 + d)) ** 2 + ((z + 0.5 - 10) / (4.5 + d)) ** 2 <= 1;
  for (let x = 2; x <= 18; x++) for (let z = 3; z <= 17; z++) {
    if (pond(x, z, 0)) { v.set(x, -1, z, 'water'); v.set(x, -2, z, 'dirt'); if (R() < 0.09) v.set(x, 0, z, 'lily_pad', 'carpet'); }
    else if (pond(x, z, 1.2) && R() < 0.4) v.set(x, 0, z, 'reed', 'crop');
  }
  for (const x of [7, 9, 11, 13]) v.set(x, -1, 10, 'cobble', 'slabT');            // 踏步石
  /* 茅草凉亭：木地台、四根原木柱、四坡茅草顶、石桌 */
  v.box(21, 0, 7, 26, 0, 12, 'spruce_planks', 'slab');
  for (const [x, z] of [[21, 7], [26, 7], [21, 12], [26, 12]]) v.box(x, 0, z, x, 3, z, 'oak_log');
  hipRoof(v, 20, 27, 6, 13, 4, 'hay');
  v.box(23, 0, 9, 24, 0, 10, 'cobble', 'post'); v.box(23, 1, 9, 24, 1, 10, 'cobble', 'slab');
  v.set(23, 3, 9, 'lantern', 'lantern');
  /* 老橡树 + 圆石环凳 */
  vxRing(v, 24.5, 24.5, 2.0, 3.0, 0, 'cobble', 'slab');
  tree(v, R, 24, 0, 24, 7, 4);
  /* 其他树、野樱、草垛、柴堆、石凳 */
  tree(v, R, 5, 0, 26, 5, 2.4);
  tree(v, R, 27, 0, 3, 5, 2.4);
  tree(v, R, 3, 0, 3, 4, 2.0);
  tree(v, R, 14, 0, 3, 4, 2.0, 'cherry_leaves');
  tree(v, R, 9, 0, 25, 4, 2.0, 'cherry_leaves');
  v.box(28, 0, 14, 29, 0, 15, 'hay'); v.set(28, 1, 14, 'hay');
  for (let x = 18; x <= 20; x++) { v.set(x, 0, 3, 'log_x'); if (x < 20) v.set(x, 1, 3, 'log_x'); }
  for (const x of [11, 12, 20, 21]) v.set(x, 0, 21, 'cobble', 'slab');
  /* 前缘竹木栅栏 + 门柱灯笼 */
  for (let x = 0; x < W; x++) if (x < 13 || x > 18) v.set(x, 0, W - 1, 'oak_fence', 'fence');
  for (const x of [13, 18]) { v.box(x, 0, W - 1, x, 1, W - 1, 'oak_log'); v.set(x, 2, W - 1, 'lantern', 'lantern'); }
  vxScatterFlowers(v, R, W, 26);
  return { v, anims: [] };
}

/* ============================================================
 * 公园 · 小镇 · 街心公园
 * ============================================================ */
function parkTown() {
  const W = 32, v = Vox(), R = vrng(822), C = 16;
  plotN(v, W, 'cobble');
  for (let k = 0; k < W; k++) for (const j of [15, 16]) { v.set(j, -1, k, 'paving'); v.set(k, -1, j, 'paving'); }
  vxDisc(v, C, C, 7, -1, 'stone_bricks');
  vxRing(v, C, C, 6, 7, -1, 'paving');
  vxFountain(v, C, C, 4, 2);
  /* 四块草坪：绿篱镶边 + 花境 */
  for (let k = 2; k <= 29; k++) {
    if (k >= 14 && k <= 17) continue;
    for (const j of [14, 17]) for (const [x, z] of [[j, k], [k, j]]) if (Math.hypot(x + 0.5 - C, z + 0.5 - C) > 7.8) v.put(x, 0, z, 'hedge');
    if (k % 2) for (const j of [13, 18]) for (const [x, z] of [[j, k], [k, j]]) if (Math.hypot(x + 0.5 - C, z + 0.5 - C) > 7.8) v.put(x, 0, z, k % 4 === 1 ? 'flower_red' : 'flower_yellow', 'flower');
  }
  /* 长椅（面向喷泉）、路灯 */
  for (const [x, z] of [[10, 10], [11, 10], [20, 10], [21, 10], [10, 21], [11, 21], [20, 21], [21, 21]]) v.set(x, 0, z, 'spruce_planks', 'slab');
  for (const [x, z] of [[9, 9], [22, 9], [9, 22], [22, 22]]) vxLamp(v, x, z, 3);
  /* 后右象限：红顶凉亭 */
  v.box(21, 0, 3, 27, 0, 9, 'stone_bricks', 'slab');
  for (const [x, z] of [[21, 3], [24, 3], [27, 3], [21, 9], [24, 9], [27, 9], [21, 6], [27, 6]]) v.box(x, 0, z, x, 3, z, 'birch_log');
  hipRoof(v, 20, 28, 2, 10, 4, 'roof_red');
  v.set(24, 3, 6, 'lantern', 'lantern');
  /* 树 */
  tree(v, R, 5, 0, 5, 5, 2.6);
  tree(v, R, 4, 0, 11, 4, 1.8);
  tree(v, R, 10, 0, 4, 4, 1.8);
  tree(v, R, 26, 0, 26, 5, 2.6);
  tree(v, R, 27, 0, 20, 4, 1.8);
  tree(v, R, 21, 0, 27, 4, 1.8);
  tree(v, R, 5, 0, 26, 5, 2.4, 'cherry_leaves');
  tree(v, R, 10, 0, 27, 4, 1.8, 'cherry_leaves');
  tree(v, R, 28, 0, 12, 4, 1.8);
  /* 外围矮石墙，四个入口立柱灯 */
  for (let k = 0; k < W; k++) {
    if (k >= 14 && k <= 17) continue;
    for (const [x, z] of [[k, 0], [k, W - 1], [0, k], [W - 1, k]]) { v.set(x, 0, z, 'stone_bricks'); v.set(x, 1, z, 'stone_bricks', 'slab'); }
  }
  for (const k of [13, 18]) for (const [x, z] of [[k, 0], [k, W - 1], [0, k], [W - 1, k]]) { v.box(x, 0, z, x, 2, z, 'stone_bricks'); v.set(x, 3, z, 'lantern', 'lantern'); }
  return { v, anims: [] };
}

/* ============================================================
 * 公园 · 现代 · 城市公园
 * ============================================================ */
function parkModern() {
  const W = 32, v = Vox(), R = vrng(833);
  plotN(v, W, 'asphalt', 'gravel');
  vxRoadFront(v, W, 'modern');
  /* S 形步道 + 前门广场 */
  const px = z => 16 + Math.sin(z * 0.21) * 5;
  for (let z = 0; z < W; z++) for (let x = Math.round(px(z) - 1); x <= Math.round(px(z) + 1); x++) v.set(x, -1, z, 'paving');
  for (let z = 29; z < W; z++) for (let x = 13; x <= 18; x++) v.set(x, -1, z, 'paving');
  /* 镜面水池 + 喷泉水柱 */
  for (let x = 3; x <= 12; x++) for (let z = 3; z <= 10; z++) {
    if (x === 3 || x === 12 || z === 3 || z === 10) v.set(x, 0, z, 'white_concrete', 'slab');
    else { v.set(x, -1, z, 'water'); v.set(x, -2, z, 'light_gray_concrete'); }
  }
  for (const x of [5, 7, 8, 10]) for (const z of [6, 7]) v.set(x, 0, z, 'water', 'post');
  /* 白色亭廊：细钢柱托一片薄屋面，下面两条长椅 */
  for (let x = 20; x <= 28; x++) for (let z = 3; z <= 9; z++) { v.set(x, -1, z, 'paving'); v.set(x, 4, z, 'white_concrete', 'slab'); }
  for (const [x, z] of [[20, 3], [24, 3], [28, 3], [20, 9], [24, 9], [28, 9]]) v.box(x, 0, z, x, 3, z, 'iron', 'post');
  v.box(21, 0, 6, 23, 0, 6, 'birch_planks', 'slab'); v.box(25, 0, 6, 27, 0, 6, 'birch_planks', 'slab');
  for (let x = 20; x <= 28; x += 2) v.set(x, 5, 3, 'hedge', 'slab');
  /* 儿童乐园：沙地、滑梯塔、秋千、跷跷板 */
  for (let x = 19; x <= 28; x++) for (let z = 19; z <= 28; z++) v.set(x, -1, z, 'sand');
  v.box(21, 0, 21, 22, 2, 22, 'blue_concrete');
  v.box(21, 3, 21, 22, 3, 22, 'red_concrete', 'slab');
  v.set(23, 2, 21, 'yellow_concrete', 'slab'); v.set(24, 1, 21, 'yellow_concrete', 'slabT'); v.set(24, 1, 21, 'yellow_concrete', 'slab'); v.set(25, 0, 21, 'yellow_concrete', 'slab');
  for (let y = 0; y <= 2; y++) v.set(20, y, 22, 'iron', 'post');
  for (const z of [24, 27]) v.box(26, 0, z, 26, 3, z, 'iron', 'post');
  v.box(26, 4, 24, 26, 4, 27, 'iron', 'slab');
  v.set(26, 1, 25, 'wool_orange', 'slab'); v.set(26, 1, 26, 'wool_yellow', 'slab');
  v.box(21, 0, 26, 23, 0, 26, 'red_concrete', 'slab'); v.set(22, 0, 26, 'yellow_concrete', 'post');
  /* 动态雕塑（转动）底座 */
  v.box(14, 0, 24, 14, 3, 24, 'iron', 'post');
  v.set(14, 0, 24, 'white_concrete', 'slab');
  /* 白色树池 + 树、路灯 */
  for (const [x, z] of [[6, 15], [6, 21], [5, 27], [26, 14], [15, 12], [28, 17]]) vxPlanter(v, R, x, z, 'white_concrete', 4, 1.8, 'leaves_bright', 'birch_log');
  for (const [x, z] of [[18, 16], [13, 4], [10, 28], [17, 26]]) vxLamp(v, x, z, 3, 'sea_lantern');
  for (let x = 0; x < W; x++) if (x < 13 || x > 18) v.set(x, 0, W - 1, 'white_concrete', 'slab');
  vxScatterFlowers(v, R, W, 18);
  const sc = Vox();
  for (let k = -2; k <= 2; k++) { sc.set(k, 0, 0, 'quartz', 'slab'); sc.set(0, 0, k, 'blue_concrete', 'slab'); }
  for (const k of [-2, 2]) { sc.set(k, 1, 0, 'quartz', 'slab'); sc.set(0, 1, k, 'blue_concrete', 'slab'); }
  return { v, anims: [{ vox: sc, kind: 'spin', pivot: [14.5, 4, 24.5], speed: 0.8, bob: 0 }] };
}

/* ============================================================
 * 公园 · 航空 · 生态穹顶公园
 * ============================================================ */
function parkFuture() {
  const W = 32, v = Vox(), R = vrng(844);
  plotN(v, W, 'asphalt_dark', 'gravel');
  vxRoadFront(v, W, 'future');
  const DX = 16, DZ = 14.5, DR = 12;
  vxRing(v, DX, DZ, DR + 0.2, DR + 1.6, -1, 'quartz');
  vxRing(v, DX, DZ, DR + 1.6, DR + 2.1, -1, 'cyan_light');
  for (let z = 26; z < W; z++) { for (let x = 14; x <= 17; x++) v.set(x, -1, z, 'quartz'); v.set(13, -1, z, 'cyan_light'); v.set(18, -1, z, 'cyan_light'); }
  /* 穹顶内：小瀑布、池塘、环形步道、森林 */
  v.box(18, 0, 6, 22, 3, 9, 'stone'); v.box(19, 4, 7, 21, 5, 9, 'stone');
  for (const [x, z] of [[19, 7], [21, 8], [20, 9], [18, 6]]) v.put(x, R() < 0.5 ? 6 : 4, z, 'leaves_bright');
  for (let y = 0; y <= 5; y++) v.set(20, y, 10, 'water');
  vxDisc(v, 20.5, 12.5, 2.2, -1, 'water');
  vxDisc(v, 10.5, 12.5, 2.6, -1, 'water');
  for (const [x, z] of [[9, 12], [11, 13]]) v.set(x, 0, z, 'lily_pad', 'carpet');
  vxRing(v, DX, DZ, 4.4, 5.4, -1, 'quartz');
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; const x = Math.floor(DX + Math.cos(a) * 6.3), z = Math.floor(DZ + Math.sin(a) * 6.3); if (!v.get(x, 0, z)) { v.set(x, 0, z, 'quartz', 'post'); v.set(x, 1, z, 'sea_lantern', 'slab'); } }
  tree(v, R, 15, 0, 14, 7, 3.4, 'leaves_bright', 'birch_log');
  tree(v, R, 10, 0, 19, 5, 2.2, 'leaves_bright', 'birch_log');
  tree(v, R, 12, 0, 7, 5, 2.2, 'cherry_leaves', 'birch_log');
  tree(v, R, 22, 0, 18, 5, 2.2, 'leaves_bright', 'birch_log');
  tree(v, R, 7, 0, 14, 4, 1.8, 'cherry_leaves', 'birch_log');
  /* 玻璃穹顶：石英经纬肋 */
  for (let y = 0; y <= DR; y++) for (let x = 2; x <= 30; x++) for (let z = 1; z <= 28; z++) {
    const d = Math.hypot(x + 0.5 - DX, y + 0.5, z + 0.5 - DZ);
    if (d > DR || d < DR - 1.15) continue;
    const rib = Math.abs(x + 0.5 - DX) < 0.6 || Math.abs(z + 0.5 - DZ) < 0.6 || y === 0 || y === 5;
    v.set(x, y, z, rib ? 'quartz' : 'glass_clear');
  }
  /* 正门：拱口 + 石英门框 */
  v.clear(14, 0, 22, 17, 3, 28);
  v.box(13, 0, 25, 13, 3, 25, 'quartz'); v.box(18, 0, 25, 18, 3, 25, 'quartz'); v.box(13, 4, 25, 18, 4, 25, 'quartz');
  for (let x = 14; x <= 17; x++) v.set(x, 4, 26, 'cyan_light', 'slab');
  /* 穹顶外四角：白桦树池 */
  for (const [x, z] of [[3, 3], [28, 3], [3, 28], [28, 28]]) { v.set(x, 0, z, 'quartz', 'slab'); tree(v, R, x, 1, z, 3, 1.5, 'leaves_bright', 'birch_log'); }
  return { v, anims: [
    { vox: vxHaloVox(6.0, 7.2, 'cyan_light', 'quartz'), kind: 'spin', pivot: [DX, 14, DZ], speed: 0.22, bob: 0.35 },
    { vox: droneVox('quartz', 'cyan_light'), kind: 'orbit', pivot: [16, 16, 15], radius: 16 },
  ] };
}

/* ============================================================
 * 广场 · 草创 · 村口晒谷场（广场 Lv3 才解锁，城市降级后才会看到）
 * ============================================================ */
function plazaHut() {
  const W = 24, v = Vox(), R = vrng(911);
  plotN(v, W, 'path');
  vxDisc(v, 12, 12, 10.5, -1, 'path');
  for (const [x0, z0] of [[3, 4], [16, 4], [4, 13]]) for (let x = x0; x <= x0 + 3; x++) for (let z = z0; z <= z0 + 2; z++) v.set(x, 0, z, 'hay', 'carpet');
  vxRing(v, 12.5, 11.5, 1.6, 2.6, 0, 'cobble', 'slab');
  tree(v, R, 12, 0, 11, 6, 3.4);
  vxStall(v, 3, 17, 4, 3, ['wool_red', 'wool_white']);
  vxStall(v, 17, 17, 4, 3, ['wool_yellow', 'wool_white']);
  v.walls(18, 0, 10, 20, 0, 12, 'cobble'); v.set(19, 0, 11, 'water');
  for (const [x, z] of [[18, 10], [20, 10], [18, 12], [20, 12]]) v.box(x, 1, z, x, 2, z, 'spruce_fence', 'post');
  v.box(18, 3, 10, 20, 3, 12, 'spruce_planks', 'slab');
  v.set(2, 0, 9, 'barrel'); v.set(3, 0, 9, 'barrel'); v.set(2, 1, 9, 'barrel');
  v.box(20, 0, 3, 21, 0, 4, 'hay'); v.set(20, 1, 3, 'hay');
  for (const x of [9, 14]) { v.box(x, 0, 22, x, 1, 22, 'oak_log'); v.set(x, 2, 22, 'lantern', 'lantern'); }
  tree(v, R, 2, 0, 2, 4, 1.8);
  tree(v, R, 21, 0, 21, 4, 1.8, 'cherry_leaves');
  vxScatterFlowers(v, R, W, 10);
  return { v, anims: [] };
}

/* ============================================================
 * 广场 · 小镇 · 喷泉广场
 * ============================================================ */
function plazaTown() {
  const W = 24, v = Vox(), R = vrng(922);
  plotN(v, W, 'cobble');
  for (let x = 1; x <= 22; x++) for (let z = 1; z <= 22; z++) v.set(x, -1, z, ((x >> 1) + (z >> 1)) % 2 ? 'paving' : 'stone_bricks');
  vxRing(v, 12, 12, 5, 6.2, -1, 'stone_bricks');
  vxFountain(v, 12, 12, 5, 2);
  for (const [x, z] of [[5, 5], [18, 5], [5, 18], [18, 18]]) vxLamp(v, x, z, 3);
  for (let k = 10; k <= 13; k++) { v.set(k, 0, 4, 'spruce_planks', 'slab'); v.set(3, 0, k, 'spruce_planks', 'slab'); v.set(20, 0, k, 'spruce_planks', 'slab'); }
  for (const [x, z] of [[2, 2], [21, 2], [2, 21], [21, 21]]) vxPlanter(v, R, x, z, 'stone_bricks', 4, 1.7);
  for (let k = 0; k < W; k++) { v.put(k, 0, 0, 'hedge'); v.put(0, 0, k, 'hedge'); v.put(W - 1, 0, k, 'hedge'); if (k < 8 || k > 15) v.put(k, 0, W - 1, 'hedge'); }
  for (let x = 5; x <= 18; x++) if (x < 10 || x > 13) v.set(x, 0, 2, x % 2 ? 'flower_red' : 'flower_yellow', 'flower');
  /* 后方钟柱 */
  v.box(11, 0, 1, 12, 4, 1, 'stone_bricks');
  clock2(v, 'pz', 11, 5, 1);
  v.box(11, 7, 1, 12, 7, 1, 'stone_bricks', 'slab');
  v.set(11, 8, 1, 'lantern', 'lantern'); v.set(12, 8, 1, 'lantern', 'lantern');
  return { v, anims: [] };
}

/* ============================================================
 * 广场 · 现代 · 市民广场
 * ============================================================ */
function plazaModern() {
  const W = 24, v = Vox(), R = vrng(933);
  plotN(v, W, 'asphalt', 'gravel');
  vxRoadFront(v, W, 'modern');
  for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) v.set(x, -1, z, (x % 4 === 0 || z % 4 === 0) ? 'paving' : 'light_gray_concrete');
  /* 镜面水池 + 水柱阵 */
  for (let x = 6; x <= 17; x++) for (let z = 9; z <= 15; z++) {
    if (x === 6 || x === 17 || z === 9 || z === 15) v.set(x, 0, z, 'white_concrete', 'slab');
    else { v.set(x, -1, z, 'water'); v.set(x, -2, z, 'light_gray_concrete'); }
  }
  for (const x of [8, 10, 13, 15]) for (const z of [11, 13]) v.set(x, 0, z, 'water', 'post');
  /* "城市之环"：后方白色大圆环雕塑 */
  for (let x = 3; x <= 20; x++) for (let y = 0; y <= 8; y++) {
    const d = Math.hypot(x + 0.5 - 12, y - 1);
    if (d >= 5.2 && d <= 6.4) for (const z of [4, 5]) v.set(x, y, z, 'quartz');
  }
  /* 两侧树阵、长椅、路灯 */
  for (const z of [9, 13, 17]) for (const x of [2, 21]) vxPlanter(v, R, x, z, 'white_concrete', 4, 1.6, 'leaves_bright', 'birch_log');
  for (const x of [7, 8, 9, 14, 15, 16]) v.set(x, 0, 18, 'white_concrete', 'slab');
  for (const [x, z] of [[4, 21], [19, 21], [4, 6], [19, 6]]) vxLamp(v, x, z, 3, 'sea_lantern');
  /* 后排三面旗 */
  const anims = [vxFlag(v, 5, 1, 0, 9, ['wool_red'], 1), vxFlag(v, 11, 1, 0, 10, ['wool_red'], 1), vxFlag(v, 17, 1, 0, 9, ['wool_red'], 1)];
  return { v, anims };
}

/* ============================================================
 * 广场 · 航空 · 全息广场
 * ============================================================ */
function plazaFuture() {
  const W = 24, v = Vox(), R = vrng(944);
  plotN(v, W, 'asphalt_dark', 'gravel');
  vxRoadFront(v, W, 'future');
  for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) v.set(x, -1, z, (x + z) % 6 === 0 ? 'paving' : 'quartz');
  for (const [r0, r1] of [[3.6, 4.2], [7.0, 7.6], [10.4, 11.0]]) vxRing(v, 12, 12, r0, r1, -1, 'cyan_light');
  /* 全息投影台 */
  vxDisc(v, 12, 12, 2.7, 0, 'quartz');
  vxDisc(v, 12, 12, 2.1, 1, 'quartz', 'slab');
  vxRing(v, 12, 12, 2.1, 2.7, 1, 'cyan_light', 'slab');
  /* 四根光柱、长椅、树 */
  for (const [x, z] of [[4, 4], [19, 4], [4, 19], [19, 19]]) { v.box(x, 0, z, x, 5, z, 'quartz'); v.set(x, 6, z, 'cyan_light'); }
  for (const [x, z] of [[6, 6], [7, 6], [16, 6], [17, 6], [6, 17], [7, 17], [16, 17], [17, 17]]) v.set(x, 0, z, 'quartz', 'slab');
  for (const [x, z] of [[2, 12], [21, 12], [12, 2]]) { v.set(x, 0, z, 'quartz', 'slab'); tree(v, R, x, 1, z, 3, 1.4, 'leaves_bright', 'birch_log'); }
  /* 全息地球（自转）+ 悬浮光环（反向）+ 无人机 */
  const globe = Vox();
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) {
    const d = Math.hypot(x, y, z);
    if (d < 1.8 || d > 2.8) continue;
    globe.set(x, y, z, y === 0 ? 'cyan_light' : (Math.abs(x) <= 0 || Math.abs(z) <= 0) ? 'cyan_light' : 'glass_clear');
  }
  return { v, anims: [
    { vox: globe, kind: 'spin', pivot: [12, 6, 12], speed: 0.5, bob: 0.3 },
    { vox: vxHaloVox(4.2, 5.2, 'cyan_light', 'quartz'), kind: 'spin', pivot: [12, 11, 12], speed: -0.3, bob: 0.25 },
    { vox: droneVox('quartz', 'cyan_light'), kind: 'orbit', pivot: [12, 13, 12], radius: 10 },
  ] };
}

/* ============================================================
 * 市政厅 · 草创 · 议事堂
 * ============================================================ */
function hallHut() {
  const W = 24, v = Vox(), R = vrng(1011);
  plotN(v, W, 'path');
  for (let x = 6; x <= 17; x++) for (let z = 17; z < W; z++) v.set(x, -1, z, 'path');
  const X0 = 3, X1 = 20, Z0 = 4, Z1 = 13;
  v.box(X0, 0, Z0, X1, 0, Z1, 'cobble');
  v.box(X0 + 1, 0, Z0 + 1, X1 - 1, 0, Z1 - 1, 'spruce_planks');
  /* 井干式原木墙 */
  for (let y = 1; y <= 4; y++) {
    for (let x = X0; x <= X1; x++) { v.set(x, y, Z0, 'log_x'); v.set(x, y, Z1, 'log_x'); }
    for (let z = Z0 + 1; z < Z1; z++) { v.set(X0, y, z, 'log_z'); v.set(X1, y, z, 'log_z'); }
    for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) v.set(x, y, z, 'oak_log');
  }
  for (const x of [11, 12]) { v.set(x, 1, Z1, 'door_b'); v.set(x, 2, Z1, 'door_t'); }
  for (const xa of [5, 8, 14, 17]) for (const z of [Z0, Z1]) for (let x = xa; x <= xa + 1; x++) for (const y of [2, 3]) v.set(x, y, z, 'spruce_fence', 'pane', 0);
  for (const x of [X0, X1]) for (const z of [7, 10]) for (const y of [2, 3]) v.set(x, y, z, 'spruce_fence', 'pane', 1);
  /* 屋内：长桌 + 长凳 + 篝火盆 */
  v.box(8, 1, 8, 15, 1, 9, 'spruce_planks', 'slab');
  for (const z of [7, 10]) v.box(8, 1, z, 15, 1, z, 'oak_planks', 'slab');
  /* 茅草双坡大屋顶 + 原木屋脊 */
  gableX(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 5, 'hay', 'spruce_planks', X0, X1);
  for (let x = X0 - 1; x <= X1 + 1; x++) for (const z of [8, 9]) v.set(x, 11, z, 'log_x', 'slab');
  /* 前廊：木地台、立柱、横梁（挂招牌）、茅草平檐、石阶 */
  for (let x = X0; x <= X1; x++) for (let z = 14; z <= 16; z++) v.set(x, 0, z, 'spruce_planks', 'slab');
  for (const x of [3, 7, 16, 20]) v.box(x, 0, 16, x, 3, 16, 'oak_log');
  for (let x = 3; x <= 20; x++) v.set(x, 4, 16, 'log_x');
  for (let x = 2; x <= 21; x++) for (let z = 14; z <= 17; z++) v.set(x, 5, z, 'hay', 'slab');
  for (let x = 10; x <= 13; x++) v.set(x, 0, 17, 'cobble', 'stair', 0);
  for (const x of [5, 18]) v.set(x, 3, 16, 'lantern', 'lantern');
  /* 前院：旗杆、公告栏、篝火、树、侧栅栏 */
  const anims = [vxFlag(v, 4, 20, 0, 9, ['wool_red'], 1, 'oak_log')];
  for (const x of [18, 20]) v.box(x, 0, 20, x, 1, 20, 'spruce_fence', 'post');
  v.box(18, 2, 20, 20, 3, 20, 'chalkboard'); v.box(18, 4, 20, 20, 4, 20, 'spruce_planks', 'slab');
  vxRing(v, 12.5, 20.5, 0.8, 1.6, 0, 'cobble', 'slab'); v.set(12, 0, 20, 'orange_light', 'slab');
  tree(v, R, 21, 0, 2, 5, 1.8);
  tree(v, R, 2, 0, 2, 4, 1.6);
  for (let z = 15; z < W; z++) { v.put(0, 0, z, 'oak_fence', 'fence'); v.put(W - 1, 0, z, 'oak_fence', 'fence'); }
  vxScatterFlowers(v, R, W, 10);
  return { v, anims };
}

/* ============================================================
 * 市政厅 · 小镇 · 市政厅（石柱门廊 + 钟楼铜顶）
 * ============================================================ */
function hallTown() {
  const W = 24, v = Vox(), R = vrng(1022);
  plotN(v, W, 'cobble');
  const X0 = 2, X1 = 21, Z0 = 3, Z1 = 12;
  v.box(X0, 0, Z0, X1, 0, Z1, 'stone_bricks');
  v.walls(X0, 1, Z0, X1, 4, Z1, 'stone_bricks');
  v.walls(X0, 5, Z0, X1, 9, Z1, 'white_plaster');
  v.walls(X0, 5, Z0, X1, 5, Z1, 'stone_bricks');
  for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) for (let y = 5; y <= 9; y += 2) v.set(x, y, z, 'stone_bricks');
  for (const xa of [4, 17]) for (const z of [Z0, Z1]) for (let x = xa; x <= xa + 1; x++) { for (const y of [2, 3]) v.set(x, y, z, 'glass_framed'); for (const y of [6, 7, 8]) v.set(x, y, z, 'glass_framed'); }
  for (const xa of [7, 14]) for (let x = xa; x <= xa + 1; x++) { for (const y of [6, 7, 8]) { v.set(x, y, Z0, 'glass_framed'); v.set(x, y, Z1, 'glass_framed'); } for (const y of [2, 3]) v.set(x, y, Z0, 'glass_framed'); }
  for (const x of [X0, X1]) for (const z of [6, 9]) { for (const y of [2, 3]) v.set(x, y, z, 'glass_framed'); for (const y of [6, 7, 8]) v.set(x, y, z, 'glass_framed'); }
  for (const x of [11, 12]) { v.set(x, 1, Z1, 'glass_door'); v.set(x, 2, Z1, 'glass_door'); v.set(x, 3, Z1, 'glass_framed'); }
  /* 主屋顶：深板岩四坡 */
  for (let x = X0 - 1; x <= X1 + 1; x++) { v.set(x, 10, Z0 - 1, 'stone_bricks', 'slab'); v.set(x, 10, Z1 + 1, 'stone_bricks', 'slab'); }
  hipRoof(v, X0 - 1, X1 + 1, Z0 - 1, Z1 + 1, 10, 'slate');
  /* 石柱门廊：四根石英柱、额枋（挂招牌）、三角山花、台阶 */
  v.box(7, 0, 13, 16, 0, 16, 'stone_bricks');
  for (const x of [7, 10, 13, 16]) v.box(x, 1, 16, x, 7, 16, 'quartz_pillar');
  v.box(7, 8, 13, 16, 8, 16, 'stone_bricks');
  gableZ(v, 13, 17, 6, 17, 9, 'slate', 'white_plaster', 16, 16);
  for (let x = 7; x <= 16; x++) v.set(x, 0, 17, 'stone_bricks', 'stair', 0);
  /* 中央钟楼：红砖、三面钟、钟亭、铜绿四坡顶、金顶旗 */
  const TX0 = 9, TX1 = 14, TZ0 = 5, TZ1 = 10;
  v.walls(TX0, 10, TZ0, TX1, 19, TZ1, 'bricks');
  for (const y of [10, 14, 19]) v.walls(TX0, y, TZ0, TX1, y, TZ1, 'stone_bricks');
  for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) v.box(x, 10, z, x, 19, z, 'stone_bricks');
  clock2(v, 'pz', 11, 16, TZ1);
  clock2(v, 'px', TX1, 16, 8);
  clock2(v, 'nx', TX0, 16, 7);
  for (const [x, z] of [[TX0, TZ0], [TX1, TZ0], [TX0, TZ1], [TX1, TZ1]]) v.box(x, 20, z, x, 21, z, 'quartz_pillar');
  v.set(11, 21, 7, 'bell', 'bell');
  v.box(TX0 - 1, 22, TZ0 - 1, TX1 + 1, 22, TZ1 + 1, 'stone_bricks', 'slab');
  v.box(TX0, 22, TZ0, TX1, 22, TZ1, 'stone_bricks');
  const top = hipRoof(v, TX0, TX1, TZ0, TZ1, 23, 'copper');
  const anims = [vxFlag(v, 11, 7, top + 1, 5, ['wool_red'], 1)];
  /* 前院：甬道、花坛绿篱、路灯、树 */
  for (let z = 18; z < W; z++) for (let x = 9; x <= 14; x++) v.set(x, -1, z, 'paving');
  for (const xa of [2, 16]) for (let x = xa; x <= xa + 5; x++) { v.set(x, 0, 19, 'hedge'); v.set(x, 0, 21, 'hedge'); v.set(x, 0, 20, x % 2 ? 'flower_red' : 'flower_yellow', 'flower'); }
  for (const x of [8, 15]) vxLamp(v, x, 20, 3);
  tree(v, R, 2, 0, 15, 4, 1.7);
  tree(v, R, 21, 0, 15, 4, 1.7);
  return { v, anims };
}

/* ============================================================
 * 市政厅 · 现代 · 市政大楼
 * ============================================================ */
function hallModern() {
  const W = 24, v = Vox(), R = vrng(1033);
  plotN(v, W, 'asphalt', 'gravel');
  vxRoadFront(v, W, 'modern');
  for (let x = 0; x < W; x++) for (let z = 15; z < W; z++) v.set(x, -1, z, (x + z) % 4 === 0 ? 'paving' : 'light_gray_concrete');
  /* 主楼：幕墙 + 白色楼板与竖鳍 */
  const X0 = 2, X1 = 21, Z0 = 3, Z1 = 11;
  v.box(X0, 0, Z0, X1, 0, Z1, 'light_gray_concrete');
  v.walls(X0, 1, Z0, X1, 14, Z1, 'glass_curtain');
  for (const y of [4, 8, 12]) v.walls(X0, y, Z0, X1, y, Z1, 'white_concrete');
  v.box(X0, 15, Z0, X1, 15, Z1, 'white_concrete');
  for (const x of [2, 5, 8, 11, 12, 15, 18, 21]) for (const z of [Z0, Z1]) v.box(x, 1, z, x, 14, z, 'white_concrete');
  for (const z of [3, 7, 11]) for (const x of [X0, X1]) v.box(x, 1, z, x, 14, z, 'white_concrete');
  for (let x = 10; x <= 13; x++) for (let y = 1; y <= 3; y++) v.set(x, y, Z1, 'glass_door');
  /* 中央高层：蓝玻璃 + 白色腰带，屋顶旗 */
  const CX0 = 8, CX1 = 15, CZ0 = 4, CZ1 = 10;
  for (let y = 16; y <= 23; y++) v.walls(CX0, y, CZ0, CX1, y, CZ1, (y - 16) % 4 === 3 ? 'white_concrete' : 'glass_blue');
  for (const [x, z] of [[CX0, CZ0], [CX1, CZ0], [CX0, CZ1], [CX1, CZ1]]) v.box(x, 16, z, x, 23, z, 'white_concrete');
  v.box(CX0, 24, CZ0, CX1, 24, CZ1, 'white_concrete');
  const anims = [vxFlag(v, 11, 7, 25, 5, ['wool_red'], 1)];
  /* 柱廊 + 雨棚（挂招牌）+ 宽台阶 */
  v.box(X0, 0, 12, X1, 0, 14, 'light_gray_concrete');
  for (const x of [3, 5, 7, 9, 14, 16, 18, 20]) v.box(x, 1, 13, x, 8, 13, 'white_concrete');
  v.box(X0, 9, 12, X1, 9, 14, 'white_concrete', 'slab');
  for (let x = X0; x <= X1; x++) v.set(x, 0, 15, 'light_gray_concrete', 'stair', 0);
  /* 前广场：水景、三面旗、树池、路灯 */
  for (let x = 8; x <= 15; x++) for (let z = 17; z <= 19; z++) {
    if (x === 8 || x === 15 || z === 17 || z === 19) v.set(x, 0, z, 'white_concrete', 'slab');
    else { v.set(x, -1, z, 'water'); v.set(x, -2, z, 'light_gray_concrete'); if (x % 2) v.set(x, 0, z, 'water', 'post'); }
  }
  for (const x of [6, 11, 16]) { v.set(x, 0, 21, 'white_concrete', 'slab'); anims.push(vxFlag(v, x, 21, 1, 8, ['wool_red'], 1)); }
  for (const [x, z] of [[2, 18], [21, 18]]) vxPlanter(v, R, x, z, 'white_concrete', 4, 1.6, 'leaves_bright', 'birch_log');
  for (const [x, z] of [[4, 22], [20, 22]]) vxLamp(v, x, z, 3, 'sea_lantern');
  return { v, anims };
}

/* ============================================================
 * 市政厅 · 航空 · 市政中心
 * ============================================================ */
function hallFuture() {
  const W = 24, v = Vox(), R = vrng(1044);
  plotN(v, W, 'asphalt_dark', 'gravel');
  vxRoadFront(v, W, 'future');
  futureBase(v, W, 'cyan_light');
  const inE = (x, z, cx, cz, rx, rz) => ((x + 0.5 - cx) / rx) ** 2 + ((z + 0.5 - cz) / rz) ** 2 <= 1;
  /* 椭圆裙座：蓝玻璃 + 石英楼板 */
  for (let y = 1; y <= 6; y++) for (let x = 1; x <= 22; x++) for (let z = 2; z <= 16; z++) {
    if (!inE(x, z, 12, 9, 9.5, 5.2)) continue;
    const shell = !inE(x, z, 12, 9, 8.5, 4.2);
    if (y === 6 || y === 3) v.set(x, y, z, 'quartz');
    else if (shell) v.set(x, y, z, 'glass_blue');
  }
  /* 正门：门洞 + 石英门框 + 台阶 + 地面灯带 */
  v.clear(10, 1, 12, 13, 2, 15);
  for (const x of [9, 14]) v.box(x, 1, 13, x, 2, 13, 'quartz');
  for (let x = 9; x <= 14; x++) v.set(x, 3, 13, 'quartz');
  for (let x = 9; x <= 14; x++) v.set(x, 1, 14, 'quartz', 'slab');
  for (let z = 15; z <= 22; z++) { v.set(10, 1, z, 'cyan_light', 'carpet'); v.set(13, 1, z, 'cyan_light', 'carpet'); }
  /* 收分椭圆白塔 + 尖顶 */
  const T = { cx: 12, cz: 8, rx: 3.8, rz: 3.2, y0: 7, y1: 30 };
  for (let y = T.y0; y <= T.y1; y++) {
    const s = 1 - Math.max(0, y - 24) * 0.1, rx = T.rx * s, rz = T.rz * s;
    for (let x = 6; x <= 18; x++) for (let z = 3; z <= 13; z++) {
      if (!inE(x, z, T.cx, T.cz, rx, rz)) continue;
      const shell = !inE(x, z, T.cx, T.cz, rx - 1, rz - 1);
      if (y === T.y1 || y % 4 === 0) { v.set(x, y, z, 'quartz'); continue; }
      if (!shell) continue;
      const fin = (x + z) % 3 === 0;
      v.set(x, y, z, y === T.y1 - 1 ? 'cyan_light' : fin ? 'quartz_pillar' : 'glass_blue');
    }
  }
  v.box(11, T.y1 + 1, 7, 11, T.y1 + 4, 7, 'iron', 'post');
  v.set(11, T.y1 + 5, 7, 'red_light', 'lantern');
  /* 前广场：光柱、树 */
  for (const [x, z] of [[3, 18], [20, 18]]) { v.box(x, 1, z, x, 5, z, 'quartz'); v.set(x, 6, z, 'cyan_light'); }
  for (const [x, z] of [[3, 4], [20, 4]]) { v.set(x, 1, z, 'quartz', 'slab'); tree(v, R, x, 2, z, 3, 1.4, 'leaves_bright', 'birch_log'); }
  return { v, anims: [
    { vox: vxHaloVox(5.0, 6.0, 'cyan_light', 'quartz'), kind: 'spin', pivot: [12, 16, 8.5], speed: 0.25, bob: 0.3 },
    { vox: vxHaloVox(4.0, 4.9, 'quartz', 'cyan_light'), kind: 'spin', pivot: [12, 24, 8.5], speed: -0.35, bob: 0.25 },
    { vox: droneVox('quartz', 'cyan_light'), kind: 'orbit', pivot: [12, 20, 12], radius: 12 },
  ] };
}

const PARK_ERAS = [
  { key: 'hut', era: '草创', name: '村头林地', build: parkHut, desc: '野草地上一条土路通向荷塘，塘里有睡莲和踏步石，岸边长着芦苇。茅草凉亭里摆着石桌，老橡树下围着一圈石凳，前缘是竹木栅栏。' },
  { key: 'town', era: '小镇', name: '街心公园', build: parkTown, desc: '十字甬道通向中央的两层石砌喷泉，四块草坪镶着绿篱和花境。后侧有座红顶凉亭，长椅和铁艺路灯围着喷泉，外圈矮石墙开四个入口。' },
  { key: 'modern', era: '现代', name: '城市公园', build: parkModern, desc: 'S 形步道穿过草坪，镜面水池里一排喷泉水柱。细钢柱托起白色亭廊，儿童乐园有滑梯、秋千和跷跷板，入口旁的动态雕塑缓缓转动。' },
  { key: 'future', era: '航空', name: '生态穹顶公园', build: parkFuture, desc: '玻璃穹顶罩着一片小森林：瀑布从岩石上落进池塘，环形步道亮着海晶灯。穹顶上空光环自转，无人机绕园巡航。' },
];
const PLAZA_ERAS = [
  { key: 'hut', era: '草创', name: '村口晒谷场', build: plazaHut, desc: '夯土场上摊着干草，老树下一圈石凳，两侧是条纹布篷的集市摊位，旁边有水井、木桶和草垛。（广场 Lv3 才解锁，城市降级后才会出现）' },
  { key: 'town', era: '小镇', name: '喷泉广场', build: plazaTown, desc: '石砖与浅色铺装拼成棋盘格，中央两层喷泉，四盏铁艺灯与长椅围成一圈。四角石砌树池，后方立着一根钟柱。' },
  { key: 'modern', era: '现代', name: '市民广场', build: plazaModern, desc: '方格铺装的开阔广场，中间是带水柱阵的镜面水池，后方立着白色的"城市之环"雕塑和三面红旗，两侧是白桦树阵。' },
  { key: 'future', era: '航空', name: '全息广场', build: plazaFuture, desc: '石英地面嵌着三圈青色灯环，中央投影台上全息地球缓缓自转，上方光环反向旋转，四根光柱守着四角，无人机绕场飞行。' },
];
const HALL_ERAS = [
  { key: 'hut', era: '草创', name: '议事堂', build: hallHut, signs: [['hallName', 12, 4.5, 17.25, 4.4, 1.2]],
    desc: '井干式原木长屋，厚茅草大屋顶。前廊横梁上挂着"市政厅"木牌，院里有旗杆、公告栏和篝火，屋里一张长桌供村民议事。' },
  { key: 'town', era: '小镇', name: '市政厅', build: hallTown, signs: [['hallName', 12, 8.5, 17.25, 6, 1.3]],
    desc: '石砌底层、白灰二层、深板岩四坡顶。四根石英柱撑起三角山花门廊，中央钟楼三面有钟，铜绿尖顶上飘着红旗。' },
  { key: 'modern', era: '现代', name: '市政大楼', build: hallModern, signs: [['hallName', 12, 9.6, 15.25, 6, 1.3]],
    desc: '四层幕墙主楼托起蓝玻璃高层，白色柱廊与雨棚下是宽台阶。前广场有水景和三面红旗，楼顶也有一面。' },
  { key: 'future', era: '航空', name: '市政中心', build: hallFuture, signs: [['hallName3', 12, 4.5, 14.25, 6, 1.3]],
    desc: '椭圆蓝玻璃裙座上升起收分白塔，两道悬浮光环一正一反绕塔旋转，塔尖亮着航空障碍灯。灯带坡道直通正门，无人机绕楼巡航。' },
];
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.park = PARK_ERAS;
VOXEL_MODELS.plaza = PLAZA_ERAS;
VOXEL_MODELS.hall = HALL_ERAS;
