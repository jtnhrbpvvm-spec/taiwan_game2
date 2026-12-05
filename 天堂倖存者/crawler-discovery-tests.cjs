'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Crawler}=require('./l1stw_crawler.cjs');
function temp(){return fs.mkdtempSync(path.join(os.tmpdir(),'l1stw-discovery-'));}
function cleanup(root){assert(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep+'l1stw-discovery-'));fs.rmSync(root,{recursive:true,force:true});}
test('static discovery follows relative imports, CSS, JSON escapes, srcset and literal concatenations',()=>{
 const c=new Crawler({output:'.test-output'});
 c.scan(`import('./lazy.mjs?v=3');fetch('../lists/files.json');
 @import "nested.css"; a{src:url('../fonts/game.woff2')}
 <img srcset="../images/a.avif 1x, ../images/b.webp 2x">
 const img='assets/'+'portrait/'+'42.png';const dynamic='assets/'+id+'.png';
 {"icon":"https:\\/\\/l1stw.com\\/images\\/escaped.png"}
 {"src":"icon.png"}
 fetch('https://example.com/private.js');fetch('/api/private');fetch('assets/\${id}.png');`, 'https://l1stw.com/styles/main.css');
 for(const rel of ['styles/lazy.mjs','lists/files.json','styles/nested.css','fonts/game.woff2','images/a.avif','images/b.webp','styles/assets/portrait/42.png','images/escaped.png','styles/icon.png'])assert(c.seen.has(rel),rel);
 assert.equal(c.seen.get('styles/lazy.mjs'),'https://l1stw.com/styles/lazy.mjs?v=3');
 assert(!c.seen.has('styles/.png'));assert(![...c.seen.values()].some(u=>u.includes('example.com')||u.includes('/api/')||u.includes('${')));
});
test('discovery reaches metadata more than two downloads deep and terminates cyclic references',async()=>{
 const root=temp(),fetcher=global.fetch,requests=[];
 try{
  const resources=new Map([['/index.html','<script src="start.js"></script>'],['/start.js','window.STEP0={dir:"assets/",files:["step1.js"]};']]);
  for(let n=1;n<=5;n++)resources.set(`/assets/step${n}.js`,n===5?'window.FINAL={dir:"assets/tiles/",files:["tile.webp"]};':`window.STEP${n}={dir:"assets/",files:["step${n+1}.js"]};`);
  resources.set('/assets/tiles/tile.webp','image');
  global.fetch=async u=>{const p=new URL(u).pathname;requests.push(p);return new Response(resources.get(p)||'',{status:resources.has(p)?200:404});};
  const c=new Crawler({output:root,concurrency:3});c.add('/index.html');await c.drain();await c.discoverAll();
  assert(c.records.has('assets/tiles/tile.webp'));assert.equal(requests.filter(p=>p==='/assets/step1.js').length,1);assert.equal(c.queue.length,0);
 }finally{global.fetch=fetcher;cleanup(root);}
});
test('JSON directory manifests contribute generated paths even without a homepage',async()=>{
 const c=new Crawler({output:'.test-output'});c.texts.set('lists/tiles.json','{"dir":"assets/tiles/","files":["a.webp","b.webp"]}');
 c.drain=async()=>{c.queue.length=0;};await c.discoverAll();assert(c.seen.has('assets/tiles/a.webp'));assert(c.seen.has('assets/tiles/b.webp'));
});
test('empty existing assets are replaced with the downloaded bytes',async()=>{
 const root=temp(),fetcher=global.fetch;
 try{
  const c=new Crawler({output:root});fs.mkdirSync(c.pub);fs.writeFileSync(path.join(c.pub,'empty.png'),'');
  global.fetch=async()=>new Response('restored');await c.download({rel:'empty.png',url:'https://l1stw.com/empty.png'});
  assert.equal(fs.readFileSync(path.join(c.pub,'empty.png'),'utf8'),'restored');assert.equal(c.records.get('empty.png').from,'network');
 }finally{global.fetch=fetcher;cleanup(root);}
});
test('same-origin redirects use the final URL for relative dependencies; foreign redirects are rejected',async()=>{
 const root=temp(),fetcher=global.fetch,requests=[];
 try{
  global.fetch=async u=>{requests.push(u);if(u.endsWith('/style.css'))return new Response(null,{status:302,headers:{location:'/v2/main.css'}});if(u.endsWith('/v2/main.css'))return new Response('@import "fonts.css";');return new Response(null,{status:302,headers:{location:'https://example.com/asset.png'}});};
  const c=new Crawler({output:root,concurrency:1});await c.download({rel:'style.css',url:'https://l1stw.com/style.css'});
  assert.equal(c.seen.get('fonts.css'),'https://l1stw.com/v2/fonts.css');assert.equal(c.records.get('style.css').url,'https://l1stw.com/style.css');
  await c.download({rel:'asset.png',url:'https://l1stw.com/asset.png'});assert(c.failed.has('asset.png'));assert(!requests.some(u=>u.startsWith('https://example.com')));
 }finally{global.fetch=fetcher;cleanup(root);}
});
test('retry rescans saved source, restores deleted recorded files and avoids known 404s',async()=>{
 const root=temp(),fetcher=global.fetch,homedir=os.homedir,requests=[];
 try{
  os.homedir=()=>root;const output=require('./update-common.cjs').defaultGameRoot();fs.mkdirSync(path.join(output,'source'),{recursive:true});
  fs.writeFileSync(path.join(output,'source/index.html'),'<img src="images/new.png"><script src="game.js"></script>');
  fs.mkdirSync(path.join(output,'public'));fs.writeFileSync(path.join(output,'public/game.js'),'kept');
  fs.writeFileSync(path.join(output,'download-report.json'),JSON.stringify({records:[{path:'game.js',bytes:4},{path:'images/deleted.png',bytes:5,url:'https://l1stw.com/images/deleted.png?v=9'}],requiredFailures:[],optionalFailures:[{path:'images/missing.png',url:'https://l1stw.com/images/missing.png',error:'HTTP 404',optional:true}]}));
  global.fetch=async u=>{requests.push(u);return new Response('image');};
  const report=await require('./retry_missing.cjs').retry({output,concurrency:2,only:'transient',noPatch:true});
  for(const rel of ['images/new.png','images/deleted.png'])assert(report.records.some(r=>r.path===rel),rel);
  assert(requests.includes('https://l1stw.com/images/deleted.png?v=9'));assert(!requests.some(u=>u.includes('missing.png')||u.endsWith('/game.js')));
  assert.equal(fs.readFileSync(path.join(output,'public/game.js'),'utf8'),'kept');
 }finally{global.fetch=fetcher;os.homedir=homedir;cleanup(root);}
});
