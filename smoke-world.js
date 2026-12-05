/* World.js 冒烟测试：用最小 BABYLON/DOM 桩跑通 init + syncCity，捕获 ReferenceError。
   这里不加载 js/voxel/（桩里没有网格 API），体素建筑 / 路灯 / 招牌走"体素不可用"兜底：
   公共建筑画占地大小的灰色方块，确认兜底路径不崩、不隐形。体素渲染另见 BUILD 3.14 记录的集成测试。 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const base = 'D:/FPS/block-mayor/';

const ctx2d = () => ({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() {}, drawImage() {}, fillRect() {}, fillText() {},
  set fillStyle(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
});
const mesh = name => ({
  name, material: null, isPickable: true, thinInstanceCount: 0,
  freezeWorldMatrix() {}, thinInstanceSetBuffer() {}, thinInstanceBufferUpdated() {},
  updateVerticesData() {}, getBoundingInfo: () => ({ boundingBox: { minimum: new V(0,0,0), maximum: new V(1,1,1) } }),
  getTotalVertices: () => 8, getVerticesData: () => null, dispose() {},
});
class V {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; }
  static Zero() { return new V(); }
}
class C3 {
  constructor(r = 1, g = 1, b = 1) { this.r = r; this.g = g; this.b = b; }
  static FromHexString(s) { return new C3(); }
  static White() { return new C3(); }
  scale() { return new C3(); }
  copyFrom() {}
}
class C4 { static FromHexString() { return new C4(); } }
class Mat {
  constructor(name) { this.name = name; this.diffuseColor = new C3(); this.emissiveColor = new C3(); this.specularColor = new C3(); this.groundColor = new C3(); }
}
class DynTex {
  constructor() { this.wrapMode = 0; }
  getContext() { return ctx2d(); }
  update() {} updateSamplingMode() {}
}
const sandbox = {
  console, Math, Date, Float32Array, Uint8ClampedArray, Uint8Array, Int16Array, Array, Map, Set, Object, String, Number, JSON, isNaN, parseInt, parseFloat,
  performance: { now: () => 1 },
  window: { devicePixelRatio: 1, addEventListener() {}, AudioSys: null },
  document: { createElement: () => ({ width: 16, height: 16, getContext: ctx2d }) },
  BABYLON: {
    Engine: class { constructor() {} setHardwareScalingLevel() {} runRenderLoop() {} resize() {} getFps() { return 60; } getDeltaTime() { return 16; } },
    Scene: class { constructor() { this.fogMode = 0; this.fogDensity = 0; this.fogColor = new C3(); } static FOGMODE_EXP2 = 1; },
    ArcRotateCamera: class { constructor() { this.target = new V(); this.inputs = { clear() {} }; } },
    HemisphericLight: class { constructor() { Object.assign(this, new Mat()); this.direction = new V(); } },
    DirectionalLight: class { constructor() { Object.assign(this, new Mat()); this.direction = new V(); } },
    MeshBuilder: { CreateBox: mesh, CreateGround: mesh, CreatePlane: mesh },
    StandardMaterial: Mat, DynamicTexture: DynTex,
    Texture: { WRAP_ADDRESSMODE: 1, NEAREST_SAMPLINGMODE: 2 },
    Color3: C3, Color4: C4, Vector3: V,
    SceneLoader: {},
  },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['js/i18n.js', 'js/system.js', 'js/city.js', 'js/buildings.js', 'js/world.js']) {
  vm.runInContext(fs.readFileSync(base + f, 'utf8'), sandbox, { filename: f });
}
const C = expr => vm.runInContext(expr, sandbox, { filename: 'smoke' });
const result = C(`(() => {
  const city = new City(12345);
  World.init({}, city);
  /* 初始市政厅（3x3）已经在 city 构造时生成，带 foot */
  const hallBld = city.tile(city.hall.x, city.hall.y).bld;
  if (!hallBld || !hallBld.foot) throw new Error('初始市政厅缺少 foot');
  /* 逐个放置全部多格公共设施 */
  const tools = ['school','hospital','police','fire','plaza','landmark','park'];
  const placed = [];
  for (const tool of tools) {
    const spot = city.tiles.find(t => !t.road && !t.bld && !t.hold && t.terrain === 0 && city.canPlace(tool, t.x, t.y).ok);
    if (!spot) throw new Error(tool + ' 找不到合法落点');
    if (!city.place(tool, spot.x, spot.y, true)) throw new Error(tool + ' place 失败');
    const b = city.tile(spot.x, spot.y).bld;
    if (!b || !b.foot || b.foot.length < 2) throw new Error(tool + ' 未写入多格 foot');
    /* 附属格必须带 partOf + hold */
    let held = 0;
    for (const [fx,fy] of b.foot) {
      const ft = city.tile(spot.x+fx, spot.y+fy);
      if (ft.partOf !== spot.y*MAP_W+spot.x) throw new Error(tool + ' 附属格 partOf 错误');
      if (fx||fy) { if (!ft.hold) throw new Error(tool + ' 附属格缺 hold'); held++; }
    }
    placed.push(tool+'('+b.foot.length+'格/'+held+'附属)');
  }
  /* 市政厅附属格不可推平（不能绕过"市政厅不可拆"保护） */
  const hallHold = city.tiles.find(t => t.hold && t.partOf === city.hall.y*MAP_W+city.hall.x);
  if (!hallHold) throw new Error('市政厅缺少附属格');
  if (city.canPlace('bulldoze', hallHold.x, hallHold.y).ok) throw new Error('市政厅附属格可被推平（保护失效）');
  if (city.place('bulldoze', hallHold.x, hallHold.y, true)) throw new Error('市政厅被拆');
  /* 推平医院附属格应整体拆除 */
  const hosp = city.tiles.find(t => t.bld && t.bld.type === 'hospital');
  const hf = hosp.bld.foot.find(([fx,fy]) => fx||fy);
  city.place('bulldoze', hosp.x+hf[0], hosp.y+hf[1], true);
  if (city.tile(hosp.x, hosp.y).bld) throw new Error('推平附属格未整体拆除医院');
  /* 重新放医院保证招牌渲染 */
  const hs = city.tiles.find(t => !t.road && !t.bld && !t.hold && t.terrain === 0 && city.canPlace('hospital', t.x, t.y).ok);
  city.place('hospital', hs.x, hs.y, true);
  /* 全渲染入口（同时统计体素不可用时公共建筑的兜底方块） */
  let fallback = 0;
  const origPush = World._pushBox;
  World._pushBox = function(mats, cols, x, y, z, w, h, d, ry, col) {
    if (col === '#b8b4ac' && h === 0.6) fallback++;
    return origPush.apply(this, arguments);
  };
  World.syncCity();
  World._pushBox = origPush;
  if (fallback < tools.length) throw new Error('体素不可用时公共建筑兜底方块不足: ' + fallback);
  World.syncOverlay([[1, 1]], [[2, 2]], [[3, 3]]);
  World.setFlash(4, 4); World.updateFlash(0.1);
  World.syncCars([]); World.syncPlanes([]); World.syncCitizens([], 1);
  World.updateDayNight(0.25); World.applySeason(1); World.applyWeather('rain'); World.updatePrecip(0.1);
  World.setOverlay('traffic'); World.applyLevelVisuals(4); World.camOrbit(2, 2); World.camPanDrag(2, 2); World.camZoom(-10);
  World.resetCamera();
  if (Math.abs(World.camera.alpha - 1.25) > 0.001 || Math.abs(World.camera.beta - 0.72) > 0.001) throw new Error('resetCamera 未恢复开局视角');
  /* 着火 / 废弃 / 废墟 / 覆盖视图在兜底路径下也不崩 */
  const zt = city.tiles.find(t => !t.road && !t.bld && !t.hold && t.terrain === 0);
  zt.zone = 1; zt.bld = city.makeBld('house', 2, 1);
  zt.bld.onFire = true; World.syncCity();
  zt.bld.onFire = false; zt.bld.abandoned = true; World.syncCity();
  zt.bld.type = 'ruin'; zt.bld.level = 0; World.setOverlay('power'); World.setOverlay(null);
  if (World.meshes.roadShoulder) throw new Error('路肩应已移除');
  return 'OK: 多格放置 ' + placed.join(' ') + '; 推平整体拆除通过; 兜底方块=' + fallback + '; 着火/废弃/废墟/覆盖视图通过';
})()`);
console.log(result);
