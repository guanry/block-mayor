/* ============================================================
 * 方块市长 BLOCK MAYOR —— world.js
 * Babylon 场景：相机/光照/昼夜、像素纹理工厂、
 * thin-instance 体素渲染（建筑/道路/树/车/霓虹）、拾取
 * ============================================================ */
'use strict';

/* 参与阴影的静态网格：既投影也接收 */
const SHADOW_MESHES = ['cubeSolid', 'cubeWin', 'cubeBand', 'cubeBandOff', 'cubeNeon'];

/* 市民配色（模块级常量，避免每帧新建数组） */
const CZ_SHIRTS = ['#d95f5f', '#4f8fd9', '#e8c840', '#59b36a', '#b06ad9'];
const CZ_SKIN = ['#f2c9a0', '#d9a77a', '#a8754f'];

const World = {
  engine: null, scene: null, camera: null, canvas: null,
  sun: null, hemi: null,
  ground: null,
  meshes: {},
  _winNight: false,
  _heatView: false,
  _city: null,

  /* ---------- 坐标换算 ---------- */
  g2w(x) { return x - MAP_W / 2 + 0.5; },
  g2wz(y) { return y - MAP_H / 2 + 0.5; },
  w2g(v) { return Math.round(v + MAP_W / 2 - 0.5); },

  /* ============================================================
   * 初始化
   * ============================================================ */
  init(canvas, city) {
    this.canvas = canvas;
    this._city = city;
    const engine = new BABYLON.Engine(canvas, true, {
      stencil: false, antialias: true, powerPreference: 'high-performance', doNotHandleContextLost: true,
    });
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
    this.engine = engine;

    const scene = new BABYLON.Scene(engine);
    scene.clearColor = BABYLON.Color4.FromHexString('#8ec7ebff');
    scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0012;
    scene.fogColor = new BABYLON.Color3(0.56, 0.78, 0.92);
    scene.skipPointerMovePicking = true;
    this.scene = scene;

    /* 相机（输入由 main.js 接管：右键旋转/中键平移/滚轮缩放/WASD）
       开局：站在市政厅门脸一侧（南向 +z）的俯视等距视角，对准 3×3 占地中心 */
    const camera = new BABYLON.ArcRotateCamera('cam', 1.25, 0.72, 24, BABYLON.Vector3.Zero(), scene);
    camera.lowerBetaLimit = 0.12; camera.upperBetaLimit = 1.42;
    camera.lowerRadiusLimit = 7; camera.upperRadiusLimit = 95;
    camera.minZ = 0.5; camera.maxZ = 400;
    camera.inputs.clear();
    camera.fov = 0.62;
    camera.target.x = World.g2w(city.hall.x);
    camera.target.z = World.g2wz(city.hall.y - 1);   // FOOT_HALL 中心在锚点北一格
    this.camera = camera;
    this.homeView = { alpha: 1.25, beta: 0.72, radius: 24, tx: camera.target.x, tz: camera.target.z };

    /* 光照 */
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0.2, 1, 0.1), scene);
    hemi.intensity = 0.55;
    hemi.diffuse = BABYLON.Color3.FromHexString('#bfd9e8');
    hemi.groundColor = BABYLON.Color3.FromHexString('#3d4a42');
    this.hemi = hemi;
    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.5, -1, -0.4), scene);
    sun.intensity = 1.1;
    sun.diffuse = BABYLON.Color3.FromHexString('#fff2d8');
    sun.specular = new BABYLON.Color3(0.04, 0.04, 0.04);
    this.sun = sun;

    /* 地面（带细网格线的草皮） */
    const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: MAP_W, height: MAP_H }, scene);
    const gm = new BABYLON.StandardMaterial('groundMat', scene);
    gm.diffuseTexture = this._texGrass();
    gm.diffuseTexture.uScale = MAP_W; gm.diffuseTexture.vScale = MAP_H;
    gm.specularColor = new BABYLON.Color3(0, 0, 0);
    ground.material = gm;
    ground.isPickable = true;
    ground.freezeWorldMatrix();
    this.ground = ground;
    /* 四季草地纹理 */
    this._grassTex = [0, 1, 2, 3].map(i => this._texGrass(i));
    this.season = 0;
    this._weatherMod = { fog: 1, gray: 0, sun: 1 };
    /* 雨雪粒子（动态实例） */
    this._precipMax = 260;
    this._precipMat = new Float32Array(this._precipMax * 16);
    this._precipCol = new Float32Array(this._precipMax * 4);
    this.precip = { type: 'none', drops: [] };
    const cubePrecip = this._makeCube('cubePrecip', null);
    this._precipSolid = new BABYLON.StandardMaterial('mPrecip', scene);
    this._precipSolid.diffuseColor = BABYLON.Color3.White();
    this._precipSolid.specularColor = new BABYLON.Color3(0, 0, 0);
    cubePrecip.material = this._precipSolid;
    cubePrecip.thinInstanceSetBuffer('matrix', this._precipMat, 16, false);
    cubePrecip.thinInstanceSetBuffer('color', this._precipCol, 4, false);
    cubePrecip.thinInstanceCount = 0;
    this.meshes.cubePrecip = cubePrecip;
    this.applySeason(this._city.season || 0);
    /* 全部模型均为程序化体素方块（不再加载外部 GLB） */
    this._overlay = null;            // 覆盖视图：null/power/water/traffic/value/pollution

    /* 通用单位立方体（伪 AO 由平行光/半球光面片明暗差实现） */
    const cube = this._makeCube('cubeSolid', null);
    this._matSolid = new BABYLON.StandardMaterial('mSolid', scene);
    this._matSolid.diffuseColor = BABYLON.Color3.White();
    this._matSolid.specularColor = new BABYLON.Color3(0, 0, 0);
    /* MC 风格：16×16 像素噪点乘顶点色，方块表面不再是塑料纯色 */
    this._matSolid.diffuseTexture = this._canvasTex((g, S) => {
      const img = g.createImageData(S, S);
      for (let i = 0; i < S * S; i++) {
        const v = 210 + Math.floor(Math.random() * 45);
        img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }, 16);
    cube.material = this._matSolid;
    this.meshes.cubeSolid = cube;

    /* 窗户立方体（昼/夜两材质切换） */
    const cubeWin = this._makeCube('cubeWin', null);
    this._matWinDay = this._matWindow(false);
    this._matWinNight = this._matWindow(true);
    cubeWin.material = this._matWinDay;
    this.meshes.cubeWin = cubeWin;

    /* 楼层窗带：大体量楼身改为实墙 + 每层一圈窗带；亮灯层（cubeBand）入夜发光，
       熄灯层（cubeBandOff）始终用白天材质，夜景不再整面墙一起亮 */
    this._matBandDay = this._matBand(false);
    this._matBandNight = this._matBand(true);
    const cubeBand = this._makeCube('cubeBand', this._matBandDay);
    this.meshes.cubeBand = cubeBand;
    this.meshes.cubeBandOff = this._makeCube('cubeBandOff', this._matBandDay);

    /* 风车叶片（动态实例，每帧绕轮毂旋转） */
    this.meshes.cubeBlade = this._makeCube('cubeBlade', this._matSolid);
    this._windHubs = []; this._windAng = 0; this._bladeCap = 0;
    this._spDirty = true; this._spaceport = null; this._coalPlants = [];

    /* 霓虹招牌立方体（夜晚自发光） */
    const cubeNeon = this._makeCube('cubeNeon', null);
    this._matNeon = this._matNeonMat();
    cubeNeon.material = this._matNeon;
    this.meshes.cubeNeon = cubeNeon;

    /* 医院玻璃幕墙：半透明，室内病床/前台可见 */
    const cubeGlass = this._makeCube('cubeGlass', null);
    const glassMat = new BABYLON.StandardMaterial('mGlass', this.scene);
    glassMat.diffuseColor = BABYLON.Color3.FromHexString('#9fd0e0');
    glassMat.emissiveColor = BABYLON.Color3.FromHexString('#26434e');
    glassMat.alpha = 0.46;
    glassMat.specularColor = new BABYLON.Color3(0.08, 0.08, 0.08);
    cubeGlass.material = glassMat;
    this.meshes.cubeGlass = cubeGlass;
    /* 医院中文招牌（DynamicTexture 像素字） */
    this._makeHospitalSigns();

    /* 车辆动态实例 */
    const cubeCar = this._makeCube('cubeCar', this._matSolid);
    this._carMat = new Float32Array(TRAFFIC.maxCars * 2 * 16);
    this._carCol = new Float32Array(TRAFFIC.maxCars * 2 * 4);
    cubeCar.thinInstanceSetBuffer('matrix', this._carMat, 16, false);
    cubeCar.thinInstanceSetBuffer('color', this._carCol, 4, false);
    cubeCar.thinInstanceCount = 0;
    this.meshes.cubeCar = cubeCar;

    /* 飞机动态实例（机身+机翼+尾翼 × maxPlanes） */
    const cubePlane = this._makeCube('cubePlane', this._matSolid);
    this._planeMat = new Float32Array(TRAFFIC.maxPlanes * 3 * 16);
    this._planeCol = new Float32Array(TRAFFIC.maxPlanes * 3 * 4);
    cubePlane.thinInstanceSetBuffer('matrix', this._planeMat, 16, false);
    cubePlane.thinInstanceSetBuffer('color', this._planeCol, 4, false);
    cubePlane.thinInstanceCount = 0;
    this.meshes.cubePlane = cubePlane;

    /* 火箭动态实例（发射动画） */
    this._rocketParts = ROCKET_PARTS;
    this._rocketMat = new Float32Array(this._rocketParts.length * 16);
    this._rocketCol = new Float32Array(this._rocketParts.length * 4);
    const cubeRocket = this._makeCube('cubeRocket', this._matSolid);
    cubeRocket.thinInstanceSetBuffer('matrix', this._rocketMat, 16, false);
    cubeRocket.thinInstanceSetBuffer('color', this._rocketCol, 4, false);
    cubeRocket.thinInstanceCount = 0;
    this.meshes.cubeRocket = cubeRocket;
    this.rocketState = { phase: 'stand', t: 0, y: 0, tile: null };

    /* 市民小人动态实例（腿/身/头 × 上限） */
    this._czMax = 40;
    this._czMat = new Float32Array(this._czMax * 3 * 16);
    this._czCol = new Float32Array(this._czMax * 3 * 4);
    const cubeCz = this._makeCube('cubeCitizen', this._matSolid);
    cubeCz.thinInstanceSetBuffer('matrix', this._czMat, 16, false);
    cubeCz.thinInstanceSetBuffer('color', this._czCol, 4, false);
    cubeCz.thinInstanceCount = 0;
    this.meshes.cubeCitizen = cubeCz;

    /* 覆盖视图地块染色（地价/污染等，半透明贴地薄片） */
    const vt = BABYLON.MeshBuilder.CreateBox('viewTint', { width: 0.98, height: 0.03, depth: 0.98 }, scene);
    const vtm = new BABYLON.StandardMaterial('viewTintMat', scene);
    vtm.diffuseColor = BABYLON.Color3.White();
    vtm.emissiveColor = new BABYLON.Color3(0.35, 0.35, 0.35);
    vtm.specularColor = new BABYLON.Color3(0, 0, 0);
    vtm.alpha = 0.62;
    vt.material = vtm;
    vt.isPickable = false; vt.alwaysSelectAsActiveMesh = true; vt.doNotSyncBoundingInfo = true; vt.freezeWorldMatrix();
    vt.thinInstanceCount = 0;
    this.meshes.viewTint = vt;

    /* 分区染色（3 色独立网格） */
    this.meshes.zoneTint = {};
    for (const z of [1, 2, 3]) {
      const q = BABYLON.MeshBuilder.CreateBox('zoneTint' + z, { width: 0.94, height: 0.04, depth: 0.94 }, scene);
      const m = new BABYLON.StandardMaterial('ztMat' + z, scene);
      m.diffuseColor = BABYLON.Color3.FromHexString(TOOLS['zone' + ['R', 'C', 'I'][z - 1]].color);
      m.alpha = 0.42; m.specularColor = new BABYLON.Color3(0, 0, 0);
      m.emissiveColor = m.diffuseColor.scale(0.3);
      q.material = m;
      q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.freezeWorldMatrix();
      q.thinInstanceCount = 0;
      this.meshes.zoneTint[z] = q;
    }

    /* 悬停/拖画预览：绿/红 贴地薄平面（简单 2D 标注目标格） */
    for (const [key, hex] of [['overlayOk', '#5aff7a'], ['overlayBad', '#ff5a4a']]) {
      const q = BABYLON.MeshBuilder.CreateBox(key, { width: 0.94, height: 0.06, depth: 0.94 }, scene);
      const m = new BABYLON.StandardMaterial(key + 'Mat', scene);
      m.diffuseColor = BABYLON.Color3.FromHexString(hex);
      m.alpha = 0.3; m.specularColor = new BABYLON.Color3(0, 0, 0);
      m.emissiveColor = BABYLON.Color3.FromHexString(hex).scale(0.8);
      q.material = m;
      q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.freezeWorldMatrix();
      q.thinInstanceCount = 0;
      this.meshes[key] = q;
    }
    /* 覆盖范围填充（很淡的一层，配合边缘圈看清服务半径） */
    const fillQ = BABYLON.MeshBuilder.CreateBox('overlayFill', { width: 0.94, height: 0.02, depth: 0.94 }, scene);
    const fillM = new BABYLON.StandardMaterial('overlayFillMat', scene);
    fillM.diffuseColor = BABYLON.Color3.FromHexString('#5aff7a');
    fillM.alpha = 0.06; fillM.specularColor = new BABYLON.Color3(0, 0, 0);
    fillM.emissiveColor = BABYLON.Color3.FromHexString('#5aff7a').scale(0.3);
    fillQ.material = fillM;
    fillQ.isPickable = false; fillQ.alwaysSelectAsActiveMesh = true; fillQ.doNotSyncBoundingInfo = true; fillQ.freezeWorldMatrix();
    fillQ.thinInstanceCount = 0;
    this.meshes.overlayFill = fillQ;

    /* 新建建筑闪光（金色薄平面，短暂显示建造落点） */
    const fq = BABYLON.MeshBuilder.CreateBox('flash', { width: 0.96, height: 0.1, depth: 0.96 }, scene);
    const fm = new BABYLON.StandardMaterial('flashMat', scene);
    fm.diffuseColor = BABYLON.Color3.FromHexString('#ffd54a');
    fm.alpha = 0.4; fm.specularColor = new BABYLON.Color3(0, 0, 0);
    fm.emissiveColor = BABYLON.Color3.FromHexString('#ffd54a').scale(0.9);
    fq.material = fm;
    fq.isPickable = false; fq.alwaysSelectAsActiveMesh = true; fq.doNotSyncBoundingInfo = true; fq.freezeWorldMatrix();
    fq.thinInstanceCount = 0;
    this.meshes.flash = fq;
    this.flashState = null;

    /* 水面（地形水格子，静态） */
    this._buildWater();

    /* 道路（5 种纹理网格） */
    this.meshes.roads = {};
    this._roadTexSets = {
      normal: { straight: this._texRoadStraight(false), curve: this._texRoadCurve(false), tjunction: this._texRoadT(false), cross: this._texRoadCross(false) },
      up: { straight: this._texRoadStraight(true), curve: this._texRoadCurve(true), tjunction: this._texRoadT(true), cross: this._texRoadCross(true) },
    };
    this._roadProto = {
      straight: { tex: this._roadTexSets.normal.straight },
      curve: { tex: this._roadTexSets.normal.curve },      // 纹理连接 北+东
      tjunction: { tex: this._roadTexSets.normal.tjunction },      // 纹理缺口朝南
      cross: { tex: this._roadTexSets.normal.cross },
      deck: { tex: this._texBridge() },
    };
    for (const k in this._roadProto) {
      const r = BABYLON.MeshBuilder.CreateBox('road_' + k, { width: 1.0, height: 0.1, depth: 1.0 }, scene);
      const m = new BABYLON.StandardMaterial('roadMat_' + k, scene);
      m.diffuseTexture = this._roadProto[k].tex;
      m.specularColor = new BABYLON.Color3(0, 0, 0);
      m.emissiveColor = new BABYLON.Color3(0, 0, 0);
      r.material = m;
      r.isPickable = false; r.alwaysSelectAsActiveMesh = true; r.doNotSyncBoundingInfo = true; r.freezeWorldMatrix();
      r.thinInstanceCount = 0;
      this.meshes.roads[k] = r;
    }
    this.syncCity();
    this.setShadowQuality(typeof UI !== 'undefined' && UI.settings ? UI.settings.shadow : 2048);
    return this;
  },

  /* ============================================================
   * 阴影：太阳平行光 + 正交阴影贴图，覆盖整张 64×64 地图
   * 只让静态网格（楼/树/路灯）投影，车/市民/飞机/火箭/叶片不投影（否则阴影图要每帧刷新）。
   * thin-instance 网格的包围盒是单位方块，所以不能用自动范围，改为固定视锥 + 手动定位光源。
   * size：0=关，1024=低，2048=高
   * ============================================================ */
  setShadowQuality(size) {
    size = +size || 0;
    if (this._shadowGen) { this._shadowGen.dispose(); this._shadowGen = null; }
    const rcv = on => {
      if (this.ground) this.ground.receiveShadows = on;
      for (const k of SHADOW_MESHES) if (this.meshes[k]) this.meshes[k].receiveShadows = on;
      if (this.meshes.roads) for (const k in this.meshes.roads) this.meshes.roads[k].receiveShadows = on;
    };
    this._shadowSize = size;
    if (!size || !BABYLON.ShadowGenerator) { rcv(false); return; }
    try {
      const sun = this.sun;
      sun.shadowFrustumSize = 112;
      sun.shadowMinZ = 1; sun.shadowMaxZ = 240;
      const sg = new BABYLON.ShadowGenerator(size, sun);
      /* 偏移 ≈ 1 个阴影图像素（112/2048≈0.055），避免大块平地（广场/地基薄板）随光照角度变化出现闪烁的细碎花纹 */
      sg.bias = 0.0015;
      sg.normalBias = 0.05;
      if (sg.usePercentageCloserFiltering !== undefined) {
        sg.usePercentageCloserFiltering = true;
        if (BABYLON.ShadowGenerator.QUALITY_LOW !== undefined) sg.filteringQuality = BABYLON.ShadowGenerator.QUALITY_LOW;
      }
      for (const k of SHADOW_MESHES) if (this.meshes[k]) sg.addShadowCaster(this.meshes[k]);
      const sm = sg.getShadowMap();
      if (sm) sm.refreshRate = 0;           // 仅在需要时重绘（见 updateShadows）
      this._shadowGen = sg;
      this._shadowDirty = true; this._shadowT = 0;
      rcv(true);
      this._shadowPose();
    } catch (err) {
      console.warn('[shadow] 创建失败，已关闭阴影', err);
      this._shadowGen = null; rcv(false);
    }
  },

  /* 光源放到地图中心沿反方向 100 处（固定视锥以光源位置为中心）；日出日落/夜间淡出阴影 */
  _shadowPose() {
    const sun = this.sun, sg = this._shadowGen;
    if (!sun || !sg) return;
    const d = sun.direction;
    sun.position = new BABYLON.Vector3(-d.x * 100, -d.y * 100, -d.z * 100);
    const e = this._sunElev === undefined ? 1 : this._sunElev;
    /* 太阳低于 ~7° 或夜间：无阴影；0.12~0.4 之间渐强（darkness 1=无阴影，越小越黑） */
    const f = clamp((e - 0.12) / 0.28, 0, 1);
    sg.setDarkness(1 - f * 0.5 * (1 - 0.25 * (this._weatherMod ? this._weatherMod.gray : 0)));
  },

  /* 每帧调用。阴影图与接收端用同一个光照矩阵，所以光照方向变了就必须在同一帧重绘阴影图——
     之前每 0.1 秒才重绘一次，两次之间"新角度读旧图"，阴影就在地上来回跳（闪）。
     现在：太阳方向变了 / 城市变了 → 当帧重绘；方向没变（暂停）→ 不重绘；夜里没有阴影 → 不重绘 */
  updateShadows(dt) {
    const sg = this._shadowGen;
    if (!sg) return;
    const d = this.sun.direction;
    const k = this._shadowDir || (this._shadowDir = [NaN, NaN, NaN]);
    const moved = !(Math.abs(d.x - k[0]) < 1e-5 && Math.abs(d.y - k[1]) < 1e-5 && Math.abs(d.z - k[2]) < 1e-5);
    const visible = (this._sunElev === undefined ? 1 : this._sunElev) > 0.1;   // 与 _shadowPose 的淡出起点一致
    if (!moved && !this._shadowDirty) return;
    k[0] = d.x; k[1] = d.y; k[2] = d.z;
    this._shadowPose();                        // 光源位置与浓度跟随当前方向（每帧，平滑）
    if (!visible && !this._shadowDirty) return;
    this._shadowDirty = false;
    const sm = sg.getShadowMap();
    if (sm) sm.refreshRate = 0;                // 0 = 下一次渲染重绘一次
  },

  _makeCube(name, material) {
    const cube = BABYLON.MeshBuilder.CreateBox(name, { width: 1, height: 1, depth: 1 }, this.scene);
    cube.isPickable = false;
    if (material) cube.material = material;
    cube.alwaysSelectAsActiveMesh = true;
    cube.doNotSyncBoundingInfo = true;
    cube.freezeWorldMatrix();
    cube.thinInstanceCount = 0;
    return cube;
  },

  /* ============================================================
   * 像素纹理工厂（Canvas 16×16，Nearest 采样）
   * ============================================================ */
  _canvasTex(draw, size) {
    const S = size || 16;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    draw(g, S);
    const dt = new BABYLON.DynamicTexture('dyn' + Math.random(), { width: S, height: S }, this.scene, false);
    dt.wrapMode = BABYLON.Texture.WRAP_ADDRESSMODE;
    const g2 = dt.getContext();
    g2.drawImage(c, 0, 0);
    dt.update(false);
    dt.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE);
    return dt;
  },

  _texGrass(season) {
    const cfg = [
      { base: '#7ec850', shades: ['#74be48', '#86d058', '#6db844'] },      // 春 嫩绿
      { base: '#58a840', shades: ['#4f9c3a', '#61b248', '#468f34'] },      // 夏 深绿
      { base: '#b0a04e', shades: ['#a89040', '#c0ac58', '#988638'] },      // 秋 金黄
      { base: '#dfe6ea', shades: ['#d2dae0', '#eef2f6', '#c4ced8'] },      // 冬 雪原
    ][season || 0];
    return this._canvasTex((g) => {
      g.fillStyle = cfg.base; g.fillRect(0, 0, 16, 16);
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 34; i++) {
        g.fillStyle = cfg.shades[(rnd() * cfg.shades.length) | 0];
        g.fillRect((rnd() * 16) | 0, (rnd() * 16) | 0, 1 + (rnd() < 0.3 ? 1 : 0), 1);
      }
      g.fillStyle = 'rgba(0,0,0,.09)'; g.fillRect(15, 0, 1, 16); g.fillRect(0, 15, 16, 1);
    });
  },

  /* 季节应用：草地纹理 + 记录当前季节（树木色彩用） */
  applySeason(season) {
    this.season = season;
    if (this.ground && this._grassTex) this.ground.material.diffuseTexture = this._grassTex[season];
  },

  _texWhite() {
    return this._canvasTex((g) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 4, 4);
    }, 4);
  },

  _roadBase(g, up) {
    g.fillStyle = '#565a60'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#4e5257';
    let seed = 31;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 20; i++) g.fillRect((rnd() * 16) | 0, (rnd() * 16) | 0, 1, 1);
    g.fillStyle = '#43474c'; g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1);
    if (up) {
      /* Lv4+ 道路升级：四周人行道 */
      g.fillStyle = '#b0aca4'; g.fillRect(0, 0, 3, 16); g.fillRect(13, 0, 3, 16); g.fillRect(0, 0, 16, 3); g.fillRect(0, 13, 16, 3);
      g.fillStyle = '#98948c'; g.fillRect(3, 0, 1, 16); g.fillRect(12, 0, 1, 16); g.fillRect(0, 3, 16, 1); g.fillRect(0, 12, 16, 1);
    }
  },
  /* 路面纯深灰：无白色车道线（用户反馈旧纹路乱），仅底色+噪点+暗色路缘 */
  _texRoadStraight(up) { return this._canvasTex((g) => { this._roadBase(g, up); }); },
  _texRoadCurve(up)    { return this._canvasTex((g) => { this._roadBase(g, up); }); },
  _texRoadT(up)        { return this._canvasTex((g) => { this._roadBase(g, up); }); },
  _texRoadCross(up)    { return this._canvasTex((g) => { this._roadBase(g, up); }); },
  _texBridge() {
    return this._canvasTex((g) => {
      g.fillStyle = '#9a6b45'; g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#8a5c3a';
      for (let y = 0; y < 16; y += 4) g.fillRect(0, y, 16, 1);
      g.fillStyle = '#a87a50';
      for (let y = 2; y < 16; y += 4) g.fillRect(0, y, 16, 1);
    });
  },

  _matWindow(night) {
    const m = new BABYLON.StandardMaterial(night ? 'winN' : 'winD', this.scene);
    const tex = this._texWindow(night);
    m.diffuseTexture = tex;
    if (night) {
      m.emissiveTexture = tex;               // 夜晚窗格自发光
      m.emissiveColor = new BABYLON.Color3(0.85, 0.85, 0.85);
    }
    m.specularColor = new BABYLON.Color3(0, 0, 0);
    return m;
  },
  /* 窗带材质：32×8 一行 8 扇窗（窗带盒子细长，正好不拉伸） */
  _matBand(night) {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 8;
    const g = c.getContext('2d');
    g.fillStyle = night ? '#2a2e36' : '#59606c'; g.fillRect(0, 0, 32, 8);
    let seed = 41;
    const rnd = () => (seed = (seed * 69621) % 2147483647) / 2147483647;
    for (let i = 0; i < 8; i++) {
      const lit = night && rnd() < 0.72;
      g.fillStyle = night ? (lit ? (rnd() < 0.5 ? '#ffd977' : '#ffc452') : '#1f2430') : '#9cc4dc';
      g.fillRect(i * 4 + 1, 1, 3, 6);
      if (!night) { g.fillStyle = '#c4e0f0'; g.fillRect(i * 4 + 1, 1, 3, 1); }
    }
    const dt = new BABYLON.DynamicTexture('band' + (night ? 'N' : 'D'), { width: 32, height: 8 }, this.scene, false);
    dt.wrapMode = BABYLON.Texture.WRAP_ADDRESSMODE;
    dt.getContext().drawImage(c, 0, 0);
    dt.update(false);
    dt.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE);
    const m = new BABYLON.StandardMaterial(night ? 'bandN' : 'bandD', this.scene);
    m.diffuseTexture = dt;
    if (night) { m.emissiveTexture = dt; m.emissiveColor = new BABYLON.Color3(0.9, 0.9, 0.9); }
    m.specularColor = new BABYLON.Color3(0, 0, 0);
    return m;
  },
  _texWindow(night) {
    return this._canvasTex((g) => {
      g.fillStyle = night ? '#3a3f4a' : '#4a5160'; g.fillRect(0, 0, 16, 16);
      let seed = 97;
      const rnd = () => (seed = (seed * 69621) % 2147483647) / 2147483647;
      for (let y = 1; y < 15; y += 3) {
        for (let x = 1; x < 15; x += 3) {
          const lit = night && rnd() < 0.62;
          g.fillStyle = lit ? (rnd() < 0.5 ? '#ffd977' : '#ffc452') : (night ? '#1f2430' : '#8fb6cf');
          g.fillRect(x, y, 2, 2);
        }
      }
    });
  },

  _matNeonMat() {
    const m = new BABYLON.StandardMaterial('mNeon', this.scene);
    m.diffuseColor = BABYLON.Color3.White();
    m.emissiveTexture = this._texWhite();
    m.emissiveColor = new BABYLON.Color3(0.10, 0.10, 0.12);   // 白天微光，入夜调亮
    m.specularColor = new BABYLON.Color3(0, 0, 0);
    return m;
  },

  /* 医院招牌：中文像素字，NEAREST 采样保持体素风 */
  _makeHospitalSigns() {
    const defs = [
      ['hospName', ['医院'], '#8e3f34', '#ffffff', 118],   // 楼顶大牌匾
      ['hospER', ['急诊 入口'], '#22262b', '#ffffff', 50],
      ['hospPharm', ['药房 窗口内'], '#22262b', '#ffffff', 42],
      ['hospSide', ['健康', '社区', '关怀每一步'], '#8e3f34', '#ffffff', 88, [1.15, 1.15, 0.5]],
      ['hallName', ['市政厅'], '#e8e0cc', '#8e3f34', 76],
      ['schoolName', ['学校'], '#e8d3a0', '#4a3520', 118],   // 草创：乡村小学木牌
      ['schoolName1', ['学校'], '#f2efe6', '#8e3f34', 118],  // 小镇：白底红字石匾
      ['schoolName2', ['学校'], '#2f5fa8', '#ffffff', 118],  // 现代：蓝底白字
      ['schoolName3', ['未来学院'], '#0b1a2a', '#4fc4ff', 64],   // 未来：深色底 + 青色发光字
      ['clinicName', ['卫生所'], '#e8d3a0', '#8e3f34', 80],
      ['hospName2', ['医院'], '#c43a3a', '#ffffff', 118],
      ['hospName3', ['医疗中心'], '#0b1a2a', '#4fff8f', 60],
      ['policeName0', ['治安'], '#e8d3a0', '#2f3f5f', 118],
      ['policeName1', ['警察'], '#f2efe6', '#2f5fa8', 118],
      ['policeName2', ['公安'], '#2f5fa8', '#ffffff', 118],
      ['policeName3', ['安全中心'], '#0b1a2a', '#4f8fff', 60],
      ['fireName0', ['救火'], '#e8d3a0', '#8e3f34', 118],
      ['fireName1', ['消防'], '#f2efe6', '#c43a3a', 118],
      ['fireName2', ['消防站'], '#c43a3a', '#ffffff', 80],
      ['fireName3', ['应急中心'], '#0b1a2a', '#ff9a30', 60],
      ['hallName3', ['市政中心'], '#0b1a2a', '#ffcf5e', 60],
    ];
    this._signKeys = defs.map(d => d[0]);
    for (const [name, lines, bg, fg, fontSize, sizes] of defs) {
      const tex = this._canvasTex((g, S) => {
        g.fillStyle = bg; g.fillRect(0, 0, S, S);
        g.fillStyle = fg;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        /* 每行独立字号（如侧面牌匾"关怀每一步"小字）：sizes 为比例数组 */
        const n = lines.length;
        const weights = sizes || lines.map(() => 1);
        const total = weights.reduce((a, b) => a + b, 0);
        let acc = 0;
        lines.forEach((ln, i) => {
          const h = weights[i] / total;
          const fs = Math.round(fontSize * (0.55 + 0.45 * weights[i] / Math.max(...weights)));
          g.font = `bold ${fs}px "Microsoft YaHei", "PingFang SC", sans-serif`;
          g.fillText(ln, S / 2, S * (acc + h / 2));
          acc += h;
        });
      }, 256);
      const m = new BABYLON.StandardMaterial(name + 'Mat', this.scene);
      m.diffuseTexture = tex;
      m.emissiveTexture = tex;
      m.emissiveColor = new BABYLON.Color3(0.5, 0.5, 0.5);
      m.specularColor = new BABYLON.Color3(0, 0, 0);
      const q = BABYLON.MeshBuilder.CreateBox(name, { width: 1, height: 1, depth: 0.04 }, this.scene);
      q.material = m;
      q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.freezeWorldMatrix();
      q.thinInstanceCount = 0;
      this.meshes[name] = q;
    }
  },

  /* ============================================================
   * 水面
   * ============================================================ */
  _buildWater() {
    const tiles = this._city.tiles.filter(t => t.terrain === T_WATER && !t.road);
    const q = BABYLON.MeshBuilder.CreateBox('water', { width: 1, height: 0.06, depth: 1 }, this.scene);
    const m = new BABYLON.StandardMaterial('waterMat', this.scene);
    m.diffuseColor = BABYLON.Color3.FromHexString('#3f9fdf');
    m.alpha = 0.86;
    m.specularColor = new BABYLON.Color3(0.25, 0.3, 0.3);
    m.emissiveColor = BABYLON.Color3.FromHexString('#1a4a78');
    q.material = m;
    q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.freezeWorldMatrix();
    const mats = [];
    for (const t of tiles) mats.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, this.g2w(t.x), 0.02, this.g2wz(t.y), 1);
    if (mats.length) {
      q.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
      q.thinInstanceCount = mats.length / 16;
    }
    this.meshes.water = q;
    this._waterMat = m;
  },

  /* 体素建筑原型来自 buildings.js（纯数据，渲染与图鉴共用） */
  protos: Buildings.protos,


  _pushBox(mats, cols, x, y, z, w, h, d, ry, color) {
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    mats.push(
      c * w, 0, s * w, 0,
      0, h, 0, 0,
      -s * d, 0, c * d, 0,
      x, y, z, 1
    );
    if (cols) {
      const col = _COLORS(color);
      cols.push(col[0], col[1], col[2], 1);
    }
  },

  _setInstances(mesh, mats, cols, isStatic) {
    if (!mats.length) { mesh.thinInstanceCount = 0; return; }
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, isStatic !== false);
    if (cols) mesh.thinInstanceSetBuffer('color', new Float32Array(cols), 4, isStatic !== false);
    mesh.thinInstanceCount = mats.length / 16;
  },

  /* ============================================================
   * 城市同步：地块 → 实例缓冲（布局/状态变化时调用）
   * ============================================================ */
  syncCity() {
    const city = this._city;
    const ov = this._overlay;
    const tintM = [], tintC = [];
    /* 覆盖视图配色 */
    const GRAY = '#7d838c';
    const lvCol = v => v < 50 ? _mixHex('#e0523f', '#f2c94c', clamp(v / 50, 0, 1)) : _mixHex('#f2c94c', '#3fbf5a', clamp((v - 50) / 40, 0, 1));
    const polCol = p => _mixHex('#f2d16b', '#7a3f1a', clamp(p / 1.2, 0, 1));
    const tc = h => (ov ? _mix(h, GRAY, 0.6) : h);
    const ovBld = (col, b, t) => {
      if (ov === 'power' || ov === 'water') {
        const isPwr = ov === 'power';
        if (isPwr ? (b.type === 'power_coal' || b.type === 'power_wind' || b.type === 'solar') : b.type === 'water_plant')
          return _mix(col, isPwr ? '#ffd54a' : '#4fc4ff', b.offline > 0 ? 0.2 : 0.6);
        const use = isPwr ? city.bldPowerUse(b) : city.bldWaterUse(b);
        if (!use) return _mix(col, GRAY, 0.6);
        return (isPwr ? b.powered : b.watered) ? _mix(col, isPwr ? '#3fd65a' : '#3fa8ff', 0.5) : _mix(col, '#ff3b30', 0.72);
      }
      if (ov === 'value') return _mix(col, lvCol(city.landValue[t.i]), 0.6);
      if (ov === 'pollution') { const p = city.pollution[t.i]; return p > 0.04 ? _mix(col, polCol(p), 0.65) : _mix(col, GRAY, 0.6); }
      return _mix(col, GRAY, 0.6);
    };
    const solidM = [], solidC = [], winM = [], winC = [], neonM = [], neonC = [], glassM = [], glassC = [];
    const bandM = [], bandC = [], bandOffM = [], bandOffC = [];
    const windHubs = [], coalTiles = [];
    const signs = {};
    for (const k of this._signKeys) signs[k] = [];
    const roadBufs = { straight: [], curve: [], tjunction: [], cross: [], deck: [] };
    const tint = { 1: [], 2: [], 3: [] };

    for (const t of city.tiles) {
      const wx = this.g2w(t.x), wz = this.g2wz(t.y);
      /* 市政厅所在格逻辑上是路（初始路横穿、水电沿路 BFS 需要），
         但视觉上不画凸起路面块——否则路面会把市政厅下半截埋住、从底下露出来 */
      if (t.road && !t.bld) {
        this._roadShape(t);
        const roc = ov === 'power' ? (t.rpower ? '#ffe08a' : '#8a8a8a') : ov === 'water' ? (t.rwater ? '#9fd8ff' : '#8a8a8a')
          : (ov && ov !== 'traffic') ? '#b8b8b8' : null;
        roadBufs[t._rk].push([wx, wz, t._ry, t.bridge ? 0.2 : 0.05, t.congestion || 0, roc]);
        /* 路缘石：只画在路网外缘（相邻格不是路），否则连续路面内部会出现横档 */
        if (!t.bridge) {
          const sides = [
            [0, -1, 0, -0.5, 1.04, 0.04],
            [0, 1, 0, 0.5, 1.04, 0.04],
            [-1, 0, -0.5, 0, 0.04, 1.0],
            [1, 0, 0.5, 0, 0.04, 1.0],
          ];
          for (const [dx, dy, ox, oz, w, d] of sides) {
            const nb = this._city.tile(t.x + dx, t.y + dy);
            if (nb && nb.road) continue;
            this._pushBox(solidM, solidC, wx + ox, 0.11, wz + oz, w, 0.05, d, 0, '#c9c4b8');
          }
          /* 路口转角铺装：四个角的小白块 */
          if (t._rk === 'cross' || t._rk === 'tjunction') {
            for (const [ox, oz] of [[-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44]]) {
              this._pushBox(solidM, solidC, wx + ox, 0.12, wz + oz, 0.12, 0.03, 0.12, 0, '#f0eee2');
            }
          }
        }
        /* 路旁路灯：沿路外缘交错布置，避开建筑与水面；桥上装在护栏边 */
        const lampSides = [
          [0, -1, 0, -0.45, false],
          [0, 1, 0, 0.45, false],
          [-1, 0, -0.45, 0, true],
          [1, 0, 0.45, 0, true],
        ];
        for (const [dx, dy, lx, lz, alongX] of lampSides) {
          const nb = this._city.tile(t.x + dx, t.y + dy);
          if (nb && (nb.road || nb.bld || nb.hold)) continue;
          if (!t.bridge && nb && nb.terrain === T_WATER) continue;
          const along = alongX ? t.x : t.y;
          const parity = ((along % 2) + 2) % 2;
          if (parity !== ((dx > 0 || dy > 0) ? 1 : 0)) continue;
          const px = wx + lx, pz = wz + lz;
          const baseY = t.bridge ? 0.25 : 0.1;
          this._pushBox(solidM, solidC, px, baseY + 0.03, pz, 0.12, 0.06, 0.12, 0, '#8b8578');
          this._pushBox(solidM, solidC, px, baseY + 0.3, pz, 0.055, 0.5, 0.055, 0, '#3f444a');
          this._pushBox(neonM, neonC, px, baseY + 0.57, pz, 0.15, 0.1, 0.15, 0, '#ffe9a0');
        }
        if (t.bridge) {
          const ns = t._bd === 'NS';
          if (ns) {
            this._pushBox(solidM, solidC, wx - 0.44, 0.3, wz, 0.06, 0.06, 0.94, 0, '#d9d3c8');
            this._pushBox(solidM, solidC, wx + 0.44, 0.3, wz, 0.06, 0.06, 0.94, 0, '#d9d3c8');
          } else {
            this._pushBox(solidM, solidC, wx, 0.3, wz - 0.44, 0.94, 0.06, 0.06, 0, '#d9d3c8');
            this._pushBox(solidM, solidC, wx, 0.3, wz + 0.44, 0.94, 0.06, 0.06, 0, '#d9d3c8');
          }
        }
        continue;
      }
      if (t.terrain === T_WATER) continue;
      /* 地价/污染视图：空地贴地染色 */
      if ((ov === 'value' || ov === 'pollution') && !t.bld && !t.hold) {
        if (ov === 'value') this._pushBox(tintM, tintC, wx, 0.05, wz, 1, 1, 1, 0, lvCol(city.landValue[t.i]));
        else if (city.pollution[t.i] > 0.04) this._pushBox(tintM, tintC, wx, 0.05, wz, 1, 1, 1, 0, polCol(city.pollution[t.i]));
      }
      if (t.terrain === T_TREE) {
        /* 双层树冠，随季节变色：春嫩绿偶开花 / 夏深绿 / 秋橙红 / 冬雪冠 */
        const s = 0.72 + ((t.x * 7 + t.y * 13) % 5) * 0.09;
        const TP = [
          { a: ['#6fbf5f', '#59d95c', '#7cc96a'], b: '#4f9f4a', bl: 0.14, pa: '#e8a0c0', pb: '#f2c4d8' },
          { a: ['#3f9f45', '#35903f', '#44954a'], b: '#2f7a38', bl: 0, pa: '', pb: '' },
          { a: ['#d98f3f', '#c96f3a', '#e0b040'], b: '#a86030', bl: 0, pa: '', pb: '' },
          { a: ['#eef2f6', '#d8e0e8', '#e4ebf2'], b: '#c4ced8', bl: 0, pa: '', pb: '' },
        ][this.season || 0];
        const blossom = TP.bl > 0 && (t.x * 13 + t.y * 7) % 8 === 0;
        const c1 = blossom ? TP.pa : TP.a[(t.x + t.y) % TP.a.length];
        const c2 = blossom ? TP.pb : TP.b;
        /* 树坑 + 散落小石头 */
        this._pushBox(solidM, solidC, wx, 0.02, wz, 0.5, 0.04, 0.5, 0, tc('#5a4a36'));
        const h = (t.x * 7 + t.y * 13) % 10;
        if (h < 4) this._pushBox(solidM, solidC, wx + 0.3, 0.035, wz + 0.18, 0.07, 0.05, 0.06, h * 0.4, '#8f8a80');
        if (h > 6) this._pushBox(solidM, solidC, wx - 0.28, 0.03, wz - 0.2, 0.05, 0.04, 0.05, h * 0.3, '#9a958c');
        this._pushBox(solidM, solidC, wx, 0.16, wz, 0.09, 0.26, 0.09, 0, tc('#7a5c3a'));
        this._pushBox(solidM, solidC, wx, 0.30 + s * 0.13, wz, 0.36 * s + 0.14, 0.26 * s + 0.16, 0.36 * s + 0.14, 0, tc(c1));
        this._pushBox(solidM, solidC, wx, 0.44 + s * 0.35, wz, 0.22 * s + 0.10, 0.18 * s + 0.12, 0.22 * s + 0.10, 0, tc(c2));
        continue;
      }
      if (t.zone && !t.bld) { tint[t.zone].push([wx, wz]); continue; }
      const b = t.bld;
      if (!b) continue;
      if (b.type === 'power_coal') coalTiles.push(t);
      /* 多格建筑：以占地包围盒中心为渲染原点，锚点只负责逻辑归属 */
      let ox = wx, oz = wz, fpW = 1, fpH = 1;
      if (b.foot && b.foot.length > 1) {
        const fb = footBounds(b.foot);
        fpW = fb.w; fpH = fb.h;
        ox = this.g2w(t.x + fb.cx);
        oz = this.g2wz(t.y + fb.cy);
      }
      const burning = b.onFire, dead = b.abandoned || b.type === 'ruin';
      /* 门窗（本地 +z 面）朝向：
         多格公共设施用放置时记录的旋转 b.rot（与邻路一致，含 fallback），门脸必朝路；
         分区楼房按邻接道路朝向，四向无路时按 variant 随机；机场跑道固定。 */
      let yaw = 0;
      if (b.foot && b.foot.length > 1) {
        yaw = (b.rot || 0) * Math.PI / 2;
      } else if (b.zone && b.level > 0) {
        const rN = city.isRoad(t.x, t.y - 1), rS = city.isRoad(t.x, t.y + 1);
        const rW = city.isRoad(t.x - 1, t.y), rE = city.isRoad(t.x + 1, t.y);
        yaw = rS ? 0 : rE ? Math.PI * 1.5 : rN ? Math.PI : rW ? Math.PI / 2
            : (b.variant % 4) * Math.PI / 2;
      }
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      const parts = this._bldParts(t, b);
      /* 市政厅坐在浅石台上（lift 0.16，路面顶 0.10）：
         底座从草地填起，台阶收进格内不压路 */
      const lift = (b.type === 'hall') ? 0.16 : 0;   // 市政厅浅台基（路面顶 0.10）
      if (lift > 0) this._pushBox(solidM, solidC, ox, lift / 2, oz, fpW - 0.02, lift, fpH - 0.02, 0, '#b8b2a0');
      if (b.type === 'power_wind') {
        windHubs.push({ x: ox, z: oz + 0.18, y: 1.72 + lift, spin: !dead && !burning && !(b.offline > 0),
          phase: (t.i * 0.37) % (Math.PI * 2), col: dead ? '#777777' : ov ? _mix('#f4f6f8', GRAY, 0.6) : '#f4f6f8' });
      }
      for (const p of parts) {
        if (p.dyn) continue;              // 动态部件（风车叶片/火箭）由逐帧更新绘制
        let col = p.c;
        if (dead && !burning) col = _dim(col, 0.5);
        else if (burning) col = _mix(col, '#ff6a30', 0.4);
        if (ov) col = ovBld(col, b, t);
        let px = p.x || 0, pz = p.z || 0, pry = p.ry || 0;
        if (yaw) {
          const nx = px * cs - pz * sn;
          pz = px * sn + pz * cs;
          px = nx;
          pry += yaw;
        }
        /* 大体量带窗楼身 → 实墙 + 每层窗带（层高 0.24，亮灯层按地块/楼层哈希约 64%） */
        if (p.win && p.h >= 0.3 && p.w >= 0.3 && p.d >= 0.3) {
          this._pushBox(solidM, solidC, ox + px, p.y + lift, oz + pz, p.w, p.h, p.d, pry, col);
          const top = p.y + p.h / 2;
          const bandCol = ov ? col : (dead ? '#777777' : burning ? '#ffb090' : '#ffffff');
          let k = 0;
          for (let y = p.y - p.h / 2 + 0.15; y <= top - 0.09; y += 0.24, k++) {
            const lit = !dead && !burning && ((t.i * 31 + k * 17 + (b.variant || 0) * 7 + Math.round(px * 10) * 13) % 100) < 64;
            this._pushBox(lit ? bandM : bandOffM, lit ? bandC : bandOffC, ox + px, y + lift, oz + pz, p.w + 0.014, 0.1, p.d + 0.014, pry, bandCol);
          }
          continue;
        }
        const tgt = p.glass ? [glassM, glassC] : p.neon ? [neonM, neonC] : (p.win && !dead) ? [winM, winC] : [solidM, solidC];
        this._pushBox(tgt[0], tgt[1], ox + px, p.y + lift, oz + pz, p.w, p.h, p.d, pry, col);
      }
      /* 中文招牌：按建筑类型与城市时代查 SIGN_SETS（buildings.js），跟随建筑朝向 */
      const signSet = SIGN_SETS[b.type];
      if (signSet && !dead) {
        for (const [key, lx, ly, lz, sw, sh, sry] of signSet[cityEra(city.level)]) {
          const px = lx * cs - lz * sn, pz = lx * sn + lz * cs;
          this._pushBox(signs[key], null, ox + px, ly + lift, oz + pz, sw, sh, 0.05, (sry || 0) + yaw, '#ffffff');
        }
      }
    }

    for (const k in roadBufs) {
      const mats = [], cols = [];
      const heat = this._heatView;
      for (const [wx, wz, ry, yy, cg, roc] of roadBufs[k]) {
        const c = heat ? _mixHex('#e8e8e8', '#ff3524', clamp((cg || 0) * 1.15, 0, 1)) : (roc || '#ffffff');
        this._pushBox(mats, cols, wx, yy, wz, 1, 1, 1, ry || 0, c);
      }
      this._setInstances(this.meshes.roads[k], mats, cols, true);
    }
    for (const z of [1, 2, 3]) {
      const mats = [];
      for (const [wx, wz] of tint[z]) mats.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, wx, 0.02, wz, 1);
      this._setInstances(this.meshes.zoneTint[z], mats, null, true);
    }
    this._setInstances(this.meshes.cubeSolid, solidM, solidC, true);
    this._setInstances(this.meshes.cubeWin, winM, winC, true);
    this._setInstances(this.meshes.cubeNeon, neonM, neonC, true);
    this._setInstances(this.meshes.cubeGlass, glassM, glassC, true);
    this._setInstances(this.meshes.cubeBand, bandM, bandC, true);
    this._windHubs = windHubs;
    this._coalPlants = coalTiles;
    this._spDirty = true;
    this._shadowDirty = true;
    this._setInstances(this.meshes.cubeBandOff, bandOffM, bandOffC, true);
    for (const k in signs) this._setInstances(this.meshes[k], signs[k], null, true);
    this._setInstances(this.meshes.viewTint, tintM, tintC, true);
  },

  /* 道路形状：邻接数 → 网格类型 + 旋转 */
  _roadShape(t) {
    const c = this._city;
    const n = c.isRoad(t.x, t.y - 1), s = c.isRoad(t.x, t.y + 1);
    const w = c.isRoad(t.x - 1, t.y), e = c.isRoad(t.x + 1, t.y);
    const cnt = n + s + w + e;
    if (t.bridge) {
      t._rk = 'deck'; t._ry = 0;
      t._bd = (n || s) ? 'NS' : 'EW';
      return;
    }
    if (cnt <= 1) {
      t._rk = 'straight';
      t._ry = (n || s) ? 0 : Math.PI / 2;
    } else if (cnt === 2) {
      if ((n && s) || (w && e)) {
        t._rk = 'straight';
        t._ry = (n && s) ? 0 : Math.PI / 2;
      } else {
        t._rk = 'curve';   // 纹理连 北+东
        t._ry = (n && e) ? 0 : (e && s) ? Math.PI / 2 : (s && w) ? Math.PI : Math.PI * 1.5;
      }
    } else if (cnt === 3) {
      t._rk = 'tjunction'; // 纹理缺口朝南
      t._ry = !s ? 0 : !w ? Math.PI / 2 : !n ? Math.PI : Math.PI * 1.5;
    } else {
      t._rk = 'cross'; t._ry = 0;
    }
  },

  _bldParts(t, b) {
    let key, level = b.level || 1;
    if (b.type === 'ruin') { key = 'ruin'; level = 1; }
    else if (b.zone) {
      const base = b.zone === 1 ? 'house' : b.zone === 2 ? 'shop' : 'factory';
      if (b.level >= 4 && this.protos[base + '4']) return this._varyHeight(this.protos[base + '4'].call(this.protos, b.variant, t), b);
      key = base;
    }
    else key = b.type;
    /* 多格建筑：按占地宽高选专用原型（如 school3x3 / hospital4x4） */
    if (b.foot && b.foot.length > 1) {
      const fb = footBounds(b.foot);
      const vk = key + fb.w + 'x' + fb.h;
      if (this.protos[vk]) key = vk;
    }
    const fn = this.protos[key];
    if (!fn) return [];
    /* 市政厅跟随城市等级扩建；ERA_TYPES（学校等）跟随城市时代换外观 */
    /* 图鉴在 World.init 之前就会构建（此时还没有城市），按 Lv1 处理 */
    const cityLv = this._city ? this._city.level : 1;
    const lv = key.startsWith('hall') ? cityLv : ERA_TYPES.has(b.type) ? cityEra(cityLv) : level;
    const parts = fn.call(this.protos, lv, b.variant, t);

    /* —— 附属细节（不参与原型定义的随机小物件） —— */
    if (b.zone === 1) {
      if (b.level === 1 && b.variant % 2 === 0) {
        /* 门口花盆 + 信箱 */
        parts.push({ y: 0.08, w: 0.12, h: 0.14, d: 0.12, c: '#a86a4a', x: -0.36, z: 0.3 });
        parts.push({ y: 0.15, w: 0.09, h: 0.06, d: 0.09, c: '#6fbf5f', x: -0.36, z: 0.3 });
        parts.push({ y: 0.12, w: 0.05, h: 0.16, d: 0.05, c: '#7a7f86', x: 0.38, z: 0.3 });
        parts.push({ y: 0.21, w: 0.1, h: 0.06, d: 0.08, c: '#c8cdd4', x: 0.38, z: 0.3 });
      }
      if (b.level >= 2 && b.level <= 3 && b.variant % 3 === 0) {
        /* 屋顶太阳能板 */
        const ry0 = b.level === 2 ? 1.02 : 1.78;
        parts.push({ y: ry0, w: 0.34, h: 0.06, d: 0.1, c: '#3a4a5a', x: 0.12, z: -0.1 });
        parts.push({ y: ry0 + 0.03, w: 0.3, h: 0.04, d: 0.24, c: '#2f5f8f', x: 0.12, z: -0.1 });
      }
    }
    if (b.zone === 2 && b.level === 1 && b.variant % 2 === 0) {
      /* 门口 A 字立牌 */
      parts.push({ y: 0.16, w: 0.05, h: 0.28, d: 0.05, c: '#d8d0bc', x: -0.36, z: 0.38 });
      parts.push({ y: 0.34, w: 0.2, h: 0.16, d: 0.06, c: '#ffcf5e', neon: true, x: -0.36, z: 0.38 });
    }
    return b.zone ? this._varyHeight(parts, b) : parts;
  },

  /* 分区楼高按变体浮动 0.88~1.12（整体竖向缩放，底面仍贴地）。
     各等级区间互不重叠：同级楼顶参差，但 L(n+1) 最矮仍高于 L(n) 最高 */
  _varyHeight(parts, b) {
    const f = 0.88 + ((b.variant || 0) * 37 % 25) / 100;
    if (f === 1) return parts;
    for (const p of parts) { p.y *= f; p.h *= f; }
    return parts;
  },

  /* 建筑图鉴：取某工具的体素部件（不依赖真实地块，坐标以占地中心为原点）
     返回 { parts, w, h, fw, fh }，fw/fh 为占地格数 */
  previewParts(toolId) {
    const T = TOOLS[toolId];
    if (!T) return null;
    let type = toolId, level = 1, zone = 0, foot = null;
    if (T.shape === 'zone') {
      type = T.zone === 1 ? 'house' : T.zone === 2 ? 'shop' : 'factory';
      level = 2;   // 图鉴展示成熟形态
    } else if (T.shape === 'building') {
      level = 2;
      if (T.footprint && T.footprint.length > 1) foot = T.footprint;
    } else return null;   // 道路/桥梁/推土机/浏览不用体素图
    let fw = 1, fh = 1;
    if (foot) { const fb = footBounds(foot); fw = fb.w; fh = fb.h; }
    const b = { type, level, zone: T.zone || 0, variant: 133, foot, abandoned: false, onFire: false };
    const fakeT = { x: 0, y: 0, bld: b, road: false, tile: () => null };
    return { parts: this._bldParts(fakeT, b), w: fw, h: fh, fw, fh };
  },

  /* ============================================================
   * 车辆同步（每帧，写入预分配缓冲）
   * ============================================================ */
  syncCars(cars) {
    const mesh = this.meshes.cubeCar;
    const mats = this._carMat, cols = this._carCol;
    let n = 0;
    for (const car of cars) {
      if (n >= TRAFFIC.maxCars) break;
      const X = car.x - MAP_W / 2, Z = car.y - MAP_H / 2;
      const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
      const o = n * 32;
      /* 车身 */
      mats[o] = c * 0.34; mats[o + 1] = 0; mats[o + 2] = s * 0.34; mats[o + 3] = 0;
      mats[o + 4] = 0; mats[o + 5] = 0.14; mats[o + 6] = 0; mats[o + 7] = 0;
      mats[o + 8] = -s * 0.2; mats[o + 9] = 0; mats[o + 10] = c * 0.2; mats[o + 11] = 0;
      mats[o + 12] = X; mats[o + 13] = 0.13; mats[o + 14] = Z; mats[o + 15] = 1;
      /* 车顶舱 */
      const o2 = o + 16;
      mats[o2] = c * 0.17; mats[o2 + 1] = 0; mats[o2 + 2] = s * 0.17; mats[o2 + 3] = 0;
      mats[o2 + 4] = 0; mats[o2 + 5] = 0.12; mats[o2 + 6] = 0; mats[o2 + 7] = 0;
      mats[o2 + 8] = -s * 0.17; mats[o2 + 9] = 0; mats[o2 + 10] = c * 0.17; mats[o2 + 11] = 0;
      mats[o2 + 12] = X; mats[o2 + 13] = 0.25; mats[o2 + 14] = Z; mats[o2 + 15] = 1;
      const col = _COLORS(CAR_COLORS[car.colorIdx % CAR_COLORS.length]);
      const co = n * 8;
      cols[co] = col[0]; cols[co + 1] = col[1]; cols[co + 2] = col[2]; cols[co + 3] = 1;
      cols[co + 4] = Math.min(1, col[0] + 0.3); cols[co + 5] = Math.min(1, col[1] + 0.3); cols[co + 6] = Math.min(1, col[2] + 0.3); cols[co + 7] = 1;
      n++;
    }
    mesh.thinInstanceCount = n * 2;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  },

  /* 覆盖视图：null / power / water / traffic / value / pollution */
  setOverlay(mode) {
    this._overlay = mode || null;
    this._heatView = mode === 'traffic';
    this.syncCity();
  },

  /* 城市等级视觉：Lv4+ 换升级版道路纹理（人行道） */
  applyLevelVisuals(level) {
    const set = level >= 4 ? this._roadTexSets.up : this._roadTexSets.normal;
    for (const k of ['straight', 'curve', 'tjunction', 'cross']) {
      this.meshes.roads[k].material.diffuseTexture = set[k];
    }
  },

  /* ============================================================
   * 天气：应用效果 + 雨雪粒子
   * ============================================================ */
  applyWeather(type) {
    const wi = WEATHER_INFO[type] || WEATHER_INFO.clear;
    this._weatherMod = { fog: wi.fog, gray: wi.gray, sun: wi.sun };
    /* 雨雪粒子 */
    this.precip.type = ['rain', 'snow'].includes(type) ? type : 'none';
    const drops = [];
    if (this.precip.type !== 'none') {
      const snow = this.precip.type === 'snow';
      for (let i = 0; i < this._precipMax; i++) {
        drops.push({
          x: (Math.random() - 0.5) * 40, z: (Math.random() - 0.5) * 40,
          y: Math.random() * 9,
          vy: snow ? 0.9 + Math.random() * 0.5 : 11 + Math.random() * 4,
          drift: snow ? Math.random() * Math.PI * 2 : 0,
        });
      }
    }
    this.precip.drops = drops;
    if (window.AudioSys) AudioSys.setRain(this.precip.type === 'rain');
  },

  updatePrecip(dt) {
    const mesh = this.meshes.cubePrecip;
    if (this.precip.type === 'none') { mesh.thinInstanceCount = 0; return; }
    const mats = this._precipMat, cols = this._precipCol;
    const snow = this.precip.type === 'snow';
    const tx = this.camera.target.x, tz = this.camera.target.z;
    const t = performance.now() / 1000;
    let n = 0;
    for (const d of this.precip.drops) {
      d.y -= d.vy * dt;
      if (snow) { d.x += Math.sin(t * 1.7 + d.drift) * dt * 0.7; d.z += Math.cos(t * 1.3 + d.drift) * dt * 0.7; }
      if (d.y < 0) { d.y = 8.5 + Math.random() * 1.5; d.x = (Math.random() - 0.5) * 40; d.z = (Math.random() - 0.5) * 40; }
      /* 跟随相机目标附近，超出范围回绕 */
      if (Math.abs(d.x - (tx + MAP_W / 2)) > 26) d.x = tx + MAP_W / 2 + (Math.random() - 0.5) * 40;
      if (Math.abs(d.z - (tz + MAP_H / 2)) > 26) d.z = tz + MAP_H / 2 + (Math.random() - 0.5) * 40;
      if (n >= this._precipMax) break;
      const o = n * 16;
      if (snow) {
        mats[o] = 0.09; mats[o + 1] = 0; mats[o + 2] = 0; mats[o + 3] = 0;
        mats[o + 4] = 0; mats[o + 5] = 0.09; mats[o + 6] = 0; mats[o + 7] = 0;
        mats[o + 8] = 0; mats[o + 9] = 0; mats[o + 10] = 0.09; mats[o + 11] = 0;
      } else {
        mats[o] = 0.035; mats[o + 1] = 0; mats[o + 2] = 0; mats[o + 3] = 0;
        mats[o + 4] = 0; mats[o + 5] = 0.5; mats[o + 6] = 0; mats[o + 7] = 0;
        mats[o + 8] = 0; mats[o + 9] = 0; mats[o + 10] = 0.035; mats[o + 11] = 0;
      }
      mats[o + 12] = d.x; mats[o + 13] = d.y; mats[o + 14] = d.z; mats[o + 15] = 1;
      const co = n * 4;
      const c = snow ? [1, 1, 1] : [0.62, 0.72, 0.86];
      cols[co] = c[0]; cols[co + 1] = c[1]; cols[co + 2] = c[2]; cols[co + 3] = 1;
      n++;
    }
    mesh.thinInstanceCount = n;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  },

  /* ============================================================
   * 火箭：待命/发射/升空循环（由 main.tick 驱动）
   * ============================================================ */
  /* 风车叶片：三片叶在竖直面内绕轮毂旋转（迎风面朝 +z），故障/着火/废弃时停转 */
  updateWind(dt) {
    const hubs = this._windHubs || [];
    const mesh = this.meshes.cubeBlade;
    if (!hubs.length) { mesh.thinInstanceCount = 0; return; }
    this._windAng = (this._windAng + dt * 2.2) % (Math.PI * 2);
    const n = hubs.length * 3;
    if (n > this._bladeCap) {
      this._bladeCap = Math.max(n, this._bladeCap * 2, 12);
      this._bladeMat = new Float32Array(this._bladeCap * 16);
      this._bladeCol = new Float32Array(this._bladeCap * 4);
      mesh.thinInstanceSetBuffer('matrix', this._bladeMat, 16, false);
      mesh.thinInstanceSetBuffer('color', this._bladeCol, 4, false);
    }
    const M = this._bladeMat, Cc = this._bladeCol;
    const W = 0.06, H = 0.58, D = 0.03;
    let i = 0;
    for (const hb of hubs) {
      const base = (hb.spin ? this._windAng : 0) + hb.phase;
      const col = _COLORS(hb.col);
      for (let k = 0; k < 3; k++, i++) {
        const th = base + k * Math.PI * 2 / 3;
        const ct = Math.cos(th), st = Math.sin(th);
        const o = i * 16;
        M[o] = ct * W; M[o + 1] = st * W; M[o + 2] = 0; M[o + 3] = 0;          // 局部 x
        M[o + 4] = -st * H; M[o + 5] = ct * H; M[o + 6] = 0; M[o + 7] = 0;     // 局部 y（叶片长轴）
        M[o + 8] = 0; M[o + 9] = 0; M[o + 10] = D; M[o + 11] = 0;              // 局部 z
        const r = 0.04 + H / 2;
        M[o + 12] = hb.x - st * r; M[o + 13] = hb.y + ct * r; M[o + 14] = hb.z; M[o + 15] = 1;
        const co = i * 4;
        Cc[co] = col[0]; Cc[co + 1] = col[1]; Cc[co + 2] = col[2]; Cc[co + 3] = 1;
      }
    }
    mesh.thinInstanceCount = n;
    mesh.thinInstanceBufferUpdated('matrix');
    mesh.thinInstanceBufferUpdated('color');
  },

  /* 穿梭站：城市变化（syncCity 置 _spDirty）后才重扫，每帧只读缓存 */
  findSpaceport() {
    if (this._spDirty) {
      this._spDirty = false; this._spaceport = null;
      for (const t of this._city.tiles) {
        const b = t.bld;
        if (b && b.type === 'spaceport' && b.powered && b.watered && !b.onFire) { this._spaceport = t; break; }
      }
    }
    return this._spaceport;
  },
  /* 多格建筑占地中心（网格坐标，可为小数） */
  _footCenter(t) {
    const b = t.bld;
    if (!b || !b.foot || b.foot.length < 2) return [t.x, t.y];
    const fb = footBounds(b.foot);
    return [t.x + fb.cx, t.y + fb.cy];
  },

  updateRocket(dt) {
    const st = this.rocketState;
    const tile = this.findSpaceport();
    if (!tile) {
      this.meshes.cubeRocket.thinInstanceCount = 0;
      st.phase = 'stand'; st.t = 0; st.y = 0; st.tile = null; return;
    }
    if (st.tile !== tile) {
      st.tile = tile; st.phase = 'stand'; st.t = 0; st.y = 0;
    }
    st.t += dt;
    if (st.phase === 'stand') {
      st.y = 0;
      if (st.t >= ROCKET.launchEvery) { st.phase = 'lift'; st.t = 0; st.y = 0; if (typeof Main !== 'undefined') { AudioSys.play('rocket'); Main.onRocketLaunch && Main.onRocketLaunch(tile.x, tile.y); } }
    } else if (st.phase === 'lift') {
      const f = clamp(st.t / ROCKET.ascendTime, 0, 1);
      st.y = f * f * 34;
      if (typeof FX !== 'undefined' && Math.random() < dt * 30) { const [fx, fy] = this._footCenter(tile); FX.rocketFlame(fx, fy, st.y); }
      if (st.t >= ROCKET.ascendTime) { st.phase = 'hide'; st.t = 0; }
    } else if (st.phase === 'hide') {
      st.y = 999;
      if (st.t >= ROCKET.hideTime) { st.phase = 'stand'; st.t = 0; st.y = 0; }
    }
    /* 写实例缓冲 */
    const mats = this._rocketMat, cols = this._rocketCol;
    const [cgx, cgy] = this._footCenter(tile);
    const wx = this.g2w(cgx), wz = this.g2wz(cgy);
    const n = this._rocketParts.length;
    if (st.phase === 'hide') { this.meshes.cubeRocket.thinInstanceCount = 0; return; }
    for (let i = 0; i < n; i++) {
      const p = this._rocketParts[i];
      const o = i * 16;
      mats[o] = p.w; mats[o + 1] = 0; mats[o + 2] = 0; mats[o + 3] = 0;
      mats[o + 4] = 0; mats[o + 5] = p.h; mats[o + 6] = 0; mats[o + 7] = 0;
      mats[o + 8] = 0; mats[o + 9] = 0; mats[o + 10] = p.d; mats[o + 11] = 0;
      mats[o + 12] = wx + (p.x || 0); mats[o + 13] = p.y + st.y; mats[o + 14] = wz + (p.z || 0); mats[o + 15] = 1;
      const col = _COLORS(p.c);
      const co = i * 4;
      cols[co] = col[0]; cols[co + 1] = col[1]; cols[co + 2] = col[2]; cols[co + 3] = 1;
    }
    this.meshes.cubeRocket.thinInstanceCount = n;
    this.meshes.cubeRocket.thinInstanceBufferUpdated('matrix');
    this.meshes.cubeRocket.thinInstanceBufferUpdated('color');
  },

  /* ============================================================
   * 飞机同步（每帧：机身/机翼/尾翼，含俯仰）
   * ============================================================ */
  syncPlanes(planes) {
    const mesh = this.meshes.cubePlane;
    const mats = this._planeMat, cols = this._planeCol;
    let n = 0;
    for (const p of planes) {
      if (n >= TRAFFIC.maxPlanes) break;
      const X = p.x - MAP_W / 2, Z = p.y - MAP_H / 2, Y = p.alt;
      const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
      const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
      /* Ry·Rx 复合旋转，行主序（Babylon v*M） */
      const m00 = cy, m01 = sy * sp, m02 = sy * cp;
      const m10 = 0, m11 = cp, m12 = -sp;
      const m20 = -sy, m21 = cy * sp, m22 = cy * cp;
      const box = (bx, by, bz, L, W, H, ci) => {
        const o = (n * 3 + ci) * 16;
        mats[o] = m00 * L; mats[o + 1] = m10 * L; mats[o + 2] = m20 * L; mats[o + 3] = 0;
        mats[o + 4] = m01 * W; mats[o + 5] = m11 * W; mats[o + 6] = m21 * W; mats[o + 7] = 0;
        mats[o + 8] = m02 * H; mats[o + 9] = m12 * H; mats[o + 10] = m22 * H; mats[o + 11] = 0;
        mats[o + 12] = X + bx; mats[o + 13] = Y + by; mats[o + 14] = Z + bz; mats[o + 15] = 1;
        const col = _COLORS(ci === 1 ? '#e8ecf2' : ci === 2 ? '#b8c0c8' : p.color);
        const co = (n * 3 + ci) * 4;
        cols[co] = col[0]; cols[co + 1] = col[1]; cols[co + 2] = col[2]; cols[co + 3] = 1;
      };
      box(0, 0, 0, 0.6, 0.14, 0.14, 0);        // 机身（颜色条）
      box(0, 0.02, 0, 0.16, 0.68, 0.05, 1);    // 主翼
      box(-0.22, 0.06, 0, 0.12, 0.26, 0.05, 2);// 尾翼
      n++;
    }
    mesh.thinInstanceCount = n * 3;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  },

  /* 市民小人同步（程序化体素：腿/身/头 + 行走起伏） */
  syncCitizens(citizens, time) {
    const mesh = this.meshes.cubeCitizen;
    const mats = this._czMat, cols = this._czCol;
    let n = 0;
    for (const cz of citizens) {
      if (n >= this._czMax) break;
      const X = cz.x - MAP_W / 2, Z = cz.y - MAP_H / 2;
      const yaw = Math.atan2(cz.dx || 0, cz.dy || 1);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const bob = Math.abs(Math.sin(cz.phase * 6)) * 0.015;
      const box = (k, y, w, h, d, hex) => {
        /* 市民整体缩到 0.62：头顶离路面约 0.18，比 L1 小屋门（0.31）矮 */
        const S = 0.62; y *= S; w *= S; h *= S; d *= S;
        const o = (n * 3 + k) * 16;
        mats[o] = c * w; mats[o + 1] = 0; mats[o + 2] = -s * w; mats[o + 3] = 0;
        mats[o + 4] = 0; mats[o + 5] = h; mats[o + 6] = 0; mats[o + 7] = 0;
        mats[o + 8] = s * d; mats[o + 9] = 0; mats[o + 10] = c * d; mats[o + 11] = 0;
        mats[o + 12] = X; mats[o + 13] = 0.1 + y + bob; mats[o + 14] = Z; mats[o + 15] = 1;
        const col = _COLORS(hex), co = (n * 3 + k) * 4;
        cols[co] = col[0]; cols[co + 1] = col[1]; cols[co + 2] = col[2]; cols[co + 3] = 1;
      };
      const m = cz.model || 0;
      box(0, 0.05, 0.09, 0.1, 0.06, ['#3a4250', '#5a4a3a', '#2f3f5f'][m % 3]);   // 腿
      box(1, 0.15, 0.11, 0.11, 0.07, CZ_SHIRTS[m % CZ_SHIRTS.length]);                   // 身
      box(2, 0.255, 0.08, 0.08, 0.08, CZ_SKIN[m % CZ_SKIN.length]);                       // 头
      n++;
    }
    mesh.thinInstanceCount = n * 3;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  },

  /* ============================================================
   * 悬停/拖画覆盖预览（垂直光柱）
   * ============================================================ */
  syncOverlay(okList, badList, fillList) {
    const put = (mesh, list) => {
      const mats = [];
      for (const [gx, gy] of list) {
        /* 贴地：草地顶 y≈0，路面顶 y=0.10、桥面顶 y=0.25（见 roadBufs）。
           浮空会在斜视角下产生 1~2 格视差，让玩家觉得"点这儿却显示在别处" */
        const t = this._city.tile(gx, gy);
        const y = (t && t.road) ? (t.bridge ? 0.27 : 0.12) : 0.03;
        mats.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, this.g2w(gx), y, this.g2wz(gy), 1);
      }
      this._setInstances(mesh, mats, null, false);
    };
    put(this.meshes.overlayOk, okList || []);
    put(this.meshes.overlayBad, badList || []);
    put(this.meshes.overlayFill, fillList || []);
  },

  /* 新建闪光：bad=true 时闪红色（非法落点提示） */
  setFlash(gx, gy, bad) { this.flashState = { gx, gy, t: 0.5, bad: !!bad }; },
  updateFlash(dt) {
    const fq = this.meshes.flash;
    if (!this.flashState || this.flashState.t <= 0) { fq.thinInstanceCount = 0; this.flashState = null; return; }
    this.flashState.t -= dt;
    const hex = this.flashState.bad ? '#ff5a4a' : '#ffd54a';
    fq.material.diffuseColor = BABYLON.Color3.FromHexString(hex);
    fq.material.emissiveColor = BABYLON.Color3.FromHexString(hex).scale(0.9);
    fq.material.alpha = 0.3 + Math.abs(Math.sin(this.flashState.t * 12)) * 0.3;
    const ft = this._city.tile(this.flashState.gx, this.flashState.gy);
    const fy = (ft && ft.road) ? (ft.bridge ? 0.28 : 0.13) : 0.05;
    const mats = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, this.g2w(this.flashState.gx), fy, this.g2wz(this.flashState.gy), 1];
    this._setInstances(fq, mats, null, false);
  },

  /* ============================================================
   * 拾取（地面平面 → 网格坐标）
   * ============================================================ */
  pickTile(px, py) {
    /* Babylon 期望"相对 canvas 的坐标"（与内部 pointerX = clientX - rect.left 一致），
       直接传 clientX/Y 会在画布存在布局偏移时系统性跑偏 */
    const rect = this.canvas.getBoundingClientRect();
    const pick = this.scene.pick(px - rect.left, py - rect.top, m => m === this.ground, false, this.camera);
    if (!pick || !pick.hit || !pick.pickedPoint) return null;
    const gx = this.w2g(pick.pickedPoint.x), gy = this.w2g(pick.pickedPoint.z);
    if (!this._city.inMap(gx, gy)) return null;
    return { x: gx, y: gy };
  },

  /* ============================================================
   * 相机控制（main.js 输入分发）
   * ============================================================ */
  camOrbit(dx, dy) {
    this.camera.alpha -= dx * 0.006;
    this.camera.beta = clamp(this.camera.beta - dy * 0.006, this.camera.lowerBetaLimit + 0.02, this.camera.upperBetaLimit - 0.02);
  },
  /* 回到开局视角（Home 键） */
  resetCamera() {
    const h = this.homeView || { alpha: 1.25, beta: 0.72, radius: 24, tx: 0, tz: 0 };
    this.camera.alpha = h.alpha; this.camera.beta = h.beta; this.camera.radius = h.radius;
    this.camera.target.x = h.tx; this.camera.target.z = h.tz;
  },
  camPanDrag(dx, dy) {
    const a = this.camera.alpha, r = this.camera.radius;
    const k = r * 0.0016;
    const rx = Math.cos(a), rz = -Math.sin(a);   // 屏幕右向
    const fx = Math.sin(a), fz = Math.cos(a);    // 屏幕上向（地面前向）
    const t = this.camera.target;
    t.x += (-dx * rx + dy * fx) * k;
    t.z += (-dx * rz + dy * fz) * k;
    this._clampTarget();
  },
  camPanDir(fx, fz, k) {
    const t = this.camera.target;
    t.x += fx * k; t.z += fz * k;
    this._clampTarget();
  },
  camZoom(delta) {
    this.camera.radius = clamp(this.camera.radius * (1 + delta * 0.0012), this.camera.lowerRadiusLimit, this.camera.upperRadiusLimit);
  },
  _clampTarget() {
    const t = this.camera.target, lim = MAP_W / 2;
    t.x = clamp(t.x, -lim, lim); t.z = clamp(t.z, -lim, lim);
  },
  focusTile(gx, gy) {
    this.camera.target.x = this.g2w(gx);
    this.camera.target.z = this.g2wz(gy);
  },

  /* ============================================================
   * 昼夜循环
   * ============================================================ */
  _dayKeys: [
    { e: -1.0, sky: '#0d1226', sun: '#8fa8ff', sunI: 0.10, hemiI: 0.34, hemi: '#39425e', fog: 0.0020, win: 1 },
    { e: -0.14, sky: '#1a2340', sun: '#a0a8e0', sunI: 0.22, hemiI: 0.40, hemi: '#454c6e', fog: 0.0018, win: 1 },
    { e: 0.10, sky: '#e08a56', sun: '#ffb066', sunI: 0.62, hemiI: 0.42, hemi: '#8a7080', fog: 0.0015, win: 1 },
    { e: 0.55, sky: '#8ec7eb', sun: '#fff2d8', sunI: 1.12, hemiI: 0.55, hemi: '#bfd9e8', fog: 0.0011, win: 0 },
  ],

  updateDayNight(t01) {
    const e = Math.sin(t01 * Math.PI * 2);
    const K = this._dayKeys;
    let a, b;
    if (e <= K[0].e) { a = b = K[0]; }
    else if (e >= K[K.length - 1].e) { a = b = K[K.length - 1]; }
    else {
      a = b = K[0];
      for (let i = 0; i < K.length - 1; i++) {
        if (e >= K[i].e && e <= K[i + 1].e) { a = K[i]; b = K[i + 1]; break; }
      }
    }
    const span = b.e - a.e || 1;
    const f = clamp((e - a.e) / span, 0, 1);
    const wm = this._weatherMod;
    let sky = _mixHex(a.sky, b.sky, f), sunC = _mixHex(a.sun, b.sun, f), hemiC = _mixHex(a.hemi, b.hemi, f);
    /* 阴雨天/雾：天色与雾色向灰霭过渡 */
    if (wm.gray > 0) {
      sky = _mixHex(sky, '#9aa4b0', wm.gray * 0.55);
      sunC = _mixHex(sunC, '#8a92a0', wm.gray * 0.5);
    }
    this.scene.clearColor = BABYLON.Color4.FromHexString(_hex4(sky));
    this.scene.fogColor = BABYLON.Color3.FromHexString(sky);
    this.scene.fogDensity = (a.fog + (b.fog - a.fog) * f) * wm.fog;
    this.sun.diffuse = BABYLON.Color3.FromHexString(sunC);
    this.sun.intensity = (a.sunI + (b.sunI - a.sunI) * f) * wm.sun;
    this.hemi.diffuse = BABYLON.Color3.FromHexString(hemiC);
    this.hemi.intensity = (a.hemiI + (b.hemiI - a.hemiI) * f) * (1 - wm.gray * 0.3);
    /* 太阳方位：东升西落 */
    const ang = t01 * Math.PI * 2;
    const dx = Math.cos(ang), dy = Math.max(e, -0.25), dz = 0.42;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.sun.direction.set(-dx / len, -dy / len, -dz / len);
    this._sunElev = e;
    /* 夜晚窗户点亮 + 霓虹发光（滞回防闪烁） */
    const wantNight = this._winNight ? e < 0.10 : e < 0.04;
    if (wantNight !== this._winNight) {
      this._winNight = wantNight;
      this.meshes.cubeWin.material = wantNight ? this._matWinNight : this._matWinDay;
      this.meshes.cubeBand.material = wantNight ? this._matBandNight : this._matBandDay;
      this._matNeon.emissiveColor = wantNight
        ? new BABYLON.Color3(1.0, 1.0, 1.0)
        : new BABYLON.Color3(0.10, 0.10, 0.12);
      this._roadEmissive(wantNight);
    }
  },
  _roadEmissive(on) {
    for (const k in this.meshes.roads) {
      this.meshes.roads[k].material.emissiveColor = on ? new BABYLON.Color3(0.09, 0.10, 0.15) : new BABYLON.Color3(0, 0, 0);
    }
    if (this._waterMat) this._waterMat.emissiveColor = on ? BABYLON.Color3.FromHexString('#123a5f') : BABYLON.Color3.FromHexString('#1a4a78');
  },
};
