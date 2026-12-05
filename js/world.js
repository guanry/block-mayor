/* ============================================================
 * 方块市长 BLOCK MAYOR —— world.js
 * Babylon 场景：相机/光照/昼夜、像素纹理工厂、
 * thin-instance 体素渲染（建筑/道路/树/车/霓虹）、拾取
 * ============================================================ */
'use strict';

/* 参与阴影的静态网格：既投影也接收 */
const SHADOW_MESHES = ['cubeSolid', 'cubeWin', 'cubeBand', 'cubeBandOff', 'cubeNeon'];
/* 体素实例颜色：主体（墙 / 屋顶）与灯光（玻璃 / 发光方块）分开，废弃时窗户熄灯、着火时窗里透出火光 */
const VX_WHITE = [1, 1, 1];
const VX_TREE_CLAY = [0.62, 0.7, 0.6];
const VX_LIGHT = new Set(['emit', 'glass', 'glassLit', 'water']);
const VX_TINT = {
  burning: [1.0, 0.6, 0.46], burningLight: [1.35, 0.72, 0.32],
  dead: [0.56, 0.53, 0.49], deadLight: [0.13, 0.13, 0.15],
};
/* 四季草地底色（地面、地图边缘截面顶层共用；冬天是雪） */
const GRASS_SEASON = ['#86c95a', '#6aa944', '#b4a24e', '#eef3f6'];

/* 客机造型（机体坐标：+x 机头、+y 上、+z 右翼；中心在机身中段）。
   [前后 bx, 上下 by, 左右 bz, 长 L, 高 H, 宽 W, 颜色('L' = 航司涂装色)]；全长约 1.1 格、翼展 0.9 格 */
