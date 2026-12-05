/* ============================================================
 * 方块市长 BLOCK MAYOR —— system.js
 * 游戏配置数据：地图、工具、建筑、经济、灾害、成就
 * 纯数据 + 常量，不依赖任何引擎
 * ============================================================ */
'use strict';

/* ---------- 地图 ---------- */
const MAP_W = 64;
const MAP_H = 64;
const TILE_COUNT = MAP_W * MAP_H;
const START_MONEY = 22000;

/* ---------- 地形类型 ---------- */
const T_GRASS = 0, T_WATER = 1, T_TREE = 2;

/* ---------- 分区类型 ---------- */
const Z_NONE = 0, Z_RES = 1, Z_COM = 2, Z_IND = 3;
const ZONE_NAME = ['—', TR('住宅'), TR('商业'), TR('工业')];

/* ---------- 速度档位（0=暂停） ---------- */
/* 1x 下一"月"的秒数，同时是一昼夜视觉循环时长 */
/* 1x 下一"月"的现实秒数（月结算、人口增长、收支、季节的节奏）。昼夜与月份分开：
   昼夜循环时长另由 DAY_SECONDS 默认值 + ⚙️ 设置（UI.settings.dayLen）决定 */
const MONTH_SECONDS = 24;
/* 1x 下一个昼夜循环的现实秒数（默认值，视觉用） */
const DAY_SECONDS = 60;

/* ---------- 工具定义（可建造项） ---------- */
/* shape: 'road' 拖画 | 'zone' 涂色 | 'building' 单点 | 'bulldoze' 推平 */
/* 占地分级（统一规则：越重要、服务越大，占地越大）
     1×1 公用设施：火电厂 / 风电塔 / 水厂 / 太阳能
     2×2 小型：警察局 / 消防局 / 观光塔
     3×3 中型：学校 / 医院 / 中央广场 / 市政厅 / 穿梭站
     4×4 大型：公园
     8×6 特大：国际机场（跑道 8 格长） */
/* footprint(w,h,ax,ay)：以锚点为前缘，向图内（负 y）延伸的多格占地 */
function footprint(w, h, ax, ay) {
  const out = [];
  for (let dy = -ay; dy < h - ay; dy++)
    for (let dx = -ax; dx < w - ax; dx++) out.push([dx, dy]);
  return out;
}
/* 占地包围盒：foot = [[dx,dy],…] → { minX,maxX,minY,maxY, w,h, cx,cy }（cx/cy 为几何中心偏移，可为 .5） */
function footBounds(foot) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [fx, fy] of foot) {
    if (fx < minX) minX = fx; if (fx > maxX) maxX = fx;
    if (fy < minY) minY = fy; if (fy > maxY) maxY = fy;
  }
  return { minX, maxX, minY, maxY, w: maxX - minX + 1, h: maxY - minY + 1, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}
