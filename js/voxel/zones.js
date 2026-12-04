/* 方块市长 · 住宅 / 商业 / 工业 L1–L4 分区楼房（每级 4 个变体）+ 废墟（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 分区楼房：住宅（house）/ 商业（shop）/ 工业（factory）× L1–L4 × 4 个变体（1×1 = 8×8 体素）
 * 依赖前面几个模型文件里的通用构件：Vox / vrng / plotN / gableX / gableZ / hipRoof / vxDisc / vxRing
 * 坐标：x、z 0..7 为占地，+z 为正面（朝路），y = 0 是地面上第一层；楼层 3 体素高（1 地板 + 2 窗）
 * 高度区间（体素，8 = 1 格）互不重叠，保证升级后一眼看出变高：
 *   住宅 L1 7–8 · L2 10–12 · L3 17–22 · L4 30–34    商业 L1 6–7 · L2 12–13 · L3 20–23 · L4 34–38（观光塔 43 仍是全城最高）
 *   工业 L1 6–7 · L2 10–11 · L3 13–15 · L4 17–20
 * 游戏按 b.variant % 4 选变体；每个（类型, 等级, 变体）网格化一次，全城共用
 * ============================================================ */

function zPlot(v, road, ground) {
  plotN(v, 8, road, road === 'path' ? 'dirt' : 'gravel');
  if (ground) for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) v.set(x, -1, z, ground);
}
/* 一栋楼的 n 层（每层 3 体素：k=0 楼板 / 腰线，k=1,2 窗）。
   o.style：punch 在 1/4 列开窗 · pair 中间两列 · ribbon 除角柱外整排 · curtain 连角柱一起是玻璃。
   楼内实心填"室内"方块（透过玻璃看到的是房间色块）：被墙和玻璃挡住的面都不用画，比空心楼板省一半三角面 */
function zTower(v, x0, z0, x1, z1, y0, n, o) {
  for (let f = 0; f < n; f++) for (let k = 0; k < 3; k++) {
    const y = y0 + f * 3 + k;
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const edgeX = x === x0 || x === x1, edgeZ = z === z0 || z === z1;
      if (!edgeX && !edgeZ) { v.set(x, y, z, k === 0 ? 'interior_floor' : 'interior'); continue; }
      const corner = edgeX && edgeZ;
      let b;
      if (k === 0) b = o.slab || o.wall;
      else if (corner) b = o.style === 'curtain' ? o.glass : (o.corner || o.wall);
      else {
        const along = edgeZ ? x - x0 : z - z0, len = edgeZ ? x1 - x0 : z1 - z0;
        const win = o.style === 'ribbon' || o.style === 'curtain' ? true
          : o.style === 'pair' ? (along === (len >> 1) || along === (len >> 1) + 1)
          : (along === 1 || along === len - 1);
        b = win ? o.glass : o.wall;
      }
      v.set(x, y, z, b);
    }
  }
  return y0 + n * 3;
}
/* 正面阳台：每 step 层一处，楼板（slabT，顶面与楼层平齐）+ 栏杆（玻璃 / 栏杆 / 铁） */
function zBalconies(v, xa, xb, z, y0, n, step, floorB, rail) {
  for (let f = 1; f < n; f += step) {
    const y = y0 + f * 3;
    for (let x = xa; x <= xb; x++) {
      v.set(x, y - 1, z, floorB, 'slabT');
      if (rail === 'glass') v.set(x, y, z, 'glass_clear', 'pane', 0);
      else if (rail === 'iron') v.set(x, y, z, 'iron', 'pane', 0);
      else v.set(x, y, z, rail, 'fence');
    }
  }
}
function zDoor(v, x, z, kind) {
  if (kind === 'glass') for (const xx of [x, x + 1]) { v.set(xx, 0, z, 'glass_door'); v.set(xx, 1, z, 'glass_door'); }
  else { v.set(x, 0, z, 'door_b'); v.set(x, 1, z, 'door_t'); }
}
/* 屋顶小品：机房 + 天线 + 航空灯 / 水箱 / 空调 */
function zRoofTop(v, top, kind, x, z, light) {
  if (kind === 'lift') { v.box(x, top, z, x + 1, top + 1, z + 1, 'light_gray_concrete'); v.box(x + 1, top + 2, z + 1, x + 1, top + 4, z + 1, 'iron', 'post'); v.set(x + 1, top + 5, z + 1, light || 'red_light', 'lantern'); }
  else if (kind === 'liftS') v.box(x, top, z, x + 1, top + 1, z + 1, 'light_gray_concrete');
  else if (kind === 'tank') { for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) v.set(x + a, top, z + b, 'iron', 'post'); v.box(x, top + 1, z, x + 1, top + 2, z + 1, 'barrel'); v.box(x, top + 3, z, x + 1, top + 3, z + 1, 'spruce_planks', 'slab'); }
  else if (kind === 'ac') { v.set(x, top, z, 'iron'); v.set(x + 1, top, z, 'iron', 'slab'); }
}
const zPick = (arr, vi) => arr[((vi % arr.length) + arr.length) % arr.length];

/* ============================================================
 * 住宅 L1 · 小屋
 * ============================================================ */
