// 抽出維基 data-in="en" 區塊 → 佔位符格式 → 分批
const fs = require('fs'), path = require('path');
// 用法：node prep.cjs <app.asar> <輸出資料夾> [現有 wiki_zh.js]：給了現有譯文就只抽出新增或改過的段落（遊戲改版時用）
const [asar, out, existing] = process.argv.slice(2);
const have = existing && fs.existsSync(existing) ? (() => { const w = {}; new Function('window', fs.readFileSync(existing, 'utf8'))(w); return w.__D2ZH_WIKI.t; })() : {};
const b = fs.readFileSync(asar); const n = b.readUInt32LE(12); const h = JSON.parse(b.slice(16, 16 + n).toString()); const base = 8 + b.readUInt32LE(4);
const pages = {}; const walk = (o, p) => { for (const [k, v] of Object.entries(o.files || {})) { const q = p + '/' + k; if (v.files) walk(v, q); else if (q.includes('/web/wiki/') && q.endsWith('.html')) pages[q] = b.slice(base + +v.offset, base + +v.offset + v.size).toString(); } }; walk(h, '');
const ent = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
const key = html => ent(html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const ph = html => { let a = 0, s = 0; return html.replace(/<svg[\s\S]*?<\/svg>/g, () => `{S${++s}}`).replace(/<a\b[^>]*>/g, () => `<a${++a}>`).replace(/<\/a>/g, '</a>'); };
const items = new Map(); const pageOf = new Map();
for (const [q, s] of Object.entries(pages)) {
  for (const m of s.matchAll(/<(\w+)([^>]*)data-in="en"([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const k = key(m[4]); if (!k || !/[A-Za-z]{2}/.test(k)) continue;
    if (!items.has(k)) { items.set(k, ph(m[4])); pageOf.set(k, q.replace(/.*\/web\/wiki\//, '').replace(/index\.html$/, '')); }
  }
}
// 書籤字典
const src = fs.readFileSync(path.join(__dirname, '../../d2_zh.js'), 'utf8');
const dict = new Map();
for (const m of src.matchAll(/"((?:[^"\\]|\\.)+)":\s*"((?:[^"\\]|\\.)*)"/g)) dict.set(m[1].replace(/\\"/g, '"'), m[2].replace(/\\"/g, '"'));
for (const m of src.matchAll(/'((?:[^'\\]|\\.)+)':\s*'((?:[^'\\]|\\.)*)'/g)) dict.set(m[1].replace(/\\'/g, "'"), m[2].replace(/\\'/g, "'"));
// 陣列寫法 ['Frozen Orb', '冰封球']（技能名等）
for (const m of src.matchAll(/\[\s*'((?:[^'\\]|\\.)+)',\s*'((?:[^'\\]|\\.)*)'\s*\]/g)) dict.set(m[1].replace(/\\'/g, "'"), m[2].replace(/\\'/g, "'"));
// D2ZH_EXTRA.skillTags 是技能的傷害類型標籤（Frozen Orb → 魔法），不是譯名：拿掉
{ const i = src.indexOf('const D2ZH_EXTRA = '); const extra = JSON.parse(src.slice(i + 19, src.indexOf('\n', i)).replace(/;\s*$/, '')); const tagsMap = extra.skillTags || {};
  for (const [k, v] of Object.entries(tagsMap)) if (dict.get(k) === v) dict.delete(k);
  for (const [k, v] of Object.entries(extra.labels || {})) dict.set(k, v); }
const done = {}, todo = [];
for (const [k, v] of items) {
  if (have[k]) continue;
  const d = dict.get(k) ?? dict.get(k.replace(/’/g, "'"));
  if (d && !/<a\d|\{S|<b>/.test(v) && /[\u4e00-\u9fff]/.test(d)) done[k] = d; else todo.push({ k, v, page: pageOf.get(k) });
}
// 依頁面排序，同頁放一起
todo.sort((x, y) => x.page.localeCompare(y.page));
const LK = path.join(__dirname, '../cache/wiki/lookup.json');
const lk = fs.existsSync(LK) ? JSON.parse(fs.readFileSync(LK, 'utf8')) : null;
const lkTerms = lk ? lk.lookup.filter(([e, z]) => e.length >= 3 && e.length <= 40 && /[\u4e00-\u9fff]/.test(z) && !/[A-Za-z]{3}/.test(z) && !/[{}#*\n]/.test(e) && !lk.generic.includes(e)) : [];
const terms0 = [...dict].filter(([e, z]) => e.length <= 40 && e.length >= 3 && /^[A-Z]/.test(e) && !/[.!?]$/.test(e) && /[\u4e00-\u9fff]/.test(z) && !/[{}#]/.test(e));
const terms = lk ? lkTerms : terms0;
fs.mkdirSync(out, { recursive: true });
let batch = [], chars = 0, no = 0;
const flush = () => { if (!batch.length) return; no++; const id = String(no).padStart(3, '0');
  const text = batch.map(x => x.v).join('\n');
  const gl = {}; for (const [e, z] of terms) { const m = new RegExp(`(?:^|[^A-Za-z])(${e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^A-Za-z])`, 'i').exec(text); if (m) gl[m[1]] = z; }
  fs.writeFileSync(path.join(out, `b${id}.src.json`), JSON.stringify(Object.fromEntries(batch.map((x, i) => [`${id}-${i}`, x.v])), null, 1));
  fs.writeFileSync(path.join(out, `b${id}.terms.json`), JSON.stringify(gl, null, 0));
  fs.writeFileSync(path.join(out, `b${id}.keys.json`), JSON.stringify(batch.map(x => x.k)));
  batch = []; chars = 0; };
for (const x of todo) { batch.push(x); chars += x.v.length; if (chars > 20000 || batch.length >= 250) flush(); }
flush();
fs.writeFileSync(path.join(out, 'done-from-dict.json'), JSON.stringify(done));
console.log('items', items.size, 'fromDict', Object.keys(done).length, 'todo', todo.length, 'batches', no, 'terms', terms.length);
