/* 方块市长 · 电厂 / 水厂 / 太阳能 / 观光塔 / 穿梭站 / 机场的体素模型（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 火电厂 / 风电塔 / 水厂 / 太阳能（1×1 = 8×8 体素）/ 观光塔（2×2 = 16×16）/ 穿梭站（3×3 = 24×24）/ 国际机场（8×6 = 64×48）
 * 这些建筑不随城市时代换外观，每种一个模型（VOXEL_MODELS[type] 只有一项）
 * 依赖前面几个模型文件里的通用构件：Vox / vrng / tree / plotN / vxDisc / vxRing / vxLamp / vxHaloVox / rotorVox / droneVox
 * 与游戏里动态部件的对位：
 *   风电塔：叶片由 World.updateWind 绘制，轮毂在本地 (0, 1.72, +0.18) 格 → 体素 (4, 13.3, 5.4)
 *   火电厂：FX.coalSmoke 在本地 (-0.22 / +0.10, 1.5, +0.24) 格冒烟 → 两根烟囱 2×2 体素中心 (2, 6)、(5, 6)，顶面 1.44 格
 *   穿梭站：火箭由 World.updateRocket 画在占地中心，底部 0.13 格 → 发射台用 y=0 半砖（顶面 0.125 格），中心 6×6 体素内不放东西
 *   机场：航班坐标见 system.js AIRPORT_*（本地 -z 一排临路）：机位 x -2.6 / -1.0 / 0.6、停靠 z -1.1、滑行道 z 0.5、跑道 z 2.0、联络道 x ±3.5
 * kind 'ghost' 的动画部件只在预览页 / 图鉴里出现（游戏里由上面那些系统绘制）
 * ============================================================ */

/* 机场布局：游戏里用 system.js 的 AIRPORT_*（与航班共用），预览页没有加载 system.js 时用同样的默认值 */
const VX_AP = typeof AIRPORT_GATES !== 'undefined'
  ? { gates: AIRPORT_GATES, park: AIRPORT_PARK_Z, taxi: AIRPORT_TAXI_Z, run: AIRPORT_RUN_Z }
  : { gates: [-2.6, -1.0, 0.6], park: -1.1, taxi: 0.5, run: 2.0 };

/* 任意矩形地块：草皮 + 泥土 + 石头；道路在 +z 前方（side 'pz'）或 -z 后方（'nz'） */
function plotRect(v, W, D, road, edge, side, ground) {
  const z0 = side === 'nz' ? -5 : 0, z1 = side === 'nz' ? D - 1 : D + 4;
  for (let x = 0; x < W; x++) for (let z = z0; z <= z1; z++) {
    const isRoad = side === 'nz' ? z < 0 : z >= D;
    v.set(x, -1, z, isRoad ? road : (ground || 'grass'));
    v.set(x, -2, z, isRoad ? (edge || 'dirt') : 'dirt');
    v.set(x, -3, z, 'dirt');
    v.set(x, -4, z, 'stone');
  }
}
function vxSphere(v, cx, cy, cz, R, b, ribs) {
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
    for (let x = Math.floor(cx - R - 1); x <= Math.ceil(cx + R + 1); x++)
      for (let z = Math.floor(cz - R - 1); z <= Math.ceil(cz + R + 1); z++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy, z + 0.5 - cz);
        if (d > R || d < R - 1.15) continue;
        const rib = ribs && (Math.abs(x + 0.5 - cx) < 0.6 || Math.abs(z + 0.5 - cz) < 0.6);
        v.put(x, y, z, rib ? ribs : b);
      }
}
/* 客机（体素）：a = 横向（0、1 为机身两列）、b = 从机头往后；map(a, b) → [x, z] 决定朝向 */
function vxPlane(g, map, y0, livery) {
  const P = (a, y, b, blk, s, f) => { const [x, z] = map(a, b); g.set(x, y0 + y, z, blk, s, f); };
  for (const a of [0, 1]) {
    P(a, 1, -1, 'white_concrete', 'slab');
    for (let b = 0; b <= 8; b++) P(a, 1, b, b >= 1 && b <= 7 ? livery : 'white_concrete');
    for (let b = 0; b <= 7; b++) P(a, 2, b, b === 0 ? 'dark_glass' : 'white_concrete');
  }
  for (let a = -4; a <= 5; a++) if (a < 0 || a > 1) for (const b of [3, 4]) P(a, 1, b, 'white_concrete', 'slab');
  for (const a of [-2, 3]) for (const b of [2, 3]) P(a, 0, b, 'iron', 'slabT');
  for (let a = -2; a <= 3; a++) P(a, 2, 8, 'white_concrete', 'slab');
  for (const [y, b] of [[3, 7], [3, 8], [4, 8]]) P(0, y, b, livery);
}

