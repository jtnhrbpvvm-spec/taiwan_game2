// ════════════════════════════════════════════════
//  最大 HP / MP 詳細計算（逐項對照遊戲 js/02-stats-recompute.js 的 recomputeStats）
//
//  計入（與遊戲相同順序與規則）：
//   1. 六維最終值：基礎＋配點＋萬能藥、裝備六維（含品質倍率 qualityTier）、增益技能六維、
//      套裝提前屬性（寒冰體質+3、歐林西瑪全屬性+1…）、淨化／詛咒耳環、巨靈願望六維、
//      百變的透明內衣（最高屬性+1），最後夾到 500（v4.59 起）
//   2. 職業基礎值＋(等級-1)×(職業成長＋體質/精神成長)；體質/精神成長只算到 100
//   3. 裝備固定 HP/MP（含品質倍率）、臂甲強化 HP、巨靈願望 HP+60/MP+30、
//      重鑄詞綴「氣血蓬勃」「魔源湧動」（含共鳴）、
//      遠古銘刻（防具遠古 HP+120／太初 MP+100、飾品遠古 HP+80；武器不加 HP/MP）、套裝 HP/MP、
//      劍士被動「無限：血魂」、安塔瑞斯覺醒
//   0. 先比照遊戲讀檔：目前職業不能裝備的欄位不計（遊戲會自動卸到背包）
//      鑲嵌遺物石（體質／精神也計入第 1 項）
//   4. 百分比：靈魂昇華 ×1.2、體能強化、劍士生存 ×1.1、魔力精通 MP×2
//   5. v4.59 超越紅利：最終體質/精神超過 100，每 10 點最大 HP/MP +1%（最多 +40%）。
//      遊戲在所有加成（含下面說的「其他」差額來源）之後才乘，所以差額記在乘之前。
//  無法只靠存檔逐項重現的來源（卡片收集、收集冊、主線劇情獎勵、天堂R技能、
//  變身、席琳套裝…）以「讀入時遊戲存下的上限 − 本程式算出的值」當作固定差額保留，
//  因此沒改任何東西時算出來會跟原存檔完全一樣；改等級／屬性／裝備時差額維持不變。
//  ※ 遊戲每次讀檔都會用自己的公式重算 HP/MP 上限並補滿，存檔裡的 HP/MP 不會造成讀檔失敗。
// ════════════════════════════════════════════════
const _HPMP_QUALITY_BONUS = [0, 0.50, 1.00, 2.00, 5.00];
const _HPMP_QUALITY_FIELDS = ['str','dex','con','int','wis','cha','mhp','mmp'];
const _HPMP_ATTR_CAP = 500;   // v4.59 最終六維上限（配點＋萬能藥仍是 60）
const _HPMP_ACC_SLOTS = ['ring','amulet','belt','ear'];
let _hpmpResidual = { hp: 0, mp: 0 };   // 超越紅利之前的差額

