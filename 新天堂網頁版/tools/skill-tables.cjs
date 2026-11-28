// 從遊戲的 data/class-buffs.js 取出技能效果表（SELF／TARGET／AREA_TARGET／ATTACK／AREA／PASSIVE／UTIL…），
// 用來在小百科說明技能作用。只取表格本身，不執行戰鬥程式。
const fs=require('node:fs'),path=require('node:path');
function skillTables(gameDir,oil){
  const src=fs.readFileSync(path.join(gameDir,'data/class-buffs.js'),'utf8');
  const a=src.indexOf(' const SELF={'),b=src.indexOf(' const handles=');
  if(a<0||b<0)throw new Error('class-buffs.js 結構變了，找不到技能效果表');
  let body=src.slice(a,b);
  // 表格中間夾著的函式宣告（例如 active/sum）不會出現在這段；保險起見去掉 let／函式行
  body=body.split('\n').filter(l=>!/^\s*(let |function )/.test(l)).join('\n');
  const fn=new Function('oil',body+'\nreturn {SELF,TARGET,AREA_TARGET,ATTACK,AREA,PASSIVE,UTIL,UTIL_TARGET,oilArea};');
  return fn(oil);
}
module.exports={skillTables};
