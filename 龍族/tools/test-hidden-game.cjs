// 離線整合測試：不讀真實帳密、不開瀏覽器、不連遊戲伺服器。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const root = require("node:path").resolve(__dirname,"../content/"+JSON.parse(require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../content/manifest.json"),"utf8")).version);
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'raja-hidden-game-'));
const windows = [], sessions = new Map(), handlers = new Map(), listeners = new Map(), timers = new Map(), logins = [];
const menus = [];
const notifications = [];
const petWarnings = []; let petWarningAnswer = 0;
let timerId = 0;
class Window extends EventEmitter {
  constructor(options) {
    super(); this.options = options; this.bounds = { x: 0, y: 0, width: 1280, height: 760, ...options }; this.visible = options.show !== false;
    this.webContents = new EventEmitter(); this.messages = [];
    Object.assign(this.webContents, {
      send: (name, ...args) => { assert(!this.destroyed, 'send to destroyed window'); this.messages.push([name, ...args]); },
      setAudioMuted: v => { this.muted = v; }, setWindowOpenHandler() {},
      executeJavaScript: async () => {}, isCrashed: () => false,
    }); windows.push(this);
  }
  loadFile(file) { this.file = file; return Promise.resolve(); }
  loadURL(url) { this.url = url; return Promise.resolve(); }
  getBounds() { return this.bounds; } setBounds(b) { Object.assign(this.bounds, b); }
  setMenu(m) { this.menu = m; } setAutoHideMenuBar() {} setMenuBarVisibility() {} setTitle(t) { this.title = t; } getTitle() { return this.title ?? this.options?.title ?? ""; }
  isDestroyed() { return !!this.destroyed; } destroy() { this.destroyed = true; this.emit('closed'); }
  isVisible() { return this.visible; } isMinimized() { return false; }
  hide() { this.hideCalls = (this.hideCalls || 0) + 1; this.visible = false; }
  show() { this.visible = true; } showInactive() { this.visible = true; }
  focus() {} restore() {} setAlwaysOnTop() {} setIgnoreMouseEvents(on) { this.ignoresMouse=on; } setSkipTaskbar() {} setFocusable() {} setOpacity(v) { this.opacity = v; }
}
const app = new EventEmitter();
Object.assign(app, { getPath: () => temp, requestSingleInstanceLock: () => true, whenReady: () => ({ then: fn => fn() }), quit() {}, getAppMetrics:()=>[], isPackaged: false });
const electron = {
  app, BrowserWindow: Window, dialog: { showMessageBoxSync: (...args) => { petWarnings.push(args.at(-1)); return petWarningAnswer; } },
  ipcMain: { handle: (n,f) => { assert(!handlers.has(n)); handlers.set(n,f); }, on: (n,f) => listeners.set(n,f) },
  session: { fromPartition: id => {
    if (!sessions.has(id)) sessions.set(id, {
      id, getUserAgent: () => 'Chrome/1 Electron/33', setUserAgent() {}, protocol: { handle: () => { const s=sessions.get(id); assert(!s.patched,'duplicate protocol registration'); s.patched=true; } },
      clearStorageData: async () => {}, flushStorageData() {}, cookies: { set: async c => { sessions.get(id).cookiesImported.push(c); }, flushStore: async () => {} }, cookiesImported: [],
    }); return sessions.get(id);
  } },
  screen: { getPrimaryDisplay: () => ({ workArea: { x:0,y:0,width:1920,height:1080 } }) },
  Menu: { buildFromTemplate: items => {const m={ items, popup() {} };menus.push(m);return m;} },
  Tray: class extends EventEmitter { setToolTip() {} popUpContextMenu() {} },
  nativeImage: { createFromPath: () => ({ resize() { return this; } }) },
  Notification: class { static isSupported() { return true; } constructor(options) { this.options=options; } show() { notifications.push(this.options); } }, shell: {}, globalShortcut: { register() {}, unregisterAll() {} },
};
const accounts = {
  load() {}, all: () => Array.from({ length: 6 }, (_,i) => ({ id:`a${i}`, username:`user${i}`, label:`帳號${i}` })),
  find(id) { return this.all().find(a => a.id === id); }, password: () => '', remove() {}, vpnConf: () => '', setVpn() {}, netSpec: () => null, setNetIf() {},
};
function load(file) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8')+(file==='main.js'?'\nmodule.exports.petsForTest=pets;':''), {
    require(name) {
      if (name === 'electron') return electron;
      if (name === './accounts') return accounts;
      if (name === './companion') return createCompanion;
      if (name === './vpn') return { cleanupStale() {}, stopAll() {}, stop() {}, proxyOf: () => '', start: async () => '', parseConf() { throw new Error('test'); }, placeOf: () => '', interfaces: () => [], specLabel: () => '', test: async () => ({}) };
      if (name === './login-browser') return { findBrowser: () => true, loginWithBrowser: options => {
        let resolve, reject;
        const result = { promise: new Promise((a,b) => { resolve=a; reject=b; }), cancel: () => reject(new Error('cancelled')), done() {} };
        logins.push({ options, resolve, reject }); return result;
      } };
      return require(name.startsWith('./') ? path.join(root,name) : name);
    }, module, exports: module.exports, __dirname: root, process: { argv: ['node','test','--accounts'], env: { NODE_ENV: 'test' } }, console,
    setTimeout: (fn,ms) => { timers.set(++timerId,{fn,ms}); return timerId; }, clearTimeout: id => timers.delete(id),
    setInterval: (fn,ms) => { timers.set(++timerId,{fn,ms,interval:true}); return timerId; }, clearInterval: id => timers.delete(id),
    Buffer, Headers, Response, global: {},
  }, { filename:file });
  return module.exports;
}
const createCompanion = load('companion.js');
const mainFixture=load('main.js');
let manager = windows.find(w => w.file?.endsWith('accounts.html'));
const invoke = (name, id, sender = manager.webContents) => handlers.get(name)({sender}, id);
const emit = (name, win, value) => listeners.get(name)({sender:win.webContents}, value);
const info = () => invoke('accounts:list');
const game = id => windows.findLast(w => !w.destroyed && w.options.webPreferences?.session?.id === `persist:raja-acct-${id}`);
const petWindows = () => windows.filter(w => !w.destroyed && w.file?.endsWith(path.join('pet','index.html')));
const tick = () => new Promise(r => setImmediate(r));
(async () => {
  for (let i=0;i<5;i++) assert(!invoke('accounts:use',`a${i}`).error);
  assert.equal(info().pets.length,5);
  assert.equal(petWindows().length,5);
  assert.match(invoke('accounts:use','a5').error,/已取消/);
  assert.equal(info().pets.length,5); assert.equal(petWarnings.length,1);assert.match(petWarnings[0].detail,/連線不穩/);assert.match(petWarnings[0].detail,/效能不足/);
  petWarningAnswer=1;assert(!invoke('accounts:use','a5').error);assert.equal(info().pets.length,6);assert.equal(info().maxPets,null);assert.equal(petWindows().length,6);
  const warningCount=petWarnings.length;invoke('accounts:use','a5');assert.equal(petWarnings.length,warningCount,'already open pet needs no new warning');
  invoke('accounts:close','a5');petWarningAnswer=0;
  const count=windows.length;
  invoke('accounts:use','a0'); assert.equal(windows.length,count,'duplicate must reuse pet');
  for (let i=0;i<5;i++) {
    emit('game:state',game(`a${i}`), { status:'ingame',character:{name:`角色${i}`,level:i+10},sex:i%2,gear:[i,0,0,0,0], colors:[i,1],lastHuntMap:{id:`hunt${i}`,name:`狩獵區${i}`} });
    const p=petWindows()[i];
    assert.equal(p.messages.findLast(m=>m[0]==='pet:state')[1].name,`角色${i}`);
    assert.equal(p.messages.findLast(m=>m[0]==='pet:look')[1].gear[0],i);
  }
  assert.equal(new Set(info().pets.map(p=>p.character)).size,5);
  const focusPet=petWindows()[0];
  emit('pet:menu',focusPet);
  // 右鍵選單有分類（子選單），往下找
  const findItem=(items,label)=>{for(const it of items||[]){if(it.label===label)return it;const sub=Array.isArray(it.submenu)?it.submenu:it.submenu?.items;const f=findItem(sub,label);if(f)return f;}};
  const focusItem=findItem(menus.at(-1).items,'專注模式（滑鼠穿過桌寵）');
  assert(findItem(menus.at(-1).items,'桌寵設定'),'pet menu has 桌寵設定 group');
  focusItem.click({checked:true});assert.equal(focusPet.ignoresMouse,true);
  const oldNotices=notifications.length;
  const oldMessages=focusPet.messages.length;
  emit('game:auto-log',game('a0'),{text:'補給完成，測試專注模式通知'});
  assert.equal(notifications.length,oldNotices,'focus mode must not replace hidden text with desktop notifications');
  assert.equal(focusPet.messages.length,oldMessages,'focus mode must not show notice text');
  emit('pet:interactive',focusPet,true);
  assert.equal(focusPet.ignoresMouse,false,'Ctrl hover must allow clicks even in focus mode');
  assert.equal(petWindows()[1].ignoresMouse,true,'other pets remain unchanged');
  emit('pet:interactive',focusPet,false);assert.equal(focusPet.ignoresMouse,true,'releasing Ctrl restores pass-through');
  emit('pet:interactive',game('a0'),true);assert.equal(focusPet.ignoresMouse,true,'only pet renderer may change hit testing');
  focusItem.click({checked:false});
  emit('pet:interactive',focusPet,true);assert.equal(focusPet.ignoresMouse,false,'normal interaction works after focus is disabled');
  emit('pet:interactive',focusPet,false);
  emit('pet:menu',petWindows()[0]);
  findItem(menus.at(-1).items,'練功整合設定…').click();
  const auto=windows.find(w=>w.file?.endsWith('team.html'));
  invoke('training:open','auto',auto.webContents);
  await invoke('settings:call',{...invoke('settings:context',undefined,auto.webContents),method:'set',args:[{supply:{enabled:true,hpMin:5,hpTo:20,hpItem:4007,mpItem:4010,huntMap:'hunt2'}}]},auto.webContents);
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.enabled,true);
  assert.equal(invoke('auto:get',undefined,game('a1').webContents).settings.supply.enabled,false);
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.hpItem,4007);
  assert.equal(invoke('auto:get',undefined,game('a1').webContents).settings.supply.hpItem,0);
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.huntMap,'hunt2');
  assert.equal(invoke('auto:get',undefined,game('a1').webContents).settings.supply.huntMap,'');
  assert.equal(invoke('auto:get',undefined,game('a1').webContents).lastHuntMap.id,'hunt1');
  assert(fs.existsSync(path.join(temp,'pet-settings-a0.json')));

  const pool=mainFixture.petsForTest;
  const avatar=id=>petWindows().find(w=>pool.get(id)?.owns(w.webContents));
  const hidden=avatar('a1'),visible=avatar('a0'),originalGame=game('a1');
  const originalSettings=fs.readFileSync(path.join(temp,'pet-settings-a1.json'),'utf8');
  assert(!invoke('accounts:visible',{id:'a1',on:false}).error);
  assert.equal(pool.get('a1').hidden(),true);assert.equal(hidden.opacity,0);assert.equal(hidden.hideCalls,undefined,'hide() breaks mousedown after re-show');assert.equal(hidden.ignoresMouse,true);
  assert.equal(invoke('pet:pointer',undefined,hidden.webContents).visible,false);
  emit('pet:interactive',hidden,true);assert.equal(hidden.ignoresMouse,true);
  assert(!invoke('accounts:show-game','a1').error);
  assert.equal(pool.get('a1').hidden(),true,'game button preserves intentional hiding');
  assert.equal(hidden.opacity,0);assert.equal(hidden.ignoresMouse,true);
  assert.equal(game('a1'),originalGame);assert.equal(originalGame.visible,true);assert.equal(originalGame.muted,true);
  assert(!invoke('accounts:show-game','a1').error);
  assert.equal(originalGame.visible,true,'repeated game button focuses rather than hides');assert.equal(hidden.opacity,0);
  assert.equal(pool.get('a0').hidden(),false);assert.equal(visible.visible,true);
  assert.equal(invoke('accounts:show-game','a1',game('a0').webContents).error,'not allowed');
  assert(!invoke('accounts:visible',{id:'a1',on:true}).error);
  assert.equal(hidden.opacity,1);assert.equal(hidden.hideCalls,undefined);assert(hidden.messages.some(m=>m[0]==='pet:mouse-reset'));
  emit('pet:interactive',hidden,true);assert.equal(hidden.ignoresMouse,false,'explicit show restores normal interaction');
  emit('pet:interactive',hidden,false);assert.equal(hidden.ignoresMouse,true);
  assert.equal(fs.readFileSync(path.join(temp,'pet-settings-a1.json'),'utf8'),originalSettings,'game-only action does not change training settings');
  assert(!invoke('accounts:show-game','a1').error);assert.equal(hidden.visible,true,'visible pets remain visible');
  console.log('PASS hidden/visible game-only open, repeated open, renderer isolation, explicit avatar show and mouse interaction');

  // 網頁偽造管理操作不會開新視窗。
  assert(invoke('accounts:use','a5',game('a0').webContents).error);
  invoke('accounts:show-game','a0'); assert.equal(game('a0').muted,true);
  invoke('accounts:login','a0'); invoke('accounts:login','a1');
  assert.notEqual(logins[0].options.userDataDir,logins[1].options.userDataDir);
  logins[0].resolve({cookies:[{domain:'play.17raja.com',name:'token',value:'fixture'}],local:{'idle:profileLogin':JSON.stringify({username:'user0'})}});
  logins[1].resolve({cookies:[{domain:'play.17raja.com',name:'token',value:'wrong'}],local:{'idle:profileLogin':JSON.stringify({username:'user0'})}});
  await tick(); await tick();
  assert.equal(sessions.get('persist:raja-acct-a0').cookiesImported.length,1);
  assert.equal(sessions.get('persist:raja-acct-a1').cookiesImported.length,0,'wrong login rejected');
  const storage={sender:game('a0').webContents}; listeners.get('game:pending-storage')(storage);
  assert(storage.returnValue.local['idle:profileLogin']);
  const other={sender:game('a1').webContents}; listeners.get('game:pending-storage')(other); assert.equal(other.returnValue,null);
  const old=game('a2'); invoke('accounts:close','a2'); assert(old.destroyed);
  assert(!info().pets.some(p=>p.accountId==='a2'));
  invoke('accounts:use','a5'); assert.equal(info().pets.length,5);
  // 同一帳號關閉後可重新建立；不會重複註冊 Session protocol。
  invoke('accounts:close','a5'); invoke('accounts:use','a2');
  const savedRoster=fs.readFileSync(path.join(temp,'active-pets.json'),'utf8');
  assert.deepEqual(JSON.parse(savedRoster),['a0','a1','a3','a4','a2']);
  for (const id of ['a0','a1','a2','a3','a4']) invoke('accounts:close',id);
  assert.equal(petWindows().length,0); assert.equal([...timers.values()].filter(t=>t.interval).length,0);
  for(const w of windows)if(!w.destroyed)w.destroy();
  windows.length=0;handlers.clear();listeners.clear();
  fs.writeFileSync(path.join(temp,'active-pets.json'),savedRoster);
  load('main.js'); manager=windows.find(w=>w.file?.endsWith('accounts.html'));
  assert.equal(info().pets.length,1,'restart opens only the first account as configured');
  for (const id of ['a1','a2','a3','a4']) invoke('accounts:use',id);
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.enabled,true,'restart preserves account auto settings');
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.mpItem,4010,'restart preserves selected potion');
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).settings.supply.huntMap,'hunt2','restart preserves selected hunting map');
  assert.equal(invoke('auto:get',undefined,game('a0').webContents).lastHuntMap.id,'hunt0','restart restores hunting history');
  for(const id of ['a0','a1','a2','a3','a4'])invoke('accounts:close',id);
  console.log('PASS: unlimited pet count with sixth-pet confirmation/cancel, duplicate prevention, five character/appearance routes, login isolation, wrong-account rejection, per-window permissions, mute, close/reopen, restart restores roster and per-account auto settings, timer cleanup');
})().catch(e => { console.error(e); process.exitCode=1; });