const FOOT_HALL = footprint(3, 3, 1, 2);
const TOOLS = {
  inspect:   { id: 'inspect',   name: TR('浏览'),   shape: 'inspect',  cost: 0,    desc: TR('查看城市：左键拖动平移，右键旋转，滚轮缩放'), key: 'i' },
  road:      { id: 'road',      name: TR('道路'),   shape: 'road',     cost: 12,   desc: TR('拖画铺设。城市血脉：连通建筑、输送水电、承载车流'), key: '1' },
  bridge:    { id: 'bridge',    name: TR('桥梁'),   shape: 'road',     cost: 60,   desc: TR('跨河道路，造价高昂。天堑变通途'), key: '2' },
  bulldoze:  { id: 'bulldoze',  name: TR('推土机'), shape: 'bulldoze', cost: 4,    desc: TR('拆除建筑/分区/道路/树木，清理废墟'), key: '0' },
  zoneR:     { id: 'zoneR',     name: TR('住宅区'), shape: 'zone',     cost: 8,    zone: Z_RES, color: '#59d95c', desc: TR('市民的家。需要邻路+水电才会长出楼房'), key: 'q' },
  zoneC:     { id: 'zoneC',     name: TR('商业区'), shape: 'zone',     cost: 8,    zone: Z_COM, color: '#4aa8ff', desc: TR('商店与写字楼，提供岗位与商业税'), key: 'w' },
  zoneI:     { id: 'zoneI',     name: TR('工业区'), shape: 'zone',     cost: 8,    zone: Z_IND, color: '#e8c840', desc: TR('工厂岗位多、税基厚，但污染重，请远离住宅'), key: 'e' },
  power_coal:{ id: 'power_coal',name: TR('火电厂'), shape: 'building', cost: 1200, upkeep: 45, power: 2400, pollution: 7, desc: TR('供应 2400 电力，重污染，别建在上风口住宅旁'), key: 'a' },
  power_wind:{ id: 'power_wind',name: TR('风电塔'), shape: 'building', cost: 700,  upkeep: 15, power: 600,  desc: TR('清洁能源，供电 600，无污染'), key: 's' },
  water_plant:{id: 'water_plant',name: TR('水厂'),  shape: 'building', cost: 900,  upkeep: 28, water: 2400, desc: TR('供应 2400 供水'), key: 'd' },
  school:    { id: 'school',    name: TR('学校'),   shape: 'building', cost: 700,  upkeep: 32, radius: 11, service: 'edu',    footprint: footprint(3, 3, 1, 2), desc: TR('3×3 校园。覆盖半径内住宅获得教育加成；外观随城市时代升级（茅草校舍 → 红砖学堂 → 现代校园 → 未来学院）'), key: 'z' },
  hospital:  { id: 'hospital',  name: TR('医院'),   shape: 'building', cost: 850,  upkeep: 38, radius: 11, service: 'health', footprint: footprint(3, 3, 1, 2), desc: TR('3×3 医院。覆盖半径内住宅获得医疗加成，抵御疫情；外观随城市时代升级（卫生所 → 社区医院 → 现代医院 → 医疗中心）'), key: 'x' },
  police:    { id: 'police',    name: TR('警察局'), shape: 'building', cost: 550,  upkeep: 26, radius: 13, service: 'safety', footprint: footprint(2, 2, 1, 1), desc: TR('2×2 警局。降低犯罪，提升安全；外观随城市时代升级（岗哨 → 警察所 → 警察局 → 安全中心）'), key: 'c' },
  fire:      { id: 'fire',      name: TR('消防局'), shape: 'building', cost: 600,  upkeep: 26, radius: 13, service: 'firecover', footprint: footprint(2, 2, 1, 1), desc: TR('2×2 消防局。扑灭火灾、阻止蔓延，没它火会烧连营；外观随城市时代升级（救火会 → 消防局 → 消防站 → 应急中心）'), key: 'v' },
  park:      { id: 'park',      name: TR('公园'),   shape: 'building', cost: 1500, upkeep: 28, radius: 9,  service: 'leisure', footprint: footprint(4, 4, 1, 3), desc: TR('4×4 公园，提升周边休闲度与地价；外观随城市时代升级（村头林地 → 街心公园 → 城市公园 → 生态穹顶公园）'), key: 'b' },
  plaza:     { id: 'plaza',     name: TR('中央广场'), shape: 'building', cost: 900,  upkeep: 14, radius: 12, service: 'leisure', levelReq: 3, footprint: footprint(3, 3, 1, 2), desc: TR('3×3 广场，强力休闲 + 地价光环（Lv3 解锁）；外观随城市时代升级（喷泉广场 → 市民广场 → 全息广场）'), key: 'g' },
  solar:     { id: 'solar',     name: TR('太阳能'), shape: 'building', cost: 1600, upkeep: 22, power: 1800, levelReq: 4, desc: TR('清洁发电 1800，无污染不会故障（Lv4 解锁）'), key: 'n' },
  landmark:  { id: 'landmark',  name: TR('观光塔'), shape: 'building', cost: 2600, upkeep: 45, radius: 18, service: 'leisure', levelReq: 5, footprint: footprint(2, 2, 1, 1), desc: TR('2×2 城市地标：超大休闲覆盖，全体市民骄傲（Lv5 解锁）'), key: 'm' },
  airport:   { id: 'airport',   name: TR('国际机场'), shape: 'building', cost: 8000, upkeep: 150, jobs: 80, power: 150, water: 100, footprint: footprint(8, 6, 3, 0), levelReq: 6, desc: TR('8×6 航空枢纽：80 航空岗位 + 每月旅游收入 ¥260（Lv6 解锁）。临路一排是航站楼与塔台，往里依次是 3 个停机位、滑行道、整条跑道；客机降落→滑行→靠桥停靠→推出→起飞'), key: 'j' },
  spaceport: { id: 'spaceport', name: TR('穿梭站'), shape: 'building', cost: 15000, upkeep: 260, jobs: 45, power: 220, water: 130, levelReq: 7, footprint: footprint(3, 3, 1, 2), desc: TR('3×3 宇宙穿梭站：45 岗位 + 每月星际旅游收入 ¥520，定期火箭发射（Lv7 解锁）'), key: 'k' },
};
const TOOL_GROUPS = [
  { name: TR('视图'), ids: ['inspect'] },
  { name: TR('交通'), ids: ['road', 'bridge', 'bulldoze'] },
  { name: TR('分区'), ids: ['zoneR', 'zoneC', 'zoneI'] },
  { name: TR('公用'), ids: ['power_coal', 'power_wind', 'water_plant', 'solar'] },
  { name: TR('民生'), ids: ['school', 'hospital', 'police', 'fire', 'park', 'plaza', 'landmark'] },
  { name: TR('远航'), ids: ['airport', 'spaceport'] },
];
/* 工具与分类图标（工具栏/图鉴/帮助统一取用） */
const TOOL_ICONS = {
  inspect: '👁️', road: '🛣️', bridge: '🌉', bulldoze: '💥',
  zoneR: '🏘️', zoneC: '🏬', zoneI: '🏭',
  power_coal: '⚡', power_wind: '🌀', water_plant: '💧', solar: '🔆',
  school: '🏫', hospital: '🏥', police: '🚓', fire: '🚒', park: '🌳',
  plaza: '⛲', landmark: '🗼', airport: '✈️', spaceport: '🚀',
};
for (const k in TOOL_ICONS) if (TOOLS[k]) TOOLS[k].icon = TOOL_ICONS[k];
/* 分组图标按顺序对应 TOOL_GROUPS（组名会随语言翻译，不能当键） */
const GROUP_ICONS = ['👁️', '🛣️', '🏘️', '⚡', '🏫', '✈️'];
TOOL_GROUPS.forEach((g, i) => { g.icon = GROUP_ICONS[i] || '▪'; });

