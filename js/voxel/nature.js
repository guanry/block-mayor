/* 方块市长 · 树木（四种树 × 四季）（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* ============================================================
 * 自然：树木（橡树 / 白桦 / 云杉 / 果树）× 四季（1×1 = 8×8 体素）
 * 依赖前面模型文件里的通用构件：Vox / vrng / tree / vxDisc
 * 同一种树四季形状完全相同（随机种子只跟树种有关），只换树叶方块：
 *   春 嫩叶 / 樱花 · 夏 深绿 · 秋 橙 / 黄 / 红 · 冬 积雪
 * 游戏按地块坐标哈希在 TREE_MIX 里选树种（橡树最多），四个方向随机转，林子不会一模一样
 * ============================================================ */
const TREE_KINDS = ['oak', 'birch', 'spruce', 'fruit'];
const TREE_MIX = [0, 0, 0, 1, 1, 2, 2, 3];
const TREE_LEAVES = {
  oak: ['leaves_bright', 'leaves', 'leaves_orange', 'leaves_snow'],
  birch: ['leaves_bright', 'leaves_bright', 'leaves_yellow', 'leaves_snow'],
  spruce: ['spruce_leaves', 'spruce_leaves', 'spruce_leaves', 'spruce_snow'],
  fruit: ['cherry_leaves', 'leaves', 'leaves_red', 'leaves_snow'],
};
const SEASON_NAMES = ['春', '夏', '秋', '冬'];

function treeVox(vi, season) {
  const kind = TREE_KINDS[vi], L = TREE_LEAVES[kind][season], v = Vox(), R = vrng(3100 + vi * 37);
  if (kind === 'oak') tree(v, R, 4, 0, 4, 4, 2.8, L, 'oak_log');
  else if (kind === 'birch') tree(v, R, 4, 0, 4, 6, 2.0, L, 'birch_log');
  else if (kind === 'fruit') tree(v, R, 4, 0, 4, 4, 3.0, L, 'oak_log');
  else {
    /* 云杉：一层层往上收的圆锥 */
    for (const [y, r] of [[2, 2.9], [3, 2.3], [4, 2.0], [5, 1.5], [6, 1.5], [7, 1.0], [8, 0.6]]) vxDisc(v, 4.5, 4.5, r, y, L);
    v.set(4, 9, 4, L);
    for (let y = 0; y <= 6; y++) v.set(4, y, 4, 'spruce_log');
  }
  /* 树下小品：春夏开花，冬天一圈薄雪 */
  if (season <= 1) for (const [x, z] of [[1, 6], [6, 1]]) if (!v.get(x, 0, z)) v.set(x, 0, z, (vi + x) % 2 ? 'flower_red' : 'flower_yellow', 'flower');
  if (season === 3) for (const [x, z] of [[3, 3], [5, 4], [4, 5], [3, 5], [5, 3]]) if (!v.get(x, 0, z)) v.set(x, 0, z, 'snow', 'carpet');
  return { v, anims: [] };
}

const TREE_MODELS = [0, 1, 2, 3].map(s => ({
  key: 's' + s, era: SEASON_NAMES[s], name: SEASON_NAMES[s] + '季树木', variants: 4, build: vi => treeVox(vi, s),
  vnames: ['橡树', '白桦', '云杉', '果树'],
}));
var VOXEL_MODELS = (typeof VOXEL_MODELS !== 'undefined' && VOXEL_MODELS) || {};
VOXEL_MODELS.tree = TREE_MODELS;
