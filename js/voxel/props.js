/* 方块市长 · 街道小品：路灯 / 车辆 / 市民（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 街道小品：路灯（四个时代）/ 车辆（五种车型）/ 市民（方块人形）
 * 依赖 school.js 的 Vox。路灯与车辆是细一级的体素（路灯 1/32 格、车辆 1/20 格），由 World 按模板实例绘制；
 * 市民是 7 个方盒拼的人形（头 / 头发 / 身体 / 双臂 / 双腿，经典方块人比例），四肢随走路摆动。
 * ============================================================ */
const LAMP_SCALE = 1 / 32;        // 路灯体素 = 1/32 格
const VEH_SCALE = 1 / 20;         // 车辆体素 = 1/20 格

/* ---------- 路灯：锚点 (ax, az) 是灯杆脚下中心（体素坐标，可为 .5），本地 +z 指向路中间 ---------- */
function lampVox(era) {
  const v = Vox();
  if (era === 0) {
    /* 草创：2×2 原木杆 + 横担 + 挂着的灯笼 */
    v.box(0, 0, 0, 1, 13, 1, 'oak_log');
    for (let z = 0; z <= 4; z++) v.set(0, 14, z, 'log_z'), v.set(1, 14, z, 'log_z');
    v.set(0, 13, 4, 'oak_fence', 'post'); v.set(1, 13, 4, 'oak_fence', 'post');
    v.box(0, 11, 3, 1, 12, 4, 'lantern');
    return { v, ax: 1, az: 1 };
  }
  if (era === 1) {
    /* 小镇：铸铁杆 + 三层底座 + 方形灯笼头 + 尖顶 */
    v.box(0, 0, 0, 2, 0, 2, 'dark_iron', 'slab');
    v.box(1, 0, 1, 1, 15, 1, 'dark_iron');
    v.box(0, 16, 0, 2, 16, 2, 'dark_iron', 'slab');
    v.box(0, 16, 0, 2, 18, 2, 'lantern');
    for (const [x, z] of [[0, 0], [2, 0], [0, 2], [2, 2]]) v.box(x, 16, z, x, 18, z, 'dark_iron');
    v.box(0, 19, 0, 2, 19, 2, 'dark_iron', 'slab');
    v.set(1, 19, 1, 'dark_iron'); v.set(1, 20, 1, 'gold', 'post');
    return { v, ax: 1.5, az: 1.5 };
  }
  if (era === 2) {
    /* 现代：灰色灯杆 + 悬臂 + LED 灯头 */
    v.box(0, 0, 0, 0, 17, 0, 'light_gray_concrete');
    for (let z = 0; z <= 5; z++) v.set(0, 18, z, 'light_gray_concrete', 'slab');
    v.box(0, 17, 4, 0, 17, 5, 'sea_lantern', 'slabT');
    return { v, ax: 0.5, az: 0.5 };
  }
  /* 未来：石英光柱 + 两道青色灯环 + 发光柱头 */
  v.box(0, 0, 0, 1, 15, 1, 'quartz');
  v.box(0, 5, 0, 1, 5, 1, 'cyan_light');
  v.box(0, 16, 0, 1, 17, 1, 'cyan_light');
  v.box(0, 18, 0, 1, 18, 1, 'quartz', 'slab');
  return { v, ax: 1, az: 1 };
}

/* ---------- 车辆：x 0..W-1（车宽）、z 0..L-1（车长，+z 是车头）、y 0 是车轮
   paint = 车漆（白色混凝土，按车辆颜色逐实例着色）；detail = 玻璃 / 轮胎 / 车灯 / 货厢等固定颜色 ---------- */