/* ============================================================
 * 火电厂（1×1）
 * ============================================================ */
function powerCoal() {
  const v = Vox();
  plotN(v, 8, 'asphalt', 'gravel');
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) v.set(x, -1, z, 'gravel');
  /* 锅炉房：灰色混凝土 + 石砌勒脚 + 两排亮灯窗 + 屋顶风机 */
  v.walls(0, 0, 0, 7, 0, 4, 'stone_bricks');
  v.walls(0, 1, 0, 7, 5, 4, 'gray_concrete');
  for (const x of [1, 2, 5, 6]) for (const y of [2, 3]) { v.set(x, y, 4, 'glass_framed'); v.set(x, y, 0, 'glass_framed'); }
  for (const z of [1, 3]) for (const y of [2, 3]) { v.set(0, y, z, 'glass_framed'); v.set(7, y, z, 'glass_framed'); }
  v.box(0, 6, 0, 7, 6, 4, 'dark_iron', 'slab');
  v.box(1, 6, 1, 2, 6, 2, 'iron'); v.box(5, 6, 1, 6, 6, 2, 'iron');
  /* 两根红砖烟囱（白色腰带、烟熏的顶口）——对准 FX.coalSmoke 的冒烟点 */
  for (const x0 of [1, 4]) {
    for (let y = 0; y <= 10; y++) for (const x of [x0, x0 + 1]) for (const z of [5, 6])
      v.set(x, y, z, y === 10 ? 'dark_iron' : (y === 7 || y === 8) ? 'white_concrete' : 'bricks');
  }
  /* 煤堆 + 输煤皮带 + 变压器 */
  for (const z of [5, 6, 7]) v.set(7, 0, z, 'coal');
  v.set(6, 0, 7, 'coal', 'slab'); v.set(7, 1, 6, 'coal', 'slab'); v.set(7, 1, 7, 'coal');
  for (let z = 4; z <= 7; z++) v.set(3, 2, z, 'iron', 'slab');
  v.set(3, 0, 7, 'iron', 'post'); v.set(3, 1, 7, 'iron', 'post');
  v.set(0, 0, 7, 'iron'); v.set(0, 1, 7, 'dark_iron', 'post'); v.set(1, 0, 7, 'iron', 'slab');
  return { v, anims: [] };
}

/* ============================================================
 * 风电塔（1×1）：塔筒 + 机舱 + 轮毂；叶片由游戏的风车系统旋转（预览里用 ghost 叶片）
 * ============================================================ */
function powerWind() {
  const v = Vox(), R = vrng(1211);
  plotN(v, 8, 'path');
  v.box(2, 0, 2, 5, 0, 5, 'light_gray_concrete', 'slab');
  for (let y = 0; y <= 12; y++) for (const x of [3, 4]) for (const z of [3, 4]) v.set(x, y, z, y === 3 ? 'red_concrete' : 'white_concrete');
  for (let z = 2; z <= 4; z++) for (const x of [3, 4]) v.set(x, 13, z, 'white_concrete');
  for (const x of [3, 4]) v.set(x, 13, 5, 'iron');
  v.set(3, 14, 3, 'red_light', 'lantern');
  v.set(6, 0, 6, 'iron'); v.set(6, 1, 6, 'green_light', 'carpet');
  for (const [x, z] of [[1, 6], [6, 1], [1, 1]]) v.put(x, 0, z, R() < 0.5 ? 'flower_red' : 'flower_yellow', 'flower');
  /* ghost 叶片（三片，绕前后轴转） */
  const blades = Vox();
  blades.set(0, 0, 0, 'iron');
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + k * Math.PI * 2 / 3;
    for (let r = 1; r <= 5; r++) blades.set(Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a)), 0, 'white_concrete', 'pane', 0);
  }
  return { v, anims: [{ vox: blades, kind: 'ghost', wheel: true, pivot: [4, 13.5, 5.5], speed: 2.2 }] };
}

