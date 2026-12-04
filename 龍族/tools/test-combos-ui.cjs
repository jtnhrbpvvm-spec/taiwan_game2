"use strict";
const { app, BrowserWindow, ipcMain } = require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=require("node:path").resolve(__dirname,"../content/"+JSON.parse(require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../content/manifest.json"),"utf8")).version),out=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"raja-combo-ui-"));
fs.mkdirSync(out,{recursive:true});app.setPath("userData",path.join(out,"profile"));
app.commandLine.appendSwitch("mute-audio");
app.on("window-all-closed",()=>{});
const clone=v=>JSON.parse(JSON.stringify(v)),views=new Map(),writes=[],pets=new Map();
function idle(id) {
  const name=id==="A"?"防護罩":"強力防護罩",skill=id==="A"?3:4;
  const q={slot:0,id:skill,name,icon:null,ally:true,attack:false,group:"保護",groupId:21};
  return {combos:{available:true,slots:1,pairs:[[54,36]],skills:[54,45,36].map(id=>({id,name:String(id),mainReason:"",subReason:id===54?"多波大招只能當主技能":"",description:[]})),compatible:[[54,[45,36]],[45,[36]],[36,[45]]]},ready:true,connected:true,missing:[],graphics:"auto",effects:"auto",sound:{on:false,volume:50},music:{on:false,volume:50},shake:false,potionAt:40,
    potionChoices:{hp:[],mp:[]},potionPriority:{hp:0,mp:0},quickAutoOff:true,party:[id==="A"?"B":"A"],quick:[q],quickAll:[skill,...Array(11).fill(0)],
    learned:[{...q,kind:"魔法",type:"保護"}],skillSets:Array(6).fill(null),conflictsFixed:[],
    upkeep:{hold:false,allySupport:"party",allySupportNew:true,repair:null,pickupMin:0,expLock:false,sell:false,sellRarity:1,rules:[0,...Array(11).fill(4)],allyTargets:Array(12).fill(""),newOptions:true,castStyle:0,follow:"",followRange:6,followStay:false},
    support:{name:id,allySupport:"party",party:[id==="A"?"B":"A"],roomCode:"p1",line:0}};
}
function auto(id) {
  return {settings:{supply:{enabled:false,town:"town"+id,huntMap:"map"+id,huntMob:0,hpMin:id==="A"?5:17,hpTo:30,mpMin:0,mpTo:0,ammoMin:0,ammoTo:0,hpItem:0,mpItem:0},fuse:Array.from({length:3},()=>({enabled:false,count:5})),revive:{enabled:true,supply:true,spot:true,rest:true},repair:{enabled:true},alloc:{enabled:false,ratio:{},target:null,history:[]}},
    towns:[{mapId:"townA",name:"A城",nation:3},{mapId:"townB",name:"B城",nation:4}],nation:id==="A"?3:4,huntMaps:[{id:"mapA",name:"A圖",levelMin:1,levelMax:9,monsters:[]},{id:"mapB",name:"B圖",levelMin:10,levelMax:20,monsters:[]}],potions:{hp:[],mp:[]},connected:true,supplyOk:true,fuseOk:true,char:null,allocTarget:{},log:[]};
}
for(const id of ["A","B"]) {
  const states={idle:idle(id),auto:auto(id),life:{name:id,status:"ingame",town:true,gold:1000,cfg:{enabled:false,skill:id==="A"?27:33,mode:"best",recipe:0,count:0,buy:false,chain:true,useUp:false,fuse:true},now:{life:[],have:{},made:0},log:[]},
    dismantle:{name:id,status:"ingame",cfg:{enabled:false,freeSlots:id==="A"?7:13,rarities:[true,false,false,false],parts:{weapon:true,armor:true,acc:false}},bag:{ok:true,items:[],free:60},log:[]}};
  pets.set(id,{accountId:id,info:()=>({accountId:id,character:id,label:id,status:"ingame",paused:false,trainMode:"hunt"}),
    settingsKind:sender=>views.get(sender)?.kind||null,
    supportInfo:async()=>({...clone(states.idle.support),ready:true,connected:true,skills:states.idle.quick.map(q=>({...q,enabled:(states.idle.upkeep.rules[q.slot]??4)!==4,target:states.idle.upkeep.allyTargets[q.slot]}))}),
    settingsCall:async(kind,method,...args)=>{
      if(method==="share")return {available:false};
      if(method==="set"&&args[0]==="combos")states.idle.combos.pairs=clone(args[1].pairs);
      if(method==="set"){writes.push({id,kind,args:clone(args)});if(kind==="auto")states.auto.settings=clone(args[0]);else if(kind==="idle"&&args[0]==="rule")states.idle.upkeep.rules[args[1].slot]=args[1].rule;else if(kind!=="idle")states[kind].cfg=clone(args[0]);}
      return clone(states[kind]);
    },states});
}
const router=require(path.join(root,"settings-router.js"))({pets,owner:({sender})=>views.has(sender)?pets.get("A"):null});
ipcMain.handle("settings:context",e=>router.context(e.sender));
ipcMain.handle("settings:select",(e,id)=>router.select(e.sender,id));
ipcMain.handle("settings:call",(e,r)=>router.call(e.sender,r));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(win,expression) {for(let i=0;i<80;i++){if(await win.webContents.executeJavaScript(expression))return;await wait(50);}throw Error("UI timeout: "+expression);}
async function select(win,id) {
  await win.webContents.executeJavaScript(`(()=>{const s=document.getElementById('settings-pet');s.value=${JSON.stringify(JSON.stringify(id))};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(win,`document.body.dataset.petSettingsReady==='true'&&document.getElementById('settings-pet').value===${JSON.stringify(JSON.stringify(id))}&&!document.getElementById('settings-pet').disabled`);
  await wait(80);
}
app.whenReady().then(async()=>{
  try {
    for(const kind of ["idle"]) {
      const win=new BrowserWindow({show:false,width:720,height:1000,webPreferences:{offscreen:true,backgroundThrottling:false,preload:path.join(root,"settings-preload.js"),additionalArguments:["--raja-settings="+kind]}});
      win.webContents.setAudioMuted(true);
      win.webContents.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith("file:")&&!d.url.startsWith("data:")}));
      views.set(win.webContents,{kind});
      const errors=[];win.webContents.on("console-message",(_e,level,msg)=>{if(level>=3){errors.push(msg);console.error(msg)}});
      const run=async js=>{try{return await win.webContents.executeJavaScript(js);}catch(e){throw Error(js+"\n"+e.message)}};
      await win.loadFile(path.join(root,"ui",kind+".html"));
      await until(win,"document.body.dataset.petSettingsReady==='true'&&!!document.getElementById('settings-pet')");
      if(kind==="auto")await run("document.getElementById('hp-min').value=999");
      await select(win,"B");
      if(kind==="idle") {
        await run("document.querySelector('[data-tab=idle]').click()");
        assert.equal(await run("document.getElementById('tab-idle').hidden"),false);
        assert.equal(await run("document.querySelectorAll('#comboRows select').length"),2);
        assert.equal(await run("[...document.querySelectorAll('#comboRows select')[0].options].some(o=>o.value==='54')"),true);
        assert.equal(await run("[...document.querySelectorAll('#comboRows select')[1].options].some(o=>o.value==='54')"),false);
        await run("document.getElementById('comboMage').click()");
        const nativeRestrictions=clone(pets.get('B').states.idle.combos);
        nativeRestrictions.skills.find(m=>m.id===45).subReason='遊戲新增的副招限制';
        nativeRestrictions.compatible.find(p=>p[0]===54)[1]=[36];
        await run(`renderCombos({...snap,combos:${JSON.stringify(nativeRestrictions)}})`);
        assert.equal(await run("[...document.querySelectorAll('#comboRows select')[1].options].some(o=>o.value==='45')"),false,'refresh native restrictions while editing');
        await run("renderCombos(snap,true)");
        await run("document.getElementById('comboMage').click();document.getElementById('comboSave').click()");
        await until(win,"document.getElementById('comboMsg').textContent.includes('已儲存')");
        assert.deepEqual(writes.find(w=>w.args[0]==='combos').args[1],{pairs:[[54,36]],expected:[[54,36]]});
        await run("document.getElementById('comboSection').scrollIntoView()");
        await run("document.querySelector('[data-tab=idle]').click();document.getElementById('comboSection').scrollIntoView()");await wait(700);fs.writeFileSync(path.join(out,'combo-ui.png'),(await win.webContents.capturePage()).toPNG());
        await run("document.getElementById('comboMage').click()");
        const notes=await run("document.querySelector('#skills .cross-note').textContent");
        assert.match(notes,/此技能會覆蓋 A 的「防護罩」/);
        await run("document.querySelector('#quickBar button').click()");
        assert.match(await run("document.getElementById('pickList').textContent"),/此技能會覆蓋 A/);
        assert.equal(await run("document.getElementById('picker').hidden"),false);
        await run("document.getElementById('pickClose').click();document.getElementById('peerSupport').scrollIntoView()");
        await wait(250);
        fs.writeFileSync(path.join(out,"support-overlap-current.png"),(await win.webContents.capturePage()).toPNG());
        await run("document.querySelector('#skills .rules button[aria-checked=false]').click()");
      }
      if(kind==="auto") {
        assert.equal(await run("document.getElementById('hp-min').value"),"17");
        assert.equal(await run("document.getElementById('sup-hunt').value"),"mapB");
        assert.equal(await run("document.getElementById('sup-town').value"),"townB");
        await run("document.getElementById('hp-min').value=19;document.getElementById('save').click()");
      }
      if(kind==="life") {
        assert.equal(await run("document.getElementById('skill').value"),"33");
        await run("document.getElementById('count').value=7;document.getElementById('stop').disabled=false;document.getElementById('stop').click()");
      }
      if(kind==="dismantle") {
        assert.equal(await run("document.getElementById('free').value"),"13");
        await run("document.getElementById('free').value=15;document.getElementById('save').click()");
      }
      await wait(150);
      assert.ok(writes.some(w=>w.id==="B"&&w.kind===kind),"write routed to B: "+kind);
      assert.equal(writes.filter(w=>w.id==="A").length,0,"never modify A while editing B");
      await select(win,"A");
      if(kind==="idle") {
        assert.equal(await run("document.getElementById('picker').hidden"),true);
        assert.equal(await run("document.getElementById('comboMsg').textContent"),"");
        assert.ok(await run("!document.getElementById('peerSupport').textContent.includes('A：')"));
      }
      assert.deepEqual(errors,[],kind+" page errors");
      win.destroy();console.log("PASS settings UI: "+kind);
    }
    assert.equal(pets.get("A").states.auto.settings.supply.hpMin,5);
    
    fs.writeFileSync(path.join(out,"writes.json"),JSON.stringify(writes,null,2));
    app.exit(0);
  }catch(e){console.error(e);app.exit(1);}
});
