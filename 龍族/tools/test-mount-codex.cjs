// 小百科「坐騎鞍」分類（1.1.17）：Electron 離線靜音，桌機 ui/codex.html 與網頁版各跑一次。
const {app,BrowserWindow,session}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const base=process.env.RAJA_CODEX_SOURCE||path.join(__dirname,'../content',JSON.parse(fs.readFileSync(path.join(__dirname,'../content/manifest.json'))).version),logs=[];
const resultDir=process.env.RAJA_CODEX_RESULT||require('os').tmpdir();
app.on('window-all-closed',()=>{});
function checkUI(){
 const a=(v,m)=>{if(!v)throw Error(m)},$=id=>document.getElementById(id),ids=()=>[...$('rows').children].map(r=>+r.dataset.no),input=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('input',{bubbles:true}))};
 const M=window.RajaMountSaddles;a(M&&M.items.length===16,'16 saddles');
 input('q','鞍');const all=ids();a(all.length===0,'saddles not in all');input('q','');a($('mount-how').hidden,'how hidden');
 $('catalog-mount').click();a(!$('mount-how').hidden,'how shown');
 a(JSON.stringify(ids())===JSON.stringify([8041,8042,8043,8044,8328,8045,8325,8329,8046,8327,8330,8047,8326,8331,8048,8324]),'mount order '+ids());
 a([...document.querySelectorAll('th[data-mount-column]')].every(n=>!n.hidden),'mount columns');
 // 騎乘移動力算法：馬鞍 移動力10 → 15；金鬃 移動力310 +10 → 74；赤兔 移動力 100 → (95+12*3)*0.3=39
 a(M.moveBonus(1,10)===15&&M.moveBonus(8,310,10)===74&&M.moveBonus(9,100)===39&&M.moveBonus(8,999,99)===74,'formula');
 a(M.lookStage(1,60)===1&&M.lookStage(1,61)===2&&M.lookStage(1,71)===3,'stage');
 input('q','赤兔');a(ids().join()==='8324','search');$('rows').firstChild.click();
 const d=$('detail').textContent;a(d.includes('瓦南邊境戰')&&d.includes('雷霆閃電魔神')&&d.includes('餘燼')&&d.includes('Lv 125'),'detail '+d.slice(0,200));
 input('mount-movp','310');input('mount-enh','10');a($('mount-out').textContent==='騎乘移動力 +74','calc');
 input('q','');$('rows').firstChild.click();a($('detail').textContent.includes('鐵匠鋪'),'shop');
 $('catalog-mount').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));a($('catalog-all').getAttribute('aria-selected')==='true','wrap right');
 $('catalog-all').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));a($('catalog-mount').getAttribute('aria-selected')==='true','end');
 $('catalog-mount').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));a($('catalog-special').getAttribute('aria-selected')==='true','left');
 a([...document.querySelectorAll('th[data-mount-column]')].every(n=>n.hidden),'mount columns hidden');
 $('catalog-mount').click();$('rows').children[8].click();return{all:all.length,mount:16};
}
app.whenReady().then(async()=>{try{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>cb({cancel:true}));
 for(const file of ['ui/codex.html','web-codex.html']){
  const w=new BrowserWindow({show:false,width:1400,height:950,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});w.webContents.setAudioMuted(true);
  const errors=[];w.webContents.on('console-message',(_,level,msg)=>{if(level===3)errors.push(msg)});await w.loadFile(file==='web-codex.html'?path.join(__dirname,'../龍族網頁版小百科.html'):path.join(base,file));
  const result=await w.webContents.executeJavaScript('('+checkUI.toString()+')()');assert.equal(errors.length,0,errors.join('\n'));logs.push({file,...result});
  if(file==='ui/codex.html')fs.writeFileSync(path.join(resultDir,'raja-mount-codex-preview.png'),(await w.webContents.capturePage()).toPNG());w.destroy();
 }
 fs.writeFileSync(path.join(resultDir,'raja-mount-codex-result.json'),JSON.stringify({ok:true,logs},null,2));app.exit(0);
}catch(e){fs.writeFileSync(path.join(resultDir,'raja-mount-codex-result.json'),JSON.stringify({ok:false,error:e.stack},null,2));app.exit(1)}});