/* ============================================================
 * 水厂（1×1）：两格沉淀池（刮泥桥缓慢旋转）+ 泵房 + 水塔
 * ============================================================ */
function waterPlant() {
  const v = Vox();
  plotN(v, 8, 'asphalt', 'gravel');
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) v.set(x, -1, z, 'paving');
  for (const x0 of [0, 4]) {
    v.walls(x0, 0, 4, x0 + 3, 0, 7, 'stone_bricks');
    for (let x = x0 + 1; x <= x0 + 2; x++) for (let z = 5; z <= 6; z++) { v.set(x, -1, z, 'water'); v.set(x, -2, z, 'light_gray_concrete'); }
  }
  /* 泵房 */
  v.walls(0, 0, 0, 3, 3, 3, 'light_gray_concrete');
  for (const y of [0, 1]) for (const x of [1, 2]) v.set(x, y, 3, 'wool_blue');
  for (const z of [1, 2]) v.set(0, 2, z, 'glass_framed');
  v.box(0, 4, 0, 3, 4, 3, 'blue_concrete', 'slab');
  /* 水塔：四根铁腿托起蓝色水箱 */
  for (const [x, z] of [[4, 0], [7, 0], [4, 3], [7, 3]]) v.box(x, 0, z, x, 3, z, 'iron', 'post');
  v.walls(4, 4, 0, 7, 6, 3, 'blue_concrete');
  v.walls(4, 5, 0, 7, 5, 3, 'white_concrete');
  v.box(4, 7, 0, 7, 7, 3, 'iron', 'slab');
  for (let y = 0; y <= 3; y++) v.set(6, y, 3, 'iron', 'pane', 0);
  /* 刮泥桥（转动）×2 */
  const bridge = () => { const g = Vox(); for (let k = -1; k <= 1; k++) g.set(k, 0, 0, 'iron', 'slab'); return g; };
  return { v, anims: [
    { vox: bridge(), kind: 'spin', pivot: [2, 0, 6], speed: 0.5, bob: 0 },
    { vox: bridge(), kind: 'spin', pivot: [6, 0, 6], speed: -0.4, bob: 0 },
  ] };
}

/* ============================================================
 * 太阳能（1×1）：三排朝南倾斜的光伏板 + 逆变器
 * ============================================================ */
function solarFarm() {
  const v = Vox();
  plotN(v, 8, 'asphalt', 'gravel');
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) v.set(x, -1, z, 'gravel');
  for (const z0 of [0, 3, 6]) {
    for (const x of [0, 3, 6]) v.set(x, 0, z0 + 1, 'iron', 'post');
    for (let x = 0; x <= 6; x++) { v.set(x, 1, z0, 'solar', 'stair', 0); v.set(x, 1, z0 + 1, 'solar', 'slab'); }
  }
  for (const z of [2, 5]) { v.set(7, 0, z, 'iron'); v.set(7, 1, z, 'green_light', 'carpet'); }
  return { v, anims: [] };
}

/* ============================================================
 * 观光塔（2×2）：全城最高——四条外撇塔腿、明珠观景球、空中观景台、尖塔航空灯；观景台外光环自转
 * ============================================================ */
