// 從 class-buffs.js 擷取技能效果物件；只讀指定表格，不執行混在其中的戰鬥函式。
const fs=require('node:fs'),path=require('node:path');
const names=['SELF','TARGET','AREA_TARGET','ATTACK','AREA','PASSIVE','UTIL','UTIL_TARGET','oilArea'];
function skillTables(gameDir,oil,old=false){
  const src=fs.readFileSync(path.join(gameDir,'data/class-buffs.js'),'utf8');
  const body=names.map(name=>{
    const match=src.match(new RegExp('^\\s*const\\s+'+name+'\\s*=\\s*(\\{[\\s\\S]*?\\});','m'));
    if(!match){if(old)return 'const '+name+'={};';throw new Error('class-buffs.js 找不到技能效果表：'+name);}
    return 'const '+name+'='+match[1]+';';
  }).join('\n');
  // 這些資料表宣告後還有補正；只接受表格區內以資料表修改開頭的行。
  const end=src.search(/^\s*const handles=/m);
  if(end<0)throw new Error('class-buffs.js 找不到技能表區段結尾');
  const mutations=src.slice(0,end).split(/\r?\n/).filter(line=>
    /^\s*(?:Object\.assign\((?:SELF|TARGET|AREA_TARGET|ATTACK|AREA|PASSIVE|UTIL|UTIL_TARGET|oilArea),|delete\s+(?:SELF|TARGET|AREA_TARGET|ATTACK|AREA|PASSIVE|UTIL|UTIL_TARGET|oilArea)\[)/.test(line)
  );
  const tables=new Function('oil',[body,...mutations,'return {'+names.join(',')+'};'].join('\n'))(oil);
  // 攻擊時自動觸發的減益技能（2026-12-31 起）：編號與機率也直接讀遊戲
  const hit=src.match(/const ATTACK_PASSIVES=(\[[\d,]+\]),ATTACK_PASSIVE_RATE=([\d.]+)/);
  if(!hit&&/ATTACK_PASSIVES/.test(src)&&!old)throw new Error('class-buffs.js 的攻擊被動技能寫法有變，請更新 skill-tables.cjs');
  tables.attackPassives=new Set(hit?JSON.parse(hit[1]):[]);tables.attackPassiveRate=hit?+hit[2]:0;
  return tables;
}
module.exports={skillTables};