const VEH_PALETTE = ['#d94f4f', '#4f8fd9', '#e8c840', '#59c65c', '#eeeeee', '#8f6fd9', '#e07f30', '#555a66', '#2f3a4a', '#c04a8a'];
function vehVox(kind) {
  const r = vehVoxRaw(kind);
  for (const c of r.detail.m.values()) r.paint.set(c.x, c.y, c.z, null);   // 车灯 / 玻璃处不留车漆
  return r;
}
function vehVoxRaw(kind) {
  const P = Vox(), D = Vox();
  const W = 4;
  const wheels = (L, zs) => { for (const z of zs) for (const x of [0, W - 1]) D.set(x, 0, z, 'tire'); for (let z = 0; z < L; z++) for (let x = 1; x < W - 1; x++) P.set(x, 0, z, 'white_concrete', 'slabT'); };
  const lights = (L, y) => { for (const x of [0, W - 1]) { D.set(x, y, L - 1, 'sea_lantern'); D.set(x, y, 0, 'red_light'); } };
  if (kind === 'sedan' || kind === 'taxi') {
    const L = 7;
    wheels(L, [1, 5]);
    for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) P.set(x, 1, z, 'white_concrete');
    lights(L, 1);
    for (let z = 1; z <= 5; z++) for (let x = 0; x < W; x++) {
      const edge = x === 0 || x === W - 1 || z === 1 || z === 5;
      if (!edge) { P.set(x, 2, z, 'white_concrete'); continue; }
      const pillar = (x === 0 || x === W - 1) && (z === 1 || z === 5);
      if (pillar) P.set(x, 2, z, 'white_concrete'); else D.set(x, 2, z, 'dark_glass');
    }
    for (let z = 2; z <= 4; z++) for (let x = 0; x < W; x++) P.set(x, 3, z, 'white_concrete', 'slab');
    if (kind === 'taxi') { D.set(1, 3, 3, 'yellow_light', 'slab'); D.set(2, 3, 3, 'yellow_light', 'slab'); P.set(1, 3, 3, null); P.set(2, 3, 3, null); }
    return { paint: P, detail: D, W, L, fixed: kind === 'taxi' ? '#f2c230' : null };
  }
  if (kind === 'suv') {
    const L = 7;
    wheels(L, [1, 5]);
    for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) P.set(x, 1, z, 'white_concrete');
    lights(L, 1);
    for (let y = 2; y <= 3; y++) for (let z = 0; z <= 5; z++) for (let x = 0; x < W; x++) {
      const edge = x === 0 || x === W - 1 || z === 0 || z === 5;
      if (!edge) { P.set(x, y, z, 'white_concrete'); continue; }
      const pillar = (x === 0 || x === W - 1) && (z === 0 || z === 5 || z === 3);
      if (y === 3 && !pillar) D.set(x, y, z, 'dark_glass'); else P.set(x, y, z, 'white_concrete');
    }
    for (let z = 0; z <= 5; z++) for (let x = 0; x < W; x++) P.set(x, 4, z, 'white_concrete', 'slab');
    for (const z of [1, 4]) for (let x = 0; x < W; x++) D.set(x, 4, z, 'dark_iron', 'slab');
    return { paint: P, detail: D, W, L };
  }
  if (kind === 'van') {
    const L = 8;
    wheels(L, [1, 6]);
    for (let y = 1; y <= 3; y++) for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) P.set(x, y, z, 'white_concrete');
    lights(L, 1);
    for (let x = 0; x < W; x++) D.set(x, 3, L - 1, 'dark_glass');
    for (const x of [0, W - 1]) { D.set(x, 3, L - 2, 'dark_glass'); D.set(x, 2, 3, 'dark_iron'); }
    for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) P.set(x, 4, z, 'white_concrete', 'slab');
    return { paint: P, detail: D, W, L };
  }
  if (kind === 'bus') {
    const L = 12;
    wheels(L, [2, 9]);
    for (let y = 1; y <= 4; y++) for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) {
      const edge = x === 0 || x === W - 1 || z === 0 || z === L - 1;
      const band = y === 3 && edge && !(z === 0 && (x === 0 || x === W - 1));
      if (band || (y === 2 && z === L - 1 && x > 0 && x < W - 1)) D.set(x, y, z, 'dark_glass');
      else P.set(x, y, z, 'white_concrete');
    }
    lights(L, 1);
    for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) D.set(x, 5, z, 'light_gray_concrete', 'slab');
    D.set(1, 4, L - 1, 'orange_light'); D.set(2, 4, L - 1, 'orange_light');        // 线路牌
    return { paint: P, detail: D, W, L };
  }
  /* truck：前面驾驶室（车漆）+ 后面灰色货厢 */
  const L = 10;
  wheels(L, [1, 2, 8]);
  for (let y = 1; y <= 4; y++) for (let z = 0; z <= 6; z++) for (let x = 0; x < W; x++) D.set(x, y, z, y === 4 ? 'light_gray_concrete' : 'corrugated');
  for (let z = 0; z <= 6; z++) for (let x = 0; x < W; x++) D.set(x, 1, z, 'dark_iron');
  for (let y = 1; y <= 3; y++) for (let z = 7; z < L; z++) for (let x = 0; x < W; x++) {
    if (y === 3 && (z === L - 1 || ((x === 0 || x === W - 1) && z === 8))) D.set(x, y, z, 'dark_glass');
    else P.set(x, y, z, 'white_concrete');
  }
  for (const x of [0, W - 1]) { D.set(x, 1, L - 1, 'sea_lantern'); D.set(x, 1, 0, 'red_light'); }
  return { paint: P, detail: D, W, L };
}
const VEH_KINDS = ['sedan', 'taxi', 'suv', 'van', 'truck', 'bus'];
const VEH_WEIGHTS = [40, 10, 20, 12, 10, 8];
const VEH_NAMES = { sedan: '轿车', taxi: '出租车', suv: '越野车', van: '面包车', truck: '货车', bus: '公交车' };

