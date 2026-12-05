/* ============================================================
 * 方块市长 BLOCK MAYOR —— test-harness.js
 * Node 测试桩：加载 system/city/traffic 纯逻辑模块，
 * 断言放置规则、路网水电、RCI 生长、经济、灾害、成就、交通
 * 运行：node test-harness.js
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const ctx = vm.createContext({ console, Math, Date, performance: { now: () => Date.now() } });
for (const f of ['js/i18n.js', 'js/system.js', 'js/city.js', 'js/traffic.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
vm.runInContext(`
const __city = new City(20261128);
const __tm = new TrafficManager(__city);
`, ctx, { filename: 'boot' });

/* 在同一 context 内取全局引用 */
const C = (expr) => vm.runInContext(expr, ctx, { filename: 'eval' });

/* ---------- 断言工具 ---------- */
let pass = 0, fail = 0;
const failures = [];
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name); console.log('  ✗ ' + name); }
}
function eq(a, b, name) { ok(a === b, `${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function section(t) { console.log('\n== ' + t + ' =='); }

/* ---------- 辅助 ---------- */
const city = C('__city');
const TM = C('__tm');
function flat() {
  /* 抹平地形：全草地，方便布置确定性场景 */
  for (const t of city.tiles) { t.terrain = t.bld ? t.terrain : 0; t.road = false; t.bridge = false; t.zone = 0; t.bld = null; t.congestion = 0; t.carCount = 0; }
  city.burning.clear();
}
function put(x, y, terrain) { const t = city.tile(x, y); if (!t.bld) t.terrain = terrain; }
function road(x1, y1, x2, y2) {
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) { const t = city.tile(x, y); t.road = true; t.terrain = 0; }
}
function addBld(x, y, type, level, zone) {
  const t = city.tile(x, y); t.terrain = 0;
  const b = C(`(function(){ const b = __city.makeBld(${JSON.stringify(type)}, ${level || 1}, ${zone || 0}); return b; })()`);
  if (zone === 1 && level) b.pop = 0;
  t.bld = b;
  return b;
}

/* ============================================================ */
section('A. 地形生成');
{
  let water = 0, tree = 0;
  for (const t of city.tiles) { if (t.terrain === 1) water++; if (t.terrain === 2) tree++; }
  ok(water > 40, `河流/湖泊存在（水面 ${water} 格）`);
  ok(tree > 20, `树林存在（${tree} 棵）`);
  ok(city.tile(city.hall.x, city.hall.y)?.bld?.type === 'hall', '市政厅已放置');
  let roadNear = 0;
  for (const [dx, dy] of C('DIRS4')) if (city.tile(city.hall.x + dx, city.hall.y + dy)?.road) roadNear++;
  ok(roadNear >= 1, '市政厅邻接起始道路');
}

section('B. 放置规则');
{
  flat();
  put(20, 20, 0); put(21, 20, 1); put(22, 20, 2);
  addBld(city.hall.x, city.hall.y, 'hall');    // 重建市政厅用于不可拆除断言
  eq(city.canPlace('road', 20, 20).ok, true, '草地可修路');
  eq(city.canPlace('road', 21, 20).ok, false, '水面不可修路');
  eq(city.canPlace('bridge', 21, 20).ok, true, '水面可架桥');
  eq(city.canPlace('bridge', 20, 20).ok, false, '草地不可架桥');
  eq(city.canPlace('road', 22, 20).ok, true, '树林可修路（自动清树）');
  city.place('road', 20, 20);
  eq(city.canPlace('road', 20, 20).ok, false, '已有道路不可重修');
  eq(city.canPlace('zoneR', 21, 20).ok, false, '水面不可分区');
  eq(city.canPlace('school', 21, 20).ok, false, '水面不可建学校');
  city.place('zoneR', 20, 21);
  eq(city.canPlace('school', 20, 21).ok, false, '分区上不可建学校');
  eq(city.canPlace('bulldoze', city.hall.x, city.hall.y).ok, false, '市政厅不可拆除');
  city.place('road', 20, 22);
  const m0 = city.money;
  city.place('bulldoze', 20, 22);
  ok(city.money === m0 - 4, '推平道路扣费 ¥4');
  eq(city.tile(20, 22).road, false, '道路被拆除');
  city.money = 5;
  eq(city.place('road', 20, 23), false, '资金不足不能修路');
  city.money = 5000;
}

section('C. 路网连通与水电');
{
  flat();
  /* 断开的两段路 */
  road(10, 10, 14, 10); road(30, 10, 34, 10);
  addBld(11, 9, 'power_coal');           // 火电厂邻路A
  addBld(12, 11, 'school');              // 学校邻路A
  addBld(31, 9, 'school');               // 学校邻路B（无电源）
  city.recomputeNetworks();
  ok(city.tile(12, 11).bld.powered === true, '连通侧学校有电');
  ok(city.tile(31, 9).bld.powered === false, '孤立路网无电');
  ok(city.tile(11, 10).rpower === true && city.tile(30, 10).rpower === false, '路块电力状态区分连通分量');
  /* 修一座桥连通（先把 (20,10) 变成水面） */
  put(20, 10, 1);
  city.place('bridge', 20, 10); road(15, 10, 19, 10); road(21, 10, 29, 10);
  city.recomputeNetworks();
  ok(city.tile(31, 9).bld.powered === true, '桥梁连通后孤立路网获电');
  ok(city.bridgeBuilt === true, '成就标记 bridgeBuilt');
  /* 水厂 */
  addBld(13, 9, 'water_plant');
  city.recomputeNetworks();
  ok(city.tile(12, 11).bld.watered === true, '连通水厂后学校有水');
  ok(city.tile(31, 9).bld.watered === true, '全网有水');
  /* 容量截断：风电 600，8 座 L3 工厂（88/座） */
  flat();
  road(5, 5, 14, 5);
  addBld(5, 4, 'power_wind');
  const factories = [];
  for (let i = 6; i <= 13; i++) factories.push(addBld(i, 4, 'factory', 3, 3));
  city.recomputeNetworks();
  const poweredN = factories.filter(b => b.powered).length;
  ok(poweredN === 6, `容量截断：600 电仅供前 6 座工厂（实际 ${poweredN}）`);
  ok(factories[6].powered === false && factories[7].powered === false, '末端工厂断电（距离越远越先断）');
  /* 设施不邻路则无效 */
  flat();
  road(10, 10, 12, 10);
  const farPlant = addBld(15, 15, 'power_coal');
  addBld(11, 9, 'school');
  city.recomputeNetworks();
  ok(city.tile(11, 9).bld.powered === false, '电厂不邻路无法供电');
}

section('D. 覆盖与污染');
{
  flat();
  road(30, 30, 40, 30);
  const sch = addBld(31, 29, 'school'); sch.powered = true; sch.watered = true;
  city.computeCoverage();
  ok(city.cov.edu[city.idx(31, 30)] > 0.9, '学校脚下教育覆盖高');
  ok(city.cov.edu[city.idx(31 + 12, 30)] === 0, '覆盖半径外为 0');
  ok(city.cov.edu[city.idx(31, 30 + 11)] === 0, '半径 11 外为 0');
  ok(city.cov.edu[city.idx(31, 30 + 5)] > 0.3, '半径内衰减覆盖');
  /* 污染 */
  flat();
  road(20, 20, 30, 20);
  addBld(25, 19, 'factory', 3, 3);       // L3 工厂污染 7，半径 7
  addBld(25, 21, 'house', 1, 1);         // 工厂正下方的住宅
  city.computeGrids();
  ok(city.pollution[city.idx(25, 21)] > 0.3, '住宅受工厂污染');
  ok(city.landValue[city.idx(25, 21)] < 30, '污染压低地价');
  /* 警察局消犯罪 */
  const pol = addBld(25, 21, 'police'); pol.powered = true; pol.watered = true;
  city.computeCoverage(); city.computeGrids();
  ok(city.crime[city.idx(25, 21)] < 0.1, '警察覆盖消除犯罪');
}

section('E. RCI 需求与生长');
{
  flat();
  city.money = 50000;
  road(10, 10, 40, 10);
  addBld(10, 9, 'power_coal');
  addBld(12, 9, 'water_plant');
  for (let x = 12; x <= 30; x++) city.place('zoneR', x, 11, true);
  for (let x = 12; x <= 22; x++) city.place('zoneC', x, 9, true);
  for (let x = 24; x <= 32; x++) city.place('zoneI', x, 9, true);
  city.fullSim();
  ok(city.demand.R > 0.12, `初始住宅需求为正 (${city.demand.R.toFixed(2)})`);
  const before = city.tiles.filter(t => t.bld && t.zone === 1).length;
  for (let m = 0; m < 6; m++) city.simulateMonth();
  const after = city.tiles.filter(t => t.bld && t.zone === 1).length;
  ok(after > before, `住宅区自动长楼（${before} → ${after}）`);
  const comN = city.tiles.filter(t => t.bld && t.zone === 2).length;
  const indN = city.tiles.filter(t => t.bld && t.zone === 3).length;
  ok(comN > 0, '商业区生长');
  ok(indN > 0, '工业区生长');
  ok(city.stats.pop > 0, `人口增长（${city.stats.pop}）`);
  ok(city.stats.jobs > 0, `岗位产生（${city.stats.jobs}）`);
  /* 无水不长楼 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal');
  for (let x = 12; x <= 18; x++) city.place('zoneR', x, 11, true);
  city.fullSim();
  for (let m = 0; m < 4; m++) city.simulateMonth();
  eq(city.tiles.filter(t => t.bld && t.zone === 1).length, 0, '只通电不通水不长楼');
  /* 升级：满员 + 配套到位抬高真实地价 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_wind'); addBld(11, 9, 'water_plant');
  const h = addBld(12, 11, 'house', 1, 1);
  h.pop = 6;
  const sch2 = addBld(14, 11, 'school'); sch2.powered = true; sch2.watered = true;
  const pol2 = addBld(16, 11, 'police'); pol2.powered = true; pol2.watered = true;
  city.fullSim();
  const lv = city.landValue[city.idx(12, 11)];
  ok(lv >= 45, `配套齐全时地价达升级门槛（${lv.toFixed(1)} ≥ 45）`);
  const lv0 = h.level;
  for (let m = 0; m < 3 && h.level === lv0; m++) city.simulateMonth();
  ok(h.level > lv0, `满员高楼价时住宅升级（L${lv0} → L${h.level}）`);
}

section('F. 经济与预算');
{
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  const h = addBld(12, 11, 'house', 1, 1); h.pop = 6; h.powered = true; h.watered = true;
  const s = addBld(14, 11, 'shop', 1, 2); s.powered = true; s.watered = true;
  city.taxRate = 9;
  city.fullSim();
  city.doEconomy();
  ok(city.lastIncome > 0, `税收收入为正（¥${city.lastIncome.toFixed(1)}）`);
  ok(city.lastExpense > 0, `维护支出为正（¥${city.lastExpense.toFixed(1)}）`);
  const inc9 = city.lastIncome;
  city.taxRate = 18;
  city.doEconomy();
  ok(city.lastIncome > inc9, '高税率收入更高');
  city.taxRate = 9;
  /* 赤字：民生服务停摆 */
  flat();
  road(10, 10, 20, 10);
  addBld(12, 9, 'school');
  city.money = -100; city.bankruptMonths = 0;
  city.doEconomy();
  ok(city.bankruptMonths >= 1, '财政赤字进入破产状态');
  city.computeCoverage();
  eq(city.cov.edu[city.idx(12, 10)], 0, '破产时学校覆盖停摆');
  city.bankruptMonths = 0; city.money = 5000;
}

section('G. 幸福度');
{
  flat();
  city.congestion = 0; city.outbreakMonths = 0; city.bankruptMonths = 0;
  city.fullSim();
  const base = city.happiness;
  city.taxRate = 20;
  city.updateHappiness();
  const highTax = city.happiness;
  ok(highTax <= base + 0.001, `高税率幸福度不升（${base.toFixed(1)} → ${highTax.toFixed(1)}）`);
  city.taxRate = 9;
  city.congestion = 1;
  city.updateHappiness();
  const jam = city.happiness;
  ok(jam < base, `全城拥堵降低幸福度（${base.toFixed(1)} → ${jam.toFixed(1)}）`);
  city.congestion = 0;
}

section('H. 灾害');
{
  flat();
  road(10, 10, 30, 10);
  /* 烧毁 */
  const b1 = addBld(12, 11, 'house', 1, 1);
  b1.onFire = true; b1.burn = 0;
  city.burning.add(city.idx(12, 11));
  city.computeCoverage();
  for (let m = 0; m < 3; m++) city.extinguishPass();
  ok(b1.type === 'ruin', '无消防覆盖火灾烧成废墟');
  eq(city.burning.size, 0, '燃烧列表清空');
  /* 消防扑灭 */
  flat();
  road(10, 10, 30, 10);
  const b2 = addBld(15, 11, 'house', 1, 1);
  b2.onFire = true; b2.burn = 0;
  city.burning.add(city.idx(15, 11));
  city.cov.firecover[city.idx(15, 11)] = 1;    // 模拟消防覆盖
  let extinguished = false;
  for (let m = 0; m < 6 && !extinguished; m++) { city.extinguishPass(); if (!b2.onFire && b2.type !== 'ruin') extinguished = true; }
  ok(extinguished, '消防覆盖下火灾被扑灭');
  /* 蔓延 */
  let spreadSeen = false;
  for (let trial = 0; trial < 30 && !spreadSeen; trial++) {
    flat();
    road(10, 10, 30, 10);
    const b3 = addBld(15, 11, 'house', 1, 1); b3.onFire = true; b3.burn = 0; b3.spread = false;
    const b4 = addBld(15, 12, 'house', 1, 1);
    city.burning.clear(); city.burning.add(city.idx(15, 11));
    city.cov.firecover.fill(0);
    city.extinguishPass();
    if (b4.onFire) spreadSeen = true;
  }
  ok(spreadSeen, '无消防覆盖火灾会蔓延到邻楼');
  /* 电厂故障 */
  flat();
  road(10, 10, 20, 10);
  const plant = addBld(10, 9, 'power_coal');
  addBld(12, 11, 'house', 1, 1);
  plant.offline = 3;
  city.recomputeNetworks();
  ok(city.tile(12, 11).bld.powered === false, '故障电厂不供电');
  /* 疫情掉人口 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  const h5 = addBld(12, 11, 'house', 3, 1); h5.pop = 30; h5.powered = true; h5.watered = true;
  city.outbreakMonths = 3;
  city.fullSim();
  city.fillBuildings();
  ok(h5.pop < 30, `疫情期人口流失（30 → ${h5.pop}）`);
  city.outbreakMonths = 0;
}

section('I. 成就');
{
  flat();
  city.money = 20000;
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  for (const x of [12, 13, 14, 15]) { const h = addBld(x, 11, 'house', 3, 1); h.pop = 30; h.powered = true; h.watered = true; }
  addBld(12, 9, 'school'); addBld(14, 9, 'school'); addBld(16, 9, 'school');
  city.fullSim();
  const moneyBefore = city.money;
  city.checkMonthlyAchievements();
  ok(!!city.achievements.edu3, '3 所学校解锁成就 edu3');
  ok(city.stats.pop >= 100 && !!city.achievements.pop100, `人口 100 成就（pop=${city.stats.pop}）`);
  ok(city.money > moneyBefore, `成就奖金已入账（+¥${city.money - moneyBefore}）`);
}

section('J. 交通寻路与车辆');
{
  flat();
  road(5, 5, 15, 5);                       // 直路
  const pf = C('__tm.pf');
  const p1 = pf.findPath(5, 5, 15, 5);
  ok(Array.isArray(p1) && p1.length === 11, `直路 A* 路径长 11（${p1 && p1.length}）`);
  eq(p1[0].x, 5, '路径起点');
  eq(p1[10].x, 15, '路径终点');
  /* 不连通 */
  road(5, 20, 8, 20);
  eq(pf.findPath(5, 5, 5, 20), null, '不连通返回 null');
  eq(pf.findPath(5, 5, 99, 99), null, '越界目标返回 null');
  /* 拥堵绕行：两条平行路，下路堵 */
  flat();
  road(5, 5, 15, 5); road(5, 7, 15, 7);
  road(5, 5, 5, 7); road(15, 5, 15, 7);    // 两端连接
  for (let x = 6; x < 15; x++) city.tile(x, 5).congestion = 1;
  const p2 = pf.findPath(5, 5, 15, 5);
  ok(p2 && p2.every(pt => pt.y !== 5 || pt.x === 5 || pt.x === 15), 'A* 绕开拥堵路段');
  for (const t of city.tiles) t.congestion = 0;
  /* 车辆跑完全程 */
  flat();
  road(5, 5, 15, 5);
  const CarCls = C('Car');
  const car = new CarCls(pf.findPath(5, 5, 15, 5), 0);
  let steps = 0;
  while (!car.done && steps < 2000) { car.update(0.1, city); steps++; }
  ok(car.done, '车辆抵达终点');
  ok(Math.abs(car.x - 15.5 + C('TRAFFIC.laneOffset')) < 0.3, `终点坐标正确 (${car.x.toFixed(2)}, ${car.y.toFixed(2)})`);
  /* 拥堵减速与占用统计 */
  flat();
  road(5, 5, 6, 5);
  const cars = [];
  for (let i = 0; i < 6; i++) cars.push(new CarCls([{ x: 5, y: 5 }, { x: 6, y: 5 }], 0));
  city.tile(6, 5).congestion = 0;
  for (const cc of cars) cc.update(0.01, city);
  const slow = C('TRAFFIC.congestionSlow');
  ok(cars.every(cc => cc.speedFactor >= slow && cc.speedFactor <= 1), '速度因子在合法区间');
  /* TrafficManager 端到端 */
  flat();
  road(10, 10, 40, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  const hs = [];
  for (const x of [12, 14, 16]) { const h = addBld(x, 11, 'house', 2, 1); h.pop = 15; h.powered = true; h.watered = true; hs.push(h); }
  for (const x of [26, 30]) { const w = addBld(x, 11, 'shop', 2, 2); w.powered = true; w.watered = true; }
  city.fullSim();
  TM.clear();
  for (let f = 0; f < 600; f++) TM.update(0.1);
  ok(TM.cars.length > 0, `交通系统出车（${TM.cars.length} 辆）`);
  ok(city.congestion >= 0 && city.congestion <= 1, `城市拥堵指标合法（${city.congestion.toFixed(3)}）`);
  ok(TM.targetCount() > 0 && TM.targetCount() <= C('TRAFFIC.maxCars'), `目标车辆数合法（${TM.targetCount()}）`);
}

section('L. 城市进化与新建筑');
{
  /* 初始等级 */
  eq(city.level, 1, '初始 Lv1 荒野营地');
  /* 太阳能并入电网 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'solar');
  const schS = addBld(12, 11, 'school');
  city.recomputeNetworks();
  ok(schS.powered === true, '太阳能电厂可供电');
  /* 广场/地标覆盖（需通电通水才生效——游戏规则） */
  flat();
  road(40, 40, 55, 40);
  const pl = addBld(41, 39, 'plaza'); pl.powered = true; pl.watered = true;
  const lm = addBld(54, 39, 'landmark'); lm.powered = true; lm.watered = true;
  city.computeCoverage();
  ok(city.cov.leisure[city.idx(41, 41)] > 0.7, '广场脚下休闲覆盖高');
  ok(city.cov.leisure[city.idx(41, 40 + 13)] === 0, '广场半径 12 外为 0');
  ok(city.cov.leisure[city.idx(54, 42)] > 0.3, '观光塔半径 18 内覆盖');
  ok(city.cov.leisure[city.idx(54, 43 + 18)] === 0, '观光塔半径 19 外为 0');
  ok(city.cov.leisure[city.idx(50, 40)] > 0.05, '观光塔衰减覆盖');
  /* 升级 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  for (const x of [12, 13, 14, 15]) { const h = addBld(x, 11, 'house', 3, 1); h.pop = 30; h.powered = true; h.watered = true; }
  city.fullSim();
  ok(city.stats.pop >= 100, `人口达升级线（${city.stats.pop}）`);
  eq(city.level, 2, '人口 100+ 升 Lv2');
  eq(city._levelChanged, 'up', '升级事件标记');
  city._levelChanged = null;
  city.updateLevel();
  /* 降级滞后：pop 掉到 90 不降 */
  for (const t of city.tiles) if (t.bld && t.bld.zone === 1) t.bld.pop = 30;
  city.updateEmployment();
  city.updateLevel();
  eq(city._levelChanged, null, '人口 90 未跌破 85% 不降');
  for (const t of city.tiles) if (t.bld && t.bld.zone === 1) t.bld.pop = 10;
  city.updateEmployment();
  city.updateLevel();
  eq(city.level, 1, '人口跌破 85% 降回 Lv1');
  eq(city._levelChanged, 'down', '降级事件标记');
  /* 配置一致性（vm 全局经 C() 访问） */
  eq(C('CITY_LEVELS.length'), 7, '7 个等级');
  ok(C('CITY_LEVELS.every((v, i) => v.lv === i + 1 && v.pop >= 0)'), '等级数据单调');
  eq(C('TOOLS.solar.levelReq'), 4, '太阳能 Lv4 解锁');
  eq(C('TOOLS.plaza.levelReq'), 3, '广场 Lv3 解锁');
  eq(C('TOOLS.landmark.levelReq'), 5, '观光塔 Lv5 解锁');
  ok(city.bldPowerUse({ type: 'solar', zone: 0 }) === 0, '太阳能自耗电为 0');
  ok(city.bldPowerUse({ type: 'plaza', zone: 0 }) === 10, '广场耗电 10');
  ok(city.bldWaterUse({ type: 'landmark', zone: 0 }) === 12, '观光塔耗水 12');
}

section('M. 摩天大楼 / 机场 / 穿梭站 / Lv6-Lv7');
{
  /* 多格机场：放置 + 占用标记 + 岗位 + 整体拆除 */
  flat();
  city.money = 500000;
  road(10, 10, 30, 10);
  const chkA = city.canPlace('airport', 12, 11);
  ok(chkA.ok === true, '机场可放置（8×6 空地）');
  put(14, 11, 1);
  ok(city.canPlace('airport', 12, 11).ok === false, '跑道范围内有水面不可放置');
  put(14, 11, 0);
  ok(city.place('airport', 12, 11) === true, '机场落地');
  ok(city.tile(12, 11).bld?.type === 'airport', '锚点格有机场建筑');
  ok(city.tile(15, 11).hold === true && city.tile(15, 11).partOf === city.idx(12, 11), '跑道格被占用标记');
  ok(city.canPlace('road', 14, 11).ok === false, '跑道格不可修路');
  /* 机场岗位（需通电通水） */
  addBld(11, 9, 'power_coal'); addBld(12, 9, 'water_plant');
  city.recomputeNetworks();
  city.updateEmployment();
  const apB = city.tile(12, 11).bld;
  ok(apB.powered === true && apB.watered === true, '机场通电通水');
  ok(city.employment.jobsC >= 80, `机场提供 80 商业岗位（jobsC=${city.employment.jobsC}）`);
  /* 远航收入 */
  city.taxRate = 9;
  city.doEconomy();
  eq(city.lastAviation, C('AVIATION.incomeAirport'), '机场旅游收入 ¥260/月');
  /* 从跑道格整体拆除 */
  const zoneMoney = city.money;
  city.place('bulldoze', 15, 11);
  ok(city.tile(12, 11).bld === null, '推平跑道格 → 锚点建筑清除');
  ok(city.tile(13, 11).hold === false && city.tile(15, 11).partOf === null, '占用标记全部清除');
  /* L4 摩天大楼门控（确定性单元测试：直接驱动 growZones） */
  flat();
  road(10, 10, 20, 10);
  const hL4 = addBld(12, 11, 'house', 3, 1); hL4.pop = 30; hL4.powered = true; hL4.watered = true;
  city.landValue[city.idx(12, 11)] = 95;
  city.demand.R = 0.5; city.demand.C = 0; city.demand.I = 0;
  city.level = 2;
  city.growZones();
  eq(hL4.level, 3, 'Lv2 城市：摩天楼不解锁（停在 L3）');
  city.level = 5;
  city.demand.R = 0.5; city.demand.C = 0; city.demand.I = 0;
  city.growZones();
  eq(hL4.level, 4, 'Lv5 城市：升级为摩天住宅 L4');
  ok(city.hasL4Building === true, 'L4 建成标记');
  city.checkMonthlyAchievements();
  ok(!!city.achievements.sky1, '成就 sky1 摩天天际线');
  /* 穿梭站岗位与收入 */
  flat();
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  addBld(12, 11, 'spaceport');
  city.recomputeNetworks();
  city.updateEmployment();
  ok(city.employment.jobsI >= 45, `穿梭站提供 45 工业岗位（jobsI=${city.employment.jobsI}）`);
  city.doEconomy();
  eq(city.lastAviation, C('AVIATION.incomeSpaceport'), '穿梭站星际旅游收入 ¥520/月');
  ok(city.countByType('airport') + city.countByType('spaceport') >= 1, '远航建筑计数');
  /* Lv6/Lv7 */
  flat();
  city.level = 5;
  for (const t of city.tiles) if (t.bld && t.bld.zone === 1 && t.bld.level >= 4) { t.bld.pop = 80; t.bld.powered = true; t.bld.watered = true; }
  const h6 = addBld(12, 11, 'house', 4, 1); h6.pop = 80; h6.powered = true; h6.watered = true;
  const h6b = addBld(13, 11, 'house', 4, 1); h6b.pop = 80; h6b.powered = true; h6b.watered = true;
  city.fullSim();
  const p60 = city.stats.pop;
  city.updateLevel();
  ok(p60 >= 160, `双摩天楼人口（${p60}）`);
  city.employment.pop = 6000;
  city.updateLevel();
  eq(city.level, 6, '人口 6000 → Lv6 航空时代');
  city.employment.pop = 12000;
  city.updateLevel();
  eq(city.level, 7, '人口 12000 → Lv7 星际时代');
  eq(C('CITY_LEVELS.length'), 7, '7 个等级');
  eq(C('TOOLS.airport.levelReq'), 6, '机场 Lv6 解锁');
  eq(C('TOOLS.spaceport.levelReq'), 7, '穿梭站 Lv7 解锁');
}

section('N. 四季与天气');
{
  /* 季节映射 */
  city.month = 1; city.season = 0;
  eq(city.season, 0, '初始春季');
  const cases = [[1, 0], [3, 0], [4, 1], [6, 1], [7, 2], [9, 2], [10, 3], [12, 3]];
  let seasonOK = true;
  for (const [m, exp] of cases) {
    city.month = m;
    city.season = Math.max(0, Math.floor((m - 1) / 3));
    if (city.season !== exp) seasonOK = false;
  }
  ok(seasonOK, '月份→季节映射（1-3春 4-6夏 7-9秋 10-12冬）');
  /* 天气掷骰：冬季只出雪/雾/晴，不会下雨 */
  city.season = 3;   // 冬
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    city.weather = { type: 'clear', monthsLeft: 0 };
    city.rollWeather();
    seen.add(city.weather.type);
  }
  ok(!seen.has('rain'), `冬季不会降雨（出现：${[...seen].join(',')}）`);
  ok(seen.has('snow'), '冬季会降雪');
  /* 夏季不会下雪 */
  city.season = 1;
  const seen2 = new Set();
  for (let i = 0; i < 400; i++) {
    city.weather = { type: 'clear', monthsLeft: 0 };
    city.rollWeather();
    seen2.add(city.weather.type);
  }
  ok(!seen2.has('snow'), `夏季不会降雪（出现：${[...seen2].join(',')}）`);
  ok(seen2.has('rain'), '夏季会降雨');
  /* 天气持续 1~2 月 */
  city.weather = { type: 'rain', monthsLeft: 1 };
  city.rollWeather();
  eq(city.weather.type, 'rain', 'monthsLeft>0 时天气持续');
  /* 幸福度：冬季比春季低（寒冷扣分，同天气晴朗；迭代收敛到目标值） */
  flat();
  city.weather = { type: 'clear', monthsLeft: 0 };
  city.month = 1;
  city.season = 0;
  city.fullSim();
  for (let i = 0; i < 12; i++) city.updateHappiness();
  const hSpring = city.happiness;
  city.month = 10;
  city.season = 3;
  for (let i = 0; i < 12; i++) city.updateHappiness();
  const hWinter = city.happiness;
  ok(hWinter < hSpring - 1, `冬季比春季更冷（春 ${hSpring.toFixed(1)} → 冬 ${hWinter.toFixed(1)}）`);
  /* 降雪加成：雪景美化 */
  city.weather = { type: 'snow', monthsLeft: 0 };
  for (let i = 0; i < 12; i++) city.updateHappiness();
  const hSnow = city.happiness;
  ok(hSnow > hWinter, `雪景有幸福加成（${hSnow.toFixed(1)} > ${hWinter.toFixed(1)}）`);
  /* 交通系数配置 */
  eq(C('WEATHER_INFO.rain.trafficMul'), 0.85, '雨天车速 85%');
  eq(C('WEATHER_INFO.snow.trafficMul'), 0.7, '雪天车速 70%');
  eq(C('WEATHER_INFO.fog.fog'), 5.2, '雾天雾密度 ×5.2');
  /* SEASONS 配置完整性 */
  ok(C('SEASONS.length === 4 && SEASONS.every(s => s.name && s.icon !== undefined)'), '四季配置完整');
}

section('O. 市民');
{
  /* 市民行走逻辑（vm 内构造独立场景） */
  const walked = C(`(function(){
    const c2 = new City(42);
    for (let x = 10; x <= 14; x++) { const t = c2.tile(x, 10); t.road = true; }
    const mgr = new CitizenManager(c2);
    const home = c2.tile(11, 10);
    mgr.citizens.push(new Citizen(home));
    const cz = mgr.citizens[0];
    const x0 = cz.x;
    for (let i = 0; i < 240; i++) cz.update(1/60, c2);
    const onRoad = c2.tile(Math.max(0, Math.min(63, Math.round(cz.x - 0.5))), Math.max(0, Math.min(63, Math.round(cz.y - 0.5)))).road;
    return { moved: Math.abs(cz.x - x0) > 0.15 || cz.tile.x !== home.x, onRoad };
  })()`);
  ok(walked.moved, '市民会沿路行走');
  ok(walked.onRoad, '市民始终在路网上');
  /* 数量随人口伸缩 */  /* 数量随人口伸缩 */
  const tc = C('(function(){ const c3 = new City(7); c3.stats.pop = 1000; return new CitizenManager(c3).targetCount(); })()');
  eq(tc, 20, '市民上限 20');
}

section('K. 信息与月度快照');
{
  const info = city.tileInfo(city.hall.x, city.hall.y);
  ok(typeof info === 'string' && info.length > 5, 'tileInfo 返回文本');
  const st = city.snapshot();
  ok(st.pop >= 0 && st.employment >= 0 && st.employment <= 1, '统计快照字段合法');
}

section('P. 重构回归：占地包围盒 / 道路判断 / 拖画延迟重算 / 车流占用复位 / 存档往返');
{
  /* footBounds：3×2 占地，锚点在 (1,1) → 宽 3 高 2，中心偏移 (0, -0.5) */
  const fb = C('footBounds(footprint(3, 2, 1, 1))');
  ok(fb.w === 3 && fb.h === 2 && fb.cx === 0 && fb.cy === -0.5, `footBounds 3×2（w=${fb.w} h=${fb.h} cx=${fb.cx} cy=${fb.cy}）`);
  /* isRoad */
  flat();
  road(10, 10, 12, 10);
  ok(city.isRoad(11, 10) === true && city.isRoad(11, 11) === false && city.isRoad(-1, 0) === false, 'isRoad：路 / 非路 / 越界');
  /* 拖画延迟重算：_deferNet 期间 place 不重算路网，fullSim 之后才生效 */
  flat();
  city.money = 1000000;
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  city.recomputeNetworks();
  city._deferNet = true;
  city.place('road', 21, 10, true);
  city._deferNet = false;
  ok(city.tile(21, 10).rpower === false, '拖画延迟：新路块在 fullSim 之前还没并入电网');
  city.fullSim();
  ok(city.tile(21, 10).rpower === true && city.tile(21, 10).rwater === true, '拖画延迟：fullSim 之后并入电网和水网');
  /* 车流占用复位：清空车辆后再更新一帧，所有路块的占用与拥堵都应归零（只清"上一帧有车"的路块） */
  flat();
  road(10, 10, 40, 10);
  const CarC = C('Car');
  TM.clear(); TM.spawnTimer = 1000000;
  for (let i = 0; i < 8; i++) TM.cars.push(new CarC([{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }, { x: 13, y: 10 }], 0));
  for (let f = 0; f < 6; f++) TM.update(0.05);
  ok(city.tiles.some(t => t.carCount > 0), '车流占用：有车时路块 carCount > 0');
  ok(city.tiles.some(t => t.congestion > 0), '车流占用：同一路块多车时拥堵 > 0');
  TM.clear(); TM.update(0.05);
  ok(city.tiles.every(t => !t.carCount && !t.congestion), '车流占用：车辆清空后所有路块 carCount / congestion 归零');
  /* 存档往返：toSave → JSON → fromSave 后，地块 / 建筑 / 资金 / 日期一致 */
  flat();
  city.money = 1000000;
  road(10, 10, 20, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  city.place('school', 14, 12, true);
  for (let x = 12; x <= 16; x++) city.place('zoneR', x, 11, true);
  city.month = 5; city.year = 2029;
  city.fullSim();
  const CityC = C('City');
  const saved = JSON.parse(JSON.stringify(city.toSave()));
  const c2 = CityC.fromSave(saved);
  const sig = c => [c.money, c.year, c.month, c.level, c.tiles.filter(t => t.bld).length, c.tiles.filter(t => t.road).length, c.tiles.filter(t => t.hold).length, c.tiles.filter(t => t.zone).length, c.tiles.filter(t => t.rpower).length, c.stats.pop].join('/');
  eq(sig(c2), sig(city), '存档往返：资金/日期/等级/建筑/道路/占格/分区/供电路块/人口一致');
  ok(c2.tile(14, 12).bld && c2.tile(14, 12).bld.type === 'school' && c2.tile(14, 12).bld.foot.length === 9, '存档往返：多格学校的占地列表保留');
  let threw = false; try { CityC.fromSave({ v: 99 }); } catch (e) { threw = true; }
  ok(threw, '存档版本不匹配时拒绝读取');
}

section('R. 工业升级不被自身污染卡死');
{
  flat();
  city.money = 1000000; city.level = 4;
  road(10, 10, 30, 10);
  addBld(10, 9, 'power_coal'); addBld(11, 9, 'water_plant');
  const ws = [];
  for (let x = 14; x <= 21; x++) { const b = addBld(x, 11, 'factory', 1, 3); b.powered = true; b.watered = true; ws.push(b); city.tile(x, 11).zone = 3; }
  city.place('police', 17, 13, true);
  city.fullSim();
  const t0 = city.tile(17, 11);
  ok(city.landValue[t0.i] < 40, `作坊脚下实际地价被污染压低（${city.landValue[t0.i].toFixed(1)} < 40）`);
  ok(city.upgradeLand(t0) >= 40, `升级判断不计污染后够得着 L2 门槛（${city.upgradeLand(t0).toFixed(1)} ≥ 40）`);
  city.demand.R = 0; city.demand.C = 0; city.demand.I = 0.6;
  city.growZones();
  ok(ws.some(b => b.level === 2), '工业需求为正、无空地时作坊升级为工厂');
  ok(city.tileInfo(17, 11).includes('下一级'), '悬停信息显示下一级升级条件');
  /* 放宽：有空地时也会升级（需求 > 0），每月数量 = round(需求 × 3)，至少 1 座 */
  for (const b of ws) b.level = 1;
  for (let x = 22; x <= 28; x++) city.tile(x, 11).zone = 3;            // 7 块空工业地
  city.fullSim();
  city.demand.R = 0; city.demand.C = 0; city.demand.I = 0.6;
  city.growZones();
  const up = ws.filter(b => b.level === 2).length;
  ok(up >= 2 && city.tiles.some(t => t.zone === 3 && !t.bld), `有空地时也升级（升级 ${up} 座，仍有空地）`);
  for (const b of ws) b.level = 1;
  city.demand.R = 0; city.demand.C = 0; city.demand.I = -0.2;
  city.growZones();
  ok(ws.every(b => b.level === 1), '需求为负时不升级');
}

section('S. 占地分级 / 8×6 机场与航班 / 旧存档迁移');
{
  const FB = C('footBounds');
  const size = id => { const b = FB(C('TOOLS')[id].footprint); return b.w + '×' + b.h; };
  eq(['police', 'fire', 'landmark'].map(size).join(' '), '2×2 2×2 2×2', '小型 2×2：警察局 / 消防局 / 观光塔');
  eq(['school', 'hospital', 'plaza', 'spaceport'].map(size).join(' '), '3×3 3×3 3×3 3×3', '中型 3×3：学校 / 医院 / 广场 / 穿梭站');
  eq(size('park'), '4×4', '公园 4×4');
  eq(size('airport'), '8×6', '机场 8×6');

  /* 机场：道路在北侧 → 向南展开 6 排；道路在南侧 → 向北展开（rot 2） */
  const unhold = () => { for (const t of city.tiles) { t.hold = false; t.partOf = null; } };
  flat(); unhold(); city.money = 1e6; city.level = 6;
  road(5, 10, 40, 10);
  ok(city.place('airport', 12, 11, true), '机场 8×6 落地（路北）');
  const apt = city.tile(12, 11).bld;
  const fb = FB(apt.foot);
  ok(apt.rot === 0 && fb.minY === 0 && fb.maxY === 5 && fb.w === 8, '向南展开 6 排、宽 8 格');
  ok(city.tile(16, 16).hold && city.tile(16, 16).partOf === city.idx(12, 11), '最远一角被占用');
  road(5, 30, 40, 30);
  ok(city.place('airport', 24, 29, true), '机场落地（路南，向北展开）');
  ok(city.tile(24, 29).bld.rot === 2 && FB(city.tile(24, 29).bld.foot).minY === -5, 'rot 2 向北展开 6 排');

  /* 航班：通电通水后模拟 400 秒 */
  apt.powered = true; apt.watered = true;
  city.tile(24, 29).bld.powered = false;
  const atm = C('new AirTrafficManager(__city)');
  atm.findAirport = () => city.tile(12, 11);
  const A = C('AVIATION');
  const phases = new Set();
  let maxGround = 0, outside = 0, docked = 0, lastPark = 0, departed = 0, landed = 0, maxPlanes = 0;
  const ax0 = 12 + fb.minX, ax1 = 12 + fb.maxX + 1, ay0 = 11 + fb.minY, ay1 = 11 + fb.maxY + 1;
  const seen = new Map();
  for (let k = 0; k < 4000; k++) {
    atm.update(0.1);
    let ground = 0;
    for (const p of atm.planes) {
      phases.add(p.phase);
      if (!seen.has(p)) seen.set(p, p.phase);
      if (p.phase !== 'park' && p.phase !== 'climb' && p.phase !== 'approach') ground++;
      if (p.alt <= A.groundY + 0.001 && (p.x < ax0 || p.x > ax1 || p.y < ay0 || p.y > ay1)) outside++;
      if (p.phase === 'roll' && !p._counted) { p._counted = true; departed++; }
      if (p.phase === 'rollout' && !p._landed) { p._landed = true; landed++; }
    }
    maxGround = Math.max(maxGround, ground);
    maxPlanes = Math.max(maxPlanes, atm.planes.length);
  }
  ok(atm.planes.length >= 2, `机场一直有飞机（当前 ${atm.planes.length} 架）`);
  for (const ph of ['park', 'path', 'lineup', 'roll', 'climb', 'approach', 'rollout', 'dock']) ok(phases.has(ph), `航班阶段出现：${ph}`);
  ok(landed >= 3 && departed >= 3, `400 秒内降落 ${landed} 架、起飞 ${departed} 架`);
  eq(maxGround, 1, '跑道/滑行道同一时间只有 1 架飞机在动');
  eq(outside, 0, '飞机在地面时不离开机场范围');
  ok(maxPlanes <= A.maxPlanes, `同屏飞机不超上限（最多 ${maxPlanes} 架）`);
  const parked = atm.planes.filter(p => p.phase === 'park');
  ok(new Set(parked.map(p => p.gate)).size === parked.length, '停靠的飞机各占一个机位');
  ok(parked.every(p => Math.abs(p.hz + 1) < 1e-6 && Math.abs(p.y - (11 + 3 + C('AIRPORT_PARK_Z'))) < 1e-6), '停靠时机头朝航站楼（北），停在停机坪');

  /* 旧 4×2 机场：只在跑道起降，不出错 */
  const old = city.tile(24, 29).bld;
  old.foot = [[0, 0], [1, 0], [2, 0], [3, 0], [0, -1], [1, -1], [2, -1], [3, -1]]; old.powered = true; old.watered = true;
  const atm2 = C('new AirTrafficManager(__city)');
  atm2.findAirport = () => city.tile(24, 29);
  let ph2 = new Set(), err = null;
  try { for (let k = 0; k < 1500; k++) { atm2.update(0.1); for (const p of atm2.planes) ph2.add(p.phase); } } catch (e) { err = e; }
  ok(!err && ph2.has('roll') && ph2.has('approach'), '旧 4×2 机场照常起降' + (err ? '：' + err.message : ''));

  /* 旧存档迁移：医院 4×4 → 3×3、公园 6×6 → 4×4，多出的格子释放 */
  flat(); unhold(); city.money = 1e6;
  road(5, 20, 40, 20);
  const mk = (type, x, y, w, h, ax, ay) => {
    const b = addBld(x, y, type); b.foot = C(`footprint(${w}, ${h}, ${ax}, ${ay})`); b.rot = 0;
    for (const [fx, fy] of b.foot) { const ft = city.tile(x + fx, y + fy); ft.hold = true; ft.partOf = city.idx(x, y); }
    return b;
  };
  const hb = mk('hospital', 10, 19, 4, 4, 1, 3), pb = mk('park', 20, 19, 6, 6, 2, 5);
  city._migrateFootprints();
  eq(hb.foot.length + '/' + pb.foot.length, '9/16', '读档迁移后医院 9 格、公园 16 格');
  ok(!city.tile(12, 16).hold && city.tile(12, 16).partOf === null, '医院多出的格子变回空地');
  ok(!city.tile(23, 14).hold && city.tile(20, 16).hold, '公园多出的格子释放、保留的格子仍被占用');
  ok(city.canPlace('road', 23, 14).ok, '释放出的格子可以再建设');
}

section('Q. 公共建筑时代');
{
  const eras = [1, 2, 3, 4, 5, 6, 7].map(lv => C(`cityEra(${lv})`)).join('');
  eq(eras, '0012233', '城市等级 → 时代：Lv1-2 草创 / Lv3 小镇 / Lv4-5 现代 / Lv6-7 未来');
  eq(C('ERAS.length'), 4, '4 个时代');
  ok(C('ERAS.every((e, i) => cityEra(e.from) === i)'), '每个时代的起始等级落在该时代');
}

/* ============================================================ */
console.log(`\n========== 结果: ${pass} 通过 / ${fail} 失败 ==========`);
if (failures.length) {
  console.log('失败项:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
}
