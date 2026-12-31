// 依遊戲程式（player-skills.js、player-ability-rules.js、class-buffs.js、island-combat.js）把每個技能整理成「作用」與「公式」。
// 數字直接讀遊戲資料；寫死的說明都標了出處函式，遊戲改版時要回來對照。
const HEAL=/治癒|恢復|體力回復|生命的祝福/;
const ELEMENT={1:'地',2:'火',4:'水',8:'風'}; // player-ability-rules.js element()：只有這四種有屬性抗性計算
const sec=s=>s>=3600?(+(s/3600).toFixed(1))+' 小時':s>=60?(+(s/60).toFixed(1))+' 分鐘':s+' 秒';

// class-buffs.js 以外處理、或效果寫在程式裡的技能
const SPECIAL={
  87:s=>[`讓目標暈眩，無法行動 ${sec(s.duration)}。`],
  108:()=>['近戰一擊：傷害 ＝ 武器傷害（小）× 2 ＋ 近戰加成。要先通過近戰命中判定。'],
  132:()=>['需要裝備弓，一次消耗 3 支箭連射 3 箭。','每箭傷害 ＝ 1～武器傷害（小）＋ 遠攻加成，每箭各自判定命中。'],
  187:()=>['連擊 3 下，每下傷害 ＝ 1～武器傷害（小）＋ 近戰加成。要先通過近戰命中判定。'],
  207:()=>['魔法傷害 ＝ SP × 3.8 ＋ 5，之後照一般攻擊魔法套用魔攻加成、暴擊與怪物魔防。'],
  218:()=>['傷害 ＝（最大 HP − 目前 HP）÷ 5（捨去小數）。血越少打越痛。'],
  229:s=>[`命中後 90% 機率附加流血：每秒 ⌊等級 ÷ 2⌋ ＋ 6 傷害，持續 ${sec(s.duration)}。`,'裝備雙斧時再 90% 機率疊加一層，每秒傷害減半。'],
  192:()=>['命中後依成功率再讓目標暈眩 4 秒。'],
  208:s=>[`命中後依成功率再讓目標暈眩 ${sec(s.duration)}。`],
  63:s=>[`在腳下產生治癒區域（持續 ${sec(s.duration)}），每 4 秒為範圍內的自己、隊友與召喚獸回復 3 HP。`],
  205:s=>[`在腳下產生燃燒立方（持續 ${sec(s.duration)}），每 4 秒對範圍內怪物造成 ${s.damage[0]||10} 點火屬性魔法傷害（套用魔攻、暴擊、魔防）。`,'站在立方內時火屬性抗性 +30。'],
  210:s=>[`在腳下產生地裂立方（持續 ${sec(s.duration)}），每 4 秒對範圍內怪物造成 ${s.damage[0]||10} 點地屬性魔法傷害（套用魔攻、暴擊、魔防）。`,'站在立方內時地屬性抗性 +30。'],
  215:s=>[`在腳下產生衝擊立方（持續 ${sec(s.duration)}），每 4 秒讓範圍內怪物暈眩 1 秒。`,'站在立方內時風屬性抗性 +30。'],
  220:s=>[`在腳下產生和諧立方（持續 ${sec(s.duration)}），每 4 秒：自己在範圍內回復 25 HP、5 MP；範圍內怪物 MP −5 並受到 25 點傷害。`],
  225:()=>['對周圍所有怪物造成 50 點傷害，並把牠們的仇恨拉到自己身上。'],
  119:()=>['被動：防禦 AC −2、魔防 +10。'],
  233:()=>['被動：近戰命中時 17% 機率追加 max(2, 等級 − 43) 點傷害。'],
  234:()=>['被動：近戰命中時 2% 機率追加 max(2, 等級 − 43) × 2 點傷害。'],
  235:()=>['被動：學會後可以雙手各拿一把斧頭（目前沒有額外數值效果）。'],
  236:()=>['被動：傷害減免 ＋ ⌊−AC ÷ 10⌋（防禦越好減免越多）。'],
  237:()=>['被動：HP 低於 40% 時，受到近戰攻擊有 10% 機率完全反彈這次傷害。'],
  238:()=>['被動：HP 低於 40% 時，受到遠程攻擊有 10% 機率完全反彈這次傷害。'],
  239:()=>['被動：HP 低於 40% 時，受到魔法攻擊有 10% 機率完全反彈這次傷害。'],
  98:s=>[`持續 ${sec(s.duration)}：近戰命中時 10% 機率讓目標中毒，每 3 秒 5 點，持續 9 秒（共 3 次）。`],
  102:s=>[`持續 ${sec(s.duration)}：近戰（非弓）普攻 33% 機率傷害 × 1.5。`],
  104:s=>[`持續 ${sec(s.duration)}：不會中毒。`],
  138:s=>[`持續 ${sec(s.duration)}：地、火、水、風四種屬性抗性各 +10。`],
  147:s=>[`持續 ${sec(s.duration)}：自己精靈屬性的抗性 +50。`],
  171:s=>[`持續 ${sec(s.duration)}：妖精近戰普攻 33% 機率傷害 × 1.5。`],
  175:s=>[`持續 ${sec(s.duration)}：妖精近戰普攻固定打出武器最大傷害。`]
};
const SELF_KEY={
  ac:v=>`防禦 AC ${v>0?'+':''}${v}${v>0?'（變差）':''}`,red:v=>v==='reductionArmor'?'傷害減免 ＋ ⌊(等級 − 50) ÷ 5⌋ ＋ 1':`傷害減免 +${v}`,
  dmg:v=>`近戰傷害 +${v}`,hit:v=>`近戰命中 +${v}`,bow:v=>`遠攻傷害 +${v}`,bowHit:v=>`遠攻命中 +${v}`,dodge:v=>`迴避 +${v}`,
  mpr:v=>`魔力回復 +${v}`,hpr:v=>`體力回復 +${v}`,mr:v=>`魔防 +${v}`,sp:v=>`魔攻 SP +${v}`,
  stats:v=>Object.entries(v).map(([k,n])=>({str:'力量',dex:'敏捷',con:'體質',wis:'精神',int:'智力',cha:'魅力'}[k]+(n>0?' +':' ')+n)).join('、'),
  speed:v=>({haste:'加速：攻擊與移動速度提升（和自我加速藥水相同）',brave:'勇敢：攻擊速度提升（和勇敢藥水相同）',elfBrave:'攻擊速度提升（和精靈餅乾相同）'}[v]||'速度提升'),
  counterMagic:()=>'擋下下一次怪物的魔法攻擊（擋完就消失）',immune:()=>'受到的傷害減半',barrier:()=>'完全不受傷害（持續期間）',
  spirit:()=>'最大 HP、MP 各 +20%',counter:v=>`受到近戰攻擊時 ${Math.round(v*100)}% 機率把這次傷害完全反彈給對方`,
  burning:()=>'下一次近戰命中追加 10 點傷害',mortal:()=>'受傷時 23% 機率把同樣的傷害反彈給對方',
  gigantic:()=>'最大 HP ＋ 基礎最大 HP × 等級 ÷ 2 %',light:()=>'照亮周圍',weight:v=>`負重上限 × ${v}`,
  spikes:()=>'受到近戰攻擊時 10% 機率損壞對方武器（怪物傷害 −1，最多疊到 −5）',bowDodge:v=>`裝備盾牌時，${v}% 機率擋下遠程攻擊`,
  reflect:v=>`受到魔法攻擊時 ${Math.round(v*100)}% 機率把傷害反彈給對方（反彈一次後效果結束）`,
  status:v=>Object.entries(v).map(([k,n])=>({freeze:'冰凍',stun:'暈眩',stone:'石化',sleep:'睡眠'}[k]||k)+'抗性 +'+n).join('、')
};
const TARGET_KEY={
  dot:v=>`中毒：每 ${v[1]/1000} 秒受到 ${v[0]} 點傷害`,slow:()=>'緩速：怪物攻擊間隔變成 1.33 倍',stun:()=>'無法行動',
  mobDmg:v=>`怪物打你的傷害 −${v}`,silence:()=>'不能施放魔法',root:()=>'不能移動',
  armorBreak:()=>'破壞盔甲：你近戰命中時追加 ⌊等級 ÷ 2⌋ ＋ 5 點傷害',blind:()=>'目盲：怪物命中 −10、視野縮小，正在準備的攻擊被打斷',
  weaponBreak:()=>'損壞武器：怪物傷害 −1（可疊到 −5，永久）',decay:()=>'怪物不能喝藥水',focus:()=>'標記目標，隊友會一起集中攻擊',
  elementDown:v=>`目標對應你精靈屬性的抗性 −${v}`,erase:()=>'魔防減半、打斷施法；你下一次攻擊魔法判定後消耗',
  ac:v=>`怪物防禦變差（AC +${v}），比較容易打中`,dodge:v=>`怪物迴避 ${v}`,stats:v=>Object.entries(v).map(([k,n])=>({str:'力量',dex:'敏捷',con:'體質',wis:'精神',int:'智力'}[k]+' '+n)).join('、')
};
const UTIL_TEXT={
  teleport:'隨機瞬間移動到 200 格內可以站的地方（禁止瞬移的地圖不能用）。',cure:'解除自己的中毒。',purify:'解除中毒',
  sense:'查看目標目前的體力與等級。',turnUndead:'對不死系怪物依成功率直接擊殺，其他怪物沒有效果。',drain:'依成功率從目標吸取 5～14 MP（不超過目標剩餘 MP）。',
  mp2:'立刻回復 2 MP（通常搭配 HP 換 MP 使用）。',mp15:'立刻回復 15 MP。',invisible:'隱身；攻擊或施法會現形。',
  bringStone:'把黑魔石提煉成更高一級（有失敗機率，失敗會碎掉）。',poly:'打開變身卡冊選擇變身。',detect:'讓 14 格內隱形或躲藏的怪物現形 16 秒。',
  tame:'迷魅一隻怪物當召喚獸（可馴服、且等級不高於自己）。',zombie:'把 20 秒內、5 格內倒下的怪物變成殭屍召喚獸。',
  summon:'召喚召喚獸：依等級決定種類（32 級以下哈柏哥布林，之後每 4 級換一種，52 級以上魔熊）；可召喚數量 ＝ 魅力 ＋ 6 的額度，每隻佔 6。戴召喚控制戒指可自己選種類。',
  release:'解除身邊的屬性精靈。',elemental:'召喚自己屬性的精靈（佔 7 額度），1 小時後消失。',greater:'召喚自己屬性的強力精靈，1 小時後消失。',
  resurrect:'復活倒下的隊友（需要連上多人伺服器才有其他玩家可以復活）。',clan:'與血盟成員互相傳送（需要連上多人伺服器）。',
  enchant:'把目前裝備的武器強化 +1（最高到 +6）。',mother:'直接傳送到妖精森林世界樹。'
};