// 遊戲 applyAncStats（js/08-items-equip.js）中會改 HP/MP 上限的部分；anc===true 視為 ancient
function _hpmpAnc(anc, ed){
  if(!anc) return { hp: 0, mp: 0 };
  const v = anc === true ? 'ancient' : anc;
  if(_HPMP_ACC_SLOTS.includes(ed.slot)) return { hp: v === 'ancient' ? 80 : 0, mp: 0 };
  return { hp: v === 'ancient' ? 120 : 0, mp: v === 'primordial' ? 100 : 0 };
}
// 遊戲 applyReforgeAffixes 中會改 HP/MP 上限的詞綴（含品階共鳴加成）；「全六維」詞綴在職業公式與超越紅利之後才加，不影響上限
function _hpmpReforge(affixes){
  const r = { hp: 0, mp: 0 };
  if(!Array.isArray(affixes) || !affixes.length) return r;
  const rm = 1 + (getReforgeResonance(affixes).bonusPct || 0) / 100;
  affixes.forEach(a => {
    if(!a) return;
    const v = Math.round((Number(a.val) || 0) * rm);
    if(a.key === 'mhp') r.hp += v; else if(a.key === 'mpFlow') r.mp += v;
  });
  return r;
}
// 鑲在身上裝備的遺物石：HP/MP 上限＋體質／精神（遊戲 js/44 rsSyncRecomputeEarly、rsApplyAllSocketedStats）
// 副手效能折半；同一種石頭全身只算效能最高的 1 顆；專屬石鑲在指定裝備另有「古物昇華」加成
function _hpmpStones(eq){
  const list = [], r = { hp: 0, mp: 0, con: 0, wis: 0 }, used = new Set();
  for(const k in eq){ const e = eq[k]; if(e && Array.isArray(e.relicStones)) e.relicStones.forEach(st => { if(st && rsMeta(st.id)) list.push({ st, host: e, mult: k === 'offwpn' ? 0.5 : 1, eff: rsEffPct(st) }); }); }
  list.sort((a, b) => b.eff - a.eff);
  list.forEach(({ st, host, mult, eff }) => {
    if(used.has(st.id)) return;
    used.add(st.id);
    const m = rsMeta(st.id), hm = m.hm || {}, p = eff / 100 * mult, s = {};
    ['mhp','mmp','con','wis'].forEach(f => { if(hm[f]) s[f] = hm[f] > 0 ? Math.max(1, Math.round(hm[f] * p)) : Math.min(-1, Math.round(hm[f] * p)); });
    if(hm.b) s[hm.b[0]] = (s[hm.b[0]] || 0) + Math.max(1, Math.round(hm.b[1] * p));
    r.hp += s.mhp || 0; r.mp += s.mmp || 0; r.con += s.con || 0; r.wis += s.wis || 0;
    const sub = rsIsT12(st.id) && st.relicSubKey === 'all_stats' && GAME_RELIC.sub.all_stats;
    if(sub){ const v = Math.max(1, Math.round((m.t === 2 ? sub.t2 : sub.t1) * (eff / 50 * mult))); r.con += v; r.wis += v; }
    const d = ITEM_DB[host.id];
    if(m.ex && m.ex.includes(host.id) && d && d.type !== 'wpn'){
      const a = Math.min(1.4, eff / 50 * mult);
      if(d.type === 'arm') r.hp += Math.max(50, Math.round(500 * a));
      else { const v = Math.max(1, Math.round(2 * a)); r.con += v; r.wis += v; }
    }
  });
  return r;
}
// 遊戲 recomputeStats 的 _overStep：超過 100 的部分每 10 點 1%
function _hpmpOverStep(v){ return Math.floor(Math.max(0, Math.min(_HPMP_ATTR_CAP, v || 0) - 100) / 10); }
function _hpmpOverApply(v, pct){ return pct > 0 ? Math.round(v * (1 + pct / 100) * 100) / 100 : v; }

function _hpmpDef(inst){
  if(!inst || !inst.id) return null;
  const base = ITEM_DB[inst.id];
  if(!base) return null;
  const mult = 1 + (_HPMP_QUALITY_BONUS[inst.qualityTier || 0] || 0);
  if(mult === 1) return base;
  const s = Object.assign({}, base);
  _HPMP_QUALITY_FIELDS.forEach(f => { if(typeof base[f] === 'number') s[f] = Math.round(base[f] * mult); });
  return s;
}
function _hpmpCapEn(en, def){
  const cap = def && def.type === 'acc' ? 5 : 15;
  return Math.min(Math.max(0, en || 0), (def && def.maxEn) || cap);
}

// p：存檔角色物件（只讀不改）。回傳 { mhp, mmp, con, wis, parts }
// 遊戲讀檔時會先卸下「目前職業不能裝備」的欄位（放回背包），再計算能力值；這裡照做
function hpmpLoadableEq(p){
  const eq = Object.assign({}, p.eq || {}), dropped = [];
  if(typeof gameCanEquip === 'function'){
    GAME_LOAD_CHECK_SLOTS.forEach(sl => {
      const e = eq[sl];
      if(e && !gameCanEquip(p, e)){ dropped.push({ slot: sl, id: e.id, n: (ITEM_DB[e.id] || {}).n || e.id }); eq[sl] = null; }
    });
  }
  return { eq, dropped };
}

