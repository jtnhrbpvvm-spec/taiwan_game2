// 依序把 b/bNNN.src.json 交給 agy 翻譯（內容從 stdin 傳入，回覆就是 JSON）：先用 Opus，額度用光改 Neon
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const DIR = __dirname, WORK = path.join(__dirname, '../cache/wiki'), B = path.join(WORK, process.env.WIKI_B || 'b');
const MODELS = ['claude-opus-5-5-medium', 'gemini-4-neon-medium'];
let mi = +(process.env.START_MODEL || 0);
const only = process.argv[2];
const log = m => { const s = `${new Date().toISOString()} ${m}`; console.log(s); fs.mkdirSync(WORK, { recursive: true }); fs.appendFileSync(path.join(WORK, 'run.log'), s + '\n'); };
const tags = s => (s.match(/<\/?(?:b|a\d+)>|\{S\d+\}/g) || []).sort().join(',');
const RULES = fs.readFileSync(path.join(DIR, 'rules.txt'), 'utf8') + '\n\n' + (fs.existsSync(path.join(DIR, '翻譯注意事項.md')) ? fs.readFileSync(path.join(DIR, '翻譯注意事項.md'), 'utf8') : '');
function check(id) {
  const src = JSON.parse(fs.readFileSync(path.join(B, `b${id}.src.json`), 'utf8'));
  let zh = {}; try { zh = JSON.parse(fs.readFileSync(path.join(B, `b${id}.zh.json`), 'utf8')); } catch {}
  const bad = Object.keys(src).filter(k => typeof zh[k] !== 'string' || tags(zh[k]) !== tags(src[k]) || (/[A-Za-z]{4}/.test(src[k].replace(/<[^>]+>|\{S\d+\}/g, '')) && !/[\u4e00-\u9fff]/.test(zh[k])));
  return { bad, zh, src };
}
function claudeLeft() {
  try { const out = require('child_process').execFileSync('agy', ['usage'], { encoding: 'utf8', timeout: 60000 }); const v = [...out.matchAll(/Claude and GPT models\s+\S+ \S+ Limit Remaining\s+(\d+)%/g)].map(m => +m[1]); return v.length ? Math.min(...v) : 100; } catch { return 100; }
}
function ask(input, terms) {
  const msg = RULES + '\n\n譯名表：' + JSON.stringify(terms) + '\n\n輸入：' + JSON.stringify(input, null, 1);
  const r = spawnSync('agy', ['--input-format', 'stream-json', '--output-format', 'stream-json', '--model', MODELS[mi], '--print-timeout', '1500s', '-p='], { cwd: WORK, input: JSON.stringify({ event: 'user', message: { role: 'user', content: msg } }) + '\n', encoding: 'utf8', timeout: 1600000, maxBuffer: 1 << 28 });
  const lines = (r.stdout || '').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const res = (lines.find(x => x.event === 'result') || {}).result || {};
  let out = null;
  if (res.response) { const t = res.response.replace(/^[\s\S]*?(\{)/, '$1').replace(/\}[^}]*$/, '}'); try { out = JSON.parse(t); } catch {} }
  return { out, status: res.status, error: res.error || (r.stderr || '').slice(-300), usage: res.usage };
}
const ids = fs.readdirSync(B).filter(f => /^b\d+\.src\.json$/.test(f)).map(f => f.slice(1, 4)).sort().filter(id => !only || only.split(',').includes(id));
for (const id of ids) {
  let c = check(id), tries = 0;
  const terms = JSON.parse(fs.readFileSync(path.join(B, `b${id}.terms.json`), 'utf8'));
  while (c.bad.length && tries < 5) {
    tries++;
    if (mi === 0) { const left = claudeLeft(); if (left <= 8) { mi = 1; log(`Opus 額度剩 ${left}%，改用 ${MODELS[mi]}`); } }
    const t0 = Date.now();
    const a = ask(Object.fromEntries(c.bad.map(k => [k, c.src[k]])), terms);
    log(`b${id} try${tries} ${MODELS[mi]} ${Math.round((Date.now() - t0) / 1000)}s 待翻 ${c.bad.length} 回 ${a.out ? Object.keys(a.out).length : 0} ${a.status || ''} ${a.out ? '' : String(a.error).replace(/\s+/g, ' ').slice(0, 200)}`);
    if (!a.out && mi === 0 && /quota|limit|exhaust|rate|capacity|429/i.test(a.error || '')) { mi = 1; log('Opus 額度用完，改用 ' + MODELS[mi]); tries--; continue; }
    if (a.out) { Object.assign(c.zh, a.out); fs.writeFileSync(path.join(B, `b${id}.zh.json`), JSON.stringify(c.zh, null, 1)); }
    c = check(id);
  }
  log(`b${id} ${c.bad.length ? '未完成 ' + c.bad.length + ' 句' : 'OK'}`);
}
log('結束');