/* ---------- 城市进化等级 ---------- */
const CITY_LEVELS = [
  { lv: 1, pop: 0,    name: TR('荒野营地'),   unlock: '' },
  { lv: 2, pop: 100,  name: TR('成长村庄'),   unlock: TR('规划权扩展') },
  { lv: 3, pop: 400,  name: TR('繁华小镇'),   unlock: TR('路灯点亮 · 中央广场') },
  { lv: 4, pop: 1200, name: TR('现代都市'),   unlock: TR('道路升级 · 太阳能电厂') },
  { lv: 5, pop: 3000, name: TR('国际大都会'), unlock: TR('观光塔地标 · 摩天大楼时代') },
  { lv: 6, pop: 6000, name: TR('航空时代'),   unlock: TR('国际机场 · 航班起降') },
  { lv: 7, pop: 12000, name: TR('星际时代'),  unlock: TR('宇宙穿梭站 · 火箭发射') },
];
/* 公共建筑时代：随城市等级换外观，已建成的建筑一起换装（只改外观，不改玩法与存档） */
const ERAS = [
  { name: TR('草创'), icon: '🛖', from: 1 },   // Lv1-2 荒野营地 / 成长村庄：茅草、原木
  { name: TR('小镇'), icon: '🏘️', from: 3 },   // Lv3 繁华小镇：红砖、瓦顶
  { name: TR('现代'), icon: '🏙️', from: 4 },   // Lv4-5 现代都市 / 国际大都会：玻璃、钢结构
  { name: TR('未来'), icon: '🛸', from: 6 },   // Lv6-7 航空 / 星际时代：白色流线、悬浮光环、霓虹
];
function cityEra(level) { return level >= 6 ? 3 : level >= 4 ? 2 : level >= 3 ? 1 : 0; }
/* 随城市时代换外观的公共建筑（体素模型按 cityEra 选，跨时代时放彩屑；市政厅另按城市时代） */
const ERA_TYPES = new Set(['school', 'hospital', 'police', 'fire', 'park', 'plaza']);