function hpmpEstimate(p){
  const le = hpmpLoadableEq(p);
  const eq = le.eq, buffs = p.buffs || {}, skills = p.skills || [];
  const b = p.base || {}, a = p.alloc || {}, pn = p.panacea || {};
  const d = {};
  ['str','dex','con','int','wis','cha'].forEach(k => d[k] = (b[k] || 0) + (a[k] || 0) + (pn[k] || 0));
  const add6 = n => ['str','dex','con','int','wis','cha'].forEach(k => d[k] += n);

  // Phase 1：裝備六維（武器與其他欄位都算；與遊戲一樣全部 key 皆掃）
  for(const k in eq){
    const ed = _hpmpDef(eq[k]); if(!ed) continue;
    ['str','dex','con','int','wis','cha'].forEach(s => { if(ed[s]) d[s] += ed[s]; });
  }
  // 增益技能六維（頭盔版力盔/敏盔去重不影響體質/精神）
  for(const k in buffs){
    const sk = (typeof GAME_SKILLS !== 'undefined') && GAME_SKILLS[k];
    if(buffs[k] > 0 && sk && sk.d){ ['str','dex','con','int','wis','cha'].forEach(s => { if(sk.d[s]) d[s] += sk.d[s]; }); }
  }
  // 套裝屬性提前套用（不含武器、副手；同款只算一件）
  const setEarly = {}, seenEarly = {};
  for(const k in eq){
    const e = eq[k]; if(!e || k === 'wpn' || k === 'offwpn') continue;
    const ed = ITEM_DB[e.id];
    if(ed && ed.set && !seenEarly[e.id]){ seenEarly[e.id] = 1; setEarly[ed.set] = (setEarly[ed.set] || 0) + 1; }
  }
  if(setEarly.icequeen_charm >= 3){ d.str += 2; d.cha += 2; }
  if(setEarly.frost >= 3) d.con += 3;
  if(setEarly.orin >= 2) add6(1);
  if(setEarly.darkelf >= 3){ d.str -= 2; d.dex += 2; }
  if(setEarly.bluepirate >= 4) d.int += 1;
  const has = id => Object.values(eq).some(e => e && e.id === id);
  if(has('acc_purify_earring')){
    if(has('acc_curse_red'))   { d.str += 2; d.con -= 2; }
    if(has('acc_curse_blue'))  { d.int += 2; d.wis -= 2; }
    if(has('acc_curse_green')) { d.dex += 2; d.cha -= 2; }
  }
  for(const k in eq){
    const e = eq[k];
    if(e && Array.isArray(e.gw)) e.gw.forEach(w => { const m = /^(str|dex|int|wis|con|cha)1$/.exec(w); if(m) d[m[1]] += 1; });
  }
  if(Object.values(eq).some(e => e && ITEM_DB[e.id] && ITEM_DB[e.id].highestAttrPlus)){
    const mx = Math.max(d.str, d.dex, d.con, d.int, d.wis, d.cha);
    ['str','dex','con','int','wis','cha'].forEach(k => { if(d[k] === mx) d[k] += 1; });
  }
  const stones = _hpmpStones(eq);
  d.con += stones.con; d.wis += stones.wis;
  ['str','dex','con','int','wis','cha'].forEach(k => d[k] = Math.min(_HPMP_ATTR_CAP, d[k]));

  // Phase 2：職業公式
  const lv = p.lv || 1, cls = p.cls;
  const t = classHpMpTable(cls);
  let mhp = Math.round((t.hpBase + (lv - 1) * (t.hpInc + getConGrowth(d.con, cls))) * 100) / 100;
  let mmp = Math.round((t.mpBase + (lv - 1) * (t.mpInc + getWisGrowth(d.wis))) * 100) / 100;
  const parts = { dropped: le.dropped, base: { hp: mhp, mp: mmp }, gear: { hp: 0, mp: 0 }, set: { hp: 0, mp: 0 }, skill: { hp: 0, mp: 0 }, pct: { hp: 0, mp: 0 } };

  // Phase 3：裝備固定值
  for(const k in eq){
    const e = eq[k]; if(!e) continue;
    const rf = _hpmpReforge(e.reforgeAffixes);   // 主手、副手、防具、飾品都算
    if(rf.hp){ mhp += rf.hp; parts.gear.hp += rf.hp; }
    if(rf.mp){ mmp += rf.mp; parts.gear.mp += rf.mp; }
    if(k === 'offwpn') continue;
    const ed = _hpmpDef(e); if(!ed) continue;
    if(ed.mhp){ mhp += ed.mhp; parts.gear.hp += ed.mhp; }
    if(ed.mmp){ mmp += ed.mmp; parts.gear.mp += ed.mmp; }
    if(k === 'wpn') continue;
    const an = _hpmpAnc(e.anc, ed);
    if(an.hp){ mhp += an.hp; parts.gear.hp += an.hp; }
    if(an.mp){ mmp += an.mp; parts.gear.mp += an.mp; }
    if(Array.isArray(e.gw)) e.gw.forEach(w => { if(w === 'hp60'){ mhp += 60; parts.gear.hp += 60; } else if(w === 'mp30'){ mmp += 30; parts.gear.mp += 30; } });
    if(ed.armguard){
      const ag = ed.armguard, en = _hpmpCapEn(e.en, ed);
      const v1 = en * (ag.hpPerEn || 10); mhp += v1; parts.gear.hp += v1;
      if(ag.stat === 'mhp'){
        const th = ag.th || [0,0,0];
        const v2 = (ag.base || 0) + (en >= 9 ? th[2] : en >= 7 ? th[1] : en >= 5 ? th[0] : 0);
        mhp += v2; parts.gear.hp += v2;
      }
    }
  }
  // 套裝固定值（不含武器、副手；同款只算一件）
  const sc = {}, seen = {};
  for(const k in eq){
    const e = eq[k]; if(!e || k === 'wpn' || k === 'offwpn') continue;
    const ed = ITEM_DB[e.id];
    if(ed && ed.set && !seen[e.id]){ seen[e.id] = 1; sc[ed.set] = (sc[ed.set] || 0) + 1; }
  }
  const SET_HPMP = [['bone',3,10,0],['gnome',3,5,0],['mage',2,0,50],['kinglord',4,30,30],['orin',2,50,0],
    ['icequeen_charm',3,100,0],['frost',3,100,0],['bluepirate',4,10,0],['emperor',5,100,20],['priest',5,300,0],
    ['kenrauhel',2,250,0],['senis',2,0,250],['reaper_dom',2,500,250],['ancient_demon',2,600,300]];
  SET_HPMP.forEach(([s, n, h, m]) => { if((sc[s] || 0) >= n){ mhp += h; mmp += m; parts.set.hp += h; parts.set.mp += m; } });
  // 劍士被動：無限：血魂
  if(skills.includes('sk_fencer_inf_blood')){ const v = 120 + lv * 2; mhp += v; parts.skill.hp += v; }

  // 遺物石固定值
  mhp += stones.hp; mmp += stones.mp; parts.stone = { hp: stones.hp, mp: stones.mp };

  // 百分比（順序同遊戲）
  const hp0 = mhp, mp0 = mmp;
  if(buffs.sk_soul_up > 0){ mhp = Math.floor(mhp * 1.2); mmp = Math.floor(mmp * 1.2); }
  if(buffs.sk_warrior_endurance > 0) mhp = Math.floor(mhp * (1 + (lv / 2) / 100));
  if(buffs.sk_fencer_survival > 0) mhp = Math.floor(mhp * 1.10);
  if(p.mastery === 'i_mana') mmp = Math.floor(mmp * 2);
  parts.pct.hp = mhp - hp0; parts.pct.mp = mmp - mp0;
  if(buffs.sk_dragon_awaken_antares > 0){ mhp += 2 * lv; parts.skill.hp += 2 * lv; }

  // 超越紅利（遊戲在所有加成之後才乘）
  const overHp = _hpmpOverStep(d.con), overMp = _hpmpOverStep(d.wis);
  parts.over = { hpPct: overHp, mpPct: overMp };
  return { mhpPre: mhp, mmpPre: mmp, mhp: Math.round(_hpmpOverApply(mhp, overHp) * 100) / 100, mmp: Math.round(_hpmpOverApply(mmp, overMp) * 100) / 100,
           con: d.con, wis: d.wis, parts };
}