function houseL1(vi) {
  const P = zPick([
    { wall: 'oak_planks', post: 'oak_log', roof: 'roof_red', hip: false, fence: 'oak_fence' },
    { wall: 'white_plaster', post: 'oak_log', roof: 'roof_blue', hip: false, fence: 'oak_fence' },
    { wall: 'bricks', post: 'stone_bricks', roof: 'slate', hip: false, fence: 'hedge' },
    { wall: 'birch_planks', post: 'birch_log', roof: 'roof_green', hip: true, fence: 'oak_fence' },
  ], vi);
  const v = Vox(), R = vrng(2100 + vi);
  zPlot(v, 'path');
  for (const x of [3, 4]) for (const z of [6, 7]) v.set(x, -1, z, 'path');
  v.box(1, -1, 1, 6, -1, 5, 'cobble');
  v.walls(1, 0, 1, 6, 2, 5, P.wall);
  v.box(2, 0, 2, 5, 2, 4, 'interior');
  for (const [x, z] of [[1, 1], [6, 1], [1, 5], [6, 5]]) v.box(x, 0, z, x, 2, z, P.post);
  zDoor(v, 3, 5);
  for (const [x, z] of [[2, 5], [5, 5], [3, 1], [4, 1], [1, 3], [6, 3]]) v.set(x, 1, z, 'glass_framed');
  if (P.hip) hipRoof(v, 0, 7, 0, 6, 3, P.roof);
  else gableX(v, 0, 7, 0, 6, 3, P.roof, P.wall, 1, 6);
  v.box(5, 3, 2, 5, 6, 2, 'bricks');
  v.set(3, 0, 6, 'cobble', 'slab');
  v.set(2, 2, 6, 'lantern', 'lantern');
  for (const x of [0, 1, 6, 7]) v.set(x, 0, 7, P.fence, P.fence === 'hedge' ? 'full' : 'fence');
  v.set(7, 0, 6, 'iron', 'post'); v.set(7, 1, 6, 'red_concrete', 'slab');
  for (const [x, z] of [[0, 6], [1, 6], [5, 6], [6, 6], [0, 2], [7, 3]]) if (R() < 0.75) v.put(x, 0, z, R() < 0.5 ? 'flower_red' : 'flower_yellow', 'flower');
  v.put(0, 0, 0, 'hedge'); v.put(7, 0, 0, 'hedge');
  return { v, anims: [] };
}

/* ============================================================
 * 住宅 L2 · 公寓
 * ============================================================ */
function houseL2(vi) {
  const v = Vox(), R = vrng(2200 + vi);
  zPlot(v, 'cobble');
  for (let x = 0; x < 8; x++) v.set(x, -1, 7, 'paving');
  if (vi % 4 === 3) {
    /* 联排小楼：左红砖石板顶、右白墙红瓦顶，各自三层、各自的门 */
    for (const [x0, wall, roof, door, win] of [[0, 'bricks', 'slate', 1, 2], [4, 'white_plaster', 'roof_red', 6, 5]]) {
      const x1 = x0 + 3;
      for (let f = 0; f < 3; f++) {
        const y = f * 3;
        v.walls(x0, y, 1, x1, y + 2, 6, wall);
        v.walls(x0, y, 1, x1, y, 6, f ? 'stone_bricks' : wall);
        v.box(x0 + 1, y, 2, x1 - 1, y + 2, 5, 'interior');
        for (const yy of [y + 1, y + 2]) { v.set(win, yy, 6, 'glass_framed'); v.set(win, yy, 1, 'glass_framed'); if (f) v.set(door, yy, 6, 'glass_framed'); }
      }
      zDoor(v, door, 6);
      v.set(door, 0, 7, 'stone_bricks', 'slab');
      gableZ(v, 0, 7, x0, x1, 9, roof, wall, 1, 6);
      v.set(win, 2, 7, 'lantern', 'lantern');
    }
    v.box(3, 9, 3, 3, 12, 3, 'bricks');
    return { v, anims: [] };
  }
  const P = zPick([
    { wall: 'bricks', trim: 'stone_bricks', bal: 'stone_bricks', rail: 'spruce_fence', roof: 'flat', n: 3 },
    { wall: 'white_plaster', trim: 'oak_planks', bal: 'oak_planks', rail: 'oak_fence', roof: 'roof_red', n: 2 },
    { wall: 'terracotta_cream', trim: 'blue_concrete', bal: 'blue_concrete', rail: 'glass', roof: 'garden', n: 3 },
  ], vi);
  const X0 = 1, X1 = 6, Z0 = 1, Z1 = 6;
  for (let f = 0; f < P.n; f++) {
    const y = f * 3;
    v.walls(X0, y, Z0, X1, y + 2, Z1, P.wall);
    v.walls(X0, y, Z0, X1, y, Z1, f ? P.trim : P.wall);
    v.box(X0 + 1, y, Z0 + 1, X1 - 1, y + 2, Z1 - 1, 'interior');
    for (const yy of [y + 1, y + 2]) {
      for (const x of [2, 5]) { v.set(x, yy, Z1, 'glass_framed'); v.set(x, yy, Z0, 'glass_framed'); }
      for (const z of [3, 4]) { v.set(X0, yy, z, 'glass_framed'); v.set(X1, yy, z, 'glass_framed'); }
    }
  }
  zDoor(v, 3, Z1, 'glass'); v.set(3, 2, Z1, 'glass_framed'); v.set(4, 2, Z1, 'glass_framed');
  zBalconies(v, 2, 5, 7, 0, P.n, 1, P.bal, P.rail);
  const top = P.n * 3;
  if (P.roof === 'roof_red') {
    gableX(v, 0, 7, 0, 7, top, 'roof_red', P.wall, X0, X1);
    for (const z of [3, 4]) { v.set(X0, top + 1, z, 'glass_framed'); v.set(X1, top + 1, z, 'glass_framed'); }
    v.box(5, top, 2, 5, top + 4, 2, 'bricks');
  } else {
    v.box(X0, top, Z0, X1, top, Z1, P.trim, 'slab');
    if (P.roof === 'garden') {
      v.box(X0 + 1, top, Z0 + 1, X1 - 1, top, Z1 - 1, 'grass');
      for (const [x, z] of [[2, 2], [5, 2], [2, 5]]) v.set(x, top + 1, z, 'hedge');
      for (const [x, z] of [[4, 4], [5, 5]]) v.set(x, top + 1, z, 'iron', 'post');
      v.box(4, top + 2, 4, 5, top + 2, 5, 'oak_planks', 'slab');
    } else { zRoofTop(v, top + 1, 'tank', 2, 2); v.box(5, top + 1, 2, 5, top + 2, 2, 'bricks'); }
  }
  for (const x of [0, 7]) { v.put(x, 0, 7, 'hedge'); if (R() < 0.6) v.put(x, 0, 6, 'flower_red', 'flower'); }
  return { v, anims: [] };
}

/* ============================================================
 * 住宅 L3 · 高层住宅
 * ============================================================ */
