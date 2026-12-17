// 1.1.17：跑自動藏寶圖的這隻變成隊員、隊長（自己的桌寵）沒在跑 → 15 秒後請隊長轉回來（node tools/test-treasure-leadfix.cjs）
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const ver=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/manifest.json'))).version;
const src=fs.readFileSync(path.join(__dirname,'../content',ver,'main.js'),'utf8');
const a=src.indexOf('const treasureLeadFix=new Map();'),b=src.indexOf('// 藏寶圖：隊長在自己開的藏寶圖裡',a);assert.ok(a>0&&b>a);
let now=1e6;const calls=[],logs=[];
const mk=(id,name,treasure)=>({info:{accountId:id,name,status:'ingame',treasure},teamInfo(){return this.info},partyTransfer(n){calls.push([name,n]);return {ok:true}},log(t){logs.push(t)}});
const A=mk(1,'渾沌',{job:{lead:'渾沌之癒',phase:'隊員'},inside:false}),B=mk(2,'渾沌之癒',{job:null,inside:false});
const ctx={pets:new Map([[1,A],[2,B]]),treasureChain:null,Date:{now:()=>now},Promise,Map};
vm.runInNewContext(src.slice(a,b)+';this.tick=treasureLeadFixTick;',ctx);
ctx.tick();assert.equal(calls.length,0,'剛發現先等');now+=16000;ctx.tick();
assert.deepEqual(calls,[['渾沌之癒','渾沌']]);now+=5000;ctx.tick();assert.equal(calls.length,1,'60 秒內不重送');
B.info.treasure.job={phase:'出發'};now+=70000;ctx.tick();assert.equal(calls.length,1,'隊長自己在跑就不搶');
B.info.treasure.job=null;ctx.treasureChain={};now+=70000;ctx.tick();assert.equal(calls.length,1,'依序使用中不管');
console.log('ALL PASS test-treasure-leadfix');