/* ---------- 市民：方块人形（单位：像素，1 像素 = CZ_PX 格；脚底为原点，+z 面朝前） ---------- */
const CZ_PX = 0.0058;
const CZ_SKINS = ['#f2c9a0', '#e0b088', '#c68e62', '#8d5a3a'];
const CZ_HAIRS = ['#3a2a1e', '#6a4a2a', '#1e1e22', '#c8a060', '#a04a2a'];
const CZ_TOPS = ['#d95f5f', '#4f8fd9', '#e8c840', '#59b36a', '#b06ad9', '#2fb0b8', '#eeeeee', '#e07f30'];
const CZ_PANTS = ['#2f3f6a', '#3a3a40', '#5a4a3a', '#2a5a8a', '#6a6a70'];
/* 七个部件：[名称, 宽, 高, 深, 关节（x, y, z）, 摆动（0 不动 / 1 左臂右腿同相 / -1 反相）]；方盒以关节为顶部中心往下挂 */
const CZ_PARTS = [
  ['legL', 4, 12, 4, [-2, 12, 0], -1],
  ['legR', 4, 12, 4, [2, 12, 0], 1],
  ['body', 8, 12, 4, [0, 24, 0], 0],
  ['armL', 4, 12, 4, [-6, 24, 0], 1],
  ['armR', 4, 12, 4, [6, 24, 0], -1],
  ['head', 8, 8, 8, [0, 32, 0], 0],
  ['hair', 8.6, 2.6, 8.6, [0, 32.6, -0.3], 0],
];
function czColors(model) {
  const m = model >>> 0;
  return {
    legL: CZ_PANTS[m % CZ_PANTS.length], legR: CZ_PANTS[m % CZ_PANTS.length],
    body: CZ_TOPS[(m >> 2) % CZ_TOPS.length], armL: CZ_TOPS[(m >> 2) % CZ_TOPS.length], armR: CZ_TOPS[(m >> 2) % CZ_TOPS.length],
    head: CZ_SKINS[(m >> 5) % CZ_SKINS.length], hair: CZ_HAIRS[(m >> 7) % CZ_HAIRS.length],
  };
}
/* 预览 / 离线检查用：把人形拼成像素体素（1 体素 = 1 像素） */
function citizenVox(model, swing) {
  const v = Vox(), col = czColors(model), m = model >>> 0;
  const SK = 'cz_skin' + ((m >> 5) % CZ_SKINS.length), HR = 'cz_hair' + ((m >> 7) % CZ_HAIRS.length);
  const TP = 'cz_top' + ((m >> 2) % CZ_TOPS.length), PN = 'cz_pants' + (m % CZ_PANTS.length);
  for (const [k, w, h, d, [px, py, pz], sw] of CZ_PARTS) {
    if (k === 'hair') continue;
    const a = (swing || 0) * sw;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) for (let zz = 0; zz < d; zz++) {
      const ly = -yy - 0.5, lz = zz - d / 2 + 0.5;
      const y = py + ly * Math.cos(a) - lz * Math.sin(a), z = pz + ly * Math.sin(a) + lz * Math.cos(a);
      const blk = k === 'head' ? (yy < 2 || (zz === 0 && yy < 5) ? HR : (zz === d - 1 && yy === 4 && (xx === 1 || xx === 6)) ? 'cz_eye' : SK)
        : k === 'body' || k.startsWith('arm') ? (k.startsWith('arm') && yy >= 9 ? SK : TP) : (yy >= 10 ? 'cz_shoe' : PN);
      v.set(Math.round(px + xx - w / 2), Math.round(y), Math.round(z), blk);
    }
  }
  return { v, col };
}