function landmarkTower() {
  const v = Vox(), R = vrng(1311);
  plotN(v, 16, 'asphalt', 'gravel');
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) v.set(x, -1, z, 'paving');
  vxDisc(v, 8, 8, 7.4, -1, 'quartz');
  vxRing(v, 8, 8, 7.4, 8.0, -1, 'cyan_light');
  vxDisc(v, 8, 8, 5.6, 0, 'quartz');
  vxDisc(v, 8, 8, 4.6, 1, 'quartz', 'slab');
  /* 四条塔腿：从四角 2×2 向核心筒收拢 */
  for (let y = 0; y <= 12; y++) {
    const t = y / 12, lo = Math.round(1 + 3 * t), hi = Math.round(13 - 3 * t);
    for (const bx of [lo, hi]) for (const bz of [lo, hi]) for (const x of [bx, bx + 1]) for (const z of [bz, bz + 1])
      v.set(x, y, z, y % 4 === 3 ? 'quartz' : 'white_concrete');
  }
  /* 核心筒 + 正背两面玻璃电梯井 */
  for (let y = 1; y <= 30; y++) for (let x = 6; x <= 9; x++) for (let z = 6; z <= 9; z++) {
    if (x > 6 && x < 9 && z > 6 && z < 9) continue;
    v.set(x, y, z, (z === 9 || z === 6) && (x === 7 || x === 8) && y >= 2 ? 'glass_blue' : 'white_concrete');
  }
  for (const x of [7, 8]) { v.set(x, 1, 9, 'glass_door'); v.set(x, 1, 10, 'quartz', 'slab'); }
  /* 明珠观景球（只填空位，核心筒保留） */
  vxSphere(v, 8, 15.5, 8, 4.6, 'glass_blue', 'quartz');
  vxRing(v, 8, 8, 3.6, 4.7, 15, 'cyan_light');
  /* 空中观景台 */
  vxDisc(v, 8, 8, 4.6, 26, 'quartz');
  vxRing(v, 8, 8, 3.6, 4.6, 27, 'glass_blue'); vxRing(v, 8, 8, 3.6, 4.6, 28, 'glass_blue');
  vxDisc(v, 8, 8, 4.8, 29, 'quartz', 'slab');
  vxRing(v, 8, 8, 4.8, 5.4, 29, 'cyan_light', 'slab');
  /* 上段塔身 + 小球 + 尖塔 + 航空障碍灯 */
  for (let y = 30; y <= 36; y++) for (const x of [7, 8]) for (const z of [7, 8]) v.set(x, y, z, 'white_concrete');
  vxSphere(v, 8, 33.5, 8, 2.3, 'glass_blue');
  v.box(7, 37, 7, 7, 41, 7, 'iron', 'post');
  v.set(7, 42, 7, 'red_light', 'lantern');
  /* 广场：四角路灯与树 */
  for (const [x, z] of [[1, 8], [14, 8]]) vxLamp(v, x, z, 3, 'sea_lantern');
  for (const [x, z] of [[1, 14], [14, 14]]) { v.set(x, 0, z, 'quartz', 'slab'); tree(v, R, x, 1, z, 3, 1.3, 'leaves_bright', 'birch_log'); }
  return { v, anims: [{ vox: vxHaloVox(5.8, 6.7, 'cyan_light', 'quartz'), kind: 'spin', pivot: [8, 24, 8], speed: 0.3, bob: 0.25 }] };
}

/* ============================================================
 * 宇宙穿梭站（3×3）：发射台 + 红色勤务塔 + 导流槽 + 燃料球罐 + 消音水塔 + 控制中心（雷达转动）+ 总装厂房
 * ============================================================ */
