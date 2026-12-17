// 合併翻好的批次 → D2修改版/wiki_zh.js
const fs = require('fs'), path = require('path');
// 用法：node build.cjs <遊戲版號> [批次資料夾…]（預設 b）：先讀現有 wiki_zh.js，再疊上各資料夾翻好的
const OUT = path.join(__dirname, '../../wiki_zh.js'), WORK = path.join(__dirname, '../cache/wiki');
const [build = '', ...dirs] = process.argv.slice(2);
const t = {};
let n = 0, miss = 0;
if (fs.existsSync(OUT)) { const w = {}; new Function('window', fs.readFileSync(OUT, 'utf8'))(w); Object.assign(t, w.__D2ZH_WIKI.t); }
for (const B of (dirs.length ? dirs : ['b']).map(d => path.join(WORK, d))) {
if (fs.existsSync(path.join(B, 'done-from-dict.json'))) Object.assign(t, JSON.parse(fs.readFileSync(path.join(B, 'done-from-dict.json'), 'utf8')));
for (const f of fs.readdirSync(B).filter(f => /^b\d+\.keys\.json$/.test(f)).sort()) {
  const id = f.slice(1, 4); const keys = JSON.parse(fs.readFileSync(path.join(B, f), 'utf8'));
  let zh = {}; try { zh = JSON.parse(fs.readFileSync(path.join(B, `b${id}.zh.json`), 'utf8')); } catch {}
  keys.forEach((k, i) => { const v = zh[`${id}-${i}`]; if (typeof v === 'string' && v) { t[k] = v; n++; } else miss++; });
}
}
const ph = {
  'Search skills, passives and pages': '搜尋技能、被動技能和頁面',
  'Filter by name, rune or item type': '依名稱、符文或物品類型篩選',
  'Filter by name or set': '依名稱或套裝篩選',
  'Filter by name or base': '依名稱或底材篩選',
};
for (const k in t) t[k] = t[k].replace(/《(暗黑破壞神 ?II[^》]{0,20}|D2 Survivors)》/g, '$1').replace(/暗黑破壞神II/g, '暗黑破壞神 II').replace(/暗黑破壞神 II(?=[\u4e00-\u9fff])/g, '暗黑破壞神 II ');   // 書籤用語：遊戲名不加書名號
fs.writeFileSync(OUT, 'window.__D2ZH_WIKI = ' + JSON.stringify({ build, ph, t }) + ';\n');
console.log('wiki_zh.js', Object.keys(t).length, '條（批次', n, '、缺', miss, '）', fs.statSync(OUT).size, 'bytes');
