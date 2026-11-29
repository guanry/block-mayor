/* ============================================================
 * 方块市长 BLOCK MAYOR —— models.js
 * GLB 模型库：Kenney CC0 资产（本地离线加载）
 * 职责：清单 → 加载 → 合并/归一化 → 实例工厂；失败静默回落程序化
 * ============================================================ */
'use strict';

/* ---------- 模型清单 ----------
 * h = 归一化目标高度（世界单位，1 格 = 1）
 * len = 按"最长水平轴"归一化（车/机用）
 */
const MODEL_MANIFEST = {
  buildings: {
    R1: { url: 'models/buildings/city/R1.glb', h: 0.55 },
    R2: { url: 'models/buildings/city/R2.glb', h: 0.95 },
    R3: { url: 'models/buildings/city/R3.glb', h: 1.5 },
    R4: { url: 'models/buildings/city/R4.glb', h: 2.6 },
    C1: { url: 'models/buildings/city/C1.glb', h: 0.6 },
    C2: { url: 'models/buildings/city/C2.glb', h: 1.0 },
    C3: { url: 'models/buildings/city/C3.glb', h: 1.6 },
    C4: { url: 'models/buildings/city/C4.glb', h: 2.7 },
    I1: { url: 'models/buildings/industrial/I1.glb', h: 0.55 },
    I2: { url: 'models/buildings/industrial/I2.glb', h: 0.8 },
    I3: { url: 'models/buildings/industrial/I3.glb', h: 1.05 },
    I4: { url: 'models/buildings/industrial/I4.glb', h: 1.0 },
    PWR_COAL: { url: 'models/buildings/industrial/PWR_COAL.glb', h: 0.9 },
    PWR_WIND: { url: 'models/buildings/industrial/PWR_WIND.glb', h: 1.3 },
    WATER: { url: 'models/buildings/industrial/WATER.glb', h: 0.75 },
    SOLAR: { url: 'models/buildings/industrial/SOLAR.glb', len: 0.9 },
    SCHOOL: { url: 'models/buildings/city/SCHOOL.glb', h: 0.8 },
    HOSPITAL: { url: 'models/buildings/city/HOSPITAL.glb', h: 0.9 },
    POLICE: { url: 'models/buildings/city/POLICE.glb', h: 0.75 },
    FIRE: { url: 'models/buildings/city/FIRE.glb', h: 0.75 },
  },
  trees: {
    'tree-a': { url: 'models/trees/tree-a.glb', h: 0.72 },
    'tree-b': { url: 'models/trees/tree-b.glb', h: 0.78 },
    'tree-c': { url: 'models/trees/tree-c.glb', h: 0.66 },
    'tree-a-fall': { url: 'models/trees/tree-a-fall.glb', h: 0.72 },
    'tree-b-fall': { url: 'models/trees/tree-b-fall.glb', h: 0.78 },
    'tree-c-fall': { url: 'models/trees/tree-c-fall.glb', h: 0.66 },
  },
  cars: {
    0: { url: 'models/cars/car-0.glb', len: 0.4, rotY: 0 },
    1: { url: 'models/cars/car-1.glb', len: 0.4, rotY: 0 },
    2: { url: 'models/cars/car-2.glb', len: 0.42, rotY: 0 },
    3: { url: 'models/cars/car-3.glb', len: 0.4, rotY: 0 },
    4: { url: 'models/cars/car-4.glb', len: 0.42, rotY: 0 },
    5: { url: 'models/cars/car-5.glb', len: 0.42, rotY: 0 },
  },
  plane: { url: 'models/plane/plane.glb', len: 0.62, rotY: 0 },
  rocket: {
    base: { url: 'models/rocket/rocket-base.glb', h: 0.95 },
    fuel: { url: 'models/rocket/rocket-fuel.glb', h: 1.25 },
    sides: { url: 'models/rocket/rocket-sides.glb', h: 1.25 },
    top: { url: 'models/rocket/rocket-top.glb', h: 0.8 },
  },
  citizens: [
    { url: 'models/citizens/citizen-male-a.glb', h: 0.42 },
    { url: 'models/citizens/citizen-male-b.glb', h: 0.42 },
    { url: 'models/citizens/citizen-female-a.glb', h: 0.42 },
    { url: 'models/citizens/citizen-female-b.glb', h: 0.42 },
    { url: 'models/citizens/citizen-female-c.glb', h: 0.42 },
  ],
};

