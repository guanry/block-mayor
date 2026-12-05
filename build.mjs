#!/usr/bin/env node
/* ============================================================
 * 方块市长 BLOCK MAYOR —— build.mjs
 *
 * 做两件事：
 *   1. 把 index.html 里每个 <script src="js/..."> 的 ?v= 换成该文件内容的
 *      sha1 前 8 位。改过 js 就自动变版本号，不用再手工维护 21 处数字。
 *   2. 把这些脚本全部内联，产出单文件 dist/block-mayor.html
 *      （双击即可运行，不需要本地服务器）。
 *
 * 用法：
 *   node build.mjs           构建并写入
 *   node build.mjs --check   只检查 dist 是否与源码一致，不写文件（退出码 1 表示过期）
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const INDEX = path.join(ROOT, 'index.html');
const DIST_DIR = path.join(ROOT, 'dist');
const DIST = path.join(DIST_DIR, 'block-mayor.html');
const CHECK_ONLY = process.argv.includes('--check');

/* 匹配带 src 的脚本标签：<script src="js/x.js?v=86"></script> */
const SCRIPT_RE = /<script\s+src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g;

const hashOf = file =>
  crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 8);

const fail = msg => { console.error('✗ ' + msg); process.exit(1); };

if (!fs.existsSync(INDEX)) fail('找不到 index.html');

const html = fs.readFileSync(INDEX, 'utf8');
const srcs = [...new Set([...html.matchAll(SCRIPT_RE)].map(m => m[1]))];
if (!srcs.length) fail('index.html 里没有找到 <script src="..."></script>');

/* 逐个文件算 hash */
const hashes = {};
for (const src of srcs) {
  const fp = path.join(ROOT, src);
  if (!fs.existsSync(fp)) fail('脚本不存在: ' + src);
  hashes[src] = hashOf(fp);
}

/* ---- 1. 重写 index.html 的 ?v= ---- */
const newHtml = html.replace(SCRIPT_RE, (full, src) => `<script src="${src}?v=${hashes[src]}"></script>`);
const htmlChanged = newHtml !== html;

/* ---- 2. 生成单文件版 ---- */
const distHtml = newHtml.replace(SCRIPT_RE, (full, src) => {
  const code = fs.readFileSync(path.join(ROOT, src), 'utf8')
    /* 防止脚本内容里的 </script 提前闭合（字符串里 <\/script 与 </script 等价） */
    .replace(/<\/script/gi, '<\\/script');
  return `<script>\n/* ===== ${src} ===== */\n${code}\n</script>`;
})
  /* 单文件版里 babylon 已内联，index.html 那段 CDN 兜底成了死代码；
     它内部还有一段未转义的 <script 字符串，剔掉可以让产物更干净 */
  .replace(/<script>\s*\/\* Babylon 本地加载兜底[\s\S]*?<\/script>/,
    '<!-- Babylon 已内联，无需 CDN 兜底 -->');

if (CHECK_ONLY) {
  const stale = !fs.existsSync(DIST) || fs.readFileSync(DIST, 'utf8') !== distHtml;
  if (stale || htmlChanged) {
    console.error('✗ 构建产物已过期：' + (stale ? 'dist 与源码不一致 ' : '') + (htmlChanged ? 'index.html 的 ?v= 未更新' : ''));
    process.exit(1);
  }
  console.log('✓ 构建产物是最新的（' + srcs.length + ' 个脚本）');
  process.exit(0);
}

/* ---- 写入 ---- */
const wrote = [];
if (htmlChanged) { fs.writeFileSync(INDEX, newHtml, 'utf8'); wrote.push('index.html（?v= 已更新）'); }
if (!fs.existsSync(DIST_DIR)) fs.mkdirSync(DIST_DIR, { recursive: true });
const distOld = fs.existsSync(DIST) ? fs.readFileSync(DIST, 'utf8') : null;
if (distOld !== distHtml) { fs.writeFileSync(DIST, distHtml, 'utf8'); wrote.push('dist/block-mayor.html'); }

const size = (fs.statSync(DIST).size / 1024 / 1024).toFixed(1);
console.log('内联脚本: ' + srcs.length + ' 个');
for (const src of srcs) console.log('  ' + hashes[src] + '  ' + src);
console.log(wrote.length ? '✓ 已写入: ' + wrote.join('、') : '✓ 无变化，未写入');
console.log('  dist/block-mayor.html  ' + size + ' MB');