const PLANE_PARTS = [
  [0, 0, 0, 0.9, 0.13, 0.13, '#f4f5f7'],              // 机身
  [0.49, -0.01, 0, 0.1, 0.09, 0.09, '#f4f5f7'],        // 机头
  [0.47, 0.035, 0, 0.06, 0.03, 0.1, '#1f2f44'],        // 驾驶舱风挡
  [-0.02, 0.0, 0, 0.84, 0.03, 0.136, 'L'],             // 涂装腰线
  [0.03, -0.035, 0, 0.2, 0.025, 0.9, '#d4d8de'],       // 主翼
  [0.1, -0.08, -0.22, 0.15, 0.06, 0.06, '#8f969f'],    // 左发动机
  [0.1, -0.08, 0.22, 0.15, 0.06, 0.06, '#8f969f'],     // 右发动机
  [-0.41, 0.02, 0, 0.1, 0.02, 0.34, '#d4d8de'],        // 平尾
  [-0.4, 0.13, 0, 0.15, 0.2, 0.025, 'L'],              // 垂尾
  [-0.5, 0.02, 0, 0.12, 0.08, 0.08, '#f4f5f7'],        // 尾锥
];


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
    /* 像素风格：16×16 像素噪点乘顶点色，方块表面不再是塑料纯色 */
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

    /* 飞机动态实例（PLANE_PARTS 个部件 × AVIATION.maxPlanes） */
    const cubePlane = this._makeCube('cubePlane', this._matSolid);
    this._planeMat = new Float32Array(AVIATION.maxPlanes * PLANE_PARTS.length * 16);
    this._planeCol = new Float32Array(AVIATION.maxPlanes * PLANE_PARTS.length * 4);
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

    /* 市民动态实例（方块人形：头 / 头发 / 身体 / 双臂 / 双腿 × 上限） */
    this._czMax = 40;
    this._czMat = new Float32Array(this._czMax * 7 * 16);   // 方块人形 7 个方盒
    this._czCol = new Float32Array(this._czMax * 7 * 4);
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
    this._initVoxel();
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
      for (const m of this._voxShadowMeshes || []) m.receiveShadows = on;
      if (this.meshes.shore) this.meshes.shore.receiveShadows = on;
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
      for (const m of this._voxShadowMeshes || []) sg.addShadowCaster(m, false);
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

  /* 从 js/voxel/textures.js 的 16×16 像素贴图取像素（pix(x,y) → [r,g,b]）；没加载时返回 null，用旧画法 */
  _tile(name) {
    if (typeof TEX === 'undefined' || !TEX.P[name]) return null;
    const t = TEX.P[name]();
    return (x, y) => t.get(x & 15, y & 15);
  },
  _putPix(g, W, H, fn) {
    const img = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = fn(x, y), i = (y * W + x) * 4;
      img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  },
  _texGrass(season) {
    /* 草方块顶面：取草方块贴图的明暗，按季节换底色；冬天是雪 */
    const grass = this._tile('grass_top'), snow = this._tile('snow');
    if (grass && snow) {
      const base = _COLORS(GRASS_SEASON[season || 0]), ref = [122, 182, 74];
      return this._canvasTex((g) => {
        this._putPix(g, 16, 16, (x, y) => {
          if ((season || 0) === 3) return snow(x, y);
          const p = grass(x, y), k = (p[0] + p[1] + p[2]) / (ref[0] + ref[1] + ref[2]);
          return [Math.min(255, base[0] * 255 * k), Math.min(255, base[1] * 255 * k), Math.min(255, base[2] * 255 * k)];
        });
        g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(15, 0, 1, 16); g.fillRect(0, 15, 16, 1);   // 淡淡的格线，方便对齐
      });
    }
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
    if (this.meshes && this.meshes.skirtEarth && this._skirtTex) this.meshes.skirtEarth.material.diffuseTexture = this._skirtTex[season];
  },

  _texWhite() {
    return this._canvasTex((g) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 4, 4);
    }, 4);
  },

  _roadBase(g, up) {
    /* 像素风格：沥青像素噪点（整体提亮，车和标线看得清）+ 深色路缘；Lv4+ 四周换成石砖人行道 */
    const asphalt = this._tile('asphalt'), pave = this._tile('paving');
    if (asphalt && pave) {
      this._putPix(g, 16, 16, (x, y) => {
        const e = Math.min(x, y, 15 - x, 15 - y);
        if (up && e < 3) { const p = pave(x, y); return e === 2 ? [p[0] * 0.8, p[1] * 0.8, p[2] * 0.8] : p; }
        const a = asphalt(x, y), k = e === 0 ? 1.15 : 1.5;
        return [Math.min(255, a[0] * k), Math.min(255, a[1] * k), Math.min(255, a[2] * k)];
      });
      return;
    }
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
    const planks = this._tile('spruce_planks');
    if (planks) return this._canvasTex((g) => this._putPix(g, 16, 16, (x, y) => planks(x, y)));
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
      ['hospName', [TR('医院')], '#8e3f34', '#ffffff', 118],   // 楼顶大牌匾
      ['hospER', [TR('急诊 入口')], '#22262b', '#ffffff', 50],
      ['hospPharm', [TR('药房 窗口内')], '#22262b', '#ffffff', 42],
      ['hallName', [TR('市政厅')], '#e8e0cc', '#8e3f34', 76],
      ['schoolName', [TR('学校')], '#e8d3a0', '#4a3520', 118],   // 草创：乡村小学木牌
      ['schoolName1', [TR('学校')], '#f2efe6', '#8e3f34', 118],  // 小镇：白底红字石匾
      ['schoolName2', [TR('学校')], '#2f5fa8', '#ffffff', 118],  // 现代：蓝底白字
      ['schoolName3', [TR('未来学院')], '#0b1a2a', '#4fc4ff', 64],   // 未来：深色底 + 青色发光字
      ['clinicName', [TR('卫生所')], '#e8d3a0', '#8e3f34', 80],
      ['hospName2', [TR('医院')], '#c43a3a', '#ffffff', 118],
      ['hospName3', [TR('医疗中心')], '#0b1a2a', '#4fff8f', 60],
      ['policeName0', [TR('治安')], '#e8d3a0', '#2f3f5f', 118],
      ['policeName1', [TR('警察')], '#f2efe6', '#2f5fa8', 118],
      ['policeName2', [TR('公安')], '#2f5fa8', '#ffffff', 118],
      ['policeName3', [TR('安全中心')], '#0b1a2a', '#4f8fff', 60],
      ['fireName0', [TR('救火')], '#e8d3a0', '#8e3f34', 118],
      ['fireName1', [TR('消防')], '#f2efe6', '#c43a3a', 118],
      ['fireName2', [TR('消防站')], '#c43a3a', '#ffffff', 80],
      ['fireName3', [TR('应急中心')], '#0b1a2a', '#ff9a30', 60],
      ['hallName3', [TR('市政中心')], '#0b1a2a', '#ffcf5e', 60],
      ['airportName', [TR('国际机场')], '#0b1a2a', '#7fd4ff', 60],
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
          /* 英文招牌：转大写，用 fillText 的 maxWidth 横向压进牌面（贴图是方的、牌面是横长条，贴上去会再拉宽）；
             压得比 40% 还窄就改缩字号，免得字太细 */
          const en = typeof LANG !== 'undefined' && LANG === 'en', txt = en ? ln.toUpperCase() : ln, lim = S * 0.92;
          if (en) {
            const tw = g.measureText ? g.measureText(txt).width : 0;
            if (tw > lim && lim / tw < 0.4) g.font = `bold ${Math.floor(fs * (lim / tw) / 0.4)}px "Microsoft YaHei", "PingFang SC", sans-serif`;
            g.fillText(txt, S / 2, S * (acc + h / 2), lim);
          } else g.fillText(txt, S / 2, S * (acc + h / 2));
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
    /* 像素水面：像素波纹贴图，缓缓流动（updateTerrain 每帧挪 UV） */
    const water = this._tile('water');
    if (water) {
      m.diffuseColor = BABYLON.Color3.FromHexString('#b8dcff');
      m.diffuseTexture = this._waterTex = this._canvasTex((g) => this._putPix(g, 16, 16, (x, y) => water(x, y)));
    }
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
    this._buildSkirt();
    /* 水边沙滩（syncCity 里按"空草地 + 邻水"摆实例） */
    const sand = this._tile('sand');
    const sq = BABYLON.MeshBuilder.CreateBox('shore', { width: 1, height: 1, depth: 1 }, this.scene);
    const sm = new BABYLON.StandardMaterial('shoreMat', this.scene);
    sm.specularColor = new BABYLON.Color3(0, 0, 0);
    if (sand) sm.diffuseTexture = this._canvasTex((g) => this._putPix(g, 16, 16, (x, y) => sand(x, y)));
    else sm.diffuseColor = BABYLON.Color3.FromHexString('#dccb8f');
    sq.material = sm;
    sq.isPickable = false; sq.alwaysSelectAsActiveMesh = true; sq.doNotSyncBoundingInfo = true; sq.freezeWorldMatrix();
    sq.thinInstanceCount = 0;
    this.meshes.shore = sq;
  },

  /* 地图边缘截面：像漂浮的方块沙盘——草皮 / 泥土 / 石头（带矿点）；河流流到边上的格子画成水 + 沙 + 泥土。
     每条边每格一块 1×2 薄板（贴图 16×32 = 1 格宽 × 2 格深），四季换顶层颜色 */
  _buildSkirt() {
    const dirt = this._tile('dirt'), stone = this._tile('stone'), sand = this._tile('sand'), water = this._tile('water');
    if (!dirt || !stone) return;
    const scene = this.scene;
    const tallTex = (fn) => {
      const dt = new BABYLON.DynamicTexture('skirt' + Math.random(), { width: 16, height: 32 }, scene, false);
      dt.wrapMode = BABYLON.Texture.WRAP_ADDRESSMODE;
      const c = document.createElement('canvas'); c.width = 16; c.height = 32;
      this._putPix(c.getContext('2d'), 16, 32, fn);
      dt.getContext().drawImage(c, 0, 0); dt.update(false);
      dt.updateSamplingMode(BABYLON.Texture.NEAREST_SAMPLINGMODE);
      return dt;
    };
    const ore = (x, y) => { const h = ((x * 7349 + y * 1931) ^ (x * y * 31)) & 255; return h < 10 ? [40, 40, 44] : h < 16 ? [200, 160, 120] : null; };
    const below = (x, y, top) => y < top ? null : y < 16 ? dirt(x, y) : (ore(x, y) || stone(x, y));
    this._skirtTex = [0, 1, 2, 3].map(s => {
      const top = _COLORS(GRASS_SEASON[s]);
      return tallTex((x, y) => {
        const edge = y < 2 || (y === 2 && (x * 5 + 3) % 4 !== 0) || (y === 3 && (x * 3 + 1) % 7 === 0);
        if (edge) { const k = 0.9 + ((x * 13 + y * 7) % 5) * 0.05; return s === 3 ? [236 * k, 242 * k, 246 * k] : [top[0] * 255 * k, top[1] * 255 * k, top[2] * 255 * k]; }
        return below(x, y, 0);
      });
    });
    const waterSide = tallTex((x, y) => y < 6 ? (water ? water(x, y) : [58, 114, 216]) : y < 9 ? (sand ? sand(x, y) : [220, 203, 143]) : below(x, y, 0));
    const mk = (name, tex) => {
      const q = BABYLON.MeshBuilder.CreateBox(name, { width: 1, height: 1, depth: 1 }, scene);
      const m = new BABYLON.StandardMaterial(name + 'Mat', scene);
      m.diffuseTexture = tex; m.specularColor = new BABYLON.Color3(0, 0, 0);
      q.material = m;
      q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.freezeWorldMatrix();
      return q;
    };
    const earth = mk('skirtEarth', this._skirtTex[this.season || 0]), wet = mk('skirtWater', waterSide);
    const eM = [], wM = [], c = this._city, D = 0.04;
    const edge = (t, x, z, ry) => this._pushBox(t.terrain === T_WATER ? wM : eM, null, x, -1.002, z, 1, 2, D, ry, '#ffffff');
    for (let i = 0; i < MAP_W; i++) {
      edge(c.tile(i, 0), this.g2w(i), this.g2wz(0) - 0.5 - D / 2, 0);
      edge(c.tile(i, MAP_H - 1), this.g2w(i), this.g2wz(MAP_H - 1) + 0.5 + D / 2, 0);
    }
    for (let j = 0; j < MAP_H; j++) {
      edge(c.tile(0, j), this.g2w(0) - 0.5 - D / 2, this.g2wz(j), Math.PI / 2);
      edge(c.tile(MAP_W - 1, j), this.g2w(MAP_W - 1) + 0.5 + D / 2, this.g2wz(j), Math.PI / 2);
    }
    this._setInstances(earth, eM, null, true);
    this._setInstances(wet, wM, null, true);
    this.meshes.skirtEarth = earth; this.meshes.skirtWater = wet;
  },
  /* ============================================================
   * 街道小品（js/voxel/props.js）：路灯按城市时代换样子（1/32 格体素，静态实例，投影），
   * 车辆六种车型（1/20 格体素，每帧实例；车漆逐车着色），市民是方块人形（7 个方盒，四肢摆动）
   * 设置"方块建筑"为"关"时全部用旧画法
   * ============================================================ */
  _propsOn() { return !!this._voxMats && typeof lampVox !== 'undefined'; },
  _propTpl(vox, name, shadow) {
    const m = VoxelKit.mesh(vox, this._voxMats, this.scene, name);
    const meshes = Object.values(m.meshes);
    for (const ms of meshes) { ms.alwaysSelectAsActiveMesh = true; ms.doNotSyncBoundingInfo = true; ms.isPickable = false; ms.setEnabled(false); }
    if (shadow) {
      this._voxShadowMeshes.push(...m.opaque);
      if (this._shadowGen) for (const ms of m.opaque) { this._shadowGen.addShadowCaster(ms, false); ms.receiveShadows = true; }
    }
    return { meshes, buf: null, cap: 0 };
  },
  /* 小品实例矩阵：体素 (vx,vy,vz) → T + R·s·vx + U·s·vy + F·s·vz，锚点 (ax, 0, az) 落在 (X, Y, Z)；F = 前方（水平单位向量），R = F 右手侧 */
  _propMatrix(M, o, s, ax, az, X, Y, Z, fx, fz) {
    const rx = fz, rz = -fx;
    M[o] = rx * s; M[o + 1] = 0; M[o + 2] = rz * s; M[o + 3] = 0;
    M[o + 4] = 0; M[o + 5] = s; M[o + 6] = 0; M[o + 7] = 0;
    M[o + 8] = fx * s; M[o + 9] = 0; M[o + 10] = fz * s; M[o + 11] = 0;
    M[o + 12] = X - (rx * ax + fx * az) * s; M[o + 13] = Y; M[o + 14] = Z - (rz * ax + fz * az) * s; M[o + 15] = 1;
  },
  _lampTpl() {
    if (!this._propsOn()) return null;
    const era = cityEra(this._city.level), P = this._props || (this._props = { lamp: [], veh: {} });
    if (!P.lamp[era]) {
      try { const L = lampVox(era); P.lamp[era] = Object.assign(this._propTpl(L.v, 'prop_lamp' + era, true), { ax: L.ax, az: L.az }); }
      catch (err) { console.warn('[voxel] 路灯模板失败，用旧路灯', err); return null; }
    }
    return P.lamp[era];
  },
  _setLamps(tpl, list) {
    const P = this._props;
    if (P) for (const L of P.lamp) if (L && L !== tpl) for (const ms of L.meshes) ms.setEnabled(false);
    if (!tpl) return;
    const n = list.length / 5, M = new Float32Array(Math.max(1, n) * 16);
    for (let i = 0; i < n; i++) this._propMatrix(M, i * 16, LAMP_SCALE, tpl.ax, tpl.az, list[i * 5], list[i * 5 + 1], list[i * 5 + 2], list[i * 5 + 3], list[i * 5 + 4]);
    for (const ms of tpl.meshes) { if (n) { ms.thinInstanceSetBuffer('matrix', M, 16, true); ms.thinInstanceCount = n; } ms.setEnabled(n > 0); }
  },
  _vehTpl(kind) {
    const P = this._props || (this._props = { lamp: [], veh: {} });
    if (P.veh[kind] === undefined) {
      try {
        const V = vehVox(kind), cap = TRAFFIC.maxCars;
        const paint = this._propTpl(V.paint, 'prop_veh_' + kind + '_p', false), detail = this._propTpl(V.detail, 'prop_veh_' + kind + '_d', false);
        const M = new Float32Array(cap * 16), C = new Float32Array(cap * 4);
        for (const ms of paint.meshes) { ms.thinInstanceSetBuffer('matrix', M, 16, false); ms.thinInstanceSetBuffer('color', C, 4, false); ms.thinInstanceCount = 0; }
        for (const ms of detail.meshes) { ms.thinInstanceSetBuffer('matrix', M, 16, false); ms.thinInstanceCount = 0; }
        P.veh[kind] = { meshes: [...paint.meshes, ...detail.meshes], paint: paint.meshes, M, C, W: V.W, L: V.L, fixed: V.fixed, n: 0 };
      } catch (err) { console.warn('[voxel] 车辆模板失败，用旧车辆', kind, err); P.veh[kind] = null; }
    }
    return P.veh[kind];
  },
  _syncCarsVox(cars) {
    if (!this._propsOn()) return;
    for (const k of VEH_KINDS) { const T = this._vehTpl(k); if (T) T.n = 0; }
    const tiles = this._city.tiles;
    for (const car of cars) {
      if (!car._vk) {
        let r = Math.random() * 100, i = 0;
        while (i < VEH_KINDS.length - 1 && (r -= VEH_WEIGHTS[i]) > 0) i++;
        car._vk = VEH_KINDS[i];
      }
      const T = this._vehTpl(car._vk);
      if (!T || T.n >= TRAFFIC.maxCars) continue;
      const t = car.tileIdx >= 0 ? tiles[car.tileIdx] : null, Y = t && t.bridge ? 0.25 : 0.1;
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      this._propMatrix(T.M, T.n * 16, VEH_SCALE, T.W / 2, T.L / 2, car.x - MAP_W / 2, Y, car.y - MAP_H / 2, fx, fz);
      const col = _COLORS(T.fixed || VEH_PALETTE[(car.colorIdx || 0) % VEH_PALETTE.length]), o = T.n * 4;
      T.C[o] = col[0]; T.C[o + 1] = col[1]; T.C[o + 2] = col[2]; T.C[o + 3] = 1;
      T.n++;
    }
    for (const k of VEH_KINDS) {
      const T = this._props.veh[k];
      if (!T) continue;
      for (const ms of T.meshes) {
        ms.thinInstanceCount = T.n; ms.setEnabled(T.n > 0);
        if (T.n) { ms.thinInstanceBufferUpdated('matrix'); if (T.paint.includes(ms)) ms.thinInstanceBufferUpdated('color'); }
      }
    }
  },

  /* 每帧：水面缓缓流动 */
  updateTerrain(dt) {
    if (this._waterTex) this._waterTex.vOffset = ((this._waterTex.vOffset || 0) + dt * 0.06) % 1;
  },
  _isShore(t) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = this._city.tile(t.x + dx, t.y + dy); if (n && n.terrain === T_WATER) return true; }
    return false;
  },
  /* 树木体素模板：季节 = 时代序号，树种 = 变体（TREE_MIX 按地块坐标哈希选，橡树最多） */
  _voxTree(t) {
    if (!this._vox || !this._vox.tree || typeof TREE_MIX === 'undefined') return null;
    const h = ((t.x * 73856093) ^ (t.y * 19349663)) >>> 0;
    const vi = TREE_MIX[h % TREE_MIX.length], e = Math.max(0, Math.min(3, this.season || 0));
    const set = this._vox.tree, k = vi ? 32 + e * 8 + vi : e;
    if (!set[k]) {
      try { set[k] = this._voxBuild('tree', e, vi); }
      catch (err) { console.warn('[voxel] 树木模板生成失败，退回方块树', err); delete this._vox.tree; return null; }
    }
    return set[k];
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
    this._voxBegin();
    const shoreM = [];
    const lampTpl = this._lampTpl(), lampList = lampTpl ? [] : null;   // 体素路灯：x, y, z, 朝向 fx, fz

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
          if (lampList) lampList.push(px, baseY, pz, -Math.sign(lx), -Math.sign(lz));   // 灯头朝路中间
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
      /* 水边沙滩：空草地且四邻有水 */
      if (!ov && !t.bld && !t.hold && !t.zone && t.terrain !== T_TREE && this._isShore(t)) this._pushBox(shoreM, null, wx, 0.006, wz, 1, 0.012, 1, 0, '#ffffff');
      /* 地价/污染视图：空地贴地染色 */
      if ((ov === 'value' || ov === 'pollution') && !t.bld && !t.hold) {
        if (ov === 'value') this._pushBox(tintM, tintC, wx, 0.05, wz, 1, 1, 1, 0, lvCol(city.landValue[t.i]));
        else if (city.pollution[t.i] > 0.04) this._pushBox(tintM, tintC, wx, 0.05, wz, 1, 1, 1, 0, polCol(city.pollution[t.i]));
      }
      if (t.terrain === T_TREE) {
        /* 体素树（四季换叶）：树种按坐标哈希，朝向随机转 */
        const vt = this._voxTree(t);
        if (vt) { const th = ((t.x * 2654435761) ^ (t.y * 40503)) >>> 0; this._voxPush(vt, wx, wz, ((th >>> 5) & 3) * Math.PI / 2, 0, ov ? VX_TREE_CLAY : null); continue; }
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
      /* 体素建筑：整栋画模板实例 + 招牌（位置在模型 signs 里，体素坐标）。
         覆盖视图 → 黏土材质 × 数据颜色；着火 → 墙面泛红、窗里透火光；废弃 / 废墟 → 墙面发暗、窗户熄灯（废墟用瓦砾模型） */
      const vtpl = b.type === 'ruin' ? this._voxRuin(b) : this._voxKey(b);
      if (vtpl) {
        if (b.type === 'ruin' && !(b.foot && b.foot.length > 1)) yaw = ((b.variant >> 2) & 3) * Math.PI / 2;
        let cb = null, cl = null;
        if (ov) cb = cl = _COLORS(ovBld(dead ? '#9a9a9a' : burning ? '#e8a888' : '#e8e8e8', b, t));
        else if (burning) { cb = VX_TINT.burning; cl = VX_TINT.burningLight; }
        else if (dead) { cb = VX_TINT.dead; cl = VX_TINT.deadLight; }
        this._voxPush(vtpl, ox, oz, yaw, null, cb, cl);
        /* 风电塔叶片仍由 updateWind 绘制（故障时停转）：轮毂对准体素模型的机舱前端 */
        if (b.type === 'power_wind') windHubs.push({ x: ox, z: oz + 0.18, y: 1.72, spin: !(b.offline > 0) && !dead && !burning, phase: (t.i * 0.37) % (Math.PI * 2),
          col: ov ? ovBld('#f4f6f8', b, t) : dead ? '#777777' : '#f4f6f8' });
        if (dead) continue;                                         // 废弃 / 废墟不挂招牌
        const vc = Math.cos(yaw), vs = Math.sin(yaw);
        for (const [key, vx, vy, vz, sw, sh, sry] of vtpl.signs) {
          if (!signs[key]) continue;
          const lx = (vx - vtpl.W / 2) / VOX_PER_TILE, lz = (vz - vtpl.D / 2) / VOX_PER_TILE;
          this._pushBox(signs[key], null, ox + lx * vc - lz * vs, vy / VOX_PER_TILE + 0.5 / VOX_PER_TILE, oz + lx * vs + lz * vc,
            sw / VOX_PER_TILE, sh / VOX_PER_TILE, 0.05, (sry || 0) + yaw, '#ffffff');
        }
        continue;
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
    this._voxEnd();
    this._setLamps(lampTpl, lampList || []);
    if (this.meshes.shore) this._setInstances(this.meshes.shore, shoreM, null, true);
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
    /* 旧方块原型（buildings.js）只剩分区楼房、废墟和旧存档的 4×2 机场；其余建筑都是体素模型（js/voxel/）。
       万一体素模板生成失败，画一个占地大小的灰色方块兜底，不至于隐形 */
    const fn = this.protos[key];
    if (!fn) {
      const fb = footBounds(b.foot && b.foot.length ? b.foot : [[0, 0]]);
      return [{ y: 0.3, w: fb.w - 0.12, h: 0.6, d: fb.h - 0.12, c: '#b8b4ac', win: true }];
    }
    const parts = fn.call(this.protos, level, b.variant, t);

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
  /* ============================================================
   * 体素建筑（js/voxel/）：每种建筑每个时代网格化一次成"模板"（按材质 3~6 个网格），
   * 地图上每座建筑 = 模板的一个 thin instance。矩阵与 _pushBox 同一套旋转（本地 +z = 门脸，b.rot 决定朝向）。
   * 体素坐标：x/z 0..W/D 为占地（8 体素 = 1 格），y = 0 是地面；y = -1 的院子表层顶面高出地面 1/16 格。
   * 覆盖视图、着火、废弃时不走这里，退回方块部件（需要染色）。
   * ============================================================ */
  _initVoxel() {
    this._vox = {};
    this._voxShadowMeshes = [];
    /* 设置"方块建筑"：2 全部 · 1 仅公共建筑（分区楼房用简化方块，大城市更省显卡） */
    this._voxMode = Math.max(1, typeof UI !== 'undefined' && UI.settings && UI.settings.voxel != null ? +UI.settings.voxel : 2);
    if (typeof VoxelKit === 'undefined' || typeof VOXEL_MODELS === 'undefined') return;
    try {
      this._voxMats = VoxelKit.materials(this.scene, 'game');
      this._voxMats.emit.emissiveColor = new BABYLON.Color3(0.35, 0.35, 0.35);
      /* 覆盖视图用"黏土"材质：去掉贴图，只留方块明暗（顶点 AO）× 每栋的数据颜色，像信息视图的白模 */
      const clay = (n, alpha) => {
        const m = new BABYLON.StandardMaterial('vx_clay_' + n, this.scene);
        m.diffuseColor = BABYLON.Color3.White(); m.specularColor = new BABYLON.Color3(0, 0, 0);
        m.emissiveColor = new BABYLON.Color3(0.24, 0.24, 0.24); m.backFaceCulling = false;
        if (alpha) m.alpha = alpha;
        return m;
      };
      const cs = clay('solid'), cg = clay('glass', 0.55);
      this._voxClayMats = { solid: cs, emit: cs, glass: cg, glassLit: cg, water: cg };
      for (const type in VOXEL_MODELS) this._vox[type] = VOXEL_MODELS[type].map(() => null);   // 按需网格化（首次用到该时代时）
    } catch (err) {
      console.warn('[voxel] 体素建筑初始化失败，退回方块部件', err);
      this._vox = {};
    }
  },
  /* 体素模型的占地：市政厅不是工具（开局自带），用 FOOT_HALL */
  _voxFoot(type) {
    if (type === 'hall') return FOOT_HALL;
    const T = TOOLS[type];
    return T && T.footprint ? T.footprint : [[0, 0]];
  },
  _voxBuild(type, era, vi) {
    const fb = footBounds(this._voxFoot(type));
    const W = fb.w * VOX_PER_TILE, D = fb.h * VOX_PER_TILE;
    const E = VOXEL_MODELS[type][era], built = E.build(vi || 0);
    return this._voxTplFrom(built, W, D, type + era + (vi ? 'v' + vi : ''), E);
  },
  /* 模板网格的种类（solid / emit / glass / glassLit / water）记在网格上：换材质（夜景、覆盖视图）与选实例颜色都靠它 */
  _voxTagMeshes(m) {
    const out = [];
    for (const k in m.meshes) {
      const ms = m.meshes[k];
      ms._vxKind = k;
      ms.alwaysSelectAsActiveMesh = true; ms.doNotSyncBoundingInfo = true; ms.isPickable = false;
      ms.setEnabled(false);
      out.push(ms);
    }
    return out;
  },
  _voxTplFrom(built, W, D, name, E) {
    const type = name, era = '';
    const vox = VoxelKit.gameVox(built, W, D, false);          // 主体：不含旗帜/光环/无人机
    const m = VoxelKit.mesh(vox, this._voxMats, this.scene, 'vox_' + name);
    const meshes = this._voxTagMeshes(m);
    this._voxShadowMeshes.push(...m.opaque);
    /* 晚于阴影初始化建出的模板：补登记投影 / 接收 */
    if (this._shadowGen) for (const ms of m.opaque) { this._shadowGen.addShadowCaster(ms, false); ms.receiveShadows = true; }
    /* 动画部件：各自网格化一次，每帧改实例矩阵（不投影，免得阴影图每帧重绘） */
    const anims = [];
    for (const a of built.anims || []) {
      if (a.kind === 'ghost') continue;                       // 预览专用（客机、火箭、风车叶片：游戏里由各自系统绘制）
      const am = VoxelKit.mesh(a.vox, this._voxMats, this.scene, 'voxa_' + type + era + '_' + a.kind);
      const ms = this._voxTagMeshes(am);
      anims.push({
        kind: a.kind, pivot: a.pivot, meshes: ms, glassLit: am.meshes.glassLit || null, buf: null, cap: 0, cb: null, cl: null,
        speed: a.speed, bob: a.bob,                               // 可选：转速（弧度/秒）、上下浮动幅度（体素）
        /* 无人机：绕飞半径收进占地内，高度在楼顶之上 */
        radius: Math.min(a.radius || 0, Math.min(W, D) / 2 - 1.5),
        y: a.kind === 'orbit' ? Math.max(a.pivot[1], vox.top + 2) : a.pivot[1],
      });
    }
    const tpl = { meshes, glassLit: m.meshes.glassLit || null, W, D, mats: [], inst: [], cb: [], cl: [], anims, signs: (E && E.signs) || [] };
    this._voxApplyMats(tpl);
    return tpl;
  },
  setVoxMode(m) {
    m = Math.max(1, +m || 1); if (m === this._voxMode) return;
    this._voxMode = m;
    if (this._city) this.syncCity();
  },
  /* 这座建筑用哪个体素模板（公共建筑和市政厅按城市时代，其余按建筑等级）；没有模型返回 null */
  _voxKey(b) {
    if (!this._voxMode || (this._voxMode === 1 && b.zone)) return null;
    const set = this._vox && this._vox[b.type];
    if (!set) return null;
    /* 占地格数要和模型一致（1×1 建筑没有 foot；旧存档的 4×2 机场不用 8×6 模型，保留旧外观） */
    if ((b.foot ? b.foot.length : 1) !== this._voxFoot(b.type).length) return null;
    const era = ERA_TYPES.has(b.type) || b.type === 'hall' ? cityEra(this._city.level) : (b.level || 1) - 1;
    const e = Math.min(VOXEL_MODELS[b.type].length - 1, Math.max(0, era));
    /* 分区楼房每级有多个变体，按 b.variant 选；模板数组下标：变体 0 = 等级 / 时代序号，其余 = 32 + 等级 × 8 + 变体 */
    const nv = VOXEL_MODELS[b.type][e].variants || 1, vi = (b.variant || 0) % nv;
    const k = vi ? 32 + e * 8 + vi : e;
    if (!set[k]) {
      try { set[k] = this._voxBuild(b.type, e, vi); }
      catch (err) { console.warn('[voxel] 模板生成失败，退回方块部件', b.type, e, vi, err); delete this._vox[b.type]; return null; }
    }
    return set[k];
  },
  _voxRuin(b) {
    if (!this._voxMode || (this._voxMode === 1 && b.zone) || typeof ruinVox === 'undefined' || !this._vox) return null;
    const fb = footBounds(b.foot && b.foot.length ? b.foot : [[0, 0]]), vi = (b.variant || 0) % 4, key = fb.w + 'x' + fb.h + 'v' + vi;
    const set = this._vox.ruin || (this._vox.ruin = []), idx = this._ruinIdx || (this._ruinIdx = {});
    if (idx[key] === undefined) {
      try {
        const W = fb.w * VOX_PER_TILE, D = fb.h * VOX_PER_TILE;
        idx[key] = set.length; set.push(this._voxTplFrom(ruinVox(W, D, vi), W, D, 'ruin' + key, null));
      } catch (err) { console.warn('[voxel] 废墟模板生成失败，退回方块废墟', err); idx[key] = -1; }
    }
    return idx[key] >= 0 ? set[idx[key]] : null;
  },
  /* 材质：覆盖视图 → 黏土；否则正常贴图，入夜亮窗玻璃换夜间材质 */
  _voxApplyMats(tpl) {
    if (!this._voxMats) return;
    const clay = !!this._overlay && this._voxClayMats, night = this._winNight;
    const pick = ms => { const k = ms._vxKind; return clay ? clay[k] || clay.solid : (k === 'glassLit' && night ? this._voxMats.glassNight : this._voxMats[k]); };
    for (const ms of tpl.meshes) ms.material = pick(ms);
    for (const A of tpl.anims) for (const ms of A.meshes) ms.material = pick(ms);
  },
  _voxBegin() { for (const type in this._vox) for (const tpl of this._vox[type]) if (tpl) { tpl.mats = []; tpl.inst = []; tpl.cb = []; tpl.cl = []; } },
  _voxPush(tpl, ox, oz, yaw, ty, cb, cl) {
    const S = 1 / VOX_PER_TILE, c = Math.cos(yaw), s = Math.sin(yaw);
    cb = cb || VX_WHITE; cl = cl || cb;
    tpl.cb.push(cb[0], cb[1], cb[2], 1); tpl.cl.push(cl[0], cl[1], cl[2], 1);
    if (ty == null) ty = 0.5 * S;                              // 建筑：y=-1 院子层露出地面半格体素；树没有院子，传 0 贴地
    /* 体素 (vx,vy,vz) → 本地 ((vx - W/2)·S, (vy + 0.5)·S, (vz - D/2)·S) → 旋转 → 平移到占地中心 */
    const lx = -tpl.W / 2 * S, lz = -tpl.D / 2 * S;
    tpl.inst.push([ox, oz, yaw, (ox * 1.7 + oz * 2.3) % (Math.PI * 2)]);   // 动画用：位置、朝向、相位（各座错开）
    tpl.mats.push(
      c * S, 0, s * S, 0,
      0, S, 0, 0,
      -s * S, 0, c * S, 0,
      ox + lx * c - lz * s, ty, oz + lx * s + lz * c, 1
    );
  },
  _voxEnd() {
    for (const type in this._vox) for (const tpl of this._vox[type]) {
      if (!tpl) continue;
      const n = tpl.mats.length / 16;
      const buf = n ? new Float32Array(tpl.mats) : null;
      const cb = n ? new Float32Array(tpl.cb) : null, cl = n ? new Float32Array(tpl.cl) : null;
      for (const ms of tpl.meshes) {
        if (n) {
          ms.thinInstanceSetBuffer('matrix', buf, 16, true);
          ms.thinInstanceSetBuffer('color', VX_LIGHT.has(ms._vxKind) ? cl : cb, 4, true);
          ms.thinInstanceCount = n;
        }
        ms.setEnabled(n > 0);
      }
      for (const A of tpl.anims) {
        if (n > A.cap) {
          A.cap = Math.max(n, A.cap * 2, 4);
          A.buf = new Float32Array(A.cap * 16); A.cb = new Float32Array(A.cap * 4); A.cl = new Float32Array(A.cap * 4);
          for (const ms of A.meshes) { ms.thinInstanceSetBuffer('matrix', A.buf, 16, false); ms.thinInstanceSetBuffer('color', VX_LIGHT.has(ms._vxKind) ? A.cl : A.cb, 4, false); }
        }
        if (n) { A.cb.set(cb); A.cl.set(cl); }
        for (const ms of A.meshes) { ms.thinInstanceCount = n; ms.setEnabled(n > 0); if (n) ms.thinInstanceBufferUpdated('color'); }
      }
      this._voxApplyMats(tpl);
    }
    this.updateVoxAnims(0);
  },
  /* 每帧：旗帜摆动 / 转动部件（光环、旋翼、雷达、警示灯）/ 无人机绕飞。
     动画部件体素 p → 本地 q = R(θ)(p + pre) + T（体素单位），再套建筑自身的朝向与位置：
     世界 = R(yaw + θ)·S·p + R(yaw)·S·(R(θ)·pre + T − C) + (ox, S/2, oz)，C = 占地中心 (W/2, 0, D/2) */
  updateVoxAnims(dt) {
    if (!this._vox || typeof VOX_PER_TILE === 'undefined') return;   // js/voxel/ 没加载（离线兜底 / Node 冒烟测试）
    const t = (this._voxClock = (this._voxClock || 0) + dt), S = 1 / VOX_PER_TILE;
    for (const type in this._vox) for (const tpl of this._vox[type]) {
      if (!tpl || !tpl.anims.length || !tpl.inst.length) continue;
      const Cx = tpl.W / 2, Cz = tpl.D / 2;
      for (const A of tpl.anims) {
        const M = A.buf, [px, py, pz] = A.pivot;
        let o = 0;
        for (const [ox, oz, yaw, ph] of tpl.inst) {
          let th, prx, prz, Tx, Ty, Tz;
          if (A.kind === 'flag') {
            th = Math.sin(t * 2.3 + ph) * 0.22 + Math.sin(t * 5.3 + ph * 1.7) * 0.05;
            prx = -px; prz = -pz; Tx = px; Ty = 0; Tz = pz;
          } else if (A.kind === 'spin') {
            th = t * (A.speed ?? 0.22) + ph;
            prx = -0.5; prz = -0.5; Tx = px; Ty = py + Math.sin(t * 0.9 + ph) * (A.bob ?? 0.35); Tz = pz;
          } else {
            const a = t * (A.speed ?? 0.32) + ph;
            th = -a;
            prx = -0.5; prz = -0.5; Tx = px + Math.cos(a) * A.radius; Ty = A.y + Math.sin(t * 1.4 + ph) * 0.6; Tz = pz + Math.sin(a) * A.radius;
          }
          const ct = Math.cos(th), st = Math.sin(th);
          const vx = ct * prx - st * prz + Tx - Cx, vy = Ty, vz = st * prx + ct * prz + Tz - Cz;
          const cy = Math.cos(yaw), sy = Math.sin(yaw), c = Math.cos(yaw + th), s = Math.sin(yaw + th);
          M[o] = c * S; M[o + 1] = 0; M[o + 2] = s * S; M[o + 3] = 0;
          M[o + 4] = 0; M[o + 5] = S; M[o + 6] = 0; M[o + 7] = 0;
          M[o + 8] = -s * S; M[o + 9] = 0; M[o + 10] = c * S; M[o + 11] = 0;
          M[o + 12] = ox + S * (cy * vx - sy * vz); M[o + 13] = S / 2 + S * vy; M[o + 14] = oz + S * (sy * vx + cy * vz); M[o + 15] = 1;
          o += 16;
        }
        for (const ms of A.meshes) ms.thinInstanceBufferUpdated('matrix');
      }
    }
  },
  /* 入夜：灯笼/灯带加亮，约六成玻璃窗换成暖色亮窗 */
  _voxNight(on) {
    if (!this._voxMats) return;
    const e = on ? 1.4 : 0.35;
    this._voxMats.emit.emissiveColor = new BABYLON.Color3(e, e, e);
    this._winNight = on;
    for (const type in this._vox) for (const tpl of this._vox[type]) if (tpl) this._voxApplyMats(tpl);
  },

  /* 图鉴缩略图：有体素模型的建筑画体素（按当前时代），否则返回 false 由图鉴画方块部件 */
  voxThumb(canvas, toolId) {
    if (typeof VoxelKit === 'undefined' || typeof VOXEL_MODELS === 'undefined') return false;
    /* 分区工具画成熟形态（L2）的楼房，其他建筑按当前城市时代 */
    const T = TOOLS[toolId], zt = T && T.shape === 'zone' ? ['', 'house', 'shop', 'factory'][T.zone] : null;
    const type = zt || toolId;
    if (!VOXEL_MODELS[type]) return false;
    try {
      const fb = footBounds(this._voxFoot(type));
      const set = VOXEL_MODELS[type];
      const era = Math.min(set.length - 1, zt ? 1 : cityEra(this._city ? this._city.level : 1));
      const cache = this._voxThumbCache || (this._voxThumbCache = {});
      const k = type + ':' + era;
      const vox = cache[k] || (cache[k] = VoxelKit.gameVox(set[era].build(0), fb.w * VOX_PER_TILE, fb.h * VOX_PER_TILE));
      VoxelKit.thumb(canvas, vox);
      return true;
    } catch (err) {
      console.warn('[voxel] 缩略图失败，改画方块部件', err);
      return false;
    }
  },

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
  syncCars(cars) { this._syncCarsVox(cars); },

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
   * 飞机同步（每帧）：PLANE_PARTS 个方块拼一架客机，按机头朝向 hx/hz 与俯仰 pitch 摆放。
   * 行主序（Babylon v*M）：第 0/1/2 行 = 机体前/上/侧轴 × 尺寸，第 3 行 = 位置；侧轴 = 前 × 上，保证行列式为正
   * ============================================================ */
  syncPlanes(planes) {
    const mesh = this.meshes.cubePlane;
    const mats = this._planeMat, cols = this._planeCol;
    const NP = PLANE_PARTS.length;
    let n = 0;
    for (const p of planes) {
      if (n >= AVIATION.maxPlanes) break;
      const X = p.x - MAP_W / 2, Z = p.y - MAP_H / 2, Y = p.alt;
      const cp = Math.cos(p.pitch || 0), sp = Math.sin(p.pitch || 0);
      const fx = p.hx * cp, fy = sp, fz = p.hz * cp;            // 前
      const ux = -p.hx * sp, uy = cp, uz = -p.hz * sp;          // 上
      const sx = fy * uz - fz * uy, sy = fz * ux - fx * uz, sz = fx * uy - fy * ux;   // 侧 = 前 × 上
      const livery = _COLORS(p.color);
      for (let k = 0; k < NP; k++) {
        const [bx, by, bz, L, H, W, ck] = PLANE_PARTS[k];
        const o = (n * NP + k) * 16;
        mats[o] = fx * L; mats[o + 1] = fy * L; mats[o + 2] = fz * L; mats[o + 3] = 0;
        mats[o + 4] = ux * H; mats[o + 5] = uy * H; mats[o + 6] = uz * H; mats[o + 7] = 0;
        mats[o + 8] = sx * W; mats[o + 9] = sy * W; mats[o + 10] = sz * W; mats[o + 11] = 0;
        mats[o + 12] = X + fx * bx + ux * by + sx * bz;
        mats[o + 13] = Y + fy * bx + uy * by + sy * bz;
        mats[o + 14] = Z + fz * bx + uz * by + sz * bz;
        mats[o + 15] = 1;
        const col = ck === 'L' ? livery : _COLORS(ck);
        const co = (n * NP + k) * 4;
        cols[co] = col[0]; cols[co + 1] = col[1]; cols[co + 2] = col[2]; cols[co + 3] = 1;
      }
      n++;
    }
    mesh.thinInstanceCount = n * NP;
    if (n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  },

  /* 市民小人同步（程序化体素：腿/身/头 + 行走起伏） */
  syncCitizens(citizens) { this._syncCitizensMC(citizens); },

  /* 方块人形：腿 / 身体 / 双臂 / 头 / 头发 7 个方盒；走路时手脚绕肩、髋前后摆（左臂与右腿同相） */
  _syncCitizensMC(citizens) {
    if (typeof CZ_PARTS === 'undefined') return;
    const mesh = this.meshes.cubeCitizen, mats = this._czMat, cols = this._czCol, p = CZ_PX, NP = CZ_PARTS.length;
    let n = 0;
    for (const cz of citizens) {
      if (n >= this._czMax) break;
      if (cz._m === undefined) cz._m = (Math.random() * 1e9) >>> 0;
      const t = cz.tile && this._city.tile(cz.tile.x, cz.tile.y);
      const len = Math.hypot(cz.dx || 0, cz.dy || 0) || 1, fx = (cz.dx || 0) / len, fz = (cz.dx || cz.dy) ? (cz.dy || 0) / len : 1;
      const rx = fz, rz = -fx;
      const swing = Math.sin(cz.phase * 6) * 0.6, bob = Math.abs(Math.cos(cz.phase * 6)) * 0.004;
      const X = cz.x - MAP_W / 2, Y = (t && t.bridge ? 0.25 : 0.1) + bob, Z = cz.y - MAP_H / 2;
      const col = czColors(cz._m);
      for (let k = 0; k < NP; k++) {
        const [name, w, h, d, [px, py, pz], sw] = CZ_PARTS[k];
        const a = swing * sw, ca = Math.cos(a), sa = Math.sin(a);
        /* 局部轴：x → R，y → U·cos a + F·sin a，z → −U·sin a + F·cos a；方盒中心 = 关节 + 旋转后的 (0, −h/2, 0) */
        const cx = px, cy = py - h / 2 * ca, cZ = pz - h / 2 * sa;
        const o = (n * NP + k) * 16;
        mats[o] = rx * w * p; mats[o + 1] = 0; mats[o + 2] = rz * w * p; mats[o + 3] = 0;
        mats[o + 4] = fx * sa * h * p; mats[o + 5] = ca * h * p; mats[o + 6] = fz * sa * h * p; mats[o + 7] = 0;
        mats[o + 8] = fx * ca * d * p; mats[o + 9] = -sa * d * p; mats[o + 10] = fz * ca * d * p; mats[o + 11] = 0;
        mats[o + 12] = X + (rx * cx + fx * cZ) * p; mats[o + 13] = Y + cy * p; mats[o + 14] = Z + (rz * cx + fz * cZ) * p; mats[o + 15] = 1;
        const c = _COLORS(col[name]), co = (n * NP + k) * 4;
        cols[co] = c[0]; cols[co + 1] = c[1]; cols[co + 2] = c[2]; cols[co + 3] = 1;
      }
      n++;
    }
    mesh.thinInstanceCount = n * NP;
    if (n > 0) { mesh.thinInstanceBufferUpdated('matrix'); mesh.thinInstanceBufferUpdated('color'); }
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
  /* 镜头在地面上的两个方向（ArcRotateCamera：机位 = 目标 + r·(cos α·sin β, cos β, sin α·sin β)）：
     前 = 机位指向目标的水平方向 (−cos α, −sin α)，在屏幕上朝正上；右 = (−sin α, cos α)，在屏幕上朝正右 */
  camAxes() {
    const a = this.camera.alpha;
    return { rx: -Math.sin(a), rz: Math.cos(a), fx: -Math.cos(a), fz: -Math.sin(a) };
  },
  /* 左键 / 中键拖动平移："抓住地面"——鼠标下的那块地跟着鼠标走 */
  camPanDrag(dx, dy) {
    const k = this.camera.radius * 0.0016, A = this.camAxes();
    const t = this.camera.target;
    t.x += (-dx * A.rx + dy * A.fx) * k;
    t.z += (-dx * A.rz + dy * A.fz) * k;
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
    /* 夜间亮度（设置：0 暗 / 1 标准 / 2 亮）：天黑后抬高环境光、偏冷的月光色，建筑轮廓看得清；天空仍是夜色 */
    const lift = [0, 1, 1.7][typeof UI !== 'undefined' && UI.settings && UI.settings.night != null ? +UI.settings.night : 1] || 0;
    const nf = clamp((0.12 - e) / 0.26, 0, 1) * lift;
    if (nf > 0) hemiC = _mixHex(hemiC, '#8a9ac8', Math.min(1, nf * 0.45));
    this.hemi.diffuse = BABYLON.Color3.FromHexString(hemiC);
    this.hemi.intensity = (a.hemiI + (b.hemiI - a.hemiI) * f + nf * 0.3) * (1 - wm.gray * 0.3);
    if (nf > 0) this.sun.intensity += nf * 0.08;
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
      this._voxNight(wantNight);
    }
  },
  _roadEmissive(on) {
    for (const k in this.meshes.roads) {
      this.meshes.roads[k].material.emissiveColor = on ? new BABYLON.Color3(0.09, 0.10, 0.15) : new BABYLON.Color3(0, 0, 0);
    }
    if (this._waterMat) this._waterMat.emissiveColor = on ? BABYLON.Color3.FromHexString('#123a5f') : BABYLON.Color3.FromHexString('#1a4a78');
  },
};
