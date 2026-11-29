/* ============================================================
 * 方块市长 BLOCK MAYOR —— world.js
 * Babylon 场景：相机/光照/昼夜、像素纹理工厂、
 * thin-instance 体素渲染（建筑/道路/树/车/霓虹）、拾取
 * ============================================================ */
'use strict';

/* 医院整体高度倍率：社区医院两层约 20 米（对照摩天楼主塔 2.4 格）
   原型部件与中文招牌统一按此缩放，保证建筑与牌匾同步长高 */
const HOSP_H = 1.42;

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
    /* GLB 模型实例（Kenney 资产，加载失败回落程序化） */
    this._glbInst = new Map();       // tile.i -> 实例（建筑/树）
    this._carGlb = new Map();        // car 对象 -> 实例
    this._planeGlb = new Map();
    this._citizenGlb = new Map();
    this._rocketGlb = null;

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
    this._rocketParts = [
      { y: 0.24, w: 0.3, h: 0.22, d: 0.3, c: '#555c66' },                         // 发动机裙
      { y: 1.1, w: 0.26, h: 1.7, d: 0.26, c: '#f2f2ee' },                         // 一级
      { y: 2.0, w: 0.22, h: 0.1, d: 0.22, c: '#8a4a3a' },                         // 级间段
      { y: 2.5, w: 0.18, h: 0.8, d: 0.18, c: '#f2f2ee' },                         // 二级
      { y: 3.0, w: 0.14, h: 0.2, d: 0.14, c: '#e04f4f' },                         // 整流罩
      { y: 3.15, w: 0.08, h: 0.14, d: 0.08, c: '#e04f4f' },
      { y: 0.95, w: 0.13, h: 1.3, d: 0.13, c: '#e8eaee', x: 0.19 },               // 助推器
      { y: 0.95, w: 0.13, h: 1.3, d: 0.13, c: '#e8eaee', x: -0.19 },
      { y: 1.66, w: 0.09, h: 0.14, d: 0.09, c: '#e04f4f', x: 0.19 },
      { y: 1.66, w: 0.09, h: 0.14, d: 0.09, c: '#e04f4f', x: -0.19 },
    ];
    this._rocketMat = new Float32Array(this._rocketParts.length * 16);
    this._rocketCol = new Float32Array(this._rocketParts.length * 4);
    const cubeRocket = this._makeCube('cubeRocket', this._matSolid);
    cubeRocket.thinInstanceSetBuffer('matrix', this._rocketMat, 16, false);
    cubeRocket.thinInstanceSetBuffer('color', this._rocketCol, 4, false);
    cubeRocket.thinInstanceCount = 0;
    this.meshes.cubeRocket = cubeRocket;
    this.rocketState = { phase: 'stand', t: 0, y: 0, tile: null };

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
    return this;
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
    /* 树材质季节染色（GLB 树无纹理，按季节整体着色） */
    const treeColors = ['#5aa84f', '#3f8f45', '#c97f3a', '#dfe6ea'];
    if (Models.treeMats) {
      for (const k in Models.treeMats) {
        const mm = Models.treeMats[k];
        const col = BABYLON.Color3.FromHexString(treeColors[season]);
        if (mm.albedoColor) mm.albedoColor.copyFrom(col);
        if (mm.diffuseColor) mm.diffuseColor.copyFrom(col);
      }
    }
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
      ['schoolName', ['学校'], '#e8d3a0', '#4a3520', 118],   // 乡村小学木牌
    ];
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

  /* ============================================================
   * 体素原型：建筑由方块部件拼成
   * part: {x,z(平面偏移), y(中心高), w,h,d, ry, c, win, neon}
   * ============================================================ */
  protos: {
    house(l, v) {
      const w = WALLS[v % WALLS.length], r = ROOFS[(v * 5 + 3) % ROOFS.length];
      const dw = _dim(w, 0.78);
      if (l === 1) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },                       // 地基
        { y: 0.27, w: 0.6, h: 0.42, d: 0.6, c: w },                                 // 墙体
        { y: 0.52, w: 0.78, h: 0.08, d: 0.78, c: r },                               // 坡屋顶
        { y: 0.60, w: 0.58, h: 0.08, d: 0.58, c: r },
        { y: 0.68, w: 0.38, h: 0.08, d: 0.38, c: r },
        { y: 0.755, w: 0.16, h: 0.07, d: 0.16, c: r },
        { y: 0.66, w: 0.11, h: 0.34, d: 0.11, c: '#8a5c3a', x: 0.17, z: -0.12 },    // 烟囱
        { y: 0.19, w: 0.15, h: 0.24, d: 0.04, c: '#6d4a2f', z: 0.31 },              // 门
        { y: 0.30, w: 0.13, h: 0.14, d: 0.04, c: '#8fb6cf', win: true, x: -0.17, z: 0.31 },  // 窗
        { y: 0.30, w: 0.13, h: 0.14, d: 0.04, c: '#8fb6cf', win: true, x: 0.17, z: 0.31 },
        { y: 0.35, w: 0.34, h: 0.04, d: 0.14, c: dw, z: 0.36 },                     // 门廊
      ];
      if (l === 2) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.49, w: 0.82, h: 0.86, d: 0.82, c: w, win: true },                    // 主体
        { y: 0.42, w: 0.5, h: 0.05, d: 0.16, c: dw, z: 0.42 },                      // 阳台板
        { y: 0.50, w: 0.5, h: 0.05, d: 0.05, c: '#e8e8e8', z: 0.49 },               // 栏杆
        { y: 0.68, w: 0.5, h: 0.05, d: 0.16, c: dw, z: 0.42 },
        { y: 0.76, w: 0.5, h: 0.05, d: 0.05, c: '#e8e8e8', z: 0.49 },
        { y: 0.96, w: 0.9, h: 0.08, d: 0.9, c: r },                                 // 屋檐
        { y: 1.10, w: 0.22, h: 0.18, d: 0.22, c: '#55606a', x: 0.18 },              // 水箱
        { y: 1.06, w: 0.1, h: 0.2, d: 0.1, c: '#8a5c3a', x: -0.22 },                // 烟囱
        { y: 0.30, w: 0.08, h: 0.12, d: 0.12, c: '#c8cdd4', x: 0.45 },              // 空调外机
      ];
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.87, w: 0.86, h: 1.62, d: 0.86, c: w, win: true },                    // 塔楼
        { y: 0.50, w: 0.9, h: 0.05, d: 0.9, c: dw },                                // 楼层带
        { y: 0.92, w: 0.9, h: 0.05, d: 0.9, c: dw },
        { y: 1.34, w: 0.9, h: 0.05, d: 0.9, c: dw },
        { y: 1.72, w: 0.92, h: 0.08, d: 0.92, c: r },                               // 屋顶
        { y: 1.82, w: 0.4, h: 0.12, d: 0.4, c: dw },                                // 电梯机房
        { y: 1.96, w: 0.05, h: 0.3, d: 0.05, c: '#c8cdd4' },                        // 天线
        { y: 2.10, w: 0.07, h: 0.07, d: 0.07, c: '#ff4f4f', neon: true, y: 2.12 },  // 航空障碍灯
        { y: 0.30, w: 0.3, h: 0.04, d: 0.12, c: dw, z: 0.45 },                      // 入口雨棚
      ];
    },
    house4(v) {
      /* 摩天住宅：超高层塔楼 */
      const w = WALLS[v % WALLS.length], dw = _dim(w, 0.72);
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.23, w: 0.92, h: 0.36, d: 0.92, c: dw, win: true },                   // 裙楼
        { y: 1.50, w: 0.7, h: 2.4, d: 0.7, c: w, win: true },                       // 主塔
        { y: 0.75, w: 0.74, h: 0.05, d: 0.74, c: dw },                              // 楼层带
        { y: 1.35, w: 0.74, h: 0.05, d: 0.74, c: dw },
        { y: 1.95, w: 0.74, h: 0.05, d: 0.74, c: dw },
        { y: 2.55, w: 0.74, h: 0.05, d: 0.74, c: dw },
        { y: 2.74, w: 0.76, h: 0.08, d: 0.76, c: r2(v) },                           // 皇冠檐
        { y: 2.86, w: 0.4, h: 0.14, d: 0.4, c: dw },                                // 顶部机房
        { y: 3.02, w: 0.3, h: 0.14, d: 0.3, c: '#c8cdd4' },
        { y: 3.18, w: 0.05, h: 0.28, d: 0.05, c: '#c8cdd4' },                       // 天线
        { y: 3.34, w: 0.07, h: 0.07, d: 0.07, c: '#ff4f4f', neon: true },           // 航空灯
      ];
    },
    shop(l, v) {
      const tones = ['#e8d8b0', '#d8e4ea', '#e4d4d4', '#dfe8d8'];
      const w = tones[v % tones.length];
      const n = NEONS[v % NEONS.length];
      if (l === 1) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.28, w: 0.84, h: 0.44, d: 0.8, c: w },                                // 店体
        { y: 0.33, w: 0.3, h: 0.2, d: 0.04, c: '#bfe3ff', win: true, z: 0.41 },     // 橱窗
        { y: 0.20, w: 0.13, h: 0.26, d: 0.04, c: '#6d4a2f', x: 0.26, z: 0.41 },     // 门
        { y: 0.53, w: 0.95, h: 0.05, d: 0.5, c: r2(v), z: 0.2 },                    // 条纹雨棚
        { y: 0.565, w: 0.95, h: 0.04, d: 0.08, c: '#f2f2ea', z: 0.42 },
        { y: 0.62, w: 0.44, h: 0.18, d: 0.06, c: n, neon: true, z: -0.2 },          // 屋顶招牌
        { y: 0.15, w: 0.16, h: 0.16, d: 0.16, c: '#c9a56a', x: -0.32, z: 0.32 },    // 货箱
        { y: 0.08, w: 0.14, h: 0.1, d: 0.14, c: '#a8845a', x: -0.32, z: 0.47 },
      ];
      if (l === 2) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.50, w: 0.9, h: 0.88, d: 0.9, c: w, win: true },
        { y: 0.98, w: 0.96, h: 0.08, d: 0.96, c: '#3f6fa8' },                       // 屋顶
        { y: 0.42, w: 0.96, h: 0.05, d: 0.14, c: '#e8e4d8', z: 0.44 },              // 入口雨棚
        { y: 0.20, w: 0.3, h: 0.3, d: 0.04, c: '#5f7fd9', win: true, z: 0.45 },     // 玻璃门
        { y: 1.16, w: 0.5, h: 0.28, d: 0.06, c: n, neon: true, z: -0.22 },          // 屋顶广告牌
        { y: 1.04, w: 0.06, h: 0.12, d: 0.06, c: '#5f6a75', x: -0.18, z: -0.22 },   // 广告牌腿
        { y: 1.04, w: 0.06, h: 0.12, d: 0.06, c: '#5f6a75', x: 0.18, z: -0.22 },
        { y: 0.86, w: 0.16, h: 0.12, d: 0.16, c: '#9aa3ad', x: 0.42 },              // 空调外机
      ];
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.86, w: 0.84, h: 1.6, d: 0.84, c: '#9fc4e0', win: true },             // 玻璃幕墙
        { y: 0.45, w: 0.88, h: 0.05, d: 0.88, c: '#7fa8c4' },                       // 楼层带
        { y: 0.88, w: 0.88, h: 0.05, d: 0.88, c: '#7fa8c4' },
        { y: 1.31, w: 0.88, h: 0.05, d: 0.88, c: '#7fa8c4' },
        { y: 1.70, w: 0.9, h: 0.08, d: 0.9, c: '#4a6f9a' },                         // 屋顶
        { y: 1.86, w: 0.46, h: 0.26, d: 0.06, c: n, neon: true },                   // 霓虹广告
        { y: 2.04, w: 0.06, h: 0.24, d: 0.06, c: '#c8cdd4' },                       // 天线
        { y: 2.18, w: 0.07, h: 0.07, d: 0.07, c: '#ff4f4f', neon: true },           // 航空灯
        { y: 0.30, w: 0.34, h: 0.04, d: 0.12, c: '#e8e4d8', z: 0.45 },              // 雨棚
      ];
    },
    shop4(v) {
      /* 摩天商厦：全玻璃超高层 */
      const n = NEONS[v % NEONS.length];
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.28, w: 0.9, h: 0.44, d: 0.9, c: '#d8e4ea', win: true },              // 裙楼
        { y: 1.75, w: 0.74, h: 2.8, d: 0.74, c: '#9fc4e0', win: true },             // 主塔
        { y: 0.85, w: 0.78, h: 0.06, d: 0.78, c: '#4a6f9a' },                       // 转换层
        { y: 1.30, w: 0.78, h: 0.05, d: 0.78, c: '#7fa8c4' },
        { y: 1.80, w: 0.78, h: 0.05, d: 0.78, c: '#7fa8c4' },
        { y: 2.30, w: 0.78, h: 0.05, d: 0.78, c: '#7fa8c4' },
        { y: 2.80, w: 0.78, h: 0.05, d: 0.78, c: '#7fa8c4' },
        { y: 3.19, w: 0.8, h: 0.1, d: 0.8, c: '#4a6f9a' },                          // 皇冠
        { y: 3.32, w: 0.36, h: 0.16, d: 0.36, c: '#7fa8c4' },
        { y: 3.48, w: 0.4, h: 0.24, d: 0.05, c: n, neon: true },                    // 顶部霓虹
        { y: 3.62, w: 0.06, h: 0.2, d: 0.06, c: '#c8cdd4' },
        { y: 3.84, w: 0.07, h: 0.07, d: 0.07, c: '#ff4f4f', neon: true },
      ];
    },
    factory(l, v) {
      const g = GRAYS[v % GRAYS.length];
      if (l === 1) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.28, w: 0.9, h: 0.44, d: 0.9, c: g },                                 // 厂房
        { y: 0.66, w: 0.15, h: 0.32, d: 0.15, c: '#77808a', x: 0.28 },              // 烟囱
        { y: 0.80, w: 0.19, h: 0.05, d: 0.19, c: '#c95f4a', x: 0.28 },              // 烟囱红圈
        { y: 0.54, w: 0.12, h: 0.08, d: 0.12, c: '#5f6a75', x: -0.2 },              // 通风口
        { y: 0.09, w: 0.9, h: 0.07, d: 0.2, c: '#7a746c', z: 0.4 },                 // 装卸台
        { y: 0.24, w: 0.22, h: 0.3, d: 0.03, c: '#5f6a75', z: 0.45 },               // 卷帘门
        { y: 0.16, w: 0.16, h: 0.16, d: 0.16, c: '#c9a56a', x: -0.3, z: 0.44 },     // 货堆
        { y: 0.30, w: 0.12, h: 0.12, d: 0.12, c: '#a8845a', x: -0.3, z: 0.42 },
      ];
      if (l === 2) return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.42, w: 0.94, h: 0.72, d: 0.9, c: g, win: true },
        { y: 0.98, w: 0.18, h: 0.4, d: 0.18, c: '#77808a', x: 0.3, z: 0.26 },       // 烟囱
        { y: 1.14, w: 0.22, h: 0.05, d: 0.22, c: '#c95f4a', x: 0.3, z: 0.26 },
        { y: 0.93, w: 0.18, h: 0.3, d: 0.18, c: '#77808a', x: 0.08, z: 0.26 },      // 烟囱2
        { y: 0.42, w: 0.28, h: 0.68, d: 0.28, c: '#c9b88a', x: -0.32, z: -0.26 },   // 筒仓
        { y: 0.79, w: 0.32, h: 0.07, d: 0.32, c: '#a8997a', x: -0.32, z: -0.26 },   // 筒仓盖
        { y: 0.55, w: 0.32, h: 0.06, d: 0.06, c: '#8f9aa4', x: -0.14, z: -0.12, ry: 0.7 },  // 连接管
        { y: 0.09, w: 0.9, h: 0.07, d: 0.2, c: '#7a746c', z: 0.42 },                // 装卸台
        { y: 0.17, w: 0.16, h: 0.16, d: 0.16, c: '#c9a56a', x: -0.32, z: 0.44 },    // 货堆
      ];
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.46, w: 0.96, h: 0.8, d: 0.92, c: g, win: true },                     // 重工厂房
        { y: 0.82, w: 0.98, h: 0.06, d: 0.94, c: '#e8c840' },                       // 警示黄带
        { y: 1.10, w: 0.2, h: 0.48, d: 0.2, c: '#6d7781', x: 0.3, z: 0.3 },         // 烟囱
        { y: 1.30, w: 0.24, h: 0.06, d: 0.24, c: '#c95f4a', x: 0.3, z: 0.3 },
        { y: 1.03, w: 0.2, h: 0.34, d: 0.2, c: '#6d7781', x: 0.06, z: 0.3 },        // 烟囱2
        { y: 0.44, w: 0.3, h: 0.72, d: 0.3, c: '#c9b88a', x: -0.32, z: -0.28 },     // 筒仓
        { y: 0.83, w: 0.34, h: 0.07, d: 0.34, c: '#a8997a', x: -0.32, z: -0.28 },
        { y: 0.32, w: 0.26, h: 0.46, d: 0.26, c: '#e8eaee', x: -0.32, z: 0.14 },    // 白罐
        { y: 0.58, w: 0.3, h: 0.06, d: 0.06, c: '#8f9aa4', x: -0.16, z: -0.06, ry: 0.8 },  // 连接管
        { y: 0.26, w: 0.24, h: 0.4, d: 0.24, c: '#4f8fd9', x: 0.3, z: -0.3 },       // 储料罐
        { y: 0.09, w: 0.94, h: 0.07, d: 0.2, c: '#7a746c', z: 0.44 },               // 装卸台
        { y: 0.17, w: 0.16, h: 0.16, d: 0.16, c: '#c9a56a', x: -0.34, z: 0.46 },    // 货堆
        { y: 0.28, w: 0.12, h: 0.12, d: 0.12, c: '#a8845a', x: -0.34, z: 0.44 },
      ];
    },
    factory4(v) {
      /* 科技园：现代洁净园区 */
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.30, w: 0.9, h: 0.48, d: 0.6, c: '#9fc4e0', win: true, z: -0.15 },    // 研发楼
        { y: 0.56, w: 0.94, h: 0.05, d: 0.64, c: '#4a6f9a', z: -0.15 },
        { y: 0.34, w: 0.44, h: 0.5, d: 0.44, c: '#e8eaee', x: -0.22, z: 0.28 },     // 实验舱
        { y: 0.62, w: 0.48, h: 0.06, d: 0.48, c: '#c8cdd4', x: -0.22, z: 0.28 },
        { y: 0.20, w: 0.6, h: 0.05, d: 0.2, c: '#2f4f8f', x: 0.1, z: 0.34 },        // 光伏板
        { y: 0.13, w: 0.55, h: 0.1, d: 0.08, c: '#8a8f96', x: 0.1, z: 0.34 },
        { y: 0.22, w: 0.12, h: 0.3, d: 0.12, c: '#8fb6cf', x: 0.36, z: -0.1 },      // 卫星天线座
        { y: 0.42, w: 0.3, h: 0.04, d: 0.04, c: '#e8eaee', x: 0.36, z: -0.1, ry: 0.6 },
        { y: 0.09, w: 0.9, h: 0.06, d: 0.86, c: '#8fb98f' },                        // 草坪
      ];
    },
    power_coal() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#8f8a84' },
        { y: 0.35, w: 0.9, h: 0.68, d: 0.7, c: '#6a6f78', z: -0.1, win: true },
        { y: 0.85, w: 0.26, h: 1.1, d: 0.26, c: '#8a4a3a', x: -0.22, z: 0.24 },     // 烟囱
        { y: 0.85, w: 0.26, h: 1.1, d: 0.26, c: '#8a4a3a', x: 0.1, z: 0.24 },
        { y: 1.42, w: 0.3, h: 0.1, d: 0.3, c: '#d9d3c8', x: -0.22, z: 0.24 },       // 烟囱口
        { y: 1.42, w: 0.3, h: 0.1, d: 0.3, c: '#d9d3c8', x: 0.1, z: 0.24 },
        { y: 0.55, w: 0.28, h: 0.2, d: 0.28, c: '#4a505a', x: 0.3, z: -0.28 },      // 变压器
        { y: 0.70, w: 0.06, h: 0.08, d: 0.06, c: '#e8e8e8', x: 0.3, z: -0.28 },     // 绝缘子
        { y: 0.13, w: 0.44, h: 0.14, d: 0.36, c: '#2f2f33', x: -0.24, z: 0.32 },    // 煤堆
        { y: 0.24, w: 0.3, h: 0.08, d: 0.24, c: '#2f2f33', x: -0.24, z: 0.32 },
        { y: 0.52, w: 0.5, h: 0.06, d: 0.06, c: '#8f9aa4', x: 0.2, z: 0.08 },       // 管架
      ];
    },
    power_wind() {
      const parts = [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },
        { y: 0.62, w: 0.1, h: 1.2, d: 0.1, c: '#e8eaee' },                          // 塔杆
        { y: 1.26, w: 0.16, h: 0.16, d: 0.16, c: '#c8cdd4' },                       // 轮毂
        { y: 0.10, w: 0.4, h: 0.08, d: 0.4, c: '#b8b0a4' },                         // 基座
        { y: 0.14, w: 0.18, h: 0.18, d: 0.18, c: '#c9c4b8', x: 0.32, z: 0.2 },      // 配电箱
      ];
      for (let k = 0; k < 3; k++) {
        const ang = k * Math.PI * 2 / 3 + 0.5;
        parts.push({
          y: 1.26, w: 0.06, h: 0.5, d: 0.06, c: '#f4f6f8', ry: ang,
          x: Math.sin(ang) * 0.26, z: Math.cos(ang) * 0.26,
        });
      }
      return parts;
    },
    water_plant() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.12, w: 0.16, h: 0.14, d: 0.16, c: '#8a8f96', x: -0.24 },             // 支腿
        { y: 0.12, w: 0.16, h: 0.14, d: 0.16, c: '#8a8f96', x: 0.24 },
        { y: 0.50, w: 0.72, h: 0.62, d: 0.72, c: '#4f8fd9' },                       // 主水塔
        { y: 0.85, w: 0.8, h: 0.1, d: 0.8, c: '#3a6fa8' },                          // 塔盖
        { y: 0.34, w: 0.32, h: 0.42, d: 0.32, c: '#e8eaee', x: 0.32, z: 0.26 },     // 白色副罐
        { y: 0.58, w: 0.36, h: 0.06, d: 0.36, c: '#c8cdd4', x: 0.32, z: 0.26 },
        { y: 0.24, w: 0.42, h: 0.06, d: 0.06, c: '#8f9aa4', x: 0.14, z: 0.08 },     // 连接水管
        { y: 0.32, w: 0.06, h: 0.1, d: 0.06, c: '#d94f4f', x: 0.14, z: 0.08 },      // 阀门
      ];
    },
    school() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#c9c4b8' },
        { y: 0.31, w: 0.92, h: 0.5, d: 0.62, c: '#f0e0c0', z: -0.12, win: true },   // 教学楼
        { y: 0.60, w: 0.98, h: 0.08, d: 0.68, c: '#c95f4a', z: -0.12 },             // 红屋顶
        { y: 0.10, w: 0.85, h: 0.08, d: 0.3, c: '#c9885f', z: 0.28 },               // 跑道
        { y: 0.145, w: 0.3, h: 0.03, d: 0.24, c: '#8fbb6a', x: -0.22, z: 0.28 },    // 草坪
        { y: 0.35, w: 0.05, h: 0.58, d: 0.05, c: '#e8e4d8', x: 0.34, z: 0.24 },     // 旗杆
        { y: 0.58, w: 0.18, h: 0.11, d: 0.04, c: '#d94f4f', x: 0.43, z: 0.24 },     // 红旗
        { y: 0.10, w: 0.3, h: 0.06, d: 0.1, c: '#d8d3c8', z: 0.19 },                // 台阶
        { y: 0.26, w: 0.04, h: 0.4, d: 0.04, c: '#8a8f96', x: -0.4, z: 0.3 },       // 篮球架杆
        { y: 0.48, w: 0.05, h: 0.14, d: 0.2, c: '#f2f2ee', x: -0.36, z: 0.3 },      // 篮板
      ];
    },
    hospital() {
      /* 社区医院：红砖两层 + 玻璃幕墙 + 屋顶白十字 + 中文招牌
         墙体拆成薄板围出空腔，玻璃半透明，室内病床/前台才看得见 */
      const brick = '#a85444', brick2 = '#9c4b3e', trim = '#d8d0bc', glass = '#a8d4e4';
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8b0a4' },                       // 基座
        { y: 0.075, w: 0.9, h: 0.03, d: 0.86, c: trim },                            // 一层地板
        { y: 0.31, w: 0.88, h: 0.44, d: 0.06, c: brick, z: -0.38 },                 // 后墙
        { y: 0.31, w: 0.06, h: 0.44, d: 0.82, c: brick, x: -0.41 },                 // 侧墙
        { y: 0.31, w: 0.06, h: 0.44, d: 0.82, c: brick, x: 0.41 },
        { y: 0.56, w: 0.9, h: 0.04, d: 0.86, c: trim },                             // 楼板
        { y: 0.75, w: 0.88, h: 0.32, d: 0.06, c: brick2, z: -0.38 },
        { y: 0.75, w: 0.06, h: 0.32, d: 0.82, c: brick2, x: -0.41 },
        { y: 0.75, w: 0.06, h: 0.32, d: 0.82, c: brick2, x: 0.41 },
        /* 玻璃幕墙 + 砖砌竖梃 */
        { y: 0.32, w: 0.76, h: 0.42, d: 0.04, c: glass, glass: true, z: 0.4 },
        { y: 0.75, w: 0.76, h: 0.3, d: 0.04, c: glass, glass: true, z: 0.4 },
        { y: 0.32, w: 0.05, h: 0.44, d: 0.06, c: brick, x: -0.28, z: 0.4 },
        { y: 0.32, w: 0.05, h: 0.44, d: 0.06, c: brick, x: -0.09, z: 0.4 },
        { y: 0.32, w: 0.05, h: 0.44, d: 0.06, c: brick, x: 0.09, z: 0.4 },
        { y: 0.32, w: 0.05, h: 0.44, d: 0.06, c: brick, x: 0.28, z: 0.4 },
        { y: 0.75, w: 0.05, h: 0.32, d: 0.06, c: brick2, x: -0.28, z: 0.4 },
        { y: 0.75, w: 0.05, h: 0.32, d: 0.06, c: brick2, x: 0, z: 0.4 },
        { y: 0.75, w: 0.05, h: 0.32, d: 0.06, c: brick2, x: 0.28, z: 0.4 },
        /* 室内：二楼病床 + 一楼接待台 */
        { y: 0.63, w: 0.18, h: 0.05, d: 0.14, c: '#e8eaee', x: -0.26, z: 0.16 },
        { y: 0.63, w: 0.18, h: 0.05, d: 0.14, c: '#e8eaee', x: 0.02, z: 0.16 },
        { y: 0.63, w: 0.18, h: 0.05, d: 0.14, c: '#e8eaee', x: 0.3, z: 0.16 },
        { y: 0.67, w: 0.08, h: 0.04, d: 0.12, c: '#cfe0ea', x: -0.26, z: 0.1 },
        { y: 0.67, w: 0.08, h: 0.04, d: 0.12, c: '#cfe0ea', x: 0.02, z: 0.1 },
        { y: 0.26, w: 0.3, h: 0.16, d: 0.1, c: '#d8d0bc', x: -0.12, z: 0.12 },
        /* 屋顶：红檐口 + 平顶 + 女儿墙 */
        { y: 0.93, w: 0.92, h: 0.1, d: 0.86, c: '#8e3f34' },
        { y: 1.0, w: 0.92, h: 0.04, d: 0.86, c: trim },
        { y: 1.07, w: 0.92, h: 0.1, d: 0.05, c: brick2, z: -0.41 },
        { y: 1.07, w: 0.92, h: 0.1, d: 0.05, c: brick2, z: 0.41 },
        { y: 1.07, w: 0.05, h: 0.1, d: 0.86, c: brick2, x: -0.44 },
        { y: 1.07, w: 0.05, h: 0.1, d: 0.86, c: brick2, x: 0.44 },
        /* 屋顶白十字（深色描边） */
        { y: 1.15, w: 0.24, h: 0.06, d: 0.24, c: '#4a4a4a' },
        { y: 1.27, w: 0.1, h: 0.24, d: 0.08, c: '#4a4a4a' },
        { y: 1.27, w: 0.3, h: 0.1, d: 0.08, c: '#4a4a4a' },
        { y: 1.29, w: 0.07, h: 0.22, d: 0.1, c: '#f2f2ee' },
        { y: 1.29, w: 0.28, h: 0.07, d: 0.1, c: '#f2f2ee' },
        /* 入口雨棚 + 台阶 + 花箱 */
        { y: 0.51, w: 0.34, h: 0.05, d: 0.16, c: trim, z: 0.46 },
        { y: 0.1, w: 0.4, h: 0.06, d: 0.14, c: '#cfc8b4', z: 0.46 },
        { y: 0.2, w: 0.1, h: 0.16, d: 0.1, c: '#a86a4a', x: -0.36, z: 0.44 },
        { y: 0.3, w: 0.12, h: 0.12, d: 0.12, c: '#5faf55', x: -0.36, z: 0.44 },
        { y: 0.2, w: 0.1, h: 0.16, d: 0.1, c: '#a86a4a', x: 0.36, z: 0.44 },
        { y: 0.3, w: 0.12, h: 0.12, d: 0.12, c: '#5faf55', x: 0.36, z: 0.44 },
      ];
    },
    police() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8b0ba' },
        { y: 0.31, w: 0.88, h: 0.5, d: 0.8, c: '#7f9ac4', win: true },
        { y: 0.60, w: 0.94, h: 0.08, d: 0.86, c: '#3f5f8f' },
        { y: 0.68, w: 0.14, h: 0.1, d: 0.14, c: '#4f8fff', neon: true },            // 警灯（夜光）
        { y: 0.14, w: 0.24, h: 0.18, d: 0.22, c: '#2f3f5f', x: -0.3, z: 0.3 },      // 岗亭
        { y: 0.14, w: 0.34, h: 0.14, d: 0.15, c: '#f2f2ee', x: 0.22, z: 0.34 },     // 警车
        { y: 0.14, w: 0.35, h: 0.05, d: 0.16, c: '#2f5fa8', x: 0.22, z: 0.34 },     // 车身蓝条
        { y: 0.23, w: 0.07, h: 0.04, d: 0.1, c: '#4f8fff', neon: true, x: 0.22, z: 0.34 },  // 车顶警灯
      ];
    },
    fire() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#b8a29a' },
        { y: 0.31, w: 0.88, h: 0.5, d: 0.8, c: '#c45448', win: true },
        { y: 0.60, w: 0.94, h: 0.08, d: 0.86, c: '#8f3f38' },
        { y: 0.82, w: 0.18, h: 0.34, d: 0.18, c: '#c45448', x: 0.26 },              // 瞭望塔
        { y: 1.02, w: 0.24, h: 0.08, d: 0.24, c: '#d9d3c8', x: 0.26 },
        { y: 1.07, w: 0.1, h: 0.06, d: 0.1, c: '#ff4f4f', neon: true, x: 0.26 },    // 塔顶警灯
        { y: 0.16, w: 0.34, h: 0.16, d: 0.16, c: '#d94f3f', x: 0.2, z: 0.34 },      // 消防车
        { y: 0.26, w: 0.42, h: 0.05, d: 0.08, c: '#e8e8e8', x: 0.18, z: 0.34 },     // 云梯
        { y: 0.15, w: 0.1, h: 0.13, d: 0.15, c: '#f2f2ee', x: 0.4, z: 0.34 },       // 车头
      ];
    },
    park() {
      return [
        { y: 0.05, w: 0.94, h: 0.1, d: 0.94, c: '#6fbf55' },                        // 草坪
        { y: 0.105, w: 0.4, h: 0.05, d: 0.3, c: '#4f9fdf', x: -0.18, z: -0.15 },    // 池塘
        { y: 0.115, w: 0.8, h: 0.03, d: 0.1, c: '#d8cfa8', z: 0.24 },               // 小径
        { y: 0.115, w: 0.1, h: 0.03, d: 0.5, c: '#d8cfa8', x: 0.2, z: -0.02 },
        { y: 0.25, w: 0.08, h: 0.24, d: 0.08, c: '#7a5c3a', x: -0.3, z: 0.2 },      // 树1
        { y: 0.42, w: 0.3, h: 0.2, d: 0.3, c: '#4f9f4a', x: -0.3, z: 0.2 },
        { y: 0.55, w: 0.2, h: 0.16, d: 0.2, c: '#3f8f45', x: -0.3, z: 0.2 },
        { y: 0.20, w: 0.07, h: 0.2, d: 0.07, c: '#7a5c3a', x: 0.28, z: -0.28 },     // 树2
        { y: 0.35, w: 0.26, h: 0.18, d: 0.26, c: '#5faf55', x: 0.28, z: -0.28 },
        { y: 0.47, w: 0.16, h: 0.12, d: 0.16, c: '#4f9f4a', x: 0.28, z: -0.28 },
        { y: 0.12, w: 0.07, h: 0.05, d: 0.07, c: '#ff8fb0', x: -0.05, z: 0.05 },    // 花丛
        { y: 0.12, w: 0.07, h: 0.05, d: 0.07, c: '#ffe14f', x: 0.06, z: 0.12 },
        { y: 0.12, w: 0.07, h: 0.05, d: 0.07, c: '#ff8f4f', x: -0.14, z: 0.12 },
        { y: 0.13, w: 0.22, h: 0.05, d: 0.08, c: '#a87a50', x: -0.05, z: 0.34 },    // 长椅
      ];
    },
    /* 6×6 圆形街心公园：环形步道 + 中心花坛 + 外围树林 */
    park6x6() {
      const p = [];
      /* 圆形草坪：六条横带拼出近似圆盘 */
      const bands = [[2.5, 3.0], [1.5, 4.6], [0.5, 5.5], [-0.5, 5.5], [-1.5, 4.6], [-2.5, 3.0]];
      for (const [z, w] of bands) {
        p.push({ y: 0.02, w: w + 0.1, h: 0.04, d: 1.02, z, c: '#4f9f4a' });
        p.push({ y: 0.05, w, h: 0.08, d: 1.0, z, c: '#6fbf55' });
      }
      /* 环形步道：12 段沿切线铺装 */
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        p.push({
          y: 0.10, w: 0.92, h: 0.03, d: 0.32, c: '#d8cfa8',
          x: Math.sin(a) * 2.0, z: Math.cos(a) * 2.0, ry: a,
        });
      }
      /* 正面入口步道（朝 +z，接道路） */
      p.push({ y: 0.10, w: 0.56, h: 0.03, d: 0.86, c: '#d8cfa8', z: 2.5 });
      /* 中心圆形花坛 */
      for (const [z, w] of [[0.5, 1.5], [0, 1.9], [-0.5, 1.5]]) {
        p.push({ y: 0.11, w, h: 0.08, d: 0.98, z, c: '#6b4f36' });
      }
      const bloom = ['#ff8fb0', '#ffe14f', '#ff9a30', '#c88fff', '#ffffff'];
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, r = i % 2 ? 0.5 : 0.72;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        p.push({ y: 0.21, w: 0.06, h: 0.12, d: 0.06, c: '#4f9f4a', x, z });
        p.push({ y: 0.29, w: 0.15, h: 0.09, d: 0.15, c: bloom[i % bloom.length], x, z });
        p.push({ y: 0.34, w: 0.05, h: 0.04, d: 0.05, c: '#fff2b0', x, z });
      }
      /* 中央高花簇 */
      p.push({ y: 0.22, w: 0.24, h: 0.14, d: 0.24, c: '#4f9f4a' });
      p.push({ y: 0.34, w: 0.32, h: 0.14, d: 0.32, c: '#ff6f9e' });
      p.push({ y: 0.42, w: 0.12, h: 0.06, d: 0.12, c: '#ffe14f' });
      /* 外围树林（正面入口留空） */
      const grove = [['#5faf55', '#3f8f45'], ['#6fbf5f', '#4f9f4a'], ['#7cc96a', '#4a9f48']];
      for (let i = 0; i < 11; i++) {
        const a = (i + 0.5) * Math.PI * 2 / 11;
        if (Math.cos(a) > 0.9) continue;
        const x = Math.sin(a) * 2.4, z = Math.cos(a) * 2.4;
        const s = 0.85 + (i % 3) * 0.12;
        const [c1, c2] = grove[i % grove.length];
        p.push({ y: 0.15 * s, w: 0.09, h: 0.26 * s, d: 0.09, c: '#7a5c3a', x, z });
        p.push({ y: 0.34 * s, w: 0.36 * s, h: 0.24 * s, d: 0.36 * s, c: c1, x, z });
        p.push({ y: 0.50 * s, w: 0.24 * s, h: 0.18 * s, d: 0.24 * s, c: c2, x, z });
      }
      /* 环道边的木长椅 */
      for (const a of [Math.PI * 0.45, Math.PI * 1.05, Math.PI * 1.55]) {
        p.push({
          y: 0.14, w: 0.34, h: 0.06, d: 0.1, c: '#a87a50',
          x: Math.sin(a) * 1.45, z: Math.cos(a) * 1.45, ry: a,
        });
      }
      return p;
    },
    solar() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#a8a29a' },
        { y: 0.13, w: 0.7, h: 0.14, d: 0.06, c: '#8a8f96', z: -0.26 },              // 支架
        { y: 0.13, w: 0.7, h: 0.14, d: 0.06, c: '#8a8f96', z: 0.0 },
        { y: 0.13, w: 0.7, h: 0.14, d: 0.06, c: '#8a8f96', z: 0.26 },
        { y: 0.22, w: 0.86, h: 0.05, d: 0.2, c: '#2f4f8f', z: -0.26 },              // 光伏板
        { y: 0.22, w: 0.86, h: 0.05, d: 0.2, c: '#3f5f9f', z: 0.0 },
        { y: 0.22, w: 0.86, h: 0.05, d: 0.2, c: '#2f4f8f', z: 0.26 },
        { y: 0.20, w: 0.2, h: 0.26, d: 0.16, c: '#c8cdd4', x: 0.36, z: 0.36 },      // 逆变器
      ];
    },
    plaza() {
      return [
        { y: 0.04, w: 0.96, h: 0.08, d: 0.96, c: '#cfc8b4' },                       // 石板广场
        { y: 0.10, w: 0.96, h: 0.04, d: 0.12, c: '#b0aca4' },                       // 十字步道
        { y: 0.10, w: 0.12, h: 0.04, d: 0.96, c: '#b0aca4' },
        { y: 0.18, w: 0.3, h: 0.22, d: 0.3, c: '#a8b0ba' },                         // 喷泉池
        { y: 0.31, w: 0.16, h: 0.08, d: 0.16, c: '#4f9fdf' },                       // 水柱
        { y: 0.13, w: 0.12, h: 0.05, d: 0.12, c: '#ff8fb0', x: -0.32, z: -0.32 },   // 四角花坛
        { y: 0.13, w: 0.12, h: 0.05, d: 0.12, c: '#ffe14f', x: 0.32, z: -0.32 },
        { y: 0.13, w: 0.12, h: 0.05, d: 0.12, c: '#4fff8f', x: -0.32, z: 0.32 },
        { y: 0.13, w: 0.12, h: 0.05, d: 0.12, c: '#ff9a30', x: 0.32, z: 0.32 },
        { y: 0.16, w: 0.22, h: 0.05, d: 0.08, c: '#a87a50', x: -0.28, z: 0.38 },    // 长椅
        { y: 0.16, w: 0.22, h: 0.05, d: 0.08, c: '#a87a50', x: 0.28, z: 0.38 },
        { y: 0.28, w: 0.08, h: 0.36, d: 0.08, c: '#7a5c3a', x: 0.36, z: -0.38 },    // 角树
        { y: 0.5, w: 0.24, h: 0.24, d: 0.24, c: '#4f9f4a', x: 0.36, z: -0.38 },
      ];
    },
    landmark() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#cfc8b4' },
        { y: 0.15, w: 0.5, h: 0.18, d: 0.5, c: '#b0bec9' },                         // 塔基
        { y: 0.62, w: 0.36, h: 0.74, d: 0.36, c: '#d8e2ea' },                       // 塔身
        { y: 1.30, w: 0.24, h: 0.5, d: 0.24, c: '#c4d2de' },
        { y: 1.72, w: 0.16, h: 0.34, d: 0.16, c: '#b0bec9' },
        { y: 1.94, w: 0.36, h: 0.14, d: 0.36, c: '#8fb6cf' },                       // 观景台
        { y: 1.94, w: 0.37, h: 0.06, d: 0.37, c: '#8fb6cf', win: true },            // 观景玻璃（夜光）
        { y: 2.22, w: 0.06, h: 0.44, d: 0.06, c: '#c8cdd4' },                       // 尖顶
        { y: 2.46, w: 0.08, h: 0.08, d: 0.08, c: '#ff4f4f', neon: true },           // 顶端警示灯
        { y: 0.30, w: 0.04, h: 0.5, d: 0.04, c: '#c8cdd4', x: -0.3, z: 0.3 },       // 旗杆
        { y: 0.5, w: 0.14, h: 0.08, d: 0.04, c: '#d94f4f', x: -0.22, z: 0.3 },
      ];
    },
    hall(l) {
      /* 社区市政厅：红砖两层 + 阶梯橙瓦坡顶 + 石砌窗框 + 中央凸窗阳台
         右侧玻璃办事大厅（内景可见）+ 中文牌匾 + 旗帜花坛 */
      const brick = '#a85444', stone = '#d8d0bc', tA = '#c4703f', tB = '#a85a32', glass = '#a8d4e4';
      const parts = [
        { y: 0.04, w: 0.98, h: 0.08, d: 0.98, c: '#cfc8b4' },                   // 石板广场
        { y: 0.1, w: 0.36, h: 0.06, d: 0.12, c: '#e8e4d8', z: 0.44 },           // 门前浅台阶
        { y: 0.09, w: 0.9, h: 0.04, d: 0.86, c: stone },                        // 一层地板
        /* 一层：砖墙 + 右侧玻璃办事大厅 */
        { y: 0.32, w: 0.9, h: 0.44, d: 0.06, c: brick, z: -0.38 },
        { y: 0.32, w: 0.06, h: 0.44, d: 0.82, c: brick, x: -0.42 },
        { y: 0.32, w: 0.06, h: 0.44, d: 0.82, c: brick, x: 0.42 },
        { y: 0.32, w: 0.34, h: 0.44, d: 0.06, c: brick, x: -0.27, z: 0.4 },
        { y: 0.32, w: 0.4, h: 0.42, d: 0.04, c: glass, glass: true, x: 0.24, z: 0.4 },
        { y: 0.32, w: 0.04, h: 0.44, d: 0.06, c: stone, x: 0.04, z: 0.4 },
        { y: 0.32, w: 0.04, h: 0.44, d: 0.06, c: stone, x: 0.44, z: 0.4 },
        /* 双开门 + 石门框 */
        { y: 0.3, w: 0.22, h: 0.36, d: 0.06, c: '#6d4a2f', x: -0.27, z: 0.435 },
        { y: 0.3, w: 0.02, h: 0.33, d: 0.02, c: '#c9a56a', x: -0.27, z: 0.47 },
        { y: 0.3, w: 0.03, h: 0.42, d: 0.08, c: stone, x: -0.39, z: 0.42 },
        { y: 0.3, w: 0.03, h: 0.42, d: 0.08, c: stone, x: -0.15, z: 0.42 },
        { y: 0.52, w: 0.28, h: 0.05, d: 0.08, c: stone, x: -0.27, z: 0.42 },
        /* 办事大厅内景：桌椅、办事员、地图墙 */
        { y: 0.24, w: 0.2, h: 0.1, d: 0.12, c: '#c9a56a', x: 0.14, z: 0.12 },
        { y: 0.24, w: 0.2, h: 0.1, d: 0.12, c: '#c9a56a', x: 0.36, z: 0.12 },
        { y: 0.28, w: 0.06, h: 0.2, d: 0.06, c: '#3f5f8f', x: 0.12, z: -0.06 },
        { y: 0.28, w: 0.06, h: 0.2, d: 0.06, c: '#8f5f4f', x: 0.32, z: 0.3 },
        { y: 0.34, w: 0.26, h: 0.22, d: 0.02, c: '#7fae6a', x: 0.24, z: -0.34 },
        /* 二层：砖墙 + 石框窗 + 中央凸窗阳台 */
        { y: 0.56, w: 0.9, h: 0.04, d: 0.86, c: stone },
        { y: 0.77, w: 0.9, h: 0.38, d: 0.06, c: brick, z: -0.38 },
        { y: 0.77, w: 0.06, h: 0.38, d: 0.82, c: brick, x: -0.42 },
        { y: 0.77, w: 0.06, h: 0.38, d: 0.82, c: brick, x: 0.42 },
        { y: 0.76, w: 0.2, h: 0.26, d: 0.04, c: '#8fb6cf', win: true, x: -0.28, z: 0.4 },
        { y: 0.76, w: 0.2, h: 0.26, d: 0.04, c: '#8fb6cf', win: true, x: 0.28, z: 0.4 },
        { y: 0.76, w: 0.03, h: 0.32, d: 0.06, c: stone, x: -0.39, z: 0.4 },
        { y: 0.76, w: 0.03, h: 0.32, d: 0.06, c: stone, x: -0.17, z: 0.4 },
        { y: 0.76, w: 0.03, h: 0.32, d: 0.06, c: stone, x: 0.17, z: 0.4 },
        { y: 0.76, w: 0.03, h: 0.32, d: 0.06, c: stone, x: 0.39, z: 0.4 },
        { y: 0.61, w: 0.24, h: 0.03, d: 0.06, c: stone, x: -0.28, z: 0.4 },
        { y: 0.91, w: 0.24, h: 0.03, d: 0.06, c: stone, x: -0.28, z: 0.4 },
        { y: 0.61, w: 0.24, h: 0.03, d: 0.06, c: stone, x: 0.28, z: 0.4 },
        { y: 0.91, w: 0.24, h: 0.03, d: 0.06, c: stone, x: 0.28, z: 0.4 },
        { y: 0.76, w: 0.22, h: 0.28, d: 0.1, c: glass, glass: true, x: 0, z: 0.43 },
        { y: 0.62, w: 0.34, h: 0.04, d: 0.08, c: stone, z: 0.46 },             // 阳台板
        { y: 0.68, w: 0.34, h: 0.08, d: 0.03, c: '#e8e4d8', z: 0.48 },         // 石栏杆
        /* 阶梯状橙瓦坡顶（山墙朝南） */
        { y: 0.95, w: 0.98, h: 0.06, d: 0.9, c: stone },
        { y: 1.01, w: 0.98, h: 0.08, d: 0.9, c: tA },
        { y: 1.09, w: 0.86, h: 0.08, d: 0.9, c: tB },
        { y: 1.17, w: 0.74, h: 0.08, d: 0.9, c: tA },
        { y: 1.25, w: 0.62, h: 0.08, d: 0.9, c: tB },
        { y: 1.33, w: 0.5, h: 0.08, d: 0.9, c: tA },
        { y: 1.41, w: 0.38, h: 0.08, d: 0.9, c: tB },
        { y: 1.49, w: 0.26, h: 0.08, d: 0.9, c: tA },
        { y: 1.57, w: 0.14, h: 0.08, d: 0.9, c: tB },
        /* 山墙石边 + 烟囱 */
        { y: 1.05, w: 0.06, h: 0.06, d: 0.04, c: stone, x: -0.41, z: 0.46 },
        { y: 1.13, w: 0.06, h: 0.06, d: 0.04, c: stone, x: -0.35, z: 0.46 },
        { y: 1.21, w: 0.06, h: 0.06, d: 0.04, c: stone, x: -0.29, z: 0.46 },
        { y: 1.05, w: 0.06, h: 0.06, d: 0.04, c: stone, x: 0.41, z: 0.46 },
        { y: 1.13, w: 0.06, h: 0.06, d: 0.04, c: stone, x: 0.35, z: 0.46 },
        { y: 1.21, w: 0.06, h: 0.06, d: 0.04, c: stone, x: 0.29, z: 0.46 },
        { y: 1.38, w: 0.12, h: 0.32, d: 0.12, c: '#b8b0a4', x: -0.2, z: -0.2 },
        { y: 1.46, w: 0.12, h: 0.32, d: 0.12, c: '#b8b0a4', x: 0.2, z: -0.2 },
        /* 旗帜 + 花坛 */
        { y: 0.75, w: 0.03, h: 0.8, d: 0.03, c: '#c8cdd4', x: -0.46, z: 0.46 },
        { y: 1.04, w: 0.18, h: 0.14, d: 0.02, c: '#d94f4f', x: -0.36, z: 0.46 },
        { y: 1.04, w: 0.06, h: 0.06, d: 0.03, c: '#f2f2ee', x: -0.36, z: 0.47 },
        { y: 0.16, w: 0.18, h: 0.08, d: 0.12, c: stone, x: -0.38, z: 0.42 },
        { y: 0.22, w: 0.16, h: 0.04, d: 0.1, c: '#5faf55', x: -0.38, z: 0.42 },
        { y: 0.26, w: 0.04, h: 0.04, d: 0.04, c: '#ff8fb0', x: -0.42, z: 0.42 },
        { y: 0.16, w: 0.18, h: 0.08, d: 0.12, c: stone, x: 0.38, z: 0.42 },
        { y: 0.22, w: 0.16, h: 0.04, d: 0.1, c: '#5faf55', x: 0.38, z: 0.42 },
        { y: 0.26, w: 0.04, h: 0.04, d: 0.04, c: '#ffe14f', x: 0.34, z: 0.42 },
      ];
      if (l >= 4) parts.push({ y: 1.65, w: 0.08, h: 0.12, d: 0.08, c: '#d9b84f', neon: true });
      return parts;
    },
    ruin() {
      return [
        { y: 0.015, w: 0.92, h: 0.02, d: 0.92, c: '#3a3835' },                      // 焦痕
        { y: 0.08, w: 0.5, h: 0.16, d: 0.42, c: '#6d6d6d', x: -0.15, ry: 0.4 },
        { y: 0.10, w: 0.3, h: 0.2, d: 0.3, c: '#7d7d78', x: 0.2, ry: 1.1 },
        { y: 0.06, w: 0.26, h: 0.12, d: 0.26, c: '#5d5d5d', z: 0.2, ry: 2.2 },
        { y: 0.14, w: 0.5, h: 0.06, d: 0.08, c: '#4a453f', x: 0.1, z: -0.1, ry: 0.7 },  // 烧焦横梁
      ];
    },

    /* ========== 多格建筑原型（坐标以占地中心为原点） ========== */
    hall3x3(l) {
      const p = World.bigBuilding(3, 3, {
        wall: '#a85444', wall2: '#9c4b3e', trim: '#d8d0bc', plaza: '#cfc8b4',
        glass: '#a8d4e4', gable: true, roof: '#c4703f', roof2: '#a85a32',
      });
      p.push({ y: 0.82, w: 0.36, h: 0.28, d: 0.1, c: '#a8d4e4', glass: true, z: 1.44 });   // 中央凸窗
      p.push({ y: 0.65, w: 0.54, h: 0.04, d: 0.1, c: '#d8d0bc', z: 1.45 });
      p.push({ y: 0.71, w: 0.54, h: 0.08, d: 0.03, c: '#e8e4d8', z: 1.485 });             // 石栏杆
      p.push({ y: 0.24, w: 0.3, h: 0.1, d: 0.12, c: '#c9a56a', x: 0.8, z: 0.6 });          // 办事桌
      p.push({ y: 0.28, w: 0.06, h: 0.2, d: 0.06, c: '#3f5f8f', x: 0.8, z: 0.42 });
      p.push({ y: 0.34, w: 0.24, h: 0.2, d: 0.02, c: '#7fae6a', x: 0.3, z: -1.32 });      // 地图墙
      p.push({ y: 1.48, w: 0.12, h: 0.32, d: 0.12, c: '#b8b0a4', x: -0.6, z: -0.5 });
      p.push({ y: 1.56, w: 0.12, h: 0.32, d: 0.12, c: '#b8b0a4', x: 0.6, z: -0.5 });
      p.push({ y: 0.75, w: 0.03, h: 0.8, d: 0.03, c: '#c8cdd4', x: -1.42, z: 1.42 });     // 旗杆
      p.push({ y: 1.04, w: 0.18, h: 0.14, d: 0.02, c: '#d94f4f', x: -1.32, z: 1.42 });
      p.push({ y: 1.04, w: 0.06, h: 0.06, d: 0.03, c: '#f2f2ee', x: -1.32, z: 1.43 });
      if (l >= 4) p.push({ y: 1.88, w: 0.08, h: 0.12, d: 0.08, c: '#d9b84f', neon: true });
      return p;
    },
    /* 乡村小学：原木校舍 + 茅草人字坡顶 + 教室黑板课桌 + 旗杆 + 木栅栏院落（参照乡村学校实景） */
    school3x3() {
      const wood = '#b98d55', wood2 = '#a17a46', trim = '#e0c48a';
      const straw = '#d9b45c', straw2 = '#c9a24c', glass = '#bfe0ea';
      const p = [
        /* 院子地面 + 石板小路 */
        { y: 0.04, w: 2.94, h: 0.08, d: 2.94, c: '#9dbf6a' },
        { y: 0.09, w: 0.42, h: 0.03, d: 1.5, c: '#cfc8b4', z: 0.95 },
        { y: 0.09, w: 1.6, h: 0.03, d: 0.36, c: '#cfc8b4', z: 0.3 },
        /* —— 木屋校舍（占后半，正面 +z）—— */
        { y: 0.32, w: 2.0, h: 0.46, d: 0.08, c: wood2, z: -0.82 },          // 后墙
        { y: 0.32, w: 0.08, h: 0.46, d: 1.6, c: wood2, x: -1.0 },            // 左墙
        { y: 0.32, w: 0.08, h: 0.46, d: 1.6, c: wood2, x: 1.0 },             // 右墙
        { y: 0.32, w: 0.42, h: 0.46, d: 0.1, c: wood, x: -0.79, z: 0.78 },   // 前脸木柱
        { y: 0.32, w: 0.42, h: 0.46, d: 0.1, c: wood, x: 0.79, z: 0.78 },
        { y: 0.32, w: 0.24, h: 0.46, d: 0.1, c: wood2, x: 0, z: 0.78 },      // 中柱
        { y: 0.32, w: 0.6, h: 0.34, d: 0.04, c: glass, glass: true, x: -0.44, z: 0.76 }, // 左窗
        { y: 0.32, w: 0.6, h: 0.34, d: 0.04, c: glass, glass: true, x: 0.44, z: 0.76 },  // 右窗
        { y: 0.19, w: 0.3, h: 0.28, d: 0.06, c: '#6d4a2f', x: 0, z: 0.78 },  // 木门
        /* 教室内部（透过窗可见）：黑板 + 课桌 */
        { y: 0.36, w: 0.9, h: 0.22, d: 0.03, c: '#2f4a3a', z: -0.76 },       // 黑板
        { y: 0.24, w: 0.3, h: 0.05, d: 0.16, c: '#c9a56a', x: -0.5, z: 0.2 },
        { y: 0.24, w: 0.3, h: 0.05, d: 0.16, c: '#c9a56a', x: 0.5, z: 0.2 },
        /* —— 茅草人字坡顶 —— */
        { y: 0.6, w: 2.24, h: 0.08, d: 1.86, c: wood2 },                     // 檐板
      ];
      const rows = 6;
      for (let i = 0; i < rows; i++) {
        p.push({
          y: 0.66 + i * 0.11, w: 2.2 * (1 - i / (rows + 0.5)),
          h: 0.12, d: 1.92, c: i % 2 ? straw2 : straw,
        });
      }
      p.push({ y: 1.42, w: 0.12, h: 0.12, d: 1.96, c: trim });               // 屋脊
      /* 旗杆 + 红旗（院子左侧） */
      p.push({ y: 0.6, w: 0.04, h: 1.0, d: 0.04, c: '#e8e4d8', x: -1.24, z: 0.5 });
      p.push({ y: 0.98, w: 0.3, h: 0.18, d: 0.02, c: '#d94f4f', x: -1.09, z: 0.5 });
      /* 木栅栏院落（三边，留正面入口） */
      for (let i = -2; i <= 2; i++) {
        p.push({ y: 0.16, w: 0.06, h: 0.2, d: 0.06, c: wood, x: i * 0.6, z: -1.3 });       // 后栏柱
        p.push({ y: 0.16, w: 0.06, h: 0.2, d: 0.06, c: wood, x: -1.36, z: i * 0.56 });     // 左栏柱
        p.push({ y: 0.16, w: 0.06, h: 0.2, d: 0.06, c: wood, x: 1.36, z: i * 0.56 });      // 右栏柱
      }
      p.push({ y: 0.22, w: 2.6, h: 0.04, d: 0.05, c: trim, z: -1.3 });
      p.push({ y: 0.22, w: 0.05, h: 0.04, d: 2.4, c: trim, x: -1.36 });
      p.push({ y: 0.22, w: 0.05, h: 0.04, d: 2.4, c: trim, x: 1.36 });
      /* 花坛点缀 */
      p.push({ y: 0.12, w: 0.24, h: 0.06, d: 0.24, c: '#6fbf5f', x: -1.0, z: 1.12 });
      p.push({ y: 0.16, w: 0.1, h: 0.06, d: 0.1, c: '#ff8fb0', x: -1.0, z: 1.12 });
      return p;
    },
    /* 社区医院：两层红砖 + 整面玻璃幕墙 + 平屋顶十字 + 中文牌匾（参照社区医院实景） */
    hospital4x4() {
      const brick = '#a85444', brick2 = '#954839', trim = '#d8d0bc', glass = '#a8d4e4';
      const p = [
        /* 台基与台阶 */
        { y: 0.04, w: 3.94, h: 0.08, d: 3.94, c: '#cfc8b4' },
        { y: 0.09, w: 3.7, h: 0.04, d: 3.7, c: '#e2dccb' },
        { y: 0.045, w: 1.7, h: 0.06, d: 0.4, c: '#bfb7a4', z: 1.86 },
        { y: 0.075, w: 1.5, h: 0.04, d: 0.3, c: '#e2dccb', z: 1.84 },
        /* —— 一层（红砖框架 + 玻璃门厅）—— */
        { y: 0.34, w: 3.78, h: 0.46, d: 0.08, c: brick, z: -1.86 },              // 后墙
        { y: 0.34, w: 0.08, h: 0.46, d: 3.7, c: brick, x: -1.86 },                // 左墙
        { y: 0.34, w: 0.08, h: 0.46, d: 3.7, c: brick, x: 1.86 },                 // 右墙
        { y: 0.34, w: 0.34, h: 0.46, d: 0.12, c: brick, x: -1.68, z: 1.84 },      // 前脸砖柱
        { y: 0.34, w: 0.34, h: 0.46, d: 0.12, c: brick, x: 1.68, z: 1.84 },
        { y: 0.34, w: 0.12, h: 0.46, d: 0.12, c: brick, x: 0, z: 1.84 },          // 中柱
        { y: 0.34, w: 3.1, h: 0.4, d: 0.04, c: glass, glass: true, z: 1.83, x: -0.34 }, // 左玻璃（急诊）
        { y: 0.34, w: 3.1, h: 0.4, d: 0.04, c: glass, glass: true, z: 1.83, x: 0.34 },  // 右玻璃（药房）
        { y: 0.62, w: 3.9, h: 0.06, d: 3.9, c: trim },                            // 楼层石带
        /* 一层室内：急诊床位 / 药房柜台 / 分诊台 */
        { y: 0.28, w: 0.56, h: 0.1, d: 0.2, c: '#e8eaee', x: -1.15, z: 1.3 },
        { y: 0.34, w: 0.18, h: 0.06, d: 0.16, c: '#cfe0ea', x: -1.15, z: 1.2 },
        { y: 0.3, w: 0.9, h: 0.12, d: 0.26, c: '#c9a56a', x: 0.95, z: 1.3 },      // 药房柜台
        { y: 0.36, w: 0.14, h: 0.2, d: 0.14, c: '#6fbf5f', x: 0.6, z: 1.28 },     // 绿植
        /* —— 二层（加高整面玻璃幕墙：0.65 → 1.45，比一层高）—— */
        { y: 1.05, w: 3.78, h: 0.8, d: 0.08, c: brick2, z: -1.86 },
        { y: 1.05, w: 0.08, h: 0.8, d: 3.7, c: brick2, x: -1.86 },
        { y: 1.05, w: 0.08, h: 0.8, d: 3.7, c: brick2, x: 1.86 },
        { y: 1.05, w: 0.28, h: 0.8, d: 0.1, c: brick2, x: -1.78, z: 1.84 },
        { y: 1.05, w: 0.28, h: 0.8, d: 0.1, c: brick2, x: 1.78, z: 1.84 },
        { y: 1.03, w: 3.3, h: 0.72, d: 0.04, c: glass, glass: true, z: 1.84 },    // 加高整面玻璃
        { y: 1.38, w: 3.9, h: 0.16, d: 0.12, c: brick, z: 1.84 },                 // 牌匾砖墙横带
        { y: 1.48, w: 3.9, h: 0.06, d: 3.9, c: trim },                            // 檐口
        /* 二层室内病床（透过玻璃可见） */
        { y: 0.86, w: 0.5, h: 0.1, d: 0.18, c: '#e8eaee', x: -1.1, z: 1.35 },
        { y: 0.92, w: 0.16, h: 0.05, d: 0.14, c: '#cfe0ea', x: -1.1, z: 1.26 },
        { y: 0.86, w: 0.5, h: 0.1, d: 0.18, c: '#e8eaee', x: 0, z: 1.35 },
        { y: 0.92, w: 0.16, h: 0.05, d: 0.14, c: '#cfe0ea', x: 0, z: 1.26 },
        { y: 0.86, w: 0.5, h: 0.1, d: 0.18, c: '#e8eaee', x: 1.1, z: 1.35 },
        { y: 0.92, w: 0.16, h: 0.05, d: 0.14, c: '#cfe0ea', x: 1.1, z: 1.26 },
        /* 屋顶大白十字（黑描边 + 白面，随二层抬高） */
        { y: 1.72, w: 0.42, h: 0.12, d: 0.12, c: '#3a3a3a' },
        { y: 1.98, w: 0.16, h: 0.44, d: 0.12, c: '#3a3a3a' },
        { y: 1.98, w: 0.44, h: 0.16, d: 0.12, c: '#3a3a3a' },
        { y: 1.77, w: 0.36, h: 0.06, d: 0.13, c: '#f4f6f8' },
        { y: 2.02, w: 0.1, h: 0.36, d: 0.13, c: '#f4f6f8' },
        { y: 2.02, w: 0.36, h: 0.1, d: 0.13, c: '#f4f6f8' },
        { y: 1.55, w: 0.26, h: 0.12, d: 0.26, c: '#8a8f96', x: 1.4, z: -1.2 },   // 屋顶设备
      ];
      for (let i = -2; i <= 2; i++) p.push({ y: 1.03, w: 0.07, h: 0.74, d: 0.07, c: brick2, x: i * 0.66, z: 1.865 }); // 竖窗框
      /* 整体拔高：y 中心与 h 高度同步乘倍率，x/z 水平占地不变 */
      for (const q of p) { q.y *= HOSP_H; q.h *= HOSP_H; }
      return p;
    },
    police2x2() {
      const p = World.bigBuilding(2, 2, {
        wall: '#7f9ac4', wall2: '#6d87b0', trim: '#d8d0bc', plaza: '#b8bcc4',
        glass: '#a8d4e4', roof: '#3f5f8f', door: '#3f5f8f',
      });
      p.push({ y: 1.2, w: 0.14, h: 0.1, d: 0.14, c: '#4f8fff', neon: true });              // 警灯
      p.push({ y: 0.16, w: 0.3, h: 0.14, d: 0.16, c: '#f2f2ee', x: 0.62, z: 0.72 });       // 警车
      p.push({ y: 0.16, w: 0.31, h: 0.05, d: 0.17, c: '#2f5fa8', x: 0.62, z: 0.72 });
      p.push({ y: 0.24, w: 0.07, h: 0.04, d: 0.1, c: '#4f8fff', neon: true, x: 0.62, z: 0.72 });
      return p;
    },
    fire2x2() {
      const p = World.bigBuilding(2, 2, {
        wall: '#c45448', wall2: '#a8443a', trim: '#d8d0bc', plaza: '#b8b0a4',
        glass: '#a8d4e4', roof: '#8f3f38', door: '#8f3f38',
      });
      p.push({ y: 1.42, w: 0.2, h: 0.3, d: 0.2, c: '#c45448', x: 0.5 });                    // 瞭望塔
      p.push({ y: 1.6, w: 0.1, h: 0.06, d: 0.1, c: '#ff4f4f', neon: true, x: 0.5 });
      p.push({ y: 0.16, w: 0.34, h: 0.16, d: 0.16, c: '#d94f3f', x: -0.58, z: 0.72 });      // 消防车
      p.push({ y: 0.26, w: 0.42, h: 0.03, d: 0.08, c: '#e8e8e8', x: -0.6, z: 0.72 });
      return p;
    },
    plaza3x3() {
      return [
        { y: 0.04, w: 2.96, h: 0.08, d: 2.96, c: '#cfc8b4' },
        { y: 0.09, w: 2.6, h: 0.03, d: 0.16, c: '#b0aca4' },
        { y: 0.09, w: 0.16, h: 0.03, d: 2.6, c: '#b0aca4' },
        { y: 0.18, w: 0.9, h: 0.2, d: 0.9, c: '#a8b0ba' },
        { y: 0.31, w: 0.5, h: 0.1, d: 0.5, c: '#4f9fdf' },
        { y: 0.13, w: 0.24, h: 0.06, d: 0.24, c: '#ff8fb0', x: -1.15, z: -1.15 },
        { y: 0.13, w: 0.24, h: 0.06, d: 0.24, c: '#ffe14f', x: 1.15, z: -1.15 },
        { y: 0.13, w: 0.24, h: 0.06, d: 0.24, c: '#4fff8f', x: -1.15, z: 1.15 },
        { y: 0.13, w: 0.24, h: 0.06, d: 0.24, c: '#ff9a30', x: 1.15, z: 1.15 },
        { y: 0.16, w: 0.34, h: 0.05, d: 0.1, c: '#a87a50', x: -0.6, z: 1.0 },
        { y: 0.16, w: 0.34, h: 0.05, d: 0.1, c: '#a87a50', x: 0.6, z: 1.0 },
        { y: 0.28, w: 0.1, h: 0.36, d: 0.1, c: '#7a5c3a', x: 1.0, z: -1.0 },
        { y: 0.52, w: 0.34, h: 0.3, d: 0.34, c: '#4f9f4a', x: 1.0, z: -1.0 },
      ];
    },
    landmark2x2() {
      return [
        { y: 0.04, w: 1.94, h: 0.08, d: 1.94, c: '#cfc8b4' },
        { y: 0.16, w: 1.2, h: 0.2, d: 1.2, c: '#b0bec9' },
        { y: 0.62, w: 0.9, h: 0.74, d: 0.9, c: '#d8e2ea' },
        { y: 1.3, w: 0.7, h: 0.5, d: 0.7, c: '#c4d2de' },
        { y: 1.72, w: 0.5, h: 0.34, d: 0.5, c: '#b0bec9' },
        { y: 1.94, w: 0.8, h: 0.14, d: 0.8, c: '#8fb6cf' },
        { y: 1.94, w: 0.82, h: 0.06, d: 0.82, c: '#8fb6cf', win: true },
        { y: 2.22, w: 0.14, h: 0.44, d: 0.14, c: '#c8cdd4' },
        { y: 2.46, w: 0.08, h: 0.08, d: 0.08, c: '#ff4f4f', neon: true },
        { y: 0.4, w: 0.04, h: 0.6, d: 0.04, c: '#c8cdd4', x: -0.72, z: 0.72 },
        { y: 0.62, w: 0.16, h: 0.1, d: 0.02, c: '#d94f4f', x: -0.64, z: 0.72 },
      ];
    },
    /* 机场（4 格横向，坐标以占地中心为原点） */
    airport() {
      const p = [
        { y: 0.05, w: 3.9, h: 0.06, d: 0.58, c: '#4a4f57' },                  // 跑道
        { y: 0.085, w: 0.02, h: 0.01, d: 0.6, c: '#e8e8e8' },
      ];
      for (let i = -1; i <= 1; i++) p.push({ y: 0.086, w: 0.3, h: 0.01, d: 0.05, c: '#e8e8e8', x: i * 1.1 });
      p.push({ y: 0.28, w: 0.9, h: 0.44, d: 0.5, c: '#b8c4d0', x: -1.25, z: 0.62 });   // 航站楼
      p.push({ y: 0.53, w: 1.0, h: 0.08, d: 0.6, c: '#7f9ac4', x: -1.25, z: 0.62 });
      p.push({ y: 0.3, w: 0.42, h: 0.22, d: 0.05, c: '#a8d4e4', glass: true, x: -1.25, z: 0.88 });
      p.push({ y: 0.48, w: 0.12, h: 0.86, d: 0.12, c: '#d8d8d8', x: -1.55, z: -0.42 }); // 塔台
      p.push({ y: 0.96, w: 0.32, h: 0.18, d: 0.32, c: '#4f8fd9', x: -1.55, z: -0.42, win: true });
      p.push({ y: 1.08, w: 0.06, h: 0.12, d: 0.06, c: '#ff4f4f', neon: true, x: -1.55, z: -0.42 });
      p.push({ y: 0.13, w: 0.5, h: 0.1, d: 0.16, c: '#f2f2ee', x: 0.85, z: 0.02 });     // 客机
      p.push({ y: 0.13, w: 0.16, h: 0.08, d: 0.44, c: '#f2f2ee', x: 0.85, z: 0.02 });
      p.push({ y: 0.19, w: 0.12, h: 0.06, d: 0.1, c: '#4f8fd9', x: 0.95, z: 0.02, win: true });
      return p;
    },
    spaceport() {
      return [
        { y: 0.03, w: 0.94, h: 0.06, d: 0.94, c: '#6f7784' },
        { y: 0.12, w: 0.64, h: 0.12, d: 0.64, c: '#3f4652' },                 // 发射台
        { y: 0.2, w: 0.1, h: 0.14, d: 0.1, c: '#8a8f96', x: -0.32, z: -0.32 },
        { y: 0.2, w: 0.1, h: 0.14, d: 0.1, c: '#8a8f96', x: 0.32, z: -0.32 },
        { y: 0.2, w: 0.1, h: 0.14, d: 0.1, c: '#8a8f96', x: -0.32, z: 0.32 },
        { y: 0.2, w: 0.1, h: 0.14, d: 0.1, c: '#8a8f96', x: 0.32, z: 0.32 },
        { y: 0.62, w: 0.18, h: 0.78, d: 0.18, c: '#e8eaee' },                 // 火箭
        { y: 1.04, w: 0.12, h: 0.16, d: 0.12, c: '#d94f4f' },
        { y: 0.32, w: 0.24, h: 0.08, d: 0.24, c: '#c45448' },
        { y: 0.46, w: 0.06, h: 0.3, d: 0.06, c: '#8a8f96', x: -0.26 },
        { y: 0.46, w: 0.06, h: 0.3, d: 0.06, c: '#8a8f96', x: 0.26 },
      ];
    },
  },

  /* ---------- 方块 → 实例缓冲 ---------- */

  /* 多格公共建筑主体：w/d 为占地格数，坐标以占地中心为原点。
     墙体拆薄板围出空腔，正面玻璃办事厅 + 二层石框窗 + 坡顶/平顶。 */
  bigBuilding(w, d, cfg) {
    const hw = w / 2, hd = d / 2, bx = hw - 0.08, bz = hd - 0.08;
    const wall = cfg.wall, wall2 = cfg.wall2 || wall, trim = cfg.trim || '#d8d0bc';
    const parts = [
      { y: 0.04, w: w - 0.04, h: 0.08, d: d - 0.04, c: cfg.plaza || '#cfc8b4' },
      { y: 0.09, w: w - 0.2, h: 0.04, d: d - 0.2, c: trim },
      { y: 0.34, w: w - 0.2, h: 0.5, d: 0.08, c: wall, z: -bz },
      { y: 0.34, w: 0.08, h: 0.5, d: d - 0.2, c: wall, x: -bx },
      { y: 0.34, w: 0.08, h: 0.5, d: d - 0.2, c: wall, x: bx },
      { y: 0.6, w: w - 0.16, h: 0.04, d: d - 0.16, c: trim },
      { y: 0.82, w: w - 0.2, h: 0.4, d: 0.08, c: wall2, z: -bz },
      { y: 0.82, w: 0.08, h: 0.4, d: d - 0.2, c: wall2, x: -bx },
      { y: 0.82, w: 0.08, h: 0.4, d: d - 0.2, c: wall2, x: bx },
    ];
    const gw = cfg.glassWidth || Math.min(1.8, w * 0.44);
    const fw = (w - 0.2 - gw) / 2;
    parts.push({ y: 0.34, w: gw, h: 0.46, d: 0.05, c: cfg.glass || '#a8d4e4', glass: true, z: bz });
    if (fw > 0.06) {
      parts.push({ y: 0.34, w: fw, h: 0.5, d: 0.08, c: wall, x: -(gw / 2 + fw / 2), z: bz });
      parts.push({ y: 0.34, w: fw, h: 0.5, d: 0.08, c: wall, x: gw / 2 + fw / 2, z: bz });
    }
    for (let i = -2; i <= 2; i++) {
      parts.push({ y: 0.34, w: 0.05, h: 0.48, d: 0.07, c: trim, x: i * gw / 5, z: bz });
    }
    parts.push({ y: 0.82, w: w - 0.2, h: 0.4, d: 0.08, c: wall2, z: bz });
    const nwin = Math.max(2, Math.round(w / 0.85)), span = w - 0.7;
    for (let i = 0; i < nwin; i++) {
      const x = -span / 2 + (nwin === 1 ? 0 : span * i / (nwin - 1));
      parts.push({ y: 0.83, w: 0.26, h: 0.24, d: 0.04, c: '#8fb6cf', win: true, x, z: bz + 0.045 });
      parts.push({ y: 0.69, w: 0.32, h: 0.03, d: 0.05, c: trim, x, z: bz + 0.05 });
      parts.push({ y: 0.97, w: 0.32, h: 0.03, d: 0.05, c: trim, x, z: bz + 0.05 });
    }
    parts.push({ y: 1.0, w: w + 0.02, h: 0.06, d: d + 0.02, c: trim });
    if (cfg.gable) {
      const rows = Math.max(4, Math.round(w / 0.35));
      for (let i = 0; i < rows; i++) {
        parts.push({
          y: 1.07 + i * 0.09, w: (w + 0.02) * (1 - i / rows), h: 0.09, d: d - 0.04,
          c: i % 2 ? (cfg.roof2 || '#a85a32') : (cfg.roof || '#c4703f'),
        });
      }
    } else {
      parts.push({ y: 1.05, w: w - 0.1, h: 0.05, d: d - 0.1, c: cfg.roof || '#6f7f8f' });
      parts.push({ y: 1.1, w: w, h: 0.1, d: 0.08, c: wall2, z: -hd + 0.04 });
      parts.push({ y: 1.1, w: w, h: 0.1, d: 0.08, c: wall2, z: hd - 0.04 });
      parts.push({ y: 1.1, w: 0.08, h: 0.1, d: d, c: wall2, x: -hw + 0.04 });
      parts.push({ y: 1.1, w: 0.08, h: 0.1, d: d, c: wall2, x: hw - 0.04 });
    }
    parts.push({ y: 0.3, w: 0.36, h: 0.44, d: 0.06, c: cfg.door || '#6d4a2f', z: bz + 0.01 });
    parts.push({ y: 0.1, w: 0.6, h: 0.06, d: 0.14, c: trim, z: hd - 0.07 });
    return parts;
  },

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
    const glbDesired = new Map();
    const solidM = [], solidC = [], winM = [], winC = [], neonM = [], neonC = [], glassM = [], glassC = [];
    const signs = { hospName: [], hospER: [], hospPharm: [], hospSide: [], hallName: [], schoolName: [] };
    const roadBufs = { straight: [], curve: [], tjunction: [], cross: [], deck: [] };
    const tint = { 1: [], 2: [], 3: [] };

    for (const t of city.tiles) {
      const wx = this.g2w(t.x), wz = this.g2wz(t.y);
      /* 市政厅所在格逻辑上是路（初始路横穿、水电沿路 BFS 需要），
         但视觉上不画凸起路面块——否则路面会把市政厅下半截埋住、从底下露出来 */
      if (t.road && !t.bld) {
        this._roadShape(t);
        roadBufs[t._rk].push([wx, wz, t._ry, t.bridge ? 0.2 : 0.05, t.congestion || 0]);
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
      if (t.terrain === T_TREE) {
        /* GLB 树分支：秋季用 _fall 变体 */
        const tk = 'tree-' + ['a', 'b', 'c'][(t.x * 3 + t.y) % 3] + (this.season === 2 ? '-fall' : '');
        if (Models.has(tk)) {
          glbDesired.set(t.i, { key: tk, x: t.x, y: t.y, ry: (t.x * 5 + t.y * 3) % 4 * Math.PI / 2 });
          continue;
        }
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
        this._pushBox(solidM, solidC, wx, 0.02, wz, 0.5, 0.04, 0.5, 0, '#5a4a36');
        const h = (t.x * 7 + t.y * 13) % 10;
        if (h < 4) this._pushBox(solidM, solidC, wx + 0.3, 0.035, wz + 0.18, 0.07, 0.05, 0.06, h * 0.4, '#8f8a80');
        if (h > 6) this._pushBox(solidM, solidC, wx - 0.28, 0.03, wz - 0.2, 0.05, 0.04, 0.05, h * 0.3, '#9a958c');
        this._pushBox(solidM, solidC, wx, 0.16, wz, 0.09, 0.26, 0.09, 0, '#7a5c3a');
        this._pushBox(solidM, solidC, wx, 0.30 + s * 0.13, wz, 0.36 * s + 0.14, 0.26 * s + 0.16, 0.36 * s + 0.14, 0, c1);
        this._pushBox(solidM, solidC, wx, 0.44 + s * 0.35, wz, 0.22 * s + 0.10, 0.18 * s + 0.12, 0.22 * s + 0.10, 0, c2);
        continue;
      }
      if (t.zone && !t.bld) { tint[t.zone].push([wx, wz]); continue; }
      const b = t.bld;
      if (!b) continue;
      /* 多格建筑：以占地包围盒中心为渲染原点，锚点只负责逻辑归属 */
      let ox = wx, oz = wz, fpW = 1, fpH = 1;
      if (b.foot && b.foot.length > 1) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [fx, fy] of b.foot) {
          if (fx < minX) minX = fx; if (fx > maxX) maxX = fx;
          if (fy < minY) minY = fy; if (fy > maxY) maxY = fy;
        }
        fpW = maxX - minX + 1; fpH = maxY - minY + 1;
        ox = this.g2w(t.x + (minX + maxX) / 2);
        oz = this.g2wz(t.y + (minY + maxY) / 2);
      }
      const burning = b.onFire, dead = b.abandoned || b.type === 'ruin';
      /* GLB 模型分支：就绪则实例化（废墟/燃烧仍走程序化以保留特效） */
      const mkey = (!burning && !dead) ? this._modelKey(b) : null;
      if (mkey && Models.has(mkey)) {
        const yawG = (b.zone && b.level > 0) ? (b.variant % 4) * Math.PI / 2 : 0;
        glbDesired.set(t.i, { key: mkey, x: t.x, y: t.y, ry: yawG });
        continue;
      }
      /* 门窗（本地 +z 面）朝向：
         多格公共设施用放置时记录的旋转 b.rot（与邻路一致，含 fallback），门脸必朝路；
         分区楼房按邻接道路朝向，四向无路时按 variant 随机；机场跑道固定。 */
      let yaw = 0;
      if (b.foot && b.foot.length > 1 && b.type !== 'airport') {
        yaw = (b.rot || 0) * Math.PI / 2;
      } else if (b.zone && b.level > 0) {
        const rN = !!city.tile(t.x, t.y - 1)?.road, rS = !!city.tile(t.x, t.y + 1)?.road;
        const rW = !!city.tile(t.x - 1, t.y)?.road, rE = !!city.tile(t.x + 1, t.y)?.road;
        yaw = rS ? 0 : rE ? Math.PI * 1.5 : rN ? Math.PI : rW ? Math.PI / 2
            : (b.variant % 4) * Math.PI / 2;
      }
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      const parts = this._bldParts(t, b);
      /* 市政厅坐在浅石台上（lift 0.16，路面顶 0.10）：
         底座从草地填起，台阶收进格内不压路 */
      const lift = (b.type === 'hall') ? 0.16 : 0;   // 市政厅浅台基（路面顶 0.10）
      if (lift > 0) this._pushBox(solidM, solidC, ox, lift / 2, oz, fpW - 0.02, lift, fpH - 0.02, 0, '#b8b2a0');
      for (const p of parts) {
        let col = p.c;
        if (dead && !burning) col = _dim(col, 0.5);
        else if (burning) col = _mix(col, '#ff6a30', 0.4);
        let px = p.x || 0, pz = p.z || 0, pry = p.ry || 0;
        if (yaw) {
          const nx = px * cs - pz * sn;
          pz = px * sn + pz * cs;
          px = nx;
          pry += yaw;
        }
        const tgt = p.glass ? [glassM, glassC] : p.neon ? [neonM, neonC] : (p.win && !dead) ? [winM, winC] : [solidM, solidC];
        this._pushBox(tgt[0], tgt[1], ox + px, p.y + lift, oz + pz, p.w, p.h, p.d, pry, col);
      }
      /* 中文招牌：位置随占地尺寸缩放，跟随建筑朝向 */
      if ((b.type === 'hospital' || b.type === 'hall' || b.type === 'school') && !dead) {
        const hw = fpW / 2, hd = fpH / 2;
        const sign = (key, lx, ly, lz, w, h, extra) => {
          const px = lx * cs - lz * sn, pz = lx * sn + lz * cs;
          this._pushBox(signs[key], null, ox + px, ly + lift, oz + pz, w, h, 0.05, (extra || 0) + yaw, '#ffffff');
        };
        if (b.type === 'school') {
          /* 木牌挂在前脸檐板下（本地 z≈0.78） */
          sign('schoolName', 0, 0.5, 0.83, 0.7, 0.16);
        } else if (b.type === 'hospital') {
          /* 牌匾随建筑整体高度倍率抬升（HOSP_H），前脸 z 不变 */
          sign('hospName', 0, 1.38 * HOSP_H, hd - 0.09, Math.min(1.7, fpW * 0.44), 0.15);
          sign('hospER', -hw * 0.47, 0.58 * HOSP_H, hd - 0.09, Math.min(0.9, fpW * 0.23), 0.12);
          sign('hospPharm', hw * 0.47, 0.58 * HOSP_H, hd - 0.09, Math.min(0.95, fpW * 0.24), 0.12);
          sign('hospSide', hw - 0.09, 1.05 * HOSP_H, 0, Math.min(0.28, fpH * 0.16), Math.min(0.84, fpH * 0.5) * HOSP_H, Math.PI / 2);
        } else {
          sign('hallName', 0, 0.6, hd - 0.02, Math.min(0.9, fpW * 0.3), 0.14);
        }
      }
    }

    for (const k in roadBufs) {
      const mats = [], cols = [];
      const heat = this._heatView;
      for (const [wx, wz, ry, yy, cg] of roadBufs[k]) {
        const c = heat ? _mixHex('#e8e8e8', '#ff3524', clamp((cg || 0) * 1.15, 0, 1)) : '#ffffff';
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
    for (const k in signs) this._setInstances(this.meshes[k], signs[k], null, true);
    /* GLB 实例差量同步 */
    this._syncGlbBuildings(glbDesired);
  },

  /* GLB 模型键：建筑按分区/类型映射；返回 null = 保持程序化 */
  _modelKey(b) {
    if (b.zone) {
      const z = b.zone === 1 ? 'R' : b.zone === 2 ? 'C' : 'I';
      return z + Math.min(4, Math.max(1, b.level));
    }
    const map = { power_coal: 'PWR_COAL', power_wind: 'PWR_WIND', water_plant: 'WATER', solar: 'SOLAR',
                  school: 'SCHOOL', hospital: 'HOSPITAL', police: 'POLICE', fire: 'FIRE' };
    return map[b.type] || null;
  },

  /* 同步 GLB 建筑与树木实例（按 [格子, 模型键] 差量增删换模） */
  _syncGlbBuildings(desired) {
    /* 删除：格子消失 或 模型键变化（升级/拆旧建新） */
    for (const [i, cur] of Array.from(this._glbInst)) {
      const d = desired.get(i);
      if (d && d.key === cur.key) continue;
      Models.dispose(cur.inst);
      this._glbInst.delete(i);
    }
    /* 新增 */
    for (const [i, d] of desired) {
      if (this._glbInst.has(i)) continue;
      const inst = Models.build(d.key);
      if (!inst) continue;
      inst.position.set(this.g2w(d.x), 0, this.g2wz(d.y));
      inst.rotation.y = d.ry;
      this._glbInst.set(i, { inst, key: d.key });
    }
  },

  /* 道路形状：邻接数 → 网格类型 + 旋转 */
  _roadShape(t) {
    const c = this._city;
    const n = !!c.tile(t.x, t.y - 1)?.road, s = !!c.tile(t.x, t.y + 1)?.road;
    const w = !!c.tile(t.x - 1, t.y)?.road, e = !!c.tile(t.x + 1, t.y)?.road;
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
      if (b.level >= 4 && this.protos[base + '4']) return this.protos[base + '4'].call(this.protos, b.variant, t);
      key = base;
    }
    else key = b.type;
    /* 多格建筑：按占地宽高选专用原型（如 school3x3 / hospital4x4） */
    if (b.foot && b.foot.length > 1) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [fx, fy] of b.foot) {
        if (fx < minX) minX = fx; if (fx > maxX) maxX = fx;
        if (fy < minY) minY = fy; if (fy > maxY) maxY = fy;
      }
      const vk = key + (maxX - minX + 1) + 'x' + (maxY - minY + 1);
      if (this.protos[vk]) key = vk;
    }
    const fn = this.protos[key];
    if (!fn) return [];
    /* 市政厅跟随城市等级扩建 */
    const lv = key.startsWith('hall') ? Math.min(5, this._city.level) : level;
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
    if (foot) {
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      for (const [fx, fy] of foot) {
        if (fx < mnx) mnx = fx; if (fx > mxx) mxx = fx;
        if (fy < mny) mny = fy; if (fy > mxy) mxy = fy;
      }
      fw = mxx - mnx + 1; fh = mxy - mny + 1;
    }
    const b = { type, level, zone: T.zone || 0, variant: 133, foot, abandoned: false, onFire: false };
    const fakeT = { x: 0, y: 0, bld: b, road: false, tile: () => null };
    return { parts: this._bldParts(fakeT, b), w: fw, h: fh, fw, fh };
  },

  /* ============================================================
   * 车辆同步（每帧，写入预分配缓冲）
   * ============================================================ */
  syncCars(cars) {
    /* GLB 车分支：每辆车一个模型实例 */
    if (Models.has('car0')) {
      const seen = new Set();
      for (const car of cars) {
        let inst = this._carGlb.get(car);
        if (!inst) {
          inst = Models.build('car' + (car.colorIdx % 6));
          if (!inst) continue;
          this._carGlb.set(car, inst);
        }
        seen.add(inst);
        inst.position.set(car.x - MAP_W / 2, 0.02, car.y - MAP_H / 2);
        inst.rotation.y = car.yaw;
      }
      for (const [car, inst] of Array.from(this._carGlb)) {
        if (!seen.has(inst)) { Models.dispose(inst); this._carGlb.delete(car); }
      }
      this.meshes.cubeCar.thinInstanceCount = 0;
      return;
    }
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

  /* 热力视图开关 */
  setHeatView(on) {
    this._heatView = !!on;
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
  findSpaceport() {
    for (const t of this._city.tiles) {
      const b = t.bld;
      if (b && b.type === 'spaceport' && b.powered && b.watered && !b.onFire) return t;
    }
    return null;
  },
  updateRocket(dt) {
    const st = this.rocketState;
    const tile = this.findSpaceport();
    if (!tile) {
      this.meshes.cubeRocket.thinInstanceCount = 0;
      if (this._rocketGlb) { Models.dispose(this._rocketGlb.root); this._rocketGlb = null; }
      st.phase = 'stand'; st.t = 0; st.y = 0; st.tile = null; return;
    }
    if (st.tile !== tile) {
      st.tile = tile; st.phase = 'stand'; st.t = 0; st.y = 0;
      /* 重建 GLB 火箭（模块堆叠） */
      if (this._rocketGlb) Models.dispose(this._rocketGlb.root);
      this._rocketGlb = null;
      if (Models.has('rocket-base')) {
        const root = new BABYLON.TransformNode('rocketGlb', this.scene);
        let y0 = 0;
        for (const part of ['base', 'fuel', 'sides', 'top']) {
          const inst = Models.build('rocket-' + part);
          if (!inst) continue;
          inst.parent = root;
          inst.position.set(0, part === 'sides' ? 0.9 : y0, 0);
          if (part !== 'sides') y0 += this.lib('rocket-' + part).height;
        }
        root.position.set(this.g2w(tile.x), 0, this.g2wz(tile.y));
        this._rocketGlb = { root, tileI: tile.i };
      }
    }
    /* GLB 火箭跟随发射动画 */
    if (this._rocketGlb) {
      this._rocketGlb.root.position.y = st.phase === 'hide' ? 60 : st.y;
      this.meshes.cubeRocket.thinInstanceCount = 0;
      return;
    }
    st.t += dt;
    if (st.phase === 'stand') {
      st.y = 0;
      if (st.t >= ROCKET.launchEvery) { st.phase = 'lift'; st.t = 0; st.y = 0; if (window.Main) { AudioSys.play('rocket'); Main.onRocketLaunch && Main.onRocketLaunch(tile.x, tile.y); } }
    } else if (st.phase === 'lift') {
      const f = clamp(st.t / ROCKET.ascendTime, 0, 1);
      st.y = f * f * 34;
      if (window.FX && Math.random() < dt * 30) FX.rocketFlame(tile.x, tile.y, st.y);
      if (st.t >= ROCKET.ascendTime) { st.phase = 'hide'; st.t = 0; }
    } else if (st.phase === 'hide') {
      st.y = 999;
      if (st.t >= ROCKET.hideTime) { st.phase = 'stand'; st.t = 0; st.y = 0; }
    }
    /* 写实例缓冲 */
    const mats = this._rocketMat, cols = this._rocketCol;
    const wx = this.g2w(tile.x), wz = this.g2wz(tile.y);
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
    /* GLB 穿梭机分支 */
    if (Models.has('plane')) {
      const seen = new Set();
      for (const p of planes) {
        let inst = this._planeGlb.get(p);
        if (!inst) {
          inst = Models.build('plane');
          if (!inst) continue;
          this._planeGlb.set(p, inst);
        }
        seen.add(inst);
        inst.position.set(p.x - MAP_W / 2, p.alt, p.y - MAP_H / 2);
        inst.rotation.set(-p.pitch, p.yaw + Math.PI / 2, 0);
      }
      for (const [p, inst] of Array.from(this._planeGlb)) {
        if (!seen.has(inst)) { Models.dispose(inst); this._planeGlb.delete(p); }
      }
      this.meshes.cubePlane.thinInstanceCount = 0;
      return;
    }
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

  lib(key) { return Models.lib[key]; },

  /* 市民小人同步（GLB 实例 + 行走起伏） */
  syncCitizens(citizens, time) {
    const seen = new Set();
    for (const cz of citizens) {
      let inst = this._citizenGlb.get(cz);
      if (!inst) {
        inst = Models.build('citizen' + (cz.model % 5));
        if (!inst) continue;
        this._citizenGlb.set(cz, inst);
      }
      seen.add(inst);
      inst.position.set(cz.x - MAP_W / 2, Math.abs(Math.sin(cz.phase * 6)) * 0.03, cz.y - MAP_H / 2);
      inst.rotation.y = Math.atan2(cz.dx, cz.dy);
    }
    for (const [cz, inst] of Array.from(this._citizenGlb)) {
      if (!seen.has(inst)) { Models.dispose(inst); this._citizenGlb.delete(cz); }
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
    /* 夜晚窗户点亮 + 霓虹发光（滞回防闪烁） */
    const wantNight = this._winNight ? e < 0.10 : e < 0.04;
    if (wantNight !== this._winNight) {
      this._winNight = wantNight;
      this.meshes.cubeWin.material = wantNight ? this._matWinNight : this._matWinDay;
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

/* ---------- 建筑调色板 ---------- */
const WALLS = ['#f2e3c9', '#ead9d0', '#dfe8d8', '#e6d2a8', '#d8e2ea', '#e9d8c2'];
const ROOFS = ['#c94f3f', '#a8433a', '#c4703f', '#8f5b4a', '#5f7f9f', '#7a8f5f'];
const GRAYS = ['#a8adb5', '#98a0a8', '#8f9aa4', '#a09a90'];
const NEONS = ['#ff4f6a', '#ff9a30', '#ffe14f', '#4fff8f', '#4fc4ff', '#c46aff'];
function r2(v) { return ['#d95f5f', '#4f8fd9', '#e8c840', '#59d95c'][v % 4]; }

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
