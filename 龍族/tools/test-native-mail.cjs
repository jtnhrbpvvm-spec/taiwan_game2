const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.RAJA_TEST_ROOT||path.resolve(__dirname,'../content');
const version=JSON.parse(fs.readFileSync(path.join(base,'manifest.json'),'utf8')).version;
const source=fs.readFileSync(path.join(base,version,'game-hook.js'),'utf8');
const code=source.slice(source.indexOf('  let mailUiPending = null;'),source.indexOf('  async function autoTick()'));
function fixture({pages=1,error='',stalled=false,switchRole=false,manual=false,keep=false,received=false,deleteError='',lazy=0,neverLoad=false,powerSave=false}={}){
 let now=1e6,page=0,notice='',disabled=false,pending=null,selecting=false,selected=[],openedAt=0,psActive=powerSave;const psLog=[];
 // powerSave：遊戲視窗藏起來時的省電模式不畫信箱（2026-12-07 劍士實測），要先關掉省電才載入
 const loaded=()=>!neverLoad&&!psActive&&now-openedAt>=lazy; // lazy：信箱視窗先空白、lazy 毫秒後信才載入（2026-12-07 實測約 0.5 秒）
 const letters=Array.from({length:pages*3},(_,i)=>({id:i+1,received,item:i%2?0:1000,gold:0}));
 const st={character:{id:'warrior'},roomMeta:{code:'same-room'},auto:{mode:'auto'},serviceAttention:{mail:true},mailboxOpen:manual};
 const calls=[],logs=[];let clicked=0;
 const rows=()=>letters.slice(page*3,page*3+3);
 const next={get disabled(){return (page+1)*3>=letters.length},textContent:'下一頁',click(){calls.push('next');page++;notice='';}};
 const button={get disabled(){return disabled},click(){
  clicked++;calls.push('native-click');disabled=true;notice='';
  pending=()=>{if(stalled)return;if(switchRole){st.character.id='other';return;}disabled=false;
   if(error){notice=error;return;}let n=0;for(const l of rows().filter(x=>!x.received)){calls.push('native-claim:'+l.id);l.received=true;n++;}notice=`已全部處理（${n} 封）。`;};
 }};
 const selectMode={disabled:false,click(){calls.push('select-mode');selecting=true;selected=[];}};
 const selectAll={disabled:false,click(){calls.push('select-all-received');selected=rows().filter(l=>l.received).map(l=>l.id)}};
 const remove={get disabled(){return !selected.length||disabled},click(){calls.push('native-delete-click');disabled=true;notice='';pending=()=>{disabled=false;if(deleteError){notice=deleteError;return;}const n=selected.length;for(const id of selected){const at=letters.findIndex(l=>l.id===id);assert(letters[at].received,'native UI protects unread');letters.splice(at,1);}selected=[];selecting=false;notice=`已刪除 ${n} 封信件。`;}}};
 const dialog={querySelector:s=>!loaded()?null:s.includes('mail-claim-all')?(rows().some(l=>!l.received)?button:null):s.includes('mail-select-mode')?(!selecting&&rows().some(l=>l.received)?selectMode:null):s.includes('mail-select-all')?(selecting?selectAll:null):s.includes('mail-delete-selected')?(selecting?remove:null):null,querySelectorAll:s=>s==='button'?[next]:[{textContent:notice}]};
 const list={closest:()=>dialog,get textContent(){return !loaded()?'':rows().map(l=>l.id+':'+l.received).join('|')}};
 const doc={querySelector:()=>st.mailboxOpen?list:null};
 const g={state:()=>st,store:{setState:v=>{calls.push('ui:'+v.mailboxOpen);if(v.mailboxOpen&&!st.mailboxOpen)openedAt=now;Object.assign(st,v)}},net:{supports:()=>true}};
 const ctx={G:()=>g,S:{status:'ingame'},document:doc,Date:class extends Date{static now(){return now}},
  sleep:async ms=>{now+=ms;if(pending){const p=pending;pending=null;p();}},log:t=>logs.push(t),
  nextMailAt:0,lastMailAt:0,MAIL_FLAG_MIN_MS:60000,MAIL_EVERY_MS:300000,mailState:'',
  applyPowerSave:()=>{psActive=powerSave&&!ctx.mailUiHold;psLog.push(psActive);},mailUiHold:false,
  randMs:()=>400,mailHasItem:l=>(l.item|0)>0||(l.gold??0)>0,itemName:no=>'道具'+no,mailReq:async args=>{assert(!args.claim,'hook must never issue individual claims');assert(!args.remove,'hook must never issue individual deletes');calls.push('read');return {letters:letters.slice(0,3).map(x=>({...x})),more:letters.length>3};}
 };
 vm.runInNewContext(code+';globalThis.test={mailTick,mailClaimNative,pending:()=>mailUiPending,got:()=>mailGot};',ctx);
 return {ctx,st,calls,ps:()=>psActive,psLog,logs,letters,clicked:()=>clicked,run:()=>ctx.test.mailTick({enabled:true,del:!keep}),advance:ms=>now+=ms};
}
(async()=>{
 const one=fixture();await one.run();assert.equal(one.clicked(),1);assert.equal(one.letters.length,0);assert.equal(one.st.mailboxOpen,false);assert(one.logs.some(s=>s.includes('處理 3 封')));
 assert(one.calls.includes('select-mode'));assert(one.calls.includes('select-all-received'));assert(one.calls.includes('native-delete-click'));
 const allRead=fixture({received:true});await allRead.run();assert.equal(allRead.clicked(),0);assert.equal(allRead.letters.length,0);
 const manyDelete=fixture({pages:3});await manyDelete.run();assert.equal(manyDelete.clicked(),3);assert.equal(manyDelete.letters.length,0);assert.equal(manyDelete.calls.filter(s=>s==='native-delete-click').length,3);
 const multi=fixture({pages:3,keep:true});await multi.run();assert.equal(multi.clicked(),3);assert(multi.letters.every(l=>l.received));assert.equal(multi.calls.filter(s=>s==='next').length,2);assert(!multi.calls.some(s=>s.startsWith('remove:')));
 const manual=fixture({manual:true});await manual.run();assert.equal(manual.clicked(),0);assert(manual.st.mailboxOpen,'do not close user mailbox');
 const fail=fixture({error:'已處理 0 封，目前忙碌，請稍後再試。'});await assert.rejects(fail.run(),/忙碌/);assert.equal(fail.clicked(),1);assert(!fail.calls.some(s=>s.startsWith('remove:')));assert.equal(fail.st.mailboxOpen,false);
 const deleteFail=fixture({received:true,deleteError:'目前無法刪除'});await assert.rejects(deleteFail.run(),/無法刪除/);assert.equal(deleteFail.letters.length,3);assert.equal(deleteFail.calls.filter(s=>s==='native-delete-click').length,1);
 const timeout=fixture({stalled:true});await assert.rejects(timeout.run(),/尚未完成/);assert.equal(timeout.clicked(),1);assert(timeout.st.mailboxOpen);assert(timeout.ctx.test.pending());
 const switched=fixture({switchRole:true});await assert.rejects(switched.run(),/角色已切換/);assert.equal(switched.clicked(),1);assert(!switched.calls.some(s=>s.startsWith('remove:')));
 // 1.0.94：視窗先空白再載入信件，不能沒按就結束（12/07 世界王獎勵一直沒領的原因）
 const lazyLoad=fixture({lazy:600});await lazyLoad.run();assert.equal(lazyLoad.clicked(),1);assert.equal(lazyLoad.letters.length,0);
 const lazyDel=fixture({lazy:600,received:true});await lazyDel.run();assert.equal(lazyDel.letters.length,0);
 const noLoad=fixture({neverLoad:true});await assert.rejects(noLoad.run(),/沒有載入/);assert.equal(noLoad.clicked(),0);assert.equal(noLoad.st.mailboxOpen,false);
 // 1.0.94：遊戲視窗藏起來（省電模式）也要領得到，領完省電模式開回去
 {const h=fixture({powerSave:true,lazy:400});await h.run();assert.equal(h.clicked(),1);assert.equal(h.letters.length,0);assert.equal(h.ps(),true,'省電模式要開回去');assert.ok(h.psLog.includes(false),'處理時要關省電');
  const hf=fixture({powerSave:true,error:'已處理 0 封，目前忙碌，請稍後再試。'});await hf.run().catch(()=>{});assert.equal(hf.ps(),true,'失敗也要開回省電');}
 // 1.0.94：記最近領到的內容物（只記有附件、真的領到的；最多 10 次）
 {const g1=fixture();await g1.run();const got=g1.ctx.test.got();assert.equal(got.length,1);assert.equal(got[0].letters.length,2);assert.deepEqual(got[0].letters.map(l=>l.items.join()),['道具1000 ×1','道具1000 ×1']);
  const st=fixture({error:'已處理 0 封，目前忙碌，請稍後再試。'});await st.run().catch(()=>{});assert.equal(st.ctx.test.got().length,0);
  const ro=fixture({received:true});await ro.run();assert.equal(ro.ctx.test.got().length,0);
  const many=fixture();for(let i=0;i<12;i++){many.ctx.test.got();many.letters.push({id:100+i,received:false,item:7,gold:5,amount:2});many.advance(400000);await many.run();}assert.equal(many.ctx.test.got().length,10);assert.ok(many.ctx.test.got().at(-1).letters[0].items.includes('5 金幣'));}
 const throttled=fixture();await throttled.run();const before=throttled.calls.length;throttled.advance(5000);await throttled.run();assert.equal(throttled.calls.length,before);
 console.log('PASS: native claim-all and select-all-received/delete-selected only, paging, keep/delete setting, manual UI deferred, failures no mutation retry, timeout locked, role change protected, polling throttled');
})().catch(e=>{console.error(e);process.exitCode=1});