function houseL3(vi) {
  const P = zPick([
    { n: 6, wall: 'white_concrete', glass: 'glass_framed', style: 'ribbon', slab: 'white_concrete', bal: 'white_concrete', rail: 'glass', step: 1, roof: 'lift' },
    { n: 5, wall: 'bricks', glass: 'glass_framed', style: 'punch', slab: 'stone_bricks', corner: 'stone_bricks', roof: 'tank' },
    { n: 6, wall: 'terracotta', glass: 'glass_framed', style: 'pair', slab: 'terracotta_cream', bal: 'terracotta_cream', rail: 'iron', step: 2, roof: 'garden' },
    { n: 7, wall: 'white_concrete', glass: 'glass_curtain', style: 'curtain', slab: 'white_concrete', roof: 'crown' },
  ], vi);
  const v = Vox(), R = vrng(2300 + vi);
  zPlot(v, 'asphalt', 'paving');
  const top = zTower(v, 1, 1, 6, 6, 0, P.n, P);
  zDoor(v, 3, 6, 'glass');
  v.box(2, 2, 7, 5, 2, 7, P.slab, 'slab');
  if (P.bal) zBalconies(v, 2, 5, 7, 0, P.n, P.step, P.bal, P.rail);
  v.box(1, top, 1, 6, top, 6, P.slab, 'slab');
  if (P.roof === 'lift') { zRoofTop(v, top + 1, 'liftS', 2, 2); zRoofTop(v, top + 1, 'ac', 4, 4); }
  else if (P.roof === 'tank') { zRoofTop(v, top + 1, 'tank', 3, 3); v.walls(1, top, 1, 6, top, 6, 'stone_bricks'); }
  else if (P.roof === 'garden') {
    v.box(2, top, 2, 5, top, 5, 'grass');
    for (const [x, z] of [[2, 2], [5, 2], [2, 5], [5, 5]]) v.set(x, top + 1, z, 'hedge');
    for (const [x, z] of [[3, 3], [4, 3]]) v.set(x, top + 1, z, 'oak_fence', 'post');
    v.box(3, top + 2, 3, 4, top + 2, 4, 'terracotta_cream', 'slab');
  } else { v.walls(1, top, 1, 6, top + 1, 6, 'white_concrete'); v.box(2, top + 1, 2, 5, top + 1, 5, 'light_gray_concrete', 'slab'); zRoofTop(v, top + 2, 'ac', 3, 3); }
  for (const [x, z] of [[0, 7], [7, 7]]) { v.set(x, 0, z, 'white_concrete', 'slab'); v.put(x, 1, z, 'hedge'); }
  if (R() < 0.5) { v.set(0, 0, 3, 'iron', 'post'); v.set(0, 1, 3, 'sea_lantern', 'slab'); }
  return { v, anims: [] };
}

/* ============================================================
 * 住宅 L4 · 摩天住宅（裙楼 + 两段退台塔楼 + 屋顶花园 + 航空灯）
 * ============================================================ */