/* ---------- 模型库 ---------- */
const Models = {
  lib: {},            // key -> { root(模板网格，隐藏), height }
  scene: null,
  loaded: 0, failed: 0, total: 0,
  onProgress: null,   // (loaded, total) 回调

  count() { return this.loaded + this.failed; },

  has(key) { return !!this.lib[key]; },

  /* 统计清单总数 */
  _total() {
    let n = 0;
    for (const k in MODEL_MANIFEST.buildings) n++;
    for (const k in MODEL_MANIFEST.trees) n++;
    for (const k in MODEL_MANIFEST.cars) n++;
    n += 1 + 4 + MODEL_MANIFEST.citizens.length;
    return n;
  },

  /* 启动加载（不阻塞游戏；失败静默回落程序化） */
  init(scene) {
    this.scene = scene;
    this.total = this._total();
    if (!BABYLON.SceneLoader || !BABYLON.SceneLoader.LoadAssetContainerAsync) {
      this.failed = this.total;
      console.error('[models] 当前 Babylon 构建缺少 SceneLoader.LoadAssetContainerAsync，模型将全部回落');
      if (this.onProgress) this.onProgress(this.total, this.total);
      return;
    }
    const queue = [];
    for (const k in MODEL_MANIFEST.buildings) queue.push([k, MODEL_MANIFEST.buildings[k]]);
    for (const k in MODEL_MANIFEST.trees) queue.push([k, MODEL_MANIFEST.trees[k]]);
    for (const k in MODEL_MANIFEST.cars) queue.push(['car' + k, MODEL_MANIFEST.cars[k]]);
    queue.push(['plane', MODEL_MANIFEST.plane]);
    for (const k in MODEL_MANIFEST.rocket) queue.push(['rocket-' + k, MODEL_MANIFEST.rocket[k]]);
    MODEL_MANIFEST.citizens.forEach((m, i) => queue.push(['citizen' + i, m]));
    for (const [key, def] of queue) this._loadOne(key, def);
  },

  _loadOne(key, def) {
    BABYLON.SceneLoader.LoadAssetContainerAsync(def.url, undefined, this.scene, undefined, undefined)
      .then(container => {
        try {
          container.addAllToScene();                          // 先入场景
          const meshes = container.meshes.filter(m => m.geometry && m.getTotalVertices() > 0);
          if (!meshes.length) throw new Error('empty');
          /* 合并子网格为单 mesh（低模安全；dispose 源网格） */
          const srcMat = meshes.find(x => x.material)?.material;
          let m = meshes.length > 1
            ? BABYLON.Mesh.MergeMeshes(meshes, true, true, undefined, false, true)
            : meshes[0];
          if (!m) throw new Error('merge');
          if (!m.material && srcMat) m.material = srcMat;   // 合并兜底材质
          /* 归一化：直接改写顶点坐标（B9 的 bake 不重置节点变换，手工烘焙最稳）
             步骤：缩放 → 水平居中 → 底面贴地 */
          const bi0 = m.getBoundingInfo();
          const mn0 = bi0.boundingBox.minimum, mx0 = bi0.boundingBox.maximum;
          const sizeX = mx0.x - mn0.x, sizeY = mx0.y - mn0.y, sizeZ = mx0.z - mn0.z;
          let scale;
          if (def.len) scale = def.len / Math.max(sizeX, sizeZ, 0.0001);
          else {
            scale = def.h / Math.max(sizeY, 0.0001);
            /* 占格限制：模型水平占地不超出 1 格（火箭除外——发射场演出跨格） */
            if (!key.startsWith('rocket-')) {
              const maxW = def.maxW || 0.98;
              const horiz = Math.max(sizeX, sizeZ) * scale;
              if (horiz > maxW) scale *= maxW / horiz;
            }
          }
          const cx0 = (mn0.x + mx0.x) / 2, cy0 = mn0.y, cz0 = (mn0.z + mx0.z) / 2;
          const positions = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
          if (positions) {
            for (let i = 0; i < positions.length; i += 3) {
              positions[i] = (positions[i] - cx0) * scale;
              positions[i + 1] = (positions[i + 1] - cy0) * scale;
              positions[i + 2] = (positions[i + 2] - cz0) * scale;
            }
            m.updateVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
          }
          m.scaling.setAll(1); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0);
          if (def.rotY) m.rotation.y = def.rotY;
          /* Kenney 导出的 metallicFactor=1 会让 PBR 材质发黑/发白，统一压平 */
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mm of mats) {
            if (mm.metallic !== undefined) { mm.metallic = 0; mm.roughness = 0.85; }
          }
          /* 树材质注册（季节染色用；MultiMaterial 展开子材质） */
          if (key.startsWith('tree-')) {
            this.treeMats = this.treeMats || {};
            this.treeMats[key] = [];
            for (const mm of mats) {
              if (mm.subMaterials) { mm.subMaterials.forEach(sm => { if (sm) this.treeMats[key].push(sm); }); }
              else this.treeMats[key].push(mm);
            }
          }
          /* 模板隐藏，实例化用 */
          m.isVisible = false;
          m.isPickable = false;
          this.lib[key] = { root: m, height: def.h || def.len || 0 };
          this.loaded++;
        } catch (e) {
          this.lastError = key + ': ' + String(e).slice(0, 200);
          this.failed++;
        }
        if (this.onProgress) this.onProgress(this.loaded + this.failed, this.total);
      })
      .catch((err) => {
        this.lastError = key + ': ' + String(err).slice(0, 200);
        console.warn('[models] 加载失败', key, err);
        this.failed++;
        if (this.onProgress) this.onProgress(this.loaded + this.failed, this.total);
      });
  },

  /* 实例工厂：返回可加入场景的实例（未就绪返回 null → 调用方走程序化） */
  build(key) {
    const t = this.lib[key];
    if (!t) return null;
    const inst = t.root.createInstance(key + '_' + Math.floor(Math.random() * 1e9));
    inst.isVisible = true;
    inst.isPickable = false;
    return inst;
  },

  dispose(inst) {
    if (inst) inst.dispose();
  },
};
