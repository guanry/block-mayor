/* 多格建筑朝向测试：验证道路四边都能放置公共建筑，门脸朝路、主体落路对侧。 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const base = 'D:/FPS/block-mayor/';
const sandbox = {
  console, Math, Date, Float32Array, Uint8ClampedArray, Uint8Array, Int16Array,
  Array, Map, Set, Object, String, Number, JSON, isNaN, parseInt, parseFloat,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['js/i18n.js', 'js/system.js', 'js/city.js']) {
  vm.runInContext(fs.readFileSync(base + f, 'utf8'), sandbox, { filename: f });
}
const C = expr => vm.runInContext(expr, sandbox, { filename: 'test-footprint' });
const result = C(`(() => {
  const out = [];
  /* 方向：[dx,dy,路名,期望rot] —— rot: 南0/西1/北2/东3 */
  const dirs = [[0, 1, '南', 0], [0, -1, '北', 2], [1, 0, '东', 3], [-1, 0, '西', 1]];
  for (const [dx, dy, name, wantRot] of dirs) {
    const c = new City(1);
    /* 清空一块 24×24 空地 */
    for (let y = 16; y < 40; y++) for (let x = 16; x < 40; x++) {
      const t = c.tile(x, y);
      t.terrain = 0; t.road = false; t.bridge = false; t.bld = null;
      t.hold = false; t.partOf = null; t.zone = 0;
    }
    const ax = 28, ay = 28;
    /* 沿锚点一侧铺 9 格路 */
    for (let k = -4; k <= 4; k++) {
      const px = dy !== 0 ? ax + k : ax + dx;
      const py = dx !== 0 ? ay + k : ay + dy;
      const t = c.tile(px, py);
      if (t) { t.road = true; t.terrain = 0; }
    }
    const chk = c.canPlace('school', ax, ay);
    if (!chk.ok) { out.push(name + '侧路: 拒绝(' + chk.reason + ') ✗'); continue; }
    c.money = 99999;
    c.place('school', ax, ay, true);
    const b = c.tile(ax, ay).bld;
    const rot = b.rot || 0;
    /* 校验：门脸朝路（rot 符合期望），且占格不压路 */
    let onRoad = 0;
    for (const [fx, fy] of b.foot) {
      const t = c.tile(ax + fx, ay + fy);
      if (t.road) onRoad++;
    }
    const ok = rot === wantRot && onRoad === 0 && b.foot.length === 9;
    out.push(name + '侧路: rot=' + rot + '(期望' + wantRot + ') 占' + b.foot.length + '格 压路' + onRoad + ' ' + (ok ? '✓' : '✗'));
  }
  /* 4×4 公园（BUILD 3.5 起，原 6×6）：同样验证四向摆放、占满 16 格且不压路 */
  for (const [dx, dy, name, wantRot] of dirs) {
    const c = new City(1);
    for (let y = 16; y < 40; y++) for (let x = 16; x < 40; x++) {
      const t = c.tile(x, y);
      t.terrain = 0; t.road = false; t.bridge = false; t.bld = null;
      t.hold = false; t.partOf = null; t.zone = 0;
    }
    const ax = 28, ay = 28;
    for (let k = -4; k <= 4; k++) {
      const px = dy !== 0 ? ax + k : ax + dx;
      const py = dx !== 0 ? ay + k : ay + dy;
      const t = c.tile(px, py);
      if (t) { t.road = true; t.terrain = 0; }
    }
    const chk = c.canPlace('park', ax, ay);
    if (!chk.ok) { out.push('公园' + name + '侧路: 拒绝(' + chk.reason + ') ✗'); continue; }
    c.money = 99999;
    c.place('park', ax, ay, true);
    const b = c.tile(ax, ay).bld;
    const rot = b.rot || 0;
    let onRoad = 0;
    for (const [fx, fy] of b.foot) {
      const t = c.tile(ax + fx, ay + fy);
      if (t.road) onRoad++;
    }
    const ok = rot === wantRot && onRoad === 0 && b.foot.length === 16;
    out.push('公园' + name + '侧路: rot=' + rot + '(期望' + wantRot + ') 占' + b.foot.length + '格 压路' + onRoad + ' ' + (ok ? '✓' : '✗'));
  }
  return out.join('\\n');
})()`);
console.log(result);