function houseL4(vi) {
  const P = zPick([
    { pod: 'quartz', wall: 'quartz', glass: 'glass_blue', slab: 'quartz', style: 'ribbon', n1: 5, n2: 2, crown: 'cyan_light' },
    { pod: 'stone_bricks', wall: 'bricks', glass: 'glass_framed', slab: 'stone_bricks', corner: 'stone_bricks', style: 'punch', n1: 5, n2: 3, crown: 'gold' },
    { pod: 'white_concrete', wall: 'white_plaster', glass: 'glass_green', slab: 'white_concrete', style: 'ribbon', n1: 6, n2: 2, crown: 'green_light' },
    { pod: 'light_gray_concrete', wall: 'gray_concrete', glass: 'glass_curtain', slab: 'light_gray_concrete', style: 'curtain', n1: 4, n2: 3, crown: 'orange_light' },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'paving');
  /* 裙楼（一层沿街，整排玻璃）+ 屋顶花园 */
  zTower(v, 0, 0, 7, 7, 0, 1, { wall: P.pod, glass: 'glass_framed', style: 'ribbon', slab: P.pod });
  zDoor(v, 3, 7, 'glass');
  v.box(0, 3, 0, 7, 3, 7, P.pod);
  for (const [x, z] of [[0, 0], [7, 0], [0, 7], [7, 7]]) v.set(x, 4, z, 'hedge');
  for (let x = 1; x <= 6; x++) { v.set(x, 3, 7, 'grass'); v.set(x, 3, 0, 'grass'); }
  /* 下段塔楼 → 退台（草坪 + 绿篱）→ 上段塔楼 */
  const t1 = zTower(v, 1, 1, 6, 6, 4, P.n1, P);
  v.box(1, t1, 1, 6, t1, 6, P.slab);
  for (let x = 1; x <= 6; x++) for (const z of [1, 6]) v.set(x, t1, z, 'grass');
  for (let z = 2; z <= 5; z++) for (const x of [1, 6]) v.set(x, t1, z, 'grass');
  for (const [x, z] of [[1, 1], [6, 1], [1, 6], [6, 6]]) v.set(x, t1 + 1, z, 'hedge');
  const t2 = zTower(v, 2, 2, 5, 5, t1 + 1, P.n2, P);
  /* 皇冠檐（夜里亮）+ 机房 + 天线 + 航空灯 */
  v.walls(2, t2, 2, 5, t2, 5, P.crown, 'slab');
  v.box(3, t2, 3, 4, t2 + 1, 4, P.slab);
  v.box(3, t2 + 2, 3, 3, t2 + 4, 3, 'iron', 'post');
  v.set(3, t2 + 5, 3, 'red_light', 'lantern');
  return { v, anims: [] };
}

/* ============================================================
 * 商业 L1 · 小商铺（雨棚 + 橱窗 + 招牌灯箱）
 * ============================================================ */
function shopL1(vi) {
  const P = zPick([
    { wall: 'terracotta_cream', awning: 'awning_red', sign: 'orange_light', kind: 'bakery' },
    { wall: 'oak_planks', awning: 'awning_green', sign: 'green_light', kind: 'cafe' },
    { wall: 'bricks', awning: 'awning_blue', sign: 'yellow_light', kind: 'grocery' },
    { wall: 'white_plaster', awning: 'awning_yellow', sign: 'pink_light', kind: 'boutique' },
  ], vi);
  const v = Vox(), R = vrng(2500 + vi);
  zPlot(v, 'cobble', 'paving');
  v.walls(1, 0, 1, 6, 3, 5, P.wall);
  v.box(2, -1, 2, 5, -1, 4, 'oak_planks');
  for (const x of [1, 2, 5, 6]) for (const y of [0, 1]) v.set(x, y, 5, 'glass_framed');
  zDoor(v, 3, 5, 'glass');
  for (const x of [3, 4]) v.set(x, 2, 5, 'glass_framed');
  /* 店内货架（透过橱窗看得到） */
  for (const x of [2, 5]) v.set(x, 0, 3, 'bookshelf');
  /* 条纹雨棚：靠墙高、外沿低 */
  for (let x = 1; x <= 6; x++) { v.set(x, 2, 6, P.awning, 'slabT'); v.set(x, 2, 7, P.awning, 'slab'); }
  /* 门头灯箱 + 屋面 */
  v.box(2, 3, 5, 5, 3, 5, P.sign);
  v.box(1, 4, 1, 6, 4, 5, 'stone_bricks', 'slab');
  zRoofTop(v, 5, 'ac', 2, 2);
  /* 门前小品 */
  if (P.kind === 'bakery') { v.set(0, 0, 6, 'barrel'); v.set(0, 0, 7, 'barrel'); v.set(0, 1, 6, 'wheat', 'crop'); }
  if (P.kind === 'cafe') for (const x of [0, 7]) { v.set(x, 0, 7, 'iron', 'post'); v.set(x, 1, 7, 'spruce_planks', 'slab'); v.set(x, 0, 6, 'oak_planks', 'slab'); }
  if (P.kind === 'grocery') for (const [x, c] of [[0, 'wool_red'], [7, 'wool_orange']]) { v.set(x, 0, 6, 'crate'); v.set(x, 1, 6, c, 'slab'); v.set(x, 0, 7, 'crate'); v.set(x, 1, 7, 'wool_green', 'slab'); }
  if (P.kind === 'boutique') { v.set(0, 0, 7, 'hedge'); v.set(7, 0, 7, 'hedge'); v.set(7, 0, 6, 'white_concrete', 'post'); v.set(7, 1, 6, 'pink_light', 'slab'); }
  v.put(0, 0, 3, 'crate'); if (R() < 0.6) v.put(0, 1, 3, 'crate', 'slab');
  return { v, anims: [] };
}

/* ============================================================
 * 商业 L2 · 商场（沿街整排玻璃 + 彩色立面 + 屋顶 LED 广告牌）
 * ============================================================ */
function shopL2(vi) {
  const P = zPick([
    { wall: 'white_concrete', band: 'blue_concrete', canopy: 'white_concrete', glass: 'glass_curtain' },
    { wall: 'terracotta_cream', band: 'red_concrete', canopy: 'red_concrete', glass: 'glass_framed' },
    { wall: 'light_gray_concrete', band: 'orange_concrete', canopy: 'orange_concrete', glass: 'glass_curtain' },
    { wall: 'cyan_concrete', band: 'white_concrete', canopy: 'yellow_concrete', glass: 'glass_blue' },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'paving');
  zTower(v, 0, 0, 7, 6, 0, 1, { wall: P.wall, glass: P.glass, style: 'curtain', slab: P.wall });
  zTower(v, 0, 0, 7, 6, 3, 2, { wall: P.wall, glass: P.glass, style: 'pair', slab: P.band });
  for (let x = 1; x <= 6; x++) v.set(x, 5, 6, P.glass);
  zDoor(v, 3, 6, 'glass');
  for (let x = 0; x <= 7; x++) v.set(x, 3, 7, P.canopy, 'slab');
  v.box(0, 9, 0, 7, 9, 6, P.band, 'slab');
  /* 屋顶广告牌：铁腿 + LED 屏（面朝街） */
  for (const x of [1, 6]) v.box(x, 9, 2, x, 9, 2, 'iron', 'post');
  v.box(1, 10, 2, 6, 11, 2, 'led_screen');
  v.box(1, 12, 2, 6, 12, 2, 'dark_iron', 'slab');
  zRoofTop(v, 10, 'ac', 1, 4); zRoofTop(v, 10, 'ac', 5, 4);
  return { v, anims: [] };
}

/* ============================================================
 * 商业 L3 · 写字楼（通高玻璃大堂 + 幕墙塔身 + 顶部灯带）
 * ============================================================ */
function shopL3(vi) {
  const P = zPick([
    { glass: 'glass_blue', slab: 'white_concrete', corner: 'white_concrete', n: 6, top: 'cyan_light' },
    { glass: 'glass_green', slab: 'quartz', corner: 'quartz', n: 6, top: 'green_light' },
    { glass: 'dark_glass_lit', slab: 'gray_concrete', corner: 'gold', n: 6, top: 'yellow_light' },
    { glass: 'glass_curtain', slab: 'blue_concrete', corner: 'light_gray_concrete', n: 7, top: 'blue_light' },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'paving');
  /* 大堂两层通高 */
  for (let y = 0; y <= 4; y++) for (let x = 1; x <= 6; x++) for (let z = 1; z <= 6; z++) {
    const edge = x === 1 || x === 6 || z === 1 || z === 6, corner = (x === 1 || x === 6) && (z === 1 || z === 6);
    if (edge) v.set(x, y, z, corner ? P.corner : y === 4 ? P.slab : P.glass);
  }
  v.box(2, 0, 2, 5, 0, 5, 'quartz');
  zDoor(v, 3, 6, 'glass');
  v.box(2, 4, 7, 5, 4, 7, P.slab, 'slab');
  const top = zTower(v, 1, 1, 6, 6, 5, P.n - 1, { wall: P.slab, glass: P.glass, style: 'ribbon', slab: P.slab, corner: P.corner });
  v.box(1, top, 1, 6, top, 6, P.slab);
  v.walls(1, top + 1, 1, 6, top + 1, 6, P.top, 'slab');
  zRoofTop(v, top + 1, 'liftS', 3, 3);
  return { v, anims: [] };
}

/* ============================================================
 * 商业 L4 · 摩天商厦（商场裙楼 + LED 大屏 + 两段收分玻璃塔 + 竖向霓虹鳍 + 尖顶）
 * ============================================================ */
function shopL4(vi) {
  const P = zPick([
    { glass: 'glass_blue', slab: 'white_concrete', neon: 'pink_light', n1: 5, n2: 3 },
    { glass: 'glass_curtain', slab: 'light_gray_concrete', neon: 'cyan_light', n1: 5, n2: 3 },
    { glass: 'dark_glass_lit', slab: 'gray_concrete', neon: 'yellow_light', n1: 4, n2: 3 },
    { glass: 'glass_green', slab: 'quartz', neon: 'purple_light', n1: 4, n2: 4 },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'paving');
  /* 裙楼两层：沿街大屏 + 玻璃门 */
  zTower(v, 0, 0, 7, 7, 0, 2, { wall: P.slab, glass: 'glass_curtain', style: 'ribbon', slab: P.slab });
  v.box(1, 3, 7, 6, 5, 7, 'led_screen');
  zDoor(v, 3, 7, 'glass');
  v.box(0, 6, 0, 7, 6, 7, P.slab);
  /* 下段塔身 + 正面两道霓虹鳍 */
  const t1 = zTower(v, 1, 1, 6, 6, 7, P.n1, { wall: P.slab, glass: P.glass, style: 'curtain', slab: P.slab });
  for (let y = 7; y < t1; y++) { v.set(1, y, 7, P.neon, 'post'); v.set(6, y, 7, P.neon, 'post'); }
  v.box(1, t1, 1, 6, t1, 6, P.slab);
  /* 上段塔身 + 皇冠 + 尖顶 */
  const t2 = zTower(v, 2, 2, 5, 5, t1 + 1, P.n2, { wall: P.slab, glass: P.glass, style: 'curtain', slab: P.slab });
  v.box(2, t2, 2, 5, t2, 5, P.slab);
  v.walls(2, t2 + 1, 2, 5, t2 + 1, 5, P.neon, 'slab');
  v.box(3, t2 + 1, 3, 4, t2 + 2, 4, P.slab);
  v.box(3, t2 + 3, 3, 3, t2 + 6, 3, 'iron', 'post');
  v.set(3, t2 + 7, 3, 'red_light', 'lantern');
  return { v, anims: [] };
}

/* ============================================================
 * 工业 L1 · 小作坊（锯齿屋顶 + 天窗 + 卷帘门 + 铁皮烟囱）
 * ============================================================ */
function factoryL1(vi) {
  const P = zPick([
    { wall: 'corrugated', roof: 'corrugated', door: 'garage_door', yard: 'crates' },
    { wall: 'corrugated_blue', roof: 'corrugated', door: 'garage_door', yard: 'forklift' },
    { wall: 'bricks', roof: 'slate', door: 'door', yard: 'barrels' },
    { wall: 'spruce_planks', roof: 'spruce_planks', door: 'open', yard: 'logs' },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'gravel');
  v.walls(0, 0, 0, 7, 2, 4, P.wall);
  v.box(1, 0, 1, 6, 2, 3, 'interior');
  if (P.door === 'garage_door') for (let x = 2; x <= 4; x++) for (const y of [0, 1]) v.set(x, y, 4, 'garage_door');
  else if (P.door === 'door') { zDoor(v, 3, 4); for (const x of [1, 6]) v.set(x, 1, 4, 'glass_framed'); }
  else v.clear(2, 0, 4, 4, 1, 4);
  for (const x of [1, 6]) v.set(x, 1, 0, 'glass_framed');
  /* 锯齿屋顶：竖直面是朝北的天窗，坡面朝南 */
  for (const z0 of [0, 2]) for (let x = 0; x <= 7; x++) { v.set(x, 3, z0, 'glass_clear'); v.set(x, 3, z0 + 1, P.roof, 'stair', 0); }
  for (let x = 0; x <= 7; x++) v.set(x, 3, 4, P.roof, 'slab');
  /* 烟囱 */
  v.box(7, 0, 6, 7, 6, 6, 'iron', 'post'); v.set(7, 7, 6, 'dark_iron', 'slab');
  /* 院子 */
  if (P.yard === 'crates') { v.set(0, 0, 6, 'crate'); v.set(1, 0, 6, 'crate'); v.set(0, 1, 6, 'crate'); v.set(0, 0, 7, 'crate', 'slab'); }
  if (P.yard === 'forklift') { v.set(1, 0, 6, 'yellow_concrete'); v.set(1, 1, 6, 'dark_glass', 'slab'); v.set(1, 0, 7, 'iron', 'pane', 0); v.set(5, 0, 6, 'crate'); }
  if (P.yard === 'barrels') for (const [x, z] of [[0, 6], [1, 6], [0, 7], [5, 7]]) v.set(x, 0, z, 'barrel');
  if (P.yard === 'logs') { for (let x = 0; x <= 2; x++) { v.set(x, 0, 6, 'log_x'); if (x < 2) v.set(x, 1, 6, 'log_x'); } v.set(5, 0, 7, 'crate'); }
  for (let x = 2; x <= 5; x++) v.set(x, -1, 7, 'hazard');
  return { v, anims: [] };
}

/* ============================================================
 * 工业 L2 · 工厂（拱顶仓库 + 双筒仓 + 输送带）
 * ============================================================ */
function factoryL2(vi) {
  const P = zPick([
    { wall: 'corrugated', roof: 'light_gray_concrete', silo: 'terracotta_cream', cap: 'iron' },
    { wall: 'corrugated_blue', roof: 'white_concrete', silo: 'white_concrete', cap: 'blue_concrete' },
    { wall: 'rust', roof: 'corrugated', silo: 'light_gray_concrete', cap: 'rust' },
    { wall: 'bricks', roof: 'slate', silo: 'copper', cap: 'iron' },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'gravel');
  /* 仓库：五格宽，拱顶逐级收分 */
  v.walls(0, 0, 0, 4, 4, 6, P.wall);
  v.box(1, 0, 1, 3, 4, 5, 'interior');
  for (let x = 1; x <= 3; x++) for (let y = 0; y <= 2; y++) v.set(x, y, 6, 'garage_door');
  for (const z of [2, 4]) for (const x of [0, 4]) v.set(x, 3, z, 'glass_framed');
  for (let z = 0; z <= 6; z++) { v.set(0, 5, z, P.roof, 'stair', 1); v.set(4, 5, z, P.roof, 'stair', 3); v.box(1, 5, z, 3, 5, z, P.roof); v.set(1, 6, z, P.roof, 'stair', 1); v.set(3, 6, z, P.roof, 'stair', 3); v.set(2, 6, z, P.roof, 'slab'); }
  for (let x = 1; x <= 3; x++) v.set(x, 3, 7, 'yellow_concrete', 'slab');
  /* 两座筒仓 */
  for (const z0 of [0, 3]) {
    for (let y = 0; y <= 8; y++) for (const x of [5, 6]) for (const z of [z0, z0 + 1]) v.set(x, y, z, y === 4 ? P.cap : P.silo);
    for (const x of [5, 6]) for (const z of [z0, z0 + 1]) v.set(x, 9, z, P.cap, 'slab');
  }
  v.box(7, 0, 1, 7, 9, 1, 'iron', 'post');
  /* 输送带：筒仓顶 → 仓库屋顶 */
  for (let x = 4; x <= 6; x++) v.set(x, 8, 2, 'iron', 'slab');
  v.set(4, 7, 2, 'iron', 'post');
  v.set(7, 10, 1, 'red_light', 'lantern');
  for (const x of [5, 6, 7]) v.set(x, -1, 6, 'hazard');
  v.set(6, 0, 6, 'barrel'); v.set(7, 0, 7, 'barrel');
  return { v, anims: [] };
}

/* ============================================================
 * 工业 L3 · 重工业园（厂房 + 高烟囱 / 冷却塔 / 炼塔 / 高炉 + 管廊 + 龙门吊）
 * ============================================================ */
function factoryL3(vi) {
  const v = Vox(), kind = vi % 4;
  zPlot(v, 'asphalt', 'gravel');
  const hall = (x1, z1, h, wall) => {
    v.walls(0, 0, 0, x1, h, z1, wall);
    v.box(1, 0, 1, x1 - 1, h, z1 - 1, 'interior');
    for (let x = 1; x <= x1 - 1; x++) for (const z of [0, z1]) v.set(x, h - 1, z, 'glass_framed');
    for (let x = 2; x <= x1 - 2; x++) for (let y = 0; y <= 3; y++) v.set(x, y, z1, 'garage_door');
    v.box(0, h + 1, 0, x1, h + 1, z1, 'corrugated', 'slab');
  };
  const crane = () => {
    for (const x of [0, 7]) v.box(x, 0, 7, x, 4, 7, 'yellow_concrete', 'post');
    for (let x = 0; x <= 7; x++) v.set(x, 5, 7, 'yellow_concrete', 'slab');
    v.set(4, 4, 7, 'iron', 'post'); v.set(4, 3, 7, 'dark_iron', 'slab');
  };
  if (kind === 0) {
    /* 锈红厂房 + 两根红白砖烟囱 + 龙门吊 */
    hall(7, 4, 6, 'rust');
    for (const x of [1, 5]) { for (let y = 7; y <= 13; y++) v.set(x, y, 2, y >= 11 ? (y % 2 ? 'white_concrete' : 'red_concrete') : 'bricks'); v.set(x, 14, 2, 'dark_iron', 'slab'); }
    for (let x = 0; x <= 7; x++) v.set(x, 3, 5, 'iron', 'slab');
    crane(); v.set(2, 0, 6, 'rust'); v.set(3, 0, 6, 'rust', 'slab'); v.set(6, 0, 6, 'barrel');
  } else if (kind === 1) {
    /* 半边厂房 + 收腰冷却塔 */
    hall(3, 6, 6, 'corrugated');
    for (let y = 0; y <= 13; y++) { const r = 2.25 - Math.sin(y / 13 * Math.PI) * 0.65; vxRing(v, 5.5, 3.5, r - 1, r, y, y === 13 ? 'light_gray_concrete' : 'white_concrete'); }
    for (let z = 2; z <= 4; z++) v.set(4, 3, z, 'iron', 'slab');
    v.set(6, 0, 7, 'barrel'); v.set(5, 0, 7, 'barrel');
  } else if (kind === 2) {
    /* 炼油：分馏塔 + 火炬 + 两个储罐 */
    hall(7, 4, 5, 'corrugated_blue');
    for (let y = 6; y <= 13; y++) for (const x of [2, 3]) for (const z of [1, 2]) v.set(x, y, z, y % 3 === 0 ? 'iron' : 'light_gray_concrete');
    v.box(6, 6, 1, 6, 13, 1, 'iron', 'post'); v.set(6, 14, 1, 'orange_light', 'lantern');
    for (const cx of [1.5, 5.5]) for (let y = 0; y <= 2; y++) vxDisc(v, cx, 6.5, 1.3, y, y === 2 ? 'light_gray_concrete' : 'white_concrete', y === 2 ? 'slab' : 'full');
    for (let x = 2; x <= 5; x++) v.set(x, 2, 6, 'iron', 'slab');
  } else {
    /* 高炉：黑色炉身 + 橙色出铁口光带 + 热风炉 + 龙门吊 */
    hall(7, 4, 6, 'dark_iron');
    for (let y = 7; y <= 13; y++) vxDisc(v, 3, 2.5, y > 10 ? 1.1 : 1.6, y, y === 9 ? 'orange_light' : 'dark_iron');
    for (let y = 7; y <= 12; y++) for (const z of [1, 3]) v.set(6, y, z, 'rust');
    crane(); v.set(2, 0, 6, 'coal'); v.set(3, 0, 6, 'coal', 'slab');
  }
  return { v, anims: [] };
}

/* ============================================================
 * 工业 L4 · 科技园（玻璃研发塔 + 白色实验舱 + 光伏 + 卫星天线 + 草坪）
 * ============================================================ */
function factoryL4(vi) {
  const P = zPick([
    { glass: 'glass_blue', slab: 'white_concrete', n: 5, light: 'cyan_light', round: false },
    { glass: 'glass_green', slab: 'quartz', n: 5, light: 'green_light', round: true },
    { glass: 'glass_curtain', slab: 'light_gray_concrete', n: 6, light: 'blue_light', round: false },
    { glass: 'glass_blue', slab: 'quartz', n: 5, light: 'purple_light', round: true },
  ], vi);
  const v = Vox();
  zPlot(v, 'asphalt', 'grass');
  for (let z = 5; z <= 7; z++) for (const x of [3, 4]) v.set(x, -1, z, 'paving');
  /* 研发塔 */
  if (P.round) {
    for (let f = 0; f < P.n; f++) for (let k = 0; k < 3; k++) {
      const y = f * 3 + k;
      vxRing(v, 2.5, 2.5, 1.3, 2.4, y, k === 0 ? P.slab : P.glass);
      if (k === 0) vxDisc(v, 2.5, 2.5, 1.3, y, 'light_gray_concrete');
    }
  } else zTower(v, 0, 0, 4, 4, 0, P.n, { wall: P.slab, glass: P.glass, style: 'curtain', slab: P.slab });
  const top = P.n * 3;
  vxDisc(v, 2.5, 2.5, 2.4, top, P.slab, 'slab');
  vxRing(v, 2.5, 2.5, 1.6, 2.4, top, P.light, 'slab');
  v.box(1, top + 1, 1, 1, top + 3, 1, 'iron', 'post'); v.set(1, top + 4, 1, 'red_light', 'lantern');
  for (const x of [2, 3]) { v.set(x, 0, 4, 'glass_door'); v.set(x, 1, 4, 'glass_door'); }
  /* 实验舱 + 屋面光伏 */
  v.walls(5, 0, 4, 7, 2, 7, 'white_concrete');
  for (const z of [5, 6]) v.set(7, 1, z, 'glass_blue');
  v.set(6, 1, 7, 'glass_blue');
  for (let x = 5; x <= 7; x++) for (let z = 4; z <= 7; z++) v.set(x, 3, z, 'solar', 'slab');
  /* 卫星天线 */
  v.set(6, 0, 1, 'white_concrete', 'post'); v.set(6, 1, 1, 'iron', 'post');
  v.box(5, 2, 1, 7, 2, 1, 'white_concrete', 'slab'); v.set(6, 2, 0, 'white_concrete', 'slab'); v.set(6, 2, 2, 'white_concrete', 'slab');
  v.set(0, 0, 6, 'hedge'); v.set(0, 0, 7, 'hedge'); v.set(7, 0, 0, 'hedge');
  return { v, anims: [] };
}

/* ============================================================
 * 废墟：任意占地（W×D 体素），烧毁或彻底废弃后的瓦砾——残墙、焦梁、碎石堆、灰烬、杂草
 * 游戏按占地大小 × b.variant % 4 生成，全城共用
 * ============================================================ */
function ruinVox(W, D, vi) {
  const v = Vox(), R = vrng(4100 + vi * 131 + W * 7 + D * 3);
  const pal = [['bricks', 'cobble', 'bricks'], ['cobble', 'stone_bricks', 'cobble'], ['stone_bricks', 'bricks', 'light_gray_concrete'], ['oak_planks', 'cobble', 'spruce_planks']][vi % 4];
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) { const q = R(); v.set(x, -1, z, q < 0.3 ? 'ash' : q < 0.62 ? 'gravel' : 'dirt'); }
  /* 残墙：沿外框（大占地留 2 格院子），高低参差，有缺口 */
  const m = W >= 16 ? 2 : 1, x0 = m, x1 = W - 1 - m, z0 = m, z1 = D - 1 - m, big = W >= 16 || D >= 16;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
    const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
    if (!corner && R() < 0.28) continue;                                     // 缺口
    const h = corner ? 2 + Math.floor(R() * (big ? 5 : 3)) : Math.floor(R() * (big ? 4 : 3));
    for (let y = 0; y < h; y++) v.set(x, y, z, y === h - 1 && R() < 0.35 ? 'charred_log' : pal[Math.floor(R() * pal.length)]);
    if (h > 0 && R() < 0.4) v.set(x, h, z, pal[0], 'slab');
  }
  /* 碎石堆 */
  const piles = Math.max(2, Math.round(W * D / 22));
  for (let k = 0; k < piles; k++) {
    const cx = x0 + 1 + R() * Math.max(1, x1 - x0 - 2), cz = z0 + 1 + R() * Math.max(1, z1 - z0 - 2), r = 0.8 + R() * (big ? 2.2 : 1.2);
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
      if (x < 0 || z < 0 || x >= W || z >= D) continue;
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d > r) continue;
      if (!v.get(x, 0, z)) v.set(x, 0, z, R() < 0.5 ? 'gravel' : pal[Math.floor(R() * pal.length)], d > r * 0.6 ? 'slab' : 'full');
      if (d < r * 0.4 && R() < 0.6 && !v.get(x, 1, z)) v.set(x, 1, z, pal[0], 'slab');
    }
  }
  /* 焦梁：横倒在地上，有的斜靠在残墙上 */
  const beams = big ? 4 : 2;
  for (let k = 0; k < beams; k++) {
    const alongX = R() < 0.5, len = 3 + Math.floor(R() * (big ? 6 : 3));
    const sx = x0 + Math.floor(R() * Math.max(1, x1 - x0 - (alongX ? len : 0))), sz = z0 + Math.floor(R() * Math.max(1, z1 - z0 - (alongX ? 0 : len)));
    const lean = R() < 0.4;
    for (let i = 0; i < len; i++) {
      const x = alongX ? sx + i : sx, z = alongX ? sz : sz + i, y = lean ? Math.floor(i / 2) : 0;
      if (x >= 0 && z >= 0 && x < W && z < D && !v.get(x, y, z)) v.set(x, y, z, 'charred_log');
    }
  }
  /* 杂草与零星小花（废墟长草了） */
  for (let k = 0; k < Math.round(W * D / 10); k++) {
    const x = Math.floor(R() * W), z = Math.floor(R() * D);
    if (!v.get(x, 0, z)) v.set(x, 0, z, R() < 0.8 ? 'reed' : 'flower_yellow', R() < 0.8 ? 'crop' : 'flower');
  }
  return { v, anims: [] };
}

const ZONE_MODELS = {
  house: [
    { key: 'L1', era: 'L1', name: '小屋', lv: '住宅 L1 · 6 人', variants: 4, build: houseL1, vnames: ['原木红顶', '白墙蓝顶', '红砖石板顶', '白桦四坡顶'],
      desc: '一层坡顶小屋：门两侧开窗，墙上一盏灯笼，屋后砖烟囱。门前石板小路，两侧栅栏或绿篱，信箱和野花。四种外墙与屋顶配色随机分布。' },
    { key: 'L2', era: 'L2', name: '公寓', lv: '住宅 L2 · 15 人', variants: 4, build: houseL2, vnames: ['红砖平顶', '白墙红瓦', '米色屋顶花园', '联排小楼'],
      desc: '三层小公寓：每层一圈白框窗，正面带栏杆阳台，屋顶是水箱、红瓦坡顶或屋顶花园；也有左右两户的联排小楼。' },
    { key: 'L3', era: 'L3', name: '高层住宅', lv: '住宅 L3 · 30 人', variants: 4, build: houseL3, vnames: ['白色带窗', '红砖石角', '陶土阳台', '玻璃幕墙'],
      desc: '五到七层的高层住宅：带形窗或幕墙，正面玻璃栏杆阳台，大堂入口有雨棚，楼顶是电梯机房、木水箱或屋顶花园。' },
    { key: 'L4', era: 'L4', name: '摩天住宅', lv: '住宅 L4 · 80 人（城市 Lv5 解锁）', variants: 4, build: houseL4, vnames: ['石英蓝玻璃', '红砖装饰艺术', '白墙绿玻璃', '灰色幕墙'],
      desc: '沿街一层商业裙楼，上面两段退台塔楼，每一级退台都是屋顶花园。皇冠檐口夜里亮起，塔尖是电梯机房、天线和航空障碍灯。' },
  ],
  shop: [
    { key: 'L1', era: 'L1', name: '小商铺', lv: '商业 L1 · 5 岗位', variants: 4, build: shopL1, vnames: ['面包店', '咖啡馆', '杂货铺', '精品店'],
      desc: '沿街小店：条纹雨棚下是橱窗和玻璃门，门头灯箱夜里亮起，店里货架看得见。门口摆着木桶、咖啡桌、水果箱或花池。' },
    { key: 'L2', era: 'L2', name: '商场', lv: '商业 L2 · 13 岗位', variants: 4, build: shopL2, vnames: ['白蓝', '米红', '灰橙', '青黄'],
      desc: '三层商场：一层整排玻璃橱窗配彩色雨棚，二三层是彩色立面与中间的玻璃窗，屋顶立着朝街的 LED 广告牌。' },
    { key: 'L3', era: 'L3', name: '写字楼', lv: '商业 L3 · 24 岗位', variants: 4, build: shopL3, vnames: ['蓝玻璃', '绿玻璃', '茶色金角', '幕墙蓝带'],
      desc: '两层通高的玻璃大堂托起幕墙塔身，楼顶一圈灯带和机房天线。四种玻璃与角柱配色。' },
    { key: 'L4', era: 'L4', name: '摩天商厦', lv: '商业 L4 · 55 岗位（城市 Lv5 解锁）', variants: 4, build: shopL4, vnames: ['粉色霓虹', '青色霓虹', '黄色霓虹', '紫色霓虹'],
      desc: '两层商场裙楼正面一块 LED 大屏，两段收分玻璃塔身，正面两道竖向霓虹鳍，皇冠灯带与尖顶航空灯。' },
  ],
  factory: [
    { key: 'L1', era: 'L1', name: '小作坊', lv: '工业 L1 · 6 岗位', variants: 4, build: factoryL1, vnames: ['铁皮车间', '蓝铁皮车间', '红砖作坊', '木工坊'],
      desc: '锯齿屋顶的小车间，竖直面是朝北的天窗，正面卷帘门，角上一根铁皮烟囱。院子里堆着货箱、木桶、原木或停着叉车。' },
    { key: 'L2', era: 'L2', name: '工厂', lv: '工业 L2 · 14 岗位', variants: 4, build: factoryL2, vnames: ['米色筒仓', '白色筒仓', '锈红厂房', '红砖铜仓'],
      desc: '拱顶仓库开着大卷帘门，旁边两座筒仓用输送带连到仓库屋顶，提升塔顶亮着红灯。' },
    { key: 'L3', era: 'L3', name: '重工业园', lv: '工业 L3 · 26 岗位', variants: 4, build: factoryL3, vnames: ['双烟囱', '冷却塔', '炼油塔', '高炉'],
      desc: '大厂房配一组重工业设施：红白高烟囱、收腰冷却塔、炼油塔与火炬或黑色高炉；院子里有管廊和黄色龙门吊。' },
    { key: 'L4', era: 'L4', name: '科技园', lv: '工业 L4 · 48 岗位（城市 Lv5 解锁）', variants: 4, build: factoryL4, vnames: ['方塔蓝玻璃', '圆塔绿玻璃', '方塔幕墙', '圆塔石英'],
      desc: '草坪上的玻璃研发塔（方形或圆形），顶上一圈灯带；旁边白色实验舱屋顶铺着光伏板，还有一座卫星天线。污染比重工业低得多。' },
  ],
};
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.house = ZONE_MODELS.house;
VOXEL_MODELS.shop = ZONE_MODELS.shop;
VOXEL_MODELS.factory = ZONE_MODELS.factory;