const DEMOTE_RATIO = 0.85;   // 人口跌破升级线的 85% 才降级
const LEVEL_ICONS = ['🏕️', '🏡', '🏙️', '🌆', '🌃', '🛫', '🚀'];

/* ---------- 分区长出的楼房（等级数据） ---------- */
/* power/water = 每月耗用量；R 住房 = 人口容量，C/I = 岗位容量 */
const ZONE_BUILDINGS = {
  R: [
    { level: 1, name: TR('小屋'),   pop: 6,  power: 14, water: 14, pollution: 0 },
    { level: 2, name: TR('公寓'),   pop: 15, power: 28, water: 28, pollution: 0, minLand: 45 },
    { level: 3, name: TR('高层住宅'), pop: 30, power: 52, water: 52, pollution: 0, minLand: 70 },
    { level: 4, name: TR('摩天住宅'), pop: 80, power: 95, water: 90, pollution: 0, minLand: 85 },
  ],
  C: [
    { level: 1, name: TR('小商铺'), jobs: 5,  power: 12, water: 10, pollution: 0 },
    { level: 2, name: TR('商场'),   jobs: 13, power: 26, water: 20, pollution: 0, minLand: 45 },
    { level: 3, name: TR('写字楼'), jobs: 24, power: 46, water: 34, pollution: 0, minLand: 70 },
    { level: 4, name: TR('摩天商厦'), jobs: 55, power: 85, water: 62, pollution: 0, minLand: 85 },
  ],
  I: [
    { level: 1, name: TR('小作坊'), jobs: 6,  power: 24, water: 18, pollution: 3 },
    { level: 2, name: TR('工厂'),   jobs: 14, power: 48, water: 34, pollution: 4.5, minLand: 40 },
    { level: 3, name: TR('重工业园'), jobs: 26, power: 88, water: 60, pollution: 7, minLand: 60 },
    { level: 4, name: TR('科技园'), jobs: 48, power: 115, water: 78, pollution: 3, minLand: 80 },
  ],
};

/* ---------- 经济 ---------- */
const ECON = {
  taxDefault: 9,                            // 税率 %（滑杆 0~20 见 index.html），9% 为心理平衡点
  incomeResPerPop: 0.15,                    // 月收入 = 人口 × 税率 × 系数
  incomeComPerJob: 0.20,
  incomeIndPerJob: 0.16,
  roadUpkeep: 0.4,                          // 每块道路月维护
  workforceRate: 0.55,                      // 人口中劳动人口比例
  happyTaxNeutral: 9,                       // 税率幸福度锚点
  growthBase: 3, growthPerPop: 0.004, growthMax: 9, // 每月新楼/升级上限
  upgradePerMonth: 3,                       // 有空地时每类每月升级 = round(需求 × 3)，至少 1 座（需求 > 0）
  abandonMonths: 3,                         // 持续苦闷几个月后废弃
  ruinAfterAbandon: 3,                      // 废弃后几个月变废墟
};

/* ---------- 覆盖服务权重（幸福度满贡献） ---------- */
const SERVICE_WEIGHT = { edu: 16, health: 16, safety: 12, leisure: 12 };
const PENALTY = {
  pollution: 22,     // 住宅受污染最大扣减
  crime: 14,
  congestion: 22,    // 平均拥堵最大扣减
  unemployment: 26,
  shortage: 18,      // 水电短缺最大扣减
  outbreak: 10,
  bankrupt: 12,
};

/* ---------- 灾害 ---------- */
const DISASTER = {
  fireChance: 0.03,           // 每月基础起火概率（有建筑时）
  fireIndustryMul: 2.2,       // 工业楼起火权重倍数
  fireSpread: 0.28,           // 无消防覆盖时向邻楼蔓延概率/月
  fireBurnMonths: 3,          // 烧毁成废墟所需月数（留出建消防局的反应时间）
  extinguishCovered: 0.8,     // 有消防覆盖时当月扑灭概率
  outageChance: 0.03,         // 电厂故障概率
  outageMonths: [1, 2],       // 故障持续 1~2 个月
  outbreakChance: 0.03,       // 疫情概率（医疗覆盖<0.35 且人口>300 才可能）
  outbreakMonths: [2, 3],
};

