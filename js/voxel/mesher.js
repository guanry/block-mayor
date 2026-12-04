/* ============================================================
 * 方块市长 · 体素网格化（Babylon.js）—— VoxelKit
 * 依赖：BABYLON、TEX / BLOCKS / blockTex（textures.js）、shapeBoxes / isOpaqueFull（shapes.js）
 * 坐标与游戏一致：Babylon 默认左手系，x 右、y 上、+z 为建筑正面（朝路）；1 体素 = 1 单位（放进游戏时整体缩放 1/8）
 *   VoxelKit.atlas()                  纹理图集（纯数据，16×16 像素块，每块四周留 8 像素环绕边防止 mipmap 串色）
 *   VoxelKit.materials(scene, tag)    一套材质：solid 实体 / emit 发光 / glass 玻璃 / glassLit 亮灯玻璃（白天同 glass）/ glassNight 夜间亮窗 / water 水
 *   VoxelKit.mesh(vox, mats, scene, name) → { node, meshes, opaque, emitters }
 *     面剔除（被实心方块挡住的面不生成）+ 顶点 AO（角落压暗）+ 按材质合并成少量网格
 * ============================================================ */
const VOX_PER_TILE = 8;   // 1 格地块 = 8 体素
const VoxelKit = (() => {
  const CELL = 32, COLS = 16;
  let _atlas = null;
  function atlas() {
    if (_atlas) return _atlas;
    const names = new Set(['stone', 'dark_iron', 'leaves', 'flower_yellow']);
    for (const d of Object.values(BLOCKS)) for (const k in d) if (typeof d[k] === 'string' && TEX.P[d[k]]) names.add(d[k]);
    const list = [...names].filter(n => TEX.P[n]);
    const AW = COLS * CELL;
    let AH = CELL; while (AH < Math.ceil(list.length / COLS) * CELL) AH *= 2;
    const data = new Uint8Array(AW * AH * 4), index = {}, tiles = {};
    list.forEach((n, i) => {
      const t = TEX.P[n](); tiles[n] = t; index[n] = i;
      const cx = (i % COLS) * CELL, cy = Math.floor(i / COLS) * CELL;
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const s = ((((y - 8) & 15) * 16) + ((x - 8) & 15)) * 4, d = ((cy + y) * AW + cx + x) * 4;
        data[d] = t.d[s]; data[d + 1] = t.d[s + 1]; data[d + 2] = t.d[s + 2]; data[d + 3] = t.d[s + 3];
      }
    });
    /* 夜间亮窗图集（同一 UV 布局）：会亮灯的窗玻璃，窗框压暗、玻璃部分换成暖黄灯光（上亮下暗、窗心更亮）；其余贴图照抄 */
    const litTex = new Set();
    for (const d of Object.values(BLOCKS)) if (d.lit) for (const k in d) if (typeof d[k] === 'string' && TEX.P[d[k]]) litTex.add(d[k]);
    const night = new Uint8Array(data);
    list.forEach((n, i) => {
      if (!litTex.has(n)) return;
      const t = tiles[n], cx = (i % COLS) * CELL, cy = Math.floor(i / COLS) * CELL;
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const sx = (x - 8) & 15, sy = (y - 8) & 15, s = (sy * 16 + sx) * 4, d = ((cy + y) * AW + cx + x) * 4;
        if (t.d[s + 3] >= 200) {          // 窗框 / 横梁：压暗
          night[d] = t.d[s] * 0.28; night[d + 1] = t.d[s + 1] * 0.28; night[d + 2] = t.d[s + 2] * 0.32;
        } else {                           // 玻璃：暖光
          const k = 1 - sy / 15 * 0.28, c = 1 - Math.hypot(sx - 7.5, sy - 7.5) / 14 * 0.18;
          night[d] = Math.min(255, 255 * k * c); night[d + 1] = Math.min(255, 206 * k * c); night[d + 2] = Math.min(255, 128 * k * c);
        }
        night[d + 3] = 255;
      }
    });
    return (_atlas = { data, night, AW, AH, index, tiles, list });
  }
  function uv(name, u, v) {
    const A = atlas(), i = A.index[name] ?? A.index.stone;
    const cx = (i % COLS) * CELL, cy = Math.floor(i / COLS) * CELL;
    return [(cx + 8 + u * 16) / A.AW, (cy + 8 + (1 - v) * 16) / A.AH];
  }

  /* 纹理：每个场景两张（不透明 / 带透明通道），所有材质共用 */
  function textures(scene) {
    if (scene._vxTex) return scene._vxTex;
    const A = atlas();
    const mk = (alpha, src) => {
      const t = BABYLON.RawTexture.CreateRGBATexture(src || A.data, A.AW, A.AH, scene, true, false, BABYLON.Texture.NEAREST_NEAREST_MIPLINEAR);
      t.hasAlpha = alpha; t.anisotropicFilteringLevel = 4;
      t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
      return t;
    };
    return (scene._vxTex = { opaque: mk(false), alpha: mk(true), night: mk(false, A.night) });
  }
  const C3 = (r, g, b) => new BABYLON.Color3(r, g, b);
  function materials(scene, tag) {
    const T = textures(scene), S = n => new BABYLON.StandardMaterial('vx_' + n + '_' + tag, scene);
    const solid = S('solid');
    solid.diffuseTexture = T.opaque; solid.specularColor = C3(0.035, 0.035, 0.035); solid.backFaceCulling = false;
    const emit = S('emit');
    emit.diffuseTexture = T.opaque; emit.emissiveTexture = T.opaque; emit.emissiveColor = C3(0.55, 0.55, 0.55);
    emit.specularColor = C3(0, 0, 0); emit.backFaceCulling = false;
    const glass = S('glass');
    glass.diffuseTexture = T.alpha; glass.useAlphaFromDiffuseTexture = true;
    glass.specularColor = C3(0.85, 0.85, 0.85); glass.specularPower = 128; glass.backFaceCulling = false;
    glass.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    const glassNight = S('glassNight');
    /* 夜间亮窗：不受光照，直接显示亮窗图集（暖黄灯光 + 暗窗框）；自发光只用于辉光层（预览页有，游戏没有） */
    glassNight.diffuseTexture = T.night; glassNight.emissiveTexture = T.night; glassNight.emissiveColor = C3(0.45, 0.45, 0.45);
    glassNight.disableLighting = true; glassNight.backFaceCulling = false; glassNight.specularColor = C3(0, 0, 0);
    const water = S('water');
    water.diffuseTexture = T.alpha; water.useAlphaFromDiffuseTexture = true;
    water.specularColor = C3(0.6, 0.6, 0.6); water.specularPower = 64; water.backFaceCulling = false;
    water.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    return { solid, emit, glass, glassLit: glass, glassNight, water };
  }

  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const AO_LV = [0.52, 0.68, 0.84, 1.0];
  function faceVerts(f, b) {
    const [x0, y0, z0, x1, y1, z1] = b;
    switch (f) {
      case 0: return [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]];
      case 1: return [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]];
      case 2: return [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]];
      case 3: return [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
      case 4: return [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
      default: return [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]];
    }
  }
  /* 左手系：从外面看每个面时，屏幕右方向 +x 面 = +z、-x 面 = -z、+z 面 = -x、-z 面 = +x，纹理据此不镜像 */
  function faceUV(f, p) {
    const [x, y, z] = p;
    switch (f) {
      case 0: return [z, y]; case 1: return [1 - z, y]; case 2: return [1 - x, 1 - z];
      case 3: return [x, z]; case 4: return [1 - x, y]; default: return [x, y];
    }
  }
  /* 玻璃窗夜里是否亮灯：只有窗玻璃（BLOCKS.lit）会亮，穹顶/门等不亮；按 3 体素一扇窗、4 体素一层哈希，约 58% 亮 */
  const litGlass = c => (BLOCKS[c.b] || {}).lit && ((((Math.floor(c.x / 3) * 73856093) ^ (((c.y - 1) >> 2) * 19349663) ^ (Math.floor(c.z / 3) * 83492791)) >>> 0) % 100) < 58;

  /* 两个相邻的非整块（半砖、楼梯、薄板一排排地挨着）：贴在一起、大小完全相同的两个面互相挡住，都不画 */
  const SEE = c => { const d = BLOCKS[c.b] || {}; return d.mat === 'glass' || d.mat === 'water'; };
  function hiddenByTwin(c, nb, bx, f, get) {
    if (!nb || nb.s === 'full') return false;
    if ((SEE(c) || SEE(nb)) && nb.b !== c.b) return false;
    for (const q of shapeBoxes(nb, get)) {
      if (f === 0 && q[0] === 0 && q[1] === bx[1] && q[4] === bx[4] && q[2] === bx[2] && q[5] === bx[5]) return true;
      if (f === 1 && q[3] === 1 && q[1] === bx[1] && q[4] === bx[4] && q[2] === bx[2] && q[5] === bx[5]) return true;
      if (f === 2 && q[1] === 0 && q[0] === bx[0] && q[3] === bx[3] && q[2] === bx[2] && q[5] === bx[5]) return true;
      if (f === 3 && q[4] === 1 && q[0] === bx[0] && q[3] === bx[3] && q[2] === bx[2] && q[5] === bx[5]) return true;
      if (f === 4 && q[2] === 0 && q[0] === bx[0] && q[3] === bx[3] && q[1] === bx[1] && q[4] === bx[4]) return true;
      if (f === 5 && q[5] === 1 && q[0] === bx[0] && q[3] === bx[3] && q[1] === bx[1] && q[4] === bx[4]) return true;
    }
    return false;
  }

  function mesh(vox, mats, scene, name) {
    const get = vox.get, G = {}, emitters = [];
    const grp = k => G[k] || (G[k] = { p: [], n: [], uv: [], c: [], idx: [] });
    const occ = (x, y, z) => isOpaqueFull(get(x, y, z));
    for (const c of vox.m.values()) {
      const def = BLOCKS[c.b] || {};
      let mk = def.mat || 'solid';
      if (mk === 'glass') mk = litGlass(c) ? 'glassLit' : 'glass';
      if (mk === 'emit') emitters.push(c);
      const g = grp(mk), full = c.s === 'full', doAO = full && (mk === 'solid' || mk === 'emit');
      for (const bx of shapeBoxes(c, get)) {
        for (let f = 0; f < 6; f++) {
          if (f === 3 && c.y + bx[1] <= -1) continue;          // 地面以下的底面永远看不见（相机仰角 < 90°）
          const [dx, dy, dz] = DIRS[f];
          const onB = f === 0 ? bx[3] === 1 : f === 1 ? bx[0] === 0 : f === 2 ? bx[4] === 1 : f === 3 ? bx[1] === 0 : f === 4 ? bx[5] === 1 : bx[2] === 0;
          if (onB) {
            const nb = get(c.x + dx, c.y + dy, c.z + dz);
            if (isOpaqueFull(nb)) continue;
            if (full && nb && nb.s === 'full' && nb.b === c.b && !doAO) continue;   // 同种玻璃/水相邻：内面不画
            if (!full && hiddenByTwin(c, nb, bx, f, get)) continue;
          }
          const tex = bx[6] || blockTex(c.b, f);
          const base = g.p.length / 3, aos = [];
          const ax = f >> 1, sg = f % 2 === 0 ? 1 : -1, tt = [0, 1, 2].filter(a => a !== ax);
          for (const vt of faceVerts(f, bx)) {
            g.p.push(c.x + vt[0], c.y + vt[1], c.z + vt[2]);
            g.n.push(dx, dy, dz);
            const [u, v] = faceUV(f, vt), [U, V] = uv(tex, u, v);
            g.uv.push(U, V);
            let a = f === 3 ? 0.78 : 1;
            if (doAO) {
              const o = [0, 0, 0]; o[ax] = sg;
              const s1 = o.slice(); s1[tt[0]] += vt[tt[0]] ? 1 : -1;
              const s2 = o.slice(); s2[tt[1]] += vt[tt[1]] ? 1 : -1;
              const cc = o.slice(); cc[tt[0]] = s1[tt[0]]; cc[tt[1]] = s2[tt[1]];
              const A = occ(c.x + s1[0], c.y + s1[1], c.z + s1[2]), B = occ(c.x + s2[0], c.y + s2[1], c.z + s2[2]);
              const Cc = occ(c.x + cc[0], c.y + cc[1], c.z + cc[2]);
              a = AO_LV[A && B ? 0 : 3 - A - B - Cc];
            }
            aos.push(a); g.c.push(a, a, a, 1);
          }
          /* 按 AO 选对角线，避免四角明暗不同时出现斜向折痕 */
          if (aos[0] + aos[2] < aos[1] + aos[3]) g.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
          else g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
    const node = new BABYLON.TransformNode(name, scene), meshes = {}, opaque = [];
    for (const k in G) {
      const g = G[k]; if (!g.idx.length) continue;
      const m = new BABYLON.Mesh(name + '_' + k, scene);
      const vd = new BABYLON.VertexData();
      vd.positions = g.p; vd.normals = g.n; vd.uvs = g.uv; vd.colors = g.c; vd.indices = g.idx;
      vd.applyToMesh(m, false);
      m.material = mats[k]; m.parent = node; m.isPickable = false; m.hasVertexAlpha = false;
      if (k === 'solid' || k === 'emit') { m.receiveShadows = true; opaque.push(m); }
      else { m.alphaIndex = 10; m.receiveShadows = k === 'water'; }
      meshes[k] = m;
    }
    return { node, meshes, opaque, emitters };
  }
  return { atlas, textures, materials, mesh };
})();


/* ============================================================
 * VoxelKit 游戏接入（与引擎无关的部分）
 *   VoxelKit.gameVox(built, W, D, withAnims)  模型 → 游戏用体素集：去掉地块下层（y ≤ -2）与门前道路（z ≥ D）；
 *                                   withAnims（默认 true，图鉴用）把旗帜/光环按静止姿态并入，无人机不放；游戏里动画部件单独网格化
 *   VoxelKit.thumb(canvas, vox)     图鉴缩略图：2D 等距贴图（视角与游戏相机一致，不镜像）
 * ============================================================ */
Object.assign(VoxelKit, (() => {
  function gameVox(built, W, D, withAnims = true) {
    const m = new Map(), K = (x, y, z) => x + ',' + y + ',' + z;
    const put = c => { if (c.y < -1 || c.x < 0 || c.x >= W || c.z < 0 || c.z >= D) return; m.set(K(c.x, c.y, c.z), c); };
    for (const c of built.v.m.values()) put(c);
    for (const a of withAnims ? built.anims || [] : []) {
      if (a.kind === 'flag') for (const c of a.vox.m.values()) put(c);
      else if (a.kind === 'spin' || (a.kind === 'ghost' && a.wheel)) {
        const ox = Math.round(a.pivot[0] - 0.5), oy = Math.round(a.pivot[1] - (a.wheel ? 0.5 : 0)), oz = Math.round(a.pivot[2] - 0.5);
        for (const c of a.vox.m.values()) put({ ...c, x: c.x + ox, y: c.y + oy, z: c.z + oz });
      }
      else if (a.kind === 'ghost') for (const c of a.vox.m.values()) put(c);    // 预览专用部件（客机、火箭）：模型坐标
    }
    let top = 0; for (const c of m.values()) top = Math.max(top, c.y + 1);
    return { m, get: (x, y, z) => m.get(K(x, y, z)), W, D, top };
  }

  /* 缩略图：游戏相机从 +x +z 上方看（Babylon 左手系：屏幕右 = -x + z），只画朝向相机的三个面 */
  const tileCanvas = {};
  function tileCv(name) {
    if (tileCanvas[name]) return tileCanvas[name];
    const t = VoxelKit.atlas().tiles[name] || VoxelKit.atlas().tiles.stone;
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d'), img = g.createImageData(16, 16);
    img.data.set(t.d); g.putImageData(img, 0, 0);
    return (tileCanvas[name] = c);
  }
  function thumb(canvas, vox) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    g.imageSmoothingEnabled = false;
    const iso = (x, y, z) => [(z - x) * 0.866, (x + z) * 0.5 - y];
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const c of vox.m.values()) for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) {
      const [a, b] = iso(c.x + dx, c.y + dy, c.z + dz);
      if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b;
    }
    const pad = 6, sc = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (y1 - y0));
    const offX = W / 2 - (x0 + x1) / 2 * sc, offY = H / 2 - (y0 + y1) / 2 * sc;
    const S = (x, y, z) => { const [a, b] = iso(x, y, z); return [offX + a * sc, offY + b * sc]; };
    const get = vox.get, faces = [];
    /* 每个面：贴图子区域 [s0,t0,s1,t1]（16 像素坐标）+ 三个角点（左上、右上、左下）的屏幕坐标 */
    for (const c of vox.m.values()) {
      const def = BLOCKS[c.b] || {}, see = def.mat === 'glass' || def.mat === 'water';
      for (const bx of shapeBoxes(c, get)) {
        const [lx0, ly0, lz0, lx1, ly1, lz1, ov] = bx;
        const X0 = c.x + lx0, X1 = c.x + lx1, Y0 = c.y + ly0, Y1 = c.y + ly1, Z0 = c.z + lz0, Z1 = c.z + lz1;
        const key = (X0 + X1 + Y0 + Y1 + Z0 + Z1) / 2;
        const hidden = (dx, dy, dz, edge) => { if (!edge) return false; const n = get(c.x + dx, c.y + dy, c.z + dz); return isOpaqueFull(n) || (see && n && n.b === c.b && n.s === 'full'); };
        /* 顶面：从上往下看，屏幕上 -x 方向朝右上、+z 朝右下；贴图 u = 1 - x，v = 1 - z（与网格化的 faceUV 一致） */
        if (!hidden(0, 1, 0, ly1 === 1)) faces.push({ key: key + 0.02, tex: ov || blockTex(c.b, 2), sh: 1, see,
          src: [(1 - lx1) * 16, lz0 * 16, (1 - lx0) * 16, lz1 * 16], tl: S(X1, Y1, Z0), tr: S(X0, Y1, Z0), bl: S(X1, Y1, Z1) });
        /* +z 面：从外面看屏幕右 = -x；u = 1 - x */
        if (!hidden(0, 0, 1, lz1 === 1)) faces.push({ key, tex: ov || blockTex(c.b, 4), sh: 0.84, see,
          src: [(1 - lx1) * 16, (1 - ly1) * 16, (1 - lx0) * 16, (1 - ly0) * 16], tl: S(X1, Y1, Z1), tr: S(X0, Y1, Z1), bl: S(X1, Y0, Z1) });
        /* +x 面：从外面看屏幕右 = +z；u = z */
        if (!hidden(1, 0, 0, lx1 === 1)) faces.push({ key, tex: ov || blockTex(c.b, 0), sh: 0.68, see,
          src: [lz0 * 16, (1 - ly1) * 16, lz1 * 16, (1 - ly0) * 16], tl: S(X1, Y1, Z0), tr: S(X1, Y1, Z1), bl: S(X1, Y0, Z0) });
      }
    }
    faces.sort((a, b) => a.key - b.key);
    for (const F of faces) {
      const [s0, t0, s1, t1] = F.src, sw = Math.max(0.5, s1 - s0), shh = Math.max(0.5, t1 - t0);
      /* 仿射：贴图像素 (s,t) → 屏幕；子区域左上 (s0,t0) 对应 tl */
      const ax = (F.tr[0] - F.tl[0]) / sw, ay = (F.tr[1] - F.tl[1]) / sw;
      const bxv = (F.bl[0] - F.tl[0]) / shh, byv = (F.bl[1] - F.tl[1]) / shh;
      g.setTransform(ax, ay, bxv, byv, F.tl[0] - ax * s0 - bxv * t0, F.tl[1] - ay * s0 - byv * t0);
      const e = 0.04;
      g.globalAlpha = F.see ? 0.8 : 1;
      g.drawImage(tileCv(F.tex), s0, t0, sw, shh, s0 - e, t0 - e, sw + 2 * e, shh + 2 * e);
      if (F.sh < 1) {
        g.globalAlpha = (1 - F.sh) * (F.see ? 0.5 : 1);
        g.fillStyle = '#10141c'; g.fillRect(s0 - e, t0 - e, sw + 2 * e, shh + 2 * e);
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
    return faces.length;
  }
  return { gameVox, thumb };
})());
