/* 方块市长 · 方块形状（体素建筑，像素方块风格；与 Babylon.js 无关的纯数据部分，游戏与预览共用） */
/* 形状 → 体素内的小方盒 [x0,y0,z0,x1,y1,z1, 可选纹理覆盖]（单位：1 体素） */
const _q = n => n / 16;
function shapeBoxes(c, get) {
  switch (c.s) {
    case 'full': return [[0, 0, 0, 1, 1, 1]];
    case 'slab': return [[0, 0, 0, 1, 0.5, 1]];
    case 'slabT': return [[0, 0.5, 0, 1, 1, 1]];
    case 'stair': {
      const top = [[0, 0.5, 0, 1, 1, 0.5], [0.5, 0.5, 0, 1, 1, 1], [0, 0.5, 0.5, 1, 1, 1], [0, 0.5, 0, 0.5, 1, 1]][c.f & 3];
      return [[0, 0, 0, 1, 0.5, 1], top];
    }
    case 'pane': return c.f ? [[_q(7), 0, 0, _q(9), 1, 1]] : [[0, 0, _q(7), 1, 1, _q(9)]];
    case 'post': return [[_q(6), 0, _q(6), _q(10), 1, _q(10)]];
    case 'fence': {
      const b = [[_q(6), 0, _q(6), _q(10), 1, _q(10)]];
      const con = (dx, dz) => { const n = get(c.x + dx, c.y, c.z + dz); return n && (n.s === 'fence' || (n.s === 'full' && BLOCKS[n.b] && !BLOCKS[n.b].mat)); };
      for (const [y0, y1] of [[_q(6), _q(9)], [_q(12), _q(15)]]) {
        if (con(1, 0)) b.push([_q(10), y0, _q(7), 1, y1, _q(9)]);
        if (con(-1, 0)) b.push([0, y0, _q(7), _q(6), y1, _q(9)]);
        if (con(0, 1)) b.push([_q(7), y0, _q(10), _q(9), y1, 1]);
        if (con(0, -1)) b.push([_q(7), y0, 0, _q(9), y1, _q(6)]);
      }
      return b;
    }
    case 'carpet': return [[0, 0, 0, 1, _q(1), 1]];
    case 'lantern': return [[_q(5), 0, _q(5), _q(11), _q(8), _q(11)], [_q(6), _q(8), _q(6), _q(10), _q(10), _q(10), 'dark_iron'], [_q(7.5), _q(10), _q(7.5), _q(8.5), 1, _q(8.5), 'dark_iron']];
    case 'flower': return [[_q(7.5), 0, _q(7.5), _q(8.5), _q(6), _q(8.5), 'leaves'], [_q(5), _q(6), _q(5), _q(11), _q(10), _q(11)], [_q(6.5), _q(10), _q(6.5), _q(9.5), _q(11), _q(9.5), 'flower_yellow']];
    case 'crop': return [[_q(2), 0, _q(2), _q(5), _q(9), _q(5)], [_q(10), 0, _q(3), _q(13), _q(11), _q(6)], [_q(4), 0, _q(10), _q(7), _q(10), _q(13)], [_q(11), 0, _q(11), _q(14), _q(8), _q(14)], [_q(7), 0, _q(7), _q(9), _q(7), _q(9)]];
    case 'bell': return [[_q(4), _q(2), _q(4), _q(12), _q(11), _q(12)], [_q(5), _q(11), _q(5), _q(11), _q(14), _q(11)], [_q(7), _q(14), _q(7), _q(9), 1, _q(9), 'dark_iron']];
  }
  return [[0, 0, 0, 1, 1, 1]];
}
const isOpaqueFull = n => !!n && n.s === 'full' && !(BLOCKS[n.b] && (BLOCKS[n.b].mat === 'glass' || BLOCKS[n.b].mat === 'water'));
