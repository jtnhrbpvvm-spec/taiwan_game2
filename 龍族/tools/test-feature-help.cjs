const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const project=path.resolve(__dirname,'..');
const ui=process.env.RAJA_HELP_UI_ROOT||path.join(project,'content',JSON.parse(fs.readFileSync(path.join(project,'content/manifest.json'),'utf8')).version,'ui');
const stage=process.env.RAJA_HELP_TEST_OUTPUT||fs.mkdtempSync(path.join(require('node:os').tmpdir(),'raja-feature-help-'));
const fixtures=path.join(stage,'test-pages');fs.mkdirSync(fixtures,{recursive:true});
for(const name of ['feature-help.js','feature-help.css'])fs.copyFileSync(path.join(ui,name),path.join(fixtures,name));
app.on('window-all-closed',()=>{}); // 逐頁測試期間保留隔離程序，結束後統一退出。
const logfile=path.join(stage,'test-result.txt');fs.writeFileSync(logfile,'START\n');
const log=text=>fs.appendFileSync(logfile,text+'\n');
const pages=['accounts','auto','codex','dismantle','forge','guild','idle','inv','life','solo','team'];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await app.whenReady();
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}));
 for(const page of pages){
  const source=fs.readFileSync(path.join(ui,page+'.html'),'utf8');
  const html=source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>','<script src="feature-help.js"></script></body>');
  const file=path.join(fixtures,page+'.html');fs.writeFileSync(file,html);
  const win=new BrowserWindow({show:false,width:1000,height:840,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.webContents.setAudioMuted(true);
  const errors=[];win.webContents.on('console-message',(_e,_level,message)=>{if(message.includes('Uncaught'))errors.push(message)});
  await win.loadFile(file);
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  const key=async(name,vk)=>{for(const type of ['keyDown','keyUp'])await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type,key:name,code:name,windowsVirtualKeyCode:vk,...(type==='keyDown'&&vk===13?{text:'\r',unmodifiedText:'\r'}:{})});await pause(80);};
  const initial=await win.webContents.executeJavaScript(`(()=>({count:window.FeatureHelp?.count||0,buttons:[...document.querySelectorAll('.feature-help-button')].map(b=>({type:b.type,aria:b.getAttribute('aria-haspopup')})),ids:[...document.querySelectorAll('[id]')].map(n=>n.id),states:[...document.querySelectorAll('input,select,textarea')].map(n=>[n.id,n.value,n.checked])}))()`);
  assert(initial.count>=1,page+' should provide feature help');assert(initial.buttons.every(b=>b.type==='button'&&b.aria==='dialog'));
  assert.equal(initial.ids.length,new Set(initial.ids).size,page+' duplicate ids before open');
  for(let i=0;i<initial.count;i++){
   const r=await win.webContents.executeJavaScript(`(()=>{const b=document.querySelectorAll('.feature-help-button')[${i}];window.__helpTestOpener=b;const visible=!!b.getClientRects().length;b.click();const d=document.querySelector('.feature-help-dialog');return {visible,open:d.open,title:d.querySelector('h2').textContent,states:[...document.querySelectorAll('input,select,textarea')].map(n=>[n.id,n.value,n.checked]),ids:[...document.querySelectorAll('[id]')].map(n=>n.id)}})()`);
   assert(r.open&&r.title,page+' help opens');assert.deepEqual(r.states.sort(),initial.states.sort(),page+' help must not change settings');
   assert.equal(r.ids.length,new Set(r.ids).size,page+' duplicate ids inside modal');
   await win.webContents.executeJavaScript(`document.querySelector('.feature-help-close').click()`);
   await pause(30); // 原生 dialog 的 close 事件會在下一個工作派送。
   const restored=await win.webContents.executeJavaScript(`(()=>({open:document.querySelector('dialog.feature-help-dialog').open,sources:[...document.querySelectorAll('.feature-help-source')].every(n=>!n.closest('dialog')),focus:document.activeElement===window.__helpTestOpener}))()`);
   if(!restored.sources)log(await win.webContents.executeJavaScript(`JSON.stringify([...document.querySelectorAll('.feature-help-source')].filter(n=>n.closest('dialog')).map(n=>n.outerHTML.slice(0,200)))`));
   assert(!restored.open&&restored.sources&&(!r.visible||restored.focus),page+' close restores source nodes and focus: '+JSON.stringify(restored)+' console: '+JSON.stringify(errors));
  }
  await win.webContents.executeJavaScript(`[...document.querySelectorAll('.feature-help-button')].find(b=>b.getClientRects().length).focus()`);
  await key('Enter',13);
  assert(await win.webContents.executeJavaScript(`document.querySelector('.feature-help-dialog').open`),page+' Enter opens help');
  await key('Escape',27);
  assert(!await win.webContents.executeJavaScript(`document.querySelector('.feature-help-dialog').open`),page+' Escape closes help');
  if(page==='forge'){
   await win.webContents.executeJavaScript(`(()=>{const e=document.getElementById('en-info');e.textContent='測試：成功率 40%，印記 4';[...document.querySelectorAll('.feature-help-button')].find(b=>b.getAttribute('aria-label').includes('「強化」')).click();e.textContent='即時更新：印記不足';})()`);
   const live=await win.webContents.executeJavaScript(`(()=>({text:document.querySelector('.feature-help-content').textContent,parent:document.getElementById('en-info').parentElement.outerHTML.slice(0,300),buttons:[...document.querySelectorAll('.feature-help-button')].map(b=>b.getAttribute('aria-label'))}))()`);
   assert(live.text.includes('即時更新：印記不足'),'live data updates in dialog: '+JSON.stringify(live));
   await pause(120);fs.writeFileSync(path.join(stage,'forge-help.png'),(await win.webContents.capturePage()).toPNG());
   await win.webContents.executeJavaScript(`FeatureHelp.close()`);
   await pause(30);
   assert(await win.webContents.executeJavaScript(`document.getElementById('en-info').closest('dialog')===null`));
  }
  if(page==='accounts'){
   const result=await win.webContents.executeJavaScript(`(()=>{let n=0;const link=document.getElementById('vpn-guide');link.addEventListener('click',()=>n++);[...document.querySelectorAll('.feature-help-button')].find(b=>b.getAttribute('aria-label').includes('多開用連線')).click();link.click();FeatureHelp.close();document.getElementById('form-title').textContent='修改帳號';return {n,unique:document.querySelectorAll('#vpn-guide').length,buttonSurvived:document.querySelector('#form-title').parentElement.querySelector('.feature-help-button')!==null}})()`);
   assert.equal(result.n,1,'original help action event survives');assert.equal(result.unique,1);assert(result.buttonSurvived,'dynamic title does not erase help button');
  }
  if(page==='idle')fs.writeFileSync(path.join(stage,'idle-compact.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(360,720);
  await win.webContents.executeJavaScript(`document.querySelector('.feature-help-button').click()`);
  const rect=await win.webContents.executeJavaScript(`(()=>{const r=document.querySelector('.feature-help-dialog').getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth}})()`);
  assert(rect.left>=0&&rect.right<=rect.width,page+' dialog fits narrow window');
  await win.webContents.executeJavaScript(`document.querySelector('.feature-help-dialog').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:0,clientY:0}))`);
  assert(!await win.webContents.executeJavaScript(`document.querySelector('.feature-help-dialog').open`),page+' backdrop closes');
  assert.deepEqual(errors,[],page+' browser console errors');
  const circle=await win.webContents.executeJavaScript(`(()=>{const b=document.querySelector('.feature-help-button'),r=b.getBoundingClientRect(),s=getComputedStyle(b);return {text:b.textContent,w:r.width,h:r.height,radius:s.borderRadius}})()`);
  assert.equal(circle.text,'?');assert.equal(circle.w,circle.h);assert.equal(circle.radius,'50%');
  log('PASS '+page+': '+initial.count+' circular help buttons; modal, keyboard, state preservation, focus, narrow layout');
  win.destroy();fs.unlinkSync(file);
 }
 log('ALL PASS');fs.writeFileSync(path.join(stage,'summary.json'),JSON.stringify({passed:true,pages:pages.length}));app.exit(0);
})().catch(e=>{log(e.stack||String(e));app.exit(1)});