function spaceport() {
  const v = Vox();
  plotN(v, 24, 'asphalt', 'gravel');
  for (let x = 0; x < 24; x++) { v.set(x, -1, 24, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, 26, 'road_line'); }
  for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) v.set(x, -1, z, (x % 6 === 0 || z % 6 === 0) ? 'paving' : 'light_gray_concrete');
  /* 发射台（顶面 0.125 格，火箭底 0.13 格）+ 黄色警戒圈 + 喷口 + 警示条外框 */
  for (let x = 6; x <= 17; x++) for (let z = 6; z <= 17; z++) if (x === 6 || x === 17 || z === 6 || z === 17) v.set(x, -1, z, 'hazard');
  v.box(7, 0, 7, 16, 0, 16, 'gray_concrete', 'slab');
  vxRing(v, 12, 12, 3.6, 4.4, 0, 'yellow_concrete', 'slab');
  v.box(11, 0, 11, 12, 0, 12, 'dark_iron', 'slab');
  /* 导流槽（向 +x） */
  for (let x = 17; x <= 22; x++) { for (let z = 10; z <= 13; z++) v.set(x, -1, z, 'tire'); v.set(x, 0, 9, 'stone_bricks', 'slab'); v.set(x, 0, 14, 'stone_bricks', 'slab'); }
  /* 勤务塔：四根红色立柱 + 每 4 层一道框 + 两道摆臂 + 顶平台 + 避雷针 */
  for (const [x, z] of [[4, 10], [7, 10], [4, 13], [7, 13]]) v.box(x, 0, z, x, 28, z, 'red_concrete', 'post');
  for (let y = 4; y <= 28; y += 4) v.walls(4, y, 10, 7, y, 13, 'red_concrete', 'slab');
  for (const y of [12, 20]) for (const x of [8, 9]) for (const z of [11, 12]) v.set(x, y, z, 'iron', 'slab');
  v.box(4, 29, 10, 7, 29, 13, 'red_concrete', 'slab');
  v.box(5, 30, 11, 5, 32, 11, 'iron', 'post');
  v.set(5, 33, 11, 'red_light', 'lantern');
  /* 燃料球罐（液氧白 / 燃料黄）+ 输料管 */
  for (const [cx, b] of [[19.5, 'white_concrete'], [14.5, 'yellow_concrete']]) {
    vxRing(v, cx, 3.5, 1.0, 1.9, 0, 'iron', 'slab');
    vxSphere(v, cx, 3.0, 3.5, 2.4, b);
  }
  for (let x = 14; x <= 20; x++) v.set(x, 0, 6, 'iron', 'carpet');
  /* 消音水塔 */
  for (const [x, z] of [[1, 1], [4, 1], [1, 4], [4, 4]]) v.box(x, 0, z, x, 4, z, 'iron', 'post');
  v.walls(1, 5, 1, 4, 8, 4, 'white_concrete');
  v.walls(1, 6, 1, 4, 6, 4, 'blue_concrete');
  v.box(1, 9, 1, 4, 9, 4, 'iron', 'slab');
  /* 控制中心（前左）+ 屋顶雷达 */
  v.walls(1, 0, 17, 8, 3, 22, 'white_concrete');
  for (let x = 2; x <= 7; x++) for (const y of [1, 2]) v.set(x, y, 22, 'glass_curtain');
  for (let z = 18; z <= 21; z++) for (const y of [1, 2]) v.set(8, y, z, 'glass_curtain');
  for (const x of [4, 5]) v.set(x, 0, 22, 'glass_door');
  v.box(1, 4, 17, 8, 4, 22, 'light_gray_concrete', 'slab');
  v.set(4, 4, 19, 'iron', 'post');
  /* 总装厂房（前右）：高大白厢 + 蓝色腰带 + 大门 */
  v.walls(18, 0, 16, 22, 9, 22, 'white_concrete');
  v.walls(18, 7, 16, 22, 7, 22, 'blue_concrete');
  for (let x = 19; x <= 21; x++) for (let y = 0; y <= 5; y++) v.set(x, y, 22, 'garage_door');
  v.box(18, 10, 16, 22, 10, 22, 'light_gray_concrete', 'slab');
  /* 进场道路 + 照明灯塔 */
  for (let z = 17; z < 24; z++) for (let x = 13; x <= 16; x++) v.set(x, -1, z, z % 3 === 0 && (x === 14 || x === 15) ? 'court_line' : 'asphalt');
  for (const [x, z] of [[0, 0], [23, 0], [23, 23], [10, 23]]) { v.box(x, 0, z, x, 7, z, 'iron', 'post'); v.set(x, 8, z, 'sea_lantern', 'slab'); }
  /* ghost 火箭（只在预览 / 图鉴出现；游戏里由发射动画绘制） */
  const rk = Vox();
  for (const x of [11, 12]) for (const z of [11, 12]) {
    rk.set(x, 0, z, 'dark_iron', 'slabT');
    for (let y = 1; y <= 23; y++) rk.set(x, y, z, y === 15 ? 'roof_red' : y >= 22 ? 'red_concrete' : 'white_concrete');
  }
  for (const x of [11, 12]) for (const z of [11, 12]) rk.set(x, 24, z, 'red_concrete', 'post');
  for (const x of [10, 13]) for (const z of [11, 12]) { for (let y = 1; y <= 10; y++) rk.set(x, y, z, 'white_concrete'); rk.set(x, 11, z, 'red_concrete', 'post'); }
  const dish = Vox();
  for (let k = -2; k <= 2; k++) dish.set(k, 0, 0, 'quartz', 'slab');
  dish.set(-2, 1, 0, 'quartz', 'slab'); dish.set(2, 1, 0, 'quartz', 'slab'); dish.set(0, 0, 0, 'red_light', 'slab');
  return { v, anims: [
    { vox: rk, kind: 'ghost', pivot: [0, 0, 0] },
    { vox: dish, kind: 'spin', pivot: [4.5, 5, 19.5], speed: 0.7, bob: 0 },
  ] };
}

