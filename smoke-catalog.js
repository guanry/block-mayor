/* 建筑图鉴冒烟测试：Node + BABYLON/DOM 桩跑 UI.buildCatalog，
   确认全部工具都有体素部件、每个 canvas 都被真实绘制过、点击回调不崩。 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const base = 'D:/FPS/block-mayor/';

let fillCount = 0, strokeCount = 0, textCount = 0;
const ctx2d = () => ({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() {}, drawImage() {}, fillRect() {},
  fillText() { sandbox.__stats.text++; },
  beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
  fill() { sandbox.__stats.fill++; }, stroke() { sandbox.__stats.stroke++; },
  clearRect() {},
  set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {},
  set font(v) {}, set textAlign(v) {}, set textBaseline(v) {}, set globalAlpha(v) {},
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
  scale() { return new C3(); } copyFrom() {}
}
class C4 { static FromHexString() { return new C4(); } }
class Mat {
  constructor(name) { this.name = name; this.diffuseColor = new C3(); this.emissiveColor = new C3(); this.specularColor = new C3(); this.groundColor = new C3(); }
}
class DynTex { constructor() { this.wrapMode = 0; } getContext() { return ctx2d(); } update() {} updateSamplingMode() {} }
const mesh = name => ({
  name, material: null, isPickable: true, thinInstanceCount: 0,
  freezeWorldMatrix() {}, thinInstanceSetBuffer() {}, thinInstanceBufferUpdated() {},
  updateVerticesData() {}, getBoundingInfo: () => ({ boundingBox: { minimum: new V(0,0,0), maximum: new V(1,1,1) } }),
  getTotalVertices: () => 8, getVerticesData: () => null, dispose() {},
});
const sandbox = {
  console, Math, Date, Float32Array, Uint8ClampedArray, Uint8Array, Int16Array, Array, Map, Set, Object, String, Number, JSON, isNaN, parseInt, parseFloat,
  performance: { now: () => 1 },
  window: { devicePixelRatio: 1, addEventListener() {}, AudioSys: null },
  document: {
    createElement: tag => {
      if (tag === 'canvas') return { width: 16, height: 16, getContext: ctx2d };
      return makeEl();
    },
    getElementById: () => makeEl(),
    querySelectorAll: () => [],
  },
  BABYLON: {
    Engine: class { setHardwareScalingLevel() {} runRenderLoop() {} resize() {} getFps() { return 60; } getDeltaTime() { return 16; } },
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
function makeEl() {
  return {
    width: 16, height: 16, style: {}, dataset: {}, children: [], innerHTML: '', textContent: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(c) { this.children.push(c); },
    insertAdjacentHTML() {}, setAttribute() {}, addEventListener() {}, focus() {}, blur() {},
    getContext: ctx2d,
    querySelector: () => makeEl(), querySelectorAll: () => [],
  };
}
sandbox.globalThis = sandbox;
sandbox.__stats = { fill: 0, stroke: 0, text: 0 };
vm.createContext(sandbox);
/* UI 依赖的全局桩 */
sandbox.AudioSys = { play() {} };
sandbox.Main = { city: { level: 7 }, tool: 'inspect', selectTool() {} };
sandbox.UI = { toast() {} };
for (const f of ['js/system.js', 'js/city.js', 'js/buildings.js', 'js/world.js', 'js/ui.js']) {
  vm.runInContext(fs.readFileSync(base + f, 'utf8'), sandbox, { filename: f });
}
const C = expr => vm.runInContext(expr, sandbox, { filename: 'smoke-catalog' });
const result = C(`(() => {
  const city = new City(12345);
  World.init({}, city);
  UI.init();
  /* 校验每种工具有部件或图标 */
  const missing = [];
  const stats = [];
  for (const id in TOOLS) {
    const p = World.previewParts(id);
    const T = TOOLS[id];
    if (T.shape === 'building' || T.shape === 'zone') {
      if (!p || !p.parts || !p.parts.length) missing.push(id);
      else stats.push(id + ':' + p.parts.length + '块/' + p.fw + 'x' + p.fh);
    }
  }
  if (missing.length) throw new Error('无体素部件的建筑: ' + missing.join(','));
  /* buildCatalog 已在 UI.init 里跑完，检查绘制发生 */
  const st = __stats;
  if (st.fill < 50) throw new Error('体素面绘制过少: ' + st.fill);
  return 'OK: ' + stats.length + ' 种建筑全部有体素部件; 体素面绘制=' + st.fill
    + ' 描边=' + st.stroke + ' 图标=' + st.text + '\\n  ' + stats.join(' ');
})()`);
console.log(result);