function describe(s,{T,meta,oilSkills}){
  const fx=[],formula=[];let kind='';
  const m=meta[s.id]||{};const element=ELEMENT[m.attr];
  const d=s.damage||[0,0,0];
  const durText=s.duration?`持續 ${sec(s.duration)}。`:'';
  if(oilSkills[s.id]?.description){fx.push(oilSkills[s.id].description);kind=s.target==='attack'||T.ATTACK[s.id]||T.oilArea[s.id]?'攻擊技能':T.PASSIVE[s.id]?'被動技能':'輔助技能';
    if(T.ATTACK[s.id]||T.oilArea[s.id])formula.push('單擊傷害 ＝ 武器基礎傷害（大小型目標不同）＋ 4 ＋ 近戰加成，要先通過近戰命中判定。'+(T.oilArea[s.id]?` 範圍技最多打 ${T.oilArea[s.id].limit} 隻，每隻 × ${T.oilArea[s.id].scale}。`:''));
    return {kind,fx,formula};}
  if(T.attackPassives?.has(s.id)){kind='被動技能';
    const parts=Object.entries(T.TARGET[s.id]||{}).map(([k,v])=>TARGET_KEY[k]?.(v)).filter(Boolean);
    fx.push(`被動：學會後每次攻擊有 ${+(T.attackPassiveRate*100).toFixed(2)}% 機率觸發，沒打中也算，對 BOSS 同樣有效，不消耗 HP、MP 或材料。`,`${parts.join('；')}。${durText}`);
    return {kind,fx,formula};}
  if(s.description&&/^被動。/.test(s.description)){kind='被動技能';fx.push(s.description);return {kind,fx,formula};}
  if(T.PASSIVE[s.id]){kind='被動技能';fx.push(...(SPECIAL[s.id]?.(s)||['被動技能，學會後自動生效。']));return {kind,fx,formula};}
  if(T.UTIL[s.id]){kind='功能技能';const k=T.UTIL[s.id];fx.push(k==='purify'?(s.id===37?'解除中毒與石化（木乃伊的詛咒）。':'解除中毒。'):UTIL_TEXT[k]||'功能型技能。');
    if(['turnUndead','drain'].includes(k))formula.push(statusFormula(m));return {kind,fx,formula};}
  if(T.AREA[s.id]){kind='範圍技能';fx.push(...(SPECIAL[s.id]?.(s)||[]));if(s.area)fx.push(`範圍：周圍 ${s.area} 格。`);return {kind,fx,formula};}
  if(T.ATTACK[s.id]){kind='攻擊技能';fx.push(...(SPECIAL[s.id]?.(s)||['攻擊技能。']));return {kind,fx,formula};}
  const self=T.SELF[s.id],target=T.TARGET[s.id]||T.AREA_TARGET[s.id];
  if(self){kind='輔助技能';
    if(SPECIAL[s.id])fx.push(...SPECIAL[s.id](s));
    else{const parts=Object.entries(self).map(([k,v])=>SELF_KEY[k]?.(v)).filter(Boolean);fx.push((parts.length?parts.join('；'):'增益狀態')+'。'+durText);}
    if(s.target==='buff'&&s.duration>0)fx.push('可以對隊友或召喚獸施放（點選對方後施放，按 SELF 改回自己）。');
    return {kind,fx,formula};}
  if(target){kind=T.AREA_TARGET[s.id]?'範圍控制':'對怪物負面效果';
    const parts=Object.entries(target).map(([k,v])=>TARGET_KEY[k]?.(v)).filter(Boolean);
    fx.push((parts.length?parts.join('；'):'負面狀態')+'。'+durText);
    if(T.AREA_TARGET[s.id])fx.push(`對自己周圍 ${s.area||3} 格內所有怪物各自判定。`);
    formula.push(statusFormula(m,s.id));return {kind,fx,formula};}
  if(SPECIAL[s.id]){kind=s.id===87?'對怪物負面效果':'攻擊技能';fx.push(...SPECIAL[s.id](s));if(s.id===87)formula.push(statusFormula(m,87));return {kind,fx,formula};}
  const healing=HEAL.test(s.name);
  if(healing&&(d[0]||d[2])){kind='治癒魔法';
    const lo=d[0]+d[2],hi=d[0]+d[1]*d[2];
    fx.push(`回復 HP 基礎 ${lo===hi?lo:lo+'～'+hi} 點。`);
    formula.push(`回復量 ＝ ${d[2]?`(${d[0]} ＋ ${d[2]}d${d[1]})`:d[0]} × (1 ＋ 0.05 × 精神加成)`,'精神加成 ＝ ⌊精神 ÷ 5⌋ − 2（最低 0）');
    return {kind,fx,formula};}
  if(s.target==='attack'||d[0]||d[2]){
    if(!(d[0]||d[2]))return null;
    kind='攻擊魔法';const lo=d[0]+d[2],hi=d[0]+d[1]*d[2];
    fx.push(`${element?element+'屬性':''}魔法傷害，基礎 ${lo===hi?lo:lo+'～'+hi} 點。`+(m.area?(m.range===-1?` 以自己為中心，打周圍 ${m.area} 格內的怪物。`:` 打中目標與周圍 ${m.area} 格內的怪物。`):''));
    formula.push(`傷害 ＝ ${d[2]?`(${d[0]?d[0]+' ＋ ':''}${d[2]}d${d[1]})`:d[0]} × (1 ＋ 0.05 × 魔攻)`,
      '魔攻 ＝ ⌊智力 ÷ 5⌋ − 2（最低 0）＋ SP',
      '暴擊：傷害 × 1.5，機率 10%（智力 35 起每 5 點 +1%，再加裝備）',
      '怪物魔防減傷：魔防 < 100 時 × (1 − ⌊魔防 ÷ 2⌋%)；魔防 ≥ 100 時 × (0.6 − ⌊魔防 ÷ 10⌋%)',
      ...(element?[`${element}屬性：再乘 (1 − 0.0032 × 怪物${element}屬性抗性)`]:[]),
      '命中率 ＝ 85 ＋ (你的等級 − 怪物等級) ＋ 2 × (智力加成 ＋ 魔法命中) − 怪物魔防 ÷ 2，限 5%～95%（智力加成 ＝ ⌊智力 ÷ 5⌋ − 2，最低 0）');
    if(s.id>=181&&(s.id===192||s.id===208))fx.push(...SPECIAL[s.id](s));
    return {kind,fx,formula};
  }
  return null;
}
function statusFormula(m,id){
  const physical=m.type===1||[87,183,188,193,230].includes(id);
  if(physical)return '成功率 ＝ 50 ＋ (你的等級 − 怪物等級) × 2 − 怪物對應抗性，限 5%～95%';
  if(id===112)return '成功率 ＝ 70 ＋ (你的等級 − 怪物等級) ＋ 魔法命中 × 2 − 怪物對應抗性，限 5%～95%，不受怪物魔防影響'; // player-ability-rules.js 對破壞盔甲的特例
  const dice=m.probabilityDice||0,base=m.probabilityBase||0;
  return `成功率 ＝ ${dice?`${(dice+1)/2} × max(1, ⌊等級 ÷ 6⌋ ＋ 智力加成)`:'50'}${base?` ＋ ${base}`:''} ＋ (你的等級 − 怪物等級) ＋ 魔法命中 × 2 − 怪物魔防 ÷ 2 − 怪物對應抗性，限 5%～95%（智力加成 ＝ ⌊智力 ÷ 5⌋ − 2，最低 0）`;
}
module.exports={describe};
