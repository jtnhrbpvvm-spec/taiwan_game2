const {app,BrowserWindow,session,ipcMain}=require('electron'),path=require('path'),fs=require('fs'),assert=require('node:assert/strict');
const dir=path.join(__dirname,'../content',JSON.parse(fs.readFileSync(path.join(__dirname,'../content/manifest.json'))).version);
let calls=[],errors=[];
app.commandLine.appendSwitch('mute-audio');
app.setPath('userData',fs.mkdtempSync(path.join(require('os').tmpdir(),'raja-tower-ui-')));
let chainState=null;
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
 ipcMain.handle('tower:get',()=>({targetId:2,treasureChain:chainState,pets:[1,2].map(id=>({accountId:id,name:'測試'+id,level:150,town:true,status:'ingame',breath:{available:true,canEnter:true},treasure:{open:true,level:150,inside:false,counts:{unid:2,maps:1},run:null,job:id===1?{phase:'隊員：等隊長 測試2 開藏寶圖',done:0,why:'在隊伍裡當隊員：只有隊長能開藏寶圖',lead:'測試2'}:null,last:null,party:{leader:'測試2',members:['測試2','測試1']}}}))}));
 ipcMain.handle('tower:quota',()=>({open:true}));
 ipcMain.handle('tower:breath',(_,id,diff,repeat)=>{calls.push([id,diff,repeat]);return {ok:true}});
 ipcMain.handle('tower:treasureParty',(_,id,ms)=>{calls.push(['party',id,ms]);return {ok:true}});
 ipcMain.handle('tower:treasure',(_,id,req)=>{calls.push(['treasure',id,req]);return {ok:true}});
 const w=new BrowserWindow({show:false,width:760,height:840,webPreferences:{preload:path.join(dir,'training-preload.js')}});
 w.webContents.setAudioMuted(true);
 w.webContents.on('console-message',(_,level,msg)=>{if(level===3) errors.push(msg)});
 await w.loadFile(path.join(dir,'ui/tower.html'));
 const run=code=>w.webContents.executeJavaScript(code);
 await new Promise(r=>setTimeout(r,400));
 assert.deepEqual(await run('[document.querySelector("[aria-current=page]").textContent,document.querySelectorAll(".dungeons button").length,towerPanel.hidden,breathPanel.hidden]'),['特殊副本',3,true,true]);
 assert.deepEqual(await run('chooseTower.click();[towerPanel.hidden,breathPanel.hidden,document.querySelectorAll("#pets input").length]'),[false,true,2]);
 assert.deepEqual(await run('chooseBreath.click();[towerPanel.hidden,breathPanel.hidden,breathEnter.disabled,breathDifficulty.options.length]'),[true,false,false,3]);
 await run('breathDifficulty.value="2";breathRepeat.checked=true;breathEnter.click();breathEnter.click()');
 await new Promise(r=>setTimeout(r,300));
 assert.deepEqual(calls,[[2,2,true]]);
 assert.deepEqual(await run('chooseTreasure.click();[treasurePanel.hidden,breathPanel.hidden,treasureStart.disabled,treasureStop.disabled,document.getElementById(\"treasurePet\").options.length,treasureStatus.textContent.includes("未鑑定 2 張、可出發 1 張")]'),[false,true,false,true,2,true]);
 await run('treasureIdentify.checked=false;treasureStart.click();treasureStart.click()');
 await new Promise(r=>setTimeout(r,300));
 assert.deepEqual(calls.slice(1),[['treasure',2,{act:'start',identify:false,chain:false,after:'',pick:''}]]);
 assert.deepEqual(await run('[...treasureMateList.querySelectorAll("input")].length'),1,'拉進隊伍列出另一隻');
 // 1.1.17：已經在遊戲隊伍裡，不再寫「單人」（使用者 2026-12-17 截圖）
 assert.deepEqual(await run('[treasureRole.textContent,treasurePartyInfo.textContent,treasureMateList.textContent]'),['隊長','遊戲隊伍：測試2（隊長）、測試1','測試1（已在隊伍）']);
 assert.deepEqual(await run('document.getElementById("treasurePet").value="1";document.getElementById("treasurePet").dispatchEvent(new Event("change"));[treasureRole.textContent,treasureMateList.textContent]'),['隊員','測試2（已在隊伍・隊長）']);
 // 1.1.17：列出沒出發的原因
 assert.deepEqual(await run('[treasureStatus.textContent.includes("沒出發的原因：在隊伍裡當隊員"),treasureWhy.textContent.includes("已經在跑自動藏寶圖")]'),[true,true]);
 await run('document.getElementById("treasurePet").value="2";document.getElementById("treasurePet").dispatchEvent(new Event("change"))');
 await run('treasureMateList.querySelector("input").checked=true;treasureParty.click()');
 await new Promise(r=>setTimeout(r,300));
 assert.deepEqual(calls.at(-1),['party',2,[1]]);
 assert.deepEqual(errors,[]);
 assert.ok((await run('treasureWhy.textContent')).includes('同隊的「測試1」正在跑自動藏寶圖'));
 // 1.1.18：切頁／重開（頁面重新載入）後，藏寶圖頁的勾選與選的角色要保留（使用者 2026-12-17：切換隊長時「依序使用」被重置）
 await run('document.getElementById("treasurePet").value="1";document.getElementById("treasurePet").dispatchEvent(new Event("change"));treasureChain.checked=true;treasureChain.dispatchEvent(new Event("change",{bubbles:true}));treasureIdentify.checked=true;treasureIdentify.dispatchEvent(new Event("change",{bubbles:true}))');
 await w.loadFile(path.join(dir,'ui/tower.html'));await new Promise(r=>setTimeout(r,400));
 assert.deepEqual(await run('chooseTreasure.click();[treasureChain.checked,treasureIdentify.checked,document.getElementById("treasurePet").value]'),[true,true,'1'],'重新載入後保留勾選');
 // 依序使用進行中：勾選一定顯示勾著、選單回到發起的那隻，同隊在跑的是依序使用本身，不再叫人「先停掉它」
 await run('treasureChain.checked=false;treasureChain.dispatchEvent(new Event("change",{bubbles:true}))');
 chainState={names:['測試2','測試1'],idx:1,used:2,starter:2};
 await w.loadFile(path.join(dir,'ui/tower.html'));await new Promise(r=>setTimeout(r,400));
 assert.deepEqual(await run('chooseTreasure.click();[treasureChain.checked,treasureChain.disabled,document.getElementById("treasurePet").value]'),[true,true,'2']);
 const why=await run('treasureWhy.textContent');
 assert.ok(why.includes('依序使用進行中（第 2／2 隻：測試1）')&&!why.includes('先停掉它')&&!why.includes('按開始會先請隊長'),why);
 assert.deepEqual(errors,[]);
 console.log('PASS special dungeon UI: 3 entries, breath repeat flag, treasure panel start/identify/chain flag, pull pets into party');
 w.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});