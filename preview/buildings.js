/* ============================================================
 * 方块建筑预览 —— 公共建筑（学校 / 医院 / 警察局 / 消防局 / 公园 / 广场 / 市政厅）× 四个时代，
 *              设施与远航（火电厂 / 风电塔 / 水厂 / 太阳能 / 观光塔 / 穿梭站 / 机场）各一个模型，
 *              分区楼房（住宅 / 商业 / 工业）L1–L4 × 4 个变体（Babylon.js，与游戏同一引擎、同一坐标系）
 * 模型、纹理、网格化与游戏共用 js/voxel/；招牌贴图、动画参数与 world.js 一致
 * ============================================================ */
(() => {
  const $ = id => document.getElementById(id);
  const C3 = BABYLON.Color3, V3 = BABYLON.Vector3;
  const hex = h => C3.FromHexString(h);
  const canvas = $('cv');
  const engine = new BABYLON.Engine(canvas, true, { stencil: true, antialias: true, powerPreference: 'high-performance', doNotHandleContextLost: true });
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.93, 0.93, 0.95, 1);
  scene.skipPointerMovePicking = true;
  const NO_CLIP = -1e5;
  const NO_CLIP_PLANE = new BABYLON.Plane(0, 1, 0, NO_CLIP);
  scene.clipPlane = new BABYLON.Plane(0, 1, 0, NO_CLIP);    // 始终非空，着色器宏稳定；逐网格改
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL ?? BABYLON.ImageProcessingConfiguration.TONEMAPPING_STANDARD;
  ip.exposure = 1.08; ip.contrast = 1.1;

  /* ---------- 背景：白天 / 夜晚两层渐变交叉淡入 ---------- */
  function gradLayer(name, stops) {
    const dt = new BABYLON.DynamicTexture(name, { width: 1024, height: 1024 }, scene, false);
    const g = dt.getContext(), gr = g.createRadialGradient(512, 420, 0, 512, 420, 780);
    for (const [o, c] of stops) gr.addColorStop(o, c);
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 1024); dt.update();
    const L = new BABYLON.Layer(name, null, scene, true); L.texture = dt;
    return L;
  }
  gradLayer('bgDay', [[0, '#ffffff'], [0.45, '#f3f3f6'], [1, '#dfe0e6']]);
  const bgNight = gradLayer('bgNight', [[0, '#202a3e'], [0.5, '#0e121c'], [1, '#04050a']]);
  bgNight.color = new BABYLON.Color4(1, 1, 1, 0);

  /* ---------- 灯光 ---------- */
  const hemi = new BABYLON.HemisphericLight('hemi', new V3(0.1, 1, 0.25), scene);
  hemi.intensity = 0.92; hemi.diffuse = hex('#ffffff'); hemi.groundColor = hex('#b4aca2'); hemi.specular = C3.Black();
  const key = new BABYLON.DirectionalLight('key', new V3(-0.55, -1, -0.3).normalize(), scene);
  key.intensity = 1.3; key.diffuse = hex('#fff2e0'); key.specular = new C3(0.5, 0.5, 0.5);
  key.position = key.direction.scale(-180);
  key.autoCalcShadowZBounds = true;
  const fill = new BABYLON.DirectionalLight('fill', new V3(0.7, -0.35, 0.6).normalize(), scene);
  fill.intensity = 0.22; fill.diffuse = hex('#d6e2ff'); fill.specular = C3.Black();
  const sg = new BABYLON.ShadowGenerator(4096, key);
  sg.usePercentageCloserFiltering = true;
  sg.filteringQuality = BABYLON.ShadowGenerator.QUALITY_HIGH;
  sg.bias = 0.0006; sg.normalBias = 0.012; sg.darkness = 0.18;
  const glow = new BABYLON.GlowLayer('glow', scene, { mainTextureFixedSize: 1024, blurKernelSize: 48 });
  glow.intensity = 0.25;

  /* ---------- 相机 ---------- */
  const camera = new BABYLON.ArcRotateCamera('cam', 1.05, 1.13, 95, new V3(0, 6, 0), scene);
  camera.fov = 0.46; camera.minZ = 1; camera.maxZ = 2000;
  camera.lowerBetaLimit = 0.18; camera.upperBetaLimit = 1.5;
  camera.lowerRadiusLimit = 22; camera.upperRadiusLimit = 320;
  camera.wheelDeltaPercentage = 0.012; camera.panningSensibility = 0;
  camera.attachControl(canvas, true);
  const setSpin = on => {
    camera.useAutoRotationBehavior = on;
    if (on) { const b = camera.autoRotationBehavior; b.idleRotationSpeed = 0.14; b.idleRotationWaitTime = 2500; b.idleRotationSpinupTime = 1600; b.zoomStopsAnimation = false; }
  };
  setSpin(true);

  /* ---------- 公用：接触阴影、扫描光面、材质 ---------- */
  function radialDT(name, stops) {
    const dt = new BABYLON.DynamicTexture(name, { width: 256, height: 256 }, scene, false);
    const g = dt.getContext(), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [o, c] of stops) gr.addColorStop(o, c);
    g.clearRect(0, 0, 256, 256); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); dt.update(); dt.hasAlpha = true;
    return dt;
  }
  const contactTex = radialDT('contact', [[0, 'rgba(0,0,0,0.5)'], [0.5, 'rgba(0,0,0,0.24)'], [1, 'rgba(0,0,0,0)']]);
  const contactMat = new BABYLON.StandardMaterial('contactMat', scene);
  contactMat.diffuseColor = C3.Black(); contactMat.specularColor = C3.Black(); contactMat.disableLighting = true;
  contactMat.opacityTexture = contactTex; contactMat.alpha = 0.6;
  const scan = BABYLON.MeshBuilder.CreateGround('scan', { width: 1, height: 1 }, scene);
  const scanMat = new BABYLON.StandardMaterial('scanMat', scene);
  scanMat.disableLighting = true; scanMat.emissiveColor = C3.White(); scanMat.alpha = 0; scanMat.backFaceCulling = false;
  scanMat.alphaMode = BABYLON.Engine.ALPHA_ADD;
  scan.material = scanMat; scan.isPickable = false; scan.setEnabled(false);
  scan.onBeforeRenderObservable.add(() => { scene.clipPlane = NO_CLIP_PLANE; });
  glow.addExcludedMesh(scan);
  const mats = VoxelKit.materials(scene, 'pv');          // 所有模型共用一套材质（裁剪面逐网格设置）

  /* ---------- 招牌贴图（与 world.js 的招牌定义一致：名称、文字、底色、字色、字号） ---------- */
  const SIGN_DEFS = {
    schoolName: [['学校'], '#e8d3a0', '#4a3520', 118], schoolName1: [['学校'], '#f2efe6', '#8e3f34', 118],
    schoolName2: [['学校'], '#2f5fa8', '#ffffff', 118], schoolName3: [['未来学院'], '#0b1a2a', '#4fc4ff', 64],
    clinicName: [['卫生所'], '#e8d3a0', '#8e3f34', 80], hospName: [['医院'], '#8e3f34', '#ffffff', 118],
    hospER: [['急诊 入口'], '#22262b', '#ffffff', 50], hospPharm: [['药房 窗口内'], '#22262b', '#ffffff', 42],
    hospName2: [['医院'], '#c43a3a', '#ffffff', 118], hospName3: [['医疗中心'], '#0b1a2a', '#4fff8f', 60],
    policeName0: [['治安'], '#e8d3a0', '#2f3f5f', 118], policeName1: [['警察'], '#f2efe6', '#2f5fa8', 118],
    policeName2: [['公安'], '#2f5fa8', '#ffffff', 118], policeName3: [['安全中心'], '#0b1a2a', '#4f8fff', 60],
    fireName0: [['救火'], '#e8d3a0', '#8e3f34', 118], fireName1: [['消防'], '#f2efe6', '#c43a3a', 118],
    fireName2: [['消防站'], '#c43a3a', '#ffffff', 80], fireName3: [['应急中心'], '#0b1a2a', '#ff9a30', 60],
    hallName: [['市政厅'], '#e8e0cc', '#8e3f34', 76], hallName3: [['市政中心'], '#0b1a2a', '#ffcf5e', 60],
    airportName: [['国际机场'], '#0b1a2a', '#7fd4ff', 60],
  };
  const signMat = {};
  function getSignMat(k) {
    if (signMat[k]) return signMat[k];
    const [lines, bg, fg, fontSize] = SIGN_DEFS[k] || [[k], '#333333', '#ffffff', 60];
    const dt = new BABYLON.DynamicTexture('sign_' + k, { width: 256, height: 256 }, scene, true);
    const g = dt.getContext();
    g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((ln, i) => {
      g.font = `bold ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      g.fillText(ln, 128, 256 * ((i + 0.5) / lines.length));
    });
    dt.update(false);
    const m = new BABYLON.StandardMaterial('signMat_' + k, scene);
    m.diffuseTexture = dt; m.emissiveTexture = dt; m.emissiveColor = new C3(0.5, 0.5, 0.5); m.specularColor = C3.Black();
    return (signMat[k] = m);
  }

  /* ---------- 建筑与时代 ---------- */
  const ERA_LV = ['Lv1–2 · 荒野营地 / 成长村庄', 'Lv3 · 繁华小镇', 'Lv4–5 · 现代都市 / 国际大都会', 'Lv6–7 · 航空时代 / 星际时代'];
  const BUILDINGS = [
    { key: 'school', name: '学校', W: 24, eras: SCHOOL_ERAS },
    { key: 'hospital', name: '医院', W: 24, eras: HOSPITAL_ERAS },
    { key: 'police', name: '警察局', W: 16, eras: POLICE_ERAS },
    { key: 'fire', name: '消防局', W: 16, eras: FIRE_ERAS },
    { key: 'park', name: '公园', W: 32, eras: PARK_ERAS },
    { key: 'plaza', name: '广场', W: 24, eras: PLAZA_ERAS },
    { key: 'hall', name: '市政厅', W: 24, eras: HALL_ERAS },
    { key: 'power_coal', name: '火电厂', W: 8, eras: POWER_COAL_MODELS },
    { key: 'power_wind', name: '风电塔', W: 8, eras: POWER_WIND_MODELS },
    { key: 'water_plant', name: '水厂', W: 8, eras: WATER_PLANT_MODELS },
    { key: 'solar', name: '太阳能', W: 8, eras: SOLAR_MODELS },
    { key: 'landmark', name: '观光塔', W: 16, eras: LANDMARK_MODELS },
    { key: 'spaceport', name: '穿梭站', W: 24, eras: SPACEPORT_MODELS },
    { key: 'airport', name: '机场', W: 64, D: 48, roadSide: 'nz', eras: AIRPORT_MODELS },
    { key: 'house', name: '住宅', W: 8, eras: ZONE_MODELS.house, levels: true },
    { key: 'shop', name: '商业', W: 8, eras: ZONE_MODELS.shop, levels: true },
    { key: 'factory', name: '工业', W: 8, eras: ZONE_MODELS.factory, levels: true },
    { key: 'tree', name: '树木', W: 8, eras: TREE_MODELS, levels: true, seasons: true },
    { key: 'street', name: '街道', W: 24, D: 16, flat: true, eras: STREET_MODELS },
  ];
  for (const Bd of BUILDINGS) { Bd.D = Bd.D || Bd.W; Bd.multi = Bd.eras.length > 1; }
  const MAT_NAMES = {
    mud: '夯土墙', hay: '茅草', oak_log: '橡木原木', log_x: '橡木梁', log_z: '橡木梁', spruce_planks: '云杉木板', oak_planks: '橡木板', cobble: '圆石', oak_fence: '木栅栏', spruce_fence: '云杉栅栏', leaves: '树叶',
    bricks: '红砖', stone_bricks: '石砖', slate: '深板岩瓦', copper: '氧化铜', glass_framed: '白框玻璃', hedge: '绿篱',
    white_concrete: '白色混凝土', glass_curtain: '幕墙玻璃', light_gray_concrete: '浅灰混凝土', gray_concrete: '灰色混凝土', blue_concrete: '蓝色混凝土', wood_clad: '木饰面', solar: '太阳能板', paving: '铺装砖', birch_planks: '白桦木板',
    quartz: '石英', glass_blue: '蓝玻璃', quartz_pillar: '石英柱', cyan_light: '青色灯带', glass_clear: '玻璃', pad: '停机坪', pad_mark: '停机坪标线', pad_h: '停机坪标志', leaves_bright: '嫩叶', birch_log: '白桦原木',
    court: '球场', wheat: '小麦', farmland: '耕地', chalkboard: '黑板', iron: '铁块', dark_iron: '深色铁', gold: '金块', bookshelf: '书架', lantern: '灯笼', sea_lantern: '海晶灯',
    white_plaster: '白灰墙', roof_red: '红瓦', red_concrete: '红色混凝土', glass_green: '绿玻璃', green_light: '绿色灯带', blue_light: '蓝灯', orange_light: '橙色灯带',
    tire: '轮胎', garage_door: '卷帘门', garage_door_red: '红色车库门', wool_white: '白羊毛', wool_blue: '蓝羊毛', wool_red: '红羊毛', barrel: '木桶', herb: '草药',
    hazard: '警示条', cross_panel: '红十字板', dark_glass: '深色玻璃', glass_door: '玻璃门', stone: '石头', water: '水',
    coal: '煤块', asphalt: '沥青', asphalt_dark: '深色沥青', yellow_concrete: '黄色混凝土', sand: '沙子', cherry_leaves: '樱花', reed: '芦苇', lily_pad: '睡莲', wool_yellow: '黄羊毛', yellow_concrete: '黄色混凝土', wool_orange: '橙羊毛', clock_pz_bl: '钟面',
  };
  const meshPlane = new Map();       // 网格 → 所属模型的裁剪面（阴影图 / 辉光层逐网格渲染时也要用）
  function buildModel(Bd, e, vi) {
    const E = Bd.eras[e], W = Bd.W, D = Bd.D, OX = -W / 2, OZ = Bd.flat ? -D / 2 : Bd.roadSide === 'nz' ? -(D - 5) / 2 : -(D + 5) / 2;
    const built = E.build(vi || 0);
    const root = new BABYLON.TransformNode(Bd.key + '_' + E.key + '_' + (vi || 0), scene);
    const body = VoxelKit.mesh(built.v, mats, scene, 'body_' + Bd.key + e + '_' + (vi || 0));
    body.node.parent = root; body.node.position.set(OX, 0, OZ);
    const M = { Bd, E, e, vi: vi || 0, root, body, plane: new BABYLON.Plane(0, 1, 0, NO_CLIP), anims: [], glassLit: [], topY: 0, count: 0 };
    if (body.meshes.glassLit) M.glassLit.push(body.meshes.glassLit);
    const tally = {};
    for (const c of built.v.m.values()) {
      if (c.y < 0) continue;
      M.count++; M.topY = Math.max(M.topY, c.y + 1);
      const k = c.b.startsWith('clock_') ? 'bricks' : c.b; tally[k] = (tally[k] || 0) + 1;
    }
    const opaque = [...body.opaque];
    for (const a of built.anims) {
      const m = VoxelKit.mesh(a.vox, mats, scene, 'anim_' + Bd.key + e + '_' + a.kind);
      if (m.meshes.glassLit) M.glassLit.push(m.meshes.glassLit);
      const holder = new BABYLON.TransformNode('holder_' + a.kind, scene); holder.parent = root;
      if (a.kind === 'flag') { holder.position.set(a.pivot[0] + OX, 0, a.pivot[2] + OZ); m.node.position.set(-a.pivot[0], 0, -a.pivot[2]); }
      else if (a.kind === 'ghost' && !a.wheel) { holder.position.set(OX, 0, OZ); }   // 预览专用部件（客机、火箭）：模型坐标，静止
      else { holder.position.set(a.pivot[0] + OX, a.pivot[1], a.pivot[2] + OZ); m.node.position.set(-0.5, a.wheel ? -0.5 : 0, -0.5); }
      m.node.parent = holder;
      opaque.push(...m.opaque);
      /* 与游戏一致：无人机绕飞半径收进占地内、高度在楼顶之上 */
      const radius = Math.min(a.radius || 0, W / 2 - 1.5);
      const y = a.kind === 'orbit' ? Math.max(a.pivot[1], M.topY + 2) : a.pivot[1];
      M.anims.push({ ...a, holder, radius, y, OX, OZ });
    }
    for (const A of M.anims) if (A.kind !== 'flag') for (const c of A.vox.m.values()) M.topY = Math.max(M.topY, Math.ceil(A.y) + c.y + 1);
    /* 其他体素比例的部件（街景里的路灯 / 车辆 / 市民）：按 scale 缩放后摆进来，锚点对齐 (x, y, z)，朝向 (fx, fz) */
    const tintCache = {};
    for (const ex of built.extras || []) {
      let mm = mats;
      if (ex.tint) {
        if (!tintCache[ex.tint]) { const t = mats.solid.clone('tint_' + ex.tint); t.diffuseColor = BABYLON.Color3.FromHexString(ex.tint); tintCache[ex.tint] = Object.assign({}, mats, { solid: t }); }
        mm = tintCache[ex.tint];
      }
      const m = VoxelKit.mesh(ex.vox, mm, scene, 'extra_' + Bd.key + e);
      const k = ex.scale * VOX_PER_TILE, th = Math.atan2(ex.fx, ex.fz), c = Math.cos(th), s = Math.sin(th);
      m.node.parent = root; m.node.scaling.set(k, k, k); m.node.rotation.y = th;
      m.node.position.set(ex.x + OX - (ex.ax * c + ex.az * s) * k, ex.y, ex.z + OZ - (-ex.ax * s + ex.az * c) * k);
      opaque.push(...m.opaque);
      let ty = 0; for (const c of ex.vox.m.values()) ty = Math.max(ty, c.y + 1);
      M.topY = Math.max(M.topY, Math.ceil(ex.y + ty * k));
    }
    /* 招牌：体素坐标，正面朝 +z（同游戏的方盒 + 贴图） */
    for (const [k, vx, vy, vz, sw, sh, sry] of E.signs || []) {
      const s = BABYLON.MeshBuilder.CreateBox('sign_' + k + '_' + Bd.key + e, { width: 1, height: 1, depth: 0.04 }, scene);
      s.material = getSignMat(k); s.parent = root; s.isPickable = false;
      s.position.set(vx + OX, vy, vz + OZ); s.scaling.set(sw, sh, 0.4); s.rotation.y = sry || 0;
    }
    const contact = BABYLON.MeshBuilder.CreateGround('contact_' + Bd.key + e, { width: W + 30, height: D + 34 }, scene);
    contact.material = contactMat; contact.parent = root; contact.position.y = -6.5; contact.isPickable = false;
    glow.addExcludedMesh(contact);
    for (const m of root.getChildMeshes(false)) {
      meshPlane.set(m, M.plane);
      m.onBeforeRenderObservable.add(() => { scene.clipPlane = M.plane; });
    }
    for (const m of opaque) sg.addShadowCaster(m, false);
    if (nightT > 0.5) for (const g of M.glassLit) g.material = mats.glassNight;
    M.mains = Object.entries(tally).filter(([k]) => k !== 'grass' && k !== 'path').sort((a, b) => b[1] - a[1]).slice(0, 5);
    root.setEnabled(false);
    return M;
  }
  const cache = {};
  let curV = 0;                                             // 分区楼房的变体（0–3）
  const vOf = (b, e) => { const E = BUILDINGS[b].eras[e]; return E && E.variants ? curV % E.variants : 0; };
  const getModel = (b, e, vi) => { if (vi == null) vi = vOf(b, e); const k = b + ':' + e + ':' + vi; return cache[k] || (cache[k] = buildModel(BUILDINGS[b], e, vi)); };
  const clipFor = m => { scene.clipPlane = meshPlane.get(m) || NO_CLIP_PLANE; };
  if (sg.onBeforeShadowMapRenderMeshObservable) sg.onBeforeShadowMapRenderMeshObservable.add(clipFor);
  if (glow.onBeforeRenderMeshToEffect) glow.onBeforeRenderMeshToEffect.add(clipFor);

  /* ---------- 状态 ---------- */
  let curB = 0, curE = 0, mode = 'single', night = false, nightT = 0, trans = null, clock = 0;
  const shown = new Set();                                  // 当前显示的模型
  const goal = { radius: 95, ty: 6, alpha: null, beta: null, t: 0 };
  const spacing = () => BUILDINGS[curB].W + 16;
  function frame(resetAngle) {
    const Bd = BUILDINGS[curB], M = getModel(curB, curE), span = Math.max(Bd.W, Bd.D);
    if (mode === 'single') { goal.ty = Math.max(3, M.topY * 0.34) - 2; goal.radius = 18 + span * 2.0 + M.topY * 1.1; }
    else { goal.ty = 6; goal.radius = 40 + span * 7.3; }
    goal.alpha = resetAngle ? (mode === 'single' ? 1.05 : 1.25) : null;
    goal.beta = resetAngle ? (mode === 'single' ? 1.13 : 1.2) : null;
    goal.t = 1.8;
  }
  function show(list) {
    for (const M of shown) if (!list.includes(M)) { M.root.setEnabled(false); M.plane.d = NO_CLIP; }
    shown.clear();
    for (const M of list) { M.root.setEnabled(true); shown.add(M); }
  }
  function layout() {
    if (mode === 'timeline') {
      const list = [0, 1, 2, 3].map(e => getModel(curB, e));
      list.forEach((M, e) => { M.root.position.x = (1.5 - e) * spacing(); M.plane.d = NO_CLIP; });   // 相机在正面偏右：+x 在画面左，时代从左到右
      show(list);
    } else {
      const M = getModel(curB, curE); M.root.position.x = 0; M.plane.d = NO_CLIP; show([M]);
    }
    const Bd = BUILDINGS[curB];
    scan.scaling.set(Bd.W + 6, 1, Bd.D + 11);
    document.body.classList.toggle('timeline', mode === 'timeline');
  }
  function endTrans() {
    if (!trans) return;
    if (trans.out.root) { trans.out.root.setEnabled(false); trans.out.plane.d = NO_CLIP; shown.delete(trans.out); }
    trans.inn.plane.d = NO_CLIP;
    trans = null; scan.setEnabled(false);
  }
  /* 切换（单体视图）：旧模型自上而下消隐，新模型自下而上逐层搭出 */
  function go(b, e, newV) {
    if (mode === 'timeline') { curB = b; curE = e; if (newV != null) curV = newV; mode = 'single'; endTrans(); layout(); frame(false); updateUI(); return; }
    if (b === curB && e === curE && (newV == null || newV === curV)) return;
    endTrans();
    const prev = getModel(curB, curE);
    curB = b; curE = e; if (newV != null) curV = newV;
    const next = getModel(b, e);
    next.root.position.x = 0; next.root.setEnabled(true); shown.add(next); next.plane.d = 6;
    trans = { out: prev, inn: next, t: 0 };
    scan.scaling.set(BUILDINGS[b].W + 6, 1, BUILDINGS[b].D + 11);
    frame(false); updateUI();
  }
  let eraPref = 0;
  function selectBuilding(b) {
    if (b === curB) return;
    const e = Math.min(eraPref, BUILDINGS[b].eras.length - 1);
    if (mode === 'timeline') {
      if (!BUILDINGS[b].multi) { mode = 'single'; curB = b; curE = 0; endTrans(); layout(); frame(true); updateUI(); return; }
      curB = b; curE = e; endTrans(); layout(); frame(false); updateUI(); return;
    }
    go(b, e);
  }
  function pickEra(e) { if (!BUILDINGS[curB].multi) return; eraPref = e; go(curB, e); }
  /* 换一栋：同一等级的下一个变体（全景里四个等级一起换） */
  function nextVariant() {
    const E = BUILDINGS[curB].eras[curE];
    if (!E.variants) return;
    if (mode === 'timeline') { curV = (curV + 1) % E.variants; endTrans(); layout(); updateUI(); return; }
    go(curB, curE, (curV + 1) % E.variants);
  }
  const ease = t => 1 - Math.pow(1 - t, 3);

  /* ---------- 昼夜 ---------- */
  const DAY = { hemi: hex('#ffffff'), hemiG: hex('#b4aca2'), key: hex('#fff2e0') }, NIGHT = { hemi: hex('#5c6fa6'), hemiG: hex('#0b0c15'), key: hex('#9fb4ff') };
  let lastNightSide = null;
  function applyNight(f) {
    const L = (a, b) => a + (b - a) * f;
    hemi.intensity = L(0.92, 0.24);
    hemi.diffuse = C3.Lerp(DAY.hemi, NIGHT.hemi, f); hemi.groundColor = C3.Lerp(DAY.hemiG, NIGHT.hemiG, f);
    key.intensity = L(1.3, 0.32); key.diffuse = C3.Lerp(DAY.key, NIGHT.key, f);
    fill.intensity = L(0.22, 0.05);
    sg.darkness = L(0.18, 0.42);
    glow.intensity = L(0.25, 1.1);
    ip.exposure = L(1.08, 1.18);
    bgNight.color.a = f;
    const e = L(0.55, 1.5);
    mats.emit.emissiveColor.set(e, e, e);
    const side = f > 0.5;
    if (side !== lastNightSide) {
      lastNightSide = side;
      for (const k in cache) for (const g of cache[k].glassLit) g.material = side ? mats.glassNight : mats.glassLit;
      scanMat.emissiveColor = side ? hex('#7fe8ff') : C3.White();
    }
  }

  /* ---------- 界面 ---------- */
  const bseg = $('bldSeg'), seg = $('eraSeg');
  BUILDINGS.forEach((Bd, b) => {
    const el = document.createElement('button');
    el.className = 'bld-btn'; el.textContent = Bd.name; el.onclick = () => selectBuilding(b);
    bseg.appendChild(el);
  });
  [0, 1, 2, 3].forEach(e => {
    const el = document.createElement('button');
    el.className = 'seg-btn'; el.innerHTML = `<span class="seg-era">${SCHOOL_ERAS[e].era}</span><span class="seg-lv">${ERA_LV[e].split(' · ')[0]}</span>`;
    el.onclick = () => pickEra(e);
    seg.appendChild(el);
  });
  const swatchCache = {};
  function swatch(name) {
    const tex = blockTex(name, 4);
    if (swatchCache[tex] !== undefined) return swatchCache[tex];
    const t = VoxelKit.atlas().tiles[tex];
    let url = '';
    if (t) {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const g = c.getContext('2d'), img = g.createImageData(16, 16); img.data.set(t.d); g.putImageData(img, 0, 0);
      url = c.toDataURL();
    }
    return (swatchCache[tex] = url);
  }
  const labels = [0, 1, 2, 3].map(e => {
    const d = document.createElement('div'); d.className = 'tl-label'; d.onclick = () => pickEra(e);
    $('labels').appendChild(d); return d;
  });
  function updateUI() {
    const Bd = BUILDINGS[curB], M = getModel(curB, curE), E = M.E, tl = mode === 'timeline';
    [...bseg.children].forEach((el, b) => el.classList.toggle('on', b === curB));
    if (seg._for !== Bd.key) {
      seg._for = Bd.key;
      [...seg.children].forEach((el, e) => {
        const x = Bd.eras[e];
        el.innerHTML = Bd.levels && x ? `<span class="seg-era">${x.era}</span><span class="seg-lv">${x.name}</span>`
          : `<span class="seg-era">${SCHOOL_ERAS[e].era}</span><span class="seg-lv">${ERA_LV[e].split(' · ')[0]}</span>`;
      });
    }
    document.body.classList.toggle('has-variants', !!E.variants);
    const vb = $('btnVariant'); if (vb && E.variants) vb.querySelector('span').textContent = `换一栋 ${M.vi + 1}/${E.variants}`;
    [...seg.children].forEach((el, e) => el.classList.toggle('on', e === curE && !tl));
    $('btnTimeline').classList.toggle('on', tl);
    document.body.classList.toggle('single-model', !Bd.multi);
    $('bldTitle').textContent = Bd.name;
    const info = $('info'); info.classList.remove('show'); void info.offsetWidth; info.classList.add('show');
    const first = Bd.eras[0].name, last = Bd.eras[Bd.eras.length - 1].name;
    $('eraName').textContent = tl ? `从${first}到${last}` : E.name + (E.vnames ? ' · ' + E.vnames[M.vi] : '');
    if (Bd.seasons) { $('eraName').textContent = tl ? '四季' : E.name + ' · ' + E.vnames[M.vi]; }
    $('eraLv').textContent = Bd.seasons ? (tl ? '同一棵树的春夏秋冬' : '游戏里按季节自动换叶，四种树按地块随机分布') : tl ? (Bd.levels ? `L1 → L4 · 同一块 1×1 地块升级` : `四个时代 · 同一块 ${Bd.W / 8}×${Bd.D / 8} 地块`) : (E.lv || ERA_LV[curE]);
    $('eraDesc').textContent = Bd.seasons ? '橡树、白桦、云杉、果树四种，形状四季不变，只换树叶：春天嫩叶与樱花，夏天深绿，秋天橙、黄、红，冬天积雪；树下春夏开花，冬天一圈薄雪。点"换一栋"换树种。'
      : tl && Bd.levels ? `${Bd.name}分区的楼房随人口与地价从 L1 长到 L4：${Bd.eras.map(x => x.name).join('、')}。每级有四种变体，游戏里按地块随机分布；点"换一栋"看下一组。`
      : tl ? `同一座${Bd.name}随城市成长四次换装：${Bd.eras.map(x => x.name).join('、')}。点下方任一时代回到单体视图。` : (E.desc || '');
    $('specF').textContent = `${Bd.W / 8}×${Bd.D / 8}`; $('specFv').textContent = `占地（格）· ${Bd.W}×${Bd.D} 体素`;
    $('specH').textContent = M.topY; $('specHt').textContent = (M.topY / 8).toFixed(1);
    $('specN').textContent = M.count.toLocaleString();
    $('mats').innerHTML = M.mains.map(([k, n]) => `<span class="chip"><img src="${swatch(k)}" alt="">${MAT_NAMES[k] || k}<em>${n}</em></span>`).join('');
    $('specs').style.opacity = tl ? 0 : 1;
    if (Bd.multi) labels.forEach((d, e) => { d.innerHTML = `<b>${Bd.levels ? Bd.eras[e].era : SCHOOL_ERAS[e].era}</b>${Bd.eras[e].name}`; });
  }
  $('btnTimeline').onclick = () => { if (!BUILDINGS[curB].multi) return; mode = mode === 'timeline' ? 'single' : 'timeline'; endTrans(); layout(); frame(true); updateUI(); };
  $('btnVariant').onclick = () => nextVariant();
  $('btnNight').onclick = () => { night = !night; $('btnNight').classList.toggle('on', night); document.body.classList.toggle('night', night); };
  $('btnSpin').onclick = () => { setSpin(!camera.useAutoRotationBehavior); $('btnSpin').classList.toggle('on', camera.useAutoRotationBehavior); };
  canvas.addEventListener('dblclick', () => frame(true));
  window.addEventListener('keydown', e => {
    if (e.key >= '1' && e.key <= '4') pickEra(+e.key - 1);
    else if (e.key === 'ArrowRight') pickEra(Math.min(3, curE + 1));
    else if (e.key === 'ArrowLeft') pickEra(Math.max(0, curE - 1));
    else if (e.key === 'ArrowDown') { e.preventDefault(); selectBuilding((curB + 1) % BUILDINGS.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); selectBuilding((curB + BUILDINGS.length - 1) % BUILDINGS.length); }
    else if (e.key === 'n' || e.key === 'N') $('btnNight').click();
    else if (e.key === 't' || e.key === 'T') $('btnTimeline').click();
    else if (e.key === 'v' || e.key === 'V') nextVariant();
  });
  window.addEventListener('resize', () => engine.resize());

  /* ---------- 每帧 ---------- */
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const tmp = new V3();
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000); clock += dt;
    if (goal.t > 0) {
      goal.t -= dt; const k = 1 - Math.pow(0.003, dt);
      camera.radius += (goal.radius - camera.radius) * k;
      camera.target.x += (0 - camera.target.x) * k;
      camera.target.y += (goal.ty - camera.target.y) * k;
      camera.target.z += (0 - camera.target.z) * k;
      if (goal.alpha != null) camera.alpha += angDiff(camera.alpha, goal.alpha) * k;
      if (goal.beta != null) camera.beta += (goal.beta - camera.beta) * k;
    }
    if (trans) {
      trans.t += dt;
      const o = Math.min(1, trans.t / 0.42);
      if (trans.out.root) {
        trans.out.plane.d = -(trans.out.topY + 2 - (trans.out.topY + 8) * o * o);
        if (o >= 1) { trans.out.root.setEnabled(false); shown.delete(trans.out); }
      }
      const iT = Math.max(0, Math.min(1, (trans.t - 0.25) / 1.5));
      const h = -6 + (trans.inn.topY + 8) * ease(iT);
      trans.inn.plane.d = -h;
      scan.setEnabled(iT > 0 && iT < 1); scan.position.set(0, h, 0);
      scanMat.alpha = Math.sin(iT * Math.PI) * (night ? 0.5 : 0.3);
      if (iT >= 1) endTrans();
    }
    nightT += ((night ? 1 : 0) - nightT) * (1 - Math.pow(0.02, dt));
    applyNight(nightT);
    for (const M of shown) {
      const ph = M.e * 1.3;
      for (const a of M.anims) {
        if (a.kind === 'ghost') { if (a.wheel) a.holder.rotation.z = -clock * (a.speed ?? 2.2); continue; }
        if (a.kind === 'flag') a.holder.rotation.y = Math.sin(clock * 2.3 + ph) * 0.22 + Math.sin(clock * 5.3 + ph * 1.7) * 0.05;
        else if (a.kind === 'spin') { a.holder.rotation.y = clock * (a.speed ?? 0.22); a.holder.position.y = a.y + Math.sin(clock * 0.9) * (a.bob ?? 0.35); }
        else if (a.kind === 'orbit') {
          const t = clock * (a.speed ?? 0.32) + ph;
          a.holder.position.set(a.pivot[0] + a.OX + Math.cos(t) * a.radius, a.y + Math.sin(clock * 1.4) * 0.6, a.pivot[2] + a.OZ + Math.sin(t) * a.radius);
          a.holder.rotation.y = -t;
        }
      }
    }
    if (mode === 'timeline') {
      const w = engine.getRenderWidth(), h = engine.getRenderHeight(), sx = canvas.clientWidth / w, sy = canvas.clientHeight / h;
      const vp = camera.viewport.toGlobal(w, h), tm = scene.getTransformMatrix(), I = BABYLON.Matrix.Identity();
      const Wd = BUILDINGS[curB].W;
      labels.forEach((d, e) => {
        tmp.set((1.5 - e) * spacing(), -7.5, (BUILDINGS[curB].D + 5) / 2 + 2.5);
        const p = V3.Project(tmp, I, tm, vp);
        d.style.transform = `translate(${p.x * sx}px, ${p.y * sy}px) translate(-50%, 0)`;
      });
    }
  });
  scene.onAfterRenderObservable.add(() => { scene.clipPlane = NO_CLIP_PLANE; });

  /* 开场：第一座从地面搭起来 */
  layout(); frame(true); updateUI();
  camera.radius = goal.radius; camera.target.y = goal.ty;
  const first = getModel(0, 0); first.plane.d = 6;
  trans = { out: { plane: {}, topY: 0 }, inn: first, t: 0.42 };
  $('btnSpin').classList.add('on');
  scene.executeWhenReady(() => document.body.classList.add('ready'));
  engine.runRenderLoop(() => scene.render());
  window.__voxelViewer = { scene, BUILDINGS, cache, go, selectBuilding, camera, state: () => ({ curB, curE, mode, shown: [...shown].map(M => M.Bd.key + M.e) }) };
})();
