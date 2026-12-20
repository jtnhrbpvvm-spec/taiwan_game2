// 用法：node src/build.js　→ 產生「安裝書籤.html」與「亞丁小幫手.js」
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const at = f => path.join(__dirname, f);
const base = fs.existsSync(at('base.json')) ? fs.readFileSync(at('base.json'), 'utf8').trim() : '{}'; // 探索得到的怪物與 NPC 位置
const code = fs.readFileSync(at('helper.js'), 'utf8').replace('/*__BASE__*/{}', () => base);
new Function(code); // 只檢查語法
const b64 = zlib.gzipSync(Buffer.from(code), { level: 9 }).toString('base64');
const url = `javascript:void(async()=>{const b=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));(0,eval)(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text())})()`;
fs.writeFileSync(at('../亞丁小幫手.js'), url);
fs.writeFileSync(at('../安裝書籤.html'), fs.readFileSync(at('install.template.html'), 'utf8').replace('__URL__', () => url));
console.log('書籤長度', url.length);
