const fs=require('node:fs'),crypto=require('node:crypto');
const version='1.0.73';
for(const base of ['content','android/content']){
 const dir=`${base}/${version}`;
 if(fs.existsSync(dir))throw Error('Version already exists');
 fs.cpSync(`${base}/1.0.72`,dir,{recursive:true});
 const file=dir+'/game-hook.js';let code=fs.readFileSync(file,'utf8');
 const anchor='  let lastBossTargetAt=0,bossTargetId=0;';
 if(!code.includes(anchor))throw Error('Boss anchor missing');
 code=code.replace(anchor,`  const BOSS_SEARCH_PAUSE_MS = 60000;
  let bossSearchHold = null;
  const bossSearchKey = (g) => JSON.stringify([g.state().character?.id ?? myName(), S.mapId, roomMetaNow()?.code]);
  const bossSearchPaused = (g) => !!bossSearchHold && bossSearchHold.key === bossSearchKey(g) && Date.now() < bossSearchHold.until;
  function pauseBossSearch(g, id) {
    const key = bossSearchKey(g);
    // 同一場持續打王不延長時間；找到新王才重新計時。
    if (bossSearchHold?.key === key && bossSearchHold.id === id) return;
    bossSearchHold = { key, id, until: Date.now() + BOSS_SEARCH_PAUSE_MS };
    log("已找到首領：暫停尋找 BOSS 1 分鐘，維持自動戰鬥");
  }
`+anchor);
 code=code.replace('    const bosses=liveBosses(me);\n    if(!bosses.length){bossTargetId=0;bossNativeFilter(g,[]);return false;}',`    if (bossSearchHold && bossSearchHold.key !== bossSearchKey(g)) {
      bossSearchHold = null; bossTargetId = 0; lastBossTargetAt = 0;
    }
    if (bossSearchPaused(g)) {
      seekPending = false; seekMissUntil = 0;
      const held = g.world?.entities?.get(bossSearchHold.id);
      // 只保留已找到的王；王死或暫時不在視野，也等滿一分鐘才找下一隻。
      const alive = Array.isArray(held) && held[1] === 1 && held[5] > 0 && held[10] === g.monsterKinds?.boss;
      bossNativeFilter(g, alive ? [held] : []);
      if (mode === "manual") autoOn();
      return true; // 不落到尋怪／seek，也不重新點王。
    }
    const bosses=liveBosses(me);
    if(!bosses.length){bossTargetId=0;bossNativeFilter(g,[]);return false;}`);
 code=code.replace('    if(target&&bosses.some(b=>b[0]===target[0])){\n      seekPending=false;', '    if(target&&bosses.some(b=>b[0]===target[0])){\n      pauseBossSearch(g, target[0]);\n      seekPending=false;');
 code=code.replace('    if(g.targetEntity(boss[0])===false)return false;','    if(g.targetEntity(boss[0])===false)return false;\n    pauseBossSearch(g, boss[0]);');
 code=code.replace('    if (at && (hold || !boss) && cheb(me, at) > reach && now - wbMoveAt > 4000) {','    if (!bossSearchPaused(g) && at && (hold || !boss) && cheb(me, at) > reach && now - wbMoveAt > 4000) {');
 const ui='    if (bossFirst && sup.huntBossMap && sup.huntBossMap !== S.mapId) return "不在優先BOSS的地圖，照一般自動戰鬥";';
 if(!code.includes(ui))throw Error('Boss status anchor missing');
 code=code.replace(ui,ui+'\n    if (bossFirst && bossSearchPaused(G())) return `已找到首領：暫停尋找 BOSS，剩 ${Math.ceil((bossSearchHold.until - Date.now()) / 1000)} 秒（自動戰鬥繼續）`;');
 fs.writeFileSync(file,code);
 const m=JSON.parse(fs.readFileSync(base+'/manifest.json'));m.version=version;
 for(const item of m.files){const bytes=fs.readFileSync(dir+'/'+item.path);item.size=bytes.length;item.sha256=crypto.createHash('sha256').update(bytes).digest('hex');if('version'in item)item.version=version;}
 fs.writeFileSync(base+'/manifest.json',JSON.stringify(m,null,2)+'\n');
}
let html=fs.readFileSync('index.html','utf8').replaceAll('1.0.72',version);
html=html.replace('修正優先打首領反覆重選同一隻王、干擾自動戰鬥的問題；首次選王後立即接回原本開啟的自動攻擊，維持補血與輔助施法，並保留中斷3秒恢復及世界王暫停跟隨。','找到首領後暫停尋找與切換 BOSS 1 分鐘，減少反覆追王位移；自動攻擊、補血與輔助施法照常，保留中斷3秒恢復及世界王暫停跟隨。');
fs.writeFileSync('index.html',html);
