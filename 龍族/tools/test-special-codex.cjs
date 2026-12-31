const {app,BrowserWindow,session}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const base=process.env.RAJA_CODEX_SOURCE||path.join(__dirname,'../content',JSON.parse(fs.readFileSync(path.join(__dirname,'../content/manifest.json'))).version),logs=[];
const resultDir=process.env.RAJA_CODEX_RESULT||require('os').tmpdir();
app.on('window-all-closed',()=>{});
function checkUI(){
 const a=(v,m)=>{if(!v)throw Error(m)},$=id=>document.getElementById(id),ids=()=>[...$('rows').children].map(r=>+r.dataset.no),input=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('input',{bubbles:true}))};
 a($('count').textContent.startsWith('1099 '),'all count');$('catalog-special').click();a(ids().length===107,'special107');
 a([...$('rows').children].every(r=>window.RajaCodex.items.find(i=>i.no===+r.dataset.no).unique.effect),'all effects');
 const newest={warrior:[9810,9811,9812,9813],archer:[9814],rogue:[9815],mage:[9816],priest:[9817]},counts={};
 for(const [job,want]of Object.entries(newest)){input('cls',job);counts[job]=ids().length;a(JSON.stringify(ids().filter(n=>n>=9810&&n<=9817).sort())===JSON.stringify(want),'job '+job);a(ids().includes(9829+Object.keys(newest).indexOf(job)) && ids().includes(9834+Object.keys(newest).indexOf(job)),'new '+job);a(ids().includes(9711),'common '+job)}
 input('cls','');input('q','治療燈');a(ids().join()==='9817','lamp search');$('rows').firstChild.click();a($('detail').textContent.includes('幽冥河岸')&&$('detail').textContent.includes('雙頭巨人'),'sources');
 input('q','貫穿');a(ids().includes(9814),'effect search');a(!$('detail').textContent.includes('編號 9817'),'stale detail');input('q','');input('slot','thrown');a(ids().length===5&&ids().includes(9839)&&ids().includes(9853),'thrown '+ids());input('slot','');
 $('catalog-all').focus();$('catalog-all').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));a($('catalog-mount').getAttribute('aria-selected')==='true','keyboard end');$('catalog-mount').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));a($('catalog-all').getAttribute('aria-selected')==='true','keyboard home');
 a([...document.querySelectorAll('th[data-special-column]')].every(n=>n.hidden),'normal columns');a([...document.querySelectorAll('th[data-normal-column]')].every(n=>!n.hidden),'attack restored');
 $('catalog-special').click();input('cls','priest');input('q','治療燈');$('rows').firstChild.click();return{counts,special:107};
}
app.whenReady().then(async()=>{try{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>cb({cancel:true}));
 for(const file of ['ui/codex.html','web-codex.html']){
  const w=new BrowserWindow({show:false,width:1400,height:950,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});w.webContents.setAudioMuted(true);
  const errors=[];w.webContents.on('console-message',(_,level,msg)=>{if(level===3)errors.push(msg)});await w.loadFile(file==='web-codex.html'?path.join(__dirname,'../龍族網頁版小百科.html'):path.join(base,file));
  const result=await w.webContents.executeJavaScript('('+checkUI.toString()+')()');assert.equal(errors.length,0,errors.join('\n'));logs.push({file,...result});
  if(file==='ui/codex.html')fs.writeFileSync(path.join(resultDir,'raja-special-codex-preview.png'),(await w.webContents.capturePage()).toPNG());w.destroy();
 }
 fs.writeFileSync(path.join(resultDir,'raja-special-codex-result.json'),JSON.stringify({ok:true,logs},null,2));app.exit(0);
}catch(e){fs.writeFileSync(path.join(resultDir,'raja-special-codex-result.json'),JSON.stringify({ok:false,error:e.stack},null,2));app.exit(1)}});