/* ============================================================
 * 国际机场（8×6）：本地 -z 一排临路（航站楼），+z 方向依次是停机坪、滑行道、跑道
 * ============================================================ */
function airport() {
  const W = 64, D = 48, v = Vox(), R = vrng(1411);
  plotRect(v, W, D, 'asphalt', 'gravel', 'nz');
  for (let x = 0; x < W; x++) { v.set(x, -1, -1, 'light_gray_concrete'); if (x % 4 < 2) v.set(x, -1, -3, 'road_line'); }
  const zv = lz => Math.round((lz + D / 16) * 8), xv = lx => (lx + W / 16) * 8;   // 本地格坐标 → 体素
  const RZ = zv(VX_AP.run), TZ = zv(VX_AP.taxi), PZ = (VX_AP.park + D / 16) * 8;
  /* 地面：停机坪、滑行道、联络道、跑道 */
  for (let x = 6; x <= 47; x++) for (let z = 8; z <= TZ - 3; z++) v.set(x, -1, z, 'light_gray_concrete');
  for (let x = 49; x <= 62; x++) for (let z = 21; z <= TZ - 3; z++) v.set(x, -1, z, 'light_gray_concrete');
  for (let x = 2; x <= 61; x++) for (let z = TZ - 2; z <= TZ + 1; z++) v.set(x, -1, z, 'asphalt');
  for (const cx of [xv(-3.5), xv(3.5)]) for (let x = cx - 2; x <= cx + 1; x++) for (let z = TZ - 2; z <= RZ + 3; z++) v.set(x, -1, z, 'asphalt');
  for (let x = 0; x < W; x++) for (let z = RZ - 4; z <= RZ + 3; z++) v.set(x, -1, z, 'asphalt_dark');
  /* 标线：跑道中线 / 入口斑马线 / 接地区；滑行道与引导黄线 */
  for (let x = 8; x <= 55; x++) if (x % 6 < 3) v.set(x, -1, RZ, 'court_line');
  for (const xs of [[1, 4], [59, 62]]) for (let x = xs[0]; x <= xs[1]; x++) for (const z of [RZ - 3, RZ - 2, RZ + 1, RZ + 2]) v.set(x, -1, z, 'court_line');
  for (const xs of [[10, 13], [50, 53]]) for (let x = xs[0]; x <= xs[1]; x++) for (const z of [RZ - 3, RZ + 2]) v.set(x, -1, z, 'court_line');
  for (let x = 3; x <= 60; x++) v.set(x, -1, TZ, 'yellow_concrete');
  for (const cx of [xv(-3.5), xv(3.5)]) for (let z = TZ; z <= RZ - 5; z++) v.set(cx, -1, z, 'yellow_concrete');
  for (const gx of VX_AP.gates) for (let z = 12; z < TZ - 2; z++) v.set(Math.round(xv(gx)), -1, z, 'yellow_concrete');
  /* 灯：跑道边灯、端灯（西绿东红）、滑行道蓝灯、PAPI */
  for (let x = 2; x < W; x += 6) { v.set(x, 0, RZ - 5, 'orange_light', 'carpet'); v.set(x, 0, RZ + 4, 'orange_light', 'carpet'); }
  for (let z = RZ - 3; z <= RZ + 2; z++) { v.set(0, 0, z, 'green_light', 'carpet'); v.set(W - 1, 0, z, 'red_light', 'carpet'); }
  for (let x = 6; x <= 58; x += 8) { v.set(x, 0, TZ - 3, 'blue_light', 'carpet'); v.set(x, 0, TZ + 2, 'blue_light', 'carpet'); }
  for (let k = 0; k < 4; k++) v.set(9 + k, 0, RZ + 5, k < 2 ? 'sea_lantern' : 'red_light', 'carpet');
  /* 航站楼（临路）：空侧整面幕墙、陆侧白墙与玻璃门、平屋顶 + 三段天窗、陆侧雨棚 */
  v.walls(8, 0, 1, 46, 4, 7, 'white_concrete');
  for (let x = 9; x <= 45; x++) for (let y = 0; y <= 4; y++) v.set(x, y, 7, (x - 8) % 6 === 0 ? 'white_concrete' : 'glass_curtain');
  for (const xa of [14, 26, 38]) for (let x = xa; x <= xa + 3; x++) for (const y of [0, 1]) v.set(x, y, 1, 'glass_door');
  for (let x = 9; x <= 45; x++) if ((x - 8) % 6 !== 0) v.set(x, 3, 1, 'glass_curtain');
  v.box(8, 5, 1, 46, 5, 7, 'white_concrete', 'slab');
  for (const xa of [10, 23, 36]) for (let x = xa; x <= xa + 9; x++) for (let z = 3; z <= 5; z++) v.set(x, 5, z, 'glass_blue', 'slab');
  for (let x = 10; x <= 44; x++) v.set(x, 2, 0, 'white_concrete', 'slab');
  for (let x = 10; x <= 44; x += 6) v.box(x, 0, 0, x, 1, 0, 'iron', 'post');
  /* 三座登机廊桥（接在客机左前舱门） */
  for (const gx of VX_AP.gates) {
    const cx = Math.round(xv(gx)) - 1, bx = cx - 2;
    for (let z = 8; z <= 10; z++) v.set(bx, 2, z, 'light_gray_concrete');
    v.set(bx + 1, 2, 10, 'light_gray_concrete');
    v.box(bx, 0, 10, bx, 1, 10, 'iron', 'post');
  }
  /* 塔台 */
  v.box(1, 0, 2, 4, 1, 5, 'white_concrete');
  v.box(2, 2, 3, 3, 12, 4, 'white_concrete');
  v.box(1, 13, 2, 4, 13, 5, 'quartz');
  v.walls(1, 14, 2, 4, 14, 5, 'glass_blue');
  v.box(1, 15, 2, 4, 15, 5, 'blue_concrete', 'slab');
  v.set(2, 16, 3, 'red_light', 'lantern');
  /* 油罐 */
  for (const cz of [12, 17]) for (let y = 0; y <= 3; y++) vxDisc(v, 3.5, cz + 0.5, 2.1, y, y === 3 ? 'light_gray_concrete' : 'white_concrete', y === 3 ? 'slab' : 'full');
  /* 机库（门朝滑行道）*/
  v.walls(50, 0, 9, 62, 5, 20, 'light_gray_concrete');
  for (let x = 52; x <= 60; x++) for (let y = 0; y <= 4; y++) v.set(x, y, 20, 'garage_door');
  for (let k = 0; k <= 3; k++) for (let x = 50; x <= 62; x++) { v.set(x, 6 + k, 9 + k, 'iron', 'stair', 2); v.set(x, 6 + k, 20 - k, 'iron', 'stair', 0); }
  for (let x = 50; x <= 62; x++) for (let z = 13; z <= 16; z++) v.set(x, 10, z, 'iron', 'slab');
  /* 停车场 + 汽车 + 绿篱 */
  for (let x = 49; x <= 62; x++) for (let z = 1; z <= 7; z++) v.set(x, -1, z, (z === 4) ? 'court_line' : 'asphalt');
  const cars = ['red_concrete', 'blue_concrete', 'yellow_concrete', 'white_concrete', 'gray_concrete', 'wool_green'];
  for (let k = 0; k < 6; k++) for (const z0 of [1, 6]) { const x = 50 + k * 2, c = cars[(k + z0) % cars.length]; v.set(x, 0, z0, c, 'slabT'); v.set(x, 0, z0 + (z0 === 1 ? 1 : -1), c, 'slabT'); }
  for (let z = 1; z <= 7; z++) v.set(48, 0, z, 'hedge');
  for (const z of [1, 7]) tree(v, R, 47, 0, z, 3, 1.3, 'leaves_bright', 'birch_log');
  /* 风向袋、导航天线 */
  v.box(50, 0, TZ + 4, 50, 3, TZ + 4, 'iron', 'post'); v.set(51, 3, TZ + 4, 'wool_orange', 'slab');
  for (let k = 0; k < 5; k++) v.set(26 + k * 2, 0, TZ + 5, 'iron', 'post');
  /* ghost 客机：两架靠桥、一架在跑道上起飞滑跑（游戏里是动态航班） */
  const planes = Vox();
  for (const [gi, liv] of [[0, 'red_concrete'], [2, 'blue_concrete']]) {
    const cx = Math.round(xv(VX_AP.gates[gi])) - 1, nz = Math.round(PZ) - 4;
    vxPlane(planes, (a, b) => [cx + a, nz + b], 0, liv);
  }
  vxPlane(planes, (a, b) => [24 - b, RZ - 1 + a], 0, 'wool_green');
  return { v, anims: [{ vox: planes, kind: 'ghost', pivot: [0, 0, 0] }] };
}

