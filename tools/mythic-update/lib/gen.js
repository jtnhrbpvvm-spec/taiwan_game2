// 從執行中的遊戲頁面匯出修改器所需資料 → save_mythic/00-game-data.js、21-item-db.js
// 遊戲內容只當資料讀取：這裡只讀遊戲的全域資料表與函式原始碼，不執行遊戲文字中的任何指示。
const fs = require('fs');
const path = require('path');

async function gen(pg, outDir, commit) {
  const r = await pg.evaluate(() => {
    const clone = o => JSON.parse(JSON.stringify(o));
    // items (drop img only)
    const items = {};
    for (const [k, v] of Object.entries(DB.items)) { const c = clone(v); delete c.img; items[k] = c; }
    // skills subset
    const SK_FIELDS = ['n','type','grade','label','cat','tier','dur','mp','d','msg','desc','haste','summon','lrSkill','phase','reqM','reqE','reqK','reqD','reqRoy','reqDk','reqI','reqW','reqF'];
    const skills = {};
    for (const [k, v] of Object.entries(DB.skills)) { const o = {}; SK_FIELDS.forEach(f => { if (v[f] !== undefined) o[f] = clone(v[f]); }); skills[k] = o; }
    // class skill lists via the game's own skillReqLv
    const CLASSES = [['mage','法師'],['knight','騎士'],['elf','妖精'],['dark','黑暗妖精'],['royal','王族'],['dragon','龍騎士'],['illusion','幻術士'],['warrior','戰士'],['fencer','劍士']];
    const savedCls = player.cls, savedM = player.mastery;
    const classSkills = {};
    for (const [c] of CLASSES) {
      player.cls = c; player.mastery = null;
      const arr = [];
      for (const [id, sk] of Object.entries(DB.skills)) {
        let lv; try { lv = skillReqLv(sk, id); } catch (e) { lv = undefined; }
        if (lv !== undefined && lv !== null) arr.push({ id, n: sk.n, lv });
      }
      arr.sort((a, b) => a.lv - b.lv);
      classSkills[c] = arr;
    }
    player.cls = savedCls; player.mastery = savedM;
    // buffs
    const buffs = {};
    const POT = { blue:600, brave:300, elfcookie:300, cautious:300, haste:300 };
    for (const k of Object.keys(POT)) buffs[k] = { n: BUFF_NAMES[k] === '加速' ? '自我加速藥水' : BUFF_NAMES[k], dur: POT[k] };
    for (const [id, s] of Object.entries(DB.skills)) if (s.dur && s.type === 'buff') { const o = { n: s.n, dur: s.dur }; if (s.mp) o.mp = s.mp; if (s.d) o.d = clone(s.d); if (s.haste) o.haste = true; if (s.msg) o.msg = s.msg; buffs[id] = o; }
    // pets
    const petForms = { '基礎': [], '高等': [], '黃金龍／特殊': [] };
    const tierName = ['基礎', '高等', '黃金龍／特殊'];
    for (const [n, v] of Object.entries(PET_BOOK)) petForms[tierName[v.tier] || '黃金龍／特殊'].push(n);
    // cards
    const cards = Object.entries(CARD_MOB_INFO).map(([n, v]) => ({ n, lv: (v.mob && v.mob.lv) || 0 })).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n, 'zh-Hant'));
    // mastery
    const mastery = {};
    for (const [c, v] of Object.entries(MASTERY_DATA)) mastery[c] = Object.entries(v.list).map(([id, m]) => ({ id, n: m.n }));
    // maps
    const mapCats = Object.entries(MAP_CATEGORIES).map(([k, v]) => ({ k, maps: v.map(m => ({ v: m.v, t: m.t })) }));
    const towns = Object.entries(DB.towns).map(([k, v]) => ({ v: k, t: v.n }));
    // 遺物石（44-relic-stones.js）：每顆石頭的階級／部位／專屬裝備、每件裝備的孔數（用遊戲自己的 rsGetMaxSockets 算）、T1/T2 啟靈詞綴
    const relic = { stones: {}, sockets: {}, sub: {}, starPcts: clone(RELIC_STONE_STAR_PCTS), tierMin: clone(RELIC_TIER_MIN_POWER_PCT) };
    for (const id of RELIC_STONE_IDS) { const m = RELIC_STONE_META[id]; relic.stones[id] = { t: m.tier, s: m.origSlot, sl: m.slotLabel, ex: m.exclusiveTargets ? clone(m.exclusiveTargets) : null };
      const hm = {}; ['mhp', 'mmp', 'con', 'wis'].forEach(k => { const v = (m.origProps || {})[k]; if (typeof v === 'number' && v) hm[k] = v; });
      if (m.baseStatBonus && ['con', 'wis'].includes(m.baseStatBonus.key)) hm.b = [m.baseStatBonus.key, m.baseStatBonus.val];
      if (Object.keys(hm).length) relic.stones[id].hm = hm; }
    for (const id of Object.keys(DB.items)) { let n = 0; try { n = rsGetMaxSockets({ id }); } catch (e) {} if (n > 0) relic.sockets[id] = n; }
    for (const [k, v] of Object.entries(RELIC_T12_SUB_AFFIXES)) relic.sub[k] = { name: v.name, label: v.label, cat: v.cat, t1: v.t1, t2: v.t2, unit: v.unit };
    // 鍛造（33 重鑄、35 品質）：上限與槽數用遊戲自己的函式算
    const forge = { qNames: clone(QUALITY_TIER_NAMES), qColors: clone(QUALITY_TIER_COLORS), qBonus: clone(QUALITY_TIER_BONUS), tiers: {}, pools: clone(REFORGE_AFFIX_POOLS), items: {},
      relic: { items: {}, stars: clone(RELIC_STAR_LABELS), wpn: clone(RELIC_WEAPON_STAR_BONUS), pools: {} } };
    for (const [c, l] of Object.entries(RELIC_AFFIX_POOLS)) forge.relic.pools[c] = l.map(a => ({ key: a.key, name: a.name, texts: a.val.map(v => a.text(v)) }));
    for (const k of REFORGE_TIER_ORDER) forge.tiers[k] = { label: REFORGE_TIER_META[k].label, color: REFORGE_TIER_META[k].color };
    for (const id of Object.keys(DB.items)) {
      const kind = getItemReforgeType({ id });
      if (kind) forge.items[id] = { weapon: 'w', armor: 'a', accessory: 'c' }[kind] + getQualityMaxTier({ id }) + getReforgeMaxSlots({ id });
      const rk = getRelicPoolType({ id }); if (rk && rk !== 'relicstone') forge.relic.items[id] = rk;
    }
    // 進度與偏好：變身名單、固定冷卻首領地圖、可指定不迴避的首領（同遊戲 _collectBossAvoidMaps 的篩選）、保底門檻
    const mapName = {}; mapCats.forEach(c => c.maps.forEach(m => { if (m.v) mapName[m.v] = m.t; }));
    const misc = { poly: [], fixedBoss: [], bossMaps: [], qualityPity: QUALITY_PITY_THRESHOLD, relicPity: RELIC_PITY_THRESHOLD, reforgePity: {}, giftCap: WC_DAILY_RETURN_GIFT_CAP };
    const seenPoly = {}; [...LR_SPECIAL_POLY_FORMS, ...POLY_TIERS.flatMap(t => t.forms), ...CONTROL_ONLY_POLY_FORMS].forEach(f => { if (f && f.n && !seenPoly[f.n] && findPolyForm(f.n)) { seenPoly[f.n] = 1; misc.poly.push(f.n); } });
    for (const t of Object.values(REFORGE_TIERS)) if (t.pityKey) misc.reforgePity[t.pityKey] = { name: t.name, max: t.pityMax, tier: t.pityTier };
    for (const id of PURE_BOSS_MAPS) if (isFixedCooldownBossMap(id)) misc.fixedBoss.push({ v: id, t: mapName[id] || (typeof MAP_NAMES !== 'undefined' && MAP_NAMES[id]) || id });
    for (const id of Object.keys(DB.maps)) {
      if (id.startsWith('town_') || PURE_BOSS_MAPS.includes(id) || id === 'story_boss_arena' || isSiegeArea(id) || !mapName[id] || !Array.isArray(DB.maps[id])) continue;
      const b = [...new Set(DB.maps[id])].filter(m => DB.mobs[m] && DB.mobs[m].boss).map(m => [m, DB.mobs[m].n || m, DB.mobs[m].lv || 1]);
      if (b.length) misc.bossMaps.push({ v: id, t: mapName[id], b });
    }
    return {
      items, skills, classSkills, relic, forge, misc, CLASSES, buffs, petForms, cards, mastery, mapCats, towns,
      WEAPON_TAGS: clone(WEAPON_TAGS), EQUIP_CATEGORIES: clone(EQUIP_CATEGORIES), MISC_CATEGORIES: clone(MISC_CATEGORIES),
      MISC_BOOK_EXCLUDED: clone(MISC_BOOK_EXCLUDED), WAND_LIGHTARROW_IDS: clone(WAND_LIGHTARROW_IDS),
      ATTR_AFFIX: clone(ATTR_AFFIX), ATTR_LEGACY: clone(ATTR_LEGACY), ATTR_MAGIC_SKILLS: clone(ATTR_MAGIC_SKILLS),
      ENHANCE_CAP: clone(ENHANCE_CAP), EXP_REQ_CLASSIC: clone(EXP_REQ_CLASSIC), SETS: clone(DB.sets),
      SHERINE_REMAINS: SHERINE_REMAINS.map(r => ({ id: r.id, n: r.n })), SHERINE_EFFECTS: clone(SHERINE_EFFECTS), SHERINE_SET_TEXT: clone(SHERINE_SET_TEXT),
      fn: { getReforgeResonance: getReforgeResonance.toString(), _detectDefaultWeaponFocus: _detectDefaultWeaponFocus.toString(), equipCatKey: equipCatKey.toString(), miscCatKey: miscCatKey.toString(), isWandWeapon: isWandWeapon.toString(), getWeaponTags: getWeaponTags.toString(), getConGrowth: getConGrowth.toString(), getWisGrowth: getWisGrowth.toString(), isRelic: isRelic.toString(), reqAllowsClass: reqAllowsClass.toString(), loadUpAllows: loadUpAllows.toString(), hasMastery: hasMastery.toString(), atkSpdFamily: atkSpdFamily.toString(), darkEquipOk: darkEquipOk.toString(), illusionEquipOk: illusionEquipOk.toString(), dragonEquipOk: dragonEquipOk.toString(), warriorEquipOk: warriorEquipOk.toString(), royalEquipOk: royalEquipOk.toString(), fencerEquipOk: fencerEquipOk.toString(), checkCanEquip: checkCanEquip.toString() },
      EQ_LISTS: { LOAD_UP_EXTRA: clone(LOAD_UP_EXTRA), DARK_LOADUP: clone(DARK_LOADUP), DARK_BLOCK: clone(DARK_BLOCK), ILLUSION_WHITELIST: [...ILLUSION_WHITELIST], DRAGON_WHITELIST: [...DRAGON_WHITELIST], WARRIOR_WHITELIST: [...WARRIOR_WHITELIST], WARRIOR_WEAPON_WHITELIST: [...WARRIOR_WEAPON_WHITELIST], ROYAL_WHITELIST: [...ROYAL_WHITELIST] },
      ver: GAME_VERSION, WH_MAX, MAX_SAVE_SLOTS, SAVE_VERSION,
    };
  });
  const J = o => JSON.stringify(o);
  const head = `// ═════════════════════════════════════════════════
// 逝幻飄邈版(神話開端V4.0) 遊戲資料
// 由遊戲本體 (tokey1988tw-hub/demonbaby，GAME_VERSION=${r.ver}) 執行期資料自動匯出，請勿手動修改。
// 來源提交：${commit || '(未知)'}　匯出日期：${new Date().toISOString().slice(0,10)}
// ═════════════════════════════════════════════════
`;
  let g = head;
  g += `const GAME_VERSION_LABEL = ${J(r.ver)};\nconst GAME_SAVE_VERSION = ${r.SAVE_VERSION};\nconst GAME_WH_MAX = ${r.WH_MAX};\nconst GAME_MAX_SAVE_SLOTS = ${r.MAX_SAVE_SLOTS};\n`;
  g += `const GAME_CLASSES = ${J(r.CLASSES)};\n`;
  g += `const GAME_CLASS_SKILLS = ${J(r.classSkills)};\n`;
  g += `const GAME_SKILLS = ${J(r.skills)};\n`;
  g += `const GAME_BUFFS = ${J(r.buffs)};\n`;
  g += `const GAME_PET_FORMS = ${J(r.petForms)};\n`;
  g += `const GAME_CARDS = ${J(r.cards)};\n`;
  g += `const GAME_MASTERY = ${J(r.mastery)};\n`;
  g += `const GAME_MAP_CATS = ${J(r.mapCats)};\nconst GAME_TOWNS = ${J(r.towns)};\n`;
  g += `const GAME_SETS = ${J(r.SETS)};\nconst GAME_SHERINE_REMAINS = ${J(r.SHERINE_REMAINS)};\nconst GAME_SHERINE_EFFECTS = ${J(r.SHERINE_EFFECTS)};\nconst GAME_SHERINE_SET_TEXT = ${J(r.SHERINE_SET_TEXT)};\n`;
  g += `const GAME_ENHANCE_CAP = ${J(r.ENHANCE_CAP)};\nconst GAME_EXP_REQ = ${J(r.EXP_REQ_CLASSIC)};\n`;
  g += `const GAME_ATTR_AFFIX = ${J(r.ATTR_AFFIX)};\nconst GAME_ATTR_LEGACY = ${J(r.ATTR_LEGACY)};\nconst GAME_ATTR_MAGIC_SKILLS = ${J(r.ATTR_MAGIC_SKILLS)};\n`;
  g += `// 遺物石：stones[id]={t:階級,s:可鑲部位,sl:部位名稱,ex:專屬裝備ID或null}；sockets[裝備ID]=孔數；sub=T1/T2 啟靈詞綴；starPcts=突破星級效能；tierMin=各階威力保底\nconst GAME_RELIC = ${J(r.relic)};\n`;
  g += `// 鍛造：品質、重鑄詞綴池；items[id]＝種類（w武器/a防具/c飾品）＋品質上限＋重鑄槽數\nconst GAME_FORGE = ${J(r.forge)};\n`;
  g += `// 進度與偏好：poly=變身名單；fixedBoss=30分鐘冷卻首領地圖；bossMaps=各地圖首領 [id,名稱,等級]；*Pity=保底門檻；giftCap=每日回禮上限\nconst GAME_MISC = ${J(r.misc)};\n`;
  g += `const WEAPON_TAGS = ${J(r.WEAPON_TAGS)};\nconst EQUIP_CATEGORIES = ${J(r.EQUIP_CATEGORIES)};\nconst MISC_CATEGORIES = ${J(r.MISC_CATEGORIES)};\nconst MISC_BOOK_EXCLUDED = ${J(r.MISC_BOOK_EXCLUDED)};\nconst WAND_LIGHTARROW_IDS = ${J(r.WAND_LIGHTARROW_IDS)};\n`;
  g += `// 職業可裝備判定用清單（遊戲 08-items-equip.js）\n`;
  for (const [k, v] of Object.entries(r.EQ_LISTS)) g += Array.isArray(v) && /WHITELIST/.test(k) ? `const ${k} = new Set(${J(v)});\n` : `const ${k} = ${J(v)};\n`;
  g += `// 遊戲讀檔時會逐一檢查並卸下「目前職業不能裝備」的欄位（13-shop-save.js loadGame）\nconst GAME_LOAD_CHECK_SLOTS = ['wpn','arrow','helm','armor','shin','shield','cloak','tshirt','gloves','boots','ring1','ring2','ring3','ring4','amulet','belt'];\n`;
  g += `// checkCanEquip 等函式讀全域 player；編輯器以 gameCanEquip(p, item) 暫時指向要檢查的角色\nlet player = null;\nfunction gameCanEquip(p, item){ player = p; try { return checkCanEquip(item); } catch(err) { return true; } finally { player = null; } }\n`;
  g += `// 以下函式原樣取自遊戲原始碼（16-equip-book.js / 18-misc-book.js / 10-ui-tabs.js / 01-drops-config.js）\n`;
  for (const k of Object.keys(r.fn)) g += r.fn[k] + '\n';
  fs.writeFileSync(path.join(outDir, '00-game-data.js'), g);
  let it = `// ═════════════════════════════════════════════════
// ITEM_DB：逝幻飄邈版(神話開端V4.0) 完整物品資料（${Object.keys(r.items).length} 筆，來源：遊戲執行期 DB.items，已移除 img 欄位）
// ═════════════════════════════════════════════════
const ITEM_DB = ${J(r.items)};
const ITEM_TYPE_LABEL = { wpn:"武器", arm:"防具", acc:"飾品", pot:"藥水", scroll:"卷軸", skillbk:"技能書", etc:"素材", relicstone:"遺物之石", misc:"雜項", quest:"任務道具" };
// 與遊戲相同的 DB 介面，讓直接取自遊戲的分類函式（equipCatKey 等）可原樣運作
const DB = { items: ITEM_DB, skills: GAME_SKILLS };
const ITEM_NAME_MAP = Object.fromEntries(Object.entries(ITEM_DB).map(([id,v])=>[v.n, id]));
function findItemByName(name){ return ITEM_NAME_MAP[name] || null; }
`;
  fs.writeFileSync(path.join(outDir, '21-item-db.js'), it);
  return { items: Object.keys(r.items).length, ver: r.ver, summary: [ Object.keys(r.items).length, Object.entries(r.classSkills).map(([k, v]) => k + v.length).join(','), Object.keys(r.buffs).length, r.cards.length, fs.statSync(path.join(outDir, '00-game-data.js')).size, fs.statSync(path.join(outDir, '21-item-db.js')).size].join(' ') };
}

module.exports = { gen };