/* ---------- 预览页：一段街道（四个时代），路灯 + 车辆 + 市民放在同一块 3×1 格的路上 ---------- */
function streetScene(era) {
  const v = Vox();
  /* 3 格长 × 2 格宽：中间一格是路，两侧各半格人行道 / 草地（建筑体素 1/8 格） */
  for (let x = 0; x < 24; x++) for (let z = 0; z < 16; z++) {
    const road = z >= 4 && z <= 11, curb = z === 3 || z === 12;
    const top = road ? (era >= 2 ? 'asphalt' : era === 1 ? 'cobble' : 'path') : curb ? (era >= 2 ? 'light_gray_concrete' : 'stone_bricks') : era >= 2 ? 'paving' : 'grass';
    v.set(x, -1, z, top); v.set(x, -2, z, 'dirt'); v.set(x, -3, z, 'stone');
  }
  if (era >= 2) for (let x = 0; x < 24; x += 4) { v.set(x, -1, 8, 'road_line'); v.set(x + 1, -1, 8, 'road_line'); }
  /* extras：别的体素比例的部件（预览页按 scale 缩放后摆进来）；坐标单位 = 建筑体素（1/8 格），y=0 是路面 */
  const extras = [];
  for (const [x, z, f] of [[4, 2.6, 1], [20, 2.6, 1], [12, 13.4, -1]]) { const L = lampVox(era); extras.push({ vox: L.v, scale: LAMP_SCALE, ax: L.ax, az: L.az, x, y: 0, z, fx: 0, fz: f }); }
  const cars = era === 0 ? [['van', 7, 6.6, 1, 0], ['sedan', 17, 9.4, -1, 2]] : era === 1 ? [['sedan', 6, 6.6, 1, 1], ['truck', 17, 9.4, -1, 7]]
    : era === 2 ? [['bus', 6, 6.6, 1, 4], ['taxi', 17, 9.4, -1, 0], ['suv', 22, 6.6, 1, 3]] : [['suv', 5, 6.6, 1, 8], ['sedan', 14, 9.4, -1, 5], ['taxi', 21, 6.6, 1, 0]];
  for (const [kind, x, z, f, ci] of cars) {
    const V = vehVox(kind);
    const color = V.fixed || VEH_PALETTE[ci % VEH_PALETTE.length];
    extras.push({ vox: V.paint, scale: VEH_SCALE, ax: V.W / 2, az: V.L / 2, x, y: 0, z, fx: f, fz: 0, tint: color });
    extras.push({ vox: V.detail, scale: VEH_SCALE, ax: V.W / 2, az: V.L / 2, x, y: 0, z, fx: f, fz: 0 });
  }
  for (const [x, z, m, sw] of [[9, 2.2, 3, 0.5], [10.5, 13.8, 70, -0.4], [15, 2.4, 141, -0.6], [3, 13.6, 222, 0.3]]) {
    const C = citizenVox(m, sw);
    extras.push({ vox: C.v, scale: CZ_PX, ax: 0, az: 0, x, y: 0, z, fx: 0, fz: z < 8 ? 1 : -1, citizen: C.col });
  }
  return { v, anims: [], extras };
}
const STREET_MODELS = [0, 1, 2, 3].map(e => ({
  key: 'street' + e, era: ['草创', '小镇', '现代', '航空'][e], name: ['原木灯笼', '铸铁街灯', '悬臂 LED 路灯', '石英光柱'][e] + '街景', build: () => streetScene(e),
  lv: ['Lv1–2 · 荒野营地 / 成长村庄', 'Lv3 · 繁华小镇', 'Lv4–5 · 现代都市 / 国际大都会', 'Lv6–7 · 航空时代 / 星际时代'][e],
  desc: ['原木灯杆挑着灯笼，土路上跑着面包车和小轿车。', '铸铁灯杆顶着方形灯笼头，石子路上有轿车和货车。',
    '灰色灯杆伸出悬臂，LED 灯头照着沥青路面的车道线；公交车、出租车和越野车各走各的车道。', '石英光柱带两道青色灯环，夜里整条街发出冷光。'][e] +
    ' 车辆有轿车、出租车、越野车、面包车、货车、公交车六种，颜色随机；市民是方块人形，走路时手脚前后摆动。',
}));
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.street = STREET_MODELS;

/* 市民像素方块（预览页 / 离线检查用；游戏里市民是着色方盒） */
(() => {
  const solid = h => () => { const c = TEX.hex(h), d = new Uint8ClampedArray(1024); for (let i = 0; i < 256; i++) { d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
    return { d, get() { return c; } }; };
  const add = (name, hex) => { TEX.P[name] = solid(hex); BLOCKS[name] = { all: name }; };
  CZ_SKINS.forEach((h, i) => add('cz_skin' + i, h)); CZ_HAIRS.forEach((h, i) => add('cz_hair' + i, h));
  CZ_TOPS.forEach((h, i) => add('cz_top' + i, h)); CZ_PANTS.forEach((h, i) => add('cz_pants' + i, h));
  add('cz_eye', '#2a3a6a'); add('cz_shoe', '#2a2420');
})();
