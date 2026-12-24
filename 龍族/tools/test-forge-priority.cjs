const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const project=path.resolve(__dirname,'..');
const ui=process.env.RAJA_PRIORITY_UI_ROOT||path.join(project,'content',JSON.parse(fs.readFileSync(path.join(project,'content/manifest.json'))).version,'ui');
const out=process.env.RAJA_PRIORITY_OUTPUT||fs.mkdtempSync(path.join(require('node:os').tmpdir(),'raja-priority-'));
const log=t=>fs.appendFileSync(path.join(out,'priority-result.txt'),t+'\n');fs.writeFileSync(path.join(out,'priority-result.txt'),'START\n');
app.on('window-all-closed',()=>{});
function mockBridge(){
 const {contextBridge}=require('electron');
 const clone=x=>JSON.parse(JSON.stringify(x)),empty=()=>({fuse:[0,1,2].map(()=>({enabled:false,count:5})),fusePriority:{enabled:false,bag:false,slot:0,sig:'',name:'',target:3}});
 let role='A',hold=false,delay=0,fail=false,runs=0;const saves=[],pending=[],settings={A:empty(),B:empty()};
 const raw=(id,aff)=>[id,100,100,0,0,545,aff,0,0,0];
 const equip=[raw(6323,101)],bag=[null,raw(7001,202),null,raw(7002,303),null];
 const name=s=>({6323:'身上武器',7001:'背包盾甲',7002:'背包長弓',7003:'另一件物品'})[s[0]];
 function detail(s,bag,slot){return {no:s[0],sig:JSON.stringify(s),name:name(s),bag,slot,part:'裝備',enhance:0,grade:1,rarity:(s[5]>>9)&3,affixes:[{line:0,kind:1,name:'力量',q:20}],pool:[],fuse_:{rate:30,need:4,plain:4,have:4},enhance_:{ok:true,next:1,rate:100,seal:10059,cost:1,have:100},upgrade_:{ok:true,nextGrade:2,rate:80,cost:1},reroll_:{stones:1,gold:100}};}
 function locate(fp){if(!fp?.sig)return null;if(!fp.bag)return equip[fp.slot]?detail(equip[fp.slot],false,fp.slot):null;const want=JSON.parse(fp.sig),same=s=>s&&s[0]===want[0]&&want.slice(6,10).every((a,i)=>!a||s[6+i]===a);const i=same(bag[fp.slot])?fp.slot:bag.findIndex(same);return i>=0?detail(bag[i],true,i):null;}
 contextBridge.exposeInMainWorld('forgeApi',{
  get:async sel=>{if(delay){const ms=delay;delay=0;await new Promise(r=>setTimeout(r,ms));}const fp=settings[role].fusePriority,p=locate(fp);const pick=sel&&(sel.bag?bag:equip)[sel.slot]?detail((sel.bag?bag:equip)[sel.slot],!!sel.bag,sel.slot):detail(equip[0],false,0);const cells=(a,isBag)=>Array.from({length:isBag?a.length:8},(_,slot)=>a[slot]?{slot,sig:JSON.stringify(a[slot]),name:name(a[slot]),gear:true}: {slot});return clone({ok:true,status:'ingame',name:role,pick,equip:cells(equip,false),bagCells:cells(bag,true),gold:1e8,have:{sealWeapon:100,sealOther:100,guard:0,agate:5,stone:5},log:[],fuse:{...settings[role],priority:p?{...p,have:4,need:4,rate:30}:null,fusable:[5,5,5],fuseOk:true}});},
  fuseSet:async data=>{const account=role;saves.push({role:account,data:clone(data)});if(hold)await new Promise(r=>pending.push(r));if(fail){fail=false;return {error:'模擬儲存失敗'};}settings[account]=clone(data);return {ok:true};},
  items:async method=>method==='slots'?{slots:{}}:method==='figure'?{html:''}:{},
  run:async()=>{runs++;return {error:'test forbids material operations'};},stop:async()=>({ok:true}),
 });
 contextBridge.exposeInMainWorld('priorityTest',{
  state:()=>clone({role,saves,settings,runs}),
  move:()=>{bag[4]=[...bag[3]];bag[4][5]=1057;bag[4][7]=404;bag[3]=raw(7003,909);},
  hold:()=>{hold=true;},release:()=>{hold=false;pending.splice(0).forEach(r=>r());},
  role:id=>{role=id;},delay:()=>{delay=400;},fail:()=>{fail=true;},
 });
}
(async()=>{
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}));
 const preload=path.join(out,'priority-preload.cjs');fs.writeFileSync(preload,'('+mockBridge.toString()+')()');
 const win=new BrowserWindow({show:false,width:1100,height:900,webPreferences:{preload,contextIsolation:true,sandbox:false,nodeIntegration:false,backgroundThrottling:false}});win.webContents.setAudioMuted(true);
 const js=s=>win.webContents.executeJavaScript(s),pause=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async expr=>{for(let i=0;i<80;i++){if(await js(expr))return;await pause(25);}throw Error('wait failed: '+expr);};
 const choose=async key=>{await js(`document.getElementById('${key[0]==='b'?'bag-grid':'eq-left'}').shadowRoot.querySelector('.cell[data-key="${key}"] .plain').click()`);};
 await win.loadFile(path.join(ui,'forge.html'));await wait(`document.body.dataset.petSettingsReady==='true'`);
 assert.match(await js(`document.getElementById('fp-name').textContent`),/還沒指定/);
 await choose('b1');await wait(`document.getElementById('p-title').textContent.includes('背包盾甲')`);
 await js(`document.getElementById('fp-on').click()`);await wait(`priorityTest.state().settings.A.fusePriority.bag===true`);
 let state=await js('priorityTest.state()');assert.equal(state.settings.A.fusePriority.slot,1);assert.equal(JSON.parse(state.settings.A.fusePriority.sig)[0],7001);
 assert(await js(`document.getElementById('fp-name').textContent.includes('背包')`));assert(await js(`document.getElementById('bag-grid').shadowRoot.querySelector('[data-key="b1"] .mark')?.textContent==='優'`));
 assert(!await js(`document.getElementById('eq-left').shadowRoot.querySelector('[data-key="e0"] .mark')`));
 log('PASS selected backpack item + enable saves bag:true, slot, signature, name and priority marker');
 await choose('e0');await wait(`document.getElementById('p-title').textContent.includes('身上武器')`);assert.equal((await js('priorityTest.state()')).settings.A.fusePriority.bag,true);
 await choose('b3');await wait(`document.getElementById('p-title').textContent.includes('背包長弓')`);assert.equal((await js('priorityTest.state()')).settings.A.fusePriority.slot,1);
 await js(`document.getElementById('fp-pick').click()`);await wait(`priorityTest.state().settings.A.fusePriority.slot===3`);log('PASS browsing preserves pinned target; explicit button repins another backpack item');
 await js('priorityTest.move();refresh()');await wait(`document.getElementById('bag-grid').shadowRoot.querySelector('[data-key="b4"] .mark')?.textContent==='優'`);
 assert((await js(`document.getElementById('p-title').textContent`)).includes('背包長弓'),'selected panel must follow the same item after sorting');
 assert(!await js(`document.getElementById('bag-grid').shadowRoot.querySelector('[data-key="b3"] .mark')`));assert(!(await js(`document.getElementById('fp-info').textContent`)).includes('找不到'));log('PASS moved/upgraded backpack item stays identified; old slot is not marked');
 await js('priorityTest.hold();document.getElementById("f0-on").click();document.getElementById("f1-on").click()');await wait('priorityTest.state().saves.length===3');
 await js('priorityTest.role("B");window.dispatchEvent(new Event("petsettings:change"));priorityTest.release()');await wait(`document.getElementById('status').textContent.includes('B')`);await pause(100);
 state=await js('priorityTest.state()');assert.equal(state.saves.length,3);assert.equal(state.settings.B.fusePriority.enabled,false);assert.equal(state.settings.B.fuse[1].enabled,false);log('PASS queued old-character changes never save to newly selected character');
 await choose('e0');await wait(`document.getElementById('p-title').textContent.includes('身上武器')`);
 await js('priorityTest.delay()');await choose('b1');await js('document.getElementById("fp-pick").click()');assert.equal((await js('priorityTest.state()')).saves.length,3);
 await wait(`document.getElementById('p-title').textContent.includes('背包盾甲')`);log('PASS pending selection cannot pin the previously displayed equipped weapon');
 await js('priorityTest.fail();document.getElementById("fp-pick").click()');await wait(`document.getElementById('af-saved').textContent.includes('儲存失敗')`);assert.equal((await js('priorityTest.state()')).settings.B.fusePriority.enabled,false);
 assert.equal(await js(`document.getElementById('fp-on').checked`),false,'failed save restores saved checkbox');
 state=await js('priorityTest.state()');assert.equal(state.runs,0);log('PASS save errors shown; no game material operation performed');
 const source=fs.readFileSync(path.resolve(ui,'../game-hook.js'),'utf8');
 const begin=source.indexOf('  function forgeMake(x) {'),end=source.indexOf('  // FORGE-END',begin);
 const make=vm.runInNewContext(source.slice(begin,end)+';forgeMake');const original=[7002,100,100,0,0,545,303,0,0,0],bag=[[],[...original]];
 const forge=make({G:()=>({state:()=>({character:{id:'test'}})}),rawBag:()=>bag,invNow:()=>({equip:[],bag}),isDead:()=>false,setBusy:()=>true,log:()=>{},errText:e=>e.message,sleep:async()=>{}});const cfg={bag:true,slot:1,sig:JSON.stringify(original)};
 assert.equal(forge.locate(cfg).slot,1);bag[4]=[...original];bag[4][5]=1057;bag[4][7]=404;bag[1]=[7003,100,100,0,0,545,909,0,0,0];assert.equal(forge.locate(cfg).slot,4);
 const result=await forge.run({...cfg,action:'enhance',target:0,max:1});assert(!result.error);assert.equal(forge.status().last.slot,4,'manual action resolves current slot using selected signature');
 bag[4]=[];assert.equal(forge.locate(cfg),null);assert((await forge.run({...cfg,action:'enhance',target:0,max:1})).error);log('PASS actual locator/manual target: sorting, rarity growth and missing-item safety');
 const fa=source.indexOf('  async function fuseTier('),fb=source.indexOf('  // ---------- 世界王',fa);let picked=false;
 const tier=vm.runInNewContext(source.slice(fa,fb)+';fuseTier',{fuseSkipOf:()=>new Set(),fuseCands:()=>[0,1,2,3,4],G:()=>({tracked:()=>[],state:()=>({character:{id:'test'}}),fuseExclude:()=>new Set(),fuseCandidates:()=>[0,1,2,3,4],fusePick:()=>{picked=true;return null}}),invNow:()=>({bag:[[],[],[],[],[]]}),AUTO:{fusePriority:{enabled:true,bag:true}},forge:{locate:()=>({bag:true,slot:2})}});
 await tier(0,{count:5});assert(!picked,'random fusion must exclude the pinned backpack main item');log('PASS pinned backpack main item is protected from ordinary random fusion');
 fs.writeFileSync(path.join(out,'priority-summary.json'),JSON.stringify({passed:true}));log('ALL PASS');win.destroy();app.exit(0);
})().catch(e=>{log(e.stack||String(e));app.exit(1)});