const POWER_COAL_MODELS = [{ key: 'coal', era: '设施', name: '火电厂', lv: '开局可建 · 供电 2400', build: powerCoal,
  desc: '灰色锅炉房配两根红砖烟囱（游戏里会冒烟），旁边是煤堆、输煤皮带和变压器。电力足但污染重，别建在住宅上风口。' }];
const POWER_WIND_MODELS = [{ key: 'wind', era: '设施', name: '风电塔', lv: '开局可建 · 供电 600', build: powerWind,
  desc: '白色塔筒腰上一道红环，机舱顶亮着航空障碍灯，三片叶片迎风转动；故障检修时叶片会停下。' }];
const WATER_PLANT_MODELS = [{ key: 'water', era: '设施', name: '水厂', lv: '开局可建 · 供水 2400', build: waterPlant,
  desc: '前排两格沉淀池，刮泥桥在水面上缓缓旋转；后排是蓝顶泵房和四脚铁架托起的蓝色水塔。' }];
const SOLAR_MODELS = [{ key: 'solar', era: '设施', name: '太阳能电站', lv: 'Lv4 解锁 · 供电 1800', build: solarFarm,
  desc: '三排朝南倾斜的光伏板立在铁架上，板间留出检修通道，逆变器的绿色指示灯常亮。清洁、不会故障。' }];