/* ---------- 成就 ---------- */
const ACHIEVEMENTS = [
  { id: 'pop100',    name: TR('初出茅庐'), desc: TR('人口达到 100'),               bonus: 300,  check: c => c.stats.pop >= 100 },
  { id: 'pop500',    name: TR('小镇烟火'), desc: TR('人口达到 500'),               bonus: 1000, check: c => c.stats.pop >= 500 },
  { id: 'pop2000',   name: TR('都市之光'), desc: TR('人口达到 2000'),              bonus: 3000, check: c => c.stats.pop >= 2000 },
  { id: 'pop5000',   name: TR('大都会'),   desc: TR('人口达到 5000'),              bonus: 8000, check: c => c.stats.pop >= 5000 },
  { id: 'happy80',   name: TR('宜居之城'), desc: TR('幸福度 ≥ 80（人口≥300）'),    bonus: 2000, check: c => c.stats.pop >= 300 && c.happiness >= 80 },
  { id: 'edu3',      name: TR('学区房'),   desc: TR('建成 3 所学校'),              bonus: 800,  check: c => c.countByType('school') >= 3 },
  { id: 'med3',      name: TR('白衣天使'), desc: TR('建成 3 所医院'),              bonus: 800,  check: c => c.countByType('hospital') >= 3 },
  { id: 'jobs90',    name: TR('安居乐业'), desc: TR('就业率 ≥ 90%（人口≥800）'),   bonus: 1500, check: c => c.stats.pop >= 800 && c.stats.employment >= 0.9 },
  { id: 'budget12',  name: TR('财政盈余'), desc: TR('连续 12 个月预算盈余'),       bonus: 2000, check: c => c.surplusStreak >= 12 },
  { id: 'bridge1',   name: TR('天堑变通途'), desc: TR('建成第一座桥梁'),           bonus: 500,  check: c => c.bridgeBuilt },
  { id: 'firehero',  name: TR('消防卫士'), desc: TR('扑灭一场火灾且未蔓延'),       bonus: 1000, check: c => c.fireExtinguishedClean },
  { id: 'power5',    name: TR('电力充足'), desc: TR('建成 5 座发电设施'),          bonus: 800,  check: c => c.countByType('power_coal') + c.countByType('power_wind') + c.countByType('solar') >= 5 },
  { id: 'lv4',       name: TR('现代都市'), desc: TR('城市进化到 Lv4 现代都市'),    bonus: 4000, check: c => c.level >= 4 },
  { id: 'lv5',       name: TR('大都会时代'), desc: TR('城市进化到 Lv5 国际大都会'), bonus: 12000, check: c => c.level >= 5 },
  { id: 'sky1',      name: TR('摩天天际线'), desc: TR('出现第一栋摩天大楼（Lv4 建筑）'), bonus: 2500, check: c => c.hasL4Building },
  { id: 'lv6',       name: TR('航空时代'), desc: TR('城市进化到 Lv6 航空时代'),    bonus: 20000, check: c => c.level >= 6 },
  { id: 'airport1',  name: TR('连接世界'), desc: TR('建成国际机场'),               bonus: 3000, check: c => c.countByType('airport') >= 1 },
  { id: 'lv7',       name: TR('星际时代'), desc: TR('城市进化到 Lv7 星际时代'),    bonus: 50000, check: c => c.level >= 7 },
  { id: 'space1',    name: TR('飞向星辰'), desc: TR('建成宇宙穿梭站'),             bonus: 8000, check: c => c.countByType('spaceport') >= 1 },
];

/* ---------- 车辆 ---------- */
const TRAFFIC = {
  maxCars: 120,
  carPerPop: 0.06,          // 目标车辆数 ≈ 人口×系数
  tileCapacity: 3,          // 每路块容量
  congestionSlow: 0.28,     // 拥堵最低速度系数
  laneOffset: 0.16,         // 右行车道偏移（格）
  carSpeed: 2.6,            // 格/秒（1x）
};