// 加上讀檔時反推的差額，得到修改器預估的上限；over＝超越紅利實際加了多少
function hpmpWithResidual(e){
  const P = e.parts.over;
  const hpPre = e.mhpPre + _hpmpResidual.hp, mpPre = e.mmpPre + _hpmpResidual.mp;
  const mhp = Math.max(1, Math.round(_hpmpOverApply(hpPre, P.hpPct) * 100) / 100);
  const mmp = Math.max(0, Math.round(_hpmpOverApply(mpPre, P.mpPct) * 100) / 100);
  return { mhp, mmp, over: { hp: Math.round((mhp - hpPre) * 100) / 100, mp: Math.round((mmp - mpPre) * 100) / 100 } };
}

// 讀檔時呼叫：以遊戲存下的上限反推「本程式無法逐項重現的加成」差額
function hpmpCalibrate(p){
  _hpmpResidual = { hp: 0, mp: 0 };
  if(!p) return;
  const e = hpmpEstimate(p), P = e.parts.over;
  // 差額記在超越紅利之前：存檔上限 ÷ (1+紅利%) − 本程式算出的紅利前數值（不四捨五入，未修改時乘回去與原檔相同）
  if(typeof p.mhp === 'number' && isFinite(p.mhp) && p.mhp > 0) _hpmpResidual.hp = p.mhp / (1 + P.hpPct / 100) - e.mhpPre;
  if(typeof p.mmp === 'number' && isFinite(p.mmp) && p.mmp >= 0) _hpmpResidual.mp = p.mmp / (1 + P.mpPct / 100) - e.mmpPre;
}
