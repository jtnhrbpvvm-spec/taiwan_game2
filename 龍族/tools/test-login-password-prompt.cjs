// 離線驗證登入 Profile 的儲存密碼設定；不開 Chrome、不讀真實帳密。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const root=require("node:path").resolve(__dirname,"../content/"+JSON.parse(require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../content/manifest.json"),"utf8")).version);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'raja-login-prefs-'));
let spawned=0;
const moduleStub={exports:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'login-browser.js'),'utf8')+'\nmodule.exports.prepareLoginProfile=prepareLoginProfile;',{
  module:moduleStub,__dirname:root,process:{env:process.env},URL,Buffer,console,setTimeout,clearTimeout,
  require(name){
    if(name==='child_process')return {spawn(exe,args){
      spawned++;
      const dir=args.find(a=>a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'Default','Preferences'),'utf8')).credentials_enable_service,false,'disable prompt before Chrome starts');
      assert(args.includes('--mute-audio'));
      assert(!args.some(a=>a.startsWith('--remote-debugging')),'normal login stays free of debugging flags');
      const p=new EventEmitter();p.pid=123;p.kill=()=>p.emit('exit',0);return p;
    }};
    if(name==='fs')return {...fs,existsSync:p=>String(p).endsWith('chrome.exe')||fs.existsSync(p)};
    return require(name);
  }
});
const {prepareLoginProfile,loginWithBrowser}=moduleStub.exports;
const pref=dir=>path.join(dir,'Default','Preferences');
(async()=>{
  try {
    const dir=path.join(temp,'account-a');
    prepareLoginProfile(dir);
    assert.equal(JSON.parse(fs.readFileSync(pref(dir))).credentials_enable_service,false);
    fs.writeFileSync(pref(dir),JSON.stringify({credentials_enable_service:true,profile:{name:'kept'},other:{value:7}}));
    const normalBrowser=path.join(temp,'personal','Default');fs.mkdirSync(normalBrowser,{recursive:true});
    fs.writeFileSync(path.join(normalBrowser,'Preferences'),'personal profile untouched');
    const login=loginWithBrowser({url:'https://example.invalid/',origin:'https://example.invalid',userDataDir:dir});
    assert.equal(spawned,1);login.cancel();await assert.rejects(login.promise,/取消/);
    const p=JSON.parse(fs.readFileSync(pref(dir)));assert.equal(p.credentials_enable_service,false);
    assert.equal(p.profile.name,'kept');assert.equal(p.other.value,7);
    assert.equal(fs.readFileSync(path.join(normalBrowser,'Preferences'),'utf8'),'personal profile untouched');
    // 每次重新建立的帳號 Profile 也套用；不依賴舊設定檔。
    prepareLoginProfile(path.join(temp,'account-b'));
    assert.equal(JSON.parse(fs.readFileSync(pref(path.join(temp,'account-b')))).credentials_enable_service,false);
    fs.writeFileSync(pref(dir),'broken json');
    const bad=loginWithBrowser({url:'https://example.invalid/',origin:'https://example.invalid',userDataDir:dir});
    await assert.rejects(bad.promise,/無法設定登入瀏覽器/);assert.equal(spawned,1);
    assert.equal(fs.readFileSync(pref(dir),'utf8'),'broken json','preserve malformed original rather than overwrite');
    console.log('PASS login password prompt: fresh/reused/recreated profiles, preference before spawn, preserved settings, isolated profile, invalid file protection');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