const LANDMARK_MODELS = [{ key: 'landmark', era: '地标', name: '观光塔', lv: 'Lv5 解锁 · 全城最高', build: landmarkTower,
  desc: '四条白色塔腿从广场四角向核心筒收拢，玻璃电梯井直通明珠观景球和空中观景台，外圈光环缓缓自转，塔尖亮着航空障碍灯。' }];
const SPACEPORT_MODELS = [{ key: 'spaceport', era: '远航', name: '宇宙穿梭站', lv: 'Lv7 解锁 · 定期发射火箭', build: spaceport,
  desc: '发射台被黄色警戒圈和警示条围住，红色勤务塔伸出两道摆臂，导流槽通向一侧。后排是燃料球罐和消音水塔，前排是控制中心（雷达转动）和高大的总装厂房。' }];
const AIRPORT_MODELS = [{ key: 'airport', era: '远航', name: '国际机场', lv: 'Lv6 解锁 · 航班起降', build: airport,
  signs: [['airportName', 27, 3.8, 0.8, 10, 1.4, Math.PI]],
  desc: '临路的航站楼一面是玻璃门和雨棚，另一面整面幕墙，三座廊桥伸向停机位。往外依次是黄色引导线的滑行道和贯穿 8 格的跑道，配有边灯、斑马线和进近指示灯；一侧是塔台和油罐，另一侧是机库和停车场。' }];

var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.power_coal = POWER_COAL_MODELS;
VOXEL_MODELS.power_wind = POWER_WIND_MODELS;
VOXEL_MODELS.water_plant = WATER_PLANT_MODELS;
VOXEL_MODELS.solar = SOLAR_MODELS;
VOXEL_MODELS.landmark = LANDMARK_MODELS;
VOXEL_MODELS.spaceport = SPACEPORT_MODELS;
VOXEL_MODELS.airport = AIRPORT_MODELS;