/* ---------- 四季 ---------- */
const SEASONS = [
  { name: TR('春'), icon: '🌸', happyMod: 3,  weather: { rain: 0.28, fog: 0.10 } },
  { name: TR('夏'), icon: '☀️', happyMod: 0,  weather: { rain: 0.22, fog: 0.04 } },
  { name: TR('秋'), icon: '🍂', happyMod: 2,  weather: { rain: 0.18, fog: 0.22 } },
  { name: TR('冬'), icon: '❄️', happyMod: -3, weather: { rain: 0, snow: 0.38, fog: 0.14 } },
];

/* ---------- 天气 ---------- */
const WEATHER_INFO = {
  clear: { name: TR('晴'), icon: '☀️', trafficMul: 1,    fog: 1,    gray: 0,    sun: 1,    happyMod: 0 },
  rain:  { name: TR('雨'), icon: '🌧️', trafficMul: 0.85, fog: 1.7,  gray: 0.45, sun: 0.62, happyMod: -1 },
  snow:  { name: TR('雪'), icon: '🌨️', trafficMul: 0.7,  fog: 1.5,  gray: 0.32, sun: 0.82, happyMod: 2 },
  fog:   { name: TR('雾'), icon: '🌫️', trafficMul: 0.8,  fog: 5.2,  gray: 0.6,  sun: 0.7,  happyMod: -1 },
};

/* ---------- 远航（机场/穿梭站） ---------- */
const AVIATION = {
  incomeAirport: 260,        // 每月旅游收入/机场（需通电通水）
  incomeSpaceport: 520,      // 每月星际旅游收入/穿梭站
  maxPlanes: 6,              // 同屏飞机上限（3 架停机位 + 空中/滑行）
  spawnEvery: 5,             // 两次起降之间至少间隔（秒）；跑道/滑行道同一时间只给一架飞机用
  minPark: 12,               // 靠桥停留至少（秒）后才推出起飞
  cruiseY: 4.4,              // 巡航高度
  speed: 5.5,                // 巡航速度（格/秒）
  taxiSpeed: 0.9,            // 滑行速度
  rotateSpeed: 3.0,          // 起飞抬轮速度
  approachSpeed: 3.6,        // 进近速度
  groundY: 0.2,              // 机身中心离地高度（地面滑行时）
  turnRate: 3.0,             // 地面转向角速度（弧度/秒）
};
/* 机场 8×6 布局（本地坐标：机场中心为原点，|x|≤4、|z|≤3，-z 一排临路）——buildings.js 造型与 traffic.js 航班共用 */
const AIRPORT_GATES = [-2.6, -1.0, 0.6];   // 3 个机位的 x
const AIRPORT_PARK_Z = -1.1;               // 停靠时机身中心 z（机头朝航站楼）
const AIRPORT_TAXI_Z = 0.5;                // 滑行道中心线
const AIRPORT_RUN_Z = 2.0;                 // 跑道中心线
const ROCKET = {
  launchEvery: 42,           // 发射周期秒
  ascendTime: 5,             // 上升耗时
  hideTime: 9,               // 升空后隐藏秒数
};

/* ---------- 调色板（world.js 渲染用） ---------- */
/* 调色板：只有小地图取色走这里；其余颜色都直接写在各自的材质 / 建筑原型里 */
const PALETTE = {
  minimap: { grass: '#79b354', water: '#3f7fbf', tree: '#3d7a33', road: '#8b8f95',
             R: '#3faf49', C: '#3f8fd9', I: '#c9a52f', bld: '#d8d3c8', ruin: '#555', burning: '#ff7030' },
};

/* ---------- 颜色工具 ---------- */
const _colorCache = {};
function _COLORS(hex) {
  let c = _colorCache[hex];
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = _colorCache[hex] = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  return c;
}
function _hexRgb(hex) { const c = _COLORS(hex); return [c[0] * 255, c[1] * 255, c[2] * 255]; }
function _rgbHex(r, g, b) {
  const h = v => ('0' + Math.round(clamp(v, 0, 255)).toString(16)).slice(-2);
  return '#' + h(r) + h(g) + h(b);
}
function _mixHex(h1, h2, f) {
  const a = _hexRgb(h1), b = _hexRgb(h2);
  return _rgbHex(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
}
function _dim(hex, k) { const c = _hexRgb(hex); return _rgbHex(c[0] * k, c[1] * k, c[2] * k); }
function _mix(h1, h2, f) { return _mixHex(h1, h2, f); }
function _hex4(hex) { return hex + 'ff'; }
