(function () {
  "use strict";

  // ---------- 常數 / 對照表 ----------
  var ELEMENT_LABEL = {
    none: "無屬性", physical: "物理", magical: "魔法",
    fire: "火", water: "水", earth: "土", tree: "木",
    dark: "闇", sun: "光", steel: "金"
  };
  var ELEMENT_CLASS = {
    none: "el-none", physical: "el-physical", magical: "el-magical",
    fire: "el-fire", water: "el-water", earth: "el-earth", tree: "el-tree",
    dark: "el-dark", sun: "el-sun", steel: "el-steel"
  };
  // 五行寶石系統（鑲到武器上，只能鑲一次，鑲了不能改）
  var GEM_ELEMENT = { 435: "fire", 436: "water", 437: "tree", 438: "steel", 439: "earth", 440: "sun", 441: "dark" };
  var ELEMENT_COUNTER = { steel: "tree", tree: "earth", earth: "water", water: "fire", fire: "steel", sun: "dark", dark: "sun" };
  var ELEMENT_GENERATE = { steel: "water", water: "tree", tree: "fire", fire: "earth", earth: "steel" };
  var ELEMENT_RELATION_MULT = {
    counter: { attack: 1.44, skill: 1.21 },
    generate: { attack: 1.2, skill: 1.1 },
    same: { attack: 0.64, skill: 0.81 },
    none: { attack: 1, skill: 1 }
  };
  var ELEMENT_RELATION_LABEL = { counter: "克制", generate: "相生", same: "同屬性", none: "無關係" };
  function elementRelation(gemEl, targetEl) {
    if (gemEl === "none" || targetEl === "none" || !gemEl || !targetEl) return "none";
    if (gemEl === targetEl) return "same";
    if (ELEMENT_COUNTER[gemEl] === targetEl) return "counter";
    if (ELEMENT_GENERATE[gemEl] === targetEl) return "generate";
    return "none";
  }
  function elementMultiplier(gemEl, targetEl, kind) {
    return ELEMENT_RELATION_MULT[elementRelation(gemEl, targetEl)][kind];
  }
  var ELEMENT_ORDER = ["fire", "water", "tree", "steel", "earth", "sun", "dark"];
  var SLOT_LABEL_FALLBACK = {
    weapon: "武器", shield: "盾", head: "頭部", body: "上衣", legs: "下著",
    feet: "鞋子", accessory: "飾品", earring: "耳環", necklace: "項鍊",
    bracelet: "手鐲", ring: "戒指"
  };

  var ITEMS = window.ITEMS || {};
  var MONSTERS = window.MONSTERS || {};
  var MAPS = window.MAPS || {};
  var QUESTS = window.QUESTS || {};
  var QUEST_PAGES = window.QUEST_PAGES || {};
  var MISSIONS = window.MISSIONS || {};
  var MISSION_TOKEN_ITEM_ID = window.MISSION_TOKEN_ITEM_ID || null;
  var DAILY = window.DAILY || { rules: {}, milestones: [], quests: [] };
  var ITEM_DESC = window.ITEM_DESC || {}; // 遊戲裡的物品說明文字（item-desc.json）
  var ENCHANT_KINDS = window.ENCHANT_KINDS || [];
  // 已由玩家實測確認：這 6 種「每級XX」屬性，數字代表「每N級才加1點」，所以數字越小越強（不是每級直接加這麼多點）
  var REVERSED_PER_LEVEL_KINDS = [15, 16, 17, 18, 19, 20];
  function enchantKindLabel(kind, name) {
    return REVERSED_PER_LEVEL_KINDS.indexOf(kind) !== -1
      ? name + "（每 N 級加點，數字越小越強）"
      : name;
  }
  // 發條屬性的 unit：0 = 直接加數值、1 = 每 N 級 +1、2 = 每 N 級 +2（XG 以上的力量／敏捷／智力／幸運）
  var ENCHANT_PERCENT_KINDS = [13, 14, 23]; // 遊戲裡這幾種直接加值的後面有 %
  function enchantValueText(kind, min, max, unit) {
    var range = min === max ? String(min) : (min + " ~ " + max);
    if (unit) return "每 " + range + " 級 +" + (unit === 2 ? 2 : 1);
    return range + (ENCHANT_PERCENT_KINDS.indexOf(kind) !== -1 ? "%" : "");
  }
  var ENCHANT_GRADES = window.ENCHANT_GRADES || [];
  var ENCHANT_APPEARANCE = window.ENCHANT_APPEARANCE || {};
  var ENCHANT_VALUES = window.ENCHANT_VALUES || {};
  var ENCHANT_WINDERS = window.ENCHANT_WINDERS || [];

  // ---------- 等級差掉落率衰減（反推自遊戲原始程式碼，已確認生效）----------
  var DROP_DECAY_TABLE = [[55, .05], [50, .35], [45, .65], [40, .75], [35, .85], [30, .95]];
  function dropLevelMultiplier(playerLv, monsterLv) {
    var diff = playerLv - monsterLv;
    for (var i = 0; i < DROP_DECAY_TABLE.length; i++) {
      if (diff >= DROP_DECAY_TABLE[i][0]) return DROP_DECAY_TABLE[i][1];
    }
    return 1;
  }
  var DROP_WHIFF_CHANCE = 0.145; // 已由原始程式碼確認：攻擊力=0的怪物每次擊殺有14.5%機率整批掉落全部落空
  function dropWhiffChance(mon) {
    return mon && mon.atk === 0 ? DROP_WHIFF_CHANCE : 0;
  }
  // 掉落組別倍率：bundle 的 Cl（組別代號照 xl：1 一般、2 材料、3 裝備、4 首領）
  var DROP_GROUP_MULT = { 1: 0.44, 2: 0.12, 3: 0.083, 4: 1 };
  var DROP_GROUP_LABEL = { 1: "一般", 2: "材料", 3: "裝備", 4: "首領" };
  var DROP_FORMULA_NOTE = "機率已照遊戲的掉落計算換算：一般組 ×44%、材料組 ×12%、裝備組 ×8.3%、首領組 ×100%，同一組每隻怪最多掉一件（組內機率照資料順序累加，超過 100% 的部分不算）；攻擊力 0 的怪物已扣掉 14.5% 整批落空；〔乞討〕加成可在上方選，身上狀態給的掉落加成沒算進來。";
  // 照遊戲 El()（遊戲自己顯示掉落機率的 dropChances() 就是用它）算這隻怪每件物品的掉落機率（0~1）：
  // 每組各抽一次、最多掉一件；組內照資料順序累加 rate/1,000,000 × 掉落倍率 × 組別倍率，超過 1 的部分截掉；
  // 最後乘上 (1 − 整批落空機率)。mult＝遊戲 dropMultiplier 的等級差部分（不含技能／狀態加成）。
  // 回傳 {物品id: {p: 機率, groups: [組別...], raw: 資料原始 rate 加總}}
  // 變種（2026-09-27 06 點那版起）：怪物每次出生／重生，從「本體＋variants」平均隨機抽一種（遊戲 rollVariant()），
  // 變種只覆寫部分欄位（{...本體, ...變種}，跟遊戲 Df() 一樣）。遊戲的 dropChances() 是把每一種的機率平均，這裡照做。
  function monsterForms(mon) {
    if (!mon.variants || !mon.variants.length) return [mon];
    if (!mon._forms) {
      Object.defineProperty(mon, "_forms", {
        value: [mon].concat(mon.variants.map(function (v) { return Object.assign({}, mon, v, { variants: null }); })),
        enumerable: false
      });
    }
    return mon._forms;
  }
  function monsterDropChances(mon, mult) {
    var forms = monsterForms(mon);
    if (forms.length === 1) return monsterDropChancesOne(mon, mult);
    var out = {};
    forms.forEach(function (f) {
      var c = monsterDropChancesOne(f, mult);
      Object.keys(c).forEach(function (iid) {
        var e = out[iid] || (out[iid] = { p: 0, groups: [], raw: 0 });
        e.p += c[iid].p / forms.length;
        e.raw += c[iid].raw / forms.length;
        c[iid].groups.forEach(function (g) { if (e.groups.indexOf(g) === -1) e.groups.push(g); });
      });
    });
    return out;
  }
  function monsterDropChancesOne(mon, mult) {
    var keep = 1 - dropWhiffChance(mon);
    var byGroup = {}, order = [], out = {};
    (mon.drops || []).forEach(function (d) {
      if (!byGroup[d.g]) { byGroup[d.g] = []; order.push(d.g); }
      byGroup[d.g].push(d);
    });
    order.forEach(function (g) {
      var scale = (mult == null ? 1 : mult) * (DROP_GROUP_MULT[g] != null ? DROP_GROUP_MULT[g] : 1);
      var cum = 0;
      byGroup[g].forEach(function (d) {
        var before = Math.min(1, cum * scale);
        cum += d.r / RATE_DIVISOR;
        var p = (Math.min(1, cum * scale) - before) * keep;
        var e = out[d.i] || (out[d.i] = { p: 0, groups: [], raw: 0 });
        e.p += p;
        e.raw += d.r;
        if (e.groups.indexOf(d.g) === -1) e.groups.push(d.g);
      });
    });
    return out;
  }
  // 遊戲 dropMultiplier() = 等級差衰減（鐵匠／匠師免除） × (1 + 掉落率加成%)
  // 掉落率加成目前只有初心者技能〔乞討〕（skills.json #230，Lv110 可學，每級 +3%，Lv10 = +30%），
  // 另外還有 standingBuffs 的 dropRate（查詢頁無法得知玩家身上有什麼狀態，沒算進來）。
  // 10-16 新增：裝備圖鑑的「鐵匠線」加成 dexBonus.stats.dropRate（收集鐵匠線圖鑑裝備的比例 × 5%，取整數，最多 +5%），跟〔乞討〕相加。
  var DROP_BEG_SKILL_LEVELS = [3, 6, 9, 12, 15, 18, 21, 24, 27, 30];
  var DROP_DEX_MAX = 5;
  function dropLevelPart(mon) {
    if (dropCalcState.level == null || dropCalcState.blacksmith) return 1;
    return dropLevelMultiplier(dropCalcState.level, mon.lv);
  }
  function dropBegBonusPct() { return (dropCalcState.beg > 0 ? DROP_BEG_SKILL_LEVELS[dropCalcState.beg - 1] || 0 : 0) + (dropCalcState.dex || 0); }
  function playerDropMultiplier(mon) {
    return dropLevelPart(mon) * (1 + dropBegBonusPct() / 100);
  }
  // 有輸入等級、或有選〔乞討〕／圖鑑加成時，掉落表才多一欄「換算後機率」
  function dropAdjActive() { return dropCalcState.level != null || dropBegBonusPct() > 0; }
  // 換算後機率的說明文字；decayMons = 這頁會被等級差衰減的怪物數（用來提醒「勾鐵匠也不會變」的情況）
  function dropAdjNote(decayMons) {
    var parts = [];
    if (dropCalcState.level != null) {
      if (dropCalcState.blacksmith) {
        parts.push(decayMons > 0
          ? "鐵匠／匠師／神匠不受等級差衰減（二轉爆破士、三轉毀滅者會失去這個效果）。"
          : "已勾鐵匠，但這頁的怪物跟你 Lv" + dropCalcState.level + " 的等級差都不到 30 級，本來就沒有衰減，所以數字不會變。");
      } else {
        parts.push("依你輸入的 Lv" + dropCalcState.level + " 套用等級差衰減" +
          (decayMons > 0 ? "" : "（這頁的怪物等級差都不到 30 級，沒有衰減）") + "。");
      }
    }
    if (dropBegBonusPct() > 0) parts.push((dropCalcState.beg > 0 ? "〔乞討〕Lv" + dropCalcState.beg : "") +
      (dropCalcState.beg > 0 && dropCalcState.dex ? "＋" : "") + (dropCalcState.dex ? "裝備圖鑑 +" + dropCalcState.dex + "%" : "") +
      "：掉落率 ×" + (100 + dropBegBonusPct()) + "%。");
    return parts.length ? "換算後機率：" + parts.join("") : "";
  }
  // 機率（0~1）轉成顯示文字／樣式，沿用原本 pct()/rateClass() 的格式
  function pctP(p) { return pct(p * RATE_DIVISOR); }
  function rateClassP(p) { return rateClass(p * RATE_DIVISOR); }
  // DROP_INDEX 裡同一隻怪可能因為在好幾組（或同組重複）出現而有多筆，算「幾隻怪物會掉」要去重複
  function dropMonsterCount(itemId) {
    var seen = {};
    (DROP_INDEX[String(itemId)] || []).forEach(function (d) { seen[d.m] = true; });
    return Object.keys(seen).length;
  }
  function dropGroupTags(groups) {
    return groups.map(function (g) { return '<span class="group-tag">' + (DROP_GROUP_LABEL[g] || ("組" + g)) + '</span>'; }).join("");
  }
  // blacksmith：遊戲 dropMultiplier() 是 isBlacksmith && secondJob.id !== "bomber" 才免除等級差衰減（一轉鐵匠、二轉匠師、三轉神匠適用；爆破士和從它轉的三轉毀滅者不適用）
  var dropCalcState = { level: null, blacksmith: false, beg: 0, dex: 0 };

  function dropCalcBar() {
    var html = '<div style="display:flex;gap:10px 18px;align-items:center;flex-wrap:wrap;margin-bottom:14px;padding:12px 14px;background:var(--panel-hi);border:1px solid var(--line-hi);border-radius:6px;">';
    html += '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-dim);cursor:pointer;">' +
      '<input type="checkbox" id="dropCalcBlacksmith"' + (dropCalcState.blacksmith ? " checked" : "") + '> 是否為鐵匠／匠師／神匠（爆破士、毀滅者不適用）</label>';
    html += '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-dim);">〔乞討〕' +
      '<select id="dropCalcBeg" style="background:var(--ink-2);color:var(--text);border:1px solid var(--line-hi);border-radius:6px;padding:3px 6px;font-size:12.5px;">' +
      '<option value="0">沒學</option>' + DROP_BEG_SKILL_LEVELS.map(function (v, i) {
        return '<option value="' + (i + 1) + '"' + (dropCalcState.beg === i + 1 ? ' selected' : '') + '>Lv' + (i + 1) + '（+' + v + '%）</option>';
      }).join('') + '</select></label>';
    html += '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-dim);" title="裝備圖鑑「鐵匠」那一條的收集獎勵：收集比例 × 5%（取整數）">裝備圖鑑（鐵匠線）' +
      '<select id="dropCalcDex" style="background:var(--ink-2);color:var(--text);border:1px solid var(--line-hi);border-radius:6px;padding:3px 6px;font-size:12.5px;">' +
      Array.apply(null, Array(DROP_DEX_MAX + 1)).map(function (_x, v) {
        return '<option value="' + v + '"' + (dropCalcState.dex === v ? ' selected' : '') + '>+' + v + '%</option>';
      }).join('') + '</select></label>';
    // 最常見的誤會：以為勾鐵匠會「提升」掉落率，其實只是「不被等級差打折」——勾了鐵匠才顯示這段說明
    if (dropCalcState.blacksmith) {
      html += '<div style="flex-basis:100%;font-size:11.5px;color:var(--text-faint);line-height:1.6;">' +
        '💡 鐵匠不是增加掉落率，而是<b>不受等級差衰減</b>（比怪物高 30 級起掉落會打折：30 級 ×95%…55 級 ×5%）。' +
        (dropCalcState.level == null
          ? '要先在上方輸入<b>你目前的等級</b>，才會看到差別。'
          : '只有比怪物高 30 級以上的怪才會看到差別。') +
        '</div>';
    }
    html += '</div>';
    return html;
  }
  function wireDropCalcBar(onChange) {
    // 快速查看視窗和主畫面可能同時有這個勾選框（同一個 id），要在「這次畫的那一邊」找
    var inPeek = peekMode;
    var $bs = detailTarget().querySelector("#dropCalcBlacksmith");
    var $beg = detailTarget().querySelector("#dropCalcBeg");
    function rerender() {
      peekMode = inPeek;
      try { onChange(); } finally { peekMode = false; }
    }
    if ($bs) $bs.addEventListener("change", function () { dropCalcState.blacksmith = $bs.checked; rerender(); });
    if ($beg) $beg.addEventListener("change", function () { dropCalcState.beg = Number($beg.value) || 0; rerender(); });
    var $dex = detailTarget().querySelector("#dropCalcDex");
    if ($dex) $dex.addEventListener("change", function () { dropCalcState.dex = Number($dex.value) || 0; rerender(); });
  }
  // ---------- 快速查看（彈出視窗）----------
  // 在詳細頁／彈窗裡點物品、怪物、副本連結時，不換掉主畫面，改在彈出視窗裡顯示，關掉就回到原本在看的內容。
  // peekMode 為 true 時，showItem/showMonster/showDungeonDetail 會畫進彈窗、不動左側清單與瀏覽紀錄。
  var peekMode = false;
  var $peekBody = null;
  function detailTarget() { return peekMode ? $peekBody : $detail; }
  // 目前正在顯示的詳細頁（讓上方全域等級欄位變更時可以重新渲染）
  var currentDetail = null;
  function rerenderCurrentDetail() {
    if (!currentDetail) return;
    // 畫面已經換成寵物／副本／任務等其他頁面時，不要把舊的物品／怪物頁蓋回來
    if (!$detail.querySelector('[data-detail-of="' + currentDetail.type + ":" + currentDetail.id + '"]')) return;
    if (currentDetail.type === "monster") showMonster(currentDetail.id);
    else if (currentDetail.type === "map") showMapDetail(currentDetail.id);
    else showItem(currentDetail.id);
  }
  function wireGlobalLevelField() {
    var $gl = document.getElementById("globalDropLevel");
    if (!$gl) return;
    if (dropCalcState.level != null) $gl.value = dropCalcState.level;
    $gl.addEventListener("change", function () {
      dropCalcState.level = $gl.value ? Number($gl.value) : null;
      rerenderCurrentDetail();
    });
  }


  // ---------- 鐵匠鑑定（跟齒輪強化是不同系統，公式反推自遊戲原始程式碼）----------
  // 種類編號照遊戲「現行」的 c_（存檔 v28 起重新編號：舊 3防 4攻速 5必殺 6命中 7迴避 → 新 3命中 4迴避 5防禦 6必殺 7攻速）。
  // 以前用舊編號，修改器寫進存檔的鑑定在遊戲裡會變成別的屬性（例如攻速變迴避）。
  // 10-16 改版：鑑定規則整個換了（bundle tm／om／fm／gm()／ym()）：
  //   ① 每件裝備有自己的屬性池（equipment.json aprPool → APR_POOLS），沒有的才照部位用預設池 APPR_DEFAULT_POOLS
  //   ② 不再是「每種屬性各自擲機率」，改成先照 APPR_COUNT 抽「出幾條」，再從池子裡不重複挑那麼多種
  //   ③ 每條的檔位照 APPR_PPM（基礎鑑定 0 檔機率是 0，抽到就一定有數值），數值＝檔位 × 權重 ÷ 5
  //   ④ 細心鑑定（技能 352／354）有 30%／70% 再多抽一輪，兩輪的種類合併
  var APPR_KIND_NAMES = { 1: "攻擊力", 2: "魔法力", 3: "命中率", 4: "迴避率", 5: "防禦力", 6: "必殺", 7: "攻擊速度", 8: "移動速度", 11: "HP%", 12: "AP%", 13: "增加傷害%", 14: "減少傷害%" };
  var APPR_DEFAULT_POOLS = { // 遊戲 tm：[種類, 權重]
    weapon: [[1, 25], [7, 10], [3, 10], [6, 10], [11, 5]],
    magicWeapon: [[1, 25], [2, 25], [7, 10], [3, 10], [6, 10], [12, 5]],
    armor: [[5, 25], [7, 10], [4, 5], [11, 5], [12, 5]],
    shoes: [[5, 25], [7, 10], [4, 5], [8, 15], [11, 5], [12, 5]],
    accessory: [[1, 5], [2, 5], [5, 5], [7, 5], [3, 5], [4, 5], [6, 5], [8, 5], [11, 5], [12, 5]]
  };
  var APR_POOLS = window.APR_POOLS || [];
  var APPR_GRADES = [-2, -1, 0, 1, 2, 3, 4, 5];
  var APPR_PPM = { // 遊戲 om：各檔位的機率（百萬分比）
    basic: [130000, 240000, 0, 310000, 270000, 20000, 20000, 10000],
    advanced: [103659, 152439, 0, 304878, 341463, 50000, 31707, 15854],
    superior: [71429, 119048, 0, 297619, 380952, 70238, 40476, 20238]
  };
  var APPR_PPM_LABEL = { basic: "一般鑑定", advanced: "高級鑑定（技能 323）", superior: "高級道具鑑定（技能 324）" };
  var APPR_COUNT = { // 遊戲 fm：抽到 0、1、2… 條的機率（百萬分比），飾品池跟其他裝備不同
    accessory: [180000, 300000, 250000, 200000, 50000, 20000],
    gear: [300000, 340000, 200000, 100000, 30000, 5000, 5000, 5000, 5000, 5000, 5000]
  };

  function apprKindName(kind) { return APPR_KIND_NAMES[kind] || ("種類#" + kind); }
  // 遊戲 gm()：apr 21 一律算飾品；武器看 magicJob 旗標分魔法武器
  function apprPart(eq) {
    if (eq.apr === 21) return "accessory";
    if (eq.slot === "weapon") return eq.magicJob ? "magicWeapon" : "weapon";
    if (eq.slot === "feet") return "shoes";
    if (eq.slot === "head" || eq.slot === "body" || eq.slot === "legs" || eq.slot === "shield") return "armor";
    return "accessory";
  }
  function apprPoolOf(eq) {
    if (eq.aprPool != null && APR_POOLS[eq.aprPool]) return APR_POOLS[eq.aprPool];
    return APPR_DEFAULT_POOLS[apprPart(eq)] || [];
  }
  // 抽到幾條的機率：遊戲 mm() 照 APPR_COUNT 抽 n，hm() 再取 min(n, 池子大小)，所以超過池子大小的機率都併到最後一格
  function apprCountChances(eq) {
    var pool = apprPoolOf(eq);
    var table = APPR_COUNT[apprPart(eq) === "accessory" ? "accessory" : "gear"];
    var out = [];
    table.forEach(function (ppm, n) {
      var k = Math.min(n, pool.length);
      out[k] = (out[k] || 0) + ppm / 1e6;
    });
    return out;
  }
  function apprSectionHtml(eq) {
    if (eq.apr == null) return '';
    var pool = apprPoolOf(eq);
    if (!pool.length) return '';
    var html = '<details class="fold-section"><summary class="section-title">鑑定屬性池<span class="fold-hint">點擊展開</span></summary>';
    html += '<div class="empty-note" style="padding:0 0 8px;">到鐵匠（鑑定師）鑑定未鑑定的裝備時，會從下面這些屬性裡<b>不重複</b>挑幾條。' +
      (eq.aprPool != null ? '這件裝備有<b>自己的屬性池</b>（10-16 改版新增）。' : '這件裝備用「' + escapeHtml(apprPart(eq)) + '」部位的預設屬性池。') +
      '<br>出幾條的機率：' + apprCountChances(eq).map(function (p, n) {
        return p > 0 ? n + ' 條 ' + (Math.round(p * 1000) / 10) + '%' : '';
      }).filter(Boolean).join('、') + '。細心鑑定（技能 352／354）有 30%／70% 再多抽一輪、種類合併。</div>';
    html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>屬性</th>' +
      APPR_GRADES.filter(function (g) { return g !== 0; }).map(function (g) { return '<th>' + (g > 0 ? '+' : '') + g + ' 檔</th>'; }).join('') + '</tr></thead><tbody>';
    pool.forEach(function (pair) {
      html += '<tr><td>' + escapeHtml(apprKindName(pair[0])) + '</td>' +
        APPR_GRADES.filter(function (g) { return g !== 0; }).map(function (g) {
          var v = g * pair[1] / 5;
          return '<td><span class="rate' + (v < 0 ? ' low" style="color:var(--red,#c0392b);' : '') + '">' + (v > 0 ? '+' : '') + v + '</span></td>';
        }).join('') + '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div style="overflow-x:auto;margin-top:8px;"><table class="dtable"><thead><tr><th>檔位機率</th>' +
      APPR_GRADES.filter(function (g) { return g !== 0; }).map(function (g) { return '<th>' + (g > 0 ? '+' : '') + g + '</th>'; }).join('') + '</tr></thead><tbody>';
    Object.keys(APPR_PPM).forEach(function (k) {
      html += '<tr><td>' + APPR_PPM_LABEL[k] + '</td>' + APPR_PPM[k].filter(function (_p, i) { return APPR_GRADES[i] !== 0; }).map(function (p) {
        return '<td>' + (Math.round(p / 100) / 100) + '%</td>';
      }).join('') + '</tr>';
    });
    html += '</tbody></table></div></details>';
    return html;
  }

  var TOWNS = window.TOWNS || {};
  var DROP_INDEX = window.DROP_INDEX || {};
  var SHOP_INDEX = window.SHOP_INDEX || {};
  var RADIX_INDEX = window.RADIX_INDEX || {};
  // 名品館（遊戲 NPC「黑市商人」的商城頁面）：用點數計價，1 點換多少金幣每小時變動，所以跟金幣商店分開顯示。
  // update_data.py 寫在 shopIndex.js 的 MALL_INDEX = {towns: [城鎮id], items: {物品id: {points, pack?, category}}}
  var MALL_INDEX = window.MALL_INDEX || { towns: [], items: {} };
  // 名品館匯率：每個整點換一次，只跟「第幾個小時」有關（抄自遊戲 bundle 的 mallView，跟書籤 loader.js 的 mallRate 同一套）。
  // 商品金幣價＝點數×匯率。遊戲改公式時 update_data.py 的「名品館匯率公式檢查」會用紅字提醒，這裡跟 loader.js 要一起改。
  var MALL_HOUR_MS = 36e5;
  function mallRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = s + 1831565813 >>> 0;
      var e = Math.imul(s ^ s >>> 15, 1 | s);
      e = e + Math.imul(e ^ e >>> 7, 61 | e) ^ e;
      return ((e ^ e >>> 14) >>> 0) / 4294967296;
    };
  }
  function mallRate(period) {
    return 20000 + Math.floor(mallRng(Math.imul(period, 2654435761) ^ 1835101292)() * 61) * 500;
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // 價格那格的內容（整點換價時由下面的計時器重畫）
  function mallNowHtml(points) {
    var now = new Date();
    var rate = mallRate(Math.floor(now.getTime() / MALL_HOUR_MS));
    var h = pad2(now.getHours());
    return '<div style="font-size:12px;color:var(--text-dim);margin-bottom:2px;">目前 ' + h + ':00～' + h + ':59 的價格為</div>' +
      '<span class="rate">' + fmtNum(points * rate) + ' 金幣</span>' +
      '<div style="font-size:11.5px;color:var(--text-faint);">' + fmtNum(points) + ' 點 × 1 點＝' + fmtNum(rate) + '</div>';
  }
  // 名品館道具的用途（10-16 新增的 use 欄位，bundle 各面板）
  var MALL_USE_NOTE = {
    "weapon-shape": "武器外形卷軸：在強化面板對身上一把武器使用，複製那把武器的外型，得到限時的「武器外形」裝備（穿在武器外形欄）",
    "marco-stone": "瑪可的魔法石：瑪可套裝用來洗套裝屬性（強化面板「瑪可」）",
    "marco-suit": "瑪可套裝：可以用瑪可的魔法石洗出額外屬性的一件式套裝",
    "wind-inherit": "發條屬性繼承卷軸：在強化面板「繼承」頁，把一件飾品類裝備的發條屬性搬到另一件上（原本那件會消耗掉）",
    "advanced-stall": "進階擺攤：在城鎮開攤位賣東西，每張可以擺一段時間",
    "pet-evolve-leaf": "進化的樹葉：在寵物面板使用（寵物進化用）"
  };
  function mallItemName(id) { var it = (window.ITEMS || {})[String(id)]; return it ? it.name : '#' + id; }
  // 寵物圖鑑獎勵（10-16 新增，bundle claimPetDex()／exchangePetDexAura()）：
  //   每個寵物家族（一階寵物 root 往上進化的所有 6 階以下寵物）收集進度每滿 10% 算一段，
  //   領第 N 段給 leaves[N-1] ×leavesPerStep；第 10 段（100%）另外給這個家族的光環，之後還能用 auraSouls 個寵物之魂再換一個。
  function petDexRewardHtml(id) {
    var R = window.PET_DEX_REWARDS;
    if (!R) return '';
    var lines = [];
    var step = (R.leaves || []).indexOf(Number(id));
    if (step >= 0) lines.push('寵物圖鑑：任一個寵物家族收集到 <b>' + ((step + 1) * 10) + '%</b>（第 ' + (step + 1) + ' 段）時領取，每個家族各給一次 ×' + (R.leavesPerStep || 1) + '。');
    (R.auras || []).forEach(function (a) {
      if (String(a.aura) !== String(id)) return;
      lines.push('寵物圖鑑：<span class="name-link" data-goto-item="' + a.root + '">' + escapeHtml(mallItemName(a.root)) + '</span> 這個家族收集到 <b>100%</b> 時給一個；' +
        '領過之後還能用 ' + (R.auraSouls || 0) + ' 個<span class="name-link" data-goto-item="' + window.PET_SOUL_ID + '">' + escapeHtml(mallItemName(window.PET_SOUL_ID)) + '</span>再換一個。');
    });
    if (!lines.length) return '';
    return '<div class="section-title">寵物圖鑑獎勵</div><div class="empty-note" style="padding:0 0 8px;">' + lines.join('<br>') +
      '<br><span style="font-size:11.5px;color:var(--text-faint);">收集進度＝這個家族（從一階往上進化／冶煉的 6 階以下寵物）擁有過幾種 ÷ 總種數。</span></div>';
  }
  // 「用了會得到這個物品」的名品館道具（武器外形卷軸 → 武器外形），物品頁反查用
  var MALL_PRODUCT_FROM = {};
  Object.keys(MALL_INDEX.items).forEach(function (mid) {
    var m = MALL_INDEX.items[mid];
    if (m.product != null) (MALL_PRODUCT_FROM[String(m.product)] = MALL_PRODUCT_FROM[String(m.product)] || []).push(mid);
    (m.extras || []).forEach(function (ex) {
      (MALL_PRODUCT_FROM[String(ex.itemId)] = MALL_PRODUCT_FROM[String(ex.itemId)] || []).push(mid);
    });
  });
  function mallSectionHtml(id) {
    var m = MALL_INDEX.items[String(id)];
    var html = '';
    if (m) {
      var notes = [];
      if (m.use && MALL_USE_NOTE[m.use]) notes.push(MALL_USE_NOTE[m.use] + '。');
      if (m.product != null) notes.push('用了會得到 <span class="name-link" data-goto-item="' + m.product + '">' + escapeHtml(mallItemName(m.product)) + '</span>。');
      if (m.durationMs) notes.push('期限 ' + potionDurationText(m.durationMs) + '（時間到會消失）。');
      if ((m.extras || []).length) notes.push('買了附贈：' + m.extras.map(function (ex) {
        return '<span class="name-link" data-goto-item="' + ex.itemId + '">' + escapeHtml(mallItemName(ex.itemId)) + '</span> ×' + ex.count;
      }).join('、') + '。');
      html += '<div class="section-title">名品館</div>' +
        '<table class="dtable"><thead><tr><th>NPC</th><th>價格</th><th>分類</th></tr></thead><tbody><tr>' +
        '<td><span class="name-link" style="cursor:default;">黑市商人</span></td>' +
        '<td data-mall-points="' + m.points + '">' + mallNowHtml(m.points) + '</td>' +
        '<td>' + escapeHtml(m.category || "-") + (m.pack ? '<span class="group-tag">一次 ' + m.pack + ' 個</span>' : '') + '</td>' +
        '</tr></tbody></table>' +
        (notes.length ? '<div class="empty-note" style="padding:6px 0 0;">' + notes.join('<br>') + '</div>' : '') +
        '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">1 點折合多少金幣每個整點換一次（' + fmtNum(20000) + '～' + fmtNum(50000) + '），價格會自動跟著更新。</div>';
    }
    var from = MALL_PRODUCT_FROM[String(id)] || [];
    if (from.length) {
      html += '<div class="section-title">名品館道具換得</div><div class="empty-note" style="padding:0 0 8px;">' + from.map(function (mid) {
        var fm = MALL_INDEX.items[mid];
        return '<span class="name-link" data-goto-item="' + mid + '">' + escapeHtml(mallItemName(mid)) + '</span>' +
          (fm.product != null && String(fm.product) === String(id) ? '（使用後得到' + (fm.durationMs ? '，限時 ' + potionDurationText(fm.durationMs) : '') + '）' : '（購買附贈）');
      }).join('<br>') + '</div>';
    }
    return html;
  }
  // 限時加成道具（藥水／符咒／福袋）的效果：MALL_INDEX.potions = {物品id: {stat, amount, durationMs, maxLv?}}，文字照遊戲 dS()
  var POTION_STAT_LABEL = { exp: "經驗值", drop: "道具掉落率", atk: "攻擊力", mag: "魔法力", hit: "命中", aspd: "攻擊速度", def: "防禦力", eva: "迴避" };
  // 情侶道具（10-27 新增，stat 開頭是 couple）：情侶要在隊上才有效果，文字照遊戲 cw()
  var COUPLE_POTION_TEXT = {
    coupleExp: function (n) { return '經驗值 +' + n + '%'; }, coupleMove: function (n) { return '兩人移動速度 +' + n; },
    coupleAspd: function (n) { return '兩人攻擊速度 +' + n; }, coupleGuard: function (n) { return '替情侶擋 ' + n + '% 傷害'; },
    coupleShare: function (n) { return '喝藥分情侶 ' + n + '%'; }
  };
  function potionDurationText(ms) {
    var min = Math.round(ms / 60000);
    if (min >= 1440 && min % 1440 === 0) return (min / 1440) + ' 天';
    if (min >= 60 && min % 60 === 0) return (min / 60) + ' 小時';
    return min + ' 分鐘';
  }
  // 釣魚經驗表（10-10 新增）：FISHING_EXP = {from, exp[]}，角色 Lv ≥ from 時每釣一竿給 exp[Lv - from]，超過表尾用最後一個（遊戲 yw()）
  var FISHING_EXP = window.FISHING_EXP || null;
  var POTION_PCT_KINDS = { 13: true, 14: true, 22: true, 23: true }; // 數值後面要加 % 的裝備選項
  // 效果那一句照遊戲 cw() 的寫法：釣魚的兩種（10-10 新增）沒有百分比，變身藥水是一串裝備選項
  function potionEffectText(p) {
    if (p.stat === "fishHook") return '釣魚一竿釣 ' + (p.baits || 1) + ' 樣';
    if (p.stat === "fishExp") return '釣魚得經驗';
    if (COUPLE_POTION_TEXT[p.stat]) return COUPLE_POTION_TEXT[p.stat](p.amount);
    if (p.stat === "maxHp") return 'HP 上限 +' + fmtNum(p.amount);
    if (p.stat === "morph" || p.stat === "petMorph") {
      var head = p.stat === "petMorph" ? '寵物幻化' : '變身';
      if (!p.bonus || !p.bonus.length) return head + '（沒有加成）';
      return head + '，' + p.bonus.map(function (b) {
        var k = (window.ENCHANT_KINDS || []).filter(function (x) { return x.kind === b.kind; })[0];
        return (k ? k.name : '#' + b.kind) + ' +' + b.value + (POTION_PCT_KINDS[b.kind] ? '%' : '');
      }).join('、');
    }
    return (POTION_STAT_LABEL[p.stat] || p.stat) + ' +' + p.amount + (p.stat === "aspd" ? '' : '%');
  }
  // 等級 → 每竿經驗的顯示文字（沒填等級是空字串；等級不到門檻時說明要幾級）
  function fishExpText(lv) {
    if (!FISHING_EXP || !FISHING_EXP.exp.length || !lv) return '';
    if (lv < FISHING_EXP.from) return '要 Lv' + FISHING_EXP.from + ' 以上';
    return fmtNum(FISHING_EXP.exp[Math.min(lv - FISHING_EXP.from, FISHING_EXP.exp.length - 1)]);
  }
  document.addEventListener("input", function (e) {
    if (!e.target.matches || !e.target.matches("[data-fish-exp-lv]")) return;
    var out = e.target.parentNode.querySelector("[data-fish-exp-out]");
    if (out) out.value = fishExpText(Math.floor(Number(e.target.value)) || 0);
  });
  function potionNoteHtml(id) {
    var p = (MALL_INDEX.potions || {})[String(id)];
    if (!p) return '';
    var fishing = p.stat === "fishHook" || p.stat === "fishExp";
    var timed = p.stat === "exp" || p.stat === "drop" || fishing;
    var extra = '';
    if (p.stat === "fishHook") extra += '<br>每一竿同時用 ' + (p.baits || 1) + ' 個魚餌、釣上 ' + (p.baits || 1) + ' 樣東西（魚餌不夠就有幾個用幾個）。';
    if (COUPLE_POTION_TEXT[p.stat]) extra += '<br>⚠️ 要<b>情侶在隊上</b>才有效果' + (window.EVENTS && EVENTS.couple ? sysGuideLinkHtml("couple", "看情侶系統說明") : '。');
    if (p.stat === "petMorph") extra += '<br>⚠️ 要<b>帶著寵物</b>才能用。';
    if (p.stat === "fishExp" && FISHING_EXP && FISHING_EXP.exp.length) {
      // 等級自己輸入、經驗值自動算（唯讀）；預設帶上方「你目前的等級」，沒填就空著
      var myLv = Number((document.getElementById("globalDropLevel") || {}).value) || 0;
      extra += '<br>效果期間每釣一竿就拿一次經驗，給多少看角色等級 ' +
        '<input type="number" data-fish-exp-lv="1" min="1" max="999" placeholder="等級" value="' + (myLv || '') + '" style="width:76px;padding:3px 6px;">' +
        ' 經驗值 <input type="text" data-fish-exp-out="1" readonly tabindex="-1" value="' + escapeHtml(fishExpText(myLv)) + '" style="width:150px;padding:3px 6px;">';
    }
    return '<div class="equip-box" style="font-size:13px;line-height:1.9;margin-bottom:14px;">' +
      (timed ? '🍀 使用' : '🧪 喝下') + '後：<b>' + escapeHtml(potionEffectText(p)) + '</b>，持續 ' +
      potionDurationText(p.durationMs) + '。' + extra +
      (p.maxLv != null ? '<br>⚠️ <b>限 Lv' + p.maxLv + ' 以下</b>的角色使用，超過就不能用。' : '') +
      (p.minLv != null ? '<br>⚠️ 要 <b>Lv' + p.minLv + '</b> 以上才能用。' : '') +
      (p.minFame != null ? '<br>⚠️ 要<b>累積名聲 ' + fmtNum(p.minFame) + '</b> 以上才能用。' : '') + '</div>';
  }
  // 頁面一直開著跨過整點時，把畫面上的名品館價格換成新時段的
  setInterval(function () {
    document.querySelectorAll("[data-mall-points]").forEach(function (td) {
      var html = mallNowHtml(Number(td.getAttribute("data-mall-points")));
      if (td.innerHTML !== html) td.innerHTML = html;
    });
  }, 30000);
  var FORGE_BY_BOOK = window.FORGE_BY_BOOK || {};
  var FORGE_BY_PRODUCT = window.FORGE_BY_PRODUCT || {};
  var FORGE_PART_NAME = { weapon: "武器", armor: "防具", accessory: "配件" };
  function forgeSkillName(part) {
    return (FORGE_PART_NAME[part] || "") + "鍛造";
  }
  // 鍛造成功後抽出某個成品的機率（%）。chances 跟 products 一一對應，是 2026-09-18 改版後才有的欄位，
  // 舊資料沒有就回傳 null，畫面上就不顯示機率。
  function forgeProductChance(book, itemId) {
    if (!book || !book.chances) return null;
    var idx = book.products.indexOf(Number(itemId));
    return idx < 0 ? null : book.chances[idx];
  }
  function forgeChanceHtml(book, itemId) {
    var c = forgeProductChance(book, itemId);
    if (c == null) return '';
    return '<span class="' + rateClassP(c / 100) + '">' + pctP(c / 100) + '</span>';
  }
  var COOK_BY_PRODUCT = window.COOK_BY_PRODUCT || {};
  var COOK_BY_INGREDIENT = window.COOK_BY_INGREDIENT || {};
  var COOK_TIER_NAME = { 1: "第1階", 2: "第2階", 3: "第3階" };
  var ALCHEMY_BY_BOOK = window.ALCHEMY_BY_BOOK || {};
  var ALCHEMY_BY_PRODUCT = window.ALCHEMY_BY_PRODUCT || {};
  var ALCHEMY_BOMBS = window.ALCHEMY_BOMBS || {};
  var DUNGEON_BY_ID = window.DUNGEON_BY_ID || {};
  var MONSTER_TO_DUNGEONS = window.MONSTER_TO_DUNGEONS || {};
  // 10-23 改版新增（update_data.py build_hunt_systems → 希望/huntIndex.js）
  var MONSTER_DEX = window.MONSTER_DEX || {};          // 怪物id → [銀牌擊殺數, 金牌擊殺數]
  var MONSTER_DEX_BONUS = window.MONSTER_DEX_BONUS || { bronze: 0, silver: 1, gold: 5 };
  var WARDROBE = window.WARDROBE || { series: [], npc: {} };
  var MARKET = window.MARKET || { buy: {}, sell: {}, npc: {} };
  var DUNGEON_DROPS = window.DUNGEON_DROPS || {};      // 副本地圖id → [[物品, 機率ppm]]
  var WARDROBE_BY_ITEM = {}, WARDROBE_BY_MONSTER = {}, DUNGEON_DROPS_BY_ITEM = {};
  WARDROBE.series.forEach(function (s) {
    var total = s.items.reduce(function (sum, r) { return sum + (r[1] > 0 ? r[1] : 0); }, 0);
    s.total = total;
    (WARDROBE_BY_MONSTER[s.monster] = WARDROBE_BY_MONSTER[s.monster] || []).push(s);
    s.items.forEach(function (r) {
      if (r[1] > 0) (WARDROBE_BY_ITEM[r[0]] = WARDROBE_BY_ITEM[r[0]] || []).push({ series: s, pct: r[1] * 100 / total });
    });
  });
  Object.keys(DUNGEON_DROPS).forEach(function (mapId) {
    DUNGEON_DROPS[mapId].forEach(function (r) {
      (DUNGEON_DROPS_BY_ITEM[r[0]] = DUNGEON_DROPS_BY_ITEM[r[0]] || []).push({ map: mapId, r: r[1] });
    });
  });
  var BOX_BY_ID = window.BOX_BY_ID || {};
  var ITEM_TO_BOXES = window.ITEM_TO_BOXES || {};
  var DUNGEON_TO_BOXES = window.DUNGEON_TO_BOXES || {};
  var PET_INFO = window.PET_INFO || {};
  var PET_EVOLVE_FROM = window.PET_EVOLVE_FROM || {};
  var MAIN_QUEST_LINES = window.MAIN_QUEST_LINES || {};
  var QUEST_FLAG_INFO = window.QUEST_FLAG_INFO || {};
  var QUEST_ITEM_GIVES = window.QUEST_ITEM_GIVES || {};
  var MAP_REQS = window.MAP_REQS || {};
  var ITEM_QUEST_USES = window.ITEM_QUEST_USES || {};
  var ITEM_PET_EVOLVE_USES = window.ITEM_PET_EVOLVE_USES || {};
  var ITEM_KILL_SOURCE = window.ITEM_KILL_SOURCE || {};
  var ITEM_ORIGIN = window.ITEM_ORIGIN || {};
  var BPET_CRAFT_SOURCE = window.BPET_CRAFT_SOURCE || {};
  // 同一成品的全部製作書（屬性自然石有 4 本）；舊資料沒有就退回上面的單一配方
  var BPET_CRAFT_SOURCE_ALL = window.BPET_CRAFT_SOURCE_ALL || null;
  // 2026-09-28 改版新增的取得方式（update_data.py 產生）
  var EXCHANGE_OFFERS = window.EXCHANGE_OFFERS || [];
  var EXCHANGE_BY_GET = window.EXCHANGE_BY_GET || {};
  var EXCHANGE_BY_GIVE = window.EXCHANGE_BY_GIVE || {};
  var GM_DICE = window.GM_DICE || null;
  var FISHING_SOCK = window.FISHING_SOCK || null;
  var GEMS = window.GEMS || null;
  var JOB_ADVANCE = window.JOB_ADVANCE || null;
  var LETTER_SOURCE = window.LETTER_SOURCE || {};
  var LETTER_BY_MONSTER = window.LETTER_BY_MONSTER || {};
  // 物品取得方式，三種來源合併判斷：
  // 1. ITEM_ORIGIN（掃過每個 NPC 完整對話樹得到的，比較準）：kind=npc 代表對話直接給的，
  //    kind=event 代表這棵對話樹沒有任何 NPC 認領，多半是戰鬥/狩獵事件觸發。
  // 2. ITEM_KILL_SOURCE（舊來源，只涵蓋 kill-trees.json 收錄的部分，但這個資料裡有怪物名稱）。
  // 3. BPET_CRAFT_SOURCE（戰寵相關的製作書配方，例如屬性自然石）。
  // event 類型的優先用 ITEM_KILL_SOURCE 補上怪物名稱，兩邊都查不到就不顯示，不用猜。
  function itemKillSourceText(iid) {
    var origins = ITEM_ORIGIN[String(iid)] || [];
    var killSrc = ITEM_KILL_SOURCE[String(iid)];
    var craftSrc = BPET_CRAFT_SOURCE[String(iid)];
    var npcOrigins = origins.filter(function (o) { return o.kind === "npc" && o.npcName; });
    var eventOrigins = origins.filter(function (o) { return o.kind === "event"; });
    var lines = [];
    if (npcOrigins.length) {
      lines.push("取得方式：去找 " + npcOrigins.map(function (o) {
        var needHtml = o.needItemId ? "（需先持有 " + itemChip(o.needItemId) + "）" : "";
        return "<b>" + escapeHtml(o.npcName) + "</b>" + needHtml;
      }).join("　或　") + " 取得");
    }
    if (killSrc) {
      var monsterHtml = killSrc.monsterId
        ? '<span class="name-link" data-goto-monster="' + killSrc.monsterId + '">' + escapeHtml(killSrc.monsterName) + '</span>'
        : escapeHtml(killSrc.monsterName || "未知怪物");
      var needHtml2 = killSrc.needItemId ? "（需先持有 " + itemChip(killSrc.needItemId) + "）" : "";
      lines.push("取得方式：向 " + monsterHtml + " 提出要求取得（狩獵／戰鬥觸發）" + needHtml2);
    } else if (eventOrigins.length && !npcOrigins.length) {
      lines.push("取得方式：戰鬥／狩獵事件觸發（查不到是哪隻怪物）");
    }
    var craftList = BPET_CRAFT_SOURCE_ALL && BPET_CRAFT_SOURCE_ALL[String(iid)] ? BPET_CRAFT_SOURCE_ALL[String(iid)] : (craftSrc ? [craftSrc] : []);
    craftList.forEach(function (cs) {
      var matsHtml = (cs.mats || []).map(function (m) { return itemChip(m[0], m[1]); }).join("");
      var keysHtml = (cs.keys || []).map(function (k) { return itemChip(k); }).join("");
      lines.push("取得方式：" + (cs.npc ? "找 <b>" + escapeHtml(cs.npc) + "</b> " : "") + "用 " + itemChip(cs.bookId) + " 製作，材料：" + matsHtml +
        (keysHtml ? "，身上要帶 " + keysHtml + "（不會消耗）" : "") +
        "，花費 " + fmtNum(cs.gold) + " 金幣，成功率 " + cs.ratePct + "%");
    });
    (LETTER_SOURCE[String(iid)] || []).forEach(function (ls) {
      var monsterHtml = ls.monsterId
        ? '<span class="name-link" data-goto-monster="' + ls.monsterId + '">' + escapeHtml(ls.monsterName || ("怪物#" + ls.monsterId)) + '</span>'
        : "未知怪物";
      var needHtml3 = ls.itemId ? "，並繳交 " + itemChip(ls.itemId, ls.count) : "";
      var placeHtml = ls.places && ls.places.length ? "（" + ls.places.map(escapeHtml).join("／") + "）" : "";
      var rewardParts = [];
      if (ls.fame) rewardParts.push("名聲 +" + fmtNum(ls.fame));
      if (ls.gold) rewardParts.push(fmtNum(ls.gold) + " 金幣");
      lines.push("取得方式：打倒 " + monsterHtml + " 掉落，交給 <b>" + escapeHtml(ls.npcName) + "</b>" + placeHtml + needHtml3 +
        (rewardParts.length ? "，可換 " + rewardParts.join("、") : ""));
    });
    return lines.join("<br>");
  }
  var PET_STAT_LABEL = { atk: "攻", def: "防", mag: "魔", aspd: "攻速", crit: "爆擊", eva: "迴避", mspd: "移速", hit: "命中", dmgDealtPct: "增傷" };
  // 照遊戲 vy()（飽食度 hunger 在存檔 v39 拿掉了）：每個屬性各自看，grow > 0 而且 growth[屬性][grow-1] 有值就用那個，
  // 沒有 growth 陣列的屬性（或 grow 0），固定用基礎資料裡的數字。
  function petStatAt(pet, statKey, grow) {
    var curve = pet.growth && pet.growth[statKey];
    if (curve && grow > 0 && curve[grow - 1] !== undefined) return curve[grow - 1];
    return (pet.stats && pet.stats[statKey]) || 0;
  }
  var CHANGELOG = window.CHANGELOG || [];
  var RATE_DIVISOR = window.RATE_DIVISOR || 1000000;
  // 鍛造時抽到基礎成品後，還有額外 3% 機率換成這裡列出的版本（見 FORGE_BY_PRODUCT 裡的 viaVariant 欄位）。
  var FORGE_VARIANT_LABEL = { g: "強化版", crit: "必殺增強型", hit: "命中增加型", speed: "攻擊速度型" };

  // ---------- 索引：先把 id 轉成陣列方便搜尋 ----------
  // 裝備能力對照：標籤跟遊戲裝備介面（bundle 的 BN 表：攻/魔/防/爆/命中/迴避/攻速/移速/增傷%/減傷%）一致，
  // 遊戲是數值 > 0 才顯示「+」，「僅查詢裝備能力」模式也只找 > 0 的。aliases 是玩家常打的其他說法。
  var EQUIP_ABILITIES = [
    { key: "atk", label: "攻擊", aliases: ["攻", "攻擊力"] },
    { key: "magic", label: "魔法", aliases: ["魔", "魔法力"] },
    { key: "def", label: "防禦", aliases: ["防", "防禦力"] },
    { key: "crit", label: "必殺", aliases: ["爆", "爆擊", "必殺率"] },
    { key: "hit", label: "命中", aliases: ["命中率"] },
    { key: "eva", label: "迴避", aliases: ["迴避率"] },
    { key: "atkSpeed", label: "攻速", aliases: ["攻擊速度"] },
    { key: "moveSpeed", label: "移速", aliases: ["移動速度"] },
    { key: "dmgDealtPct", label: "增傷", unit: "%", aliases: ["增加傷害", "傷害加成"] },
    { key: "dmgTakenPct", label: "減傷", unit: "%", aliases: ["減少傷害"] }
  ];
  var EQUIP_ABILITY_BY_KEY = {};
  EQUIP_ABILITIES.forEach(function (a) { EQUIP_ABILITY_BY_KEY[a.key] = a; });
  // 一個關鍵字對到哪些能力：完全相同的名稱優先；沒有才用部分比對（例如「傷害」同時對到增傷、減傷）
  function resolveAbilityToken(token) {
    var exact = EQUIP_ABILITIES.filter(function (a) { return a.label === token || a.aliases.indexOf(token) !== -1; });
    if (exact.length) return exact.map(function (a) { return a.key; });
    return EQUIP_ABILITIES.filter(function (a) {
      return [a.label].concat(a.aliases).some(function (name) { return name.indexOf(token) !== -1; });
    }).map(function (a) { return a.key; });
  }
  var currentAbilityFields = [];
  var currentAbilityTotal = null; // 僅查詢裝備能力模式：符合的總件數（清單只列前 ABILITY_RESULT_LIMIT 件）
  var currentAbilityConditionText = ""; // 僅查詢裝備能力模式：把解讀後的條件列在清單上方，讓玩家確認有沒有打錯
  var ABILITY_RESULT_LIMIT = 500;
  var itemList = Object.keys(ITEMS).map(function (id) {
    return { id: id, name: ITEMS[id].name };
  });
  var monsterList = Object.keys(MONSTERS).map(function (id) {
    return { id: id, name: MONSTERS[id].name, lv: MONSTERS[id].lv };
  });

  // 名稱比對：-1＝不符；0＝關鍵字連續出現（原本的做法）；>0＝字依序出現但中間隔了字（例如「木劍」對「木製劍」），數字越小越接近。
  // 關鍵字裡的空白不算字。
  function nameMatchGap(name, q) {
    if (name.indexOf(q) !== -1) return 0;
    var chars = Array.from(q.replace(/\s+/g, ""));
    if (chars.length < 2) return -1;
    var pos = -1, first = -1;
    for (var i = 0; i < chars.length; i++) {
      pos = name.indexOf(chars[i], pos + 1);
      if (pos === -1) return -1;
      if (i === 0) first = pos;
    }
    return (pos - first + 1) - chars.length + 1;
  }
  // 從清單挑出符合的：連續的照原順序在前，不連續的依間隔小→大、名稱短→長排在後面，並標上 loose:true
  function matchByName(list, q, extraFilter) {
    var exact = [], loose = [];
    list.forEach(function (entry) {
      if (extraFilter && !extraFilter(entry)) return;
      var gap = nameMatchGap(entry.name, q);
      if (gap === 0) exact.push(entry);
      else if (gap > 0) loose.push({ entry: entry, gap: gap });
    });
    loose.sort(function (a, b) { return a.gap - b.gap || a.entry.name.length - b.entry.name.length; });
    return exact.concat(loose.map(function (l) {
      var copy = {};
      Object.keys(l.entry).forEach(function (k) { copy[k] = l.entry[k]; });
      copy.loose = true;
      return copy;
    }));
  }

  // 搜尋列前的分類下拉：裝備部位看 equip.slot；物品分類用 items.json 的 c（遊戲背包分頁 GL 表的名稱與順序）
  var ITEM_CATEGORY_OPTIONS = [["heal", "恢復"], ["use", "消耗"], ["material", "材料"], ["junk", "雜物"], ["box", "寶箱"], ["pet", "寵物"], ["bpet", "戰寵"], ["quest", "任務"]];
  var HAS_ITEM_CATEGORY_DATA = Object.keys(ITEMS).some(function (id) { return ITEMS[id].c; });
  var CATEGORY_BROWSE_LIMIT = 500;
  var currentBrowseTotal = null; // 沒輸入關鍵字、只選分類時：該分類的總件數（清單最多列 CATEGORY_BROWSE_LIMIT 件）
  function categoryFilterValue() {
    return $searchCategory ? $searchCategory.value : "";
  }
  function passesCategoryFilter(id) {
    var v = categoryFilterValue();
    if (!v) return true;
    var it = ITEMS[id];
    if (!it) return false;
    if (v === "equip:*") return !!it.equip || it.c === "equip";
    if (v.indexOf("equip:") === 0) return !!it.equip && it.equip.slot === v.slice(6);
    if (v === "cat:general") return !it.equip && it.c !== "equip" && it.c !== "quest";
    return it.c === v.slice(4);
  }
  function categoryFilterLabel() {
    return $searchCategory && $searchCategory.value ? $searchCategory.options[$searchCategory.selectedIndex].text : "";
  }
  // 裝備能力搜尋：輸入這些關鍵字，會額外把「有這項能力」的裝備也列進搜尋結果，
  // 不是名稱比對，是直接看裝備資料裡對應欄位有沒有大於 0。之後如果又發現新能力欄位，
  // 在這裡加一行對照就好，不用改搜尋邏輯本身。
  var ABILITY_KEYWORDS = {
    "減傷": "dmgTakenPct", "減少傷害": "dmgTakenPct",
    "增傷": "dmgDealtPct", "增加傷害": "dmgDealtPct", "傷害加成": "dmgDealtPct"
  };
  function findAbilityField(q) {
    if (ABILITY_KEYWORDS[q]) return ABILITY_KEYWORDS[q];
    var found = null;
    Object.keys(ABILITY_KEYWORDS).forEach(function (alias) {
      if (!found && (alias.indexOf(q) !== -1 || q.indexOf(alias) !== -1)) found = ABILITY_KEYWORDS[alias];
    });
    return found;
  }

  // ---------- DOM ----------
  var $input = document.getElementById("searchInput");
  var $abilityOnly = document.getElementById("abilityOnly");
  var EQUIP_SLOTS_FOR_FILTER = window.EQUIP_SLOTS || {}; // 下方職業／部位篩選用的 EQUIP_SLOTS 變數在後面才宣告，這裡先直接讀 window
  var $searchCategory = document.getElementById("searchCategory");
  if ($searchCategory) {
    var catHtml = '<option value="">全部分類</option><optgroup label="裝備部位"><option value="equip:*">全部裝備</option>';
    var usedSlots = {};
    Object.keys(ITEMS).forEach(function (id) { if (ITEMS[id].equip) usedSlots[ITEMS[id].equip.slot] = true; });
    Object.keys(EQUIP_SLOTS_FOR_FILTER).forEach(function (slotKey) {
      if (usedSlots[slotKey]) catHtml += '<option value="equip:' + slotKey + '">' + escapeHtml(EQUIP_SLOTS_FOR_FILTER[slotKey]) + '</option>';
    });
    catHtml += '</optgroup><optgroup label="物品分類"' + (HAS_ITEM_CATEGORY_DATA ? "" : ' disabled') + '>' +
      '<option value="cat:general">一般物品（裝備、任務以外）</option>' +
      ITEM_CATEGORY_OPTIONS.map(function (c) { return '<option value="cat:' + c[0] + '">' + c[1] + '</option>'; }).join("") +
      '</optgroup>';
    $searchCategory.innerHTML = catHtml;
    if (!HAS_ITEM_CATEGORY_DATA) $searchCategory.title = "物品分類要重新執行 update_data.py 才能用（裝備部位可以用）";
    $searchCategory.addEventListener("change", function () {
      resetNavHistory();
      runSearch($input.value);
    });
  }
  var $obtainableOnly = document.getElementById("obtainableOnly");
  if ($obtainableOnly) {
    if (!window.ITEM_OBTAIN) {
      $obtainableOnly.disabled = true;
      $obtainableOnly.parentNode.title = "資料檔是舊版，請重新執行 update_data.py 才能使用";
      $obtainableOnly.parentNode.style.opacity = ".5";
    }
    $obtainableOnly.addEventListener("change", function () {
      resetNavHistory();
      runSearch($input.value);
    });
  }
  var SEARCH_PLACEHOLDER_DEFAULT = $input ? $input.placeholder : "";
  if ($abilityOnly) {
    $abilityOnly.addEventListener("change", function () {
      $input.placeholder = $abilityOnly.checked ? "輸入裝備能力，例如：魔法、魔法力>20 攻速<10" : SEARCH_PLACEHOLDER_DEFAULT;
      resetNavHistory();
      runSearch($input.value);
    });
  }
  var $resultList = document.getElementById("resultList");
  var $resultTitle = document.getElementById("resultTitle");
  var $resultCount = document.getElementById("resultCount");
  var $detail = document.getElementById("detailPanel");
  var $hintRow = document.getElementById("hintRow");
  var $genTime = document.getElementById("genTime");

  if ($genTime && window.GENERATED_AT) {
    try {
      var d = new Date(window.GENERATED_AT);
      var pad = function (n) { return String(n).padStart(2, "0"); };
      $genTime.textContent = d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate() +
        " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    } catch (e) { $genTime.textContent = window.GENERATED_AT; }
  }

  // ---------- 小工具 ----------
  function pct(rate) {
    var p = (rate / RATE_DIVISOR) * 100;
    if (p >= 10) return p.toFixed(1) + "%";
    if (p >= 1) return p.toFixed(2) + "%";
    if (p >= 0.01) return p.toFixed(3) + "%";
    if (p >= 0.0001 || p === 0) return p.toFixed(4) + "%";
    return "< 0.0001%";  // 變體平均之後有些機率小到 4 位小數顯示不出來
  }
  function rateClass(rate) {
    var p = (rate / RATE_DIVISOR) * 100;
    return p < 1 ? "rate low" : "rate";
  }
  function mapName(id) { return MAPS[String(id)] || ("地圖#" + id); }
  // 地圖進入條件（update_data.py 照 world.json 傳送門條件＋地圖 reqLevel 算的）：[{lv, fame}]，任一組達到就走得到
  var MAP_ACCESS = window.MAP_ACCESS || {};
  var gameCurrentMap = null; // 書籤從遊戲帶來的目前地圖（網址 map=），怪物頁會在那張地圖標「你在這裡」
  function mapAccessText(mid) {
    var opts = MAP_ACCESS[String(mid)];
    if (!opts || !opts.length) return "";
    return opts.map(function (o) {
      return "Lv" + o.lv + (o.fame ? "＋累計名聲 " + fmtNum(o.fame) : "");
    }).join(" 或 ") + " 才走得到";
  }
  // 廢墟地圖的名聲懲罰（maps.json penalty，遊戲 fieldPenalty）：累計名聲 < fame 時，待在這張地圖能力大幅下降
  var MAP_PENALTY = window.MAP_PENALTY || {};
  var PENALTY_STAT_LABEL = { atk: "攻擊", mag: "魔法", def: "防禦", hit: "命中", eva: "迴避", crit: "必殺", aspd: "攻速", mspd: "移速", hpPct: "HP", maxHp: "HP 上限", maxAp: "AP 上限" };
  function penaltyEffectText(p) {
    var byVal = {}, order = [];
    Object.keys(p.stats || {}).forEach(function (k) {
      var v = p.stats[k];
      if (!v) return;
      if (!byVal[v]) { byVal[v] = []; order.push(v); }
      byVal[v].push(PENALTY_STAT_LABEL[k] || k);
    });
    var parts = order.map(function (v) { return byVal[v].join("、") + " " + (v > 0 ? "+" : "") + v + "%"; });
    // taken 跟裝備的「減少傷害」同一個欄位：負的代表受到的傷害變多
    if (p.taken) parts.push("受到的傷害 " + (p.taken < 0 ? "+" + (-p.taken) : "-" + p.taken) + "%");
    if (p.dealt) parts.push("造成的傷害 " + (p.dealt > 0 ? "+" : "") + p.dealt + "%");
    if (p.dropPct) parts.push("掉落率 " + (p.dropPct > 0 ? "+" : "") + p.dropPct + "%");
    return parts.join("；");
  }
  // 地圖固定減益（maps.json debuff，遊戲 fieldDebuff，11-04 新增）：待在這張圖就一直有，跟名聲無關
  var MAP_DEBUFF = window.MAP_DEBUFF || {};
  function ruinPenaltyWarningHtml(mapIds) {
    var hits = (mapIds || []).filter(function (mid) { return MAP_PENALTY[String(mid)] || MAP_DEBUFF[String(mid)]; });
    if (!hits.length) return "";
    var p = MAP_PENALTY[String(hits[0])];
    var d = MAP_DEBUFF[String(hits[0])];
    var where = '〔' + escapeHtml(hits.map(mapName).join("、")) + '〕';
    var these = hits.length > 1 ? '些' : '張';
    var statPct = p && p.stats ? (p.stats.atk || 0) : 0;
    var html = '<div class="ruin-warn">';
    if (p) {
      html += '<div class="ruin-warn-title">⚠️ 廢墟地圖：累計名聲不到 ' + fmtNum(p.fame) + '，能力值' + (statPct ? '會被扣 ' + (-statPct) + '%' : '會下降') +
        (p.dropPct ? '、掉落率 ' + p.dropPct + '%' : '') + '！</div>' +
        '<div class="ruin-warn-body">這隻怪物出現在' + where + '。' +
        '角色的<b>累計名聲</b>低於 ' + fmtNum(p.fame) + ' 時，待在這' + these + '地圖會：' +
        escapeHtml(penaltyEffectText(p)) + '。名聲夠了就不會被扣。';
    } else {
      html += '<div class="ruin-warn-title">⚠️ 這' + these + '地圖有固定減益</div><div class="ruin-warn-body">這隻怪物出現在' + where + '。';
    }
    if (d && (d.taken || d.dealt)) {
      html += (p ? '<br>' : '') + '另外，不管名聲夠不夠，待在這' + these + '地圖一定會有固定減益：' +
        escapeHtml(penaltyEffectText({ taken: d.taken, dealt: d.dealt })) + '。';
    }
    return html + '</div></div>';
  }
  function townName(id) {
    var t = TOWNS[String(id)];
    if (t) return t.name;
    return mapName(id);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtNum(n) {
    return Number(n).toLocaleString("zh-Hant");
  }
  // 大數字縮寫（超過 9999）：取最大單位＋下一段的千／百位，有捨去就加「多」。
  // 例：10000→1萬、250000000→2億5千萬、452000→45萬2千、1034865→103萬4千多、4127547868864→4兆1千多億
  var NUM_UNITS = [[1e12, "兆"], [1e8, "億"], [1e4, "萬"]];
  function chineseNumAbbr(value) {
    var sign = value < 0 ? "-" : "";
    var n = Math.floor(Math.abs(value));
    for (var i = 0; i < NUM_UNITS.length; i++) {
      var unit = NUM_UNITS[i][0];
      if (n < unit) continue;
      var major = Math.floor(n / unit), rem = n - major * unit;
      var lower = i + 1 < NUM_UNITS.length ? NUM_UNITS[i + 1] : [1, ""];
      var seg = Math.floor(rem / lower[0]);
      var dropped = rem - seg * lower[0] > 0;
      var segText = "";
      if (seg >= 1000) { segText = Math.floor(seg / 1000) + "千"; dropped = dropped || seg % 1000 > 0; }
      else if (seg >= 100) { segText = Math.floor(seg / 100) + "百"; dropped = dropped || seg % 100 > 0; }
      else if (seg > 0) { dropped = true; }
      var text = sign + major + NUM_UNITS[i][1];
      if (segText) text += segText + (dropped ? "多" : "") + lower[1];
      else if (dropped) text += "多";
      return text;
    }
    return sign + fmtNum(n);
  }
  // 數值格用：≤9999 直接顯示；超過就顯示縮寫，點一下切換完整數字（document 層處理 data-num-toggle）
  function bigNumHtml(value, prefix) {
    prefix = prefix || "";
    var n = Number(value) || 0;
    if (Math.abs(n) <= 9999) return escapeHtml(prefix + fmtNum(n));
    var shortText = prefix + chineseNumAbbr(n), fullText = prefix + fmtNum(n);
    return '<span class="num-abbr" data-num-toggle="short" data-short="' + escapeHtml(shortText) + '" data-full="' + escapeHtml(fullText) +
      '" title="點一下看完整數字">' + escapeHtml(shortText) + '</span>';
  }
  // 物品編號在 ITEMS 裡查不到時（例如遊戲剛更新、資料還沒補齊），一律顯示「無資料」，
  // 不要把編號秀給玩家看；查不到的也不給點擊連結，因為點了也沒有對應頁面可以看。
  // suffixHtml：接在名稱後面的額外內容（例如鍛造成品的機率），可省略
  // 物品／戰寵技能圖示：照遊戲 ItemIcon 元件的算法，從圖集（希望/iconIndex.js 的 ICON_ATLAS）切出第 n 格：
  // background-position = -(n % cols × cell) -(floor(n / cols) × cell)，再依顯示大小等比縮放。
  // 物品的格子編號是 items.js 的 ic（update_data.py 從 icons.json 對好的）；沒有圖集或對不到就不畫。
  var ICON_ATLAS = window.ICON_ATLAS || {};
  function atlasIconHtml(atlas, cell, size) {
    if (!atlas || cell == null) return '';
    var s = size / atlas.cell;
    return '<span class="game-icon' + (size > atlas.cell ? ' px' : '') + '" aria-hidden="true" style="width:' + size + 'px;height:' + size + 'px;' +
      "background-image:url('" + atlas.url + "');background-size:" + (atlas.cols * atlas.cell * s) + 'px auto;' +
      'background-position:-' + (cell % atlas.cols * atlas.cell * s) + 'px -' + (Math.floor(cell / atlas.cols) * atlas.cell * s) + 'px;"></span>';
  }
  function itemIconHtml(id, size) {
    var it = ITEMS[id];
    if (!it) return '';
    size = size || 32;
    // 一個圖示一個檔（update_data.py split_item_icons 切的，ids[格子編號] = 檔名）：畫面上顯示到才下載那一個，
    // 不用為了一個圖示下載整張 2 MB 的圖集。沒有切圖資料時退回用整張圖集。
    var atlas = ICON_ATLAS.items;
    var file = atlas && atlas.dir && atlas.ids && it.ic != null ? atlas.ids[it.ic] : null;
    if (file != null) {
      return '<img class="game-icon' + (size > atlas.cell ? ' px' : '') + '" src="' + atlas.dir + file + '.webp?v=' + atlas.v +
        '" width="' + size + '" height="' + size + '" loading="lazy" decoding="async" alt="" aria-hidden="true">';
    }
    return atlasIconHtml(atlas, it.ic, size);
  }
  function bpetSkillIconHtml(iconId, size) {
    var atlas = ICON_ATLAS["bpet-skills"];
    return atlas && atlas.index ? atlasIconHtml(atlas, atlas.index[String(iconId)], size || 32) : '';
  }
  // 怪物／戰寵外觀：每個 model 一個動態 WebP（update_data.py 從遊戲動畫表的待機動作做的，ICON_ATLAS.monsterAnim）。
  // loading="lazy"：列表很長時，捲到才下載。遊戲本身就沒有圖的 model（約 30 個）對不到，就不畫。
  function modelIconHtml(model, size) {
    var anim = ICON_ATLAS.monsterAnim;
    var ver = anim && anim.v && model ? anim.v[model] : null;
    if (!ver) return '';
    size = size || 32;
    return '<img class="game-icon" src="' + anim.dir + encodeURIComponent(model) + '.webp?v=' + ver + '" width="' + size + '" height="' + size +
      '" loading="lazy" decoding="async" alt="">';
  }
  function monsterIconHtml(monId, size) {
    var mon = MONSTERS[monId];
    return mon ? modelIconHtml(mon.model, size) : '';
  }

  function itemChip(id, qty, suffixHtml) {
    var it = ITEMS[id];
    var suffix = (qty != null ? ' ×' + qty : '') + (suffixHtml ? ' ' + suffixHtml : '');
    if (!it) return '<span class="map-chip" style="opacity:.5;">無資料' + suffix + '</span>';
    return '<span class="map-chip" data-goto-item="' + id + '">' + itemIconHtml(id, 20) + escapeHtml(it.name) + suffix + '</span>';
  }
  function itemLinkRow(id, extraCellsHtml) {
    var it = ITEMS[id];
    if (!it) return '<tr><td><span class="name-link" style="cursor:default;opacity:.5;">無資料</span></td>' + extraCellsHtml + '</tr>';
    return '<tr class="clickable" data-goto-item="' + id + '"><td>' + itemIconHtml(id, 28) + '<span class="name-link">' + escapeHtml(it.name) + '</span></td>' + extraCellsHtml + '</tr>';
  }

  // 一些常見搜尋建議（挑幾個知名度高的字）
  var enchantChip = document.createElement("span");
  enchantChip.className = "hint-chip";
  enchantChip.style.borderColor = "var(--gold)";
  enchantChip.style.color = "var(--gold-hi)";
  // 原本的「🔮 發條強化屬性表」改成「⚒️ 鐵匠相關」，裡面分成發條強化／找雷分解／強硬分解三個分頁
  enchantChip.textContent = "⚒️ 鐵匠相關";
  enchantChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    openSmithTab(smithLastTab);
    scrollToDetail();
  });
  $hintRow.appendChild(enchantChip);

  var petChip = document.createElement("span");
  petChip.className = "hint-chip";
  petChip.style.borderColor = "var(--gold)";
  petChip.style.color = "var(--gold-hi)";
  petChip.textContent = "🐾 寵物列表";
  petChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    showPetBrowser();
    scrollToDetail();
  });
  $hintRow.appendChild(petChip);

  var dungeonChip = document.createElement("span");
  dungeonChip.className = "hint-chip";
  dungeonChip.style.borderColor = "var(--gold)";
  dungeonChip.style.color = "var(--gold-hi)";
  dungeonChip.textContent = "🏛️ 副本";
  dungeonChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    showDungeonBrowser();
    scrollToDetail();
  });
  $hintRow.appendChild(dungeonChip);

  // 原本的「🎁 寶箱」按鈕換成「🗺️ 地圖」（寶箱還是可以從副本頁、物品頁點進去）
  var mapChip = document.createElement("span");
  mapChip.className = "hint-chip";
  mapChip.style.borderColor = "var(--gold)";
  mapChip.style.color = "var(--gold-hi)";
  mapChip.textContent = "🗺️ 地圖";
  mapChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    showMapDetail(mapBrowserLast);
    scrollToDetail();
  });
  $hintRow.appendChild(mapChip);

  var skillChip = document.createElement("span");
  skillChip.className = "hint-chip";
  skillChip.style.borderColor = "var(--gold)";
  skillChip.style.color = "var(--gold-hi)";
  skillChip.textContent = "✨ 技能";
  skillChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    currentView = { kind: "skills", id: skillLastJob || "" };
    showSkillBrowser(skillLastJob || "");
    scrollToDetail();
  });
  $hintRow.appendChild(skillChip);

  var questLineChip = document.createElement("span");
  questLineChip.className = "hint-chip";
  questLineChip.style.borderColor = "var(--gold)";
  questLineChip.style.color = "var(--gold-hi)";
  questLineChip.textContent = "📖 任務總覽";
  questLineChip.addEventListener("click", function () {
    resetNavHistory();
    $input.value = "";
    currentMatches = { items: [], monsters: [] };
    renderResultList("");
    openQuestTab(defaultQuestTab());
    scrollToDetail();
  });
  $hintRow.appendChild(questLineChip);

  // 鑲嵌石（2026-10-08 新增的系統）：資料檔是舊版、沒有 stoneIndex.js 時就不顯示
  if (window.STONES) {
    var stoneChip = document.createElement("span");
    stoneChip.className = "hint-chip";
    stoneChip.style.borderColor = "var(--gold)";
    stoneChip.style.color = "var(--gold-hi)";
    stoneChip.textContent = "💠 鑲嵌石";
    stoneChip.addEventListener("click", function () {
      resetNavHistory();
      $input.value = "";
      currentMatches = { items: [], monsters: [] };
      renderResultList("");
      currentView = { kind: "stones", id: "" };
      showStoneGuide();
      scrollToDetail();
    });
    $hintRow.appendChild(stoneChip);
  }

  // 光環／時裝強化／哈比兔大富翁（2026-10-10 新增的系統）：沒有對應的資料檔就不顯示
  [["gems", "💎 技能寶石", window.GEMS], ["aura", "✨ 光環", window.AURA], ["costume", "👗 時裝強化", window.COSTUME], ["marble", "🎲 哈比兔大富翁", window.MARBLE],
    ["events", "🎉 節慶活動・特賣", window.EVENTS], ["couple", "💞 情侶", window.EVENTS && window.EVENTS.couple],
    ["lotto", "🎱 大樂透", window.EVENTS && window.EVENTS.lotto], ["cp", "⚔️ 戰力", window.COMBAT_POWER],
    ["skillattr", "🔮 技能鑑定", window.SKILL_ATTR]].forEach(function (def) {
    if (!def[2]) return;
    var chip = document.createElement("span");
    chip.className = "hint-chip";
    chip.style.borderColor = "var(--gold)";
    chip.style.color = "var(--gold-hi)";
    chip.textContent = def[1];
    chip.addEventListener("click", function () {
      resetNavHistory();
      $input.value = "";
      currentMatches = { items: [], monsters: [] };
      renderResultList("");
      currentView = { kind: def[0], id: "" };
      showPageView(def[0], "");
      scrollToDetail();
    });
    $hintRow.appendChild(chip);
  });

  // 上面那一排按鈕越加越多，收進一顆「其他各種功能」裡：按下去跳出彈窗，裡面就是原本那些按鈕（原封不動搬進去，功能照舊）。
  // 之後要加新功能照樣 $hintRow.appendChild(...) 寫在這段前面就會自動被收進來。
  (function () {
    var chips = Array.prototype.slice.call($hintRow.children);
    if (!chips.length) return;
    var backdrop = document.createElement("div");
    backdrop.id = "featureMenuBackdrop";
    backdrop.style.cssText = "display:none;position:fixed;inset:0;background:rgba(40,26,14,.55);z-index:999;align-items:center;justify-content:center;padding:20px;";
    backdrop.innerHTML =
      '<div style="background:var(--panel);border:2px solid var(--btn-edge);border-radius:var(--radius);width:100%;max-width:420px;max-height:82vh;overflow-y:auto;padding:22px;position:relative;">' +
      '<button type="button" data-feature-menu-close="1" style="position:absolute;top:14px;right:16px;background:none;border:none;color:var(--text-dim);font-size:20px;cursor:pointer;">✕</button>' +
      '<div class="section-title" style="margin-top:0;">其他各種功能</div>' +
      '<div id="featureMenuList" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;"></div></div>';
    document.body.appendChild(backdrop);
    var list = backdrop.querySelector("#featureMenuList");
    chips.forEach(function (chip) {
      chip.style.textAlign = "center";
      chip.style.padding = "10px 12px";
      chip.style.fontSize = "14px";
      list.appendChild(chip);
    });
    function close() { backdrop.style.display = "none"; }
    // 點到任何一顆功能按鈕（它自己的動作照跑）、✕、或視窗外面都關掉彈窗
    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop || e.target.closest("[data-feature-menu-close], .hint-chip")) close();
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

    var menuChip = document.createElement("span");
    menuChip.className = "hint-chip";
    menuChip.style.borderColor = "var(--gold)";
    menuChip.style.color = "var(--gold-hi)";
    menuChip.textContent = "🧰 其他各種功能，可以點進來看看歐";
    menuChip.addEventListener("click", function () { backdrop.style.display = "flex"; });
    $hintRow.appendChild(menuChip);
  })();

  // ---------- 搜尋 ----------
  var currentMatches = { items: [], monsters: [] };

  // ---------- 瀏覽紀錄（上一頁）----------
  // 只有「在詳細頁裡點連結跳過去」才會記錄一筆，重新搜尋、或直接點左邊搜尋結果清單，
  // 都視為全新的瀏覽起點，會清空這份紀錄。
  var navHistory = [];
  var currentView = null; // {kind:"item"|"monster"|"pet", id}
  function resetNavHistory() { navHistory = []; currentView = null; }
  // restoreScrollY：按「上一頁」回來時捲回離開前的位置（例如從委託／書信／藍圖任務列表點進物品再回來）
  function navigateTo(kind, id, push, restoreScrollY) {
    if (push !== false && currentView) navHistory.push({ kind: currentView.kind, id: currentView.id, scrollY: window.pageYOffset });
    currentView = { kind: kind, id: id };
    if (kind === "item" || kind === "monster") {
      // 左側清單會換成只剩這一筆，把上一次能力搜尋／分類瀏覽的總數清掉，不然標題會顯示舊數字
      currentAbilityTotal = null;
      currentBrowseTotal = null;
      currentAbilityFields = [];
      currentMatches.pages = [];
    }
    if (kind === "item") {
      var it = ITEMS[id];
      $input.value = it ? it.name : "";
      currentMatches.items = [{ id: id, name: it ? it.name : "" }];
      currentMatches.monsters = [];
      renderResultList(it ? it.name : "");
      showItem(id);
    } else if (kind === "monster") {
      var mon = MONSTERS[id];
      $input.value = mon ? mon.name : "";
      currentMatches.monsters = [{ id: id, name: mon ? mon.name : "", lv: mon ? mon.lv : 0 }];
      currentMatches.items = [];
      renderResultList(mon ? mon.name : "");
      showMonster(id);
    } else {
      showPageView(kind, id);
    }
    if (restoreScrollY != null) window.scrollTo(0, restoreScrollY);
    else scrollToDetail();
  }
  // 物品／怪物以外的頁面：只換右邊詳細頁，不動左側清單也不捲動（navigateTo 和搜尋結果的「頁面／功能」共用）
  function showPageView(kind, id) {
    if (kind === "pet") showPetDetail(id);
    else if (kind === "pets") showPetBrowser(id === "bpet" ? "bpet" : (Number(id) || null));
    else if (kind === "bpet") showBattlePetDetail(id);
    else if (kind === "dungeon") showDungeonDetail(id);
    else if (kind === "dungeons") showDungeonBrowser();
    else if (kind === "map") showMapDetail(id);
    else if (kind === "smith") openSmithTab(id);
    else if (kind === "skills") showSkillBrowser(id);
    else if (kind === "skill") showSkillDetail(id);
    else if (kind === "questline") showQuestLineDetail(id);
    else if (kind === "questtab") openQuestTab(id);
    else if (kind === "stones") showStoneGuide();
    else if (kind === "gems") showGemGuide();
    else if (kind === "aura") showAuraGuide();
    else if (kind === "costume") showCostumeGuide();
    else if (kind === "marble") showMarbleGuide();
    else if (kind === "events") showEventGuide();
    else if (kind === "couple") showCoupleGuide();
    else if (kind === "lotto") showLottoGuide();
    else if (kind === "cp") showCombatPowerGuide();
    else if (kind === "skillattr") showSkillAttrGuide(id);
  }
  // 換了詳細頁內容之後捲到看得到的位置：桌機兩欄時詳細頁就在右上，捲回頂端；
  // 手機單欄（≤820px，跟 CSS .cols 的斷點一致）時詳細頁在搜尋區和結果清單下面，捲回頂端反而看不到，改捲到詳細頁開頭。
  var stackedLayoutQuery = window.matchMedia ? window.matchMedia("(max-width:820px)") : null;
  function scrollToDetail() {
    var top = 0;
    if (stackedLayoutQuery && stackedLayoutQuery.matches) {
      top = Math.max(0, $detail.getBoundingClientRect().top + window.pageYOffset - 8);
    }
    window.scrollTo({ top: top, behavior: "smooth" });
  }
  function goBackOneView() {
    if (!navHistory.length) return;
    var prev = navHistory.pop();
    navigateTo(prev.kind, prev.id, false, prev.scrollY);
  }
  function backButtonHtml() {
    if (peekMode || !navHistory.length) return "";
    return '<div style="margin-bottom:12px;"><span class="name-link" data-go-back="1" style="cursor:pointer;">← 上一頁</span></div>';
  }

  // 遊戲資料裡的測試裝備（名稱開頭「[測試用]」，數值動輒上萬），能力搜尋時不列出，免得永遠排第一
  function isTestItemName(name) { return /^\[測試用\]/.test(name || ""); }
  // 使用者要求：鍵盤不好打 ≥ ≤，所以 > 就當 ≥、< 就當 ≤（>= <= 照樣可以用，結果相同）
  var ABILITY_OPS = {
    ">": function (v, n) { return v >= n; }, ">=": function (v, n) { return v >= n; },
    "<": function (v, n) { return v <= n; }, "<=": function (v, n) { return v <= n; },
    "=": function (v, n) { return v === n; }
  };
  var ABILITY_OP_TEXT = { ">": "≧", ">=": "≧", "<": "≦", "<=": "≦", "=": "＝" };

  // 「僅顯示目前可取得裝備」：ITEM_OBTAIN 由 update_data.py 照遊戲所有取得管道（掉落、商店、任務、製作、合成、開箱、釣魚…）算出，
  // 查不到任何管道的物品就藏起來。舊資料檔沒有 ITEM_OBTAIN 時不過濾。
  var ITEM_OBTAIN = window.ITEM_OBTAIN || null;
  function obtainFilterOn() {
    return !!(ITEM_OBTAIN && $obtainableOnly && $obtainableOnly.checked);
  }
  function passesObtainFilter(id) {
    return !obtainFilterOn() || !!ITEM_OBTAIN[String(id)];
  }
  // 一個條件：「魔法」「魔法>20」「攻速<=10」。回傳 { keys, op, num } 或 { error }
  function parseAbilityCondition(token) {
    var m = token.match(/^(.*?)(>=|<=|>|<|=)(.*)$/);
    if (!m) {
      var keys = resolveAbilityToken(token);
      return keys.length ? { keys: keys } : { error: "「" + token + "」不是裝備能力" };
    }
    var name = m[1], num = m[3];
    var keys2 = name ? resolveAbilityToken(name) : [];
    if (!keys2.length) return { error: "「" + token + "」" + (name ? "裡的「" + name + "」不是裝備能力" : "少了能力名稱") };
    if (!/^\d+(\.\d+)?$/.test(num)) return { error: "「" + token + "」少了數字（例如：" + name + m[2] + "20）" };
    return { keys: keys2, op: m[2], num: Number(num) };
  }

  // 「僅查詢裝備能力」模式：不比對物品／怪物名稱，只找能力數值 > 0 的裝備。
  // 可以用空白、逗號、頓號同時查多項（例如「魔法 攻速」＝兩項都要有），依第一項能力數值由高到低排。
  // 能力後面可以加大小於條件縮小範圍：> >= < <= =（全形＞＜＝≧≦也可以），例如「魔法力>20 攻速<=10」。
  // 不管有沒有加條件，數值都一定要 > 0（遊戲只把 > 0 的顯示成「+」能力）。
  function runAbilityOnlySearch(q) {
    var normalized = q.replace(/[＞]/g, ">").replace(/[＜]/g, "<").replace(/[＝]/g, "=")
      .replace(/[≧≥]/g, ">=").replace(/[≦≤]/g, "<=")
      .replace(/\s*(>=|<=|>|<|=)\s*/g, "$1");
    var tokens = normalized.split(/[\s,，、+＋]+/).filter(Boolean);
    var conds = tokens.map(parseAbilityCondition);
    var errors = conds.filter(function (c) { return c.error; }).map(function (c) { return c.error; });
    currentMatches.monsters = [];
    currentAbilityTotal = null;
    currentAbilityConditionText = "";
    if (errors.length) {
      currentMatches.items = [];
      currentAbilityFields = [];
      $resultCount.textContent = "";
      $resultList.innerHTML = '<li class="empty-note">' + escapeHtml(errors.join("；")) + '。可以查：' +
        EQUIP_ABILITIES.map(function (a) { return a.label; }).join("、") + '；可用空白同時查多項，能力後面可加 &gt;（大於等於）、&lt;（小於等於）、= 條件，例如「魔法力&gt;20」。</li>';
      showNoResult(q);
      return;
    }
    var resolved = conds.map(function (c) { return c.keys; });
    var fields = [];
    resolved.forEach(function (keys) { keys.forEach(function (k) { if (fields.indexOf(k) === -1) fields.push(k); }); });
    var primary = resolved[0];
    var primaryValue = function (eq) { return Math.max.apply(null, primary.map(function (k) { return eq[k] || 0; })); };
    var passes = function (eq, c) {
      return c.keys.some(function (k) { return eq[k] > 0 && (!c.op || ABILITY_OPS[c.op](eq[k], c.num)); });
    };
    currentAbilityConditionText = conds.map(function (c) {
      var label = c.keys.map(function (k) { return EQUIP_ABILITY_BY_KEY[k].label; }).join("或");
      return c.op ? label + " " + ABILITY_OP_TEXT[c.op] + " " + fmtNum(c.num) + (EQUIP_ABILITY_BY_KEY[c.keys[0]].unit || "") : label + " 有加成";
    }).join("、") + (categoryFilterValue() ? "（分類：" + categoryFilterLabel() + "）" : "") + (obtainFilterOn() ? "（只列可取得的裝備）" : "");
    var matches = itemList.filter(function (it) {
      var eq = ITEMS[it.id].equip;
      return eq && !isTestItemName(it.name) && passesObtainFilter(it.id) && passesCategoryFilter(it.id) && conds.every(function (c) { return passes(eq, c); });
    }).sort(function (a, b) {
      return primaryValue(ITEMS[b.id].equip) - primaryValue(ITEMS[a.id].equip) || a.name.localeCompare(b.name, "zh-Hant");
    });
    currentAbilityFields = fields;
    currentAbilityTotal = matches.length;
    currentMatches.items = matches.slice(0, ABILITY_RESULT_LIMIT);
    if (!matches.length) {
      $resultCount.textContent = "";
      $resultList.innerHTML = '<li class="empty-note">沒有符合條件的裝備（條件：' + escapeHtml(currentAbilityConditionText) + '）。</li>';
      showNoResult(q);
      return;
    }
    renderResultList(q);
    if (currentMatches.items.length) showItem(currentMatches.items[0].id);
    else showNoResult(q);
  }

  // 沒有關鍵字、只選了分類：直接列出該分類的物品（裝備依需求等級、其他依名稱排序）
  function runCategoryBrowse() {
    var v = categoryFilterValue();
    var matches = itemList.filter(function (it) { return passesCategoryFilter(it.id) && passesObtainFilter(it.id); });
    matches.sort(function (a, b) {
      var ea = ITEMS[a.id].equip, eb = ITEMS[b.id].equip;
      if (v.indexOf("equip:") === 0 && ea && eb) return (ea.minLv || 0) - (eb.minLv || 0) || a.name.localeCompare(b.name, "zh-Hant");
      return a.name.localeCompare(b.name, "zh-Hant");
    });
    currentMatches.monsters = [];
    currentAbilityFields = [];
    currentBrowseTotal = matches.length;
    currentMatches.items = matches.slice(0, CATEGORY_BROWSE_LIMIT);
    if (!matches.length) {
      $resultCount.textContent = "";
      $resultList.innerHTML = '<li class="empty-note">「' + escapeHtml(categoryFilterLabel()) + '」沒有物品' +
        (obtainFilterOn() ? "（已開啟「僅顯示目前可取得裝備」）" : "") + '。</li>';
      return;
    }
    renderResultList("");
  }

  // ---------- 搜尋：頁面／功能 ----------
  // 除了物品和怪物，查詢頁本來就有的頁面（更新紀錄、任務、寵物、副本、地圖、技能、鐵匠…）也能用關鍵字搜到，點了直接跳過去。
  // 每筆：{ idx, icon, iconItem, name, meta, kw, kind, id, feature, notes }
  //   kind／id：showPageView 認得的種類；另外 changelog（id 空＝列表，數字＝第幾筆）和 help 是彈窗
  //   kw：名稱以外也算符合的關鍵字；feature：上方功能按鈕對應的大頁面（排最前面）；notes：更新紀錄的功能說明文字
  var SITE_PAGE_LIMIT = 60;    // 最多列幾筆
  var SITE_PAGE_COLLAPSED = 6; // 先顯示幾筆，其餘收起來，免得把物品／怪物擠到很下面
  var sitePageCache = null;
  var sitePagesExpanded = false;
  var activeSitePage = null;   // 目前右邊開著的是哪一筆頁面結果（重畫清單時用來標回去）
  var lastSearchQuery = "";
  function sitePageList() {
    if (sitePageCache) return sitePageCache;
    var list = [];
    function add(icon, name, meta, kw, kind, id, extra) {
      var p = { idx: list.length, icon: icon, name: name, meta: meta, kw: kw || [], kind: kind, id: id == null ? "" : String(id) };
      if (extra) Object.keys(extra).forEach(function (k) { p[k] = extra[k]; });
      list.push(p);
      return p;
    }
    var F = { feature: true };
    var petIds = Object.keys(PET_INFO);
    var dungeonIds = Object.keys(DUNGEON_BY_ID);

    add("📋", "更新紀錄", "每次更新新增了哪些物品、怪物與功能", ["更新", "改版", "新增", "changelog"], "changelog", "", F);
    add("❓", "使用說明", "這個查詢頁每個功能怎麼用", ["說明", "教學", "幫助", "help"], "help", "", F);
    if (petIds.length) add("🐾", "寵物列表", "共 " + petIds.length + " 隻寵物，可依階級篩選", ["寵物", "pet"], "pets", "", F);
    if (petIds.some(function (id) { return PET_INFO[id].tier === 6; })) {
      add("🐾", "寵物大師／寵物冶煉", "6 階換 7 階的機率試算與規則", ["寵物", "6階", "7階", "6 階", "7 階"], "pets", "6", F);
    }
    if (BATTLE_PET_INFO.kinds.length) add("🐉", "戰寵列表", "共 " + BATTLE_PET_INFO.kinds.length + " 種戰寵", ["戰寵", "寵物"], "pets", "bpet", F);
    if (dungeonIds.length) add("🏛️", "副本", "共 " + dungeonIds.length + " 個副本", ["dungeon"], "dungeons", "", F);
    add("🗺️", "地圖", "選一張地圖看所有怪物和掉落總表", ["map"], "map", "", F);
    add("✨", "技能", "各職業的技能列表與每一級數值", ["skill"], "skills", "", F);
    var questKw = ["任務", "任務總覽"];
    if (hasMainQuestLines()) add("📖", "主線任務", "任務總覽", questKw, "questtab", "main", F);
    if (DAILY.quests.length) add("🗓️", "每日任務", "任務總覽・每天換日發的任務卡與禮物盒", questKw.concat(["每日"]), "questtab", "daily", F);
    add("✉️", "書信任務", "任務總覽・怪物掉的書信交給 NPC 換名聲／金幣", questKw.concat(["書信"]), "questtab", "letter", F);
    add("📜", "委託任務", "任務總覽・各城鎮委託處的委託", questKw.concat(["委託"]), "questtab", "commission", F);
    add("🗺️", "藍圖任務", "任務總覽・等級到了就能進行的任務", questKw.concat(["藍圖"]), "questtab", "blueprint", F);
    if (JOB_ADVANCE && JOB_ADVANCE.jobs.length) add("🎓", "轉職", "任務總覽・一轉／二轉／三轉的條件與 NPC", questKw.concat(["職業", "一轉", "二轉", "三轉"]), "questtab", "job", F);
    var smithKw = ["鐵匠", "鐵匠相關"];
    add("🔮", "發條強化", "鐵匠相關・發條強化屬性表", smithKw.concat(["強化", "發條"]), "smith", "enchant", F);
    add("🔥", "找雷分解", "鐵匠相關・鎔解費用與鎔解石機率", smithKw.concat(["分解", "鎔解", "熔解"]), "smith", "smelt", F);
    if (SMITH.hardDecompose) add("💔", "強硬分解", "鐵匠相關・艾希頓裝備換凝結之魂", smithKw.concat(["分解"]), "smith", "decompose", F);
    if (SMITH.ashtonConvert) add("💠", "艾希頓轉換", "鐵匠相關・艾希頓裝備換成結晶", smithKw.concat(["艾希頓"]), "smith", "convert", F);
    if (SMITH.sageTickets) add("📜", "賢者合成券", "鐵匠相關・裝備升一階的條件與花費", smithKw.concat(["賢者", "合成"]), "smith", "sage", F);
    if (SMITH.equipFusions) add("🧬", "裝備融合", "鐵匠相關・+12 裝備融合成拉麥爾裝備、次元守護者戒指融合", smithKw.concat(["融合", "拉麥爾", "怨念"]), "smith", "equipfuse", F);
    if (SMITH.liberations) add("🔓", "解放", "鐵匠相關・用解封卷把裝備換成解放版", smithKw.concat(["解放", "解封", "解封卷"]), "smith", "liberate", F);
    if (STONES) add("💠", "鑲嵌石", "強化花費、成功率、能力機率與材料來源", ["鑲嵌", "石頭"], "stones", "", F);
    if (GEMS) add("💎", "技能寶石", "位置解鎖、附魔機率與數值、合成機率", ["技能寶石", "寶石", "附魔", "彗星", "原石"], "gems", "", F);
    if (window.AURA) add("✨", "光環", "精煉、G 化、靈魂結晶的機率與能力", ["光環", "靈魂", "結晶", "G化", "祭司"], "aura", "", F);
    if (window.COSTUME) add("👗", "時裝強化", "強化成功率、加成、繼承、分解、合成", ["時裝", "套裝", "線團", "伊索德", "布布"], "costume", "", F);
    if (window.MARBLE) add("🎲", "哈比兔大富翁", "棋盤、每格獎勵、寶箱開大獎的機率", ["大富翁", "氣球", "骰子", "哈比兔"], "marble", "", F);
    if (window.EVENTS) add("🎉", "節慶活動・特賣", "每年的節慶活動、釣魚活動、特賣會商人限時特賣", ["活動", "節慶", "代幣", "特賣", "特賣會商人", "旅行商人", "釣魚活動", "萬聖節", "聖誕"], "events", "", F);
    if (window.EVENTS && window.EVENTS.couple) add("💞", "情侶", "情侶點數、玫瑰花商店、情人節／七夕", ["情侶", "玫瑰", "結婚", "情人節", "七夕"], "couple", "", F);
    if (window.EVENTS && window.EVENTS.lotto) add("🎱", "大樂透", "下注規則、開獎時間、獎金表", ["樂透", "彩券", "大樂透", "開獎"], "lotto", "", F);
    if (window.SKILL_ATTR) add("🔮", "技能鑑定", "裝備鑑定出技能 +N：費用、技能池、機率", ["技能鑑定", "技能屬性", "魯魯", "鑑定師", "初始化卷軸"], "skillattr", "", F);
    if (window.COMBAT_POWER) add("⚔️", "戰力", "戰力怎麼算、職業權重、戰力增益門檻", ["戰力", "戰鬥力", "戰力增益"], "cp", "", F);

    dungeonIds.forEach(function (did) {
      var dg = DUNGEON_BY_ID[did];
      add("🏛️", dg.name, "副本・Lv" + (dg.minLv || 0) + (dg.maxLv ? "~" + dg.maxLv : "+"), [], "dungeon", did);
    });
    BATTLE_PET_INFO.kinds.forEach(function (k) {
      add("🐉", k.name, "戰寵・" + (ELEMENT_LABEL[k.element] || k.element) + "屬性", [], "bpet", k.kind, { iconItem: k.itemId });
    });
    petIds.sort(function (a, b) { return (PET_INFO[a].tier - PET_INFO[b].tier) || (PET_INFO[a].lv - PET_INFO[b].lv); }).forEach(function (pid) {
      var p = PET_INFO[pid];
      add("🐾", p.name, "寵物・" + p.tier + "階 Lv" + p.lv, [], "pet", pid, { iconItem: pid });
    });
    mapOptions().forEach(function (e) {
      var lv = e.minLv == null ? "只有採集點" : "Lv" + e.minLv + (e.maxLv !== e.minLv ? "~" + e.maxLv : "");
      add("🗺️", MAPS[e.id], (e.dungeon ? "副本地圖・" : "地圖・") + lv + "・" + e.count + " 種怪物", [], "map", e.id);
    });
    Object.keys(MAIN_QUEST_LINES).forEach(function (lid) {
      add("📖", MAIN_QUEST_LINES[lid].title, "主線任務・共 " + MAIN_QUEST_LINES[lid].parts.length + " 個步驟", [], "questline", lid);
    });
    if (JOB_ADVANCE) {
      JOB_ADVANCE.jobs.forEach(function (j) {
        add("🎓", "轉職：" + j.name, "轉職・找 " + (j.npc || "NPC"), [], "questtab", "job");
      });
    }
    CHANGELOG.forEach(function (entry, i) {
      var notes = [];
      entry.categories.forEach(function (c) {
        if (c.kind === "note") c.entries.forEach(function (e) { notes.push(e.name); });
      });
      var summary = entry.categories.map(function (c) { return c.label.replace(/\s*\(.+?\)/, "") + " " + c.entries.length + (c.kind === "note" ? " 項" : " 筆"); }).join("、");
      add("📋", entry.date, "更新紀錄・" + summary, [], "changelog", i, { notes: notes });
    });
    // 技能資料是另外載入的（loadSkillIndex），還沒載好就先不列；放最後面，載好重建清單時前面每筆的 idx 才不會變
    if (SKILL_INDEX) {
      (SKILL_INDEX.jobs || []).forEach(function (job) {
        (SKILL_INDEX.skills[job.id] || []).forEach(function (s) {
          add("✨", s.name, "技能・" + job.name + (String(s.tree) !== "1" && job.trees && job.trees[String(s.tree)] ? "（" + job.trees[String(s.tree)] + "）" : ""), [], "skill", job.id + ":" + s.id);
        });
      });
    }
    sitePageCache = list;
    return list;
  }
  function sitePageIsPopup(p) { return p.kind === "changelog" || p.kind === "help"; }
  // 名稱比對跟物品／怪物一樣（字可以不連在一起）；kw 要完整包含關鍵字；更新紀錄另外比對功能說明的內文（至少 2 個字）
  function matchSitePages(q) {
    var ql = q.toLowerCase();
    var exact = [], loose = [];
    var multiChar = Array.from(ql).length >= 2; // 只打一個字時不比對 kw 和內文，不然「鐵」會把鐵匠的分頁全列出來
    sitePageList().forEach(function (p) {
      var gap = nameMatchGap(p.name.toLowerCase(), ql);
      if (gap !== 0 && multiChar && p.kw.some(function (k) { return k.indexOf(ql) !== -1; })) gap = 0;
      if (gap === 0) { exact.push(p); return; }
      if (p.notes && multiChar) {
        var note = p.notes.filter(function (n) { return n.toLowerCase().indexOf(ql) !== -1; })[0];
        if (note) {
          var at = note.toLowerCase().indexOf(ql), from = Math.max(0, at - 12);
          var copy = {};
          Object.keys(p).forEach(function (k) { copy[k] = p[k]; });
          copy.meta = "更新紀錄・" + (from > 0 ? "…" : "") + note.slice(from, at + ql.length + 28) + (at + ql.length + 28 < note.length ? "…" : "");
          exact.push(copy);
          return;
        }
      }
      if (gap > 0) loose.push({ p: p, gap: gap });
    });
    // 大頁面排最前面，其餘照原順序
    exact = exact.filter(function (p) { return p.feature; }).concat(exact.filter(function (p) { return !p.feature; }));
    loose.sort(function (a, b) { return a.gap - b.gap || a.p.name.length - b.p.name.length; });
    return exact.concat(loose.map(function (l) { return l.p; })).slice(0, SITE_PAGE_LIMIT);
  }
  // userClick：使用者自己點的才捲動（打字搜尋時自動開的不捲，不然手機上搜尋欄會被捲走）
  function openSitePage(idx, userClick) {
    var p = sitePageList()[idx];
    if (!p) return;
    if (p.kind === "help") { openHelp(); return; }
    if (p.kind === "changelog") {
      if (p.id === "") openChangelogList();
      else { openChangelogDetail(Number(p.id)); $changelogBackdrop.style.display = "flex"; }
      return;
    }
    var id = p.id;
    if (p.kind === "map" && !id) id = mapBrowserLast || "";
    if (p.kind === "skills" && !id) id = skillLastJob || "";
    resetNavHistory();
    currentView = { kind: p.kind, id: id };
    showPageView(p.kind, id);
    activeSitePage = idx;
    markActive("page", idx);
    if (userClick && stackedLayoutQuery && stackedLayoutQuery.matches) scrollToDetail();
  }
  // 說明文字比較長，放在名稱下面一行（跟寵物列表的「取得：」同一種排法），不然會把名稱擠成直的
  function sitePageLabelHtml(p) {
    return ((p.iconItem != null && itemIconHtml(p.iconItem, 32)) || '<span style="display:inline-block;width:32px;margin-right:6px;text-align:center;font-size:18px;flex:none;">' + p.icon + '</span>') +
      '<span>' + escapeHtml(p.name) + '<span class="pet-obtain">' + escapeHtml(p.meta) + '</span></span>';
  }
  // 只搜到彈窗類的頁面（更新紀錄、使用說明）時不自動跳出來，在右邊放連結讓使用者自己點
  function showSitePageHint(pages) {
    $detail.innerHTML = '<div class="welcome"><div class="big">◈</div><p>找到 ' + pages.length + ' 個相關頁面，點一下開啟：</p>' +
      '<p style="line-height:2.2;">' + pages.slice(0, SITE_PAGE_COLLAPSED).map(function (p) {
        return '<span class="name-link" data-site-page="' + p.idx + '" style="cursor:pointer;">' + p.icon + ' ' + escapeHtml(p.name) + '</span>';
      }).join("<br>") + '</p></div>';
  }
  // 清單重畫之後把目前開著的那一筆標回去
  function remarkActive() {
    if (activeSitePage != null) markActive("page", activeSitePage);
    else if (currentDetail) markActive(currentDetail.type, currentDetail.id);
  }
  // 技能資料在背景載好：如果畫面還停在同一次搜尋的結果，把技能補進「頁面／功能」
  function onSkillIndexLoaded() {
    sitePageCache = null;
    // 更新紀錄的某一筆還開著：重畫一次，讓裡面的技能變成可以點
    if (changelogDetailIdx != null && $changelogBackdrop.style.display !== "none" && document.getElementById("changelogBackToList")) {
      var modalScroll = $changelogModal.scrollTop;
      openChangelogDetail(changelogDetailIdx);
      $changelogModal.scrollTop = modalScroll;
    }
    if (!lastSearchQuery || $input.value.trim() !== lastSearchQuery) return;
    if (categoryFilterValue() || ($abilityOnly && $abilityOnly.checked)) return;
    var before = (currentMatches.pages || []).length;
    currentMatches.pages = matchSitePages(lastSearchQuery);
    if (currentMatches.pages.length === before) return;
    var hadResults = before + currentMatches.items.length + currentMatches.monsters.length > 0;
    renderResultList(lastSearchQuery);
    remarkActive();
    // 原本什麼都沒找到（右邊是「找不到」），現在有技能了就直接開第一筆
    if (!hadResults) openSitePage(currentMatches.pages[0].idx);
  }

  function runSearch(qRaw) {
    var q = (qRaw || "").trim();
    currentMatches.items = [];
    currentMatches.monsters = [];
    currentMatches.pages = [];
    currentAbilityTotal = null;
    currentBrowseTotal = null;
    sitePagesExpanded = false;
    activeSitePage = null;
    lastSearchQuery = "";

    if (q === "") {
      if (categoryFilterValue() && !($abilityOnly && $abilityOnly.checked)) { runCategoryBrowse(); return; }
      renderEmptyResults();
      showWelcome();
      return;
    }
    if ($abilityOnly && $abilityOnly.checked) { runAbilityOnlySearch(q); return; }

    var itemFilter = function (it) { return passesObtainFilter(it.id) && passesCategoryFilter(it.id); };
    currentMatches.items = matchByName(itemList, q, itemFilter).slice(0, 200);

    var abilityField = findAbilityField(q);
    if (abilityField) {
      var already = {};
      currentMatches.items.forEach(function (it) { already[it.id] = true; });
      var abilityMatches = itemList.filter(function (it) {
        var eq = ITEMS[it.id].equip;
        return eq && eq[abilityField] > 0 && !already[it.id] && itemFilter(it); // 已經在名稱比對裡的就不重複加
      }).sort(function (a, b) {
        return (ITEMS[b.id].equip[abilityField] || 0) - (ITEMS[a.id].equip[abilityField] || 0);
      });
      currentMatches.items = currentMatches.items.concat(abilityMatches).slice(0, 200);
    }
    currentAbilityFields = abilityField ? [abilityField] : [];

    // 選了物品分類時只找物品，不列怪物
    currentMatches.monsters = categoryFilterValue() ? [] : matchByName(monsterList, q).slice(0, 200);
    // 頁面／功能也一樣，選了分類就不列
    currentMatches.pages = categoryFilterValue() ? [] : matchSitePages(q);
    lastSearchQuery = q;
    loadSkillIndex(); // 技能名稱要等技能資料載好才搜得到，背景先抓（載好會自己補進清單）

    renderResultList(q);

    // 自動選第一個最相關的結果
    var exactMonster = currentMatches.monsters.find(function (m) { return m.name === q; });
    var exactItem = currentMatches.items.find(function (it) { return it.name === q; });
    // 關鍵字剛好是某個頁面的名稱（或大頁面的關鍵字，例如「任務」「寵物」）就直接開那一頁；彈窗類的不自動跳
    var ql = q.toLowerCase();
    var openablePages = currentMatches.pages.filter(function (p) { return !sitePageIsPopup(p); });
    var exactPage = openablePages.find(function (p) { return p.name.toLowerCase() === ql || (p.feature && p.kw.indexOf(ql) !== -1); });

    if (exactMonster) {
      showMonster(exactMonster.id);
    } else if (exactItem) {
      showItem(exactItem.id);
    } else if (exactPage) {
      openSitePage(exactPage.idx);
    } else if (!currentMatches.monsters.length && !currentMatches.items.length && currentMatches.pages.length) {
      if (openablePages.length) openSitePage(openablePages[0].idx);
      else showSitePageHint(currentMatches.pages);
    } else if (currentMatches.monsters.length && !currentMatches.items.length) {
      showMonster(currentMatches.monsters[0].id);
    } else if (currentMatches.items.length && !currentMatches.monsters.length) {
      showItem(currentMatches.items[0].id);
    } else if (currentMatches.monsters.length) {
      showMonster(currentMatches.monsters[0].id);
    } else if (currentMatches.items.length) {
      showItem(currentMatches.items[0].id);
    } else {
      showNoResult(q);
    }
  }

  function renderEmptyResults() {
    $resultTitle.firstChild.textContent = "搜尋結果 ";
    $resultCount.textContent = "";
    $resultList.innerHTML = $abilityOnly && $abilityOnly.checked
      ? '<li class="empty-note">輸入裝備能力搜尋，例如：魔法、攻速、減傷；可用空白同時查多項，能力後面可加 &gt;（大於等於）、&lt;（小於等於）、=（等於）縮小數值範圍，例如「魔法力&gt;20 攻速&lt;10」。</li>'
      : '<li class="empty-note">開始輸入以搜尋物品或怪物名稱；也可以搜尋頁面，例如：更新紀錄、任務、寵物、副本、地圖、技能。</li>';
  }

  function renderResultList(q) {
    var pages = currentMatches.pages || [];
    var total = currentMatches.items.length + currentMatches.monsters.length + pages.length;
    var shownTotal = currentAbilityTotal != null ? currentAbilityTotal : (currentBrowseTotal != null ? currentBrowseTotal : total);
    $resultCount.textContent = total ? "(" + shownTotal + ")" : "";
    // 不連續字的結果前面加一行分隔，讓玩家知道下面這些是「字沒有連在一起」比對到的
    var looseDivider = function (list, idx) {
      return list[idx].loose && (idx === 0 || !list[idx - 1].loose)
        ? '<li class="empty-note" style="padding:6px 6px 2px;font-size:11.5px;">↓ 字沒有連在一起、但依序出現的結果</li>' : "";
    };

    if (total === 0) {
      // 從上方功能按鈕（寵物／副本／任務…）進來時沒有關鍵字，不要顯示「找不到符合「」」
      if (!q.trim()) { renderEmptyResults(); return; }
      var qLower = q.trim().toLowerCase();
      var isEgg = SEARCH_TRIGGERS.indexOf(qLower) !== -1;
      if (isEgg) {
        $resultList.innerHTML = '<li class="empty-note">找不到符合「<a href="' + EDITOR_URL +
          '" style="color:var(--gold-hi);text-decoration:underline;">希望修改器</a>」的物品或怪物。</li>';
      } else {
        $resultList.innerHTML = '<li class="empty-note">找不到符合「' + escapeHtml(q) + '」的' + (categoryFilterValue() ? "物品" : "物品或怪物") +
          (categoryFilterValue() ? "（分類：" + escapeHtml(categoryFilterLabel()) + "）" : "") +
          (obtainFilterOn() ? "（已開啟「僅顯示目前可取得裝備」，沒有取得管道的物品不會列出）" : "") + '。</li>';
      }
      return;
    }

    var html = "";

    if (pages.length) {
      html += '<li class="empty-note" style="padding:6px 6px 2px;color:var(--gold-hi);font-size:12px;font-weight:700;">頁面／功能 (' + pages.length + ')</li>';
      var shownPages = sitePagesExpanded ? pages : pages.slice(0, SITE_PAGE_COLLAPSED);
      shownPages.forEach(function (p) {
        html += '<li class="result-item" data-type="page" data-id="' + p.idx + '">' +
          '<span class="rname">' + sitePageLabelHtml(p) + '</span></li>';
      });
      if (shownPages.length < pages.length) {
        html += '<li class="empty-note" data-pages-expand="1" style="padding:4px 6px 8px;font-size:12px;cursor:pointer;color:var(--gold-hi);">▾ 還有 ' +
          (pages.length - shownPages.length) + ' 筆頁面／功能，點一下展開</li>';
      }
    }

    if (currentMatches.monsters.length) {
      html += '<li class="empty-note" style="padding:' + (pages.length ? '10px' : '6px') + ' 6px 2px;color:var(--gold-hi);font-size:12px;font-weight:700;">怪物 (' + currentMatches.monsters.length + ')</li>';
      currentMatches.monsters.forEach(function (m, idx) {
        var mon = MONSTERS[m.id];
        var harvestTag = mon.isHarvest ? " ・採集" : "";
        html += looseDivider(currentMatches.monsters, idx);
        html += '<li class="result-item" data-type="monster" data-id="' + m.id + '">' +
          '<span class="rname">' + monsterIconHtml(m.id, 32) + escapeHtml(m.name) + '</span>' +
          '<span class="rmeta">Lv.' + m.lv + harvestTag + '</span></li>';
      });
    }

    if (currentMatches.items.length) {
      html += '<li class="empty-note" style="padding:10px 6px 2px;color:var(--gold-hi);font-size:12px;font-weight:700;">' +
        (currentAbilityTotal != null ? "裝備 (" + currentAbilityTotal + ")"
          : currentBrowseTotal != null ? escapeHtml(categoryFilterLabel()) + " (" + currentBrowseTotal + ")"
          : "物品 (" + currentMatches.items.length + ")") + '</li>';
      if (currentBrowseTotal != null && currentBrowseTotal > currentMatches.items.length) {
        html += '<li class="empty-note" style="padding:2px 6px 6px;font-size:12px;">只列出前 ' + currentMatches.items.length + ' 件，可以輸入關鍵字縮小範圍。</li>';
      }
      if (currentAbilityTotal != null && currentAbilityConditionText) {
        html += '<li class="empty-note" style="padding:2px 6px 4px;font-size:12px;">條件：' + escapeHtml(currentAbilityConditionText) + '</li>';
      }
      if (currentAbilityTotal != null && currentAbilityTotal > currentMatches.items.length) {
        html += '<li class="empty-note" style="padding:2px 6px 6px;font-size:12px;">只列出數值最高的 ' + currentMatches.items.length + ' 件，可以再多加一項能力縮小範圍。</li>';
      }
      currentMatches.items.forEach(function (it, idx) {
        html += looseDivider(currentMatches.items, idx);
        var count = dropMonsterCount(it.id);
        var shopCount = (SHOP_INDEX[it.id] || []).length;
        var radixCount = (RADIX_INDEX[it.id] || []).length;
        var questRefs = buildQuestReferences(it.id);
        var metaParts = [];
        if (count) metaParts.push(count + " 隻怪物掉落");
        var eqAb = ITEMS[it.id].equip;
        if (eqAb && currentAbilityFields.length) {
          metaParts = currentAbilityFields.filter(function (k) { return eqAb[k] > 0; }).map(function (k) {
            var a = EQUIP_ABILITY_BY_KEY[k];
            return a.label + " +" + eqAb[k] + (a.unit || "");
          }).concat(metaParts);
        }
        if (shopCount) metaParts.push("商店有賣");
        if (MALL_INDEX.items[it.id]) metaParts.push("名品館有賣");
        if (radixCount) metaParts.push("拉迪克斯有賣");
        if (FORGE_BY_BOOK[it.id]) metaParts.push("鍛造書");
        if (FORGE_BY_PRODUCT[it.id]) metaParts.push("可鍛造取得");
        if (COOK_BY_PRODUCT[it.id]) metaParts.push("料理成品");
        if (COOK_BY_INGREDIENT[it.id]) metaParts.push("可用於料理");
        if (ALCHEMY_BY_BOOK[it.id]) metaParts.push("煉金配方書");
        if (ALCHEMY_BY_PRODUCT[it.id]) metaParts.push("可煉金取得");
        if (BOX_BY_ID[it.id]) metaParts.push("寶箱");
        if (ITEM_TO_BOXES[it.id]) metaParts.push("可從開箱取得");
        if (EXCHANGE_BY_GET[it.id]) metaParts.push("可兌換取得");
        if (ITEM_QUEST_USES[it.id]) metaParts.push("任務道具");
        if (ITEM_PET_EVOLVE_USES[it.id]) metaParts.push("寵物進化材料");
        if (ITEM_ORIGIN[it.id] || ITEM_KILL_SOURCE[it.id]) metaParts.push("可從任務取得");
        if (LETTER_SOURCE[it.id]) metaParts.push("書信任務");
        if (itemLetterMaterialUses(it.id).length) metaParts.push("書信材料");
        if (BOX_KEY_TO_BOXES[String(it.id)]) metaParts.push("寶箱鑰匙");
        if (questRefs.quests.length && metaParts.indexOf("任務道具") === -1) metaParts.push("任務道具");
        if (questRefs.missions.length) metaParts.push("藍圖任務");
        // 10-10 新增的三個管道（大富翁／布布的時裝／祭司的光環）沒有自己的索引，直接看 ITEM_OBTAIN
        ((ITEM_OBTAIN || {})[String(it.id)] || []).forEach(function (ch) {
          if (ch === "marble") metaParts.push("大富翁");
          else if (ch === "costume") metaParts.push("時裝（布布）");
          else if (ch === "aura") metaParts.push("光環（祭司）");
          else if (ch === "petdex") metaParts.push("寵物圖鑑獎勵");
          else if (ch === "festival") metaParts.push("節慶活動");
          else if (ch === "sale") metaParts.push("限時特賣");
          else if (ch === "couple") metaParts.push("情侶商店");
        });
        html += '<li class="result-item" data-type="item" data-id="' + it.id + '">' +
          '<span class="rname">' + itemIconHtml(it.id, 32) + escapeHtml(it.name) + '</span>' +
          '<span class="rmeta">' + (metaParts.length ? metaParts.join("・") : "無掉落／販售紀錄") + '</span></li>';
      });
    }

    $resultList.innerHTML = html;
  }

  function markActive(type, id) {
    if (type !== "page") activeSitePage = null;
    var nodes = $resultList.querySelectorAll(".result-item");
    nodes.forEach(function (n) {
      n.classList.toggle("active", n.dataset.type === type && n.dataset.id === String(id));
    });
  }

  $resultList.addEventListener("click", function (e) {
    if (e.target.closest("[data-pages-expand]")) {
      sitePagesExpanded = true;
      renderResultList(lastSearchQuery);
      remarkActive();
      return;
    }
    var item = e.target.closest(".result-item");
    if (!item) return;
    if (item.dataset.type === "page") { openSitePage(Number(item.dataset.id), true); return; }
    resetNavHistory();
    if (item.dataset.type === "monster") { currentView = { kind: "monster", id: item.dataset.id }; showMonster(item.dataset.id); }
    else { currentView = { kind: "item", id: item.dataset.id }; showItem(item.dataset.id); }
    // 手機版結果清單在詳細頁上面，點了要捲下去才看得到（桌機不動，清單還在原位可以繼續點）
    if (stackedLayoutQuery && stackedLayoutQuery.matches) scrollToDetail();
  });

  // ---------- 詳細頁：物品 ----------
  // ---------- 任務／藍圖任務關聯 ----------
  function buildQuestReferences(itemId) {
    var idNum = Number(itemId);
    var quests = [];
    Object.keys(QUESTS).forEach(function (qid) {
      var q = QUESTS[qid];
      if (q.itemId === idNum) quests.push({ id: qid, q: q });
    });

    var missions = [];
    Object.keys(MISSIONS).forEach(function (mid) {
      var m = MISSIONS[mid];
      var role = null;
      if (m.reward === idNum) role = "reward";
      else if (m.grants === idNum) role = "grants";
      else if ((m.gives || []).some(function (g) { return g.id === idNum; })) role = "gives";
      else if ((m.costs || []).some(function (c) { return c.id === idNum; })) role = "cost";
      else if (MISSION_TOKEN_ITEM_ID != null && idNum === MISSION_TOKEN_ITEM_ID && m.token) role = "token";
      if (role) missions.push({ id: mid, m: m, role: role });
    });

    return { quests: quests, missions: missions };
  }

  // ---------- 藍圖任務（missions.json，遊戲內叫「希望路線」）共用顯示 ----------
  // 規則對照 bundle：kill 要角色等級 ≥ unlockLevel 後擊殺才計數（tickMissionKill）；dungeon 進入指定副本（tickMissionDungeon）；
  // talk／exchange／craft 要到 townId 找 npc；blocked 的不計數也不能領獎（hv()）。非 kill 類的 monsterId 不是真的怪物。
  var MISSION_KIND_LABEL = { kill: "擊殺", dungeon: "副本", talk: "對話", exchange: "交換", craft: "製作" };
  function missionTokenName() {
    return MISSION_TOKEN_ITEM_ID != null && ITEMS[MISSION_TOKEN_ITEM_ID] ? ITEMS[MISSION_TOKEN_ITEM_ID].name : "R代幣";
  }
  // 列表用的簡短目標；detail=true 時補上地圖、交換材料等細節
  function missionTargetHtml(m, detail) {
    var town = m.townId != null ? townName(m.townId) : "";
    if (m.kind === "kill") {
      var mon = MONSTERS[String(m.monsterId)];
      if (!mon) return "擊殺 ？ ×" + m.need;
      // 副本裡的怪（賢者之塔、艾希頓這類）只列地圖看不出是哪個副本；變身型態連地圖都沒有，要說明怎麼出現
      var dgHtml = detail ? monsterDungeonLinksHtml(m.monsterId) : "";
      var originHtml = detail ? monsterOriginsHtml(m.monsterId) : "";
      return '擊殺 <span class="lv-tag">Lv.' + mon.lv + '</span><span class="name-link" data-goto-monster="' + m.monsterId + '">' + escapeHtml(mon.name) + '</span> ×' + m.need +
        (detail && !dgHtml && mon.maps && mon.maps.length ? '<br><span style="color:var(--text-dim);font-size:12.5px;">出現地圖：' + escapeHtml(mon.maps.map(mapName).join("、")) + '</span>' : '') +
        (dgHtml ? '<br><span style="color:var(--text-dim);font-size:12.5px;">出現副本：' + dgHtml + '</span>' : '') +
        (originHtml ? '<br><span style="color:var(--text-dim);font-size:12.5px;">' + originHtml + '</span>' : '');
    }
    if (m.kind === "dungeon") {
      var dg = m.dungeonId != null ? DUNGEON_BY_ID[String(m.dungeonId)] : null;
      return dg ? '進入副本 <span class="name-link" data-open-dungeon="' + m.dungeonId + '">' + escapeHtml(dg.name) + '</span>' : "進入副本";
    }
    if (m.kind === "talk") return "找 <b>" + escapeHtml(m.npc || "NPC") + "</b> 談話" + (town ? "（" + escapeHtml(town) + "）" : "");
    if (m.kind === "exchange") {
      return "跟 <b>" + escapeHtml(m.npc || "NPC") + "</b> 交換" + (town ? "（" + escapeHtml(town) + "）" : "") +
        (detail && (m.costs || []).length ? '<br>交出：' + m.costs.map(function (c) { return itemChip(c.id, c.count); }).join("") +
          (m.grants != null ? '<br>換到：' + itemChip(m.grants) : '') : '');
    }
    if (m.kind === "craft") {
      return "找 <b>" + escapeHtml(m.npc || "NPC") + "</b> 拿材料並精煉" + (town ? "（" + escapeHtml(town) + "）" : "") +
        (detail ? ((m.gives || []).length ? '<br>先拿到：' + m.gives.map(function (g) { return itemChip(g.id, g.count); }).join("") : '') +
          (m.refineItem != null ? '<br>再精煉：' + itemChip(m.refineItem) + '（精煉一次）' : '') : '');
    }
    return MISSION_KIND_LABEL[m.kind] || "未知類型";
  }
  // 怪物出現的副本（不重複），連結可以點開副本；身分是首領／變身／召喚的標在後面
  function monsterDungeonLinksHtml(mid) {
    var seen = {}, parts = [];
    (MONSTER_TO_DUNGEONS[String(mid)] || []).forEach(function (r) {
      if (seen[r.dungeonId]) return;
      seen[r.dungeonId] = true;
      var role = r.isBoss ? "首領" : (r.role || "");
      parts.push('<span class="name-link" data-open-dungeon="' + r.dungeonId + '">' + escapeHtml(r.dungeonName) + '</span>' +
        (role ? '（' + escapeHtml(role) + '）' : ''));
    });
    return parts.join("、");
  }
  // 由哪隻怪、在什麼條件下變身／召喚出來：[{oid, r}]
  function monsterOrigins(mid) {
    var out = [];
    Object.keys(MONSTERS).forEach(function (oid) {
      (MONSTERS[oid].reactions || []).forEach(function (r) {
        if (String(r.to) === String(mid)) out.push({ oid: oid, r: r });
      });
    });
    return out;
  }
  function monsterOriginsHtml(mid) {
    return monsterOrigins(mid).map(function (f) {
      return '由 <span class="name-link" data-goto-monster="' + f.oid + '">' + escapeHtml(MONSTERS[f.oid].name) + '</span> 在「' +
        reactionCond(f.r) + '」' + (f.r.act === "morph" ? "變身而來" : "召喚出來");
    }).join("<br>");
  }
  function missionHowText(m) {
    if (m.blocked) return "⚠️ 這筆在遊戲裡目前無法完成（不會累積進度、也不能領獎）。";
    if (m.kind === "kill") return "不用接取：角色等級到達 Lv" + m.unlockLevel + " 之後擊殺指定怪物才會開始計數（等級不到時打的不算）。";
    if (m.kind === "dungeon") return "角色等級到達 Lv" + m.unlockLevel + " 之後進入指定副本即完成。";
    return "角色等級到達 Lv" + m.unlockLevel + " 之後，到指定城鎮找 NPC 完成。";
  }
  function missionRewardGridHtml(m) {
    return '<div class="equip-stat-grid">' +
      '<div>經驗<br><b>' + bigNumHtml(m.exp || 0, "+") + '</b></div>' +
      '<div>金幣<br><b>' + bigNumHtml(m.gold || 0) + '</b></div>' +
      '<div>名聲<br><b>' + bigNumHtml(m.fame || 0, "+") + '</b></div>' +
      '<div>' + escapeHtml(missionTokenName()) + '<br><b>' + bigNumHtml(m.token || 0, "×") + '</b></div>' +
      '</div>' +
      (m.reward ? '<div style="margin-top:10px;">獎勵物品：' + itemChip(m.reward, m.rewardCount || 1) + '</div>' : '');
  }

  function renderQuestRefCard(r) {
    var q = r.q;
    var page = QUEST_PAGES[String(q.pageId)] || {};
    var monN = MONSTERS[String(q.monsterId)] ? MONSTERS[String(q.monsterId)].name : ("怪物#" + q.monsterId);
    // 名聲上限要把分頁的 fameCeiling（ceilingEffect=block）一起算進去，跟遊戲接委託的判斷一致
    var noFameNote = commissionNoFameNote(page);
    var towns = (page.towns && page.towns.length) ? page.towns.join("、") : "未知";
    return '<div class="equip-box">' +
      '<div class="row1"><span class="slot">📜 任務 #' + r.id + '　' + escapeHtml(page.title || "") + '</span></div>' +
      '<div style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '內容：擊殺「' + escapeHtml(monN) + '」，繳交此物品 x' + q.count + '<br>' +
      '接取地點：<b style="color:var(--gold-hi);">' + escapeHtml(towns) + '</b><br>' +
      '需求：' + commissionLevelText(q) + '　・　名聲 ' + commissionFameText(q, page) + '<br>' +
      (noFameNote ? '⚠️ ' + noFameNote + '<br>' : '') +
      '獎勵：名聲 +' + fmtNum(q.fame) + '　經驗 +' + fmtNum(q.exp) + '　金錢 +' + fmtNum(q.gold) +
      '</div></div>';
  }

  // R代幣（missions.json tokenItemId）也是每日任務的獎勵
  function renderDailyTokenCard() {
    var minT = null, maxT = 0, giftT = 0;
    DAILY.quests.forEach(function (q) {
      if (minT == null || q.token < minT) minT = q.token;
      if (q.token > maxT) maxT = q.token;
    });
    (DAILY.milestones || []).forEach(function (m) { giftT += m.token || 0; });
    return '<div class="equip-box">' +
      '<div class="row1"><span class="slot">🗓️ 每日任務　獎勵</span></div>' +
      '<div style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '每張任務卡依評級給 ×' + minT + ' ~ ×' + maxT + '，累計完成的禮物盒合計再給 ×' + giftT + '。' +
      '<span class="name-link" data-goto-questtab="daily" style="margin-left:6px;">看每日任務 →</span>' +
      '</div></div>';
  }

  function renderMissionRefCard(r) {
    var m = r.m;
    var roleText = { reward: "獎勵物品", token: "任務代幣", grants: "交換可得", gives: "NPC 給的材料", cost: "交換要交出" }[r.role] || "";
    return '<div class="equip-box">' +
      '<div class="row1"><span class="slot">🗺️ 藍圖任務 Lv' + m.unlockLevel + '　' + escapeHtml(roleText) + '</span></div>' +
      '<div style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '目標：' + missionTargetHtml(m, true) + '<br>' +
      escapeHtml(missionHowText(m)) +
      '</div>' +
      '<div style="margin-top:8px;">' + missionRewardGridHtml(m) + '</div>' +
      '</div>';
  }

  // ---------- ✨ 技能（2026-10-02 新增）----------
  // 資料 希望/skillIndex.js（update_data.py 從 skills.json 做的，原始 1 MB 多）不在開頁時載入，第一次點「技能」才動態載入。
  // SKILL_INDEX = {jobs:[{id,name,trees:{tree:分頁名稱}}], skills:{職業id:[技能]}}；
  // 技能的 lv = {欄位: 值（每級都一樣）或 [每級的值]}、n = 總級數，欄位意義見 update_data.py 那段註解。
  var SKILL_INDEX = window.SKILL_INDEX || null;
  var skillIndexWaiting = null;
  var skillLastJob = null;
  function withSkillIndex(run) {
    if (SKILL_INDEX) { run(); return; }
    $detail.innerHTML = '<div class="empty-note">技能資料載入中…</div>';
    loadSkillIndex(run);
  }
  // run 可以不給：搜尋時在背景先把技能資料抓回來（讓技能名稱也搜得到），不動畫面
  function loadSkillIndex(run) {
    if (SKILL_INDEX) { if (run) run(); return; }
    if (skillIndexWaiting) { if (run) skillIndexWaiting.push(run); return; }
    skillIndexWaiting = run ? [run] : [];
    var s = document.createElement("script");
    s.src = "希望/skillIndex.js?v=" + ((ICON_ATLAS.skillData && ICON_ATLAS.skillData.v) || "1");
    s.onload = function () {
      SKILL_INDEX = window.SKILL_INDEX || { jobs: [], skills: {} };
      var list = skillIndexWaiting; skillIndexWaiting = null;
      // 載入期間使用者可能已經點去別頁，只跑最後一個、而且還停在技能頁才畫
      if (list.length && currentView && (currentView.kind === "skills" || currentView.kind === "skill" || currentView.kind === "skillattr")) list[list.length - 1]();
      onSkillIndexLoaded();
    };
    s.onerror = function () {
      var list = skillIndexWaiting; skillIndexWaiting = null;
      if (list.length) $detail.innerHTML = '<div class="empty-note">技能資料載入失敗，請檢查網路後再點一次「技能」。</div>';
    };
    document.head.appendChild(s);
  }
  var SKILL_KIND_LABEL = { attack: "攻擊", support: "輔助", passive: "被動", heal: "恢復", life: "生活" };
  var SKILL_ELEMENT_LABEL = { none: "無", fire: "火", water: "水", tree: "木", steel: "金", earth: "土", sun: "光", dark: "闇" };
  var SKILL_ASSOC_LABEL = { atk: "攻擊力", mag: "魔法力", magAtk: "魔法力＋攻擊力×0.6", atkMag: "攻擊力＋魔法力×0.6",
    // 2026-12-23 改版：部分職業改用 0.5 倍的版本（bundle qy()）
    magAtk50: "魔法力＋攻擊力×0.5", atkMag50: "攻擊力＋魔法力×0.5" };
  var SKILL_GEM_LABEL = { attack: "攻擊", heal: "恢復", support: "輔助" };
  var SKILL_STAT_LABEL = {
    atk: "攻擊", def: "防禦", hit: "命中", crit: "必殺", eva: "迴避", mag: "魔法力", maxHp: "最大 HP", maxAp: "最大 AP", atkSpeed: "攻速",
    throwSplash: "投擲濺射", meleeSplash: "普攻濺射", throwDouble: "投擲兩次", throwDamage: "投擲傷害", throwCritMult: "投擲必殺倍率",
    apShield: "AP 抵傷", skillCooldownFixed: "技能冷卻固定", comboDamage: "連續技傷害", moveSpeed: "移動速度", dodgeChance: "閃避",
    dropRate: "掉落率", apRegen: "AP 回復", shield: "護盾", invulnerable: "無敵", reflect: "反傷", counter: "反擊", reviveOnDeath: "死亡時復活"
  };
  var SKILL_STATUS_LABEL = {
    dot: "持續傷害", regen: "持續回血", apRegen: "持續回 AP", shield: "護盾", invulnerable: "無敵", reflect: "反傷", counter: "反擊",
    apDrain: "持續失去 AP", stun: "無法行動", noAttack: "無法攻擊", noMove: "無法移動", noHeal: "無法恢復", lure: "把怪引過來", revive: "死亡時復活"
  };
  var SKILL_EQUIP_LABEL = { shield: "盾牌", weapon: "武器" };
  var SKILL_TRIGGER_LABEL = { combo: "打出連續技時", hit: "被打中時", attack: "普通攻擊時", castSkill: "施放指定技能時", castElement: "施放指定屬性技能時" };
  function skillJobDef(jobId) {
    return (SKILL_INDEX.jobs || []).filter(function (j) { return j.id === jobId; })[0];
  }
  function skillFind(jobId, skillId) {
    return (SKILL_INDEX.skills[jobId] || []).filter(function (s) { return String(s.id) === String(skillId); })[0];
  }
  // 技能在第 i 級（0 起算）某個欄位的值
  function skillLvVal(s, key, i) {
    var v = s.lv ? s.lv[key] : undefined;
    return Array.isArray(v) ? v[i] : v;
  }
  function skillIconHtml(skillId, size) {
    var a = ICON_ATLAS.skills;
    size = size || 32;
    if (!a || !a.dir || (a.has || []).indexOf(Number(skillId)) < 0) return '';
    return '<img class="game-icon' + (size > 32 ? ' px' : '') + '" src="' + a.dir + skillId + '.webp?v=' + a.v + '" width="' + size + '" height="' + size +
      '" loading="lazy" decoding="async" alt="" aria-hidden="true">';
  }
  function skillLinkHtml(jobId, skillId, suffix) {
    var s = skillFind(jobId, skillId);
    if (!s) return '<span style="opacity:.6;">技能 #' + escapeHtml(String(skillId)) + '</span>';
    return '<span class="map-chip" style="cursor:pointer;" data-goto-skill="' + jobId + ':' + s.id + '">' + skillIconHtml(s.id, 20) + escapeHtml(s.name) + (suffix || '') + '</span>';
  }
  function skillSec(ms) {
    if (ms >= 60000 && ms % 60000 === 0) return (ms / 60000) + ' 分鐘';
    return (Math.round(ms / 10) / 100) + ' 秒';
  }
  // 每級的值整理成一句：全部一樣就寫一個；不一樣寫「Lv1 a → LvN b」；前面幾級沒有（null）的寫「LvK 起」
  function skillPerLevelText(arr, fmt) {
    fmt = fmt || function (v) { return String(v); };
    if (!Array.isArray(arr)) return arr == null ? '' : fmt(arr);
    var first = -1;
    for (var i = 0; i < arr.length; i++) { if (arr[i] != null) { first = i; break; } }
    if (first < 0) return '';
    var vals = arr.slice(first).filter(function (v) { return v != null; });
    var same = vals.every(function (v) { return v === vals[0]; });
    var pre = first > 0 ? '技能 Lv' + (first + 1) + ' 起：' : '';
    if (same) return pre + fmt(vals[0]);
    return pre + 'Lv' + (first + 1) + ' ' + fmt(vals[0]) + ' → Lv' + arr.length + ' ' + fmt(vals[vals.length - 1]);
  }
  function skillPct(v) { return v + '%'; }
  function skillStatusName(st) {
    if (st.kind === "stat") return (SKILL_STAT_LABEL[st.stat] || st.stat || "能力") + (st.debuff ? '下降' : '上升');
    return SKILL_STATUS_LABEL[st.kind] || st.kind;
  }
  function skillNeedText(jobId, o) {
    var parts = [];
    if (o.requiresSkill != null) parts.push('要先學 ' + skillLinkHtml(jobId, o.requiresSkill));
    if (o.requiresMark != null) parts.push('目標身上要有 ' + skillLinkHtml(jobId, o.requiresMark) + ' 留下的印記');
    if (o.requiresBuff != null) parts.push('自己身上要有 ' + skillLinkHtml(jobId, o.requiresBuff) + ' 的效果');
    return parts.length ? '（' + parts.join('、') + '）' : '';
  }
  // 技能的特殊效果，一項一行
  function skillEffectLines(jobId, s) {
    var lines = [];
    (s.buffs || []).forEach(function (b) {
      var t = '🟢 增益：<b>' + escapeHtml(SKILL_STAT_LABEL[b.stat] || b.stat) + '</b>' + (b.party ? '（全隊）' : '');
      if (b.byLevel) t += '，數值 ' + skillPerLevelText(b.byLevel, function (v) { return v + (b.pct ? '%' : ''); });
      else if (b.byPartySize) t += '，依隊伍人數（2 人起）：' + b.byPartySize.map(function (v) { return v + (b.pct ? '%' : ''); }).join(' / ');
      else if (b.fixed != null) t += '，固定 ' + b.fixed + (b.pct ? '%' : '');
      else if (b.stat !== "invulnerable") t += '，數值看下表的「效果值」' + (b.pct ? '（%）' : '');
      if (b.magScale) t += '，會隨魔法力提高';
      if (b.everyMs) t += '，每 ' + skillSec(b.everyMs) + ' 一次';
      if (b.mask) t += '（只對指定職業的隊友有效）';
      lines.push(t);
    });
    (s.selfBuffs || []).concat(s.castStatuses || []).forEach(function (b) {
      var who = b.target === "party" ? '全隊' : '自己';
      var name = b.kind && b.kind !== "stat" ? (SKILL_STATUS_LABEL[b.kind] || b.kind) : (SKILL_STAT_LABEL[b.stat] || b.stat);
      var t = '🟢 施放時' + who + '獲得 <b>' + escapeHtml(name) + '</b> ' + skillPerLevelText(b.value, function (v) { return v + (b.pct ? '%' : ''); });
      if (b.chancePct != null) t += '，機率 ' + skillPerLevelText(b.chancePct, skillPct);
      if (b.fixedDurationMs) t += '，持續 ' + skillSec(b.fixedDurationMs);
      else if (b.durationMs) t += '，持續 ' + skillPerLevelText(b.durationMs, skillSec);
      lines.push(t + skillNeedText(jobId, b));
    });
    if (s.selfBuffsOneOf) lines.push('（上面的自身增益每次只會隨機出現其中一種）');
    // castOneOf（10-16 新增）：bundle 每次施放 50% 給上面的施放狀態、50% 改成治療，兩者不會同時出現
    if (s.castOneOf) lines.push('（每次施放 50% 給上面的施放狀態、50% 改成治療，兩種只會出現一種）');
    (s.debuffs || []).forEach(function (d) {
      var pl = d.perLevel || {};
      var t = '🔴 減益：<b>' + escapeHtml(skillStatusName({ kind: d.kind, stat: d.stat, debuff: true })) + '</b>';
      if (d.kind === "stat") t += ' ' + skillPerLevelText(pl.value != null ? pl.value : d.pct, function (v) { return Math.abs(v) + '%'; });
      if (d.kind === "dot") {
        var tick = pl.value != null ? pl.value : (d.tickAtkPct != null ? d.tickAtkPct : null);
        if (tick != null) t += ' 每 ' + skillSec(d.tickMs || 1000) + ' 造成攻擊力 ' + skillPerLevelText(tick, skillPct);
        else if (d.tickAmount != null) t += ' 每 ' + skillSec(d.tickMs || 1000) + ' ' + d.tickAmount;
      }
      t += '，機率 ' + skillPerLevelText(pl.chancePct != null ? pl.chancePct : d.chancePct, skillPct);
      var dur = pl.durationMs != null ? pl.durationMs : d.durationMs;
      if (dur && (Array.isArray(dur) || dur > 0)) t += '，持續 ' + skillPerLevelText(dur, skillSec);
      if (d.gather) t += '（會把周圍的怪聚過來）';
      lines.push(t + skillNeedText(jobId, d));
    });
    if (s.debuffsOneOf) lines.push('（上面的減益每次只會隨機出現其中一種）');
    (s.extraDamage || []).forEach(function (x) {
      lines.push('💥 追加傷害：威力 ' + skillPerLevelText(x.pct, skillPct) + '，機率 ' + skillPerLevelText(x.chancePct != null ? x.chancePct : x.fixedChancePct, skillPct) +
        (x.noBoss ? '（對 Boss 無效）' : '') + skillNeedText(jobId, x));
    });
    if (s.doubleDamage) lines.push('💥 傷害加倍：機率 ' + skillPerLevelText(s.doubleDamage.chancePct, skillPct) +
      (s.doubleDamage.noCritStack ? '（必殺時不會再加倍）' : '') +
      // 2026-11-03 改版：noCritStack 換成 secondHit——觸發時不是同一下 ×2，而是再補打一下同樣傷害（必殺也算、有濺射）
      (s.doubleDamage.secondHit ? '（觸發時再補打一下同樣傷害）' : '') + skillNeedText(jobId, s.doubleDamage));
    if (s.dashesToTarget) lines.push('🏃 施放時會衝到目標身邊');
    if (s.critMultiplier != null && s.critMultiplier !== 2) lines.push('💥 必殺時傷害 ×' + s.critMultiplier + '（一般技能是 ×2）');
    if (s.superCrit) lines.push('💥 超級必殺：機率 ' + skillPerLevelText(s.superCrit.chancePct, skillPct));
    if (s.lifestealPct) lines.push('🩸 吸血：造成傷害的 ' + skillPerLevelText(s.lifestealPct, skillPct) + ' 補回自己 HP');
    if (s.castHeal) lines.push('💚 施放時' + (s.castHeal.target === "party" ? '全隊' : '自己') + '回復 HP ' + skillPerLevelText(s.castHeal.value) +
      (s.castHeal.chancePct != null ? '，機率 ' + skillPerLevelText(s.castHeal.chancePct, skillPct) : '') + skillNeedText(jobId, s.castHeal));
    if (s.healFormula) lines.push('💚 回復量會隨' + (SKILL_STAT_LABEL[s.healFormula.stat] || s.healFormula.stat) + '提高');
    if (s.instantDeath) lines.push('☠️ 即死：機率 ' + skillPerLevelText(s.instantDeath.chancePct, skillPct));
    if (s.hpPctDamage) {
      var h = s.hpPctDamage;
      lines.push('☠️ 依目標 HP 計算傷害：' + h.successPct + '% 機率打掉 ' + h.onSuccessPct + '%，其餘打掉 ' + h.onFailPct + '%' +
        (h.capAboveHp ? '；目標 HP 超過 ' + fmtNum(h.capAboveHp) + ' 時固定 ' + fmtNum(h.cappedDamage) : ''));
    }
    // 2026-12-23 改版：mark（一個）改成 marks（陣列），印記可以算在別的技能名下（給那個技能的接續技用）
    (s.marks || (s.mark ? [s.mark] : [])).forEach(function (m) {
      lines.push('🎯 打中後在目標身上留下' + (m.skillId != null && String(m.skillId) !== String(s.id) ? ' ' + skillLinkHtml(jobId, m.skillId) + ' 的' : '') + '印記' +
        (m.chancePct != null ? '，機率 ' + skillPerLevelText(m.chancePct, skillPct) : '') +
        '，持續 ' + skillPerLevelText(m.durationMs, skillSec) + '（給其他技能接續用）' + skillNeedText(jobId, m));
    });
    if (s.line) lines.push('📏 直線攻擊：從自己往目標方向，寬 ' + s.line.width + ' 碼、長 ' + s.line.length + ' 碼內的敵人都會打到');
    (s.triggers || []).forEach(function (tr) {
      var t = '⚡ ' + (SKILL_TRIGGER_LABEL[tr.when] || tr.when);
      if (tr.skillIds) t += '（' + tr.skillIds.map(function (id) { return skillLinkHtml(jobId, id); }).join('') + '）';
      if (tr.element) t += '（' + (SKILL_ELEMENT_LABEL[tr.element] || tr.element) + '屬性）';
      t += '，' + skillPerLevelText(tr.chancePct, skillPct) + ' 機率';
      if (tr.heal) t += '回復 HP ' + skillPerLevelText(tr.heal);
      if (tr.damage) t += '追加傷害 ' + skillPerLevelText(tr.damage);
      if (tr.statuses) {
        t += '讓' + (tr.target === "enemy" ? '敵人' : tr.target === "party" ? '全隊' : '自己') + ' ' +
          tr.statuses.map(function (st) { return '<b>' + escapeHtml(skillStatusName(st)) + '</b>'; }).join('、');
        if (tr.pct) t += ' ' + skillPerLevelText(tr.pct, skillPct);
        if (tr.flat) t += ' ' + skillPerLevelText(tr.flat);
        if (tr.tickAtkPct) t += '（每跳攻擊力 ' + skillPerLevelText(tr.tickAtkPct, skillPct) + '）';
      }
      if (tr.durationMs) t += '，持續 ' + skillPerLevelText(tr.durationMs, skillSec);
      lines.push(t);
    });
    if (s.resetsSkill) lines.push('🔁 ' + skillPerLevelText(s.resetsSkill.chancePct, skillPct) + ' 機率重置 ' + skillLinkHtml(jobId, s.resetsSkill.skillId) + ' 的冷卻' +
      (s.resetsSkill.notWhileUp ? '（那個技能的效果還在身上時不會重置）' : ''));
    if (s.noStackWith) lines.push('⚠️ 不能跟 ' + s.noStackWith.map(function (id) { return skillLinkHtml(jobId, id); }).join('') + ' 同時生效');
    if (s.requiresBuff != null) lines.push('⚠️ 自己身上要有 ' + skillLinkHtml(jobId, s.requiresBuff) + ' 的效果才能用');
    if (s.requiresEquip) lines.push('⚠️ 要裝備 ' + (s.requiresEquip.equip || []).map(function (e) { return SKILL_EQUIP_LABEL[e] || e; }).join('、') + ' 才能用');
    if (s.notForJobs) lines.push('⚠️ 對這些職業的隊友無效：' + s.notForJobs.map(function (j) { var d = skillJobDef(j); return d ? d.name : j; }).join('、'));
    if (s.rootsSelf) lines.push('⚠️ 效果期間自己不能移動');
    if (s.pickTarget) lines.push('🎯 可以指定要放在哪個隊友身上');
    if (s.xpFill) lines.push('✨ 施放後連續技量表直接集滿');
    if (s.weak) lines.push('🧩 破綻類型 ' + s.weak.join('、') + '：打到怪物對應的弱點時，破綻值累積得更快');
    return lines;
  }
  var SKILL_LEVEL_COLS = [
    ["reqLv", "角色等級"], ["pts", "SP"], ["dmg", null], ["ap", "AP"], ["cdMs", "冷卻"], ["castMs", "詠唱"], ["recMs", "收招"],
    ["durMs", "持續"], ["area", "範圍"], ["range", "射程"], ["hit", "命中加成"], ["crit", "必殺加成"], ["hate", "仇恨"], ["stagger", "破綻值"]
  ];
  function skillListKey(jobId, tree) { return jobId + (tree ? ':' + tree : ''); }
  // 技能分頁 tree：1 一轉本職、2／3 二轉分支、4／5 三轉分支（10-16 新增）
  function skillTreeTier(tree) { var t = Number(tree); return t >= 4 ? "三轉" : t >= 2 ? "二轉" : ""; }
  function showSkillBrowser(key) {
    withSkillIndex(function () {
      currentDetail = null;
      var parts = String(key || "").split(":");
      var job = skillJobDef(parts[0]) || skillJobDef(skillLastJob) || (SKILL_INDEX.jobs || [])[0];
      if (!job) { $detail.innerHTML = '<div class="empty-note">沒有技能資料。</div>'; return; }
      skillLastJob = job.id;
      var all = SKILL_INDEX.skills[job.id] || [];
      var trees = Object.keys(job.trees || {}).filter(function (t) { return all.some(function (s) { return String(s.tree) === t; }); });
      var tree = trees.indexOf(parts[1]) >= 0 ? parts[1] : "";
      var tabBtn = function (attr, val, label, on) {
        return '<button type="button" ' + attr + '="' + val + '" style="padding:6px 14px;border-radius:6px;cursor:pointer;font-weight:700;font-size:13px;font-family:inherit;' +
          'border:1px solid ' + (on ? "var(--gold)" : "var(--line-hi)") + ';background:' + (on ? "var(--gold)" : "var(--ink-2)") + ';color:' + (on ? "var(--ink)" : "var(--text)") + ';">' + escapeHtml(label) + '</button>';
      };
      var html = backButtonHtml() + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">' +
        SKILL_INDEX.jobs.map(function (j) { return tabBtn("data-skill-list", j.id, j.name, j.id === job.id); }).join("") + '</div>';
      if (trees.length > 1) {
        html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">' + tabBtn("data-skill-list", job.id, "全部", !tree) +
          trees.map(function (t) { return tabBtn("data-skill-list", skillListKey(job.id, t), (t === "1" ? "" : skillTreeTier(t) + "・") + job.trees[t], t === tree); }).join("") + '</div>';
      }
      var list = all.filter(function (s) { return !tree || String(s.tree) === tree; }).slice().sort(function (a, b) {
        return a.tree - b.tree || (a.reqLv || 0) - (b.reqLv || 0) || a.id - b.id;
      });
      html += '<h2 style="margin-top:0;">✨ ' + escapeHtml(job.name) + '技能 <span class="count">(' + list.length + ')</span></h2>';
      html += '<div class="empty-note" style="padding:0 0 10px;">每升 1 級拿 ' + (SKILL_INDEX.spPerLevel || 0) + ' 點 SP' +
        (SKILL_INDEX.spBonus || []).map(function (b) { return '，Lv' + b.level + ' 另外多 ' + b.points + ' 點'; }).join("") + '。點技能看每一級的數值。</div>';
      html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>技能</th><th>類型</th><th>需求等級</th><th>最高</th><th>學滿 SP</th></tr></thead><tbody>';
      list.forEach(function (s) {
        var sp = 0;
        for (var i = 0; i < s.n; i++) sp += skillLvVal(s, "pts", i) || 0;
        html += '<tr class="clickable" data-goto-skill="' + job.id + ':' + s.id + '"><td>' + skillIconHtml(s.id, 28) + '<span class="name-link">' + escapeHtml(s.name) + '</span>' +
          (trees.length > 1 && !tree && String(s.tree) !== "1" ? ' <span class="group-tag">' + escapeHtml(job.trees[String(s.tree)] || skillTreeTier(s.tree)) + '</span>' : '') + '</td>' +
          '<td>' + (SKILL_KIND_LABEL[s.kind] || s.kind) + (s.element && s.element !== "none" ? '・' + (SKILL_ELEMENT_LABEL[s.element] || s.element) : '') + '</td>' +
          '<td>Lv' + (s.reqLv || 1) + '</td><td>' + s.n + ' 級</td><td>' + sp + '</td></tr>';
      });
      html += '</tbody></table></div>';
      $detail.innerHTML = html;
    });
  }
  function showSkillDetail(key) {
    withSkillIndex(function () {
      currentDetail = null;
      var parts = String(key).split(":"), jobId = parts[0];
      var s = skillFind(jobId, parts[1]), job = skillJobDef(jobId);
      if (!s || !job) { $detail.innerHTML = backButtonHtml() + '<div class="empty-note">找不到這個技能。</div>'; return; }
      skillLastJob = jobId;
      var html = backButtonHtml();
      html += '<div class="detail-title">' + skillIconHtml(s.id, 48) + escapeHtml(s.name) + '</div>';
      html += '<div style="font-size:13px;color:var(--text-dim);margin-bottom:10px;"><span class="name-link" data-skill-list="' + skillListKey(jobId, String(s.tree)) + '">' +
        escapeHtml(job.name) + (String(s.tree) !== "1" ? '・' + skillTreeTier(s.tree) + ' ' + escapeHtml(job.trees[String(s.tree)] || "") : '') + '</span></div>';
      if (s.desc) html += '<div class="empty-note" style="padding:0 0 12px;font-style:italic;">' + escapeHtml(s.desc) + '</div>';
      var badges = ['類型 ' + (SKILL_KIND_LABEL[s.kind] || s.kind), '需求等級 ' + (s.reqLv || 1), '最高 ' + s.n + ' 級'];
      if (s.element && s.element !== "none") badges.push('屬性 ' + (SKILL_ELEMENT_LABEL[s.element] || s.element));
      if (s.kind === "attack" || s.kind === "heal") badges.push('看 ' + (SKILL_ASSOC_LABEL[s.assoc] || s.assoc));
      if (s.gem) badges.push('可鑲 ' + (SKILL_GEM_LABEL[s.gem] || s.gem) + '寶石');
      if (s.starter) badges.push('創角就有');
      html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">' + badges.map(function (b) { return '<span class="badge">' + escapeHtml(b) + '</span>'; }).join("") + '</div>';

      // 前置技能／這個技能是誰的前置
      var pre = skillLvVal(s, "prereq", 0), preLv = skillLvVal(s, "prereqLv", 0);
      var unlocks = (SKILL_INDEX.skills[jobId] || []).filter(function (o) { return o.id !== s.id && String(skillLvVal(o, "prereq", 0)) === String(s.id); });
      if (pre != null || unlocks.length) {
        html += '<div class="equip-box" style="font-size:13px;line-height:2.1;margin-bottom:14px;">';
        if (pre != null) html += '前置技能：' + skillLinkHtml(jobId, pre, preLv ? ' <span style="color:var(--text-faint);font-size:11.5px;">Lv' + preLv + '</span>' : '') + '<br>';
        if (unlocks.length) html += '學了之後可以學：' + unlocks.map(function (o) {
          var need = skillLvVal(o, "prereqLv", 0);
          return skillLinkHtml(jobId, o.id, need ? ' <span style="color:var(--text-faint);font-size:11.5px;">要 Lv' + need + '</span>' : '');
        }).join("");
        html += '</div>';
      }

      var effects = skillEffectLines(jobId, s);
      if (effects.length) {
        html += '<div class="section-title">特殊效果</div><div class="equip-box" style="font-size:13px;line-height:2.1;margin-bottom:14px;">' + effects.join('<br>') + '</div>';
      }

      // 每級數值：整欄都是 0／沒有的欄位不顯示
      var dmgLabel = s.kind === "attack" ? "威力" : s.kind === "heal" ? "回復量" : "效果值";
      var cols = SKILL_LEVEL_COLS.filter(function (c) {
        for (var i = 0; i < s.n; i++) { if (skillLvVal(s, c[0], i)) return true; }
        return false;
      });
      if (cols.length) {
        var msCols = { cdMs: 1, castMs: 1, recMs: 1, durMs: 1 };
        var spSum = 0;
        html += '<div class="section-title">每級數值</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>技能等級</th>' +
          cols.map(function (c) { return '<th>' + (c[1] || dmgLabel) + '</th>'; }).join("") + '</tr></thead><tbody>';
        for (var i = 0; i < s.n; i++) {
          html += '<tr><td>Lv' + (i + 1) + '</td>' + cols.map(function (c) {
            var v = skillLvVal(s, c[0], i);
            if (v == null) return '<td>－</td>';
            if (c[0] === "pts") { spSum += v; return '<td>' + v + ' <span style="color:var(--text-faint);font-size:11.5px;">累計 ' + spSum + '</span></td>'; }
            if (c[0] === "reqLv") return '<td>Lv' + v + '</td>';
            if (c[0] === "dmg") return '<td>' + fmtNum(v) + (s.kind === "attack" ? '%' : '') + '</td>';
            if (c[0] === "crit") return '<td>+' + (Math.round(v * (i + 1) * 100) / 100) + '</td>';   // 遊戲 sC()：crit × 技能等級
            // area 是範圍直徑（碼），1＝單體；直線技能用 line 的寬×長（跟遊戲技能頁同樣寫法）
            if (c[0] === "area") return '<td>' + (v <= 1 ? '單體' : s.line ? s.line.width + '×' + s.line.length + ' 碼直線' : v + '×' + v + ' 碼') + '</td>';
            if (c[0] === "range") return '<td>' + fmtNum(v) + ' 碼</td>';
            if (c[0] === "hit") return '<td>+' + fmtNum(v) + '</td>';
            if (msCols[c[0]]) return '<td>' + (v ? skillSec(v) : '0') + '</td>';
            return '<td>' + fmtNum(v) + '</td>';
          }).join("") + '</tr>';
        }
        html += '</tbody></table></div>';
        var notes = [];
        var has = function (k) { return cols.some(function (c) { return c[0] === k; }); };
        if (has("castMs")) notes.push('<b>詠唱</b>：按下去到真的放出來要等的時間，詠唱中被打斷就放不出來。');
        if (has("recMs")) {
          var fixed = true;
          for (var k = 0; k < s.n; k++) { if (skillLvVal(s, "recMs", k) && !skillLvVal(s, "recFixed", k)) fixed = false; }
          notes.push('<b>收招</b>：放完之後不能做其他動作的時間。' + (fixed ? '這個技能的收招時間固定，不受攻速影響。'
            : '攻速越高越短：實際時間＝表上的時間 ×（1 − 0.0053 × 攻速），攻速最多算到 150（剩約 20%）。'));
        }
        if (has("hate")) notes.push('<b>仇恨</b>：打中時額外加在怪物對你的仇恨值上（平常仇恨＝造成的傷害），怪會去打仇恨最高的人。');
        if (has("hit")) notes.push('<b>命中加成</b>：只有用這個技能時額外加的命中值，對迴避高的怪比較不會打空。');
        if (has("crit")) notes.push('<b>必殺加成</b>：用這個技能時額外加的必殺值。');
        if (has("stagger")) notes.push('<b>破綻值</b>：打中時累積在怪物破綻量表上的量，集滿怪物會暫時無法行動、防禦下降。');
        if (notes.length) html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:8px;line-height:1.9;">' + notes.join('<br>') + '</div>';
      }
      $detail.innerHTML = html;
    });
  }

  // ---------- ⚒️ 鐵匠相關：發條強化／找雷分解（鎔解）／強硬分解 ----------
  var SMITH = window.SMITH || {};
  var smithLastTab = "enchant";
  function smithTabsHtml(active) {
    var tabs = [["enchant", "🔮 發條強化"], ["smelt", "🔥 找雷分解"]];
    if (SMITH.hardDecompose) tabs.push(["decompose", "💔 強硬分解"]);
    if (SMITH.ashtonConvert) tabs.push(["convert", "💠 艾希頓轉換"]);
    if (SMITH.sageTickets) tabs.push(["sage", "📜 賢者合成券"]);
    if (SMITH.equipFusions) tabs.push(["equipfuse", "🧬 裝備融合"]);
    if (SMITH.liberations) tabs.push(["liberate", "🔓 解放"]);
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">' + tabs.map(function (t) {
      var on = t[0] === active;
      return '<button type="button" data-smith-tab="' + t[0] + '" style="padding:6px 14px;border-radius:6px;cursor:pointer;font-weight:700;font-size:13px;font-family:inherit;' +
        'border:1px solid ' + (on ? "var(--gold)" : "var(--line-hi)") + ';background:' + (on ? "var(--gold)" : "var(--ink-2)") + ';color:' + (on ? "var(--ink)" : "var(--text)") + ';">' + t[1] + '</button>';
    }).join("") + '</div>';
  }
  function openSmithTab(tab) {
    smithLastTab = tab || "enchant";
    currentView = { kind: "smith", id: smithLastTab };
    if (smithLastTab === "smelt") showSmeltPage();
    else if (smithLastTab === "decompose" && SMITH.hardDecompose) showHardDecomposePage();
    else if (smithLastTab === "convert" && SMITH.ashtonConvert) showAshtonConvertPage();
    else if (smithLastTab === "sage" && SMITH.sageTickets) showSageTicketPage();
    else if (smithLastTab === "equipfuse" && SMITH.equipFusions) showEquipFusionPage();
    else if (smithLastTab === "liberate" && SMITH.liberations) showLiberationPage();
    else { smithLastTab = "enchant"; showEnchantTable(); }
  }
  function smithNpcText(npcs) {
    return (npcs || []).map(function (n) { return escapeHtml(n.town) + '的「' + escapeHtml(n.npc) + '」'; }).join("、") || "（資料裡找不到 NPC）";
  }
  function goldHtml(n) { return bigNumHtml(n) + ' 金'; }

  // 找雷分解（鎔解）：規則照遊戲 smeltInput()／smeltRoll()，細節寫在 update_data.py 產生 smithIndex.js 那段
  var smeltPick = null;   // 目前選的裝備 id
  function smeltCost(itemId, refine) {
    var it = ITEMS[itemId];
    return Math.floor(((it && it.buy) || 0) * (5 + refine) * (10 + refine) / 50);
  }
  function smeltStoneChances(itemId, refine) {
    var sm = SMITH.smelt || {};
    var eq = ITEMS[itemId] && ITEMS[itemId].equip;
    var cut = sm.levelCut || [];
    var growth = sm.lvGrowth && sm.lvGrowth[itemId] != null ? sm.lvGrowth[itemId] : 1;
    var L = ((eq && eq.minLv) || 0) + (cut[Math.max(0, Math.min(cut.length - 1, refine))] || 0) * growth;
    var ws = (sm.stones || []).map(function (s) { return Math.max(0, s.base + s.perLevel * L + s.perRefine * refine); });
    var total = ws.reduce(function (a, b) { return a + b; }, 0);
    return { level: L, list: (sm.stones || []).map(function (s, i) { return { id: s.id, share: total > 0 ? ws[i] / total : 0 }; }) };
  }
  function showSmeltPage() {
    currentDetail = null;
    var sm = SMITH.smelt;
    var html = backButtonHtml() + smithTabsHtml("smelt");
    html += '<h2 style="margin-top:0;">🔥 找雷分解（鎔解）</h2>';
    if (!sm) {
      $detail.innerHTML = html + '<div class="empty-note">資料檔是舊版，請重新執行 update_data.py。</div>';
      return;
    }
    var succ = sm.success != null ? sm.success : 0.5;
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・地點：' + smithNpcText(sm.npcs) + '（要人在村莊裡）。<br>' +
      '・只收 <b>+' + (sm.minRefine || 3) + ' 以上</b>、沒有上鎖的裝備。<br>' +
      '・費用 ＝ 裝備的購買價 ×（5＋精煉）×（10＋精煉）÷ 50，精煉越高越貴。<br>' +
      '・<b>成功率固定 ' + Math.round(succ * 100) + '%</b>；成功會得到 1 顆鎔解石，<b>失敗什麼都沒有</b>。<b>不管成功或失敗，裝備都會消失</b>、錢都會扣。<br>' +
      '・成功時拿到哪一種鎔解石，看裝備的等級和精煉值：等級越高、精煉越高，越容易出高級的鎔解石。' +
      '</div>';

    html += '<div class="section-title">試算</div>';
    html += '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">' +
      '<div class="item-picker" style="position:relative;flex:1;min-width:220px;max-width:420px;">' +
      '<input id="smeltSearch" type="text" placeholder="輸入裝備名稱，例如：艾希頓" autocomplete="off" value="' + (smeltPick && ITEMS[smeltPick] ? escapeHtml(ITEMS[smeltPick].name) : "") + '" ' +
      'style="width:100%;padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:4px;color:var(--text);font-size:14px;">' +
      '<div id="smeltSuggest" class="suggest" style="position:absolute;left:0;right:0;top:100%;z-index:20;background:var(--panel-hi);border:1px solid var(--line-hi);border-radius:4px;max-height:260px;overflow:auto;display:none;"></div>' +
      '</div></div>';
    html += '<div id="smeltResult"></div>';

    // 鎔解石的用途速查
    html += '<div class="section-title">鎔解石 <span class="count">（點名稱看用途）</span></div><div class="map-chip-row">' +
      (sm.stones || []).map(function (s) {
        var it = ITEMS[s.id];
        return itemChip(s.id, null, it ? '<span style="color:var(--text-faint);font-size:11.5px;">賣 ' + fmtNum(it.sell) + '</span>' : '');
      }).join("") + '</div>';
    $detail.innerHTML = html;

    var $s = document.getElementById("smeltSearch"), $sug = document.getElementById("smeltSuggest");
    $s.addEventListener("input", function () {
      var q = $s.value.trim();
      if (!q) { $sug.style.display = "none"; return; }
      var hits = [];
      Object.keys(ITEMS).some(function (id) {
        var it = ITEMS[id];
        if (it.equip && it.name.indexOf(q) !== -1 && !isTestItemName(it.name)) hits.push(id);
        return hits.length >= 30;
      });
      $sug.innerHTML = hits.length ? hits.map(function (id) {
        return '<div data-smelt-pick="' + id + '" style="padding:6px 10px;cursor:pointer;font-size:13px;">' + escapeHtml(ITEMS[id].name) +
          ' <span style="color:var(--text-faint);font-size:11.5px;">Lv' + (ITEMS[id].equip.minLv || 0) + '</span></div>';
      }).join("") : '<div style="padding:6px 10px;font-size:13px;color:var(--text-faint);">找不到這個名稱的裝備</div>';
      $sug.style.display = "block";
    });
    $sug.addEventListener("click", function (e) {
      var row = e.target.closest("[data-smelt-pick]");
      if (!row) return;
      smeltPick = row.getAttribute("data-smelt-pick");
      $s.value = ITEMS[smeltPick].name;
      $sug.style.display = "none";
      renderSmeltResult();
    });
    renderSmeltResult();
  }
  function renderSmeltResult() {
    var box = document.getElementById("smeltResult");
    if (!box) return;
    var sm = SMITH.smelt, succ = sm.success != null ? sm.success : 0.5;
    if (!smeltPick || !ITEMS[smeltPick]) {
      box.innerHTML = '<div class="empty-note" style="padding:0 0 6px;">輸入裝備名稱並從清單點選，會列出這件裝備從 +' + (sm.minRefine || 3) + ' 到 +12 鎔解的費用、各種鎔解石的機率和期望回收金額。</div>';
      return;
    }
    var it = ITEMS[smeltPick];
    var h = '<div class="equip-box"><div class="row1"><span class="slot">' + itemChip(smeltPick) + '</span>' +
      '<span class="badge">需求等級 ' + (it.equip.minLv || 0) + '</span><span class="badge">購買價 ' + fmtNum(it.buy) + '</span><span class="badge">直接賣掉 ' + fmtNum(it.sell) + ' 金</span></div>';
    var stones = sm.stones || [];
    h += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>精煉</th><th>費用</th>' +
      stones.map(function (s) { return '<th style="text-align:center;">' + (ITEMS[s.id] ? escapeHtml(ITEMS[s.id].name) : '#' + s.id) + '</th>'; }).join("") +
      '<th>期望回收</th></tr></thead><tbody>';
    for (var r = sm.minRefine || 3; r <= 12; r++) {
      var ch = smeltStoneChances(smeltPick, r);
      var expValue = 0;
      h += '<tr><td>+' + r + '</td><td>' + goldHtml(smeltCost(smeltPick, r)) + '</td>' + ch.list.map(function (c) {
        var p = succ * c.share;
        expValue += p * ((ITEMS[c.id] && ITEMS[c.id].sell) || 0);
        return '<td style="text-align:center;"><span class="' + rateClassP(p) + '">' + (p > 0 ? pctP(p) : '－') + '</span></td>';
      }).join("") + '<td>' + fmtNum(Math.round(expValue)) + ' 金</td></tr>';
    }
    h += '</tbody></table></div>';
    h += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;line-height:1.7;">' +
      '表格的機率已經包含 ' + Math.round(succ * 100) + '% 的成功率（同一列加起來是 ' + Math.round(succ * 100) + '%，剩下的是失敗）。' +
      '「期望回收」是把鎔出的鎔解石直接賣給商店的平均收入，只供參考；鎔解石的真正價值在拿去做合成、融合材料。' +
      '裝備直接賣掉可以拿 ' + fmtNum(it.sell) + ' 金，鎔解一定會失去這件裝備。</div></div>';
    box.innerHTML = h;
  }

  // 強硬分解：規則照遊戲 decomposeInput()／decomposeStacks()
  var HARD_DEC_TIER = { 5: "一般", 10: ".G", 15: ".DG", 20: ".XG" };
  function hardDecChance(row, refine) {
    var bonus = refine > 0 && row.bonus ? (row.bonus[Math.min(refine, row.bonus.length) - 1] || 0) : 0;
    return Math.min(100, row.pct + bonus) / 100;
  }
  function showHardDecomposePage() {
    currentDetail = null;
    var hd = SMITH.hardDecompose;
    var product = hd.product, rows = hd.rows || [];
    var html = backButtonHtml() + smithTabsHtml("decompose");
    html += '<h2 style="margin-top:0;">💔 強硬分解 <span class="count">(' + rows.length + ' 件裝備)</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・地點：' + smithNpcText(hd.npcs) + '（要人在村莊裡）。<br>' +
      '・只收<b>艾希頓系列裝備</b>（下面的清單），上鎖的不會出現在分解清單。<br>' +
      '・每件付固定費用，有一定機率得到 1 個 ' + itemChip(product) + '；<b>失敗什麼都沒有，而且不管成功或失敗，裝備都會消失、錢都會扣</b>（遊戲畫面上沒有特別提醒）。<br>' +
      '・.XG 裝備的精煉值越高，機率越高（其他等級精煉不影響）。' +
      '</div>';

    // 依等級整理：費用、基本機率、平均要花多少錢換 1 個
    var tiers = {};
    rows.forEach(function (r) {
      var k = r.pct + "|" + r.cost;
      (tiers[k] || (tiers[k] = { pct: r.pct, cost: r.cost, rows: [], bonus: null })).rows.push(r);
      if (r.bonus) tiers[k].bonus = r.bonus;
    });
    var tierList = Object.keys(tiers).map(function (k) { return tiers[k]; }).sort(function (a, b) { return a.pct - b.pct; });
    html += '<div class="section-title">費用與機率</div>';
    html += '<table class="dtable"><thead><tr><th>裝備等級</th><th>件數</th><th>每件費用</th><th>機率</th><th>平均換到 1 個要花</th><th>平均要拆幾件</th></tr></thead><tbody>';
    tierList.forEach(function (t) {
      var p = t.pct / 100;
      html += '<tr><td>' + (HARD_DEC_TIER[t.pct] || (t.pct + "%")) + '</td><td>' + t.rows.length + '</td><td>' + goldHtml(t.cost) + '</td>' +
        '<td>' + t.pct + '%' + (t.bonus ? '（精煉加成見下表）' : '') + '</td><td>' + goldHtml(Math.round(t.cost / p)) + '</td><td>' + (1 / p).toFixed(1) + ' 件</td></tr>';
    });
    html += '</tbody></table>';

    var bonusTier = tierList.filter(function (t) { return t.bonus; })[0];
    if (bonusTier) {
      html += '<div class="section-title">' + (HARD_DEC_TIER[bonusTier.pct] || "") + ' 裝備的精煉加成</div>';
      html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:560px;"><thead><tr><th>精煉</th><th>機率</th><th>平均換到 1 個要花</th><th>平均要拆幾件</th></tr></thead><tbody>';
      for (var rf = 0; rf <= bonusTier.bonus.length; rf++) {
        var pr = hardDecChance(bonusTier, rf);
        html += '<tr><td>+' + rf + '</td><td><span class="' + rateClassP(pr) + '">' + Math.round(pr * 100) + '%</span></td>' +
          '<td>' + goldHtml(Math.round(bonusTier.cost / pr)) + '</td><td>' + (1 / pr).toFixed(1) + ' 件</td></tr>';
      }
      html += '</tbody></table></div>';
    }

    // 凝結之魂拿來做什麼
    var uses = Object.keys(FORGE_BY_BOOK).filter(function (b) {
      return (FORGE_BY_BOOK[b].mats || []).some(function (m) { return String(m[0]) === String(product); });
    });
    if (uses.length) {
      html += '<div class="section-title">' + (ITEMS[product] ? escapeHtml(ITEMS[product].name) : "產物") + ' 的用途 <span class="count">(' + uses.length + ' 本製作書)</span></div>';
      var needs = uses.map(function (b) {
        return (FORGE_BY_BOOK[b].mats || []).filter(function (m) { return String(m[0]) === String(product); }).reduce(function (s, m) { return s + m[1]; }, 0);
      });
      html += '<div class="empty-note" style="padding:0 0 8px;">用來製作「渾沌的炙卡爾」「純白的坦柏特」系列裝備，每本製作書要 ' +
        Math.min.apply(null, needs) + (Math.max.apply(null, needs) !== Math.min.apply(null, needs) ? '～' + Math.max.apply(null, needs) : '') + ' 個。點製作書看完整材料和成功率：</div>';
      html += '<details><summary style="cursor:pointer;font-size:13px;margin-bottom:6px;">展開全部製作書</summary><div class="map-chip-row">' +
        uses.map(function (b, i) { return itemChip(b, null, '<span style="color:var(--text-faint);font-size:11.5px;">×' + needs[i] + '</span>'); }).join("") + '</div></details>';
    }

    // 全部可以分解的裝備，照系列排：一般／.G／.DG／.XG 四欄
    var series = {}, order = [];
    rows.forEach(function (r) {
      var name = ITEMS[r.item] ? ITEMS[r.item].name : ("#" + r.item);
      var base = name.replace(/\.(XG|DG|G)$/, "");
      if (!series[base]) { series[base] = {}; order.push(base); }
      series[base][r.pct] = r;
    });
    html += '<div class="section-title">可以分解的裝備 <span class="count">(' + order.length + ' 個系列)</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>裝備</th>' +
      tierList.map(function (t) { return '<th>' + (HARD_DEC_TIER[t.pct] || t.pct + "%") + '</th>'; }).join("") + '</tr></thead><tbody>';
    order.forEach(function (base) {
      html += '<tr><td>' + escapeHtml(base) + '</td>' + tierList.map(function (t) {
        var r = series[base][t.pct];
        if (!r) return '<td>－</td>';
        var it = ITEMS[r.item];
        return '<td><span class="name-link" data-goto-item="' + r.item + '">' + t.pct + '%</span>' +
          (it ? '<br><span style="font-size:11.5px;color:var(--text-faint);">直接賣 ' + fmtNum(it.sell) + ' 金</span>' : '') + '</td>';
      }).join("") + '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">點機率可以看那件裝備的詳細資料。「直接賣」是賣給商店的價錢，給你比較拆掉划不划算。</div>';
    $detail.innerHTML = html;
  }

  // 艾希頓轉換：規則照遊戲 convertInput()／convertStacks()
  function showAshtonConvertPage() {
    currentDetail = null;
    var ac = SMITH.ashtonConvert, rows = ac.rows || [];
    var html = backButtonHtml() + smithTabsHtml("convert");
    html += '<h2 style="margin-top:0;">💠 艾希頓轉換 <span class="count">(' + rows.length + ' 件裝備)</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・地點：' + smithNpcText(ac.npcs) + '（要人在村莊裡）。<br>' +
      '・只收 <b>.G 以上的艾希頓系列裝備</b>（下面的清單），上鎖的不會出現在清單。<br>' +
      '・每件用掉 1 張 ' + itemChip(ac.scroll) + '，<b>不用錢、必定成功</b>，換到 1 個對應等級的結晶；裝備會消失。<br>' +
      '・部分裝備有精煉門檻（下表），精煉不夠不能轉換。<br>' +
      '・同一件裝備也能拿去強硬分解換凝結之魂，兩邊只能選一邊。' +
      '</div>';

    // 依「產物 + 精煉門檻」整理
    var groups = {}, gOrder = [];
    rows.forEach(function (r) {
      var k = r.product + "|" + (r.refine || 0);
      if (!groups[k]) { groups[k] = { product: r.product, refine: r.refine || 0, rows: [] }; gOrder.push(k); }
      groups[k].rows.push(r);
    });
    var productOrder = [];
    rows.forEach(function (r) { if (productOrder.indexOf(r.product) < 0) productOrder.push(r.product); });
    gOrder.sort(function (a, b) {
      return productOrder.indexOf(groups[a].product) - productOrder.indexOf(groups[b].product) || groups[a].refine - groups[b].refine;
    });
    html += '<div class="section-title">換到什麼</div>';
    html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>換到</th><th>裝備精煉門檻</th><th>件數</th></tr></thead><tbody>';
    gOrder.forEach(function (k) {
      var g = groups[k];
      html += '<tr><td>' + itemChip(g.product) + '</td><td>' + (g.refine > 0 ? '+' + g.refine + ' 以上' : '不限') + '</td><td>' + g.rows.length + '</td></tr>';
    });
    html += '</tbody></table></div>';

    html += '<div class="section-title">可以轉換的裝備 <span class="count">(' + rows.length + ' 件)</span></div>';
    gOrder.forEach(function (k) {
      var g = groups[k];
      html += '<details><summary style="cursor:pointer;font-size:13px;margin-bottom:6px;">' +
        escapeHtml(ITEMS[g.product] ? ITEMS[g.product].name : "#" + g.product) + '・' + (g.refine > 0 ? '精煉 +' + g.refine + ' 以上' : '精煉不限') +
        '（' + g.rows.length + ' 件）</summary><div class="map-chip-row" style="margin-bottom:10px;">' +
        g.rows.map(function (r) { return itemChip(r.item); }).join("") + '</div></details>';
    });

    // 結晶拿來做什麼：賢者的合成券
    var sg = SMITH.sageTickets;
    if (sg) {
      html += '<div class="section-title">結晶的用途</div>';
      html += '<div class="empty-note" style="padding:0 0 8px;">拿來當「賢者的合成券」的材料，把炙卡爾／坦柏特裝備升一階：</div>';
      html += '<div class="map-chip-row">' + (sg.tickets || []).map(function (tk) {
        var need = (tk.mats || []).filter(function (m) { return productOrder.indexOf(m[0]) >= 0; });
        return itemChip(tk.item, null, need.map(function (m) {
          return '<span style="color:var(--text-faint);font-size:11.5px;">' + escapeHtml(ITEMS[m[0]] ? ITEMS[m[0]].name : "#" + m[0]) + ' ×' + m[1] + '</span>';
        }).join(" "));
      }).join("") + ' <span class="name-link" data-goto-smith="sage">看賢者合成券 →</span></div>';
    }
    $detail.innerHTML = html;
  }

  // 賢者的合成券：規則照遊戲 sageFuseInput()／sageFuse()
  function showSageTicketPage() {
    currentDetail = null;
    var sg = SMITH.sageTickets, tickets = sg.tickets || [];
    var html = backButtonHtml() + smithTabsHtml("sage");
    html += '<h2 style="margin-top:0;">📜 賢者合成券 <span class="count">(' + tickets.length + ' 種)</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・地點：' + smithNpcText(sg.npcs) + '（要人在村莊裡）。<br>' +
      '・只收<b>「渾沌的炙卡爾」「純白的坦柏特」系列裝備</b>，一張券把一件裝備升一階（一般 → .G → .DG → .XG）。<br>' +
      '・<b>必定成功</b>，不用鐵匠、不用合成技能；成功後<b>精煉歸零</b>。<br>' +
      '・條件：角色等級和裝備精煉都要達標，另外要付材料和金幣（下表）。' +
      '</div>';

    html += '<div class="section-title">每張券的條件與花費</div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>合成券</th><th>角色等級</th><th>裝備精煉</th><th>材料</th><th>金幣</th><th>適用</th></tr></thead><tbody>';
    tickets.forEach(function (tk) {
      html += '<tr><td>' + itemChip(tk.item) + '</td><td>Lv' + tk.charLv + '</td><td>+' + tk.refine + ' 以上</td>' +
        '<td><div class="map-chip-row">' + (tk.mats || []).map(function (m) {
          return itemChip(m[0], null, '<span style="color:var(--text-faint);font-size:11.5px;">×' + m[1] + '</span>');
        }).join("") + '</div></td><td>' + goldHtml(tk.gold) + '</td><td>' + (tk.accepts || []).length + ' 件</td></tr>';
    });
    html += '</tbody></table></div>';

    // 每個系列一列：一般 → .G → .DG → .XG，照券的順序往上接
    var nextOf = {}, isTarget = {};
    tickets.forEach(function (tk, ti) {
      (tk.accepts || []).forEach(function (a) { nextOf[a[0]] = { to: a[1], ticket: ti }; isTarget[a[1]] = true; });
    });
    var chains = [];
    Object.keys(nextOf).forEach(function (id) {
      if (isTarget[id]) return;
      var chain = [Number(id)], cur = id;
      while (nextOf[cur] && chain.length <= tickets.length) { cur = nextOf[cur].to; chain.push(cur); }
      chains.push(chain);
    });
    chains.sort(function (a, b) { return a[0] - b[0]; });
    html += '<div class="section-title">適用的裝備 <span class="count">(' + chains.length + ' 個系列)</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>原本</th>' +
      tickets.map(function (tk) {
        return '<th>用 ' + escapeHtml(ITEMS[tk.item] ? ITEMS[tk.item].name : "#" + tk.item) + '</th>';
      }).join("") + '</tr></thead><tbody>';
    chains.forEach(function (chain) {
      html += '<tr>';
      for (var i = 0; i <= tickets.length; i++) {
        var eid = chain[i];
        html += '<td>' + (eid == null ? '－' : '<span class="name-link" data-goto-item="' + eid + '">' +
          escapeHtml(ITEMS[eid] ? ITEMS[eid].name : "#" + eid) + '</span>') + '</td>';
      }
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">點裝備名稱可以看那件裝備的詳細資料。</div>';
    $detail.innerHTML = html;
  }

  function smithItemName(id) { return escapeHtml(ITEMS[id] ? ITEMS[id].name : "#" + id); }
  function smithMatsHtml(mats) {
    return '<div class="map-chip-row">' + (mats || []).map(function (m) {
      return itemChip(m[0], null, '<span style="color:var(--text-faint);font-size:11.5px;">×' + fmtNum(m[1]) + '</span>');
    }).join("") + '</div>';
  }

  // 裝備融合（2026-10-30 新增）：規則照遊戲 equipFuseInput()／equipFuse()
  function showEquipFusionPage() {
    currentDetail = null;
    var ef = SMITH.equipFusions, rows = ef.rows || [];
    var html = backButtonHtml() + smithTabsHtml("equipfuse");
    html += '<h2 style="margin-top:0;">🧬 裝備融合 <span class="count">(' + rows.length + ' 件裝備)</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・地點：' + smithNpcText(ef.npcs) + '（要人在村莊裡）。<br>' +
      '・把下面清單裡的裝備交出去，加上材料和金幣，裝備就<b>直接變成</b>融合後的裝備，<b>必定成功</b>。<br>' +
      '・有精煉門檻的要先精煉到指定等級（多數是 <b>+12</b>）。<br>' +
      '・融合後<b>精煉歸零</b>，原本的<b>發條屬性、鑑定結果、成長經驗都會清掉</b>。' +
      '</div>';
    // 依主要材料（第一個材料，通常是「不完整的…」）分組
    var groups = {}, order = [];
    rows.forEach(function (r) {
      var k = String((r.mats && r.mats[0] && r.mats[0][0]) || 0);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(r);
    });
    html += '<div class="section-title">可以融合的裝備</div>';
    order.forEach(function (k, gi) {
      var list = groups[k];
      html += '<details' + (gi === 0 ? ' open' : '') + '><summary style="cursor:pointer;font-size:13px;margin-bottom:6px;"><b>' + smithItemName(Number(k)) + '</b> 系列（' + list.length + ' 件）</summary>';
      html += '<div style="overflow-x:auto;margin-bottom:12px;"><table class="dtable" style="min-width:640px;"><thead><tr><th>原本</th><th>融合後</th><th>精煉</th><th>材料</th><th>金幣</th></tr></thead><tbody>';
      list.forEach(function (r) {
        html += '<tr><td><span class="name-link" data-goto-item="' + r.source + '">' + smithItemName(r.source) + '</span></td>' +
          '<td><span class="name-link" data-goto-item="' + r.product + '">' + smithItemName(r.product) + '</span></td>' +
          '<td>' + (r.refine > 0 ? '+' + r.refine + ' 以上' : '不限') + '</td><td>' + smithMatsHtml(r.mats) + '</td><td>' + goldHtml(r.gold) + '</td></tr>';
      });
      html += '</tbody></table></div></details>';
    });
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">點裝備名稱可以看那件裝備的詳細資料。</div>';
    $detail.innerHTML = html;
  }

  // 解放（2026-10-30 新增）：規則照遊戲 liberate()
  function showLiberationPage() {
    currentDetail = null;
    var rows = SMITH.liberations.rows || [];
    var html = backButtonHtml() + smithTabsHtml("liberate");
    html += '<h2 style="margin-top:0;">🔓 解放 <span class="count">(' + rows.length + ' 件裝備)</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・不用找 NPC，在背包裡對裝備使用，每件用掉 <b>1 張解封卷</b>，裝備直接變成「解放的…」版本，<b>必定成功</b>。<br>' +
      '・<b>精煉值保留</b>，不會歸零。<br>' +
      '・<b>穿在身上的不能解放</b>，要先脫下來。<br>' +
      '・解封卷是名品館道具，身上沒有時可以勾選自動購買。' +
      '</div>';
    var groups = {}, order = [];
    rows.forEach(function (r) {
      var k = String(r.scroll);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(r);
    });
    html += '<div class="section-title">要用哪一種解封卷</div><div class="map-chip-row">' + order.map(function (k) {
      return itemChip(Number(k), null, '<span style="color:var(--text-faint);font-size:11.5px;">' + groups[k].length + ' 件</span>');
    }).join("") + '</div>';
    order.forEach(function (k) {
      var list = groups[k];
      html += '<div class="section-title">用 ' + smithItemName(Number(k)) + ' <span class="count">(' + list.length + ' 件)</span></div>';
      html += '<details><summary style="cursor:pointer;font-size:13px;margin-bottom:6px;">展開清單</summary>';
      html += '<div style="overflow-x:auto;margin-bottom:12px;"><table class="dtable"><thead><tr><th>原本</th><th>解放後</th></tr></thead><tbody>';
      list.forEach(function (r) {
        html += '<tr><td><span class="name-link" data-goto-item="' + r.from + '">' + smithItemName(r.from) + '</span></td>' +
          '<td><span class="name-link" data-goto-item="' + r.to + '">' + smithItemName(r.to) + '</span></td></tr>';
      });
      html += '</tbody></table></div></details>';
    });
    $detail.innerHTML = html;
  }

  // 物品頁上的鐵匠分解提示：艾希頓裝備可以強硬分解／凝結之魂怎麼來／鎔解石怎麼來／艾希頓轉換／賢者合成券
  function smithItemNoteHtml(id) {
    var lines = [], tab = null;
    var ac = SMITH.ashtonConvert;
    if (ac) {
      var acRow = (ac.rows || []).filter(function (r) { return String(r.item) === String(id); })[0];
      if (acRow) {
        lines.push('💠 可以<b>轉換</b>：用 1 張 ' + itemChip(ac.scroll) + ' 換 1 個 ' + itemChip(acRow.product) +
          (acRow.refine > 0 ? '（要精煉 +' + acRow.refine + ' 以上）' : '') + '，必定成功，裝備消失。');
      }
      if ((ac.rows || []).some(function (r) { return String(r.product) === String(id); })) {
        lines.push('💠 取得方式：用 ' + itemChip(ac.scroll) + ' 把艾希頓系列裝備拿去<b>轉換</b>（' + smithNpcText(ac.npcs) + '）。');
      }
      if (String(ac.scroll) === String(id)) {
        lines.push('💠 用途：把 .G 以上的艾希頓系列裝備<b>轉換</b>成艾希頓的結晶（' + smithNpcText(ac.npcs) + '），一件用 1 張。');
      }
      if (lines.length) tab = "convert";
    }
    var sg = SMITH.sageTickets;
    if (sg) {
      var before = lines.length;
      (sg.tickets || []).forEach(function (tk) {
        var cost = (tk.mats || []).map(function (m) { return itemChip(m[0], null, '<span style="color:var(--text-faint);font-size:11.5px;">×' + m[1] + '</span>'); }).join("") +
          ' ＋ ' + goldHtml(tk.gold);
        if (String(tk.item) === String(id)) {
          lines.push('📜 用途：把 +' + tk.refine + ' 以上的炙卡爾／坦柏特裝備升一階（' + smithNpcText(sg.npcs) + '），角色要 Lv' + tk.charLv + '，另外要 ' + cost + '，必定成功。');
        }
        if ((tk.mats || []).some(function (m) { return String(m[0]) === String(id); })) {
          lines.push('📜 用途：' + itemChip(tk.item) + ' 的材料。');
        }
        (tk.accepts || []).forEach(function (a) {
          if (String(a[0]) === String(id)) {
            lines.push('📜 可以用 ' + itemChip(tk.item) + ' 升成 ' + itemChip(a[1]) + '：角色 Lv' + tk.charLv + '、精煉 +' + tk.refine + ' 以上，另外要 ' + cost + '，必定成功、精煉歸零。');
          }
          if (String(a[1]) === String(id)) {
            lines.push('📜 取得方式：' + itemChip(a[0]) + ' 用 ' + itemChip(tk.item) + ' 升上來（' + smithNpcText(sg.npcs) + '）。');
          }
        });
      });
      if (lines.length > before && !tab) tab = "sage";
    }
    var ef = SMITH.equipFusions;
    if (ef) {
      var efBefore = lines.length;
      (ef.rows || []).forEach(function (r) {
        var cost = smithMatsHtml(r.mats) + '＋ ' + goldHtml(r.gold);
        if (String(r.source) === String(id)) {
          lines.push('🧬 可以<b>融合</b>成 ' + itemChip(r.product) + '（' + smithNpcText(ef.npcs) + '）' + (r.refine > 0 ? '：要精煉 +' + r.refine + ' 以上，' : '：') +
            '另外要 ' + cost + '必定成功，精煉歸零、發條屬性清掉。');
        }
        if (String(r.product) === String(id)) {
          lines.push('🧬 取得方式：' + itemChip(r.source) + (r.refine > 0 ? '（+' + r.refine + ' 以上）' : '') + '拿去<b>融合</b>（' + smithNpcText(ef.npcs) + '），另外要 ' + cost);
        }
      });
      var matUse = (ef.rows || []).filter(function (r) { return (r.mats || []).some(function (m) { return String(m[0]) === String(id); }); });
      if (matUse.length) lines.push('🧬 用途：<b>裝備融合</b>的材料（' + matUse.length + ' 件裝備會用到）。');
      if (lines.length > efBefore && !tab) tab = "equipfuse";
    }
    var lib = SMITH.liberations;
    if (lib) {
      var libBefore = lines.length, libScrollN = 0;
      (lib.rows || []).forEach(function (r) {
        if (String(r.from) === String(id)) {
          lines.push('🔓 可以<b>解放</b>成 ' + itemChip(r.to) + '：在背包對它用 1 張 ' + itemChip(r.scroll) + '，必定成功、精煉保留（穿在身上的不行）。');
        }
        if (String(r.to) === String(id)) {
          lines.push('🔓 取得方式：' + itemChip(r.from) + ' 用 ' + itemChip(r.scroll) + ' <b>解放</b>而來，精煉保留。');
        }
        if (String(r.scroll) === String(id)) libScrollN++;
      });
      if (libScrollN) lines.push('🔓 用途：把裝備<b>解放</b>成「解放的…」版本，一件用 1 張，共 ' + libScrollN + ' 件裝備可以用。');
      if (lines.length > libBefore && !tab) tab = "liberate";
    }
    var nov = SMITH.novice;
    if (nov && (nov.items || []).some(function (x) { return String(x) === String(id); })) {
      var novMats = [];
      (nov.steps || []).forEach(function (st) {
        var last = novMats[novMats.length - 1];
        if (last && last.material === st.material) last.to = st.step + 1;
        else novMats.push({ material: st.material, from: st.step, to: st.step + 1 });
      });
      lines.push('🔰 這是新手裝備，精煉用新手專用的材料（成功率跟一般裝備一樣）：' + novMats.map(function (m) {
        return '+' + m.from + '→+' + m.to + ' ' + itemChip(m.material);
      }).join('、') + '。');
    }
    if (nov && (nov.steps || []).some(function (st) { return String(st.material) === String(id); }) &&
        REFINE_STEP_MATERIAL.indexOf(Number(id)) < 0) {
      lines.push('🔰 用途：新手裝備（初心者報紙、初級者武器等 ' + (nov.items || []).length + ' 件）的精煉材料。');
    }
    var hd = SMITH.hardDecompose;
    if (hd) {
      var row = (hd.rows || []).filter(function (r) { return String(r.item) === String(id); })[0];
      if (row) {
        lines.push('💔 可以<b>強硬分解</b>：付 ' + goldHtml(row.cost) + '，' + row.pct + '% 機率得到 ' + itemChip(hd.product) +
          (row.bonus ? '（精煉越高機率越高，+12 可達 ' + Math.round(hardDecChance(row, 12) * 100) + '%）' : '') + '，失敗裝備一樣消失。');
      }
      if (String(hd.product) === String(id)) {
        lines.push('💔 取得方式：把艾希頓系列裝備拿去<b>強硬分解</b>（' + smithNpcText(hd.npcs) + '）。');
      }
    }
    var sm = SMITH.smelt;
    if (sm && (sm.stones || []).some(function (s) { return String(s.id) === String(id); })) {
      lines.push('🔥 取得方式：把 +' + (sm.minRefine || 3) + ' 以上的裝備拿去<b>找雷分解（鎔解）</b>（' + smithNpcText(sm.npcs) + '），裝備等級、精煉越高越容易出高級的。');
    }
    if (!lines.length) return "";
    if (!tab) tab = lines.some(function (l) { return l.indexOf("🔥") === 0; }) ? "smelt" : SMITH.hardDecompose && lines.some(function (l) { return l.indexOf("💔") === 0; }) ? "decompose" : null;
    return '<div class="equip-box" style="font-size:13px;line-height:1.9;margin-bottom:14px;">' + lines.join("<br>") +
      (tab ? ' <span class="name-link" data-goto-smith="' + tab + '">看完整說明 →</span>' : '') + '</div>';
  }

  function showEnchantTable(gradeIdx, winderOpen) {
    gradeIdx = gradeIdx || 0;
    var gradeNum = gradeIdx + 1; // ENCHANT_APPEARANCE / ENCHANT_VALUES 的 key 是 1-indexed (N=1)

    currentDetail = null;
    var html = smithTabsHtml("enchant") + '<h2 style="margin-top:0;">🔮 發條強化屬性表</h2>';
    html += '<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;align-items:center;">';
    ENCHANT_GRADES.forEach(function (g, idx) {
      var active = idx === gradeIdx;
      html += '<button class="grade-tab-btn" data-grade="' + idx + '" style="padding:6px 16px;border-radius:6px;cursor:pointer;font-weight:700;font-size:13px;' +
        'border:1px solid ' + (active ? "var(--gold)" : "var(--line)") + ';' +
        'background:' + (active ? "var(--gold)" : "var(--panel)") + ';' +
        'color:' + (active ? "var(--ink)" : "var(--text)") + ';">' + g + '</button>';
    });
    html += '<button id="winderToggleBtn" style="padding:6px 14px;border-radius:6px;cursor:pointer;font-weight:700;font-size:12.5px;' +
      'border:1px solid var(--line-hi);background:var(--ink-2);color:var(--text-dim);margin-left:6px;">' +
      '🔧 發條升級機率／花費 ' + (winderOpen ? "▲" : "▼") + '</button>';
    html += '</div>';

    if (winderOpen) {
      html += '<div class="section-title">發條升級機率／花費</div>';
      var realWinders = ENCHANT_WINDERS.filter(function (w) {
        return w.name.indexOf("不可交易") === -1 && w.name.indexOf("無法交易") === -1;
      });
      html += '<div class="empty-note" style="padding:0 0 8px;">「不可交易」版本的發條機率跟一般版完全一樣，這裡只列一般版。' +
        '遊戲強化頁只會顯示商店或名品館買得到的發條。</div>';
      realWinders.forEach(function (w) {
        var gradeName = function (g) { return g === 0 ? "尚未強化過" : (ENCHANT_GRADES[g - 1] || ("更高階#" + g)); };
        var maxGrade = (w.grades || []).reduce(function (m, r) { return Math.max(m, r[1]); }, 0);
        var costByGrade = {};
        (w.costs || []).forEach(function (c) { costByGrade[c[0]] = c[1]; });
        html += '<div class="equip-box"><div class="row1"><span class="slot">' + escapeHtml(w.name) + '</span>' +
          '<span style="display:flex;gap:6px;flex-wrap:wrap;">' +
          '<span class="badge">最高 ' + escapeHtml(ENCHANT_GRADES[maxGrade - 1] || String(maxGrade)) + '</span>' +
          (w.keepsPrevious ? '<span class="badge tag-harvest" title="洗完不會直接套用，可以在「新的」跟「上一組」之間選一組留下">可保留上一組</span>' : '') +
          '</span></div>';
        // 依「目前階級」分組：每一組列出升級機率，以及這個階級每次上發條要花的金幣
        var byFrom = {};
        (w.grades || []).forEach(function (row) { (byFrom[row[0]] = byFrom[row[0]] || []).push(row); });
        html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr>' +
          '<th>目前階級</th><th>洗完</th><th>機率</th><th>每次金幣</th></tr></thead><tbody>';
        Object.keys(byFrom).map(Number).sort(function (a, b) { return a - b; }).forEach(function (from) {
          var rows = byFrom[from];
          var total = rows.reduce(function (s, r) { return s + r[2]; }, 0) || 1;
          var cost = costByGrade[from];
          rows.forEach(function (row, i) {
            // 已由玩家實測驗證修正：表格裡的原始數字 0 代表「還沒強化過」，1~5 才對應 N~SG（要 -1 才是陣列索引）
            var up = row[1] > row[0];
            html += '<tr>' +
              '<td>' + (i === 0 ? escapeHtml(gradeName(from)) : '') + '</td>' +
              '<td>' + escapeHtml(gradeName(row[1])) + (up && from !== 0 ? ' <span class="group-tag">升階</span>' : '') + '</td>' +
              '<td><span class="rate' + (up ? '' : ' low') + '">' + (row[2] / total * 100).toFixed(2).replace(/\.?0+$/, "") + '%</span></td>' +
              '<td>' + (i === 0 ? (cost === undefined ? '－' : cost ? fmtNum(cost) : '不用金幣') : '') + '</td>' +
              '</tr>';
          });
        });
        html += '</tbody></table></div></div>';
      });
    }

    html += '<div class="section-title">' + escapeHtml(ENCHANT_GRADES[gradeIdx] || "") + ' 等級可能開出的屬性</div>';
    var appear = ENCHANT_APPEARANCE[String(gradeNum)] || [];
    var totalWeight = appear.reduce(function (s, a) { return s + a.weight; }, 0);
    if (!appear.length) {
      html += '<div class="empty-note">這個等級沒有資料。</div>';
    } else {
      appear.slice().sort(function (a, b) { return b.weight - a.weight; }).forEach(function (a) {
        var kindDef = ENCHANT_KINDS.find(function (k) { return k.kind === a.kind; });
        var kindName = kindDef ? enchantKindLabel(a.kind, kindDef.name) : ("種類#" + a.kind);
        var pct = totalWeight ? (a.weight / totalWeight * 100).toFixed(2) + "%" : "?";
        var ranges = (ENCHANT_VALUES[gradeNum + "-" + a.kind] || []).slice();
        var isReversedKind = REVERSED_PER_LEVEL_KINDS.indexOf(a.kind) !== -1;
        ranges.sort(function (x, y) { return isReversedKind ? x.min - y.min : y.min - x.min; });
        var rangeWeightTotal = ranges.reduce(function (s, r) { return s + r.weight; }, 0);
        var rangeText = ranges.length
          ? ranges.map(function (r) {
              var label = enchantValueText(a.kind, r.min, r.max, r.unit);
              var subPct = rangeWeightTotal ? "（" + (r.weight / rangeWeightTotal * 100).toFixed(1) + "%）" : "";
              return label + subPct;
            }).join("、")
          : "無範圍資料";
        var isDiscrete = ranges.length > 1 && ranges.every(function (r) { return r.min === r.max; });
        html += '<div class="equip-box"><div class="row1"><span class="slot">' + escapeHtml(kindName) +
          '</span><span style="color:var(--text-dim);font-size:12px;">出現機率 ' + pct + '</span></div>' +
          '<div style="font-size:12.5px;color:var(--text-dim);">' +
          (isDiscrete ? "可能開出的固定數值：" : "可能數值：") + escapeHtml(rangeText) + '</div></div>';
      });
    }

    $detail.innerHTML = html;
    document.querySelectorAll(".grade-tab-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { showEnchantTable(Number(btn.getAttribute("data-grade")), winderOpen); });
    });
    var toggleBtn = document.getElementById("winderToggleBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () { showEnchantTable(gradeIdx, !winderOpen); });
    }
  }

  // 「這個物品是哪幾封書信要附的材料」：LETTER_SOURCE 是 書信→來源 的索引，這裡反過來建一份，用到時才算一次
  var letterMaterialIndex = null;
  function itemLetterMaterialUses(iid) {
    if (!letterMaterialIndex) {
      letterMaterialIndex = {};
      Object.keys(LETTER_SOURCE).forEach(function (letterId) {
        (LETTER_SOURCE[letterId] || []).forEach(function (ls) {
          if (!ls.itemId) return;
          var list = letterMaterialIndex[String(ls.itemId)] || (letterMaterialIndex[String(ls.itemId)] = []);
          if (!list.some(function (x) { return x.letterId === letterId; })) {
            list.push({ letterId: letterId, letterName: ITEMS[letterId] ? ITEMS[letterId].name : ("書信#" + letterId), count: ls.count || 1 });
          }
        });
      });
    }
    return letterMaterialIndex[String(iid)] || [];
  }
  // 藍圖任務「要精煉的道具」：buildQuestReferences 沒有收這個欄位，另外建一份 物品→任務 的對照
  var MISSIONS_REFINE_ITEMS = (function () {
    var out = {};
    Object.keys(MISSIONS).forEach(function (mid) {
      var m = MISSIONS[mid];
      if (m.refineItem == null) return;
      (out[String(m.refineItem)] || (out[String(m.refineItem)] = [])).push({ id: mid, m: m, role: "refine" });
    });
    return out;
  })();
  var MISSION_ROLE_LABEL = { cost: "交換材料", gives: "任務給的材料", refine: "要精煉的道具", token: "R代幣" };
  // 鑰匙 → 可以開的寶箱
  var BOX_KEY_TO_BOXES = (function () {
    var out = {};
    Object.keys(BOX_BY_ID).forEach(function (bid) {
      var k = BOX_BY_ID[bid].keyId;
      if (k == null) return;
      (out[String(k)] || (out[String(k)] = [])).push(bid);
    });
    return out;
  })();

  // ---------- 精煉（+1~+12）加成表 ----------
  // 規則照遊戲：
  //   攻／魔／防 = refineGain × REFINE_MULT[+N]（遊戲 _d()，倍率不是線性的，高階跳比較多）
  //   增傷／減傷％ = 只有本來就有這項能力的裝備才會加，而且 +4 以後才開始（遊戲 bd()）：
  //     武器、盾的「增加傷害」每級 +1%（+4 給 1%，一路到 +12 給 9%）
  //     其他部位的增傷、以及所有部位的「減少傷害」只在 +4／+7／+10 各跳一階（1%／2%／3%）
  var REFINE_MULT = [0, 1, 2, 3, 5, 7, 9, 12, 15, 18, 22, 26, 30];
  var REFINE_PCT_STEP = [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];      // 武器／盾的增傷
  var REFINE_PCT_TIER = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3];      // 其他部位的增傷、所有減傷
  var REFINE_MAX = 12;
  function refineDmgBonus(eq, lv) {
    var weaponLike = eq.slot === "weapon" || eq.slot === "shield";
    // 光環（10-10 新增）增傷、減傷都是每級 +1%（遊戲 wf()）
    if (eq.slot === "aura") return { dealt: eq.dmgDealtPct > 0 ? REFINE_PCT_STEP[lv] : 0, taken: eq.dmgTakenPct > 0 ? REFINE_PCT_STEP[lv] : 0 };
    return {
      dealt: eq.dmgDealtPct > 0 ? (weaponLike ? REFINE_PCT_STEP : REFINE_PCT_TIER)[lv] : 0,
      taken: eq.dmgTakenPct > 0 ? REFINE_PCT_TIER[lv] : 0,
    };
  }
  function refineTableHtml(eq) {
    if (eq.noUpgrade) return "";
    var gain = eq.refineGain || {};
    var cols = [
      { key: "atk", label: "攻擊" },
      { key: "def", label: "防禦" },
      { key: "magic", label: "魔法" },
    ].filter(function (c) { return gain[c.key]; });
    var hasDealt = eq.dmgDealtPct > 0, hasTaken = eq.dmgTakenPct > 0;
    if (!cols.length && !hasDealt && !hasTaken) return "";

    // 平常收起來，點標題才展開清單（<details> 原生支援鍵盤操作）
    var html = '<details class="fold-section"><summary class="section-title">精煉加成（+1 ~ +' + REFINE_MAX + '）' +
      '<span class="fold-hint">點擊展開</span></summary>';
    html += '<div class="empty-note" style="padding:0 0 8px;">每一列是精煉到那一級時，這件裝備「總共」會多出來的數值（不是每級各加多少）。' +
      (hasDealt || hasTaken ? '增傷／減傷要精煉到 +4 才會開始給，後面幾級才再跳一階——這就是為什麼某幾個強化值特別划算。' : '') + '</div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>精煉</th>' +
      cols.map(function (c) { return '<th>' + c.label + '</th>'; }).join('') +
      (hasDealt ? '<th>增加傷害</th>' : '') + (hasTaken ? '<th>減少傷害</th>' : '') +
      '</tr></thead><tbody>';
    for (var lv = 1; lv <= REFINE_MAX; lv++) {
      var pct = refineDmgBonus(eq, lv), prev = refineDmgBonus(eq, lv - 1);
      // 增傷／減傷跳階的那幾級標出來，一眼看得到「精煉到這裡才會多給」
      var stepUp = pct.dealt !== prev.dealt || pct.taken !== prev.taken;
      html += '<tr' + (stepUp ? ' class="refine-step"' : '') + '>' +
        '<td>+' + lv + (stepUp ? ' <span class="group-tag">跳階</span>' : '') + '</td>' +
        cols.map(function (c) {
          return '<td><span class="rate">+' + Math.floor(gain[c.key] * REFINE_MULT[lv]) + '</span></td>';
        }).join('') +
        (hasDealt ? '<td>' + (pct.dealt ? '<span class="rate">+' + pct.dealt + '%</span>' : '<span class="rate low">－</span>') + '</td>' : '') +
        (hasTaken ? '<td>' + (pct.taken ? '<span class="rate">+' + pct.taken + '%</span>' : '<span class="rate low">－</span>') + '</td>' : '') +
        '</tr>';
    }
    html += '</tbody></table></div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' +
      '這些是精煉本身給的，要再加上上面那塊的基礎能力才是實際數值。' +
      (hasDealt && (eq.slot === "weapon" || eq.slot === "shield")
        ? '武器和盾的增加傷害每一級都會漲，其他部位只在 +4／+7／+10 漲。' : '') + '</div>';
    html += '</details>';
    return html;
  }

  // ---------- 防爆道具（艾彼雷歐系列，名品館賣）----------
  // 資料抄自遊戲 refine.json（2026-09-22 版）的 steps（失敗類型）與 guards，判斷規則照遊戲 bundle 的 yd()／xd()／Cd()：
  //   step n ＝ 從 +n 衝 +n+1；failKind 0＝只損失材料、1＝掉階、2＝碎掉、3＝一般裝備掉階／G 裝碎掉
  //   guard.when "destroy"＝這一階失敗會碎掉、而且目前精煉 ≥ toLevel 時才能用；"last-drop"＝這一階失敗掉階、下一階起會碎掉時才能用；
  //             "loss"（10-27 新增）＝目前精煉 ≥ fromLevel、這一階失敗會掉階或碎掉時就能用（bundle zf()）
  //   guard.target "special"＝只給特殊道具（合成出來的變異裝備及其 G 版）用，"plain"＝只給其他裝備用
  //   失敗時先擲 keepPct%：中了就退回 +toLevel（"same"＝留在原本的精煉值），沒中就照這一階原本的失敗（碎掉或掉階）
  //   noStones＝不能跟鎔解石一起用
  // 10-27 起 guards 由 update_data.py 從 refine.json 帶進 SMITH.guards，舊資料檔沒有時用下面這三筆
  var REFINE_FAIL_KIND = [0, 0, 0, 0, 0, 0, 1, 3, 2, 2, 2, 2]; // index ＝ step 0～11
  var REFINE_GUARDS = ((window.SMITH || {}).guards) || [
    { id: 8028, when: "last-drop", target: "plain", keepPct: 100, toLevel: 5, noStones: true },
    { id: 8027, when: "destroy", target: "plain", keepPct: 70, toLevel: 7, noStones: false },
    { id: 12362, when: "destroy", target: "special", keepPct: 80, toLevel: 6, noStones: false }
  ];
  function refineFailKind(step, gGear) {
    var k = REFINE_FAIL_KIND[step];
    return k === 2 ? "destroy" : k === 3 ? (gGear ? "destroy" : "drop") : k === 0 ? "none" : "drop";
  }
  function guardUsableAt(g, step, gGear, special) {
    if ((g.target === "special") !== special || REFINE_FAIL_KIND[step] === undefined) return false;
    var kind = refineFailKind(step, gGear);
    if (g.when === "destroy") return kind === "destroy" && (g.toLevel === "same" || step >= g.toLevel);
    if (g.when === "loss") return kind !== "none" && step >= (g.fromLevel || 0);
    return kind === "drop" && REFINE_FAIL_KIND[step + 1] !== undefined && refineFailKind(step + 1, gGear) === "destroy";
  }
  // 能用的「目標精煉值」範圍，例如 "+9 ~ +12"
  function guardRangeText(g, gGear, special) {
    var lv = [];
    for (var s = 0; s < REFINE_FAIL_KIND.length; s++) if (guardUsableAt(g, s, gGear, special)) lv.push(s + 1);
    if (!lv.length) return "";
    return lv.length === 1 ? "+" + lv[0] : "+" + lv[0] + " ~ +" + lv[lv.length - 1];
  }
  function refineGuardHtml(id) {
    var g = REFINE_GUARDS.find(function (x) { return String(x.id) === String(id); });
    if (!g) return "";
    var where = [];
    if (g.target === "special") {
      var sp = guardRangeText(g, true, true);
      if (sp) where.push('特殊道具（合成出來的變異裝備）衝 <b>' + sp + '</b>');
    } else {
      var n = guardRangeText(g, false, false), gz = guardRangeText(g, true, false);
      if (n) where.push('一般裝備（N 裝）衝 <b>' + n + '</b>');
      if (gz) where.push('G 化／變異裝備（G 裝）衝 <b>' + gz + '</b>');
    }
    var toText = g.toLevel === "same" ? '<b>留在原本的精煉值</b>' : '退回 <b>+' + g.toLevel + '</b>';
    var effect = g.when === "loss"
      ? '失敗時 <b>' + g.keepPct + '%</b> ' + toText + '，不碎、不掉階。'
      : g.keepPct >= 100
      ? '失敗時 <b>100%</b> ' + toText +
        (g.when === "destroy" ? '，裝備不會碎掉。' : '（沒用的話這一階失敗會掉更多階）。')
      : '失敗時 <b>' + g.keepPct + '%</b> 機率' + toText + '，其餘 ' + (100 - g.keepPct) + '% 照樣' +
        (g.when === "destroy" ? '<b>碎掉</b>' : '掉階') + '。';
    var from = MALL_INDEX.items[String(id)] ? '找村莊的「黑市商人」開名品館購買。'
      : (MARBLE && MARBLE.bonus && MARBLE.bonus.item === Number(id)) ? '哈比兔大富翁每擲滿 ' + fmtNum(MARBLE.bonus.every) + ' 顆氣球送 1 個。' : '';
    var html = '<div style="background:rgba(201,162,75,.12);border:1px solid var(--gold);border-radius:4px;padding:12px 14px;margin-bottom:18px;">' +
      '<div style="color:var(--gold-hi);font-weight:700;font-size:14px;margin-bottom:6px;">🛡️ 防爆道具（精煉失敗保護）</div>' +
      '<div style="font-size:13px;color:var(--text);line-height:1.75;">' +
      '<div>適用範圍：' + (where.length ? where.join('、') : '（目前沒有能用的精煉階段）') + '</div>' +
      '<div>防爆效果：' + effect + '</div>' +
      '<div>鎔解石：' + (g.noStones ? '<b>不能</b>一起使用' : '可以一起使用') + '</div>' +
      '<div style="color:var(--text-faint);font-size:12px;margin-top:4px;">用法：精煉時在「防爆」那欄勾選，一次消耗 1 個（成功或失敗都會用掉）。' + from + '</div>' +
      '</div></div>';
    return html;
  }

  // ---------- 只在特定 NPC／功能頁才有用的道具（精煉材料、鎔解石、鎔解燃料與催化劑、古代英雄碎片與兌換卷）----------
  // 資料抄自遊戲 refine.json／hero.json（2026-09-22 版），規則照遊戲 bundle：
  //   精煉 refineStack()：每一階固定吃一種寶石（steps[].material）；勾了任何鎔解石就多付 advancedCost 金幣，
  //     鎔解石只對「寶石相同」的那幾階有效（_d()），不同顏色可以一起勾、加成相加（vd()）
  //   鐵匠〔鎔解〕meltStack()：只有一轉是鐵匠才能用；+5 以上、而且精煉值 ≤ 4＋技能等級（iv()）的裝備才能熔；
  //     燃料看部位（nv()），數量＝max(1, 裝備等級÷10 取整)（rv()）；每放 1 種催化劑，每一個產出機率 +10%（sv()）
  //   鑄煉鎔解 smeltStack()：+3 以上裝備、付金幣，50% 機率拿到 1 顆鎔解石（gv()），裝備等級／精煉越高越容易出高級的
  //   古代英雄 exchangeHeroShards()／redeemHeroGear()：碎片 10 片換 5 張兌換卷；第 3 篇起 300 片換 1 個翅膀材料；
  //     兌換卷 1 張換 1 件「自己一轉職業」的古代英雄裝備，拿到就是 +8
  var REFINE_STEP_MATERIAL = [432, 432, 432, 433, 433, 433, 434, 434, 434, 3981, 3981, 3981]; // index ＝ step（從 +n 衝 +n+1）
  var REFINE_STONES = [
    { id: 3693, gem: 433, bonus: 5 }, { id: 3694, gem: 433, bonus: 20 },
    { id: 3695, gem: 434, bonus: 10 }, { id: 3696, gem: 434, bonus: 20 },
    { id: 6859, gem: 3981, bonus: 10 }
  ];
  var REFINE_ADV_COST = 10000;
  var MELT_FUELS = [
    { id: 5158, slots: "武器、盾" }, { id: 5157, slots: "頭、身體、腿、腳" }, { id: 5155, slots: "飾品等其他部位" }
  ];
  var MELT_CATALYSTS = [3643, 3644];
  var HERO_CHAPTERS = [
    { chapter: 1, shard: 20578, voucher: 20571, tier: 20, material: null },
    { chapter: 2, shard: 20579, voucher: 20572, tier: 40, material: null },
    { chapter: 3, shard: 20580, voucher: 20573, tier: 60, material: 20585 },
    { chapter: 4, shard: 20581, voucher: 20574, tier: 80, material: 20586 },
    { chapter: 5, shard: 20582, voucher: 20575, tier: 100, material: 20587 },
    { chapter: 6, shard: 20583, voucher: 20576, tier: 120, material: 20588 },
    { chapter: 7, shard: 20584, voucher: 20577, tier: 140, material: 20589 }
  ];
  var HERO_RULES = { shardsPerTrade: 10, vouchersPerTrade: 5, shardsPerMaterial: 300, gearRefine: 8 };

  // 某種寶石負責的精煉範圍，例如 432 → "+1 ~ +3"
  function refineMaterialRange(gemId) {
    var lv = [];
    REFINE_STEP_MATERIAL.forEach(function (m, step) { if (m === gemId) lv.push(step + 1); });
    if (!lv.length) return "";
    return lv.length === 1 ? "+" + lv[0] : "+" + lv[0] + " ~ +" + lv[lv.length - 1];
  }
  function npcUseBox(title, lines, foot) {
    return '<div style="background:rgba(201,162,75,.12);border:1px solid var(--gold);border-radius:4px;padding:12px 14px;margin-bottom:18px;">' +
      '<div style="color:var(--gold-hi);font-weight:700;font-size:14px;margin-bottom:6px;">' + title + '</div>' +
      '<div style="font-size:13px;color:var(--text);line-height:1.75;">' +
      lines.map(function (l) { return '<div>' + l + '</div>'; }).join('') +
      (foot ? '<div style="color:var(--text-faint);font-size:12px;margin-top:4px;">' + foot + '</div>' : '') +
      '</div></div>';
  }
  function npcItemUsesHtml(id) {
    id = Number(id);
    var html = "";

    // 精煉寶石
    var range = refineMaterialRange(id);
    if (range) {
      var stones = REFINE_STONES.filter(function (s) { return s.gem === id; });
      html += npcUseBox('🔨 精煉材料（打鐵舖・精煉）', [
        '裝備精煉衝 <b>' + range + '</b> 時，每精煉一次消耗 1 個。',
        stones.length ? '這幾階可以加的鎔解石：' + stones.map(function (s) { return itemChip(s.id) + '（成功率 +' + s.bonus + '%）'; }).join('、') : ''
      ].filter(Boolean), '鐵匠用〔鎔解〕熔掉 +5 以上的裝備也可能熔出寶石。戰寵裝備的精煉一樣吃這些寶石。');
    }

    // 鎔解石
    var stone = REFINE_STONES.find(function (s) { return s.id === id; });
    if (stone) {
      var others = REFINE_STONES.filter(function (s) { return s.gem === stone.gem && s.id !== stone.id; });
      html += npcUseBox('🔨 鎔解石（打鐵舖・精煉加成功率）', [
        '精煉衝 <b>' + refineMaterialRange(stone.gem) + '</b>（吃 ' + itemChip(stone.gem) + ' 的那幾階）時勾選，成功率 <b>+' + stone.bonus + '%</b>。',
        others.length ? '可以跟 ' + others.map(function (s) { return itemChip(s.id) + '（+' + s.bonus + '%）'; }).join('、') + ' 一起勾，加成相加。' : '',
        '只要勾了鎔解石，每次精煉多付 <b>' + fmtNum(REFINE_ADV_COST) + '</b> 金幣（進階合成費），勾幾顆都一樣。',
        '每次精煉每種鎔解石消耗 1 顆（成功或失敗都會用掉）。不能跟 ' + itemChip(8028) + ' 一起用。'
      ].filter(Boolean), '除了下面列的掉落／開箱，也可以到雪山礦村的「雷」（鑄煉鎔解）把 +3 以上的裝備拿去鑄煉，有 50% 機率得到 1 顆，裝備等級和精煉值越高越容易出高級的。');
    }

    // 鎔解燃料
    var fuel = MELT_FUELS.find(function (f) { return f.id === id; });
    if (fuel) {
      html += npcUseBox('🔥 鎔解燃料（鐵匠〔鎔解〕）', [
        '鐵匠用〔鎔解〕熔掉<b>' + fuel.slots + '</b>時的燃料。',
        '每熔一件消耗 <b>裝備等級 ÷ 10</b> 個（無條件捨去，最少 1 個），例如 Lv85 的裝備要 8 個。',
        '其他部位用的燃料：' + MELT_FUELS.filter(function (f) { return f.id !== id; }).map(function (f) { return itemChip(f.id) + '（' + f.slots + '）'; }).join('、') + '。'
      ], '只有一轉是鐵匠才能鎔解；要 +5 以上、而且精煉值不超過「4＋〔鎔解〕等級」的裝備才能熔。熔完裝備會消失，換成 ' +
        itemChip(432) + '、' + itemChip(433) + '、' + itemChip(434) + '（精煉越高越容易出高級寶石）。');
    }

    // 鎔解催化劑
    if (MELT_CATALYSTS.indexOf(id) !== -1) {
      html += npcUseBox('🔥 鎔解催化劑（鐵匠〔鎔解〕）', [
        '鐵匠用〔鎔解〕熔裝備時可以勾選，每一種產出的機率都 <b>+10%</b>。',
        '可以跟 ' + MELT_CATALYSTS.filter(function (c) { return c !== id; }).map(function (c) { return itemChip(c); }).join('、') + ' 一起放，兩種都放就是 +20%。',
        '每熔一件每種消耗 1 個。'
      ], '只有一轉是鐵匠才能鎔解。');
    }

    // 古代英雄碎片／兌換卷
    HERO_CHAPTERS.forEach(function (c) {
      if (c.shard === id) {
        html += npcUseBox('📜 古代英雄碎片（古代英雄 NPC）', [
          '<b>' + HERO_RULES.shardsPerTrade + '</b> 片換 <b>' + HERO_RULES.vouchersPerTrade + '</b> 張 ' + itemChip(c.voucher) + '。',
          c.material ? '<b>' + HERO_RULES.shardsPerMaterial + '</b> 片換 1 個 ' + itemChip(c.material) + '。' : ''
        ].filter(Boolean), '在村莊找古代英雄系列的 NPC（例如「古代英雄神話初學者」）兌換，一次可以換多組。');
      }
      if (c.voucher === id) {
        html += npcUseBox('📜 古代英雄裝備兌換卷（古代英雄 NPC）', [
          '1 張換 1 件 Lv' + c.tier + ' 的古代英雄裝備，拿到就是 <b>+' + HERO_RULES.gearRefine + '</b>。',
          '只能選<b>自己一轉職業</b>的那一套（每個職業 5 件可以挑）。',
          '由 ' + itemChip(c.shard) + ' ' + HERO_RULES.shardsPerTrade + ' 片換 ' + HERO_RULES.vouchersPerTrade + ' 張。'
        ], '在村莊找古代英雄系列的 NPC 兌換。');
      }
    });
    return html;
  }

  // ---------- G 化／變異合成（資料：希望/fusionIndex.js，規則照遊戲 fuseStack／fusionView／mg／cg）----------
  var FUSION = window.FUSION || null;
  var FUSION_KIND_ORDER = ["g", "hit", "crit", "speed"];
  var FUSION_KIND_LABEL = { g: "G 化", hit: "命中型", crit: "必殺型", speed: "攻速型" }; // 跟遊戲按鈕上的字一樣
  var FUSION_REFINE_MULT = { 5: 1, 6: 1.1, 7: 1.2, 8: 1.5, 9: 2, 10: 2.5, 11: 3, 12: 3.5 }; // 輔G裝備的精煉倍率（遊戲 og）
  var FUSION_TIER_MULT = { g: 2, dg: 4, xg: 6 };                                              // 輔G裝備的階級倍率（遊戲 ig）
  var FUSION_TIER_LABEL = { n: "N 裝", g: "G 裝", dg: "DG 裝", xg: "XG 裝", variant: "變異型（命中／必殺／攻速）" };
  // 1 PT 換多少 %：裝備等級越高越少（遊戲 pg = 100 / (43.3 + 0.3806 × 等級)）
  function fusionPtFactor(lv) { return 100 / (43.3 + 0.3806 * Math.max(0, lv || 0)); }
  // 成功率（遊戲 mg）：min(上限, (書的基礎% + PT × 換算) × (1 + 技能加成%))
  function fusionRate(base, bonusPct, pt, lv) {
    var cap = (FUSION && FUSION.cap) || 90;
    return Math.min(cap, (base + Math.max(0, pt) * fusionPtFactor(lv)) * (1 + Math.max(0, bonusPct) / 100));
  }
  // 10-23 改版起每件裝備自己有輔G基礎值（FUSION.aux，遊戲 ym()／dm()）：+5 以上才有，× 精煉倍率，無條件捨去到 0.5
  var FUSION_AUX = (FUSION && FUSION.aux) || null;
  // 2026-11 改版（FUSION.rateMult 有值）：輔G值、成功率整套換公式，戰寵裝備也能 G 化／當輔G
  var FUSION_V2 = !!(FUSION && FUSION.rateMult);
  var FUSION_GCLASS_MULT = { 0: 1, 1: 2, 2: 4 };                       // 遊戲 Wm
  var FUSION_REFINE_ADD = { 5: 0, 6: 0.2, 7: 0.4, 8: 1, 9: 2, 10: 3, 11: 4, 12: 5 }; // 遊戲 Km（+6、+7 要無條件捨去）
  var FUSION_BPET = {};
  ((FUSION && FUSION.bpetGear) || []).forEach(function (gid) { FUSION_BPET[gid] = true; });
  var FUSION_SPECIAL = {};
  ((FUSION && FUSION.special) || []).forEach(function (sid) { FUSION_SPECIAL[sid] = true; });
  function fusionGClass(id) {
    var g = FUSION && FUSION.gClass && FUSION.gClass[id];
    return g == null ? 1 : g;
  }
  // 裝備當輔G的 PT（新版遊戲 cg()／Jm()）：(aux × 等級類別倍率 + 精煉加成) ÷ 2；舊版：aux × 精煉倍率，捨去到 0.5
  function fusionAuxPt(base, refine, gClass) {
    if (refine < 5 || refine > 12 || !(base > 0)) return 0;
    if (FUSION_V2) {
      var add = FUSION_REFINE_ADD[refine];
      var bonus = add < 1 ? Math.trunc(base * add) : base * add;
      return (base * FUSION_GCLASS_MULT[gClass == null ? 1 : gClass] + bonus) / 2;
    }
    var r = FUSION_REFINE_MULT[refine];
    return Math.floor(base * r * 2) / 2;
  }
  // 被 G 化那件「每 +100% 成功率要幾 PT」（遊戲 ug()／rh()）；Infinity＝這個精煉不能放輔G
  function fusionNeedPt(id, refine) {
    var need = (FUSION && FUSION.auxNeed && FUSION.auxNeed[id]) || 0;
    var gc = fusionGClass(id);
    var over = refine - 7;
    var a = need + (over >= 1 ? 5 + (over - 1) * (gc === 2 ? 10 : 15) : 0);
    return a > 0 ? 5000 / a : Infinity;
  }
  // 裝備頁：這件拿去當別人的輔G值多少 PT
  function fusionAuxRowHtml(id) {
    var base = FUSION_AUX && FUSION_AUX[id];
    if (!base) return '';
    var gc = fusionGClass(id);
    return '<div class="empty-note" style="padding:6px 0 0;">🧩 當 G 化／變異合成的輔 G：' + [5, 6, 7, 8, 9, 10, 11, 12].map(function (r) {
      return '+' + r + ' <b>' + fusionAuxPt(base, r, gc) + '</b>';
    }).join('・') + ' PT（+4 以下不能放' + (FUSION_V2 ? '；輔G值 ' + base + '、等級類別 ' + gc : '') + '）</div>';
  }
  // 輔G裝備的 PT（舊版遊戲 cg，10-18 以前）：+5 以上才有，看裝備等級、階級、精煉；最後無條件捨去到 0.5
  function fusionGearPt(tier, lv, refine) {
    var r = FUSION_REFINE_MULT[refine];
    if (r === undefined || refine < 5 || !(lv > 0)) return 0;
    var i = Math.sqrt(lv);
    var base = tier === "n" ? Math.floor(i)
      : tier === "variant" ? Math.floor(i) + 2
      : Math.floor(i * FUSION_TIER_MULT[tier] * 2) / 2;
    return Math.floor(base * r * 2) / 2;
  }
  function fusionSlotGroup(slot) {
    if (slot === "weapon") return "weapon";
    if (["head", "body", "legs", "feet", "shield"].indexOf(slot) !== -1) return "armor";
    return "accessory";
  }
  // 遊戲 wv：同種類、equipLvCap >= 裝備等級的書都能用；排序是成功率高的在前，同成功率卷數小的在前
  // 新版另外看書的 accepts（一般／特殊裝備／戰寵裝備）跟 excludes（遊戲 Sh()）
  function fusionAccepts(id) { return FUSION_BPET[id] ? "battlePet" : FUSION_SPECIAL[id] ? "special" : "equip"; }
  function fusionBooksFor(kind, minLv, id) {
    var acc = id == null ? null : fusionAccepts(Number(id));
    return ((FUSION && FUSION.books) || []).filter(function (b) {
      return b.kind === kind && b.equipLvCap >= minLv &&
        (acc == null || (b.accepts || "equip") === acc) && !(b.excludes && b.excludes.indexOf(Number(id)) !== -1);
    }).sort(function (a, b) { return b.rate - a.rate || (a.vol == null ? 99 : a.vol) - (b.vol == null ? 99 : b.vol) || a.item - b.item; });
  }
  var fusionSourceIndex = null; // 目標裝備 id → [{from, kind}]，第一次用到才建
  function fusionSourcesOf(id) {
    if (!FUSION) return [];
    if (!fusionSourceIndex) {
      fusionSourceIndex = {};
      Object.keys(FUSION.targets).forEach(function (from) {
        var t = FUSION.targets[from];
        FUSION_KIND_ORDER.forEach(function (k) {
          if (t[k] != null) (fusionSourceIndex[t[k]] = fusionSourceIndex[t[k]] || []).push({ from: from, kind: k });
        });
      });
    }
    return fusionSourceIndex[id] || [];
  }
  // 資料裡同一種材料有時會拆成好幾筆（例如鑽石 ×1、鑽石 ×1），遊戲扣的是加總，顯示時合併
  function fusionMergedMats(mats) {
    var order = [], sum = {};
    (mats || []).forEach(function (m) {
      if (!(m[0] in sum)) { order.push(m[0]); sum[m[0]] = 0; }
      sum[m[0]] += m[1];
    });
    return order.map(function (id) { return [id, sum[id]]; });
  }
  function fusionBonusSkill(kind) { return kind === "g" ? FUSION.growSkill : FUSION.variantSkill; }

  function fusionSectionHtml(id, eq) {
    if (!FUSION) return "";
    var t = FUSION.targets[id] || {};
    var kinds = FUSION_KIND_ORDER.filter(function (k) { return t[k] != null; });
    var sources = fusionSourcesOf(id);
    if (!kinds.length && !sources.length && !t.noFuse) return "";

    var html = '<details class="fold-section"><summary class="section-title">G 化／變異合成' +
      '<span class="fold-hint">點擊展開</span></summary>';
    if (sources.length) {
      html += '<div class="empty-note" style="padding:0 0 10px;">這件可以由 ' + sources.map(function (s) {
        return itemChip(s.from, null, '<span class="group-tag">' + FUSION_KIND_LABEL[s.kind] + '</span>');
      }).join(' ') + ' 合成出來。</div>';
    }
    if (t.noFuse) {
      html += '<div class="empty-note" style="padding:0 0 10px;">⚠️ 這件裝備不能 G 化（遊戲裡會顯示「這件不能 G 化」）。</div>';
    }
    if (kinds.length && !t.noFuse) {
      var skill = FUSION.slotSkill && FUSION.slotSkill[fusionSlotGroup(eq.slot)];
      if (FUSION_V2) {
        html += '<div class="empty-note" style="padding:0 0 10px;line-height:1.8;">' +
          (FUSION_BPET[id] ? '戰寵裝備要<b>穿在出戰中的戰寵身上</b>，在戰寵頁的裝備欄 G 化。' : '') +
          '兩種做法：①自己（或隊上）的<b>鐵匠</b>做，要學〔' + escapeHtml(skill ? skill.name : "合成") + '〕，有技能成功率加成；' +
          '②到村莊找「<b>鐵匠組合長施密特</b>」代工，不用是鐵匠、不看技能和力量，但<b>費用 ×' + FUSION.npcFeeMult + '</b>、沒有技能加成。' +
          '失敗的話<b>整件裝備消失</b>；成功會變成目標裝備，但精煉值歸零。' +
          '可以放「輔 G」（指定的寶石材料，或 +5 以上的非配件裝備' + (FUSION.bpetGear ? '、戰寵的頭／身體／武器裝備' : '') + '）提高成功率，' +
          '這件精煉越高、輔 G 越有效；成功率最高 ' + FUSION.cap + '%，下面有試算。</div>';
      } else {
        html += '<div class="empty-note" style="padding:0 0 10px;line-height:1.8;">在村莊鐵匠組合長的「G 化」分頁製作，<b>只有鐵匠職業</b>做得了，' +
          '要先學〔' + escapeHtml(skill ? skill.name : "合成") + '〕。失敗的話<b>整件裝備消失</b>；成功會變成目標裝備，但精煉值歸零。' +
          '成功率最高 ' + FUSION.cap + '%，可以放「輔 G」（' + (FUSION_AUX ? '水晶、鑽石、各色寶石、鎔解石這類指定材料' : '精煉材料') +
          '，或 +5 以上的非配件裝備）往上加，下面有試算。</div>';
      }
      // 類型分頁（G 化／命中型／必殺型／攻速型）：一次只顯示一種的書單，下面試算的「種類」也會跟著切
      if (kinds.length > 1) {
        html += '<div class="fusion-kind-tabs" data-fusion-tabs="' + id + '">' + kinds.map(function (k, i) {
          return '<button type="button" class="hint-chip' + (i === 0 ? ' active' : '') + '" data-fusion-tab="' + k + '">' + FUSION_KIND_LABEL[k] + '</button>';
        }).join('') + '</div>';
      }
      kinds.forEach(function (k, idx) {
        var books = fusionBooksFor(k, eq.minLv, id);
        html += '<div class="equip-box" data-fusion-kind="' + k + '"' + (idx === 0 ? '' : ' style="display:none;"') + '>' +
          '<div class="row1"><span><span class="slot">' + FUSION_KIND_LABEL[k] + '</span>　成品：' + itemChip(t[k]) + '</span>' +
          '<span class="badge">' + books.length + ' 本書可用</span></div>';
        if (!books.length) {
          html += '<div class="empty-note">沒有等級上限夠的融合書。</div></div>';
          return;
        }
        html += '<div style="overflow-x:auto;"><table class="dtable fusion-books"><thead><tr>' +
          '<th>融合書</th><th>基礎成功率</th><th>需精煉</th><th>輔G格</th><th>費用</th></tr></thead><tbody>';
        books.forEach(function (b) {
          var req = ['角色 Lv' + b.charLv, '力量 ' + b.strMin, '〔' + (skill ? skill.name : '合成') + '〕Lv' + b.skillLv];
          // 遊戲資料裡有幾本（例如 G 篇第 18～20 卷）沒有材料、費用也是 0，看起來是作者還沒填完
          var unfinished = !b.gold && !(b.mats || []).length;
          html += '<tr class="fusion-book-row">' +
            '<td>' + itemChip(b.item) + (unfinished ? ' <span class="group-tag" title="遊戲資料裡這本沒有材料、費用也是 0，可能還沒開放">資料未填</span>' : '') + '</td>' +
            '<td><span class="rate">' + b.rate + '%</span></td>' +
            '<td>+' + b.refine + '</td>' +
            '<td>' + b.auxSlots + '</td>' +
            '<td>' + (b.gold ? bigNumHtml(b.gold) + (FUSION_V2 ? '<br><span class="fusion-req" title="找鐵匠組合長施密特代工">施密特 ' + bigNumHtml(Math.ceil(b.gold * FUSION.npcFeeMult)) + '</span>' : '') : '免費') + '</td>' +
            '</tr>' +
            '<tr class="fusion-mats-row"><td colspan="5">' +
            '<span class="fusion-req">需求：' + escapeHtml(req.join('・')) + '</span>' +
            '<span class="fusion-req">材料：</span>' + ((b.mats || []).length
              ? fusionMergedMats(b.mats).map(function (m) { return itemChip(m[0], m[1]); }).join(' ')
              : '<span class="fusion-req">（無）</span>') +
            '</td></tr>';
        });
        html += '</tbody></table></div></div>';
      });
      html += fusionSimHtml(id, eq, kinds);
    }
    html += '</details>';
    return html;
  }

  // 成功率試算：選書、技能等級、輔G，即時算出成功率（跟遊戲 G 化頁顯示的數字同一套公式）
  function fusionSimHtml(id, eq, kinds) {
    var html = '<div class="equip-box fusion-sim" data-fusion-sim="' + id + '" data-lv="' + eq.minLv + '">' +
      '<div class="row1"><span class="slot">🧮 成功率試算</span>' +
      (FUSION_V2 ? '<span class="badge" data-f="need-badge"></span></div>'
        : '<span class="badge">這件 Lv' + eq.minLv + '：每 1 PT ≈ +' + fusionPtFactor(eq.minLv).toFixed(2) + '%</span></div>') +
      '<div class="fusion-sim-grid">' +
      '<label>種類<select data-f="kind">' + kinds.map(function (k) { return '<option value="' + k + '">' + FUSION_KIND_LABEL[k] + '</option>'; }).join('') + '</select></label>' +
      '<label>融合書<select data-f="book"></select></label>' +
      (FUSION_V2 ? '<label>這件目前精煉<select data-f="refine"></select></label>' +
        '<label>誰來做<select data-f="via"><option value="smith">鐵匠（有技能加成）</option><option value="npc">施密特代工（費用 ×' + FUSION.npcFeeMult + '）</option></select></label>' : '') +
      '<label><span data-f="skill-name"></span><select data-f="skill"></select></label>' +
      '</div>' +
      '<div data-f="aux" style="margin-top:10px;"></div>' +
      '<div data-f="result" class="fusion-sim-result"></div>' +
      '</div>';
    return html;
  }

  function wireFusionSim(root) {
    if (!FUSION || !root) return;
    root.querySelectorAll("[data-fusion-sim]").forEach(function (box) {
      var lv = Number(box.getAttribute("data-lv")) || 0;
      var selfId = box.getAttribute("data-fusion-sim");
      var $kind = box.querySelector('[data-f="kind"]');
      var $book = box.querySelector('[data-f="book"]');
      var $refine = box.querySelector('[data-f="refine"]');
      var $via = box.querySelector('[data-f="via"]');
      var $needBadge = box.querySelector('[data-f="need-badge"]');
      var $skill = box.querySelector('[data-f="skill"]');
      var $skillName = box.querySelector('[data-f="skill-name"]');
      var $aux = box.querySelector('[data-f="aux"]');
      var $result = box.querySelector('[data-f="result"]');
      var gemOptions = FUSION.gems.map(function (g) {
        var it = ITEMS[g.id];
        return '<option value="gem:' + g.id + '">' + escapeHtml(it ? it.name : ('#' + g.id)) + '（' + (Math.round(g.pt * 100) / 100) + ' PT）</option>';
      }).join('');
      var auxState = []; // 每一格：{type:"", "gem", "gear", gemId, tier, lv, refine}

      function currentBook() {
        var books = fusionBooksFor($kind.value, lv, selfId);
        return books.find(function (b) { return String(b.item) === $book.value; }) || books[0];
      }
      // 精煉選單：書要求的精煉 ～ +12（精煉越高，同樣的輔G加越多）
      function fillRefine() {
        if (!$refine) return;
        var book = currentBook();
        var min = book ? book.refine : 0;
        var prev = Number($refine.value) || min;
        var html = '';
        for (var r = min; r <= 12; r++) html += '<option value="' + r + '">+' + r + '</option>';
        $refine.innerHTML = html;
        $refine.value = String(Math.max(min, Math.min(12, prev)));
      }
      function curNeedPt() { return $refine ? fusionNeedPt(selfId, Number($refine.value) || 0) : Infinity; }
      function fillBooks() {
        var books = fusionBooksFor($kind.value, lv, selfId);
        $book.innerHTML = books.map(function (b) {
          var it = ITEMS[b.item];
          return '<option value="' + b.item + '">' + escapeHtml(it ? it.name : ('#' + b.item)) + '（基礎 ' + b.rate + '%・' + b.auxSlots + ' 格）</option>';
        }).join('');
        var sk = fusionBonusSkill($kind.value);
        $skillName.textContent = '〔' + sk.name + '〕等級';
        var prev = Number($skill.value) || 0;
        $skill.innerHTML = '<option value="0">沒學（+0%）</option>' + sk.levels.map(function (v, i) {
          return '<option value="' + (i + 1) + '">Lv' + (i + 1) + '（+' + v + '%）</option>';
        }).join('');
        $skill.value = String(Math.min(prev, sk.levels.length));
      }
      function renderAux() {
        var book = currentBook();
        fillRefine();
        var noAux = FUSION_V2 && !isFinite(curNeedPt());
        var slots = book && !noAux ? book.auxSlots : 0;
        auxState.length = Math.min(auxState.length, slots);
        while (auxState.length < slots) auxState.push({ type: "" });
        $aux.innerHTML = '<div style="font-size:12.5px;color:var(--text-dim);margin-bottom:6px;">' +
          (noAux ? '這件在這個精煉值不能放輔 G（遊戲資料裡它的輔G門檻是 0），精煉到 +8 以上才能放。'
            : '輔 G（這本書有 ' + slots + ' 格；配件不能當輔 G，裝備要 +5 以上' + (FUSION_V2 ? '；裝備的輔G值看它物品頁「當輔 G」那一行，等級類別也寫在那' : '') + '）') + '</div>' +
          auxState.map(function (a, i) {
            var html = '<div class="fusion-aux-row" data-slot="' + i + '"><span class="fusion-aux-no">' + (i + 1) + '</span>' +
              '<select data-a="pick"><option value="">（空）</option>' + gemOptions + '<option value="gear">裝備（自己填）</option></select>';
            if (a.type === "gear" && FUSION_AUX) {
              html += '<label class="fusion-aux-lv" title="每件裝備的物品頁都有寫它當輔G的基礎值">輔G值<input type="number" data-a="base" min="0" step="0.5" value="' + (a.base || 0) + '"></label>' +
                (FUSION_V2 ? '<select data-a="gClass" title="裝備的等級類別（物品頁有寫），輔G值 ×1／×2／×4">' + [0, 1, 2].map(function (g) {
                  return '<option value="' + g + '"' + ((a.gClass == null ? 1 : a.gClass) === g ? ' selected' : '') + '>類別 ' + g + '（×' + FUSION_GCLASS_MULT[g] + '）</option>';
                }).join('') + '</select>' : '') +
                '<select data-a="refine">' + [5, 6, 7, 8, 9, 10, 11, 12].map(function (r) {
                  return '<option value="' + r + '"' + ((a.refine || 5) === r ? ' selected' : '') + '>+' + r + '</option>';
                }).join('') + '</select>';
            } else if (a.type === "gear") {
              html += '<select data-a="tier">' + Object.keys(FUSION_TIER_LABEL).map(function (k) {
                return '<option value="' + k + '"' + (a.tier === k ? ' selected' : '') + '>' + FUSION_TIER_LABEL[k] + '</option>';
              }).join('') + '</select>' +
                '<label class="fusion-aux-lv">Lv<input type="number" data-a="lv" min="1" max="300" value="' + (a.lv || lv || 1) + '"></label>' +
                '<select data-a="refine">' + [5, 6, 7, 8, 9, 10, 11, 12].map(function (r) {
                  return '<option value="' + r + '"' + ((a.refine || 5) === r ? ' selected' : '') + '>+' + r + '</option>';
                }).join('') + '</select>';
            }
            html += '<span class="fusion-aux-pt" data-a="pt"></span></div>';
            return html;
          }).join('');
        auxState.forEach(function (a, i) {
          var row = $aux.querySelector('[data-slot="' + i + '"]');
          var pick = row.querySelector('[data-a="pick"]');
          pick.value = a.type === "gem" ? "gem:" + a.gemId : a.type === "gear" ? "gear" : "";
          pick.addEventListener("change", function () {
            if (pick.value === "gear") {
              a.type = "gear"; a.tier = a.tier || "n"; a.lv = a.lv || lv || 1; a.refine = a.refine || 7;
              if (a.base == null) {
                a.base = (FUSION_AUX && FUSION_AUX[selfId]) || 10; // 預設拿這件自己的值
                a.gClass = fusionGClass(selfId);
              }
            }
            else if (pick.value) { a.type = "gem"; a.gemId = Number(pick.value.slice(4)); }
            else a.type = "";
            renderAux();
          });
          ["tier", "lv", "base", "refine", "gClass"].forEach(function (f) {
            var el = row.querySelector('[data-a="' + f + '"]');
            if (!el) return;
            el.addEventListener(f === "lv" || f === "base" ? "input" : "change", function () {
              a[f] = f === "tier" ? el.value : Number(el.value) || 0;
              compute();
            });
          });
        });
        compute();
      }
      function auxPt(a) {
        if (a.type === "gem") {
          var g = FUSION.gems.find(function (x) { return x.id === a.gemId; });
          return g ? g.pt : 0;
        }
        if (a.type === "gear") return FUSION_AUX ? fusionAuxPt(a.base, a.refine, a.gClass) : fusionGearPt(a.tier, a.lv, a.refine);
        return 0;
      }
      function compute() {
        var book = currentBook();
        if (!book) { $result.textContent = "沒有可用的融合書"; return; }
        var sk = fusionBonusSkill($kind.value);
        var skLv = Number($skill.value) || 0;
        var bonus = skLv > 0 ? (sk.levels[skLv - 1] || 0) : 0;
        if (FUSION_V2) return computeV2(book, $via && $via.value === "npc" ? 0 : bonus);
        var pt = 0;
        auxState.forEach(function (a, i) {
          var p = auxPt(a);
          pt += p;
          var el = $aux.querySelector('[data-slot="' + i + '"] [data-a="pt"]');
          if (el) el.textContent = a.type ? (Math.round(p * 100) / 100) + ' PT' : '';
        });
        var rate = fusionRate(book.rate, bonus, pt, lv);
        var raw = (book.rate + pt * fusionPtFactor(lv)) * (1 + bonus / 100);
        var capped = raw > FUSION.cap;
        // 還差多少 PT 才到上限（給玩家參考要再塞多少輔G）
        var needPt = Math.max(0, (FUSION.cap / (1 + bonus / 100) - book.rate) / fusionPtFactor(lv) - pt);
        $result.innerHTML = '成功率 <b class="fusion-rate">' + (Math.round(rate * 10) / 10) + '%</b>' +
          '<span class="fusion-formula">＝（基礎 ' + book.rate + '% ＋ 輔G ' + (Math.round(pt * 100) / 100) + ' PT × ' + fusionPtFactor(lv).toFixed(3) + '%）' +
          (bonus ? ' × (1 ＋ ' + bonus + '%)' : '') + (capped ? '，超過上限以 ' + FUSION.cap + '% 計' : '') + '</span>' +
          (!capped && needPt > 0 ? '<span class="fusion-formula">要到 ' + FUSION.cap + '% 還差約 ' + (Math.ceil(needPt * 10) / 10) + ' PT</span>' : '');
      }
      // 新版（遊戲 Ah()）：min(90, (基礎% ＋ PT × 100 ÷ 需求PT) × (1 ＋ 技能%) × 0.9)
      function computeV2(book, bonus) {
        var needPt = curNeedPt();
        var pt = 0;
        auxState.forEach(function (a, i) {
          var p = auxPt(a);
          pt += p;
          var el = $aux.querySelector('[data-slot="' + i + '"] [data-a="pt"]');
          if (el) el.textContent = a.type ? (Math.round(p * 100) / 100) + ' PT' : '';
        });
        if ($needBadge) $needBadge.textContent = isFinite(needPt) ? '這個精煉：每 ' + (Math.round(needPt * 100) / 100) + ' PT ＝ 基礎 +100%' : '這個精煉不能放輔 G';
        if ($skill) $skill.disabled = !!($via && $via.value === "npc");
        var mult = FUSION.rateMult, cap = FUSION.cap;
        var perPt = isFinite(needPt) ? 100 / needPt : 0;
        var raw = (book.rate + pt * perPt) * (1 + bonus / 100) * mult;
        var rate = Math.min(cap, raw);
        var morePt = perPt > 0 ? Math.max(0, (cap / mult / (1 + bonus / 100) - book.rate) / perPt - pt) : 0;
        var fee = $via && $via.value === "npc" ? Math.ceil(book.gold * FUSION.npcFeeMult) : book.gold;
        $result.innerHTML = '成功率 <b class="fusion-rate">' + (Math.round(rate * 10) / 10) + '%</b>' +
          '<span class="fusion-formula">＝（基礎 ' + book.rate + '%' + (perPt ? ' ＋ 輔G ' + (Math.round(pt * 100) / 100) + ' PT × ' + perPt.toFixed(3) + '%' : '') + '）' +
          (bonus ? ' × (1 ＋ ' + bonus + '%)' : '') + ' × ' + mult + (raw > cap ? '，超過上限以 ' + cap + '% 計' : '') + '</span>' +
          (raw <= cap && morePt > 0 ? '<span class="fusion-formula">要到 ' + cap + '% 還差約 ' + (Math.ceil(morePt * 10) / 10) + ' PT</span>' : '') +
          '<span class="fusion-formula">費用 ' + fmtNum(fee) + '</span>';
      }
      if ($refine) $refine.addEventListener("change", renderAux);
      if ($via) $via.addEventListener("change", compute);
      // 上面的類型分頁跟試算的「種類」互相同步
      var section = box.closest("details") || root;
      function showKind(k) {
        section.querySelectorAll("[data-fusion-kind]").forEach(function (el) {
          el.style.display = el.getAttribute("data-fusion-kind") === k ? "" : "none";
        });
        section.querySelectorAll("[data-fusion-tab]").forEach(function (b) {
          b.classList.toggle("active", b.getAttribute("data-fusion-tab") === k);
        });
      }
      section.querySelectorAll("[data-fusion-tab]").forEach(function (b) {
        b.addEventListener("click", function () {
          var k = b.getAttribute("data-fusion-tab");
          showKind(k);
          if ($kind.value !== k) { $kind.value = k; fillBooks(); renderAux(); }
        });
      });
      $kind.addEventListener("change", function () { showKind($kind.value); fillBooks(); renderAux(); });
      $book.addEventListener("change", renderAux);
      $skill.addEventListener("change", compute);
      fillBooks();
      renderAux();
    });
  }

  function windSlotNames() {
    return WIND_SLOTS.map(function (s) { return EQUIP_SLOTS[s] || SLOT_LABEL_FALLBACK[s] || s; }).join("、");
  }

  function showItem(id) {
    id = String(id);
    var item = ITEMS[id];
    if (!item) return;
    if (!peekMode) {
      markActive("item", id);
      currentDetail = { type: "item", id: id };
    }

    var drops = (DROP_INDEX[id] || []).slice().sort(function (a, b) { return b.r - a.r; });

    var html = backButtonHtml();
    html += '<div class="detail-head" data-detail-of="item:' + id + '"><div>' +
      '<div class="detail-title">' + itemIconHtml(id, 64) + escapeHtml(item.name) + '</div>' +
      '<div class="detail-sub">物品編號 #' + id + '</div>' +
      (ITEM_DESC[id] ? '<div class="detail-sub" style="margin-top:6px;font-style:italic;white-space:pre-line;">' + escapeHtml(ITEM_DESC[id]) + '</div>' : '') +
      '</div></div>';

    html += '<div class="price-row">' +
      '<span>販售價 <b>' + fmtNum(item.sell) + '</b></span>' +
      '<span>購買價 <b>' + fmtNum(item.buy) + '</b></span>' +
      (MARKET.buy[id] != null ? '<span>大盤商收購 <b>' + fmtNum(MARKET.buy[id]) + '</b></span>' : '') +
      '</div>';

    html += refineGuardHtml(id);
    html += potionNoteHtml(id);
    html += smithItemNoteHtml(id);
    html += npcItemUsesHtml(id);

    var questUses = ITEM_QUEST_USES[id] || [];
    var petEvolveUses = [];
    (ITEM_PET_EVOLVE_USES[id] || []).forEach(function (u) {
      if (!petEvolveUses.some(function (x) { return x.petId === u.petId; })) petEvolveUses.push(u);
    });
    var killSourceText = itemKillSourceText(id);
    // 其他「賣掉／丟掉會後悔」的用途：書信本身、交書信要附的材料、藍圖任務要交出或精煉的道具、寶箱鑰匙。
    // 這幾種原本沒有標示，但一樣是拿去換獎勵、開箱用的，丟了就要重新收集。
    var letterSubmit = LETTER_SOURCE[id] || [];
    var letterMatUses = itemLetterMaterialUses(id);
    var missionItemUses = buildQuestReferences(id).missions.filter(function (r) {
      return r.role === "cost" || r.role === "gives" || r.role === "token";
    });
    if (MISSIONS_REFINE_ITEMS[id]) missionItemUses = missionItemUses.concat(MISSIONS_REFINE_ITEMS[id]);
    var keyForBoxes = BOX_KEY_TO_BOXES[id] || [];
    var special = questUses.length || petEvolveUses.length || letterSubmit.length || letterMatUses.length ||
      missionItemUses.length || keyForBoxes.length;
    if (special || killSourceText) {
      html += '<div style="background:rgba(201,162,75,.12);border:1px solid var(--gold);border-radius:4px;padding:12px 14px;margin-bottom:18px;">';
      // 特殊用途道具：標題可以點開／收合下面的用途說明（預設收合），標題會放大再縮回一次提醒使用者
      if (special) {
        html += '<details class="special-use">' +
          '<summary><span class="special-use-title">⚠️ 這是特殊用途道具，不要隨便賣掉／丟掉</span><span class="special-use-hint"></span></summary>' +
          '<div class="special-use-body">';
      }
      // killSourceText 對書信已經會寫出「打倒誰掉落、交給誰、換到什麼」，重複寫一次只是多佔一行
      if (letterSubmit.length && !killSourceText) {
        var lr = letterSubmit[0];
        html += '<div style="font-size:13px;color:var(--text);margin-bottom:4px;">書信任務道具，交給 <b>' + escapeHtml(lr.npcName || "NPC") + '</b>' +
          (lr.places && lr.places.length ? '（' + escapeHtml(lr.places.join("／")) + '）' : '') +
          '：每封給' + (lr.fame ? ' 名聲+' + fmtNum(lr.fame) : '') + (lr.gold ? ' ' + fmtNum(lr.gold) + '金' : '') +
          (lr.itemId ? '，要一起交 ' + itemChip(lr.itemId, lr.count) : '') + '</div>';
      }
      if (letterMatUses.length) {
        html += '<div style="font-size:13px;color:var(--text);margin-bottom:4px;">交書信時要一起交出的材料，用於：' +
          letterMatUses.map(function (u) {
            return '<span class="name-link" data-goto-item="' + u.letterId + '">' + escapeHtml(u.letterName) + '</span> ×' + u.count;
          }).join('、') + '</div>';
      }
      if (missionItemUses.length) {
        html += '<div style="font-size:13px;color:var(--text);margin-bottom:4px;">藍圖任務道具，用於：' +
          missionItemUses.map(function (r) {
            var label = 'Lv' + r.m.unlockLevel + ' ' + (MISSION_ROLE_LABEL[r.role] || "");
            return '<span class="name-link" data-mission-detail="' + r.id + '">' + escapeHtml(label) + '</span>';
          }).join('、') + '</div>';
      }
      if (keyForBoxes.length) {
        html += '<div style="font-size:13px;color:var(--text);margin-bottom:4px;">寶箱鑰匙，可以打開 ' + keyForBoxes.length + ' 種寶箱：' +
          keyForBoxes.map(function (bid) { return '<span class="name-link" data-open-box="' + bid + '">' + escapeHtml(BOX_BY_ID[bid].name) + '</span>'; }).join('、') +
          '</div>';
      }
      if (questUses.length) {
        html += '<div style="font-size:13px;color:var(--text);margin-bottom:4px;">任務道具，用於：' +
          questUses.map(function (u) {
            var label = escapeHtml(u.lineTitle) + '・' + escapeHtml(u.stepName);
            return u.lineId != null ? '<span class="name-link" data-open-questline="' + u.lineId + '">' + label + '</span>' : '<span>' + label + '</span>';
          }).join('、') +
          '</div>';
      }
      if (petEvolveUses.length) {
        html += '<div style="font-size:13px;color:var(--text);">寵物進化材料，用於進化成：' +
          petEvolveUses.map(function (u) { return '<span class="name-link" data-open-pet="' + u.petId + '">' + escapeHtml(u.petName) + '</span>'; }).join('、') +
          '</div>';
      }
      if (killSourceText) {
        html += '<div style="font-size:13px;color:var(--text);margin-top:4px;">' + killSourceText + '</div>';
      }
      if (special) html += '</div></details>';
      html += '</div>';
    }

    if (item.equip) {
      var eq = item.equip;
      var slotName = eq.slotName || SLOT_LABEL_FALLBACK[eq.slot] || eq.slot;
      html += '<div class="equip-box">' +
        '<div class="row1"><span class="slot">裝備・' + escapeHtml(slotName) + '</span>' +
        '<span class="badge">需求等級 ' + eq.minLv + '</span></div>' +
        '<div class="equip-stat-grid">' +
        eqStat("攻擊", eq.atk) + eqStat("防禦", eq.def) + eqStat("魔法", eq.magic) +
        eqStat("攻速", eq.atkSpeed) + eqStat("必殺", eq.crit) + eqStat("命中", eq.hit) + eqStat("迴避", eq.eva) +
        eqStat("移速", eq.moveSpeed) +
        // 10-16 新增：裝備直接加 HP／AP 上限（三轉裝備、武器外形）
        eqStat("HP 上限", eq.maxHp) + eqStat("AP 上限", eq.maxAp) +
        eqStatPct("增加傷害", eq.dmgDealtPct) + eqStatPct("減少傷害", eq.dmgTakenPct) +
        (eq.attrs ? attrStats(eq.attrs) : "") +
        '</div></div>';
      // 兩件事不要搞混：noUpgrade 擋的是「精煉」（遊戲 refineStack()）；
      // 能不能洗發條看的是部位（遊戲 enhance() 檢查 windSlots），跟 noUpgrade 無關。
      var notes = [];
      if (eq.noUpgrade) notes.push('⚠️ 這件裝備不能精煉（+1、+2…）。');
      notes.push(WIND_SLOTS.indexOf(eq.slot) === -1
        ? '⚠️ 這個部位不能洗發條：發條強化只能用在 ' + windSlotNames() + '，其他部位在強化面板會顯示「這個部位不能洗發條」，沒有按鈕。'
        : '✅ 這個部位可以洗發條（要先裝備起來，強化面板只列身上穿的裝備）。');
      html += '<div class="empty-note" style="padding:6px 0 0;">' + notes.map(escapeHtml).join('<br>') + '</div>';
      html += fusionAuxRowHtml(id);
      html += refineTableHtml(eq);
      html += apprSectionHtml(eq);
      html += skillAttrItemHtml(eq);
      html += fusionSectionHtml(id, eq);
    } else if (FUSION_BPET[id]) {
      // 2026-11 改版：戰寵裝備可以 G 化（戰寵專用的融合書），頭／身體／武器也能拿去當輔 G
      var bg = (BATTLE_PET_INFO.gear || []).find(function (g) { return String(g.id) === id; });
      if (bg) {
        html += '<div class="equip-box"><div class="row1"><span class="slot">戰寵裝備・' +
          escapeHtml((BATTLE_PET_INFO.gearSlots || [])[bg.slot] || ('部位 ' + bg.slot)) + '</span>' +
          '<span class="badge">需求等級 ' + bg.lv + (bg.loyalty ? '・忠誠 ' + bg.loyalty : '') + '</span></div>' +
          '<div class="equip-stat-grid">' + eqStat("攻擊", bg.atk) + eqStat("防禦", bg.def) + eqStat("HP", bg.hp) + eqStat("AP", bg.ap) +
          eqStatPct("增加傷害", bg.dmgDealtPct) + eqStatPct("減少傷害", bg.dmgTakenPct) + '</div></div>';
        html += fusionAuxRowHtml(id);
        html += fusionSectionHtml(id, { minLv: bg.lv, slot: "body" }); // 戰寵裝備 G 化用防具合成技能（遊戲 Mh("body")）
      }
    }

    var shopEntries = (SHOP_INDEX[id] || []).slice().sort(function (a, b) { return a.price - b.price; });
    var mallEntry = MALL_INDEX.items[id];
    html += '<div class="section-title">販售商店 <span class="count">(' + shopEntries.length + ')</span></div>';
    if (!shopEntries.length) {
      html += '<div class="empty-note">' + (mallEntry ? '一般商店沒有賣，但可以在下面的名品館（黑市商人）買。'
        : '沒有商店販售這個物品（可能只能靠掉落、任務或製作取得）。') + '</div>';
    } else {
      html += '<table class="dtable"><thead><tr><th>NPC</th><th>地點</th><th>價格</th></tr></thead><tbody>';
      shopEntries.forEach(function (s) {
        html += '<tr>' +
          '<td><span class="name-link" style="cursor:default;">' + escapeHtml(s.npc) + '</span></td>' +
          '<td>' + escapeHtml(townName(s.t)) + '</td>' +
          '<td><span class="rate">' + fmtNum(s.price) + '</span></td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }
    html += mallSectionHtml(id);
    html += marketSectionHtml(id);
    html += petDexRewardHtml(id);

    var radixEntries = (RADIX_INDEX[id] || []).slice();
    if (radixEntries.length) {
      var tokenName = MISSION_TOKEN_ITEM_ID != null ? (ITEMS[MISSION_TOKEN_ITEM_ID] ? ITEMS[MISSION_TOKEN_ITEM_ID].name : "R代幣") : "R代幣";
      html += '<div class="section-title">拉迪克斯（希望路線商店） <span class="count">(' + radixEntries.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>NPC</th><th>地點</th><th>價格</th></tr></thead><tbody>';
      radixEntries.forEach(function (s) {
        html += '<tr>' +
          '<td><span class="name-link" style="cursor:default;">' + escapeHtml(s.npc) + '</span>' +
          (s.group ? '<br><span class="group-tag" title="這一區只有穿得上成品的職業才看得到">' + escapeHtml(s.group) + '</span>' : '') +
          (s.menu ? '<br><span class="group-tag" title="拉迪克斯商店的分頁">' + escapeHtml(s.menu) + '</span>' : '') + '</td>' +
          '<td>' + escapeHtml(townName(s.t)) + '</td>' +
          '<td><span class="rate">' + fmtNum(s.price) + ' ' + escapeHtml(tokenName) + '</span></td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    var forgeBook = FORGE_BY_BOOK[id];
    if (forgeBook) {
      html += '<div class="section-title">鍛造書 <span class="count">可製作 ' + forgeBook.products.length + ' 種成品</span></div>';
      html += '<div class="equip-box">';
      html += '<div class="row1"><span class="slot">' + forgeSkillName(forgeBook.part) + ' Lv' + forgeBook.skillLv + '</span>' +
        '<span class="rate">成功率 ' + forgeBook.rate + '%</span></div>';
      html += '<div class="equip-stat-grid">' +
        '<div>需求等級<br><b>Lv' + forgeBook.charLv + '</b></div>' +
        '<div>力量需求<br><b>' + forgeBook.strMin + '</b></div>' +
        '<div>金幣<br><b>' + bigNumHtml(forgeBook.gold) + '</b></div>' +
        '<div>經驗<br><b>' + bigNumHtml(forgeBook.exp) + '</b></div>' +
        '</div></div>';
      html += '<div class="section-title" style="margin-top:14px;">所需材料</div>';
      html += '<div class="map-chip-row">';
      forgeBook.mats.forEach(function (m) { html += itemChip(m[0], m[1]); });
      html += '</div>';
      html += '<div class="section-title" style="margin-top:14px;">可能製作出' +
        (forgeBook.chances ? ' <span class="count">（鍛造成功後抽出各成品的機率）</span>' : '') + '</div>';
      html += '<div class="map-chip-row">';
      forgeBook.products.forEach(function (pid) { html += itemChip(pid, null, forgeChanceHtml(forgeBook, pid)); });
      html += '</div>';
    }

    var forgeProducts = (FORGE_BY_PRODUCT[id] || []).slice();
    if (forgeProducts.length) {
      var showForgeChance = forgeProducts.some(function (p) { return forgeProductChance(FORGE_BY_BOOK[p.book], p.baseProduct || id) != null; });
      html += '<div class="section-title">可透過鍛造取得 <span class="count">(' + forgeProducts.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>鍛造書</th><th>成功率</th>' + (showForgeChance ? '<th>成品機率</th>' : '') + '<th>需求</th></tr></thead><tbody>';
      forgeProducts.forEach(function (p) {
        var variantNote = p.viaVariant
          ? '<br><span class="rate low">' + (FORGE_VARIANT_LABEL[p.viaVariant] || "特殊版本") + '（抽到基礎款後再有 3% 機率）</span>'
          : '';
        // 變異版本顯示的是「抽到基礎款」的機率，實際拿到變異版還要再乘上 3%
        var chanceCell = '';
        if (showForgeChance) {
          var chanceHtml = forgeChanceHtml(FORGE_BY_BOOK[p.book], p.baseProduct || id);
          chanceCell = '<td>' + (chanceHtml ? (p.viaVariant ? '<span class="rate low">基礎款 </span>' : '') + chanceHtml : '<span class="rate low">-</span>') + '</td>';
        }
        html += itemLinkRow(p.book, '<td><span class="rate">' + p.rate + '%</span></td>' + chanceCell + '<td>Lv' + p.charLv + '・力量 ' + p.strMin + variantNote + '</td>');
      });
      html += '</tbody></table>';
    }

    var gemElement = GEM_ELEMENT[id];
    if (gemElement) {
      html += '<div class="section-title">五行寶石 <span class="el-chip" style="color:var(--' + ELEMENT_CLASS[gemElement] + ')">' + ELEMENT_LABEL[gemElement] + '屬性</span></div>';
      html += '<div class="empty-note" style="padding:0 0 10px;">可鑲到武器上（只能鑲武器、只能鑲一次，鑲了不能改）。鑲上後，對戰不同屬性的怪物會有不同傷害倍率：</div>';
      html += '<table class="dtable"><thead><tr><th>怪物屬性</th><th>關係</th><th>普攻倍率</th><th>技能倍率</th></tr></thead><tbody>';
      ELEMENT_ORDER.concat(["none"]).forEach(function (targetEl) {
        var rel = elementRelation(gemElement, targetEl);
        var mult = ELEMENT_RELATION_MULT[rel];
        html += '<tr>' +
          '<td><span class="el-chip" style="color:var(--' + ELEMENT_CLASS[targetEl] + ')">' + ELEMENT_LABEL[targetEl] + '</span></td>' +
          '<td>' + ELEMENT_RELATION_LABEL[rel] + '</td>' +
          '<td><span class="rate' + (mult.attack < 1 ? " low" : "") + '">×' + mult.attack.toFixed(2) + '</span></td>' +
          '<td><span class="rate' + (mult.skill < 1 ? " low" : "") + '">×' + mult.skill.toFixed(2) + '</span></td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    var cookRecipe = COOK_BY_PRODUCT[id];
    if (cookRecipe) {
      html += '<div class="section-title">料理配方 <span class="count">' + (COOK_TIER_NAME[cookRecipe.tier] || ("第" + cookRecipe.tier + "階")) + '</span></div>';
      html += '<div class="equip-box"><div class="equip-stat-grid">' +
        '<div>需求技能等級<br><b>Lv' + cookRecipe.skillLv + '</b></div>' +
        '<div>角色等級<br><b>Lv' + cookRecipe.charLv + '</b></div>' +
        (cookRecipe.heal ? '<div>回復 HP<br><b>' + bigNumHtml(cookRecipe.heal) + '</b></div>' : '') +
        (cookRecipe.healAp ? '<div>回復 AP<br><b>' + bigNumHtml(cookRecipe.healAp) + '</b></div>' : '') +
        '</div></div>';
      if (cookRecipe.mats.length) {
        html += '<div class="section-title" style="margin-top:14px;">固定材料</div><div class="map-chip-row">';
        cookRecipe.mats.forEach(function (m) { html += itemChip(m[0], m[1]); });
        html += '</div>';
      }
      if (cookRecipe.keys.length) {
        html += '<div class="section-title" style="margin-top:14px;">任選食材 <span class="count">(任選 ' + cookRecipe.keyCount + ' 種)</span></div><div class="map-chip-row">';
        cookRecipe.keys.forEach(function (k) { html += itemChip(k[0], k[1]); });
        html += '</div>';
      }
    }

    var cookUses = (COOK_BY_INGREDIENT[id] || []).slice();
    if (cookUses.length) {
      html += '<div class="section-title">可用於料理 <span class="count">(' + cookUses.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>料理成品</th><th>用途</th><th>需求數量</th></tr></thead><tbody>';
      cookUses.forEach(function (u) {
        html += itemLinkRow(u.product, '<td>' + (u.via === "mat" ? "固定材料" : "任選食材") + '</td><td>×' + u.qty + '</td>');
      });
      html += '</tbody></table>';
    }

    var alchemyBook = ALCHEMY_BY_BOOK[id];
    if (alchemyBook) {
      var bomb = ALCHEMY_BOMBS[alchemyBook.product];
      html += '<div class="section-title">煉金配方</div>';
      html += '<div class="equip-box"><div class="equip-stat-grid">' +
        '<div>需求技能等級<br><b>Lv' + alchemyBook.skillLv + '</b></div>' +
        '<div>成功率<br><b>' + alchemyBook.rate + '%</b></div>' +
        '<div>金幣<br><b>' + bigNumHtml(alchemyBook.gold) + '</b></div>' +
        '<div>經驗<br><b>' + bigNumHtml(alchemyBook.exp) + '</b></div>' +
        '<div>製作數量<br><b>' + alchemyBook.count + '</b></div>' +
        (alchemyBook.cooldownMs ? '<div>冷卻時間<br><b>' + (alchemyBook.cooldownMs / 1000) + ' 秒</b></div>' : '') +
        '</div></div>';
      html += '<div class="section-title" style="margin-top:14px;">所需材料</div><div class="map-chip-row">';
      alchemyBook.mats.forEach(function (m) { html += itemChip(m[0], m[1]); });
      html += '</div>';
      html += '<div class="section-title" style="margin-top:14px;">製作出</div><div class="map-chip-row">';
      html += itemChip(alchemyBook.product);
      html += '</div>';
      if (bomb) {
        html += '<div class="section-title" style="margin-top:14px;">成品數值</div><div class="equip-box"><div class="equip-stat-grid">' +
          '<div>需求等級<br><b>Lv' + bomb.minLv + '</b></div>' +
          '<div>傷害<br><b>' + bigNumHtml(bomb.damage) + '</b></div>' +
          '<div>單價<br><b>' + bigNumHtml(bomb.price) + '</b></div>' +
          '</div></div>';
      }
    }

    var alchemyUses = (ALCHEMY_BY_PRODUCT[id] || []).slice();
    if (alchemyUses.length) {
      html += '<div class="section-title">可透過煉金取得 <span class="count">(' + alchemyUses.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>配方書</th><th>成功率</th><th>需求</th><th>數量</th></tr></thead><tbody>';
      alchemyUses.forEach(function (u) {
        html += itemLinkRow(u.book, '<td><span class="rate">' + u.rate + '%</span></td><td>技能 Lv' + u.skillLv + '</td><td>×' + u.count + '</td>');
      });
      html += '</tbody></table>';
    }

    var box = BOX_BY_ID[id];
    if (box) {
      html += '<div class="section-title">寶箱</div>';
      if (box.dungeons || box.dungeonGuess) html += '<div style="margin-bottom:10px;">' + boxSourceBadges(box) + '</div>';
      html += '<div class="empty-note" style="padding:0 0 10px;">需要搭配鑰匙一起消耗才能打開：</div>';
      html += '<div class="map-chip-row">' + itemChip(box.keyId) + '</div>';
      html += boxTiersHtml(box);
    }

    var boxesUsingAsKey = BOX_KEY_TO_BOXES[id] || [];
    if (boxesUsingAsKey.length) {
      html += '<div class="section-title">鑰匙 <span class="count">可開啟 ' + boxesUsingAsKey.length + ' 種寶箱</span></div>';
      html += '<div class="map-chip-row">' + boxesUsingAsKey.map(function (bid) { return itemChip(bid); }).join("") + '</div>';
    }

    var boxSources = (ITEM_TO_BOXES[id] || []).slice();
    if (boxSources.length) {
      html += '<div class="section-title">可從開箱取得 <span class="count">(' + boxSources.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>寶箱</th><th>鑰匙</th><th>機率</th></tr></thead><tbody>';
      boxSources.sort(function (a, b) { return b.pct - a.pct; }).forEach(function (s) {
        html += itemLinkRow(s.boxId, '<td>' + (ITEMS[s.keyId] ? escapeHtml(ITEMS[s.keyId].name) : "無資料") + '</td><td><span class="rate' + (s.pct < 1 ? " low" : "") + '">' + s.pct + '%</span></td>');
      });
      html += '</tbody></table>';
    }

    html += exchangeSectionHtml(id);
    html += wardrobeSectionHtml(id);
    html += dungeonDropSectionHtml(id);
    html += bossRewardSectionHtml(id);
    html += extraSourcesHtml(id);
    html += eventSectionHtml(id);
    html += gemSectionHtml(id);
    html += stoneSectionHtml(id);
    html += sysSectionHtml(id);

    var questRefs = buildQuestReferences(id);
    var isDailyToken = DAILY.quests.length > 0 && MISSION_TOKEN_ITEM_ID != null && Number(id) === MISSION_TOKEN_ITEM_ID;
    html += '<div class="section-title">任務關聯 <span class="count">(' + (questRefs.quests.length + questRefs.missions.length + (isDailyToken ? 1 : 0)) + ')</span></div>';
    if (isDailyToken) html += renderDailyTokenCard();
    if (!questRefs.quests.length && !questRefs.missions.length) {
      if (!isDailyToken) html += '<div class="empty-note">這個物品跟任務／藍圖任務系統沒有關聯。</div>';
    } else {
      questRefs.quests.forEach(function (r) {
        html += renderQuestRefCard(r);
      });
      questRefs.missions.forEach(function (r) {
        html += renderMissionRefCard(r);
      });
    }

    html += '<div class="section-title">會掉落此物品的怪物 <span class="count">(' + dropMonsterCount(id) + ')</span></div>';

    if (!drops.length) {
      html += '<div class="empty-note">' + (DUNGEON_DROPS_BY_ITEM[id] ? '怪物本身的掉落表沒有這個物品，是在上面「副本名聲材料」那幾張副本地圖打怪才會掉。'
        : '目前資料中沒有任何怪物掉落這個物品（可能來自商店、任務、製作或活動）。') + '</div>';
    } else {
      html += dropCalcBar();
      var showAdj = dropAdjActive();
      var decayMons = 0; // 這頁有幾隻怪會被等級差衰減（沒有的話，勾鐵匠本來就不會變）
      // 同一隻怪可能在好幾組都有這件物品，合併成一列（機率相加，遊戲 El() 也是這樣算）
      var dropRows = [], seenMon = {};
      drops.forEach(function (d) {
        var mon = MONSTERS[String(d.m)];
        if (!mon || seenMon[d.m]) return;
        seenMon[d.m] = true;
        var base = monsterDropChances(mon, 1)[id];
        if (!base) return;
        var adj = showAdj ? monsterDropChances(mon, playerDropMultiplier(mon))[id] : null;
        if (dropCalcState.level != null && dropLevelMultiplier(dropCalcState.level, mon.lv) < 1) decayMons++;
        dropRows.push({ m: d.m, mon: mon, base: base, adj: adj });
      });
      dropRows.sort(function (a, b) { return b.base.p - a.base.p; });
      html += '<table class="dtable"><thead><tr>' +
        '<th>怪物</th><th>出現地圖</th><th>掉落機率</th>' + (showAdj ? '<th>換算後機率</th>' : '') + '</tr></thead><tbody>';
      dropRows.forEach(function (row) {
        var mon = row.mon;
        var maps = mon.maps.map(mapName).join("、");
        var adjCell = "";
        if (showAdj) {
          var ratio = row.base.p > 0 ? row.adj.p / row.base.p : 1;
          adjCell = '<td><span class="' + rateClassP(row.adj.p) + '">' + pctP(row.adj.p) + '</span>' +
            (Math.abs(ratio - 1) > 0.0005 ? '<span style="color:var(--text-faint);font-size:11px;margin-left:4px;">(×' + (ratio * 100).toFixed(1) + '%)</span>' : '') + '</td>';
        }
        html += '<tr class="clickable" data-goto-monster="' + row.m + '">' +
          '<td>' + monsterIconHtml(row.m, 32) + '<span class="lv-tag">Lv.' + mon.lv + '</span><span class="name-link">' + escapeHtml(mon.name) + (mon.atk === 0 ? ' <span style="color:var(--text-faint);font-size:11px;">（攻0）</span>' : '') + '</span></td>' +
          '<td>' + escapeHtml(maps || "-") + '</td>' +
          '<td><span class="' + rateClassP(row.base.p) + '" title="資料原始值 ' + pct(row.base.raw) + '（未換算）">' + pctP(row.base.p) + '</span>' + dropGroupTags(row.base.groups) + '</td>' +
          adjCell +
          '</tr>';
      });
      html += '</tbody></table>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + escapeHtml(DROP_FORMULA_NOTE) +
        escapeHtml(showAdj ? dropAdjNote(decayMons) : "") + '</div>';
    }

    detailTarget().innerHTML = html;
    wireDropCalcBar(function () { showItem(id); });
    wireFusionSim(detailTarget());
  }

  function boxPctText(p) { return String(Math.round(p * 10000) / 10000) + "%"; }

  // ---------- NPC 兌換（towns.json offers，2026-09-28 update_data.py 產生 exchangeIndex.js）----------
  var EXCHANGE_KIND_LABEL = { trade: "兌換", upgrade: "升級", dismantle: "拆解" };
  function exchangeTownsText(o) {
    return (o.towns || []).map(function (t) { return townName(t); }).join("／");
  }
  function exchangeOfferCells(o) {
    var need = (o.give || []).map(function (g) { return itemChip(g[0], g[1]); }).join("");
    if (o.gear) {
      var ids = o.gear.ids || [];
      need = '交一件 ' + ids.slice(0, 3).map(function (g) { return itemChip(g); }).join("") +
        (ids.length > 3 ? '等 ' + ids.length + ' 種之一' : (ids.length > 1 ? '之一' : '')) +
        '（精煉 +' + (o.gear.minRefine || 0) + ' 以上）' + (need ? '<br>再加 ' + need : '');
    }
    var get = (o.get || []).map(function (g) { return itemChip(g[0], g[1]); }).join("");
    return { need: need || '－', get: get || '－' };
  }
  function exchangeRowHtml(o) {
    var c = exchangeOfferCells(o);
    return '<tr><td><b>' + escapeHtml(o.npc) + '</b><br><span style="font-size:12px;color:var(--text-faint);">' + escapeHtml(exchangeTownsText(o)) + '</span></td>' +
      '<td><span class="group-tag">' + (EXCHANGE_KIND_LABEL[o.kind] || o.kind) + '</span>' + (o.menu ? '<br><span style="font-size:12px;color:var(--text-faint);">' + escapeHtml(o.menu) + '</span>' : '') +
      (o.minLv ? '<br><span class="lv-tag">Lv' + o.minLv + '+</span>' : '') +
      (o.once ? '<br><span class="group-tag">限換一次</span>' : '') + '</td>' +
      '<td style="font-size:12.5px;">' + c.need + '</td><td style="font-size:12.5px;">' + c.get + '</td></tr>';
  }
  function exchangeTableHtml(title, idxs) {
    if (!idxs.length) return '';
    var html = '<div class="section-title">' + title + ' <span class="count">(' + idxs.length + ')</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>NPC</th><th>種類</th><th>要交出</th><th>換到</th></tr></thead><tbody>';
    idxs.forEach(function (i) { if (EXCHANGE_OFFERS[i]) html += exchangeRowHtml(EXCHANGE_OFFERS[i]); });
    return html + '</tbody></table></div>';
  }
  function exchangeSectionHtml(id) {
    var html = exchangeTableHtml('可跟 NPC 兌換取得', EXCHANGE_BY_GET[id] || []);
    html += exchangeTableHtml('可拿去跟 NPC 兌換', EXCHANGE_BY_GIVE[id] || []);
    if (html) html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">「升級」「拆解」要交的是那件裝備本身（精煉值要夠、不能是鎖定或穿在身上的）；有 Lv 標示的要角色等級到了才能換；「限換一次」是每個角色只能換一次。</div>';
    return html;
  }

  // ---------- 10-23 改版：大盤商、時裝設計師、副本名聲材料（資料：希望/huntIndex.js）----------
  function npcTownsText(npc) {
    return ((npc && npc.towns) || []).map(townName).join("／");
  }
  function marketSectionHtml(id) {
    var sell = MARKET.sell[id], buy = MARKET.buy[id];
    if (sell == null && buy == null) return '';
    var who = '〔' + escapeHtml(MARKET.npc.name || "大盤商") + '〕（' + escapeHtml(npcTownsText(MARKET.npc)) + '）';
    var html = '<div class="section-title">大盤商</div><div style="font-size:13px;line-height:1.9;">';
    if (sell != null) html += '可以跟 ' + who + ' 買，每個 <b class="rate">' + fmtNum(sell) + '</b> 金幣。<br>';
    if (buy != null) html += '賣給 ' + who + ' 每個 <b class="rate">' + fmtNum(buy) + '</b> 金幣（取代一般的販售價 ' + fmtNum((ITEMS[id] || {}).sell || 0) + '）。';
    return html + '</div>';
  }
  function wardrobeSectionHtml(id) {
    var rows = WARDROBE_BY_ITEM[id] || [];
    if (!rows.length) return '';
    var html = '<div class="section-title">時裝設計師 <span class="count">(' + rows.length + ')</span></div>';
    html += '<div class="empty-note" style="padding:0 0 10px;">找〔' + escapeHtml(WARDROBE.npc.name || "時裝設計師") + '〕（' + escapeHtml(npcTownsText(WARDROBE.npc)) +
      '）抽：系列綁定的怪每殺滿指定數量就能抽一次，從系列裡照權重抽一件。擊殺數跟怪物圖鑑共用，已經殺過的也算。</div>';
    html += '<table class="dtable"><thead><tr><th>系列</th><th>綁定的怪</th><th>每抽一次要殺</th><th>抽到這件</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var mon = MONSTERS[String(r.series.monster)];
      html += '<tr><td>' + escapeHtml(r.series.name) + '</td>' +
        '<td>' + (mon ? '<span class="name-link" data-goto-monster="' + r.series.monster + '">' + escapeHtml(mon.name) + '</span> <span class="lv-tag">Lv.' + mon.lv + '</span>' : '#' + r.series.monster) + '</td>' +
        '<td>' + fmtNum(r.series.kills) + ' 隻</td>' +
        '<td><span class="rate' + (r.pct < 1 ? ' low' : '') + '">' + boxPctText(r.pct) + '</span></td></tr>';
    });
    return html + '</tbody></table>';
  }
  function dungeonDropSectionHtml(id) {
    var rows = DUNGEON_DROPS_BY_ITEM[id] || [];
    if (!rows.length) return '';
    var html = '<div class="section-title">副本名聲材料 <span class="count">(' + rows.length + ' 張地圖)</span></div>';
    html += '<div class="empty-note" style="padding:0 0 10px;">在這幾張副本地圖打倒任何怪物，每隻都會各自擲一次（機率會乘上等級差等掉落倍率）：</div>';
    html += '<table class="dtable"><thead><tr><th>副本地圖</th><th>每隻怪的機率</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr><td><span class="name-link" data-open-map="' + r.map + '">' + escapeHtml(mapName(r.map)) + '</span></td>' +
        '<td><span class="' + rateClass(r.r) + '">' + pct(r.r) + '</span></td></tr>';
    });
    return html + '</tbody></table>';
  }
  // 物品頁：副本首領打倒必得的獎勵（dungeonIndex 的 bossRewards）
  function bossRewardSectionHtml(id) {
    var rows = [];
    Object.keys(DUNGEON_BY_ID).forEach(function (did) {
      var dg = DUNGEON_BY_ID[did];
      (dg.islands || []).forEach(function (isl) {
        (isl.bossRewards || []).forEach(function (b) {
          b.rewards.forEach(function (r) { if (String(r[0]) === String(id)) rows.push({ dg: dg, did: did, room: isl.name || isl.key, b: b, n: r[1] }); });
        });
      });
    });
    if (!rows.length) return '';
    var html = '<div class="section-title">副本首領獎勵 <span class="count">(' + rows.length + ')</span></div>' +
      '<table class="dtable"><thead><tr><th>首領</th><th>副本</th><th>數量</th></tr></thead><tbody>';
    rows.forEach(function (x) {
      var mon = MONSTERS[String(x.b.id)];
      html += '<tr><td><span class="name-link" data-goto-monster="' + x.b.id + '">' + escapeHtml(mon ? mon.name : "無資料") + '</span></td>' +
        '<td><span class="name-link" data-open-dungeon="' + x.did + '">' + escapeHtml(x.dg.name) + '</span>' + (x.room ? '<br><span style="font-size:11.5px;color:var(--text-faint);">' + escapeHtml(x.room) + '</span>' : '') + '</td>' +
        '<td>×' + x.n + '</td></tr>';
    });
    return html + '</tbody></table><div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">打倒首領一定拿到，不吃掉落率。</div>';
  }
  // 怪物頁：圖鑑銀牌／金牌、綁這隻怪的時裝設計師系列
  function monsterDexHtml(id) {
    var dex = MONSTER_DEX[id];
    var series = WARDROBE_BY_MONSTER[id] || [];
    if (!dex && !series.length) return '';
    var html = '<div class="section-title">怪物圖鑑／時裝設計師</div><div style="font-size:13px;line-height:1.9;">';
    if (dex) {
      html += '怪物圖鑑：殺 1 隻 <b>銅牌</b>、累計 <b>' + fmtNum(dex[0]) + '</b> 隻 <b>銀牌</b>（這隻怪掉落 +' + MONSTER_DEX_BONUS.silver + '%）、' +
        '累計 <b>' + fmtNum(dex[1]) + '</b> 隻 <b>金牌</b>（掉落 +' + MONSTER_DEX_BONUS.gold + '%）。<br>';
    }
    series.forEach(function (s) {
      html += '時裝設計師〈' + escapeHtml(s.name) + '〉：每殺 <b>' + fmtNum(s.kills) + '</b> 隻抽一次，可能抽到 ' +
        s.items.filter(function (r) { return r[1] > 0; }).slice(0, 6).map(function (r) { return itemChip(r[0]); }).join('') +
        (s.items.length > 6 ? ' 等 ' + s.items.length + ' 件' : '') + '<br>';
    });
    return html + '</div>';
  }

  // ---------- 其他 2026-09-28 新增的取得方式（擲十八啦、黃金臭襪子、每日任務獎勵道具）----------
  // 艾希頓裝備強硬分解由鐵匠頁（smithItemNoteHtml）處理，這裡不重複。
  function extraSourcesHtml(id) {
    var parts = [];
    if (GM_DICE) {
      if (String(GM_DICE.prizeEgg) === id) parts.push('取得方式：帶 ' + itemChip(GM_DICE.entryEgg) + ' 找〔復活節兔子〕擲十八啦，贏了（50%）得到這個，輸了入場蛋會被收走。');
      if (String(GM_DICE.entryEgg) === id) parts.push('可以拿去跟〔復活節兔子〕擲十八啦，贏了得到 ' + itemChip(GM_DICE.prizeEgg) + '。');
    }
    if (FISHING_SOCK) {
      if (String(FISHING_SOCK.box) === id) parts.push('取得方式：用 ' + itemChip(FISHING_SOCK.bait) + ' 當魚餌，每釣到一次都會多拿到一個。');
      if (String(FISHING_SOCK.bait) === id) parts.push('當魚餌用：每釣到一次都會多拿到一個 ' + itemChip(FISHING_SOCK.box) + '。');
    }
    // 每日任務卡片完成時給的道具（daily.json quests[].item，遊戲 Gy() 會直接給）
    var dailySeen = {};
    (DAILY.quests || []).forEach(function (q) {
      if (!q.item || String(q.item[0]) !== id) return;
      var key = q.kind + ":" + q.item[1];
      if (dailySeen[key]) return;
      dailySeen[key] = true;
      parts.push('取得方式：每日任務「' + escapeHtml(DAILY_KIND_LABEL[q.kind] || q.kind) + '」卡片完成獎勵 ×' + q.item[1] +
        (q.minLevel ? '（Lv' + q.minLevel + (q.maxLevel ? '~' + q.maxLevel : '+') + '）' : ''));
    });
    if (!parts.length) return '';
    return '<div class="section-title">其他取得方式／用途</div><div style="font-size:13px;line-height:1.9;">' + parts.join('<br>') + '</div>';
  }

  // ---------- 技能寶石（gems.json，2026-09-28 新增）----------
  var GEM_TYPE_LABEL = { attack: "攻擊", heal: "恢復", support: "輔助" };
  var GEM_ATTR_LABEL = { damage: "傷害增加", cooldown: "冷卻時間減少", apCost: "技能AP減少", critChance: "致命機率增加", critMult: "致命係數增加", heal: "療癒恢復增加", duration: "持續時間增加", hit: "命中增加" };
  var GEM_TIER_LABEL = ["N", "G", "DG", "XG"];
  function gemSectionHtml(id) {
    if (!GEMS || !GEMS.defs) return '';
    var html = '';
    var def = GEMS.defs[id];
    if (def) {
      var en = GEMS.enchant || {};
      var cells = en.cells || 10;
      // 彗星要累計失敗 cometAfterFails 格才能選（bundle Gu()），所以最高值是每格都成功、選數值最大的太陽／月亮／星星
      var failsNeeded = en.cometAfterFails || cells;
      var bestNormal = Math.max(def.sun || 0, def.moon || 0, def.star || 0);
      var maxVal = def.base + Math.max(cells * bestNormal, Math.max(0, cells - failsNeeded) * (def.comet || 0));
      html += '<div class="section-title">技能寶石 <span class="count">' + (GEM_TYPE_LABEL[def.type] || def.type) + '・' + (GEM_TIER_LABEL[def.tier] || def.tier) + '</span></div>';
      html += '<div class="equip-box"><div class="equip-stat-grid">' +
        '<div>效果<br><b>' + escapeHtml(GEM_ATTR_LABEL[def.attr] || def.attr) + '</b></div>' +
        '<div>基礎值<br><b>' + gemPct(def.base) + '</b></div>' +
        '<div>☀ 太陽<br><b>+' + gemPct(def.sun) + '</b>（成功率 ' + (en.sun || 0) + '%）</div>' +
        '<div>☾ 月亮<br><b>+' + gemPct(def.moon) + '</b>（成功率 ' + (en.moon || 0) + '%）</div>' +
        '<div>★ 星星<br><b>+' + gemPct(def.star) + '</b>（成功率 ' + (en.star || 0) + '%）</div>' +
        '<div>☄ 彗星<br><b>+' + gemPct(def.comet) + '</b>（必成功）</div>' +
        '<div>附魔費用（每格）<br><b>' + bigNumHtml(def.enchantCost) + '</b></div>' +
        '</div></div>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">只能鑲在可鑲「' + (GEM_TYPE_LABEL[def.type] || def.type) + '」寶石的技能上，同一個技能不能鑲兩顆同效果的。' +
        '附魔共 ' + cells + ' 格，每格選太陽／月亮／星星，成功就加上那個數值；累計失敗 ' + (en.cometAfterFails || 0) + ' 格之後，剩下的格子可以選必成功的彗星。' +
        '效果 = 基礎值 + 成功格子的加總（最高 ' + escapeHtml(gemEffectText(def, maxVal)) + '）。</div>';
      html += sysGuideLinkHtml("gems", "看技能寶石完整說明（位置、附魔、合成）");
    }
    // 合成：同階 count 顆 → 抽一顆
    var composeUses = [], composeGets = [];
    (GEMS.compose || []).forEach(function (c) {
      var total = c.results.reduce(function (s, r) { return s + r[1]; }, 0) || 1;
      if (def && def.tier === c.tier) composeUses.push(c);
      c.results.forEach(function (r) { if (String(r[0]) === id) composeGets.push({ c: c, p: r[1] / total * 100 }); });
    });
    composeUses.forEach(function (c) {
      html += '<div style="font-size:13px;margin-top:8px;">合成：任意 ' + c.count + ' 顆 ' + (GEM_TIER_LABEL[c.tier] || c.tier) + ' 階技能寶石 + ' + bigNumHtml(c.cost) + ' 希望幣，隨機得到一顆（共 ' + c.results.length + ' 種）。</div>';
    });
    composeGets.forEach(function (g) {
      html += '<div style="font-size:13px;margin-top:8px;">取得方式：' + g.c.count + ' 顆 ' + (GEM_TIER_LABEL[g.c.tier] || g.c.tier) + ' 階技能寶石合成，抽到這顆的機率 ' + boxPctText(g.p) + '。</div>';
    });
    return html;
  }
  // ----- 💎 技能寶石說明頁（2026-10-10 加進「其他各種功能」）-----
  // 寶石的數值存的是「千分之幾」：畫面上顯示 數值/10 %（遊戲 f()），冷卻跟 AP 是減少、其他是增加。
  var GEM_ATTR_SHORT = { cooldown: "冷卻", critMult: "致命係數", critChance: "致命機率", damage: "傷害", hit: "命中", duration: "持續", apCost: "AP", heal: "療癒" };
  var GEM_SYMBOLS = [["sun", "☀ 太陽"], ["moon", "☾ 月亮"], ["star", "★ 星星"], ["comet", "☄ 彗星"]];
  function gemPct(v) { return (Math.round(v) / 10) + '%'; }
  function gemEffectText(def, v) {
    return (GEM_ATTR_SHORT[def.attr] || def.attr) + ' ' + (def.attr === "cooldown" || def.attr === "apCost" ? '−' : '+') + gemPct(v);
  }
  // 附魔 cells 格的「最高」跟「照最划算的點法的平均」（跟遊戲自動附魔的算法一樣，Kd()）：
  // 每一格從能點的符號裡挑期望值最高的；彗星要累計失敗 cometAfterFails 格才能點、必定成功。
  function gemEnchantStats(def) {
    var en = GEMS.enchant, memo = {};
    function go(cell, fails) {
      if (cell >= en.cells) return { ev: 0, max: 0 };
      var key = cell + ':' + fails;
      if (memo[key]) return memo[key];
      var best = null;
      GEM_SYMBOLS.forEach(function (s) {
        var sym = s[0];
        if (sym === "comet" && fails < en.cometAfterFails) return;
        var p = sym === "comet" ? 1 : (en[sym] || 0) / 100, v = def[sym] || 0;
        var ok = go(cell + 1, fails), bad = p >= 1 ? ok : go(cell + 1, fails + 1);
        var cand = { ev: p * (v + ok.ev) + (1 - p) * bad.ev, max: Math.max(v + ok.max, p >= 1 ? 0 : bad.max) };
        if (!best || cand.ev > best.ev) best = { ev: cand.ev, max: best ? Math.max(best.max, cand.max) : cand.max };
        else best.max = Math.max(best.max, cand.max);
      });
      return (memo[key] = best);
    }
    var r = go(0, 0);
    return { avg: def.base + r.ev, max: def.base + r.max };
  }
  function showGemGuide() {
    currentDetail = null;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">💎 技能寶石</h2>';
    if (!GEMS || !GEMS.defs || !GEMS.enchant) {
      $detail.innerHTML = html + '<div class="empty-note">資料檔是舊版，請重新執行 update_data.py。</div>';
      return;
    }
    var en = GEMS.enchant, slots = GEMS.slots || [];
    var ids = Object.keys(GEMS.defs).map(Number).sort(function (a, b) { return a - b; });
    var tiers = [];
    ids.forEach(function (id) { var t = GEMS.defs[id].tier; if (tiers.indexOf(t) < 0) tiers.push(t); });
    tiers.sort(function (a, b) { return a - b; });
    var costOf = function (t) { var id = ids.filter(function (x) { return GEMS.defs[x].tier === t; })[0]; return id != null ? GEMS.defs[id].enchantCost : 0; };

    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・技能寶石是鑲在<b>技能</b>上的：一個位置＝一支技能＋一顆寶石，最多開 ' + slots.length + ' 個位置。跟鑲嵌石、精煉用的寶石是不同的系統。<br>' +
      '・寶石分 <b>攻擊／輔助／恢復</b> 三型，要跟技能同一型才鑲得上；同一支技能，同一種效果只能鑲一顆。<br>' +
      '・拿到的寶石是「未開放」的原石，要先<b>附魔</b>把 ' + en.cells + ' 格全部點完才裝得上，成功幾格就是幾星。<br>' +
      '・寶石有 ' + tiers.map(function (t) { return GEM_TIER_LABEL[t] || t; }).join('／') + ' ' + tiers.length + ' 階，階級越高基礎值和每格加的數值越多。<br>' +
      '・<b>合成</b>：同一階 3 顆換 1 顆新的原石（要重新附魔），有機會升一階。' +
      '</div>';

    html += '<div class="section-title">寶石位置</div><table class="dtable"><thead><tr><th>位置</th><th>需要等級</th><th>開啟費用</th></tr></thead><tbody>';
    slots.forEach(function (s, i) {
      html += '<tr><td><b>第 ' + (i + 1) + ' 個</b></td><td><span class="lv-tag">Lv' + s.minLevel + '</span></td><td>' + bigNumHtml(s.cost) + '</td></tr>';
    });
    html += '</tbody></table>';

    html += '<div class="section-title">附魔</div><div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・一共 ' + en.cells + ' 格，每格自己選一個符號來點：' +
      GEM_SYMBOLS.filter(function (s) { return s[0] !== "comet"; }).map(function (s) { return s[1] + ' <b>' + (en[s[0]] || 0) + '%</b>'; }).join('、') +
      '。成功就加上那個符號的數值，<b>失敗那一格就作廢</b>（不能重點）。<br>' +
      '・成功率越低的符號加得越多（太陽最多、星星最少）。<br>' +
      '・累計失敗滿 <b>' + en.cometAfterFails + '</b> 格之後，剩下的格子可以點「☄ 彗星」，<b>必定成功</b>而且加得最多。<br>' +
      '・每點一格都要付附魔費（成功失敗都收）：' +
      tiers.map(function (t) { return (GEM_TIER_LABEL[t] || t) + ' ' + bigNumHtml(costOf(t)); }).join('、') +
      '；點滿 ' + en.cells + ' 格就是 ' + tiers.map(function (t) { return (GEM_TIER_LABEL[t] || t) + ' ' + bigNumHtml(costOf(t) * en.cells); }).join('、') + '。<br>' +
      '・寶石的效果＝基礎值＋成功那幾格的加總。' +
      '</div>';

    Object.keys(GEM_TYPE_LABEL).forEach(function (type) {
      var list = ids.filter(function (id) { return GEMS.defs[id].type === type; });
      if (!list.length) return;
      // 同一種效果排在一起、階級由低到高
      list.sort(function (a, b) {
        var da = GEMS.defs[a], db = GEMS.defs[b];
        return da.attr === db.attr ? da.tier - db.tier : (da.attr < db.attr ? -1 : 1);
      });
      html += '<div class="section-title">' + GEM_TYPE_LABEL[type] + '型寶石 <span class="count">(' + list.length + ')</span></div>' +
        '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>寶石</th><th>基礎</th>' +
        GEM_SYMBOLS.map(function (s) { return '<th>' + s[1] + '</th>'; }).join('') + '<th>平均</th><th>最高</th></tr></thead><tbody>';
      list.forEach(function (id) {
        var def = GEMS.defs[id], st = gemEnchantStats(def);
        html += itemLinkRow(id, '<td>' + gemPct(def.base) + '</td>' +
          GEM_SYMBOLS.map(function (s) { return '<td>+' + gemPct(def[s[0]] || 0) + '</td>'; }).join('') +
          '<td>' + escapeHtml(gemEffectText(def, st.avg)) + '</td><td><span class="rate">' + escapeHtml(gemEffectText(def, st.max)) + '</span></td>');
      });
      html += '</tbody></table></div>';
    });
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">符號那幾欄是點成功一格加多少。「平均」是每一格都照最划算的方式點（跟遊戲自動附魔的「平均」點法一樣）算出來的期望值；' +
      '「最高」是運氣最好時的結果。冷卻和 AP 是減少，其他是增加。</div>';

    (GEMS.compose || []).forEach(function (c) {
      var total = c.results.reduce(function (s, r) { return s + r[1]; }, 0) || 1;
      var byTier = {};
      c.results.forEach(function (r) {
        var d = GEMS.defs[r[0]], t = d ? d.tier : -1;
        (byTier[t] = byTier[t] || { sum: 0, rows: [] }).sum += r[1];
        byTier[t].rows.push(r);
      });
      html += '<div class="section-title">合成：' + (GEM_TIER_LABEL[c.tier] || c.tier) + ' 階 ×' + c.count + ' <span class="count">' + fmtNum(c.cost) + ' 金幣</span></div>';
      html += '<div class="empty-note" style="padding:0 0 8px;">任意 ' + c.count + ' 顆 ' + (GEM_TIER_LABEL[c.tier] || c.tier) + ' 階寶石換 1 顆原石：' +
        Object.keys(byTier).map(Number).sort(function (a, b) { return b - a; }).map(function (t) {
          return '<b>' + (GEM_TIER_LABEL[t] || t) + ' 階 ' + sysPct(byTier[t].sum / total * 100) + '</b>';
        }).join('、') + '。</div>';
      html += '<div class="map-chip-row">' + c.results.slice().sort(function (a, b) { return b[1] - a[1]; }).map(function (r) {
        return itemChip(r[0], null, '<span class="group-tag">' + sysPct(r[1] / total * 100) + '</span>');
      }).join('') + '</div>';
    });
    // 哪幾階只能靠合成：那一階的寶石在 ITEM_OBTAIN 裡除了 gem（寶石合成）沒有別的管道
    var composeOnly = !ITEM_OBTAIN ? [] : tiers.filter(function (t) {
      return ids.filter(function (id) { return GEMS.defs[id].tier === t; }).every(function (id) {
        return (ITEM_OBTAIN[String(id)] || []).every(function (ch) { return ch === "gem"; });
      });
    });
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">寶石的取得方式（掉落、寶箱）請點進寶石的物品頁看' +
      (composeOnly.length ? '；' + composeOnly.map(function (t) { return GEM_TIER_LABEL[t] || t; }).join('、') + ' 階目前只能靠合成' : '') + '。</div>';
    $detail.innerHTML = html;
  }

  // ---------- 鑲嵌石（stones.json，2026-10-08 新增；update_data.py build_stones() 產生 stoneIndex.js）----------
  // 角色身上固定 4 顆石頭，跟上面的技能寶石是兩個系統。STONES 的欄位說明寫在 build_stones()。
  // steps[i] = [結晶, 七彩粉末, 成功率/10000, 能力組, 金幣, 變更要的結晶, 變更要的金幣]
  var STONES = window.STONES || null;
  function stonePctText(p) { return (Math.round(p * 1000000) / 10000) + "%"; }
  function stoneItemName(id) { return ITEMS[id] ? ITEMS[id].name : "無資料"; }
  function stoneYieldText(y) {
    return '×' + (y[1] === y[2] ? y[1] : y[1] + '~' + y[2]) + (y[3] < 10000 ? '（' + stonePctText(y[3] / 10000) + '）' : '');
  }
  function stoneGroupChances(group) {
    var list = STONES.groups[group] || [];
    var total = list.reduce(function (s, g) { return s + g[1]; }, 0) || 1;
    var out = {};
    list.forEach(function (g) { out[g[0]] = g[1] / total; });
    return out;
  }
  // 「紅字能力」＝這顆石頭只有某幾階抽得到的能力（遊戲 ad()：出現在某些階的能力組、但不是每一階都有）
  function stoneRareKinds(stone) {
    var count = {};
    stone.steps.forEach(function (st) {
      Object.keys(stoneGroupChances(st[3])).forEach(function (k) { count[k] = (count[k] || 0) + 1; });
    });
    var rare = {};
    Object.keys(count).forEach(function (k) { if (count[k] < stone.steps.length) rare[k] = true; });
    return rare;
  }
  function stoneStepIsRare(stone, idx) {
    var rare = stoneRareKinds(stone);
    return Object.keys(stoneGroupChances(stone.steps[idx][3])).some(function (k) { return rare[k]; });
  }
  function stoneStepsText(idxs) { return idxs.map(function (i) { return '+' + (i + 1); }).join('／'); }
  function stoneGuideLinkHtml() {
    return '<div style="margin-top:8px;"><span class="name-link" data-goto-stones="1" style="cursor:pointer;">看鑲嵌石完整說明 →</span></div>';
  }
  // 分解表：onlyItemId 有給就只列那一種產物（物品頁用）
  function stoneDecomposeTableHtml(onlyItemId) {
    var cols = [];
    STONES.decompose.forEach(function (d) { d[1].forEach(function (y) { if (cols.indexOf(y[0]) < 0) cols.push(y[0]); }); });
    if (onlyItemId != null) cols = cols.filter(function (c) { return c === onlyItemId; });
    var html = '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>打碎的寶石</th>' +
      cols.map(function (c) { return '<th><span class="name-link" data-goto-item="' + c + '">' + escapeHtml(stoneItemName(c)) + '</span></th>'; }).join('') + '</tr></thead><tbody>';
    STONES.decompose.forEach(function (d) {
      html += itemLinkRow(d[0], cols.map(function (c) {
        var y = d[1].filter(function (x) { return x[0] === c; })[0];
        return '<td>' + (y ? stoneYieldText(y) : '－') + '</td>';
      }).join(''));
    });
    return html + '</tbody></table></div>';
  }
  function stoneCostTableHtml(stone) {
    var html = '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>階</th><th>成功率</th><th>' +
      escapeHtml(stoneItemName(STONES.crystalId)) + '</th><th>' + escapeHtml(stoneItemName(STONES.powderId)) +
      '</th><th>金幣</th><th>變更一次</th></tr></thead><tbody>';
    var sum = [0, 0, 0], avg = [0, 0, 0];
    stone.steps.forEach(function (st, i) {
      var rate = st[2] / 10000, rare = stoneStepIsRare(stone, i);
      [st[0], st[1], st[4]].forEach(function (v, k) { sum[k] += v; avg[k] += rate > 0 ? v / rate : 0; });
      html += '<tr' + (rare ? ' class="refine-step"' : '') + '><td><b>+' + (i + 1) + '</b>' + (rare ? ' <span class="group-tag">稀有</span>' : '') + '</td>' +
        '<td><span class="rate' + (rate < 0.5 ? ' low' : '') + '">' + stonePctText(rate) + '</span></td>' +
        '<td>' + st[0] + '</td><td>' + st[1] + '</td><td>' + bigNumHtml(st[4]) + '</td>' +
        '<td>' + st[5] + ' 個＋' + bigNumHtml(st[6]) + '</td></tr>';
    });
    html += '<tr><td colspan="2">一次都沒失敗</td><td>' + sum[0] + '</td><td>' + sum[1] + '</td><td>' + bigNumHtml(sum[2]) + '</td><td>－</td></tr>';
    html += '<tr><td colspan="2">照成功率平均</td><td>約 ' + Math.round(avg[0]) + '</td><td>約 ' + Math.round(avg[1]) + '</td><td>約 ' +
      bigNumHtml(Math.round(avg[2])) + '</td><td>－</td></tr>';
    return html + '</tbody></table></div>';
  }
  // 每顆石頭抽到各種能力的機率：大多數階一個機率，少數階不同的另外標出是哪幾階
  function stoneAbilityTableHtml() {
    var kinds = Object.keys(STONES.kinds).map(Number).sort(function (a, b) { return a - b; });
    var html = '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>能力</th>' +
      STONES.stones.map(function (s) { return '<th>' + escapeHtml(s.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    kinds.forEach(function (kind) {
      var cells = STONES.stones.map(function (s) {
        var byChance = {}; // 機率文字 → 哪幾階
        s.steps.forEach(function (st, i) {
          var p = stoneGroupChances(st[3])[kind] || 0;
          (byChance[p] = byChance[p] || []).push(i);
        });
        var ps = Object.keys(byChance).map(Number).sort(function (a, b) { return byChance[b].length - byChance[a].length; });
        if (ps.length === 1) return ps[0] > 0 ? stonePctText(ps[0]) : '<span style="color:var(--text-faint);">－</span>';
        var parts = [];
        if (ps[0] > 0) parts.push(stonePctText(ps[0]));
        ps.slice(1).forEach(function (p) {
          if (p > 0) parts.push('<span style="font-size:12px;color:' + (ps[0] > 0 ? 'var(--text-faint)' : 'var(--bad, #c0392b)') + ';">' +
            (ps[0] > 0 ? '' : '<b>') + stoneStepsText(byChance[p]) + '：' + stonePctText(p) + (ps[0] > 0 ? '' : '</b>') + '</span>');
        });
        return parts.join('<br>');
      });
      if (cells.every(function (c) { return c.indexOf('－') >= 0 && c.indexOf('%') < 0; })) return;
      html += '<tr><td><b>' + escapeHtml(STONES.kinds[kind].name) + '</b></td>' + cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
    });
    return html + '</tbody></table></div>';
  }
  function stoneBandsTableHtml() {
    var groups = [];
    Object.keys(STONES.kinds).map(Number).sort(function (a, b) { return a - b; }).forEach(function (kind) {
      var k = STONES.kinds[kind], key = JSON.stringify(k.bands) + k.pct;
      var g = groups.filter(function (x) { return x.key === key; })[0];
      if (g) g.names.push(k.name); else groups.push({ key: key, names: [k.name], k: k });
    });
    var html = '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>能力</th><th>平均</th><th>數值區間（抽到那一段的機率）</th></tr></thead><tbody>';
    groups.forEach(function (g) {
      var total = g.k.bands.reduce(function (s, b) { return s + b[2]; }, 0) || 1;
      var unit = g.k.pct ? '%' : '';
      var mean = g.k.bands.reduce(function (s, b) { return s + b[2] / total * (b[0] + b[1]) / 2; }, 0);
      html += '<tr><td><b>' + g.names.map(escapeHtml).join('<br>') + '</b></td><td>' + (Math.round(mean * 10) / 10) + unit + '</td><td style="font-size:12.5px;line-height:1.9;">' +
        g.k.bands.map(function (b) {
          return '<span style="white-space:nowrap;margin-right:10px;">' + (b[0] === b[1] ? b[0] : b[0] + '~' + b[1]) + unit +
            ' <span style="color:var(--text-faint);">(' + stonePctText(b[2] / total) + ')</span></span>';
        }).join(' ') + '</td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  var STONE_TICKET_NOTE = {
    lock: function () { return '「變更」時勾選使用，每變更一次消耗 1 張：能力的種類不變，只重抽數值。沒勾就是種類跟數值一起重抽。'; },
    charge: function () {
      return '讓一顆鑲嵌石的變更次數 +' + STONES.changesPerTicket + '。加完不能超過 ' + STONES.changeCap + ' 次，所以要剩 ' +
        (STONES.changeCap - STONES.changesPerTicket) + ' 次以下才能用。';
    }
  };
  function stoneTicketsHtml() {
    var keys = Object.keys(STONES.tickets || {}).filter(function (k) { return STONE_TICKET_NOTE[k]; });
    if (!keys.length) return '';
    var html = '<table class="dtable"><thead><tr><th>道具</th><th>用途</th><th>名品館價格</th></tr></thead><tbody>';
    keys.forEach(function (k) {
      var id = STONES.tickets[k], m = MALL_INDEX.items[String(id)];
      html += itemLinkRow(id, '<td style="font-size:12.5px;">' + STONE_TICKET_NOTE[k]() + '</td>' +
        (m ? '<td data-mall-points="' + m.points + '">' + mallNowHtml(m.points) + '</td>' : '<td>－</td>'));
    });
    return html + '</tbody></table>';
  }
  function showStoneGuide() {
    currentDetail = null;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">💠 鑲嵌石</h2>';
    if (!STONES || !STONES.stones) {
      $detail.innerHTML = html + '<div class="empty-note">資料檔是舊版，請重新執行 update_data.py。</div>';
      return;
    }
    var maxStep = STONES.stones[0] ? STONES.stones[0].steps.length : 0;
    var crystal = escapeHtml(stoneItemName(STONES.crystalId)), powder = escapeHtml(stoneItemName(STONES.powderId));
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・位置：「角色」→「鑲嵌石」分頁。每個角色身上固定有 ' + STONES.stones.length + ' 顆石頭（' +
      STONES.stones.map(function (s) { return escapeHtml(s.name); }).join('、') + '），不是道具、不佔裝備格，跟技能寶石是兩個不同的系統。<br>' +
      '・<b>強化</b>：每顆最高 +' + maxStep + '，每成功一階就多一條隨機能力；' + STONES.stones.length + ' 顆的能力全部直接加在角色身上。<br>' +
      '・強化失敗只會扣掉材料跟金幣，<b>階數不會掉</b>。<br>' +
      '・<b>變更</b>：只能重抽「最新那一條」能力，前面幾階的改不了。每顆石頭有 ' + STONES.changeCap + ' 次變更次數，每變更一次扣 1 次。<br>' +
      '・<b>初始化</b>：整顆回到 +0 重新強化，但變更次數不會補回來。<br>' +
      '・遊戲的變更畫面可以設定「想要的能力／最低數值／最多幾次」讓它自動抽。' +
      '</div>';

    html += '<div class="section-title">材料從哪來</div>';
    html += '<div class="empty-note" style="padding:0 0 10px;">在鑲嵌石畫面的「分解」分頁把精煉用的寶石打碎（括號是出現機率，沒寫就是必定給）：</div>';
    html += stoneDecomposeTableHtml(null);
    if (STONES.dustId != null) {
      html += exchangeTableHtml(escapeHtml(stoneItemName(STONES.dustId)) + ' 可以換成 ' + crystal, (EXCHANGE_BY_GIVE[String(STONES.dustId)] || []));
    }
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">強化要「' + crystal + '＋' + powder + '＋金幣」，變更要「' + crystal + '＋金幣」。</div>';

    // 花費完全一樣的石頭合在同一張表
    var costGroups = [];
    STONES.stones.forEach(function (s) {
      var key = JSON.stringify(s.steps.map(function (st) { return [st[0], st[1], st[2], st[4], st[5], st[6]]; }));
      var g = costGroups.filter(function (x) { return x.key === key; })[0];
      if (g) g.stones.push(s); else costGroups.push({ key: key, stones: [s] });
    });
    costGroups.forEach(function (g) {
      html += '<div class="section-title">強化花費 <span class="count">' + g.stones.map(function (s) { return escapeHtml(s.name); }).join('、') + '</span></div>';
      html += stoneCostTableHtml(g.stones[0]);
    });
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">每一列是「強化到那一階」要的東西，失敗也照扣。標「稀有」的那幾階有機會抽到紅字能力（見下表）。' +
      '「變更一次」是重抽那一階能力的花費。「照成功率平均」是把失敗重試也算進去的期望值。</div>';

    html += '<div class="section-title">會抽到什麼能力</div>';
    html += stoneAbilityTableHtml();
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">格子裡是每強化成功一次（或每變更一次）抽到那種能力的機率；有標階數的代表只有那幾階是那個機率。' +
      '紅字的能力只有那幾階抽得到。同一種能力可以重複抽到，數值會加在一起。</div>';

    html += '<div class="section-title">抽到之後的數值</div>';
    html += stoneBandsTableHtml();
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">先照機率抽一段，再從那一段裡平均抽一個數字。用固定券變更時重抽的就是這個。</div>';

    var tickets = stoneTicketsHtml();
    if (tickets) {
      html += '<div class="section-title">相關的名品館道具</div>' + tickets;
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">身上沒有券的時候，遊戲會直接用當下的名品館價格扣金幣現買。</div>';
    }
    $detail.innerHTML = html;
  }
  // 物品頁：鑲嵌石的材料、可以打碎的寶石、兩張名品館的券
  function stoneSectionHtml(id) {
    if (!STONES || !STONES.stones) return '';
    var num = Number(id), body = '';
    var col = function (idx) { return STONES.stones.reduce(function (a, s) { return a.concat(s.steps.map(function (st) { return st[idx]; })); }, []); };
    var range = function (idx) { var v = col(idx); return Math.min.apply(null, v) + '~' + Math.max.apply(null, v); };
    var yieldedBy = STONES.decompose.some(function (d) { return d[1].some(function (y) { return y[0] === num; }); });
    if (num === STONES.crystalId) body += '鑲嵌石的材料：強化每一階要 ' + range(0) + ' 個，變更一次要 ' + range(5) + ' 個。';
    else if (num === STONES.powderId) body += '鑲嵌石的材料：強化每一階要 ' + range(1) + ' 個（變更不用）。';
    else if (num === STONES.dustId) body += '本身不能直接拿來強化鑲嵌石，要先找 NPC 換成 ' + itemChip(STONES.crystalId) + '（見上面的 NPC 兌換）。';
    if (yieldedBy) body += '<div style="margin:8px 0 6px;">取得方式：在鑲嵌石畫面的「分解」分頁把寶石打碎。</div>' + stoneDecomposeTableHtml(num);
    var dec = STONES.decompose.filter(function (d) { return d[0] === num; })[0];
    if (dec) {
      body += '可以在鑲嵌石畫面的「分解」分頁打碎，每打碎一顆得到：<div class="map-chip-row" style="margin-top:6px;">' +
        dec[1].map(function (y) { return itemChip(y[0], null, stoneYieldText(y)); }).join('') + '</div>';
    }
    Object.keys(STONES.tickets || {}).forEach(function (k) {
      if (STONES.tickets[k] === num && STONE_TICKET_NOTE[k]) body += STONE_TICKET_NOTE[k]();
    });
    if (!body) return '';
    return '<div class="section-title">鑲嵌石</div><div style="font-size:13px;line-height:1.9;">' + body + '</div>' + stoneGuideLinkHtml();
  }

  // ---------- 光環／時裝強化／哈比兔大富翁（2026-10-10 新增；update_data.py build_aura()／build_costume()／build_marble()）----------
  // 三份資料的欄位跟遊戲規則都寫在那三個 build 函式的說明裡，這裡只負責排版。
  var AURA = window.AURA || null;
  var COSTUME = window.COSTUME || null;
  var MARBLE = window.MARBLE || null;
  function sysPct(p) { return (Math.round(p * 100) / 100) + "%"; }
  function sysNote(text) { return '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + text + '</div>'; }
  function sysNpcText(npc) {
    if (!npc || !npc.name) return '';
    return '「' + escapeHtml(npc.name) + '」（' + npc.towns.map(function (t) { return escapeHtml(townName(t)); }).join('、') + '）';
  }
  function sysChipRow(ids) {
    return '<div class="map-chip-row">' + ids.map(function (x) { return Array.isArray(x) ? itemChip(x[0], x[1]) : itemChip(x); }).join('') + '</div>';
  }
  // 名品館有賣的那幾樣列成一張價格表（沒有就不畫）
  function sysMallTableHtml(ids) {
    var rows = ids.filter(function (id) { return MALL_INDEX.items[String(id)]; });
    if (!rows.length) return '';
    var html = '<div class="section-title">相關的名品館道具</div><table class="dtable"><thead><tr><th>道具</th><th>名品館價格</th></tr></thead><tbody>';
    rows.forEach(function (id) {
      var m = MALL_INDEX.items[String(id)];
      html += itemLinkRow(id, '<td data-mall-points="' + m.points + '">' + mallNowHtml(m.points) + (m.pack ? '<span class="group-tag">一次 ' + m.pack + ' 個</span>' : '') + '</td>');
    });
    return html + '</tbody></table>';
  }
  function sysGuideLinkHtml(kind, label) {
    return '<div style="margin-top:8px;"><span class="name-link" data-goto-sys="' + kind + '" style="cursor:pointer;">' + label + ' →</span></div>';
  }
  function sysOldDataHtml(title) {
    return backButtonHtml() + '<h2 style="margin-top:0;">' + title + '</h2><div class="empty-note">資料檔是舊版，請重新執行 update_data.py。</div>';
  }

  // ----- ✨ 光環 -----
  var AURA_TIER_LABEL = ["一般", "G", "DG", "XG"];
  var AURA_STATS = [["atk", "攻擊"], ["magic", "魔法"], ["def", "防禦"], ["crit", "必殺"], ["eva", "迴避"], ["hit", "命中"], ["atkSpeed", "攻速"], ["moveSpeed", "移速"]];
  function auraTierLabel(t) { return AURA_TIER_LABEL[t] || ("第 " + (t + 1) + " 階"); }
  function auraOptionText(kind, o) {
    var k = AURA.kinds[String(kind)] || { name: "#" + kind };
    return o.min + '~' + o.max + (k.pct ? '%' : '');
  }
  // 放 powder 個粉末（scroll：有沒有用卷軸）時，做出 0～N 條屬性的機率
  function auraCountChances(powder, scroll) {
    if (AURA.soul.scroll.step != null) {
      var soul = AURA.soul, weights = soul.countWeights.slice(), last = weights.length - 1;
      var step = scroll ? soul.scroll.step : 1, first = 0;
      for (var amount = soul.minPowder; amount < Math.floor(powder); amount++) {
        while (first < last && weights[first] <= 0) first++;
        if (first >= last) break;
        var moved = Math.min(step, weights[first]);
        weights[first] = weights[first] - moved < 1e-9 ? 0 : weights[first] - moved;
        for (var j = first + 1; j <= last; j++) weights[j] += moved / (last - first);
      }
      var sum = weights.reduce(function (a, b) { return a + b; }, 0) || 1;
      return weights.map(function (value) { return value / sum * 100; });
    }
    var s = AURA.soul, r = Math.floor(powder * (scroll ? s.scroll.mult : 1)) / s.minPowder;
    var w = s.countWeights.map(function (x, i) { return x * Math.pow(r, i); });
    var total = w.reduce(function (a, b) { return a + b; }, 0) || 1;
    return w.map(function (x) { return x / total * 100; });
  }
  function showAuraGuide() {
    currentDetail = null;
    if (!AURA || !AURA.tiers) { $detail.innerHTML = sysOldDataHtml("✨ 光環"); return; }
    var s = AURA.soul, tiers = AURA.tiers, maxRefine = AURA.books[0] ? AURA.books[0].refine : REFINE_MAX;
    var powder = escapeHtml(stoneItemName(s.powder)), maxCount = s.countWeights.length - 1;
    var refineMat = AURA.refine[0] && AURA.refine[0].steps[0] ? AURA.refine[0].steps[0].material : null;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">✨ 光環</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・光環是一件<b>裝備</b>，穿在裝備欄最後一格「光環」，要 <b>Lv' + (tiers[0].minLv || 0) + '</b> 才能穿，所有職業都能用。<br>' +
      '・共 ' + tiers.length + ' 階：' + tiers.map(function (t) { return escapeHtml(stoneItemName(t.id)); }).join(' → ') + '。<br>' +
      '・<b>精煉</b>（裝備 → 加工 → 精煉）：只吃' + (refineMat ? '「' + escapeHtml(stoneItemName(refineMat)) + '」' : '材料') + '，不用金幣；失敗會掉階，但<b>不會爆</b>。<br>' +
      '・<b>G 化</b>：精煉到 +' + maxRefine + ' 之後找 ' + sysNpcText(AURA.npc) + ' 升一階，<b>失敗整件光環會消失</b>。<br>' +
      '・<b>靈魂結晶</b>：同一個 NPC 用「' + powder + '」做結晶，鑲進光環的空欄，結晶上的屬性就加在身上。每件光環有 ' +
      AURA.slots.min + '~' + AURA.slots.max + ' 個欄位（依裝備分別設定；G 化可保留原有欄數）。' +
      '</div>';

    if (AURA.slotRules) {
      html += '<div class="section-title">各光環的結晶欄數</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>光環</th><th>新取得</th><th>含 G 化保留</th></tr></thead><tbody>';
      tiers.forEach(function (tier) {
        var rule = AURA.slotRules[String(tier.id)];
        if (!rule) return;
        html += '<tr><td>' + itemChip(tier.id) + '</td><td>' + rule.min + '~' + rule.max + '</td><td>' + rule.heldMin + '~' + rule.heldMax + '</td></tr>';
      });
      html += '</tbody></table></div>';
    }

    html += '<div class="section-title">相關道具（點進去看取得方式）</div>';
    var matIds = tiers.map(function (t) { return t.id; });
    if (refineMat) matIds.push(refineMat);
    matIds.push(s.powder, s.scroll.item);
    s.colors.forEach(function (c) { matIds.push(c.item); });
    s.colors.forEach(function (c) { matIds.push(c.enhancer); });
    AURA.books.forEach(function (b) { matIds.push(b.item); });
    html += sysChipRow(matIds);

    html += '<div class="section-title">各階基本能力</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>光環</th>' +
      AURA_STATS.map(function (c) { return '<th>' + c[1] + '</th>'; }).join('') + '<th>增傷</th><th>精煉每 1 倍</th></tr></thead><tbody>';
    tiers.forEach(function (t) {
      var g = t.refineGain || {};
      html += itemLinkRow(t.id, AURA_STATS.map(function (c) { return '<td>' + (t[c[0]] ? '+' + t[c[0]] : '－') + '</td>'; }).join('') +
        '<td>' + (t.dmgDealtPct ? '+' + t.dmgDealtPct + '%' : '－') + '</td><td>攻魔防各 +' + (g.atk || 0) + '</td>');
    });
    html += '</tbody></table></div>';

    html += '<div class="section-title">精煉：成功率／材料／加成</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>精煉</th><th>' +
      (refineMat ? escapeHtml(stoneItemName(refineMat)) : '材料') + '</th><th>失敗</th>' +
      tiers.map(function (t) { return '<th>' + auraTierLabel(t.tier) + ' 成功率</th>'; }).join('') +
      tiers.map(function (t) { return '<th>' + auraTierLabel(t.tier) + ' 累計加成</th>'; }).join('') + '</tr></thead><tbody>';
    var stoneSum = 0;
    for (var lv = 1; lv <= maxRefine; lv++) {
      var st0 = AURA.refine[0].steps[lv - 1];
      if (!st0) break;
      stoneSum += st0.count;
      html += '<tr><td><b>+' + (lv - 1) + ' → +' + lv + '</b></td><td>×' + st0.count + '</td><td>' + (st0.failKind ? '掉 ' + st0.failDrop + ' 階' : '不掉') + '</td>';
      tiers.forEach(function (t) {
        var st = (AURA.refine[t.tier] || { steps: [] }).steps[lv - 1];
        html += '<td>' + (st ? '<span class="rate' + (st.success < 50 ? ' low' : '') + '">' + st.success + '%</span>' : '－') + '</td>';
      });
      tiers.forEach(function (t) {
        var gain = Math.floor(((t.refineGain || {}).atk || 0) * REFINE_MULT[lv]);
        html += '<td style="font-size:12.5px;">攻魔防 +' + gain + (t.dmgDealtPct > 0 && REFINE_PCT_STEP[lv] ? '・增傷 +' + REFINE_PCT_STEP[lv] + '%' : '') + '</td>';
      });
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    html += sysNote('一次都沒失敗的話，+0 衝到 +' + maxRefine + ' 共要 ' + stoneSum + ' 個。「掉 N 階」是失敗後精煉值往下掉幾階。增傷的精煉加成只有本身就有增傷的光環（G 以上）才有。');

    html += '<div class="section-title">G 化（升階）</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>升階</th><th>條件</th><th>融合書</th><th>材料</th><th>金幣</th><th>成功率</th></tr></thead><tbody>';
    AURA.books.forEach(function (b) {
      var from = tiers.filter(function (t) { return t.tier === b.tier; })[0];
      if (!from) return;
      html += '<tr><td style="white-space:nowrap;">' + auraTierLabel(b.tier) + ' → <b>' + auraTierLabel(b.tier + 1) + '</b></td><td>精煉 +' + b.refine + '</td>' +
        '<td>' + itemChip(b.item, 1) + '</td><td>' + b.mats.map(function (m) { return itemChip(m[0], m[1]); }).join('') + '</td>' +
        '<td>' + bigNumHtml(b.gold) + '</td><td><span class="rate">' + Math.min(b.rate, 90) + '%</span></td></tr>';
    });
    html += '</tbody></table></div>';
    html += sysNote('<b style="color:var(--bad, #c0392b);">G 化失敗整件光環直接消失</b>（連鑲在上面的結晶一起），融合書、材料、金幣也照扣。' +
      '成功的話換成下一階、精煉值歸 0，鑲著的結晶會跟著留下來。');

    html += '<div class="section-title">靈魂結晶：製作</div>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・一次最少放 ' + fmtNum(s.minPowder) + ' 個' + powder + '，製作費＝粉末數 × ' + fmtNum(s.powderFee) + ' 金幣（' + fmtNum(s.minPowder) + ' 個就是 ' + bigNumHtml(s.minPowder * s.powderFee) + '）。<br>' +
      '・<b>粉末放越多，屬性條數越多</b>（0～' + maxCount + ' 條，0 條就是空的結晶）。勾「' + escapeHtml(stoneItemName(s.scroll.item)) + '」會消耗 1 張，每多放 1 個粉末，會把最低條數的權重往較高條數平均移轉；使用卷軸時每次移轉 ' + s.scroll.step + '，不用卷軸時每次移轉 1，製作費不變。<br>' +
      '・<b>顏色</b>：' + s.colors.length + ' 色各 ' + s.colorPct + '%。放增強劑的話那一色每個 +' + s.enhancerPct + '%，放滿 ' + s.enhancerMax + ' 個必定出那一色。<br>' +
      '・每一條屬性從那個顏色的清單裡<b>平均抽一種</b>（同一種可以重複抽到），數值在範圍內平均抽。' +
      '</div>';
    var amounts = [1, 2, 3, 5, 10, 20].map(function (m) { return s.minPowder * m; });
    html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>粉末</th><th>製作費</th>';
    for (var n = 0; n <= maxCount; n++) html += '<th>' + n + ' 條</th>';
    html += '<th>用卷軸時 ' + maxCount + ' 條</th></tr></thead><tbody>';
    amounts.forEach(function (amt) {
      var ch = auraCountChances(amt, false), chScroll = auraCountChances(amt, true);
      html += '<tr><td><b>' + fmtNum(amt) + '</b></td><td>' + bigNumHtml(amt * s.powderFee) + '</td>' +
        ch.map(function (p) { return '<td>' + sysPct(p) + '</td>'; }).join('') + '<td>' + sysPct(chScroll[maxCount]) + '</td></tr>';
    });
    html += '</tbody></table></div>';

    html += '<div class="section-title">靈魂結晶：各顏色會出的屬性</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>屬性</th>' +
      s.colors.map(function (c) { return '<th><span class="name-link" data-goto-item="' + c.item + '">' + escapeHtml(stoneItemName(c.item).replace(/靈魂結晶$/, '')) + '</span></th>'; }).join('') + '</tr></thead><tbody>';
    var kindOrder = [];
    s.colors.forEach(function (c) { c.options.forEach(function (o) { if (kindOrder.indexOf(o.kind) < 0) kindOrder.push(o.kind); }); });
    kindOrder.sort(function (a, b) { return a - b; });
    kindOrder.forEach(function (kind) {
      var cells = s.colors.map(function (c) { return c.options.filter(function (o) { return o.kind === kind; })[0]; });
      var only = cells.filter(Boolean).length === 1; // 只有一個顏色有的屬性標出來
      html += '<tr><td><b>' + escapeHtml((AURA.kinds[String(kind)] || {}).name || ('#' + kind)) + '</b>' + (only ? ' <span class="group-tag">限定</span>' : '') + '</td>' +
        cells.map(function (o) { return '<td>' + (o ? auraOptionText(kind, o) : '<span style="color:var(--text-faint);">－</span>') + '</td>'; }).join('') + '</tr>';
    });
    html += '<tr><td>每一條抽中某一種</td>' + s.colors.map(function (c) { return '<td>' + sysPct(100 / c.options.length) + '</td>'; }).join('') + '</tr>';
    html += '<tr><td>增強劑</td>' + s.colors.map(function (c) { return '<td>' + itemChip(c.enhancer) + '</td>'; }).join('') + '</tr>';
    html += '</tbody></table></div>';
    html += sysNote('想要標「限定」的屬性就要指定那個顏色。遊戲的製作畫面可以設定「想要的屬性／最低數值」讓它自動做到中為止，沒中的可以勾自動分解。');

    html += '<div class="section-title">靈魂結晶：鑲嵌與分解</div>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・<b>鑲嵌</b>：把結晶鑲進光環的空欄，不用錢。一件光環最多鑲滿它自己的欄數（' + AURA.slots.min + '~' + AURA.slots.max + ' 欄）。<br>' +
      '・<b>拔掉</b>：拔下來的結晶<b>直接消失</b>，不會回到背包。<br>' +
      '・<b>分解</b>：背包裡不要的結晶一顆換回 ' + s.decompose.gives + ' 個' + powder + '，每顆付 ' + bigNumHtml(s.decompose.fee) + ' 金幣。' +
      '</div>';
    html += sysMallTableHtml([refineMat, s.scroll.item].concat(s.colors.map(function (c) { return c.enhancer; })).filter(function (x) { return x != null; }));
    $detail.innerHTML = html;
  }

  // ----- 👗 時裝強化 -----
  // 時裝等級的叫法：照同一組裡第一件的名稱結尾（.EX／.GX／_S…），沒有結尾的就是一般時裝
  function costumeGradeLabel(g) {
    var name = g.items.length ? stoneItemName(g.items[0]) : '';
    var m = /(?:\.(EX|GX)|_(S+))$/.exec(name);
    return (m ? (m[1] || m[2]) + ' 級' : '一般') + (g.clone ? '（克隆）' : '');
  }
  // 各等級時裝分解拿到的結晶數，由多到少排（一樣多的維持原本的等級順序；不能分解的 n = 0 排最後）
  function costumeGradesByCrystals() {
    return COSTUME.grades.map(function (g, i) {
      var d = COSTUME.decompose.filter(function (x) { return x[0] === g.grade; })[0];
      return { g: g, n: d ? d[1] : 0, i: i };
    }).sort(function (a, b) { return b.n - a.n || a.i - b.i; });
  }
  function costumeThreadPct(step, size, count) { return Math.min(count, step.threadMax) * size * 70 / step.threadDiv; }
  function showCostumeGuide() {
    currentDetail = null;
    if (!COSTUME || !COSTUME.smelt) { $detail.innerHTML = sysOldDataHtml("👗 時裝強化"); return; }
    var crystal = escapeHtml(stoneItemName(COSTUME.crystal)), powder = escapeHtml(stoneItemName(COSTUME.powder));
    var maxStep = COSTUME.smelt.length, cp = COSTUME.compose, spin = COSTUME.spin;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">👗 時裝強化</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・NPC：' + sysNpcText(COSTUME.npc) + '，有強化／繼承／分解／合成／兌換五個分頁。<br>' +
      '・對象是「時裝」：裝備欄的分離型（帽子／上衣／下褲／鞋子）和一件式套裝。時裝不能用一般的精煉和發條，只能在這裡強化。<br>' +
      '・<b>強化</b>：最高 +' + maxStep + '，吃「' + crystal + '」＋金幣；可以另外放「閃亮線團」提高成功率。失敗不會爆，但從 +' +
      (COSTUME.smelt.filter(function (x) { return x.failDrop === 0; }).length) + ' 往上衝開始，失敗會掉階。<br>' +
      (COSTUME.cloth ? '・會掉階的那幾階可以勾「' + escapeHtml(stoneItemName(COSTUME.cloth)) + '」：每次用「會掉幾階」個，失敗就<b>不掉階</b>（成功失敗都會扣）。<br>' : '') +
      '・強化加的是<b>攻擊／魔法／防禦</b>（三項同一個數字）和<b>增傷 %</b>，等級越高的時裝加越多（見下面的加成表）。' +
      '</div>';

    html += '<div class="section-title">相關道具（點進去看取得方式）</div>';
    html += sysChipRow([COSTUME.crystal, COSTUME.powder].concat(COSTUME.threads.map(function (t) { return t[0]; })).concat([COSTUME.exBox.item, cp.box])
      .concat(COSTUME.cloth ? [COSTUME.cloth] : []));
    if (MARBLE && !MARBLE.jackpots) html += sysGuideLinkHtml("marble", "時裝本體可以從哈比兔大富翁的寶箱開出，看大富翁說明");

    html += '<div class="section-title">強化：成功率與花費</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>強化</th><th>成功率</th><th>' +
      crystal + '</th><th>金幣</th><th>失敗</th>' +
      COSTUME.threads.map(function (t) { return '<th>' + escapeHtml(stoneItemName(t[0]).replace(/^閃亮/, '')) + '每個</th>'; }).join('') +
      '<th>線團上限</th><th>放滿大線團</th></tr></thead><tbody>';
    var sum = [0, 0];
    COSTUME.smelt.forEach(function (st, i) {
      var base = st.ratePpm / 10000, bigSize = Math.max.apply(null, COSTUME.threads.map(function (t) { return t[1]; }));
      sum[0] += st.crystals; sum[1] += st.fee;
      html += '<tr><td><b>+' + i + ' → +' + (i + 1) + '</b></td><td><span class="rate' + (base < 50 ? ' low' : '') + '">' + sysPct(base) + '</span></td>' +
        '<td>×' + st.crystals + '</td><td>' + bigNumHtml(st.fee) + '</td><td>' + (st.failDrop ? '掉 ' + st.failDrop + ' 階' : '不掉') + '</td>' +
        COSTUME.threads.map(function (t) { return '<td>+' + sysPct(costumeThreadPct(st, t[1], 1)) + '</td>'; }).join('') +
        '<td>' + st.threadMax + ' 個</td><td><span class="rate">' + sysPct(Math.min(100, base + costumeThreadPct(st, bigSize, st.threadMax))) + '</span></td></tr>';
    });
    html += '<tr><td colspan="2">一次都沒失敗</td><td>×' + sum[0] + '</td><td>' + bigNumHtml(sum[1]) + '</td><td colspan="' + (COSTUME.threads.length + 3) + '">－</td></tr>';
    html += '</tbody></table></div>';
    html += sysNote('線團一次只能放一種，放幾個加幾次，超過「線團上限」的不會多算；成功率最高 100%。結晶、金幣、線團不管成功失敗都會扣。');

    html += '<div class="section-title">強化加成（累計）</div><div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>強化</th>' +
      COSTUME.grades.map(function (g) { return '<th>' + escapeHtml(costumeGradeLabel(g)) + '<br><span style="font-weight:400;font-size:11.5px;">' + g.items.length + ' 件</span></th>'; }).join('') + '</tr></thead><tbody>';
    for (var lv = 1; lv <= maxStep; lv++) {
      html += '<tr><td><b>+' + lv + '</b></td>' + COSTUME.grades.map(function (g) {
        var s = g.steps[lv];
        return '<td style="font-size:12.5px;">' + (s ? '攻魔防 +' + s[0] + (s[1] ? '・增傷 +' + s[1] + '%' : '') : '－') + '</td>';
      }).join('') + '</tr>';
    }
    html += '<tr><td>例如</td>' + COSTUME.grades.map(function (g) { return '<td>' + itemChip(g.items[0]) + '</td>'; }).join('') + '</tr>';
    html += '</tbody></table></div>';
    html += sysNote('每一格是強化到那一階時「總共」多的能力（不是那一階單獨加的）。時裝本身的基本能力請點進物品頁看。');

    html += '<div class="section-title">繼承</div>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・把一件時裝的強化值整個搬到另一件：兩件要<b>同等級、同部位</b>（克隆裝只能對克隆裝），而且來源的強化值要比較高；來源那件不能穿在身上。<br>' +
      '・繼承必定成功，<b>來源那件會消失</b>，只收金幣：' +
      COSTUME.smelt.map(function (st, i) { return '<span style="white-space:nowrap;">+' + (i + 1) + '：' + bigNumHtml(st.inheritFee) + '</span>'; }).join('、') + '。' +
      '</div>';

    html += '<div class="section-title">分解</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>時裝等級</th><th>分解一件拿到 ' + crystal + '</th></tr></thead><tbody>';
    costumeGradesByCrystals().forEach(function (x) {
      html += '<tr><td><b>' + escapeHtml(costumeGradeLabel(x.g)) + '</b></td><td>' + (x.n ? '×' + x.n + '（有強化過的再多拿「強化值」個，例如 +5 就是 ×' + (x.n + 5) + '）' : '不能分解') + '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += sysNote('穿在身上的時裝不能分解。');

    html += '<div class="section-title">兌換／合成／寶石提煉</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>項目</th><th>要交出</th><th>拿到</th></tr></thead><tbody>';
    html += '<tr><td><b>兌換</b></td><td>' + itemChip(COSTUME.powder, COSTUME.powderPerCrystal) + '</td><td>' + itemChip(COSTUME.crystal, 1) + '</td></tr>';
    html += '<tr><td><b>兌換</b></td><td>' + itemChip(COSTUME.crystal, COSTUME.exBox.crystals) + '</td><td>' + itemChip(COSTUME.exBox.item, 1) + '</td></tr>';
    var cpGrade = COSTUME.grades.filter(function (g) { return g.grade === cp.grade; })[0];
    html += '<tr><td><b>合成</b><br><span class="rate' + (cp.rate < 50 ? ' low' : '') + '">' + cp.rate + '%</span></td><td>' + (cpGrade ? escapeHtml(costumeGradeLabel(cpGrade)) : '指定等級的') + '時裝 ×' + cp.parts + '（不能是穿著的）' +
      itemChip(COSTUME.crystal, cp.crystals) + '<span class="map-chip">金幣 ' + bigNumHtml(cp.fee) + '</span></td><td>成功：' + itemChip(cp.box, 1) +
      '<br>失敗：' + itemChip(cp.fail.item, cp.fail.min + '~' + cp.fail.max) + '</td></tr>';
    var outTotal = spin.outs.reduce(function (a, o) { return a + o[1]; }, 0) || 1;
    html += '<tr><td><b>寶石提煉</b></td><td>' + spin.mats.map(function (m) { return itemChip(m[0], m[1]); }).join('') +
      '<span class="map-chip">金幣 ' + bigNumHtml(spin.fee) + '</span></td><td>' +
      spin.outs.map(function (o) { return itemChip(o[0], null, '<span class="group-tag">' + sysPct(o[1] / outTotal * 100) + '</span>'); }).join('') + '</td></tr>';
    html += '</tbody></table></div>';
    html += sysNote('合成失敗時裝、結晶、金幣都會扣，只補一些粉末。寶石提煉每次必定給一個線團，機率決定是哪一種。');
    $detail.innerHTML = html;
  }

  // ----- 🎲 哈比兔大富翁 -----
  var MARBLE_SQUARE = {
    start: ["🏁", "起點"], gold: ["🪙", "金幣"], gem: ["💎", "寶石"], item: ["🧧", "符咒／福袋"], feed: ["🍖", "寵物食物"],
    sparkle: ["✨", "結晶粉末"], green: ["🟩", "綠寶箱"], blue: ["🟦", "藍寶箱"], red: ["🟥", "紅寶箱"], more: ["🎲", "再擲一次"],
    coupon: ["🎟️", "商城禮卷"], box: ["🎁", "寶箱"]
  };
  // 2026-10-29 遊戲改版：寶箱獎品從時裝（costumes／costumePct）改成大獎（jackpots／jackpotPct），
  // 棋盤上的綠／藍／紅寶箱格合併成「寶箱」格，停到時照 boxSlot 的權重抽是哪一種寶箱。新舊資料格式都支援。
  var MARBLE_PRIZES = MARBLE ? (MARBLE.jackpots || MARBLE.costumes || []) : [];
  var MARBLE_PRIZE_WORD = MARBLE && MARBLE.jackpots ? '大獎' : '時裝';
  function marblePrizePct(b) { return b.jackpotPct != null ? b.jackpotPct : (b.costumePct || 0); }
  // 每擲一次停在各種寶箱的機率（格子比例；新版「寶箱」格再照 boxSlot 權重分給三種寶箱）
  function marbleBoxShare(count, len) {
    var share = {}, slot = MARBLE.boxSlot, slotTotal = 0;
    if (slot && count.box) Object.keys(slot).forEach(function (k) { slotTotal += slot[k]; });
    Object.keys(MARBLE.boxes).forEach(function (k) {
      share[k] = (count[k] || 0) / len + (slotTotal ? count.box / len * (slot[k] || 0) / slotTotal : 0);
    });
    return share;
  }
  function marbleSquareName(k) { return MARBLE_SQUARE[k] ? MARBLE_SQUARE[k][0] + ' ' + MARBLE_SQUARE[k][1] : k; }
  function marblePrizeListHtml(list) {
    var total = list.reduce(function (a, x) { return a + x.weight; }, 0) || 1;
    return list.map(function (x) {
      return itemChip(x.item, x.min === x.max ? x.min : x.min + '~' + x.max, list.length > 1 ? '<span class="group-tag">' + sysPct(x.weight / total * 100) + '</span>' : '');
    }).join('');
  }
  function marbleLapText(i) { return i + 1 < MARBLE.lapMult.length ? '第 ' + (i + 1) + ' 圈' : '第 ' + (i + 1) + ' 圈起'; }
  function showMarbleGuide() {
    currentDetail = null;
    if (!MARBLE || !MARBLE.board) { $detail.innerHTML = sysOldDataHtml("🎲 哈比兔大富翁"); return; }
    var board = MARBLE.board, balloon = escapeHtml(stoneItemName(MARBLE.balloon)), leaked = escapeHtml(stoneItemName(MARBLE.leaked));
    var count = {};
    board.forEach(function (k) { count[k] = (count[k] || 0) + 1; });
    var mall = MALL_INDEX.items[String(MARBLE.balloon)];
    var html = backButtonHtml() + '<h2 style="margin-top:0;">🎲 哈比兔大富翁</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・每擲一次骰子消耗 1 顆「' + balloon + '」，擲 1～' + MARBLE.dice + ' 點，在一圈 ' + board.length + ' 格的棋盤上前進，停在哪一格就拿那一格的獎勵。<br>' +
      '・停在「再擲一次」會免費再擲，不多花氣球。<br>' +
      '・每經過起點一次算完成一圈，並拿到 1 個「' + leaked + '」，可以找' + sysNpcText(MARBLE.exchangeNpc) + '換回氣球。<br>' +
      '・<b>圈數越多，綠／藍寶箱開出' + MARBLE_PRIZE_WORD + '的機率越高</b>：' +
      MARBLE.lapMult.map(function (m, i) { return marbleLapText(i) + ' ×' + m; }).join('、') + '。位置和圈數每個角色各自記錄，<b>不會重置</b>。<br>' +
      '・遊戲裡可以選「連擲」次數，也可以勾氣球不夠時自動用金幣買。' +
      (MARBLE.bonus ? '<br>・<b>每擲滿 ' + fmtNum(MARBLE.bonus.every) + ' 顆氣球</b>額外送 1 個「' + escapeHtml(stoneItemName(MARBLE.bonus.item)) +
        '」（擲骰次數每個角色各自累計，不會重置）。' : '') +
      '</div>';

    if (MARBLE.bonus) html += '<div class="section-title">擲滿 ' + fmtNum(MARBLE.bonus.every) + ' 顆的獎勵</div>' + sysChipRow([MARBLE.bonus.item]);
    html += '<div class="section-title">氣球怎麼來</div>' + sysChipRow([MARBLE.balloon, MARBLE.leaked]);
    if (mall) {
      html += '<table class="dtable" style="margin-top:8px;"><thead><tr><th>道具</th><th>名品館價格</th></tr></thead><tbody>' +
        itemLinkRow(MARBLE.balloon, '<td data-mall-points="' + mall.points + '">' + mallNowHtml(mall.points) + '</td>') + '</tbody></table>';
    }
    html += exchangeTableHtml(leaked + ' 可以換回氣球', (EXCHANGE_BY_GIVE[String(MARBLE.leaked)] || []));

    html += '<div class="section-title">棋盤（從起點開始，共 ' + board.length + ' 格）</div><div class="map-chip-row">' +
      board.map(function (k, i) { return '<span class="map-chip" style="cursor:default;" title="第 ' + (i + 1) + ' 格">' + (i + 1) + '. ' + marbleSquareName(k) + '</span>'; }).join('') + '</div>';

    html += '<div class="section-title">每一種格子的獎勵</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>格子</th><th>格數</th><th>獎勵</th></tr></thead><tbody>';
    var order = ["gold", "coupon", "gem", "item", "feed", "sparkle", "box", "green", "blue", "red", "more", "start"];
    order.filter(function (k) { return count[k]; }).forEach(function (k) {
      var body;
      if (k === "box") {
        var slot = MARBLE.boxSlot || {}, slotTotal = Object.keys(slot).reduce(function (a, x) { return a + slot[x]; }, 0) || 1;
        body = '停到時抽一種寶箱：' + Object.keys(slot).map(function (x) {
          return marbleSquareName(x) + ' <span class="rate">' + sysPct(slot[x] / slotTotal * 100) + '</span>';
        }).join('、') + '。<br>' + Object.keys(MARBLE.boxes).map(function (x) {
          var b = MARBLE.boxes[x], pct = marblePrizePct(b);
          var t = '<div style="margin-top:6px;"><b>' + marbleSquareName(x) + '</b>　' + MARBLE_PRIZE_WORD + '：' + (b.lapScaled
            ? MARBLE.lapMult.map(function (m, i) { return marbleLapText(i) + ' <span class="rate' + (pct * m < 50 ? ' low' : '') + '">' + sysPct(Math.min(100, pct * m)) + '</span>'; }).join('、')
            : '<span class="rate">' + sysPct(pct) + '</span>（不受圈數影響）') + '</div>';
          if (b.ashton && b.ashton.loots.length) t += '<div style="margin-top:4px;">沒開到' + MARBLE_PRIZE_WORD + '時，<span class="rate low">' + sysPct(b.ashton.pct) + '</span> 拿下面其中一樣：</div><div class="map-chip-row" style="margin-top:4px;">' + marblePrizeListHtml(b.ashton.loots) + '</div>';
          if (b.others.length) t += '<div style="margin-top:4px;">其他情況拿下面其中一樣：</div><div class="map-chip-row" style="margin-top:4px;">' + marblePrizeListHtml(b.others) + '</div>';
          return t;
        }).join('');
      } else if (k === "gold") {
        body = '金幣＝氣球當下的名品館價格 × ' + Math.round(MARBLE.gold.min * 100) + '%～' + Math.round(MARBLE.gold.max * 100) + '%（平均抽）';
      } else if (MARBLE.boxes[k]) {
        var b = MARBLE.boxes[k];
        var bp = marblePrizePct(b);
        body = '<b>' + MARBLE_PRIZE_WORD + '</b>：' + (b.lapScaled
          ? MARBLE.lapMult.map(function (m, i) { return marbleLapText(i) + ' <span class="rate' + (bp * m < 50 ? ' low' : '') + '">' + sysPct(bp * m) + '</span>'; }).join('、')
          : '<span class="rate">' + sysPct(bp) + '</span>（不受圈數影響）');
        if (b.others.length) body += '<div style="margin-top:6px;">沒開到' + MARBLE_PRIZE_WORD + '就拿下面其中一樣：</div><div class="map-chip-row" style="margin-top:4px;">' + marblePrizeListHtml(b.others) + '</div>';
      } else if (MARBLE.squares[k]) {
        body = '<div class="map-chip-row">' + marblePrizeListHtml(MARBLE.squares[k]) + '</div>';
      } else {
        body = k === "more" ? '沒有獎勵，免費再擲一次' : '沒有獎勵（經過就算一圈、拿 1 個' + leaked + '）';
      }
      html += '<tr><td style="white-space:nowrap;"><b>' + marbleSquareName(k) + '</b></td><td>' + count[k] + ' 格<br><span style="font-size:11.5px;color:var(--text-faint);">' +
        sysPct(count[k] / board.length * 100) + '</span></td><td style="font-size:12.5px;">' + body + '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += sysNote('「格數」下面的百分比是那種格子佔棋盤的比例，可以當成每擲一次停在上面的大概機率。物品後面的百分比是那一格裡抽中它的機率。');

    // 每顆氣球開出大獎（舊版：時裝）的機率（估算）：停在各種寶箱的機率 × 那種寶箱的機率；停在「再擲一次」等於多一次機會
    var moreBonus = 1 / (1 - (count.more || 0) / board.length);
    var boxShare = marbleBoxShare(count, board.length);
    html += '<div class="section-title">每顆氣球開出' + MARBLE_PRIZE_WORD + '的機率（估算）</div><table class="dtable"><thead><tr><th>圈數</th><th>每顆氣球</th><th>平均幾顆開一件</th></tr></thead><tbody>';
    MARBLE.lapMult.forEach(function (m, i) {
      var p = 0;
      Object.keys(MARBLE.boxes).forEach(function (k) {
        var b = MARBLE.boxes[k];
        p += boxShare[k] * Math.min(100, marblePrizePct(b) * (b.lapScaled ? m : 1)) / 100;
      });
      p *= moreBonus;
      html += '<tr><td><b>' + marbleLapText(i) + '</b></td><td><span class="rate">' + sysPct(p * 100) + '</span></td><td>約 ' + (Math.round(10 / p) / 10) + ' 顆</td></tr>';
    });
    html += '</tbody></table>';
    html += sysNote('用「每一格被停到的機會差不多」估算的，實際會有一點出入。一圈 ' + board.length + ' 格、平均一次走 ' + ((MARBLE.dice + 1) / 2) + ' 格，大約 ' +
      Math.round(board.length / ((MARBLE.dice + 1) / 2)) + ' 顆氣球走完一圈。');

    if (MARBLE_PRIZES.length) {
      html += '<div class="section-title">寶箱會開出的' + MARBLE_PRIZE_WORD + ' <span class="count">(' + MARBLE_PRIZES.length + ')</span></div>';
      html += '<div class="empty-note" style="padding:0 0 10px;">開到' + MARBLE_PRIZE_WORD + '時從下面平均抽一件（每件 ' + sysPct(100 / MARBLE_PRIZES.length) + '），三種寶箱的清單都一樣。</div>';
      html += sysChipRow(MARBLE_PRIZES);
    }
    if (COSTUME && !MARBLE.jackpots) html += sysGuideLinkHtml("costume", "時裝拿到之後怎麼強化，看時裝強化說明");
    $detail.innerHTML = html;
  }

  // ---------- 節慶活動／釣魚活動／限時特賣／情侶（2026-10-27 新增，資料 EVENTS 來自 festival.json／couple.json）----------
  // 日期一律照台灣時間（bundle tw = 8 小時）：rw() 某年某月某日 0 點、iw() 節慶檔期（until 那天不算）、
  // uw() 釣魚活動 = 每月最後一個星期四起 7 天、pw() 特賣 = from 那天起 7 天
  var EVENTS = window.EVENTS || null;
  var EV_DAY = 864e5, EV_TZ = 288e5;
  function evDayStart(y, md) { return Date.UTC(y, md[0] - 1, md[1]) - EV_TZ; }
  function evMd(ms) { var d = new Date(ms + EV_TZ); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
  function evYear(ms) { return new Date(ms + EV_TZ).getUTCFullYear(); }
  function festivalSpan(fe, y) {
    var w = fe.window;
    if (w.lunar) {
      var md = ((EVENTS.lunar[w.lunar] || {}).dates || {})[String(y)];
      if (!md) return null;
      var day = evDayStart(y, md);
      return { from: day - w.before * EV_DAY, until: day + w.after * EV_DAY };
    }
    var wrap = w.until[0] < w.from[0] || (w.until[0] === w.from[0] && w.until[1] <= w.from[1]);
    return { from: evDayStart(y, w.from), until: evDayStart(wrap ? y + 1 : y, w.until) };
  }
  // 現在這一期（進行中）或下一期；農曆節日的日期表沒有的年份就跳過
  function festivalNextSpan(fe, now) {
    var y = evYear(now);
    for (var yy = y - 1; yy <= y + 5; yy++) {
      var s = festivalSpan(fe, yy);
      if (s && now < s.until) return s;
    }
    return null;
  }
  function festivalWhenText(fe) {
    var w = fe.window;
    if (w.lunar) {
      var label = (EVENTS.lunar[w.lunar] || {}).label || w.lunar;
      return '每年' + label + '前 ' + w.before + ' 天～後 ' + (w.after - 1) + ' 天（跟著農曆走）';
    }
    var last = new Date(Date.UTC(2001, w.until[0] - 1, w.until[1] - 1));
    return '每年 ' + w.from[0] + '/' + w.from[1] + '～' + (last.getUTCMonth() + 1) + '/' + last.getUTCDate();
  }
  function saleNextSpan(s, now) {
    var y = evYear(now);
    for (var yy = y - 1; yy <= y + 1; yy++) {
      var from = evDayStart(yy, s.from), until = from + EVENTS.saleDays * EV_DAY;
      if (now < until) return { from: from, until: until };
    }
    return null;
  }
  function fishEventNextSpan(now) {
    var d = new Date(now + EV_TZ), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    for (var i = -1; i <= 1; i++) {
      var yy = y, mm = m + i;
      if (mm < 1) { mm += 12; yy--; } else if (mm > 12) { mm -= 12; yy++; }
      var lastDay = new Date(Date.UTC(yy, mm, 0)), back = (lastDay.getUTCDay() - 4 + 7) % 7;
      var from = Date.UTC(yy, mm - 1, lastDay.getUTCDate() - back) - EV_TZ, until = from + EVENTS.fishEventDays * EV_DAY;
      if (now < until) return { from: from, until: until };
    }
    return null;
  }
  // 「進行中（到 11/20）」或「下一期 10/30～11/20」
  function evSpanBadge(span, now) {
    if (!span) return '';
    if (now >= span.from) return '<span class="group-tag" style="border-color:var(--gold);color:var(--gold-hi);">進行中・到 ' + evMd(span.until - EV_DAY) + '</span>';
    return '<span class="group-tag">下一期 ' + (evYear(span.from) !== evYear(Date.now()) ? evYear(span.from) + '/' : '') + evMd(span.from) + '～' + evMd(span.until - EV_DAY) + '</span>';
  }
  function evTownName(t) { return (EVENTS.towns || {})[String(t)] || townName(t); }
  function evGivesHtml(gives) { return gives.map(function (g) { return itemChip(g[0], g[1] > 1 ? g[1] : null); }).join(''); }
  function festivalOfferLimit(o) { return o.once ? '每角色限 1 次' : o.limit ? '每角色限 ' + o.limit + ' 次' : '不限次數'; }

  function showEventGuide() {
    currentDetail = null;
    if (!EVENTS || !EVENTS.festivals) { $detail.innerHTML = sysOldDataHtml("🎉 節慶活動"); return; }
    var now = Date.now();
    var html = backButtonHtml() + '<h2 style="margin-top:0;">🎉 節慶活動・釣魚活動・限時特賣</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・<b>節慶活動</b>每年固定檔期，期間在<b>野外</b>（副本不算）每打倒一隻怪，都有機率另外掉一個活動代幣（不吃掉落率）。<br>' +
      '・有些活動會讓野外重生的怪有機率換成活動怪（挑等級最接近你打的那隻），活動怪<b>不吃等級差的掉寶懲罰</b>。<br>' +
      '・代幣拿去找活動 NPC 換時裝、禮物箱；標「請求信」的兌換每個活動每天只能換 ' + EVENTS.lettersPerDay + ' 次。活動 NPC 還有用金幣買的「活動特別商店」，每天限購。<br>' +
      '・<b>活動結束時，身上和倉庫裡的代幣、兌換材料、沒有次數限制的兌換品會被收回</b>，記得在結束前用掉。<br>' +
      '・日期都是台灣時間，從那天 0 點開始。' +
      '</div>';

    html += '<div class="section-title">節慶活動 <span class="count">(' + EVENTS.festivals.length + ')</span></div>';
    EVENTS.festivals.forEach(function (fe) {
      var span = festivalNextSpan(fe, now), active = span && now >= span.from;
      html += '<details class="equip-box" style="padding:10px 14px;margin-bottom:8px;"' + (active ? ' open' : '') + '>' +
        '<summary style="cursor:pointer;"><span style="font-weight:700;">' + escapeHtml(fe.name) + '</span> ' + evSpanBadge(span, now) +
        '<span style="font-size:12px;color:var(--text-faint);margin-left:8px;">' + escapeHtml(festivalWhenText(fe)) + '</span></summary>' +
        '<div style="margin-top:10px;font-size:13px;line-height:1.9;">' +
        'NPC：<b>' + escapeHtml(fe.npc) + '</b>（' + escapeHtml(evTownName(fe.townId)) + '）<br>' +
        '代幣：' + itemChip(fe.tokenId) + '野外每隻怪 <span class="rate">' + fe.dropPct + '%</span>';
      if ((fe.monsters || []).length) {
        html += '<br>活動怪（野外重生時 <span class="rate">' + fe.monsterPct + '%</span> 換成其中等級最接近的）：<div class="map-chip-row" style="margin-top:4px;">' +
          fe.monsters.map(function (mid) {
            var mon = MONSTERS[String(mid)];
            return '<span class="map-chip" data-goto-monster="' + mid + '">' + monsterIconHtml(mid, 20) + escapeHtml(mon ? mon.name + ' Lv' + mon.lv : '#' + mid) + '</span>';
          }).join('') + '</div>';
      }
      html += '</div><div class="empty-note" style="padding:8px 0 4px;">兌換：</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>換到</th><th>花費</th><th>限制</th></tr></thead><tbody>';
      fe.offers.forEach(function (o) {
        var cost = [];
        if (o.tokens) cost.push(itemChip(fe.tokenId, o.tokens));
        (o.costs || []).forEach(function (c) { cost.push(itemChip(c[0], c[1])); });
        html += '<tr><td><div class="map-chip-row">' + evGivesHtml(o.gives) + '</div></td><td><div class="map-chip-row">' + cost.join('') + '</div>' +
          (o.letter ? '<span class="group-tag">請求信・每天 ' + EVENTS.lettersPerDay + ' 次</span>' : '') + '</td><td>' + festivalOfferLimit(o) + '</td></tr>';
      });
      html += '</tbody></table></div>';
      if ((fe.shop || []).length) {
        html += '<div class="empty-note" style="padding:8px 0 4px;">活動特別商店（金幣）：</div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>物品</th><th>價格</th><th>每天限購</th></tr></thead><tbody>';
        fe.shop.forEach(function (s) { html += itemLinkRow(s.itemId, '<td>' + bigNumHtml(s.price) + '</td><td>' + s.perDay + ' 個</td>'); });
        html += '</tbody></table></div>';
      }
      html += '</details>';
    });

    var fish = EVENTS.fishEvent;
    if (fish && (fish.tiers || []).length) {
      var fspan = fishEventNextSpan(now);
      html += '<div class="section-title">釣魚活動：' + escapeHtml(fish.name) + ' ' + evSpanBadge(fspan, now) + '</div>' +
        '<div style="font-size:13px;line-height:1.9;">每個月<b>最後一個星期四起 ' + EVENTS.fishEventDays + ' 天</b>。活動期間每釣一竿有 <span class="rate">' + fish.pct + '%</span> 多釣到一個' +
        itemChip(fish.tokenId) + '，身上（含倉庫）集滿數量就能領獎，每期每一段領一次。活動週以外代幣會被收回。</div>' +
        '<table class="dtable" style="margin-top:6px;"><thead><tr><th>集滿</th><th>獎勵</th></tr></thead><tbody>' +
        fish.tiers.map(function (t) { return '<tr><td>' + t.count + ' 個</td><td><div class="map-chip-row">' + evGivesHtml(t.gives) + '</div></td></tr>'; }).join('') +
        '</tbody></table>';
    }

    if ((EVENTS.sales || []).length) {
      html += '<div class="section-title">限時特賣 <span class="count">(' + EVENTS.sales.length + ')</span></div>' +
        '<div style="font-size:13px;line-height:1.9;margin-bottom:6px;">每年固定日期起 <b>' + EVENTS.saleDays + ' 天</b>，' + escapeHtml(EVENTS.saleNpc) +
        '會出現在城鎮賣禮包。價格用名品館點數計算（1 點折合多少金幣每個整點換一次），每期每種禮包限購。</div>';
      EVENTS.sales.forEach(function (s) {
        var span = saleNextSpan(s, now), last = new Date(Date.UTC(2001, s.from[0] - 1, s.from[1] + EVENTS.saleDays - 1));
        html += '<details class="equip-box" style="padding:10px 14px;margin-bottom:8px;"' + (span && now >= span.from ? ' open' : '') + '>' +
          '<summary style="cursor:pointer;"><span style="font-weight:700;">' + escapeHtml(s.name) + '</span> ' + evSpanBadge(span, now) +
          '<span style="font-size:12px;color:var(--text-faint);margin-left:8px;">每年 ' + s.from[0] + '/' + s.from[1] + '～' + (last.getUTCMonth() + 1) + '/' + last.getUTCDate() +
          '・' + escapeHtml(evTownName(s.townId)) + '</span></summary>' +
          '<div style="overflow-x:auto;margin-top:8px;"><table class="dtable"><thead><tr><th>禮包</th><th>內容</th><th>價格</th><th>每期限購</th></tr></thead><tbody>';
        s.packs.forEach(function (p) {
          html += '<tr><td><b>' + escapeHtml(p.name) + '</b></td><td><div class="map-chip-row">' + evGivesHtml(p.gives) + '</div></td>' +
            '<td data-mall-points="' + p.points + '">' + mallNowHtml(p.points) + '</td><td>' + p.limit + ' 個</td></tr>';
        });
        html += '</tbody></table></div></details>';
      });
    }
    if (EVENTS.couple) html += sysGuideLinkHtml("couple", "情侶系統（玫瑰花商店、情人節／七夕活動）另有說明頁");
    $detail.innerHTML = html;
  }

  // 情侶點數換玫瑰：floor(點數 × coefficient[等級] 取到小數兩位)（bundle Ow()）
  function coupleRoses(points, lv) {
    var c = EVENTS.couple.coefficient, r = c[Math.min(lv, c.length - 1)] || 0;
    return Math.floor((points * Math.round(r * 100) + 50) / 100);
  }
  // 技能鑑定（11-08 新增，skillAttrIndex.js SKILL_ATTR）：裝備 iopt 決定用哪個技能池；規則照 bundle（見 update_data.py build_skill_attr）
  var SKILL_ATTR = window.SKILL_ATTR || null;
  function saSkillJob(skillId) { // 技能 id → 所屬職業（SKILL_INDEX 依職業分組）
    var jobs = (SKILL_INDEX && SKILL_INDEX.skills) || {};
    for (var j in jobs) if (jobs[j].some(function (s) { return String(s.id) === String(skillId); })) return j;
    return null;
  }
  function saSkillHtml(skillId) {
    var j = saSkillJob(skillId);
    return j ? skillLinkHtml(j, skillId) : '<span style="opacity:.6;">技能 #' + escapeHtml(String(skillId)) + '</span>';
  }
  function saPoolOf(code) { // iopt 0 = 全職業池（anyJobs 攤平）
    if (Number(code) === 0) return [].concat.apply([], SKILL_ATTR.anyJobs.map(function (c) { return SKILL_ATTR.pools[String(c)] || []; }));
    return SKILL_ATTR.pools[String(code)] || [];
  }
  function saPoolName(code) {
    return Number(code) === 0 ? '全職業' : (SKILL_ATTR.jobNames[String(code)] || '#' + code) + '職業';
  }
  // 等級機率：levels 照權重，超過這個技能上限的權重全部併到上限那一級（bundle Pd()）
  function saLevelChances(cap) {
    var out = [], total = 0;
    SKILL_ATTR.levels.forEach(function (l) {
      if (l[0] <= cap) out.push([l[0], l[1]]); else out[out.length - 1][1] += l[1];
      total += l[1];
    });
    return out.map(function (l) { return [l[0], l[1] / total]; });
  }
  function saPct(p) { return (Math.round(p * 10000) / 100) + '%'; }
  function saPoolTableHtml(code) {
    var pool = saPoolOf(code);
    var total = pool.reduce(function (s, e) { return s + e[2]; }, 0) || 1;
    // 全職業池裡同一個技能可能在好幾個職業池都有，合併機率
    var merged = {}, order = [];
    pool.forEach(function (e) {
      var k = e[0] + ':' + e[1];
      if (!merged[k]) { merged[k] = { id: e[0], cap: e[1], w: 0 }; order.push(k); }
      merged[k].w += e[2];
    });
    var html = '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>技能</th><th>抽到機率</th><th>最高</th><th>等級機率</th></tr></thead><tbody>';
    order.forEach(function (k) {
      var m = merged[k];
      html += '<tr><td>' + saSkillHtml(m.id) + '</td><td>' + saPct(m.w / total) + '</td><td>+' + m.cap + '</td><td style="font-size:12px;">' +
        saLevelChances(m.cap).map(function (l) { return '+' + l[0] + ' ' + saPct(l[1]); }).join('、') + '</td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  function skillAttrItemHtml(eq) {
    if (!SKILL_ATTR || eq.iopt == null) return '';
    var code = eq.iopt, costs = SKILL_ATTR.costs || {};
    var cost = Number(code) === 0 ? fmtNum(costs.any) + ' 金幣（指定職業 ' + fmtNum(costs.pick) + '）' : fmtNum(costs.own) + ' 金幣';
    // 技能名稱在 skillIndex.js（延遲載入），表格等展開時才畫（saFillPool）
    return '<details class="fold-section" data-sa-pool="' + code + '"><summary class="section-title">技能鑑定・' + escapeHtml(saPoolName(code)) + '技能池<span class="fold-hint">點擊展開</span></summary>' +
      '<div class="empty-note" style="padding:0 0 8px;">這件裝備可以找<b>' + escapeHtml((SKILL_ATTR.npc && SKILL_ATTR.npc.name) || '技能鑑定師') + '</b>鑑定出一個技能等級加成，費用 ' + cost + '。' +
      '穿著時，已經學會的那個技能等級會加上去。</div><div class="sa-pool-body"></div>' +
      sysGuideLinkHtml("skillattr", "看技能鑑定完整說明") + '</details>';
  }
  function saFillPool(det) {
    var body = det.querySelector('.sa-pool-body');
    if (!body || body.getAttribute('data-done')) return;
    var code = det.getAttribute('data-sa-pool');
    if (!SKILL_INDEX) {
      body.innerHTML = '<div class="empty-note">技能資料載入中…</div>';
      loadSkillIndex();
      var wait = setInterval(function () { if (SKILL_INDEX) { clearInterval(wait); saFillPool(det); } }, 200);
      return;
    }
    body.setAttribute('data-done', '1');
    body.innerHTML = saPoolTableHtml(code);
  }
  document.addEventListener('toggle', function (e) {
    var det = e.target;
    if (det && det.open && det.getAttribute && det.getAttribute('data-sa-pool') != null) saFillPool(det);
  }, true);
  function showSkillAttrGuide(openCode) {
    currentDetail = null;
    if (!SKILL_ATTR) { $detail.innerHTML = sysOldDataHtml("🔮 技能鑑定"); return; }
    if (!SKILL_INDEX) {
      $detail.innerHTML = '<div class="empty-note">技能資料載入中…</div>';
      loadSkillIndex(function () { showSkillAttrGuide(openCode); });
      return;
    }
    var npc = SKILL_ATTR.npc || {}, costs = SKILL_ATTR.costs || {};
    var levelTotal = SKILL_ATTR.levels.reduce(function (s, l) { return s + l[1]; }, 0) || 1;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">🔮 技能鑑定</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・找<b>' + escapeHtml(npc.name || '技能鑑定師') + '</b>' + ((npc.towns || []).length ? '（' + npc.towns.map(function (t) { return escapeHtml(townName(t)); }).join('、') + '）' : '') +
      '，可以幫<b>有技能池的裝備</b>鑑定出一個「技能 +N」（物品頁有寫用哪個池）。<br>' +
      '・費用：職業專屬池 ' + fmtNum(costs.own) + '；全職業池 ' + fmtNum(costs.any) + '；全職業池可以改成<b>指定職業</b>，只從那一職的池抽，' + fmtNum(costs.pick) + '。<br>' +
      '・先照機率抽技能，再抽等級（下表）；超過那個技能上限的機率全部算在上限那一級。<br>' +
      '・<b>穿著時</b>，把等級加到你<b>已經學會</b>的同名技能上（沒學的不會加），最多加到技能表的最高等級。好幾件同技能會疊加。<br>' +
      '・已鑑定的裝備要用' + (SKILL_ATTR.resetItem ? itemChip(SKILL_ATTR.resetItem) : '技能屬性初始化卷軸') + '（名品館）回到未鑑定，才能再鑑定一次。' +
      '</div>';
    html += '<div class="section-title">等級機率（技能上限 +5 時）</div><table class="dtable"><thead><tr>' +
      SKILL_ATTR.levels.map(function (l) { return '<th>+' + l[0] + '</th>'; }).join('') + '</tr></thead><tbody><tr>' +
      SKILL_ATTR.levels.map(function (l) { return '<td>' + saPct(l[1] / levelTotal) + '</td>'; }).join('') + '</tr></tbody></table>';
    var codes = ['0'].concat(Object.keys(SKILL_ATTR.pools).sort(function (a, b) { return Number(a) - Number(b); }));
    html += '<div class="section-title">技能池 <span class="count">(' + codes.length + ')</span></div>';
    if ((SKILL_ATTR.pickJobs || []).length) {
      html += '<div style="font-size:12.5px;color:var(--text-dim);margin-bottom:6px;">全職業池可以指定的職業：' +
        SKILL_ATTR.pickJobs.map(function (c) { return escapeHtml(SKILL_ATTR.jobNames[String(c)] || '#' + c); }).join('、') + '</div>';
    }
    codes.forEach(function (code) {
      html += '<details class="fold-section" data-sa-pool="' + code + '"' + (String(openCode) === code ? ' open' : '') + '><summary class="section-title">' + escapeHtml(saPoolName(code)) + '技能池' +
        ' <span class="count">(' + Object.keys(saPoolOf(code).reduce(function (o, e) { o[e[0]] = 1; return o; }, {})).length + ' 個技能)</span><span class="fold-hint">點擊展開</span></summary><div class="sa-pool-body"></div></details>';
    });
    $detail.innerHTML = html;
    Array.prototype.forEach.call($detail.querySelectorAll('details[data-sa-pool][open]'), saFillPool);
  }

  // 大樂透（11-04 新增，eventIndex.js EVENTS.lotto）：只寫玩家看得到的規則和獎金表
  function showLottoGuide() {
    currentDetail = null;
    var lt = EVENTS && EVENTS.lotto;
    if (!lt) { $detail.innerHTML = sysOldDataHtml("🎱 大樂透"); return; }
    var html = backButtonHtml() + '<h2 style="margin-top:0;">🎱 ' + escapeHtml(lt.name) + '</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・<b>二轉之後</b>開放，在「日誌 → 活動」分頁打開。<br>' +
      '・從 1～' + lt.max + ' 選 ' + lt.pick + ' 個號碼（可以按「電腦選號」）下注，<b>不用錢</b>；每個角色每期只能下一注。<br>' +
      '・每天一期（台灣時間）：<b>' + lt.closeAt + ' 截止</b>、<b>' + lt.drawAt + ' 開獎</b>。' + lt.closeAt + ' 以後下注算隔天那一期。<br>' +
      '・開獎會開出 ' + lt.pick + ' 個號碼＋1 個特別號。開獎後要回大樂透畫面看開獎、按確認才會領到獎金；<b>沒對獎之前不能下下一期</b>。<br>' +
      '・下注和開獎都要連得上網路。' +
      '</div>';
    html += '<div class="section-title">獎金</div><table class="dtable"><thead><tr><th>獎項</th><th>中幾個號碼</th><th>獎金（金幣）</th></tr></thead><tbody>';
    lt.prizes.slice().sort(function (a, b) { return b.gold - a.gold; }).forEach(function (p) {
      html += '<tr><td>' + escapeHtml(p.name) + '</td><td>' + p.hits + ' 個' + (p.special ? '＋特別號' : '') + '</td><td>' + fmtNum(p.gold) + '</td></tr>';
    });
    html += '</tbody></table>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">只看最好的那一個獎，不會重複領。特別號只用在有寫「＋特別號」的獎項。</div>';
    $detail.innerHTML = html;
  }

  // 戰力（11-04 新增，jobs.js COMBAT_POWER）：戰力 = Σ 能力 × 職業權重；基本戰力到門檻有增益
  var CP_STAT_LABEL = { atk: "攻擊", mag: "魔法", def: "防禦", hit: "命中", eva: "迴避", crit: "必殺", atkSpeed: "攻速", moveSpeed: "移速",
    maxHp: "HP 上限", maxAp: "AP 上限", dmgDealtPct: "增加傷害%", dmgTakenPct: "減少傷害%", dungeonDmgPct: "[副本]增加傷害%" };
  function showCombatPowerGuide() {
    currentDetail = null;
    var cp = window.COMBAT_POWER;
    if (!cp) { $detail.innerHTML = sysOldDataHtml("⚔️ 戰力"); return; }
    var html = backButtonHtml() + '<h2 style="margin-top:0;">⚔️ 戰力</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・戰力＝每項能力 × 職業權重，全部加起來（四捨五入）。角色畫面看得到。<br>' +
      '・<b>基本戰力</b>只算屬性點、裝備、時裝、套裝、精煉、發條、鑑定、靈魂結晶、瑪可、個性、鑲嵌石、圖鑑、寵物、戰寵；' +
      '<b>不算</b>輔助技能、料理、藥水，也不算戰力增益本身。<br>' +
      '・基本戰力到達門檻就有「戰力增益」，只套用達到的最高一檔。' +
      '</div>';
    if ((cp.buffs || []).length) {
      html += '<div class="section-title">戰力增益</div><table class="dtable"><thead><tr><th>基本戰力</th><th>攻擊力・魔法力</th><th>命中・迴避</th><th>移動速度</th><th>掉落率</th></tr></thead><tbody>';
      cp.buffs.slice().sort(function (a, b) { return a.minCp - b.minCp; }).forEach(function (b) {
        var f = function (v, pct) { return v ? '+' + fmtNum(v) + (pct ? '%' : '') : '—'; };
        html += '<tr><td>' + fmtNum(b.minCp) + ' 以上</td><td>' + (b.atk === b.mag ? f(b.atk) : f(b.atk) + '／' + f(b.mag)) + '</td><td>' +
          (b.hit === b.eva ? f(b.hit) : f(b.hit) + '／' + f(b.eva)) + '</td><td>' + f(b.moveSpeed) + '</td><td>' + f(b.dropPct, true) + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    // 權重：大部分欄位每個職業都一樣，只把有差的欄位列成表
    var w = cp.weights || {};
    var ids = Object.keys(w);
    var keys = Object.keys(CP_STAT_LABEL).filter(function (k) { return ids.some(function (id) { return w[id][k] !== undefined; }); });
    var diffKeys = keys.filter(function (k) { return ids.some(function (id) { return w[id][k] !== w[ids[0]][k]; }); });
    var sameKeys = keys.filter(function (k) { return diffKeys.indexOf(k) < 0; });
    if (ids.length) {
      html += '<div class="section-title">職業權重 <span class="count">(' + ids.length + ')</span></div>';
      if (sameKeys.length) {
        html += '<div style="font-size:12.5px;color:var(--text-dim);margin-bottom:6px;">每個職業都一樣：' +
          sameKeys.map(function (k) { return CP_STAT_LABEL[k] + ' ×' + w[ids[0]][k]; }).join('、') + '</div>';
      }
      var jobName = {}, jobOrder = {};
      (window.JOBS || []).forEach(function (j, i) { jobName[j.id] = j.name; jobOrder[j.id] = i; });
      ids.sort(function (a, b) { return (jobOrder[a] === undefined ? 999 : jobOrder[a]) - (jobOrder[b] === undefined ? 999 : jobOrder[b]); });
      html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>職業</th>' +
        diffKeys.map(function (k) { return '<th>' + CP_STAT_LABEL[k] + '</th>'; }).join('') + '</tr></thead><tbody>';
      ids.forEach(function (id) {
        html += '<tr><td>' + escapeHtml(jobName[id] || id) + '</td>' + diffKeys.map(function (k) { return '<td>×' + w[id][k] + '</td>'; }).join('') + '</tr>';
      });
      html += '</tbody></table></div>';
    }
    $detail.innerHTML = html;
  }

  function showCoupleGuide() {
    currentDetail = null;
    var cp = EVENTS && EVENTS.couple;
    if (!cp) { $detail.innerHTML = sysOldDataHtml("💞 情侶"); return; }
    var rose = escapeHtml(stoneItemName(cp.rose)), hours = cp.cap * cp.minutesPerPoint / 60;
    var html = backButtonHtml() + '<h2 style="margin-top:0;">💞 情侶</h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・同一個存檔裡兩個<b>不同性別</b>的角色可以配成情侶（一個角色只能有一個情侶，可以分手）。<br>' +
      '・情侶<b>在隊上</b>時，每 ' + cp.minutesPerPoint + ' 分鐘 +1 情侶點數，最多 ' + fmtNum(cp.cap) + ' 點（約 ' + Math.round(hours / 24 * 10) / 10 + ' 天集滿）。<br>' +
      '・點數可以隨時換成「' + rose + '」：數量＝點數 × 角色等級的係數（下表），換完點數歸零。' +
      cp.events.map(function (e) { return e.name + '期間 ×' + e.roseMult; }).join('、') + '。<br>' +
      '・' + rose + '拿去情侶商店買東西；情侶道具（名品館賣）要情侶在隊上才有效果。' +
      '</div>';

    var lvs = [1, 50, 100, 150, 200, 250, 300].filter(function (lv) { return lv < cp.coefficient.length + 50; });
    html += '<div class="section-title">玫瑰花係數（點數集滿 ' + fmtNum(cp.cap) + ' 點能換幾朵）</div><table class="dtable"><thead><tr><th>角色等級</th><th>係數</th><th>滿點換</th>' +
      cp.events.map(function (e) { return '<th>' + escapeHtml(e.name) + ' ×' + e.roseMult + '</th>'; }).join('') + '</tr></thead><tbody>';
    lvs.forEach(function (lv) {
      var c = cp.coefficient[Math.min(lv, cp.coefficient.length - 1)], n = coupleRoses(cp.cap, lv);
      html += '<tr><td>Lv' + lv + (lv >= cp.coefficient.length - 1 ? ' 以上' : '') + '</td><td>×' + c + '</td><td>' + fmtNum(n) + ' 朵</td>' +
        cp.events.map(function (e) { return '<td>' + fmtNum(Math.round(n * e.roseMult)) + ' 朵</td>'; }).join('') + '</tr>';
    });
    html += '</tbody></table>';

    var cats = [];
    cp.shop.forEach(function (s) { if (cats.indexOf(s.category) === -1) cats.push(s.category); });
    html += '<div class="section-title">情侶商店 <span class="count">(' + cp.shop.length + ')</span></div><div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>物品</th><th>' + rose + '</th><th>分類</th></tr></thead><tbody>';
    cats.forEach(function (cat) {
      cp.shop.filter(function (s) { return s.category === cat; }).forEach(function (s) {
        html += itemLinkRow(s.id, '<td>' + fmtNum(s.price) + '</td><td>' + escapeHtml(cat) + '</td>');
      });
    });
    html += '</tbody></table></div>';
    cp.events.forEach(function (e) {
      html += '<div class="section-title">' + escapeHtml(e.name) + '限定貨架 <span class="count">（' +
        (e.lunar ? '農曆' + escapeHtml(((EVENTS.lunar[e.lunar] || {}).label) || e.name) : e.date[0] + '/' + e.date[1]) + ' 前後幾天）</span></div>' +
        '<table class="dtable"><thead><tr><th>物品</th><th>' + rose + '</th></tr></thead><tbody>' +
        e.shelf.map(function (s) { return itemLinkRow(s.id, '<td>' + fmtNum(s.price) + '</td>'); }).join('') + '</tbody></table>';
    });

    var potions = Object.keys(MALL_INDEX.potions || {}).filter(function (id) { return COUPLE_POTION_TEXT[MALL_INDEX.potions[id].stat]; });
    if (potions.length) {
      html += '<div class="section-title">情侶道具 <span class="count">(' + potions.length + ')</span></div><table class="dtable"><thead><tr><th>道具</th><th>效果</th><th>持續</th></tr></thead><tbody>';
      potions.forEach(function (id) {
        var p = MALL_INDEX.potions[id];
        html += itemLinkRow(id, '<td>' + escapeHtml(potionEffectText(p)) + '</td><td>' + potionDurationText(p.durationMs) + '</td>');
      });
      html += '</tbody></table>' + sysNote('要情侶在隊上才有效果。名品館或情侶商店買得到的，點進去看價格。');
    }
    $detail.innerHTML = html;
  }

  // 物品頁：跟節慶活動／釣魚活動／特賣／情侶有關的物品
  function eventSectionHtml(id) {
    if (!EVENTS) return '';
    var num = Number(id), lines = [], now = Date.now();
    (EVENTS.festivals || []).forEach(function (fe) {
      var tag = '〈' + escapeHtml(fe.name) + '〉（' + escapeHtml(festivalWhenText(fe)) + '）';
      if (fe.tokenId === num) {
        lines.push('節慶活動' + tag + '的代幣：活動期間在野外每打倒一隻怪有 <span class="rate">' + fe.dropPct + '%</span> 掉 1 個，拿去找<b>' +
          escapeHtml(fe.npc) + '</b>（' + escapeHtml(evTownName(fe.townId)) + '）兌換。<b>活動結束會被收回。</b>');
      }
      fe.offers.forEach(function (o) {
        var cost = (o.tokens ? [itemChip(fe.tokenId, o.tokens)] : []).concat((o.costs || []).map(function (c) { return itemChip(c[0], c[1]); }));
        if (o.gives.some(function (g) { return g[0] === num; })) {
          lines.push('節慶活動' + tag + '：找<b>' + escapeHtml(fe.npc) + '</b>用 ' + cost.join('') + (o.letter ? '（請求信，每天 ' + EVENTS.lettersPerDay + ' 次）' : '') +
            ' 換' + (o.gives.length > 1 ? '（一起給：' + evGivesHtml(o.gives) + '）' : '') + '，' + festivalOfferLimit(o) + '。');
        }
        if ((o.costs || []).some(function (c) { return c[0] === num; })) {
          lines.push('用途：節慶活動' + tag + '找<b>' + escapeHtml(fe.npc) + '</b>兌換 ' + evGivesHtml(o.gives) + ' 要用到。');
        }
      });
      (fe.shop || []).forEach(function (s) {
        if (s.itemId === num) lines.push('節慶活動' + tag + '的活動特別商店：' + bigNumHtml(s.price) + ' 金幣，每天限購 ' + s.perDay + ' 個。');
      });
    });
    var fish = EVENTS.fishEvent;
    if (fish && (fish.tiers || []).length) {
      if (fish.tokenId === num) lines.push('釣魚活動〈' + escapeHtml(fish.name) + '〉（每月最後一個星期四起 ' + EVENTS.fishEventDays + ' 天）：每釣一竿 <span class="rate">' + fish.pct + '%</span> 多釣到 1 個，集滿 ' +
        fish.tiers.map(function (t) { return t.count; }).join('／') + ' 個各領一次獎。活動週以外會被收回。');
      fish.tiers.forEach(function (t) {
        if (t.gives.some(function (g) { return g[0] === num; })) lines.push('釣魚活動〈' + escapeHtml(fish.name) + '〉：活動期間集滿 ' + t.count + ' 個' + itemChip(fish.tokenId) + '領取（每期一次）。');
      });
    }
    (EVENTS.sales || []).forEach(function (s) {
      s.packs.forEach(function (p) {
        if (p.gives.some(function (g) { return g[0] === num; })) {
          lines.push('限時特賣〈' + escapeHtml(s.name) + '〉（每年 ' + s.from[0] + '/' + s.from[1] + ' 起 ' + EVENTS.saleDays + ' 天，' + escapeHtml(EVENTS.saleNpc) + '・' + escapeHtml(evTownName(s.townId)) +
            '）：「' + escapeHtml(p.name) + '」<span data-mall-points="' + p.points + '">' + mallNowHtml(p.points) + '</span>，每期限購 ' + p.limit + ' 個，內容 ' + evGivesHtml(p.gives) + '。');
        }
      });
    });
    var cp = EVENTS.couple, nEvent = lines.length;
    if (cp) {
      if (cp.rose === num) { lines.push('情侶點數換來的（情侶在隊上每 ' + cp.minutesPerPoint + ' 分鐘 +1 點），用來買情侶商店的東西。'); }
      cp.shop.forEach(function (s) {
        if (s.id === num) { lines.push('情侶商店（' + escapeHtml(s.category) + '）：' + itemChip(cp.rose, s.price) + '。'); }
      });
      cp.events.forEach(function (e) {
        e.shelf.forEach(function (s) {
          if (s.id === num) { lines.push('情侶商店的' + escapeHtml(e.name) + '限定貨架（只在' + escapeHtml(e.name) + '前後幾天出現）：' + itemChip(cp.rose, s.price) + '。'); }
        });
      });
    }
    if (!lines.length) return '';
    var nCouple = lines.length - nEvent;
    return '<div class="section-title">' + (nEvent && nCouple ? '節慶活動・特賣・情侶' : nCouple ? '情侶' : '節慶活動・特賣') + '</div>' +
      '<div style="font-size:13px;line-height:2;">' + lines.join('<br>') + '</div>' +
      (nEvent ? sysGuideLinkHtml("events", "看節慶活動・特賣完整說明") : '') +
      (nCouple ? sysGuideLinkHtml("couple", "看情侶系統說明") : '');
  }
  // 物品頁：三個系統的關鍵道具下面放一個連到說明頁的連結
  function sysSectionHtml(id) {
    var num = Number(id), html = '';
    function has(list) { return list.indexOf(num) >= 0; }
    if (AURA && AURA.tiers) {
      var s = AURA.soul, ids = AURA.tiers.map(function (t) { return t.id; }).concat([s.powder, s.scroll.item]);
      s.colors.forEach(function (c) { ids.push(c.item, c.enhancer); });
      AURA.books.forEach(function (b) { ids.push(b.item); });
      AURA.refine.forEach(function (g) { g.steps.forEach(function (st) { ids.push(st.material); }); });
      if (has(ids)) {
        var auraNote = '';
        var fromBook = AURA.books.filter(function (b) {
          var src = AURA.tiers.filter(function (t) { return t.tier === b.tier; })[0];
          return src && src.next === num;
        })[0];
        if (s.colors.some(function (c) { return c.item === num; })) {
          auraNote = '取得方式：找' + sysNpcText(AURA.npc) + '用' + itemChip(s.powder, s.minPowder + ' 個以上') + '製作（顏色隨機，可以放增強劑指定）。';
        } else if (num === s.powder) {
          auraNote = '把不要的靈魂結晶拿去分解，一顆換回 ' + s.decompose.gives + ' 個（每顆付 ' + bigNumHtml(s.decompose.fee) + ' 金幣）。';
        } else if (fromBook) {
          auraNote = '取得方式：把上一階的光環精煉到 +' + fromBook.refine + '，找' + sysNpcText(AURA.npc) + ' G 化（' + Math.min(fromBook.rate, 90) + '%，失敗整件消失）。';
        }
        html += '<div class="section-title">光環</div>' + (auraNote ? '<div style="font-size:13px;line-height:1.9;">' + auraNote + '</div>' : '') +
          sysGuideLinkHtml("aura", "這是光環系統的道具，看光環完整說明");
      }
    }
    if (COSTUME && COSTUME.smelt) {
      var cids = [COSTUME.crystal, COSTUME.powder, COSTUME.exBox.item, COSTUME.compose.box, COSTUME.cloth].concat(COSTUME.threads.map(function (t) { return t[0]; }));
      var isCostume = COSTUME.grades.some(function (g) { return g.items.indexOf(num) >= 0; });
      if (has(cids) || isCostume) {
        var cp = COSTUME.compose, npcText = sysNpcText(COSTUME.npc), cNote = '';
        var cpGrade = COSTUME.grades.filter(function (g) { return g.grade === cp.grade; })[0];
        if (num === cp.box) {
          cNote = '取得方式：找' + npcText + '做<b>合成</b>，交出 ' + (cpGrade ? escapeHtml(costumeGradeLabel(cpGrade)) : '') + '時裝 ×' + cp.parts + '（不能是穿著的）＋' +
            itemChip(COSTUME.crystal, cp.crystals) + '＋' + bigNumHtml(cp.fee) + ' 金幣，成功率 <span class="rate low">' + cp.rate + '%</span>。' +
            '失敗材料全扣，只補' + itemChip(cp.fail.item, cp.fail.min + '~' + cp.fail.max) + '。';
        } else if (num === COSTUME.exBox.item) {
          cNote = '取得方式：找' + npcText + '<b>兌換</b>，' + itemChip(COSTUME.crystal, COSTUME.exBox.crystals) + '換 1 個。';
        } else if (num === COSTUME.crystal) {
          cNote = '取得方式（都找' + npcText + '）：<br>・<b>分解</b>時裝：' + costumeGradesByCrystals().map(function (x) {
            return x.n ? escapeHtml(costumeGradeLabel(x.g)) + ' ×' + x.n : null;
          }).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).join('、') + '（強化過的再加強化值）。<br>' +
            '・<b>兌換</b>：' + itemChip(COSTUME.powder, COSTUME.powderPerCrystal) + '換 1 個。';
        } else if (num === COSTUME.powder) {
          cNote = '取得方式：' + (MARBLE ? '哈比兔大富翁的格子和寶箱；' : '') + '時裝合成失敗時補 ' + cp.fail.min + '~' + cp.fail.max + ' 個。' +
            COSTUME.powderPerCrystal + ' 個可以找' + npcText + '換成 1 個' + itemChip(COSTUME.crystal) + '。';
        } else if (num === COSTUME.cloth) {
          cNote = '用途：找' + npcText + '<b>強化</b>時裝時勾選，這一階失敗就不掉階；每次用的數量＝這一階失敗會掉幾階（成功失敗都會扣）。';
        } else if (!isCostume) {
          var out = COSTUME.spin.outs.filter(function (o) { return o[0] === num; })[0];
          var total = COSTUME.spin.outs.reduce(function (a, o) { return a + o[1]; }, 0) || 1;
          if (out) {
            cNote = '取得方式：找' + npcText + '做<b>寶石提煉</b>，交出' + COSTUME.spin.mats.map(function (m) { return itemChip(m[0], m[1]); }).join('') +
              '＋' + bigNumHtml(COSTUME.spin.fee) + ' 金幣，必定給一個線團，是這一種的機率 <span class="rate">' + sysPct(out[1] / total * 100) + '</span>。';
          }
        }
        html += '<div class="section-title">時裝強化</div>' + (cNote ? '<div style="font-size:13px;line-height:1.9;">' + cNote + '</div>' : '') +
          sysGuideLinkHtml("costume", isCostume ? "這件時裝可以強化，看時裝強化說明（成功率、加成、繼承、分解）" : "這是時裝強化用的道具，看時裝強化說明");
      }
    }
    if (MARBLE && MARBLE.board) {
      var isPrize = has(MARBLE_PRIZES);
      var squareKinds = [];
      Object.keys(MARBLE.squares).forEach(function (k) { if (MARBLE.squares[k].some(function (x) { return x.item === num; })) squareKinds.push(k); });
      Object.keys(MARBLE.boxes).forEach(function (k) {
        var bx = MARBLE.boxes[k];
        if (bx.others.concat(bx.ashton ? bx.ashton.loots : []).some(function (x) { return x.item === num; })) squareKinds.push(k);
      });
      var isBonus = !!MARBLE.bonus && MARBLE.bonus.item === num;
      if (has([MARBLE.balloon, MARBLE.leaked]) || isPrize || squareKinds.length || isBonus) {
        var mNote = '';
        if (isBonus) mNote = '取得方式：哈比兔大富翁每擲滿 ' + fmtNum(MARBLE.bonus.every) + ' 顆氣球送 1 個。';
        else if (isPrize) mNote = '取得方式：哈比兔大富翁的綠／藍／紅寶箱有機率開出' + MARBLE_PRIZE_WORD + '，開到時從 ' + MARBLE_PRIZES.length + ' 件裡平均抽一件。';
        else if (num === MARBLE.leaked) mNote = '取得方式：玩哈比兔大富翁，每經過起點一次拿 1 個。';
        else if (squareKinds.length) mNote = '取得方式：哈比兔大富翁停在「' + squareKinds.map(marbleSquareName).join('」「') + '」格有機會拿到。';
        html += '<div class="section-title">哈比兔大富翁</div>' + (mNote ? '<div style="font-size:13px;line-height:1.9;">' + mNote + '</div>' : '') +
          sysGuideLinkHtml("marble", "看哈比兔大富翁完整說明（棋盤、機率、獎勵）");
      }
    }
    return html;
  }

  // ---------- 怪物變體能力表、昏厥量表（2026-09-28 新增）----------
  var VARIANT_FIELDS = [["hp", "HP"], ["atk", "攻擊"], ["def", "防禦"], ["hit", "命中"], ["eva", "迴避"], ["crit", "必殺"], ["critRes", "抗爆"], ["exp", "經驗"]];
  function monsterVariantsHtml(mon) {
    if (!mon.variants || !mon.variants.length) return '';
    var forms = monsterForms(mon);
    var html = '<div class="section-title">型態 <span class="count">(' + forms.length + ' 種，每次出現隨機一種)</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>型態</th><th>屬性</th>' +
      VARIANT_FIELDS.map(function (f) { return '<th>' + f[1] + '</th>'; }).join('') + '<th>掉落</th></tr></thead><tbody>';
    forms.forEach(function (f, i) {
      var v = i === 0 ? {} : mon.variants[i - 1];
      var sameDrops = i > 0 && JSON.stringify(v.drops || mon.drops) === JSON.stringify(mon.drops);
      html += '<tr><td>' + (i === 0 ? '本體' : '變體 ' + i) + '</td>' +
        '<td><span class="el-chip" style="color:var(--' + (ELEMENT_CLASS[f.element] || "el-none") + ')">' + (ELEMENT_LABEL[f.element] || f.element) + '</span></td>' +
        VARIANT_FIELDS.map(function (fl) {
          var changed = i > 0 && v[fl[0]] !== undefined && v[fl[0]] !== mon[fl[0]];
          return '<td' + (changed ? ' style="color:var(--gold-hi);font-weight:700;"' : '') + '>' + bigNumHtml(f[fl[0]]) + '</td>';
        }).join('') +
        '<td>' + (i === 0 ? '－' : (sameDrops ? '同本體' : '<span style="color:var(--gold-hi);">不同</span>')) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">金色是跟本體不一樣的數值。屬性不同時，五行寶石的最佳選擇也會跟著變（下面的建議是照本體算的）。</div>';
    return html;
  }
  // 昏厥量表（bundle Em()/Dm()）：技能打中累積，滿了不能動；弱點是每次出現隨機 1～2 種減益
  function monsterGroggyHtml(mon) {
    var g = mon.groggy;
    if (!g) return '';
    return '<div class="section-title">昏厥量表</div>' +
      '<div class="equip-box"><div class="equip-stat-grid">' +
      '<div>量表<br><b>' + bigNumHtml(g.gauge) + '</b></div>' +
      (g.durationMs ? '<div>昏厥時間<br><b>' + (g.durationMs / 1000) + ' 秒</b></div>' : '') +
      (g.defPct ? '<div>昏厥時防禦<br><b>−' + Math.abs(g.defPct) + '%</b></div>' : '') +
      (g.takenPct ? '<div>昏厥時受到傷害<br><b>+' + g.takenPct + '%</b></div>' : '') +
      (g.weakBonusPct ? '<div>打中弱點<br><b>多累積 ' + g.weakBonusPct + '%</b></div>' : '') +
      (g.growPct ? '<div>每昏厥一次量表變長<br><b>+' + g.growPct + '%（最多 +' + (g.growCapPct || 0) + '%）</b></div>' : '') +
      '</div></div>' +
      '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">技能打中會累積昏厥量表，滿了這隻怪會不能動一段時間。弱點是每次出現隨機 1～2 種減益，帶那種減益的技能打中會多累積。</div>';
  }

  function eqStat(label, v) {
    if (!v) return "";
    return '<div>' + label + ' <b>' + (v > 0 ? "+" : "") + v + '</b></div>';
  }
  function eqStatPct(label, v) {
    if (!v) return "";
    return '<div>' + label + ' <b>' + (v > 0 ? "+" : "") + v + '%</b></div>';
  }
  function attrStats(attrs) {
    var labels = { str: "力量", agi: "敏捷", int: "智力", sta: "體力", wis: "精神", luck: "幸運" };
    var out = "";
    Object.keys(labels).forEach(function (k) {
      if (attrs[k]) out += '<div>' + labels[k] + ' <b>+' + attrs[k] + '</b></div>';
    });
    return out;
  }

  // ---------- 詳細頁：怪物 ----------
  function showMonster(id) {
    id = String(id);
    var mon = MONSTERS[id];
    if (!mon) return;
    if (!peekMode) {
      markActive("monster", id);
      currentDetail = { type: "monster", id: id };
    }

    var elLabel = ELEMENT_LABEL[mon.element] || mon.element;
    var elClass = ELEMENT_CLASS[mon.element] || "el-none";

    // 變身／召喚出來的型態自己沒有出生點（maps 是空的），要看牠是從哪隻怪變來的，就跟那隻同一張地圖。
    // 例如「雪之女王」有兩隻同名不同編號：一隻由冰城的雨滴兒變身、一隻由冰峰的小不點雨滴變身。
    var mapIds = mon.maps.slice(), mapNote = "";
    if (!mapIds.length) {
      var originMaps = [], originNames = [];
      monsterOrigins(id).forEach(function (f) {
        var src = MONSTERS[f.oid];
        if (originNames.indexOf(src.name) === -1) originNames.push(src.name);
        (src.maps || []).forEach(function (mid) { if (mapIds.indexOf(mid) === -1 && originMaps.indexOf(mid) === -1) originMaps.push(mid); });
      });
      mapIds = originMaps;
      if (originNames.length) {
        mapNote = '這隻自己沒有出生點，是由 ' + escapeHtml(originNames.join("、")) + ' 變身／召喚出來的，' +
          (mapIds.length ? '所以出現在牠的地圖。' : '而來源怪物也沒有出生點，請往上一層看。');
      }
    }

    var html = backButtonHtml();
    html += '<div class="detail-head" data-detail-of="monster:' + id + '"><div>' +
      '<div class="detail-title">' + monsterIconHtml(id, 96) + escapeHtml(mon.name) + '</div>' +
      '<div class="detail-sub">怪物編號 #' + id + '　・　等級 ' + mon.lv + '</div>' +
      '<div class="badge-row">' +
      '<span class="el-chip" style="color:var(--' + elClass + ')">' + elLabel + '屬性</span>' +
      '<span class="badge">' + (mon.aggressive ? "主動攻擊" : "被動") + '</span>' +
      (mon.isHarvest ? '<span class="badge tag-harvest">採集點</span>' : '') +
      '</div></div></div>';
    html += ruinPenaltyWarningHtml(mapIds);

    html += '<div class="stat-grid">' +
      statTile("HP", mon.hp) + statTile("攻擊", mon.atk) + statTile("防禦", mon.def) +
      statTile("命中", mon.hit) + statTile("迴避", mon.eva) + statTile("必殺", mon.crit) +
      statTile("抗爆", mon.critRes) + statTile("經驗值", mon.exp) +
      (dropCalcState.level != null ? statTile("換算後經驗", monsterExpAt(mon, dropCalcState.level)) : "") +
      statTile("感應範圍", mon.aggroRange) + statTile("移動速度", mon.moveSpeed) +
      statTile("重生秒數", mon.respawnSec) +
      '</div>';
    if (dropCalcState.level != null) {
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin:-14px 0 18px;">換算後經驗：以你輸入的 Lv' + dropCalcState.level +
        '，等級差 ' + (dropCalcState.level - mon.lv) + ' 級 → ×' + (dropLevelMultiplier(dropCalcState.level, mon.lv) * 100).toFixed(0) +
        '%（跟掉落率同一張衰減表，鐵匠也會衰減）；未含裝備的經驗加成。</div>';
    }

    // 變身／召喚：自己會變成什麼、以及是由誰變身／召喚出來的
    html += monsterVariantsHtml(mon);
    html += monsterGroggyHtml(mon);
    html += monsterDexHtml(id);

    var originHtml = monsterOriginsHtml(id);
    if (monsterReactions(id).length || originHtml) {
      html += '<div class="section-title">變身與召喚</div>';
      if (originHtml) html += '<div style="margin:0 0 8px;line-height:1.9;font-size:13px;">' + originHtml + '</div>';
      html += reactionListHtml(id);
      if (monsterNeverKilled(id)) {
        html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">這隻怪物血量降低時一定會變身（一擊打到 0 也一樣），不會被擊倒，所以下面的掉落表實際上拿不到，要看變身後的型態。</div>';
      }
    }

    html += '<div class="section-title">出現地圖 <span class="count">(' + mapIds.length + ')</span></div>';
    html += '<div class="map-chip-row">' + mapIds.map(function (mid) {
      var access = mapAccessText(mid);
      var here = gameCurrentMap != null && String(mid) === gameCurrentMap;
      return '<span class="map-chip" data-open-map="' + mid + '" title="看這張地圖的所有怪物和掉落"' +
        (here ? ' style="border-color:var(--gold);box-shadow:0 0 0 2px rgba(201,162,75,.35);"' : '') + '>' +
        (here ? '📍 ' : '') + escapeHtml(mapName(mid)) + (here ? ' <span style="font-size:11px;color:var(--gold-hi);">（你在這裡）</span>' : '') +
        (access ? ' <span style="font-size:11px;color:var(--text-faint);">（' + escapeHtml(access) + '）</span>' : '') +
        (MAP_PENALTY[String(mid)] ? ' <span style="font-size:11px;color:var(--danger, #c0392b);">⚠️廢墟</span>' : '') + '</span>';
    }).join("") + '</div>';
    if (mapNote) html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + mapNote + '</div>';
    if (mapIds.some(function (mid) { return MAP_ACCESS[String(mid)]; })) {
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">括號裡是從樂園鎮出發、照遊戲的傳送門條件，最低要多少等級／累計名聲才走得到那張地圖。</div>';
    }

    if (ELEMENT_ORDER.indexOf(mon.element) !== -1) {
      html += '<div class="section-title">五行寶石加成建議</div>';
      html += '<div class="empty-note" style="padding:0 0 10px;">武器鑲上哪個屬性的寶石，對這隻怪物的傷害倍率：</div>';
      html += '<table class="dtable"><thead><tr><th>寶石屬性</th><th>關係</th><th>普攻倍率</th><th>技能倍率</th></tr></thead><tbody>';
      ELEMENT_ORDER.slice().sort(function (a, b) {
        return elementMultiplier(b, mon.element, "attack") - elementMultiplier(a, mon.element, "attack");
      }).forEach(function (gemEl) {
        var rel = elementRelation(gemEl, mon.element);
        var mult = ELEMENT_RELATION_MULT[rel];
        html += '<tr' + (rel === "counter" ? ' style="background:rgba(111,168,90,.06);"' : '') + '>' +
          '<td><span class="el-chip" style="color:var(--' + ELEMENT_CLASS[gemEl] + ')">' + ELEMENT_LABEL[gemEl] + '</span></td>' +
          '<td>' + ELEMENT_RELATION_LABEL[rel] + (rel === "counter" ? "（最佳）" : "") + '</td>' +
          '<td><span class="rate' + (mult.attack < 1 ? " low" : "") + '">×' + mult.attack.toFixed(2) + '</span></td>' +
          '<td><span class="rate' + (mult.skill < 1 ? " low" : "") + '">×' + mult.skill.toFixed(2) + '</span></td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    var letterRefs = LETTER_BY_MONSTER[id] || [];
    if (letterRefs.length) {
      html += '<div class="section-title">書信任務 <span class="count">(' + letterRefs.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>書信</th><th>繳交給</th><th>額外材料</th><th>獎勵</th></tr></thead><tbody>';
      letterRefs.forEach(function (lr) {
        var matHtml = lr.itemId ? itemChip(lr.itemId, lr.count) : "－";
        var placeHtml = lr.places && lr.places.length ? "（" + lr.places.map(escapeHtml).join("／") + "）" : "";
        var rewardParts = [];
        if (lr.fame) rewardParts.push("名聲+" + fmtNum(lr.fame));
        if (lr.gold) rewardParts.push(fmtNum(lr.gold) + "金");
        html += '<tr class="clickable" data-goto-item="' + lr.letterId + '">' +
          '<td><span class="name-link">' + escapeHtml(lr.letterName) + '</span></td>' +
          '<td>' + escapeHtml(lr.npcName) + placeHtml + '</td>' +
          '<td>' + matHtml + '</td>' +
          '<td>' + escapeHtml(rewardParts.join('、') || '－') + '</td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    var dungeonRefs = (MONSTER_TO_DUNGEONS[id] || []).slice();
    if (dungeonRefs.length) {
      html += '<div class="section-title">出現副本 <span class="count">(' + dungeonRefs.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>副本</th><th>區域</th><th>身分</th></tr></thead><tbody>';
      dungeonRefs.forEach(function (r) {
        html += '<tr><td><span class="name-link" data-open-dungeon="' + r.dungeonId + '">' + escapeHtml(r.dungeonName) + '</span></td>' +
          '<td>' + escapeHtml(r.island || "-") + '</td>' +
          '<td>' + (r.isBoss ? '<span class="badge">首領</span>' : r.role ? '<span class="badge">' + escapeHtml(r.role) + '</span>' : "一般怪物") + '</td></tr>';
      });
      html += '</tbody></table>';
    }

    var baseChances = monsterDropChances(mon, 1);
    var dropIds = Object.keys(baseChances).sort(function (a, b) { return baseChances[b].p - baseChances[a].p; });
    html += '<div class="section-title">掉落物品 <span class="count">(' + dropIds.length + ')</span></div>';

    if (!dropIds.length) {
      html += '<div class="empty-note">這隻怪物目前沒有紀錄任何掉落物。</div>';
    } else {
      html += dropCalcBar();
      var showAdj = dropAdjActive();
      var levelMult = playerDropMultiplier(mon);
      var adjChances = showAdj ? monsterDropChances(mon, levelMult) : null;
      html += '<table class="dtable"><thead><tr><th>物品</th><th>掉落機率</th>' + (showAdj ? '<th>換算後機率</th>' : '') + '</tr></thead><tbody>';
      dropIds.forEach(function (iid) {
        var it = ITEMS[String(iid)];
        var name = it ? it.name : ("物品#" + iid);
        var base = baseChances[iid];
        var adjCell = "";
        if (showAdj) {
          adjCell = '<td><span class="' + rateClassP(adjChances[iid].p) + '">' + pctP(adjChances[iid].p) + '</span></td>';
        }
        html += '<tr class="clickable" data-goto-item="' + iid + '">' +
          '<td>' + itemIconHtml(iid, 28) + '<span class="name-link">' + escapeHtml(name) + '</span></td>' +
          '<td><span class="' + rateClassP(base.p) + '" title="資料原始值 ' + pct(base.raw) + '（未換算）">' + pctP(base.p) + '</span>' + dropGroupTags(base.groups) + '</td>' +
          adjCell +
          '</tr>';
      });
      html += '</tbody></table>';
      var noteParts = [DROP_FORMULA_NOTE];
      if (mon.atk === 0) noteParts.push("這隻怪物攻擊力為 0，每次擊殺有 " + (DROP_WHIFF_CHANCE * 100).toFixed(1) + "% 機率整批掉落全部落空（已算進上面的機率）。");
      if (showAdj) {
        var monDecays = dropCalcState.level != null && dropLevelMultiplier(dropCalcState.level, mon.lv) < 1;
        noteParts.push(dropAdjNote(monDecays ? 1 : 0));
        if (dropCalcState.level != null) {
          noteParts.push("（等級差 " + (dropCalcState.level - mon.lv) + " 級，合計掉落倍率 ×" + String(Math.round(levelMult * 1000) / 10) + "%）");
        }
      }
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + escapeHtml(noteParts.join("")) + '</div>';
    }

    detailTarget().innerHTML = html;
    wireDropCalcBar(function () { showMonster(id); });
  }

  // 每隻怪給的經驗：遊戲 expPerKill() = max(1, round(exp × 等級差倍率 × (1 + 裝備經驗加成%)))，
  // 等級差倍率跟掉落用的是同一張表（x_()），而且鐵匠沒有豁免。這裡不含裝備的經驗加成。
  function monsterExpAt(mon, playerLv) {
    return Math.max(1, Math.round(mon.exp * dropLevelMultiplier(playerLv, mon.lv)));
  }

  function statTile(label, val) {
    return '<div class="stat-tile"><div class="v">' + bigNumHtml(val) + '</div><div class="k">' + label + '</div></div>';
  }

  function showNoResult(q) {
    $detail.innerHTML = '<div class="welcome"><div class="big">∅</div>' +
      '<p>找不到符合「' + escapeHtml(q) + '」的物品或怪物，換個關鍵字試試看。</p></div>';
  }

  function showWelcome() {
    $detail.innerHTML = '<div class="welcome"><div class="big">◈</div>' +
      '<p>在左上方輸入關鍵字開始查詢。<br>可以查「物品」被誰掉落，也可以查「怪物」會掉什麼。</p></div>';
  }

  // ---------- 事件 ----------
  var debounceTimer = null;
  $input.addEventListener("input", function () {
    resetNavHistory();
    clearTimeout(debounceTimer);
    var v = $input.value;
    debounceTimer = setTimeout(function () { runSearch(v); }, 90);
  });

  renderEmptyResults();

  // ---------- 彩蛋：跳轉到希望修改器 ----------
  var EDITOR_URL = "希望修改器.html";

  // 上上下下左右左右BA（10 秒內輸入完成）
  var KONAMI = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"];
  var konamiBuffer = [];
  var konamiStartTime = null;
  document.addEventListener("keydown", function (e) {
    var key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    var now = Date.now();
    if (konamiStartTime === null || now - konamiStartTime > 10000) {
      konamiBuffer = [];
      konamiStartTime = now;
    }
    konamiBuffer.push(key);
    if (konamiBuffer.length > KONAMI.length) konamiBuffer.shift();
    if (konamiBuffer.length === KONAMI.length &&
        konamiBuffer.every(function (k, i) { return k === KONAMI[i]; })) {
      window.location.href = EDITOR_URL;
    }
  });

  // 搜尋欄符合彩蛋詞時：直接跳轉（手機鍵盤有些沒有明確的確認/送出鍵，改成即時比對，一打完就跳轉，
  // 不用再按 Enter）。同時下面 renderResultList 也會把「找不到符合...」的訊息換成連結，
  // 當作備援——萬一自動跳轉那段因為某些瀏覽器限制沒有觸發，使用者還是能點連結手動跳過去。
  var SEARCH_TRIGGERS = ["how do you turn this on", "希望修改器"];
  $input.addEventListener("input", function () {
    var v = $input.value.trim().toLowerCase();
    if (SEARCH_TRIGGERS.indexOf(v) !== -1) {
      window.location.href = EDITOR_URL;
    }
  });

  // ---------- 職業 / 裝備位置 篩選 ----------
  var JOBS = window.JOBS || [];
  var EQUIP_SLOTS = window.EQUIP_SLOTS || {};
  var WIND_SLOTS = window.WIND_SLOTS || [];

  var $filterJob = document.getElementById("filterJob");
  var $filterSlot = document.getElementById("filterSlot");
  var $filterResult = document.getElementById("filterResult");

  // 三轉（10-16 新增）沒有自己的裝備位元，update_data.py 給的 equipBit 就是來源二轉的位元（遊戲 equipBits 只看一轉＋二轉）
  [[1, "一轉"], [2, "二轉"], [3, "三轉"]].forEach(function (def) {
    var list = JOBS.filter(function (j) { return (j.tier || 1) === def[0]; });
    if (!list.length) return;
    var group = document.createElement("optgroup");
    group.label = def[1];
    list.forEach(function (j) {
      var opt = document.createElement("option");
      opt.value = j.id;
      opt.textContent = j.name;
      group.appendChild(opt);
    });
    $filterJob.appendChild(group);
  });

  Object.keys(EQUIP_SLOTS).forEach(function (slotKey) {
    var opt = document.createElement("option");
    opt.value = slotKey;
    opt.textContent = EQUIP_SLOTS[slotKey];
    $filterSlot.appendChild(opt);
  });

  function updateFilterResults() {
    var jobId = $filterJob.value;
    var slotKey = $filterSlot.value;

    if (!jobId && !slotKey) {
      $filterResult.disabled = true;
      $filterResult.innerHTML = '<option value="">請先選擇職業或裝備位置...</option>';
      return;
    }

    var job = JOBS.find(function (j) { return j.id === jobId; });
    var matches = [];
    Object.keys(ITEMS).forEach(function (id) {
      var it = ITEMS[id];
      if (!it.equip) return;
      if (slotKey && it.equip.slot !== slotKey) return;
      if (job && !(it.equip.jobs & (1 << job.equipBit))) return;
      matches.push({ id: id, name: it.name, minLv: it.equip.minLv || 0 });
    });
    matches.sort(function (a, b) { return a.name.localeCompare(b.name, "zh-Hant"); });

    $filterResult.disabled = matches.length === 0;
    if (!matches.length) {
      $filterResult.innerHTML = '<option value="">（沒有符合條件的裝備）</option>';
      return;
    }
    $filterResult.innerHTML = '<option value="">共 ' + matches.length + ' 件，請選擇...</option>' +
      matches.map(function (m) {
        return '<option value="' + m.id + '">' + escapeHtml(m.name) + '（需求 Lv' + m.minLv + '）</option>';
      }).join("");
  }


  $filterJob.addEventListener("change", updateFilterResults);
  $filterSlot.addEventListener("change", updateFilterResults);
  $filterResult.addEventListener("change", function () {
    if (!$filterResult.value) return;
    var id = $filterResult.value;
    var name = ITEMS[id] ? ITEMS[id].name : "";
    $input.value = name;
    currentAbilityTotal = null;
    currentBrowseTotal = null;
    currentAbilityFields = [];
    currentMatches.items = [{ id: id, name: name }];
    currentMatches.monsters = [];
    currentMatches.pages = [];
    renderResultList(name);
    showItem(id);
    scrollToDetail();
  });

  // ---------- 更新紀錄 ----------
  var $changelogBtn = document.getElementById("changelogBtn");
  var $changelogBackdrop = document.getElementById("changelogBackdrop");
  var $changelogModal = document.getElementById("changelogModal");
  var $changelogBody = document.getElementById("changelogBody");
  var $changelogClose = document.getElementById("changelogClose");

  function closeChangelog() { $changelogBackdrop.style.display = "none"; }
  function openChangelogList() {
    if (!CHANGELOG.length) {
      $changelogBody.innerHTML = '<div class="section-title">更新紀錄</div><div class="empty-note">目前還沒有紀錄到任何更新。</div>';
    } else {
      var html = '<div class="section-title">更新紀錄 <span class="count">(' + CHANGELOG.length + ' 筆)</span></div>';
      html += '<ul class="result-list">';
      CHANGELOG.forEach(function (entry, idx) {
        var total = entry.categories.reduce(function (s, c) { return s + c.entries.length; }, 0);
        // kind = "note"：手寫的功能更新說明（網站／修改器／書籤工具改了什麼），不是爬蟲比對出來的新增資料，單位用「項」
        var summary = entry.categories.map(function (c) { return c.label.replace(/\s*\(.+?\)/, "") + " " + c.entries.length + (c.kind === "note" ? " 項" : " 筆"); }).join("、");
        html += '<li class="result-item" data-changelog-idx="' + idx + '">' +
          '<span class="rname">' + escapeHtml(entry.date) + '</span>' +
          '<span class="rmeta">' + escapeHtml(summary) + '（共 ' + total + (entry.categories.every(function (c) { return c.kind === "note"; }) ? ' 項）' : ' 筆）') + '</span>' +
          '</li>';
      });
      html += '</ul>';
      $changelogBody.innerHTML = html;
    }
    $changelogBackdrop.style.display = "flex";
  }
  // 物品／怪物以外的分類（kind 都是 other）：看標籤括號裡的資料檔名稱，對得到查詢頁裡的頁面就讓它可以點。
  // 回傳要加在小標籤上的屬性（沿用各頁面原本的 data-open-*／data-goto-*，由最下面的 document click 統一處理），對不到回傳空字串。
  var CHANGELOG_ITEM_SOURCES = ["shopIndex", "radixIndex", "forgeIndex", "cookIndex", "alchemyIndex", "exchangeIndex", "boxIndex", "letterIndex"];
  function changelogLinkAttr(cat, e) {
    var m = /\(([^)]+)\)\s*$/.exec(cat.label || "");
    var src = m ? m[1] : "", id = String(e.id);
    if (src === "pets") return PET_INFO[id] ? 'data-open-pet="' + id + '"' : "";
    if (src === "battlePetIndex") return BATTLE_PET_INFO.kinds.some(function (k) { return String(k.kind) === id; }) ? 'data-open-bpet="' + id + '"' : "";
    if (src === "dungeonIndex") return DUNGEON_BY_ID[id] ? 'data-open-dungeon="' + id + '"' : "";
    if (src === "maps") return mapOptions().some(function (o) { return o.id === id; }) ? 'data-open-map="' + id + '"' : "";
    if (src === "skills") {
      // 編號是「職業-技能編號」。技能資料是另外載入的，還沒載好就先不給點（openChangelogDetail 會在背景抓，載好重畫）；
      // 有些紀錄到的技能現在的技能頁沒有（例如已經拿掉的），也不給點
      var sk = /^([A-Za-z0-9_]+)-(\d+)$/.exec(id);
      if (!sk || !SKILL_INDEX) return "";
      // 技能後來可能搬到別的職業（紀錄時的職業找不到），用技能編號到所有職業裡找
      var skJob = skillFind(sk[1], sk[2]) ? sk[1] : Object.keys(SKILL_INDEX.skills || {}).filter(function (j) { return skillFind(j, sk[2]); })[0];
      return skJob ? 'data-goto-skill="' + skJob + ':' + sk[2] + '"' : "";
    }
    if (src === "questLineIndex") return MAIN_QUEST_LINES[id] ? 'data-open-questline="' + id + '"' : "";
    if (src === "missions") return MISSIONS[id] ? 'data-mission-detail="' + id + '"' : "";
    if (src === "quests") return 'data-goto-commission="q:' + id + '"';
    if (src === "quest pages") return 'data-goto-commission="p:' + id + '"';
    if (src === "daily") return DAILY.quests.length ? 'data-goto-questtab="daily"' : "";
    if (CHANGELOG_ITEM_SOURCES.indexOf(src) !== -1) return ITEMS[id] ? 'data-changelog-goto="item:' + id + '"' : "";
    return "";
  }
  var changelogDetailIdx = null; // 最後一次畫的是哪一筆更新紀錄（技能資料載好時用來重畫）
  function openChangelogDetail(idx) {
    var entry = CHANGELOG[idx];
    if (!entry) return;
    changelogDetailIdx = idx;
    if (!SKILL_INDEX && entry.categories.some(function (c) { return /\(skills\)\s*$/.test(c.label || ""); })) loadSkillIndex();
    var html = '<div class="section-title"><span class="name-link" id="changelogBackToList" style="cursor:pointer;">← 更新紀錄</span></div>';
    html += '<div class="detail-sub" style="margin-bottom:14px;">' + escapeHtml(entry.date) + '</div>';
    entry.categories.forEach(function (cat) {
      html += '<div class="section-title">' + escapeHtml(cat.label) + ' <span class="count">(' + cat.entries.length + ')</span></div>';
      if (cat.kind === "note") {
        // 功能更新說明：一項一行的文字，不做成小標籤（句子太長）
        html += '<ul style="margin:0 0 14px;padding-left:20px;font-size:13.5px;line-height:1.9;color:var(--text);">' +
          cat.entries.map(function (e) { return '<li>' + escapeHtml(e.name) + '</li>'; }).join("") + '</ul>';
        return;
      }
      html += '<div class="map-chip-row">';
      cat.entries.forEach(function (e) {
        if (cat.kind === "item" || cat.kind === "monster") {
          html += '<span class="map-chip" data-changelog-goto="' + cat.kind + ':' + e.id + '">' + escapeHtml(e.name) + '</span>';
        } else {
          var linkAttr = changelogLinkAttr(cat, e);
          html += '<span class="map-chip"' + (linkAttr ? ' ' + linkAttr + ' style="cursor:pointer;"' : '') + '>' + escapeHtml(e.name) + '</span>';
        }
      });
      html += '</div>';
    });
    $changelogBody.innerHTML = html;
    document.getElementById("changelogBackToList").addEventListener("click", openChangelogList);
  }
  // box.dungeons：副本怪物（含變身／召喚型態）的掉落表裡真的有這個寶箱；對不到才會有 dungeonGuess（名稱推測）
  function boxSourceBadges(box) {
    if (box.dungeons && box.dungeons.length) {
      return '<div class="badge-row">' + box.dungeons.map(function (d) {
        return '<span class="badge" data-open-dungeon="' + d.dungeonId + '" style="cursor:pointer;">來源副本：' + escapeHtml(d.dungeonName) + '</span>';
      }).join("") + '</div>';
    }
    return '<div class="badge-row"><span class="badge" data-open-dungeon="' + box.dungeonGuess.dungeonId + '" style="cursor:pointer;">來源副本（推測）：' +
      escapeHtml(box.dungeonGuess.dungeonName) + '</span></div>';
  }
  function boxSourceText(box) {
    if (box.dungeons && box.dungeons.length) return box.dungeons.map(function (d) { return d.dungeonName; }).join("、");
    return box.dungeonGuess ? box.dungeonGuess.dungeonName + "（推測）" : "";
  }

  function openBoxDetail(boxId) {
    var box = BOX_BY_ID[String(boxId)];
    if (!box) return;
    var html = '<div class="section-title">寶箱</div>';
    html += '<div class="detail-title" style="font-size:19px;margin-bottom:8px;">' + escapeHtml(box.name) + '</div>';
    if (box.dungeons || box.dungeonGuess) {
      html += '<div style="margin-bottom:10px;">' + boxSourceBadges(box) + '</div>';
    } else {
      html += '<div class="empty-note" style="padding:0 0 6px;">目前猜不出這個寶箱是哪個副本掉的（名稱對不起來，不影響其他功能）。</div>';
    }
    html += '<div class="empty-note" style="padding:0 0 10px;">需要搭配鑰匙一起消耗才能打開：</div>';
    html += '<div class="map-chip-row">' + itemChip(box.keyId) + '</div>';
    html += boxTiersHtml(box);
    // 寶箱一律在快速查看視窗裡顯示（renderPeek 會開著 peekMode 呼叫進來）
    $peekBody.innerHTML = html;
  }

  function showDungeonBrowser() {
    var dungeonIds = Object.keys(DUNGEON_BY_ID);
    var html = '<h2 style="margin-top:0;">🏛️ 副本 <span class="count">(' + dungeonIds.length + ')</span></h2>';
    if (!dungeonIds.length) {
      html += '<div class="empty-note">目前沒有副本資料。</div>';
    } else {
      html += '<ul class="result-list">';
      dungeonIds.forEach(function (did) {
        var dg = DUNGEON_BY_ID[did];
        html += '<li class="result-item" data-open-dungeon="' + did + '">' +
          '<span class="rname">' + escapeHtml(dg.name) + '</span>' +
          '<span class="rmeta">Lv' + (dg.minLv || 0) + (dg.maxLv ? "~" + dg.maxLv : "+") + '　每日 ' + (dg.entries || 0) + ' 次・' + dungeonMonsterList(dg).length + ' 種怪物' +
          (dg.requires && dg.requires.secondJob ? '・需二轉' : '') + (dg.requires && dg.requires.party ? '・需隊友' : '') + (dg.floors ? '・有名聲減益' : '') + '</span>' +
          '</li>';
      });
      html += '</ul>';
    }
    $detail.innerHTML = html;
  }

  function showBoxBrowser() {
    var boxIds = Object.keys(BOX_BY_ID);
    var html = '<h2 style="margin-top:0;">🎁 寶箱 <span class="count">(' + boxIds.length + ')</span></h2>';
    if (!boxIds.length) {
      html += '<div class="empty-note">目前沒有寶箱資料。</div>';
    } else {
      html += '<ul class="result-list">';
      boxIds.forEach(function (bid) {
        var box = BOX_BY_ID[bid];
        var itemCount = box.tiers.reduce(function (s, t) { return s + t.length; }, 0);
        html += '<li class="result-item" data-open-box="' + bid + '">' +
          '<span class="rname">' + escapeHtml(box.name) + '</span>' +
          '<span class="rmeta">' + (boxSourceText(box) ? escapeHtml(boxSourceText(box)) + "　" : "") + box.tiers.length + ' 組・共 ' + itemCount + ' 種物品</span>' +
          '</li>';
      });
      html += '</ul>';
    }
    $detail.innerHTML = html;
  }

  function showQuestLineBrowser() {
    var lineIds = Object.keys(MAIN_QUEST_LINES).sort(function (a, b) {
      var la = MAIN_QUEST_LINES[a], lb = MAIN_QUEST_LINES[b];
      return (lb.jobRelated - la.jobRelated) || la.title.localeCompare(lb.title, "zh-Hant");
    });
    currentDetail = null;
    currentView = { kind: "questtab", id: "main" };
    var html = backButtonHtml();
    html += questTabsHtml("main");
    html += '<h2 style="margin-top:0;">📖 主線任務 <span class="count">(' + lineIds.length + ')</span></h2>';
    html += '<div class="empty-note" style="padding:0 0 10px;">標「職業進度」的是跟轉職有關的劇情線，其他是一般劇情任務。點進去看完整流程：第幾步、要找哪個 NPC、在哪張地圖。</div>';
    if (!lineIds.length) {
      html += '<div class="empty-note">目前沒有主線任務資料。</div>';
    } else {
      html += '<ul class="result-list">';
      lineIds.forEach(function (lid) {
        var line = MAIN_QUEST_LINES[lid];
        html += '<li class="result-item" data-open-questline="' + lid + '">' +
          '<span class="rname">' + escapeHtml(line.title) + (line.jobRelated ? ' <span class="badge tag-harvest" style="margin-left:6px;">職業進度</span>' : '') + '</span>' +
          '<span class="rmeta">共 ' + line.parts.length + ' 個步驟' + (function (n) { return n ? '・已勾 ' + n : ''; })(loadQuestProgress(String(lid)).length) + '</span>' +
          '</li>';
      });
      html += '</ul>';
    }
    $detail.innerHTML = html;
  }

  // ---------- 任務分頁：每日任務／書信任務／委託任務／藍圖任務（主線任務只在舊資料還有時才顯示）----------
  // 2026-09-27 那版遊戲把主線劇情整套拿掉了（存檔 v57→58 刪掉 questFlags），新資料的 MAIN_QUEST_LINES 會是空的
  function hasMainQuestLines() { return Object.keys(MAIN_QUEST_LINES).length > 0; }
  function defaultQuestTab() { return DAILY.quests.length ? "daily" : (hasMainQuestLines() ? "main" : "commission"); }
  function questTabsHtml(active) {
    var tabs = [["daily", "🗓️ 每日任務"], ["letter", "✉️ 書信任務"], ["commission", "📜 委託任務"], ["blueprint", "🗺️ 藍圖任務"]];
    if (!DAILY.quests.length) tabs.shift();
    if (JOB_ADVANCE && JOB_ADVANCE.jobs.length) tabs.push(["job", "🎓 轉職"]);
    if (hasMainQuestLines()) tabs.unshift(["main", "📖 主線任務"]);
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">' + tabs.map(function (t) {
      var on = t[0] === active;
      return '<button type="button" data-quest-tab="' + t[0] + '" style="padding:6px 14px;border-radius:6px;cursor:pointer;font-weight:700;font-size:13px;font-family:inherit;' +
        'border:1px solid ' + (on ? "var(--gold)" : "var(--line-hi)") + ';background:' + (on ? "var(--gold)" : "var(--ink-2)") + ';color:' + (on ? "var(--ink)" : "var(--text)") + ';">' + t[1] + '</button>';
    }).join("") + '</div>';
  }
  function openQuestTab(tab) {
    if (tab === "letter") showLetterQuestBrowser();
    else if (tab === "commission") showCommissionBrowser();
    else if (tab === "blueprint") showBlueprintBrowser();
    else if (tab === "daily" && DAILY.quests.length) showDailyBrowser();
    else if (tab === "main" && hasMainQuestLines()) showQuestLineBrowser();
    else if (tab === "job" && JOB_ADVANCE && JOB_ADVANCE.jobs.length) showJobAdvanceBrowser();
    else openQuestTab(defaultQuestTab());
  }

  // ---------- 轉職（jobs.json advanceNpc／req，2026-09-26 起取代主線劇情的轉職線）----------
  // 條件照 bundle jobOffers()：一轉＝初心者、等級 ≥ advanceLevel；二轉＝從對應一轉、req 的等級／名聲／金幣（付過錢 secondJobPaid 再轉就免金幣）
  function showJobAdvanceBrowser() {
    currentDetail = null;
    currentView = { kind: "questtab", id: "job" };
    var html = backButtonHtml() + questTabsHtml("job");
    html += '<h2 style="margin-top:0;">🎓 轉職</h2>';
    var jobName = {};
    (window.JOBS || []).forEach(function (j) { jobName[j.id] = j.name; });
    html += '<div class="empty-note" style="padding:0 0 10px;">到城鎮找對應的 NPC 談話就能轉職，不用跑劇情。一轉：初心者 Lv' + (JOB_ADVANCE.advanceLevel || 10) +
      ' 以上；二轉：從對應的一轉職業、等級／名聲／金幣都要夠（二轉付過一次錢，之後重轉就不用再付）。二轉時技能與屬性點會重置。' +
      '<br>三轉（10-16 新增）：從對應的二轉職業、等級夠就能轉，不收錢；三轉會<b>重置屬性點</b>，但<b>不會</b>清掉技能，轉完多出三轉專屬技能分頁。</div>';
    [1, 2, 3].forEach(function (tier) {
      var list = JOB_ADVANCE.jobs.filter(function (j) { return j.tier === tier; });
      if (!list.length) return;
      html += '<div class="section-title">' + ["", "一轉", "二轉", "三轉"][tier] + ' <span class="count">(' + list.length + ')</span></div>';
      html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>職業</th>' + (tier >= 2 ? '<th>從</th>' : '') +
        '<th>找誰</th><th>地點</th><th>等級</th>' + (tier === 2 ? '<th>名聲</th><th>金幣</th>' : '') + '</tr></thead><tbody>';
      list.forEach(function (j) {
        var req = j.req || {};
        html += '<tr><td><b>' + escapeHtml(j.name) + '</b>' + (j.desc ? '<br><span style="font-size:12px;color:var(--text-faint);">' + escapeHtml(j.desc) + '</span>' : '') + '</td>' +
          (tier >= 2 ? '<td>' + escapeHtml(jobName[j.from] || j.from || "") + '</td>' : '') +
          '<td>' + escapeHtml(j.npc) + '</td><td>' + escapeHtml((j.towns || []).map(townName).join("／") || "-") + '</td>' +
          '<td>Lv' + (req.level || 0) + '</td>' +
          (tier === 2 ? '<td>' + bigNumHtml(req.fame || 0) + '</td><td>' + bigNumHtml(req.gold || 0) + '</td>' : '') + '</tr>';
      });
      html += '</tbody></table></div>';
    });
    $detail.innerHTML = html;
  }

  // ---------- 每日任務（daily.json，2026-09-27 新增）----------
  // 規則照遊戲 bundle：
  //   issueDaily()：每天換日發卡。非擊殺任務依「種類@地圖」分組，隨機挑 fixedSlots 組（不重複），每組再隨機挑一個評級；
  //                 擊殺任務從 minLevel ≤ 角色等級 ≤ maxLevel 的那 6 個評級裡隨機挑 killSlots 張（可以重複）。
  //   接取後才開始計數；擊殺只算「跟角色等級差 ≤ levelWindow」的怪（離線掛機打的也算）。
  //   未接取的擊殺卡可以換卡（每天 swapsPerDay 次，換成不同評級）；已接取未完成可以放棄（進度歸零）。
  //   每張卡給 token 個 R代幣（擊殺卡另給經驗）；milestones 是累計完成幾項的禮物盒，最後一個要全部完成才能領。
  //   換日時沒領的卡和禮物盒會自動領掉。
  var DAILY_TIER_NAMES = ["SSS", "SS", "S", "A", "B", "C"];
  var DAILY_TIER_COLORS = ["#e0564a", "#e08a3a", "#d6b13f", "#5fae5b", "#4f8fd0", "#8a8f99"];
  var DAILY_KIND_LABEL = { kill: "擊殺", fish: "釣魚", feed: "餵寵物", refine: "寶石強化", smelt: "找雷分解" };
  var DAILY_KIND_HOW = {
    fish: "釣魚每消耗 1 個魚餌算 1 次（有沒有釣到都算）",
    feed: "帶著寵物，寵物每從便當盒吃 1 次算 1 次",
    refine: "精煉（裝備或戰寵裝備）每試 1 次算 1 次，成功失敗都算",
    smelt: "找雷分解每分解 1 件算 1 次"
  };
  var dailyLevel = null; // 每日任務頁自己的等級欄，沒填過就跟上方「你目前的等級」
  function dailyTierBadge(tier) {
    return '<span style="display:inline-block;min-width:34px;text-align:center;padding:1px 6px;border-radius:4px;font-weight:800;font-size:12px;color:#fff;background:' +
      (DAILY_TIER_COLORS[tier] || "#777") + ';">' + escapeHtml(DAILY_TIER_NAMES[tier] || ("#" + tier)) + '</span>';
  }
  function dailyRules() {
    var r = DAILY.rules || {};
    return { levelWindow: r.levelWindow != null ? r.levelWindow : 25, swapsPerDay: r.swapsPerDay != null ? r.swapsPerDay : 10,
      fixedSlots: r.fixedSlots != null ? r.fixedSlots : 3, killSlots: r.killSlots != null ? r.killSlots : 5 };
  }
  // 擊殺任務的等級區段（依 minLevel 排好），每段 6 個評級
  function dailyKillBrackets() {
    var byKey = {}, list = [];
    DAILY.quests.forEach(function (q) {
      if (q.kind !== "kill") return;
      var k = q.minLevel + "-" + q.maxLevel;
      if (!byKey[k]) { byKey[k] = { minLevel: q.minLevel, maxLevel: q.maxLevel, tiers: [] }; list.push(byKey[k]); }
      byKey[k].tiers.push(q);
    });
    list.sort(function (a, b) { return a.minLevel - b.minLevel; });
    list.forEach(function (b) { b.tiers.sort(function (x, y) { return x.tier - y.tier; }); });
    return list;
  }
  // 非擊殺任務的分組（遊戲 Uv()：kind@mapId），每組 6 個評級
  function dailyFixedGroups() {
    var byKey = {}, list = [];
    DAILY.quests.forEach(function (q) {
      if (q.kind === "kill") return;
      var k = q.kind + "@" + (q.mapId != null ? q.mapId : 0);
      if (!byKey[k]) { byKey[k] = { kind: q.kind, mapId: q.mapId, tiers: [] }; list.push(byKey[k]); }
      byKey[k].tiers.push(q);
    });
    var order = { fish: 0, feed: 1, refine: 2, smelt: 3 };
    list.sort(function (a, b) {
      return (order[a.kind] != null ? order[a.kind] : 9) - (order[b.kind] != null ? order[b.kind] : 9) ||
        (a.mapId == null ? -1 : b.mapId == null ? 1 : a.mapId - b.mapId);
    });
    list.forEach(function (g) { g.tiers.sort(function (x, y) { return x.tier - y.tier; }); });
    return list;
  }
  function dailyGroupLabel(g) {
    if (g.kind === "fish") return g.mapId != null ? "在〔" + mapName(g.mapId) + "〕釣魚" : "釣魚（任何地點）";
    return DAILY_KIND_LABEL[g.kind] || g.kind;
  }
  // 某個等級能領到的組（組內每個評級的等級範圍都一樣，看第一個就好）
  function dailyGroupOpen(g, lv) { var q = g.tiers[0]; return !!q && lv >= q.minLevel && lv <= q.maxLevel; }

  function showDailyBrowser() {
    currentDetail = null;
    currentView = { kind: "questtab", id: "daily" };
    var rules = dailyRules();
    var tokenName = missionTokenName();
    var brackets = dailyKillBrackets();
    var groups = dailyFixedGroups();
    var tierCount = DAILY_TIER_NAMES.length;

    var html = backButtonHtml() + questTabsHtml("daily");
    html += '<h2 style="margin-top:0;">🗓️ 每日任務 <span class="count">(' + DAILY.quests.length + ')</span></h2>';
    html += '<div class="equip-box" style="font-size:13px;color:var(--text-dim);line-height:1.9;">' +
      '・每天<b>台灣時間早上 6 點</b>換日，發 <b>' + (rules.fixedSlots + rules.killSlots) + '</b> 張任務卡：<b>' + rules.fixedSlots + '</b> 張雜務（釣魚／餵寵物／寶石強化／找雷分解，隨機挑不同組）＋ <b>' + rules.killSlots + '</b> 張擊殺任務（依你的等級）。評級（' +
      DAILY_TIER_NAMES.join("／") + '）隨機，評級越高要做的量越多、獎勵越多。<br>' +
      '・要先<b>接取</b>才開始計數。擊殺任務只算<b>跟你等級相差 ' + rules.levelWindow + ' 級以內</b>的怪，不限哪一種（離線掛機打的也算）。<br>' +
      '・還沒接取的擊殺卡可以<b>換卡</b>，每天 ' + rules.swapsPerDay + ' 次（會換成不同評級）；已接取但還沒完成的可以放棄，進度歸零。<br>' +
      '・每張卡給 ' + escapeHtml(tokenName) + '（擊殺卡另給經驗），累計完成數量還有禮物盒。換日時沒領的卡和禮物盒會自動幫你領。' +
      '</div>';

    // 累計完成禮物盒
    var ms = DAILY.milestones || [];
    if (ms.length) {
      html += '<div class="section-title">累計完成禮物盒</div>';
      html += '<table class="dtable"><thead><tr><th>條件</th><th>獎勵</th></tr></thead><tbody>';
      var totalToken = 0, totalFame = 0;
      ms.forEach(function (m, i) {
        var parts = [];
        if (m.token) parts.push(itemChip(MISSION_TOKEN_ITEM_ID, m.token));
        if (m.fame) parts.push("名聲 +" + fmtNum(m.fame));
        totalToken += m.token || 0; totalFame += m.fame || 0;
        html += '<tr><td style="white-space:nowrap;">' + (i === ms.length - 1 ? '🎁 全部完成（' + m.done + ' 項）' : '完成 ' + m.done + ' 項') + '</td><td>' + (parts.join("　") || "－") + '</td></tr>';
      });
      html += '</tbody></table>';
      var maxCardToken = 0;
      DAILY.quests.forEach(function (q) { if (q.token > maxCardToken) maxCardToken = q.token; });
      html += '<div class="empty-note" style="padding:6px 0 0;">禮物盒合計 ' + escapeHtml(tokenName) + ' ×' + totalToken + (totalFame ? '、名聲 +' + fmtNum(totalFame) : '') +
        '；卡片全抽到 ' + DAILY_TIER_NAMES[0] + ' 時一天最多再拿 ' + escapeHtml(tokenName) + ' ×' + (maxCardToken * (rules.fixedSlots + rules.killSlots)) + '。</div>';
    }

    // 依等級看今天可能抽到什麼
    var lv = dailyLevel != null ? dailyLevel : dropCalcState.level;
    html += '<div class="section-title">依等級查看可能抽到的任務</div>';
    html += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">' +
      '<label for="dailyLevelInput" style="font-size:13px;color:var(--text-dim);">你的等級</label>' +
      '<input id="dailyLevelInput" type="number" min="1" max="999" placeholder="輸入等級..." value="' + (lv != null ? lv : "") + '" ' +
      'style="width:110px;padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:4px;color:var(--text);font-size:14px;">' +
      '</div>';
    html += '<div id="dailyByLevel"></div>';

    // 全部擊殺任務一覽
    html += '<div class="section-title">擊殺任務一覽 <span class="count">（每格：要打幾隻／經驗；R代幣看評級）</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" id="dailyKillTable" style="min-width:640px;"><thead><tr><th>角色等級</th>';
    for (var t = 0; t < tierCount; t++) {
      var tk = brackets.length && brackets[0].tiers[t] ? brackets[0].tiers[t].token : null;
      html += '<th style="text-align:center;">' + dailyTierBadge(t) + (tk != null ? '<br><span style="font-weight:400;">代幣 ×' + tk + '</span>' : '') + '</th>';
    }
    html += '</tr></thead><tbody>';
    brackets.forEach(function (b) {
      html += '<tr data-daily-bracket="' + b.minLevel + '-' + b.maxLevel + '"><td style="white-space:nowrap;">Lv' + b.minLevel + ' ~ ' + b.maxLevel + '</td>';
      for (var t2 = 0; t2 < tierCount; t2++) {
        var q = b.tiers[t2];
        html += '<td style="text-align:center;white-space:nowrap;">' + (q ? q.need + ' 隻<br><span style="color:var(--text-faint);font-size:12px;">' + bigNumHtml(q.exp || 0, "+") + '</span>' : '－') + '</td>';
      }
      html += '</tr>';
    });
    html += '</tbody></table></div>';

    // 雜務一覽
    html += '<div class="section-title">雜務任務一覽 <span class="count">（每格：要做幾次）</span></div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>任務</th><th>等級</th>';
    for (var t3 = 0; t3 < tierCount; t3++) html += '<th style="text-align:center;">' + dailyTierBadge(t3) + '</th>';
    html += '</tr></thead><tbody>';
    groups.forEach(function (g) {
      var q0 = g.tiers[0];
      html += '<tr><td>' + escapeHtml(dailyGroupLabel(g)) + '</td><td style="white-space:nowrap;">Lv' + q0.minLevel + ' ~ ' + q0.maxLevel + '</td>';
      for (var t4 = 0; t4 < tierCount; t4++) html += '<td style="text-align:center;">' + (g.tiers[t4] ? g.tiers[t4].need : '－') + '</td>';
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div class="empty-note" style="padding:6px 0 0;">' + Object.keys(DAILY_KIND_HOW).map(function (k) {
      return '<b>' + escapeHtml(DAILY_KIND_LABEL[k]) + '</b>：' + escapeHtml(DAILY_KIND_HOW[k]);
    }).join('<br>') + '<br>「釣魚（任何地點）」在哪裡釣都算；指定地圖的只算在那張地圖釣的。</div>';

    $detail.innerHTML = html;

    function renderByLevel() {
      var box = document.getElementById("dailyByLevel");
      var rows = document.querySelectorAll("#dailyKillTable tr[data-daily-bracket]");
      var cur = dailyLevel != null ? dailyLevel : dropCalcState.level;
      if (cur == null || !(cur >= 1)) {
        box.innerHTML = '<div class="empty-note" style="padding:0 0 6px;">輸入等級後，會列出這個等級每天可能抽到的擊殺任務和雜務。</div>';
        Array.prototype.forEach.call(rows, function (tr) { tr.style.background = ""; });
        return;
      }
      var bracket = null;
      brackets.forEach(function (b) { if (cur >= b.minLevel && cur <= b.maxLevel) bracket = b; });
      Array.prototype.forEach.call(rows, function (tr) {
        tr.style.background = bracket && tr.getAttribute("data-daily-bracket") === bracket.minLevel + "-" + bracket.maxLevel ? "rgba(201,162,75,.18)" : "";
      });
      var h = '';
      h += '<div class="equip-box"><div class="row1"><span class="slot">⚔️ 擊殺任務（' + rules.killSlots + ' 張）</span>' +
        '<span class="badge">算得到的怪：Lv' + Math.max(1, cur - rules.levelWindow) + ' ~ ' + (cur + rules.levelWindow) + '</span></div>';
      if (!bracket) {
        h += '<div class="empty-note">這個等級沒有擊殺任務。</div>';
      } else {
        h += '<table class="dtable"><thead><tr><th>評級</th><th>擊殺數</th><th>經驗</th><th>' + escapeHtml(tokenName) + '</th></tr></thead><tbody>';
        bracket.tiers.forEach(function (q) {
          h += '<tr><td>' + dailyTierBadge(q.tier) + '</td><td>' + q.need + ' 隻</td><td>' + bigNumHtml(q.exp || 0, "+") + '</td><td>×' + q.token + '</td></tr>';
        });
        h += '</tbody></table>';
      }
      h += '</div>';
      var open = groups.filter(function (g) { return dailyGroupOpen(g, cur); });
      var closed = groups.filter(function (g) { return !dailyGroupOpen(g, cur); });
      h += '<div class="equip-box"><div class="row1"><span class="slot">🧺 雜務（' + rules.fixedSlots + ' 張）</span>' +
        '<span class="badge">從 ' + open.length + ' 組裡挑 ' + Math.min(rules.fixedSlots, open.length) + ' 組</span></div>';
      if (!open.length) {
        h += '<div class="empty-note">這個等級沒有雜務可以抽。</div>';
      } else {
        h += '<div style="font-size:13px;color:var(--text-dim);line-height:1.9;">' + open.map(function (g) {
          return '・' + escapeHtml(dailyGroupLabel(g)) + '　<span style="color:var(--text-faint);">' +
            g.tiers.map(function (q) { return DAILY_TIER_NAMES[q.tier] + ' ' + q.need; }).join("／") + '</span>';
        }).join('<br>') + '</div>';
      }
      if (closed.length) {
        h += '<div class="empty-note" style="padding:6px 0 0;">等級還不夠、抽不到：' + closed.map(function (g) {
          return escapeHtml(dailyGroupLabel(g)) + '（Lv' + g.tiers[0].minLevel + '）';
        }).join("、") + '</div>';
      }
      h += '</div>';
      box.innerHTML = h;
    }
    renderByLevel();
    document.getElementById("dailyLevelInput").addEventListener("input", function (e) {
      dailyLevel = e.target.value ? Number(e.target.value) : null;
      renderByLevel();
    });
  }

  // 藍圖任務列表：用下拉選單選等級區間（每 10 級一段），下面只列那一段的任務「等級／目標／獎勵物品」，
  // 點列開彈窗看完整獎勵（經驗、金幣、名聲、代幣）
  var blueprintBand = null; // 目前選的區間起點（0、10、20…），記住上次選的，切換分頁回來還在
  function blueprintBandOf(lv) { return Math.floor(lv / 10) * 10; }
  function showBlueprintBrowser() {
    currentDetail = null;
    currentView = { kind: "questtab", id: "blueprint" };
    var ids = Object.keys(MISSIONS).sort(function (a, b) {
      return MISSIONS[a].unlockLevel - MISSIONS[b].unlockLevel || Number(a) - Number(b);
    });
    var bands = [], byBand = {};
    ids.forEach(function (id) {
      var b = blueprintBandOf(MISSIONS[id].unlockLevel);
      if (!byBand[b]) { byBand[b] = []; bands.push(b); }
      byBand[b].push(id);
    });
    // 預設：沒選過的話，挑上方「你目前的等級」所在的區間（沒有剛好的就取最接近、不超過的那段），都沒有就第一段
    if (blueprintBand == null || !byBand[blueprintBand]) {
      blueprintBand = bands[0];
      if (dropCalcState.level != null) {
        bands.forEach(function (b) { if (b <= dropCalcState.level) blueprintBand = b; });
      }
    }

    var html = backButtonHtml() + questTabsHtml("blueprint");
    html += '<h2 style="margin-top:0;">🗺️ 藍圖任務 <span class="count">(' + ids.length + ')</span></h2>';
    if (!ids.length) {
      html += '<div class="empty-note">目前沒有藍圖任務資料。</div>';
      $detail.innerHTML = html;
      return;
    }
    html += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">' +
      '<label for="blueprintBandSelect" style="font-size:13px;color:var(--text-dim);">任務等級</label>' +
      '<select id="blueprintBandSelect" style="padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:4px;color:var(--text);font-size:14px;">' +
      bands.map(function (b) {
        var open = byBand[b].filter(function (id) { return !MISSIONS[id].blocked; }).length;
        return '<option value="' + b + '"' + (b === blueprintBand ? ' selected' : '') + '>Lv' + b + ' ~ ' + (b + 9) +
          '（' + byBand[b].length + ' 筆' + (open < byBand[b].length ? '，' + (byBand[b].length - open) + ' 筆未開放' : '') + '）</option>';
      }).join("") +
      '</select></div>';
    html += '<div class="empty-note" style="padding:0 0 10px;">不用接取，角色等級到了就能進行（擊殺類要等級到了之後打的才算）。點任一列看完整獎勵；點怪物或物品名稱會跳出視窗查看，關掉就能繼續看任務。</div>';
    html += '<div id="blueprintTable"></div>';
    $detail.innerHTML = html;

    function renderBand() {
      var rows = byBand[blueprintBand] || [];
      var t = '<table class="dtable"><thead><tr><th style="width:64px;">等級</th><th>需要擊殺的怪物／目標</th><th>裝備／物品獎勵</th></tr></thead><tbody>';
      rows.forEach(function (id) {
        var m = MISSIONS[id];
        t += '<tr class="clickable" data-mission-detail="' + id + '"' + (m.blocked ? ' style="opacity:.55;"' : '') + '>' +
          '<td style="white-space:nowrap;">Lv' + m.unlockLevel + '</td>' +
          '<td>' + missionTargetHtml(m, false) + (m.blocked ? '<br><span style="font-size:11.5px;color:var(--text-faint);">遊戲內目前無法完成</span>' : '') + '</td>' +
          '<td>' + (m.reward ? itemChip(m.reward, m.rewardCount || 1) : '<span style="color:var(--text-faint);">－</span>') + '</td>' +
          '</tr>';
      });
      t += '</tbody></table>';
      document.getElementById("blueprintTable").innerHTML = t;
    }
    renderBand();
    document.getElementById("blueprintBandSelect").addEventListener("change", function (e) {
      blueprintBand = Number(e.target.value);
      renderBand();
    });
  }
  function openMissionDetail(id) {
    var m = MISSIONS[String(id)];
    if (!m) return;
    var html = '<div class="section-title">🗺️ 藍圖任務 <span style="text-transform:none;">Lv' + m.unlockLevel + '</span>　<span class="count">' + escapeHtml(MISSION_KIND_LABEL[m.kind] || "") + '</span></div>';
    html += '<div class="section-title" style="margin-top:6px;">目標</div>';
    html += '<div style="font-size:13.5px;line-height:1.9;">' + missionTargetHtml(m, true) + '</div>';
    html += '<div class="empty-note" style="padding:6px 0 0;">' + escapeHtml(missionHowText(m)) + '</div>';
    html += '<div class="section-title">完成後可獲得</div>';
    html += missionRewardGridHtml(m);
    // 跟寶箱一樣走快速查看視窗（renderPeek 會開著 peekMode 呼叫進來），才不會被疊在物品視窗底下看不到
    $peekBody.innerHTML = html;
  }

  // 書信任務：列出所有交了有獎勵（名聲或金幣）的書信。規則對照遊戲 submitLetter()：
  // 每交 1 封書信（有額外材料的話同時交 count 個材料）算 1 份，每份給 fame 名聲 + gold 金幣。
  function showLetterQuestBrowser() {
    currentDetail = null;
    currentView = { kind: "questtab", id: "letter" };
    var rows = [];
    Object.keys(LETTER_SOURCE).forEach(function (letterId) {
      (LETTER_SOURCE[letterId] || []).forEach(function (ls) {
        if (!(ls.fame > 0) && !(ls.gold > 0)) return;
        var mon = MONSTERS[String(ls.monsterId)];
        var drop = mon ? monsterDropChances(mon, 1)[letterId] : null;
        rows.push({ letterId: letterId, ls: ls, monLv: mon ? mon.lv : 9999, drop: drop });
      });
    });
    rows.sort(function (a, b) { return a.monLv - b.monLv || Number(a.letterId) - Number(b.letterId); });

    var html = backButtonHtml() + questTabsHtml("letter");
    html += '<h2 style="margin-top:0;">✉️ 書信任務 <span class="count">(' + rows.length + ')</span></h2>';
    html += '<div class="empty-note" style="padding:0 0 10px;">打倒怪物掉落書信，拿去交給指定 NPC 換名聲／金幣；有「額外材料」的，每交 1 封要同時交出對應數量的材料。依掉落怪物的等級排序。</div>';
    if (!rows.length) {
      html += '<div class="empty-note">目前沒有書信任務資料。</div>';
    } else {
      html += '<div style="overflow-x:auto;"><table class="dtable" style="min-width:640px;"><thead><tr><th>書信</th><th>掉落怪物</th><th>繳交給</th><th>額外材料</th><th>每份獎勵</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var ls = r.ls;
        var monHtml = ls.monsterId != null && MONSTERS[String(ls.monsterId)]
          ? '<span class="lv-tag">Lv.' + r.monLv + '</span><span class="name-link" data-goto-monster="' + ls.monsterId + '">' + escapeHtml(MONSTERS[String(ls.monsterId)].name) + '</span>' +
            (r.drop ? '<br><span class="' + rateClassP(r.drop.p) + '">' + pctP(r.drop.p) + '</span>' : '')
          : escapeHtml(ls.monsterName || "未知怪物");
        var reward = [];
        if (ls.fame) reward.push("名聲 +" + fmtNum(ls.fame));
        if (ls.gold) reward.push(fmtNum(ls.gold) + " 金幣");
        html += '<tr>' +
          '<td style="white-space:nowrap;">' + itemChip(r.letterId) + '</td>' +
          '<td>' + monHtml + '</td>' +
          '<td>' + escapeHtml(ls.npcName) + (ls.places && ls.places.length ? '<br><span style="color:var(--text-faint);font-size:12px;">' + ls.places.map(escapeHtml).join("／") + '</span>' : '') + '</td>' +
          '<td style="white-space:nowrap;">' + (ls.itemId ? itemChip(ls.itemId, ls.count) : "－") + '</td>' +
          '<td>' + reward.join("<br>") + '</td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
    }
    $detail.innerHTML = html;
  }

  // 委託（quests.json）接取條件，照遊戲 Zv()：
  //   等級 < reqLevel → 太低；reqLevelMax 不是 null 且等級 > reqLevelMax → 太高
  //   名聲 < reqFameMin → 太低；名聲 > reqFameMax，或分頁 ceilingEffect=block 且名聲 > fameCeiling → 太高
  //   ceilingEffect=no_fame 的分頁：名聲超過 fameCeiling 還是能接，但完成不給名聲（Yv()/Qv()）
  function commissionFameMax(q, page) {
    var max = q.reqFameMax != null ? q.reqFameMax : null;
    if (page && page.ceilingEffect === "block" && page.fameCeiling != null) {
      max = max == null ? page.fameCeiling : Math.min(max, page.fameCeiling);
    }
    return max;
  }
  function commissionLevelText(q) {
    return "Lv" + q.reqLevel + " ~ " + (q.reqLevelMax != null ? "Lv" + q.reqLevelMax : "無上限");
  }
  function commissionFameText(q, page) {
    var max = commissionFameMax(q, page);
    return fmtNum(q.reqFameMin || 0) + " ~ " + (max != null ? fmtNum(max) : "無上限");
  }
  function commissionNoFameNote(page) {
    return page && page.ceilingEffect === "no_fame" && page.fameCeiling != null
      ? "名聲超過 " + fmtNum(page.fameCeiling) + " 後仍可接，但完成不再給名聲" : "";
  }

  function showCommissionBrowser() {
    currentDetail = null;
    currentView = { kind: "questtab", id: "commission" };
    // 依城鎮分組：同一城鎮有好幾個 NPC 發同一個分頁的委託時（例如獅子城新舊兩個秘書），只列一次
    var towns = [], townByKey = {};
    Object.keys(QUEST_PAGES).forEach(function (pid) {
      var page = QUEST_PAGES[pid];
      (page.boards || []).forEach(function (b) {
        var t = townByKey[b.townId];
        if (!t) { t = townByKey[b.townId] = { townId: b.townId, name: b.townName, order: b.order, pages: [] }; towns.push(t); }
        var pg = t.pages.filter(function (x) { return x.pageId === pid; })[0];
        if (!pg) { pg = { pageId: pid, page: page, npcs: [] }; t.pages.push(pg); }
        if (pg.npcs.indexOf(b.npc) === -1) pg.npcs.push(b.npc);
      });
    });
    towns.sort(function (a, b) { return a.order - b.order || a.townId - b.townId; });
    var questsByPage = {};
    Object.keys(QUESTS).forEach(function (qid) {
      var q = QUESTS[qid];
      (questsByPage[q.pageId] = questsByPage[q.pageId] || []).push({ id: qid, q: q });
    });
    Object.keys(questsByPage).forEach(function (pid) {
      questsByPage[pid].sort(function (a, b) { return a.q.reqLevel - b.q.reqLevel || (a.q.reqFameMin || 0) - (b.q.reqFameMin || 0) || Number(a.id) - Number(b.id); });
    });
    var levels = [], fames = [];
    Object.keys(QUESTS).forEach(function (qid) {
      var q = QUESTS[qid];
      if (levels.indexOf(q.reqLevel) === -1) levels.push(q.reqLevel);
      if (fames.indexOf(q.reqFameMin || 0) === -1) fames.push(q.reqFameMin || 0);
    });
    levels.sort(function (a, b) { return a - b; });
    fames.sort(function (a, b) { return a - b; });

    var selStyle = 'padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:3px;color:var(--text);font-family:inherit;font-size:13px;';
    var html = backButtonHtml() + questTabsHtml("commission");
    html += '<h2 style="margin-top:0;">📜 委託任務 <span class="count">(' + Object.keys(QUESTS).length + ')</span></h2>';
    html += '<div id="commissionBar" style="position:sticky;top:0;z-index:5;background:var(--panel);padding:8px 0 10px;margin-bottom:6px;border-bottom:1px solid var(--line);display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">' +
      '<div style="display:flex;flex-direction:column;gap:4px;"><label style="font-size:11px;color:var(--text-faint);">跳轉依據</label><select id="commissionJumpBy" style="' + selStyle + '">' +
      '<option value="town">依城鎮</option><option value="lv">依最低等級</option><option value="fame">依最低名聲</option></select></div>' +
      '<div style="display:flex;flex-direction:column;gap:4px;"><label style="font-size:11px;color:var(--text-faint);">跳到</label><select id="commissionJumpTo" style="' + selStyle + 'min-width:130px;"></select></div>' +
      '<span id="commissionJumpStatus" style="font-size:12px;color:var(--gold-hi);"></span>' +
      '</div>';
    html += '<div class="empty-note" style="padding:0 0 8px;">等級／名聲是「可接取範圍」（最低 ~ 最高），條件照遊戲接委託時的判斷。先選跳轉依據，再從第二個選單選城鎮或數值；依等級／名聲跳轉時，所有最低值相同的委託都會標黃，並跳到第一筆。</div>';

    if (!towns.length) {
      var staleData = Object.keys(QUESTS).length > 0 && !Object.keys(QUEST_PAGES).some(function (pid) { return QUEST_PAGES[pid].boards; });
      html += '<div class="empty-note">' + (staleData
        ? "委託資料是舊版（quests.js 裡沒有各城鎮委託看板欄位），請重新執行一次 update_data.py 產生新的資料檔。"
        : "目前沒有委託資料（towns.json 裡找不到委託處 NPC，或 quests.json 沒有資料）。") + '</div>';
    }
    towns.forEach(function (t) {
      html += '<div data-commission-town="' + t.townId + '">';
      html += '<div class="section-title" style="font-size:15px;">🏘️ ' + escapeHtml(t.name) + '</div>';
      t.pages.forEach(function (pg) {
        var list = questsByPage[pg.pageId] || [];
        var note = commissionNoFameNote(pg.page);
        html += '<div class="equip-box" data-commission-page="' + pg.pageId + '" style="margin-bottom:12px;">';
        html += '<div class="row1"><span class="slot">' + escapeHtml(pg.page.title) + '</span><span style="color:var(--text-faint);font-size:12px;">' + pg.npcs.map(escapeHtml).join("、") + '・' + list.length + ' 個委託</span></div>';
        if (note) html += '<div class="empty-note" style="padding:0 0 6px;">⚠️ ' + note + '</div>';
        var rowAttrs = function (q, qid) {
          return 'data-commission-row="1" data-quest-id="' + qid + '" data-town="' + t.townId + '" data-lv="' + q.reqLevel + '" data-fame="' + (q.reqFameMin || 0) + '"';
        };
        // 桌機：完整表格
        html += '<div class="cm-desktop" style="overflow-x:auto;"><table class="dtable" style="min-width:600px;"><thead><tr><th>繳交物品</th><th>相關怪物</th><th>可接等級</th><th>可接名聲</th><th>獎勵</th></tr></thead><tbody>';
        list.forEach(function (r) {
          var q = r.q, mon = MONSTERS[String(q.monsterId)];
          html += '<tr ' + rowAttrs(q, r.id) + '>' +
            '<td style="white-space:nowrap;">' + itemChip(q.itemId, q.count) + '</td>' +
            '<td>' + (mon ? '<span class="lv-tag">Lv.' + mon.lv + '</span><span class="name-link" data-goto-monster="' + q.monsterId + '">' + escapeHtml(mon.name) + '</span>' : "－") + '</td>' +
            '<td style="white-space:nowrap;">' + commissionLevelText(q) + '</td>' +
            '<td style="white-space:nowrap;">' + commissionFameText(q, pg.page) + '</td>' +
            '<td style="font-size:12.5px;white-space:nowrap;">名聲 +' + fmtNum(q.fame) + '<br>經驗 +' + fmtNum(q.exp) + '<br>' + fmtNum(q.gold) + ' 金幣</td>' +
            '</tr>';
        });
        html += '</tbody></table></div>';
        // 手機：只列接取 NPC + 等級／名聲範圍，點一下開視窗看要交的物品、相關怪物、獎勵
        html += '<div class="cm-mobile">';
        list.forEach(function (r) {
          var q = r.q;
          html += '<div ' + rowAttrs(q, r.id) + ' data-commission-detail="' + r.id + '" data-commission-detail-town="' + t.townId + '" role="button" tabindex="0" ' +
            'style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 6px;border-bottom:1px solid var(--line);cursor:pointer;">' +
            '<span class="name-link" style="font-size:14px;">' + pg.npcs.map(escapeHtml).join("、") + ' ›</span>' +
            '<span style="text-align:right;font-size:12.5px;line-height:1.6;color:var(--text-dim);white-space:nowrap;">' + commissionLevelText(q) + '<br>名聲 ' + commissionFameText(q, pg.page) + '</span>' +
            '</div>';
        });
        html += '</div></div>';
      });
      html += '</div>';
    });
    $detail.innerHTML = html;

    var $jumpBy = document.getElementById("commissionJumpBy");
    var $jumpTo = document.getElementById("commissionJumpTo");
    var $status = document.getElementById("commissionJumpStatus");
    var townNameById = {};
    towns.forEach(function (t) { townNameById[t.townId] = t.name; });
    // 頂部下拉列是 sticky，手機上會折成兩行（約 145px），固定的 scroll-margin 會讓目標被蓋住；
    // 改成每次依下拉列實際高度算出捲動位置
    function scrollBelowBar(el) {
      var bar = document.getElementById("commissionBar");
      var top = el.getBoundingClientRect().top + window.pageYOffset - (bar ? bar.offsetHeight : 0) - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    function highlight(rows) {
      Array.prototype.forEach.call($detail.querySelectorAll("[data-commission-row]"), function (tr) { tr.style.background = ""; });
      rows.forEach(function (tr) { tr.style.background = "rgba(201,162,75,.16)"; });
    }
    // 第二個選單的選項跟著第一個選單換：城鎮清單／所有委託出現過的最低等級／最低名聲
    function fillJumpOptions() {
      var mode = $jumpBy.value, opts;
      if (mode === "lv") {
        opts = '<option value="">選擇等級...</option>' + levels.map(function (v) { return '<option value="' + v + '">Lv' + v + '</option>'; }).join("");
      } else if (mode === "fame") {
        opts = '<option value="">選擇名聲...</option>' + fames.map(function (v) { return '<option value="' + v + '">' + fmtNum(v) + '</option>'; }).join("");
      } else {
        opts = '<option value="">選擇城鎮...</option>' + towns.map(function (t) { return '<option value="' + t.townId + '">' + escapeHtml(t.name) + '</option>'; }).join("");
      }
      $jumpTo.innerHTML = opts;
      highlight([]);
      $status.textContent = "";
    }
    function doJump() {
      var mode = $jumpBy.value, value = $jumpTo.value;
      highlight([]);
      $status.textContent = "";
      if (value === "") return;
      if (mode === "town") {
        var sec = $detail.querySelector('[data-commission-town="' + value + '"]');
        if (!sec) return;
        $status.textContent = "📍 " + (townNameById[value] || "");
        scrollBelowBar(sec);
        return;
      }
      // 桌機表格和手機清單都有同一組列，只找目前畫面上看得到的那一組（display:none 的 offsetParent 是 null）
      var rows = Array.prototype.slice.call($detail.querySelectorAll("[data-commission-row][data-" + mode + '="' + value + '"]'))
        .filter(function (el) { return el.offsetParent !== null; });
      if (!rows.length) { $status.textContent = "沒有對應的委託"; return; }
      highlight(rows);
      var townCount = rows.map(function (r) { return r.getAttribute("data-town"); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).length;
      // 手機版的列看不到城鎮名稱，所以跳完在下拉列旁邊標出目前所在城鎮
      $status.textContent = "📍 " + (townNameById[rows[0].getAttribute("data-town")] || "") +
        (rows.length > 1 ? "（共 " + rows.length + " 筆" + (townCount > 1 ? "，分布在 " + townCount + " 個城鎮" : "") + "）" : "");
      scrollBelowBar(rows[0]);
    }
    $jumpBy.addEventListener("change", fillJumpOptions);
    $jumpTo.addEventListener("change", doJump);
    fillJumpOptions();
  }

  // 從更新紀錄點某個委託／委託分類過來：開委託任務頁，捲到那一筆（或那個分類的框）並標黃。
  // target 是「q:委託編號」或「p:分類編號」；同一個分類可能在好幾個城鎮都有，取畫面上第一個。
  function focusCommissionTarget(target) {
    var type = target.charAt(0), id = target.slice(2);
    var sel = type === "q" ? '[data-commission-row][data-quest-id="' + id + '"]' : '[data-commission-page="' + id + '"]';
    // 桌機表格和手機清單各有一組列，只取看得到的那一組（display:none 的 offsetParent 是 null）
    var hits = Array.prototype.slice.call($detail.querySelectorAll(sel)).filter(function (el) { return el.offsetParent !== null; });
    var $status = document.getElementById("commissionJumpStatus");
    if (!hits.length) {
      if ($status) $status.textContent = "委託任務頁裡沒有這一筆（可能沒有城鎮的委託處在發）";
      return;
    }
    var marks = type === "q" ? hits : Array.prototype.slice.call(hits[0].querySelectorAll("[data-commission-row]"));
    marks.forEach(function (el) { el.style.background = "rgba(201,162,75,.16)"; });
    var townSec = hits[0].closest("[data-commission-town]");
    var townTitle = townSec ? townSec.querySelector(".section-title") : null;
    if ($status && townTitle) $status.textContent = "📍 " + townTitle.textContent.replace(/^\S+\s*/, "") + (type === "q" && hits.length > 1 ? "（共 " + hits.length + " 處）" : "");
    var bar = document.getElementById("commissionBar");
    var top = hits[0].getBoundingClientRect().top + window.pageYOffset - (bar ? bar.offsetHeight : 0) - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  // 委託詳細視窗（手機版點 NPC 開啟），沿用更新紀錄／寶箱共用的那個彈出視窗
  function openCommissionDetail(qid, townId) {
    var q = QUESTS[String(qid)];
    if (!q) return;
    var page = QUEST_PAGES[String(q.pageId)] || {};
    var boards = (page.boards || []).filter(function (b) { return String(b.townId) === String(townId); });
    var npcNames = boards.map(function (b) { return b.npc; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var mon = MONSTERS[String(q.monsterId)];
    var drop = mon ? monsterDropChances(mon, 1)[q.itemId] : null;
    var otherDroppers = (DROP_INDEX[String(q.itemId)] || []).filter(function (d) { return String(d.m) !== String(q.monsterId); })
      .map(function (d) { return d.m; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).length;
    var noFameNote = commissionNoFameNote(page);

    var html = '<div class="section-title">📜 ' + escapeHtml(page.title || "委託") + '</div>';
    html += '<div class="detail-sub" style="margin-bottom:12px;">' + escapeHtml(boards.length ? boards[0].townName : "") +
      (npcNames.length ? '・' + npcNames.map(escapeHtml).join("、") : "") + '</div>';
    html += '<div class="section-title" style="margin-top:6px;">要繳交的物品</div>';
    html += '<div class="map-chip-row">' + itemChip(q.itemId, q.count) + '</div>';
    html += '<div class="section-title">相關怪物</div>';
    if (mon) {
      html += '<div style="font-size:13.5px;line-height:1.8;">' +
        '<span class="lv-tag">Lv.' + mon.lv + '</span><span class="name-link" data-goto-monster="' + q.monsterId + '">' + escapeHtml(mon.name) + '</span>' +
        (drop ? '　掉落機率 <span class="' + rateClassP(drop.p) + '">' + pctP(drop.p) + '</span>' : '') + '<br>' +
        '<span style="color:var(--text-dim);font-size:12.5px;">出現地圖：' + escapeHtml((mon.maps || []).map(mapName).join("、") || "－") + '</span>' +
        (otherDroppers ? '<br><span style="color:var(--text-faint);font-size:12px;">另有 ' + otherDroppers + ' 種怪物也會掉這個物品（點物品看全部）</span>' : '') +
        '</div>';
    } else {
      html += '<div class="empty-note" style="padding:0;">資料裡沒有對應的怪物。</div>';
    }
    html += '<div class="section-title">接取條件</div>';
    html += '<div style="font-size:13.5px;line-height:1.8;">等級：' + commissionLevelText(q) + '<br>名聲：' + commissionFameText(q, page) +
      (noFameNote ? '<br><span style="color:var(--gold-hi);font-size:12.5px;">⚠️ ' + noFameNote + '</span>' : '') + '</div>';
    html += '<div class="section-title">獎勵</div>';
    html += '<div class="equip-stat-grid">' +
      '<div>名聲<br><b>' + bigNumHtml(q.fame, "+") + '</b></div>' +
      '<div>經驗<br><b>' + bigNumHtml(q.exp, "+") + '</b></div>' +
      '<div>金幣<br><b>' + bigNumHtml(q.gold) + '</b></div>' +
      '</div>';
    $changelogBody.innerHTML = html;
    $changelogBackdrop.style.display = "flex";
  }

  // ---------- 任務攻略：進度記錄（只存在這台瀏覽器，查詢頁沒有存檔可讀，進度要玩家自己勾）----------
  var QUEST_PROGRESS_KEY = "hopeQuestProgress";
  function loadQuestProgress(lineId) {
    try {
      var all = JSON.parse(localStorage.getItem(QUEST_PROGRESS_KEY) || "{}");
      return Array.isArray(all[lineId]) ? all[lineId] : [];
    } catch (e) { return []; }
  }
  function saveQuestProgress(lineId, seqs) {
    try {
      var all = JSON.parse(localStorage.getItem(QUEST_PROGRESS_KEY) || "{}");
      all[lineId] = seqs;
      localStorage.setItem(QUEST_PROGRESS_KEY, JSON.stringify(all));
    } catch (e) { /* 無痕模式等存不了就算了，畫面照常顯示 */ }
  }

  var WEEKDAY_LABEL = ["", "週一", "週二", "週三", "週四", "週五", "週六", "週日"];
  function npcWhereText(name, mapIds, kill) {
    var maps = (mapIds || []).map(function (mid) { return townName(mid); }).join("／");
    return (kill ? "打倒／挑戰 " : "找 ") + "<b>" + escapeHtml(name || "未知 NPC") + "</b>" + (maps ? "（" + escapeHtml(maps) + "）" : "");
  }
  // 劇情旗標翻成人看得懂的前置條件
  function questFlagText(flag, currentLineId) {
    var info = QUEST_FLAG_INFO[String(flag)];
    if (!info) return "需要劇情進度 #" + flag + "（資料裡查不到是哪個對話給的）";
    if (info.lineId != null) {
      if (String(info.lineId) === String(currentLineId)) return "先完成本線 步驟 " + info.seq + "：" + escapeHtml(info.partName);
      return '先完成〔<span class="name-link" data-open-questline="' + info.lineId + '">' + escapeHtml(info.lineTitle) + '</span>〕步驟 ' + info.seq + "：" + escapeHtml(info.partName);
    }
    var who = (info.npcs || []).map(function (n) { return npcWhereText(n.name, n.mapIds, n.kill); }).join("　或　");
    var lineLinks = (info.lineIds || []).filter(function (lid) { return String(lid) !== String(currentLineId) && MAIN_QUEST_LINES[String(lid)]; })
      .map(function (lid) { return '〔<span class="name-link" data-open-questline="' + lid + '">' + escapeHtml(MAIN_QUEST_LINES[String(lid)].title) + '</span>〕'; });
    return "先" + (who || "完成前置劇情") + " 完成前置對話" + (lineLinks.length ? "（屬於 " + lineLinks.join("、") + "）" : "");
  }
  function questExtraText(e) {
    switch (e.k) {
      case "levelMax": return "等級不能超過 " + e.v;
      case "fameMax": return "名聲不能超過 " + fmtNum(e.v);
      case "hour": return "限 " + e.v + " 點整那一小時";
      case "weekday": return "限" + (WEEKDAY_LABEL[e.v] || ("星期代碼 " + e.v));
      case "sex": return e.v === "male" ? "限男性角色" : "限女性角色";
      case "anyJob": return "要已經轉職";
      case "noJob": return "要還沒轉職（初心者）";
      case "job": return "限職業：" + escapeHtml(e.v);
      case "party": return "隊伍要 " + e.v + " 人";
      case "never": return "此分支目前遊戲判定不會成立";
      default: return "";
    }
  }
  function mapReqText(mid, currentLineId) {
    var r = MAP_REQS[String(mid)];
    if (!r) return "";
    var parts = [];
    if (r.reqLevel) parts.push("Lv" + r.reqLevel);
    if (r.reqItem) parts.push("身上帶著 " + itemChip(r.reqItem));
    if (r.reqFlag) parts.push(r.reqNote ? "先" + escapeHtml(r.reqNote) : questFlagText(r.reqFlag, currentLineId));
    return parts.length ? "進入〔" + escapeHtml(mapName(mid)) + "〕需要：" + parts.join("、") : "";
  }
  function questItemSourceText(iid) {
    var lines = [];
    var gives = QUEST_ITEM_GIVES[String(iid)] || [];
    if (gives.length) {
      // 共用同一棵對話樹的 NPC 合併成一筆，列第一位，其餘寫在括號裡
      var groups = [], groupByTree = {};
      gives.forEach(function (g) {
        var key = g.treeId != null ? "t" + g.treeId : "r" + g.npcRow;
        if (groupByTree[key]) { groupByTree[key].others.push(g.npcName); return; }
        groupByTree[key] = { first: g, others: [] };
        groups.push(groupByTree[key]);
      });
      lines.push("取得方式：" + groups.map(function (grp) {
        return npcWhereText(grp.first.npcName, grp.first.mapIds, grp.first.kill) +
          (grp.others.length ? '<span style="opacity:.7;">（另有 ' + grp.others.length + " 位共用同一段對話：" + grp.others.map(escapeHtml).join("、") + "）</span>" : "");
      }).join("　或　") + " 取得");
    } else {
      var ks = itemKillSourceText(iid);
      if (ks) lines.push(ks);
    }
    var dropN = dropMonsterCount(iid), shopN = (SHOP_INDEX[String(iid)] || []).length, mallN = MALL_INDEX.items[String(iid)] ? 1 : 0;
    if (dropN || shopN || mallN) {
      lines.push("另外：" + [dropN ? dropN + " 種怪物會掉落" : "", shopN ? "商店有賣" : "", mallN ? "名品館有賣" : ""].filter(Boolean).join("、") + "（點道具看詳細）");
    }
    return lines.join("<br>");
  }

  // 步驟有 flagId：多個方塊是同一個結果的不同達成方式；沒有 flagId：是這位 NPC 在本線的多段對話（遊戲 partNpcOpenFlags() 的規則），不是擇一
  function questReqsHint(part, n) {
    return part.flagId == null
      ? '這位 NPC 在本線有 ' + n + ' 段劇情對話，以下分別列出每一段的條件（順序以前置條件為準）：'
      : '以下 ' + n + ' 種方式擇一即可：';
  }

  // 含有「遊戲判定永遠不成立」條件的分支（未婚限制、職業碼 20200）不列出，只回報被略過幾筆
  function questUsableReqs(part) {
    var all = part.requirements || [];
    var list = all.filter(function (req) { return !(req.extra || []).some(function (e) { return e.k === "never"; }); });
    return { list: list, hidden: all.length - list.length };
  }
  function questHiddenNote(n) {
    return n ? '<div class="empty-note" style="padding:0 0 6px;">另有 ' + n + ' 種分支遊戲判定不會成立，未列出。</div>' : "";
  }
  // 對照遊戲 id()：有 flagId 的步驟看 flag 有沒有拿到（這裡＝玩家有沒有勾）；
  // 沒有 flagId 的步驟，只要排在它後面的某個有 flagId 步驟完成，就算完成。完成數只計算有 flagId 的步驟。
  function questProgressState(line, checked) {
    var lastFlagDoneIdx = -1;
    line.parts.forEach(function (p, idx) {
      if (p.flagId != null && checked.indexOf(p.seq) !== -1) lastFlagDoneIdx = idx;
    });
    var doneAt = line.parts.map(function (p, idx) {
      return p.flagId != null ? checked.indexOf(p.seq) !== -1 : (idx < lastFlagDoneIdx || checked.indexOf(p.seq) !== -1);
    });
    var countable = line.parts.filter(function (p) { return p.flagId != null; });
    return {
      doneAt: doneAt,
      done: countable.filter(function (p) { return checked.indexOf(p.seq) !== -1; }).length,
      countable: countable.length,
      next: line.parts.filter(function (p, idx) { return !doneAt[idx]; })[0],
      autoDone: function (idx) { return line.parts[idx].flagId == null && idx < lastFlagDoneIdx; }
    };
  }

  function showQuestLineDetail(lineId) {
    var line = MAIN_QUEST_LINES[String(lineId)];
    if (!line) return;
    currentDetail = null;
    var doneSeqs = loadQuestProgress(String(lineId));
    var progress = questProgressState(line, doneSeqs);
    var html = backButtonHtml();
    html += '<div class="section-title"><span class="name-link" id="questLineBackToList" style="cursor:pointer;">← 主線任務</span></div>';
    html += '<div class="detail-title" style="font-size:19px;margin-bottom:8px;">' + escapeHtml(line.title) +
      (line.jobRelated ? ' <span class="badge tag-harvest">職業進度</span>' : '') + '</div>';

    if (line.communityNote) {
      html += '<div style="background:var(--note-bg);border:1px solid var(--note-line);border-radius:10px;padding:12px 14px;margin-bottom:18px;font-size:13px;line-height:1.7;">' +
        '<div style="color:var(--note-ink);font-weight:700;margin-bottom:4px;">💡 社群攻略補充（非本站遊戲資料查到的，僅供參考）</div>' +
        escapeHtml(line.communityNote) +
        '</div>';
    }

    function renderReqBox(req) {
      var reqMapNames = (req.mapIds || []).map(function (mid) { return townName(mid); }).join("、");
      var out = '<div style="border:1px solid var(--line-hi);border-radius:4px;padding:8px 10px;margin-bottom:6px;background:rgba(255,255,255,.02);">';
      if (req.npcName || reqMapNames) {
        out += '<div style="font-size:12.5px;color:var(--gold-hi);margin-bottom:4px;">' +
          (req.npcName ? (req.kill ? "對象（戰鬥觸發）：" : "NPC：") + escapeHtml(req.npcName) : "") +
          (reqMapNames ? "　地圖：" + escapeHtml(reqMapNames) : "") +
          '</div>';
      }
      var mapReqs = (req.mapIds || []).map(function (mid) { return mapReqText(mid, lineId); }).filter(Boolean);
      mapReqs.forEach(function (t) { out += '<div class="empty-note" style="padding:0 0 4px;">🚪 ' + t + '</div>'; });
      var badges = [];
      if (req.lv) badges.push("等級 " + req.lv);
      if (req.fame) badges.push("名聲 " + fmtNum(req.fame));
      if (req.gold) badges.push("金幣 " + fmtNum(req.gold));
      if (badges.length) out += '<div class="badge-row" style="margin-bottom:6px;">' + badges.map(function (b) { return '<span class="badge">' + b + '</span>'; }).join('') + '</div>';
      var conds = (req.need || []).map(function (f) { return questFlagText(f, lineId); })
        .concat((req.extra || []).map(questExtraText).filter(Boolean));
      if (conds.length) {
        out += '<div style="font-size:12.5px;line-height:1.7;margin-bottom:4px;">' + conds.map(function (c) { return "・" + c; }).join("<br>") + '</div>';
      }
      if (req.items && req.items.length) {
        var takes = req.takes || [];
        out += '<div style="font-size:12.5px;margin:2px 0;">要帶著：</div>';
        out += '<div class="map-chip-row">' + req.items.map(function (it) {
          return itemChip(it[0], it[1]) + (takes.indexOf(it[0]) !== -1 ? '<span class="empty-note" style="padding:0 6px 0 0;">（會被收走）</span>' : '');
        }).join('') + '</div>';
        req.items.forEach(function (it) {
          var src = questItemSourceText(it[0]);
          if (src) out += '<div class="empty-note" style="padding:2px 0 0;">' + itemNamePrefix(it[0]) + src + '</div>';
        });
      }
      if (req.gives && req.gives.length) {
        out += '<div style="font-size:12.5px;margin:6px 0 2px;">完成後拿到：</div><div class="map-chip-row">' + req.gives.map(function (iid) { return itemChip(iid); }).join('') + '</div>';
      }
      out += '</div>';
      return out;
    }
    function itemNamePrefix(iid) {
      return ITEMS[iid] ? "〔" + escapeHtml(ITEMS[iid].name) + "〕" : "";
    }

    // ---- 進度 / 如何開始 ----
    var doneCount = progress.done;
    var nextPart = progress.next;
    html += '<div style="background:rgba(201,170,90,.10);border:1px solid var(--gold-hi);border-radius:4px;padding:12px 14px;margin-bottom:18px;font-size:13px;line-height:1.7;">';
    html += '<div style="font-weight:700;margin-bottom:4px;">🧭 目前進度：' + progress.done + ' / ' + progress.countable +
      (progress.countable !== line.parts.length ? '<span style="font-weight:400;color:var(--text-faint);font-size:12px;">（跟遊戲一樣只計算有劇情進度標記的步驟）</span>' : '') + '</div>';
    if (!nextPart) {
      html += '<div>這條線的步驟都勾完了 🎉</div>';
    } else if (line.chains && line.chains.length) {
      // 遊戲的 questGuide() 也不拿有 chains 的線去規劃，而是直接照各職業的 chains 步驟走，這裡同樣導去看 chains
      html += '<div>' + (doneCount === 0 ? "<b>如何開始：</b>" : "<b>下一步：</b>") + '先決定要轉哪個職業，照下方「各職業轉職流程」依序完成。</div>';
    } else {
      html += '<div style="margin-bottom:6px;">' + (doneCount === 0 ? "<b>如何開始：</b>" : "<b>下一步：</b>") +
        "步驟 " + nextPart.seq + "：" + escapeHtml(nextPart.name) +
        (nextPart.npcName ? "　→ " + npcWhereText(nextPart.npcName, nextPart.mapIds) : "") + '</div>';
      var nextUsable = questUsableReqs(nextPart);
      var nextReqs = nextUsable.list;
      if (nextReqs.length > 1) html += '<div class="empty-note" style="padding:0 0 4px;">' + questReqsHint(nextPart, nextReqs.length) + '</div>';
      nextReqs.forEach(function (req) { html += renderReqBox(req); });
      html += questHiddenNote(nextUsable.hidden);
      if (!nextReqs.length) html += '<div class="empty-note" style="padding:0;">遊戲資料沒有列出這一步的對話條件，請直接找 NPC 對話看看。</div>';
    }
    html += '<div class="empty-note" style="padding:6px 0 0;">進度是你自己在下方勾選的，只存在這台瀏覽器；本站讀不到遊戲存檔。</div>';
    html += '</div>';

    // ---- 遊戲內建的轉職流程（chains，只有轉職線有）----
    if (line.chains && line.chains.length) {
      html += '<div class="section-title">各職業轉職流程（遊戲資料）</div>';
      line.chains.forEach(function (chain) {
        html += '<div class="equip-box" style="margin-bottom:10px;"><div class="row1"><span class="slot">' + escapeHtml(chain.name) + '</span></div>';
        html += '<ol style="margin:4px 0 0 18px;padding:0;font-size:12.5px;line-height:1.8;">';
        chain.steps.forEach(function (st) {
          var bits = [st.kind === "kill" && st.monsterId != null && MONSTERS[String(st.monsterId)]
            ? '打倒／挑戰 <span class="name-link" data-goto-monster="' + st.monsterId + '">' + escapeHtml(st.name) + '</span>' +
              ((st.mapIds || []).length ? "（" + escapeHtml(st.mapIds.map(townName).join("／")) + "）" : "")
            : (st.row != null || st.name ? npcWhereText(st.name, st.mapIds, st.kind !== "npc") : "")];
          if (st.lv) bits.push("等級 " + st.lv);
          if (st.need && st.need.length) bits.push(st.need.map(function (f) { return questFlagText(f, lineId); }).join("、"));
          if (st.needs && st.needs.length) bits.push("帶著 " + st.needs.map(function (n) { return itemChip(n[0], n[1]); }).join(""));
          if (st.gives && st.gives.length) bits.push("拿到 " + st.gives.map(function (iid) { return itemChip(iid); }).join(""));
          if (st.job) bits.push("<b>完成轉職</b>");
          html += '<li>' + bits.filter(Boolean).join("　") + '</li>';
        });
        html += '</ol></div>';
      });
    }

    html += '<div class="section-title">完整流程</div>';
    html += '<div class="empty-note" style="padding:0 0 8px;">同一步驟列出多個方塊時，是不同的達成方式（遊戲會依對話分支順序判定），擇一即可。</div>';

    line.parts.forEach(function (part, partIdx) {
      var mapNames = (part.mapIds || []).map(function (mid) { return mapName(mid); }).join("、");
      var isDone = progress.doneAt[partIdx];
      var autoDone = progress.autoDone(partIdx);
      html += '<div class="equip-box" style="margin-bottom:10px;' + (isDone ? "opacity:.55;" : "") + '">';
      html += '<div class="row1"><label style="cursor:pointer;display:flex;align-items:center;gap:6px;">' +
        '<input type="checkbox" data-quest-done="' + part.seq + '"' + (isDone ? " checked" : "") + (autoDone ? " disabled" : "") + '>' +
        '<span class="slot">步驟 ' + part.seq + '：' + escapeHtml(part.name) + '</span></label>' +
        (autoDone ? '<span style="font-size:11.5px;color:var(--text-faint);">後面的步驟已完成，這步自動算完成</span>' : '') + '</div>';
      html += '<div class="empty-note" style="padding:0 0 8px;">' +
        (part.npcName ? "NPC：" + escapeHtml(part.npcName) : "") +
        (mapNames ? "　地圖：" + escapeHtml(mapNames) : "") +
        '</div>';
      var usable = questUsableReqs(part);
      var reqs = usable.list;
      html += questHiddenNote(usable.hidden);
      if (reqs.length) {

        if (line.jobRelated) {
          // 職業進度相關的線（轉職、2轉試驗）才按職業分組。分組依據只用資料確定的：
          // 1. 條件裡有限定職業（conds 的 has_job 職業碼）→「限 X」
          // 2. 對話會轉職的 NPC（update_data.py 的 CONFIRMED_JOB_BY_NPC_ROW，已用對話樹 change_job_id 核對）→「可轉職成 X」
          // 用道具名稱推測的（jobConfirmed=false）不採用
          var jobGroups = {}; var jobOrder = [];
          reqs.forEach(function (req) {
            var jobConds = (req.extra || []).filter(function (e) { return e.k === "job"; }).map(function (e) { return e.v; });
            var key = jobConds.length ? "限職業：" + jobConds.filter(function (v, i, a) { return a.indexOf(v) === i; }).join("、")
              : (req.guessedJob && req.jobConfirmed ? "可轉職成：" + req.guessedJob : "不分職業");
            if (!jobGroups[key]) { jobGroups[key] = []; jobOrder.push(key); }
            jobGroups[key].push(req);
          });
          jobOrder.forEach(function (key) {
            var group = jobGroups[key];
            if (jobOrder.length > 1 || key !== "不分職業") {
              html += '<div class="empty-note" style="padding:6px 0 4px;color:var(--text);font-weight:600;">' + escapeHtml(key) +
                (group.length > 1 ? "　（下面每一個方塊都是不同的達成方式，擇一即可）" : "") + '</div>';
            } else if (group.length > 1) {
              html += '<div class="empty-note" style="padding:4px 0 4px;">' + questReqsHint(part, group.length) + '</div>';
            }
            group.forEach(function (req) { html += renderReqBox(req); });
          });
        } else {
          // 一般劇情線：如果同一步驟有多種達成方式，只標「達成方式擇一」，不提職業
          if (reqs.length > 1) {
            html += '<div class="empty-note" style="padding:4px 0 4px;">' + questReqsHint(part, reqs.length) + '</div>';
          }
          reqs.forEach(function (req) { html += renderReqBox(req); });
        }
      }
      html += '</div>';
    });

    $detail.innerHTML = html;
    document.getElementById("questLineBackToList").addEventListener("click", showQuestLineBrowser);
    Array.prototype.forEach.call($detail.querySelectorAll("[data-quest-done]"), function (box) {
      box.addEventListener("change", function () {
        var seq = Number(box.getAttribute("data-quest-done"));
        var seqs = loadQuestProgress(String(lineId)).filter(function (s) { return s !== seq; });
        if (box.checked) seqs.push(seq);
        saveQuestProgress(String(lineId), seqs);
        showQuestLineDetail(lineId);
      });
    });
  }

  var BATTLE_PET_INFO = window.BATTLE_PET_INFO || { kinds: [], growthTypes: [], levels: {}, auras: {}, skills: [], upgrades: [], gearSlots: [], gear: [], crafts: [], stoneCrafts: [] };
  var BPET_STAT_LABEL = { hp: "HP", ap: "AP", atk: "攻擊", hit: "命中", crit: "爆擊", def: "防禦", eva: "迴避", reviveCost: "復活費用", sp: "SP", exp: "所需經驗" };
  var BPET_AURA_LABEL = { atk: "攻擊", mag: "魔法", def: "防禦", hit: "命中", eva: "迴避", aspd: "攻速", crit: "爆擊", mspd: "移速", hp: "HP", ap: "AP" };

  // 寵物的取得方式（寵物本身就是物品：ITEM_OBTAIN 是 update_data.py 照遊戲所有取得管道算的；進化來的看 PET_EVOLVE_FROM）。
  // 一階寵物（蛋／種子）幾乎都是打怪掉落，列表上直接標出來，詳細頁再列出會掉的怪。
  var OBTAIN_KIND_LABEL = {
    drop: "打怪掉落", box: "開箱", shop: "商店", gamble: "擲十八啦", fusion: "合成", forge: "鍛造", radix: "拉迪克斯",
    hero: "英雄神話", fishing: "釣魚", exchange: "NPC 兌換", cook: "料理", mission: "藍圖任務", gem: "寶石合成",
    alchemy: "煉金", smelt: "鎔解", melt: "熔解", craft: "製作", pet: "寵物", start: "初始道具", daily: "每日任務", decompose: "分解", convert: "轉換",
    marble: "哈比兔大富翁", costume: "時裝（布布）", aura: "光環（祭司）", petdex: "寵物圖鑑獎勵",
    wardrobe: "時裝設計師", bpetdex: "戰寵裝備圖鑑", festival: "節慶活動", sale: "限時特賣", couple: "情侶商店"
  };
  function petObtainKinds(petId) {
    var kinds = ((ITEM_OBTAIN || {})[String(petId)] || []).slice();
    if ((PET_EVOLVE_FROM[String(petId)] || []).length) kinds.push("evolve");
    var p = PET_INFO[String(petId)];
    if (p && p.master && p.master.kind) kinds.push("petMaster");
    if ((PET_SMELT_FROM[String(petId)] || []).length) kinds.push("petSmelt");
    return kinds;
  }
  function petObtainText(petId) {
    var kinds = petObtainKinds(petId);
    if (!kinds.length) return "查不到取得方式";
    return kinds.map(function (k) {
      if (k === "evolve") return "上一階進化";
      if (k === "petMaster") return "7 階進化（5 隻 6 階交給寵物大師）";
      if (k === "petSmelt") return "寵物冶煉（7 階吃掉指定寵物）";
      if (k === "drop") return "打怪掉落（" + dropMonsterCount(petId) + " 種怪）";
      return OBTAIN_KIND_LABEL[k] || k;
    }).join("・");
  }
  // 詳細頁「取得方式」：打怪掉落列出會掉的怪（掉率高的在前），開箱列出寶箱，擲十八啦說明規則，其他管道請到物品頁看
  function petObtainHtml(petId) {
    var id = String(petId);
    // 進化／7 階進化／冶煉在下面各有自己的區塊，這裡只列「直接拿得到」的管道
    var kinds = petObtainKinds(id).filter(function (k) { return ["evolve", "petMaster", "petSmelt"].indexOf(k) === -1; });
    if (!kinds.length) return '';
    // 怪物表可能有二、三十列，預設收起來（標題就寫出摘要），不然要捲很久才看得到下面的進化／加成
    var html = '<details class="fold-section"><summary class="section-title">取得方式：' + escapeHtml(petObtainText(id)) +
      '<span class="fold-hint">點擊展開</span></summary>';
    if (kinds.indexOf("drop") !== -1) {
      var seen = {}, rows = [];
      (DROP_INDEX[id] || []).forEach(function (d) {
        var mon = MONSTERS[String(d.m)];
        if (!mon || seen[d.m]) return;
        seen[d.m] = true;
        var c = monsterDropChances(mon, 1)[id];
        if (c) rows.push({ m: d.m, mon: mon, p: c.p });
      });
      rows.sort(function (a, b) { return b.p - a.p; });
      html += '<div class="empty-note" style="padding:0 0 8px;">打倒下面的怪物有機率掉落（共 ' + rows.length + ' 種，點怪物看牠在哪裡）：</div>';
      html += '<div style="overflow-x:auto;margin-bottom:14px;"><table class="dtable"><thead><tr><th>怪物</th><th>出現地圖</th><th>掉落機率</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        html += '<tr class="clickable" data-goto-monster="' + r.m + '"><td>' + monsterIconHtml(r.m, 32) +
          '<span class="lv-tag">Lv.' + r.mon.lv + '</span><span class="name-link">' + escapeHtml(r.mon.name) + '</span></td>' +
          '<td>' + escapeHtml(r.mon.maps.map(mapName).join("、") || "-") + '</td>' +
          '<td><span class="' + rateClassP(r.p) + '">' + pctP(r.p) + '</span></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    if (kinds.indexOf("box") !== -1) {
      html += '<div class="empty-note" style="padding:0 0 6px;">開寶箱取得：</div><div class="map-chip-row" style="margin-bottom:14px;">' +
        (ITEM_TO_BOXES[id] || []).map(function (b) { return itemChip(b.boxId, null, '<span class="rate low">' + boxPctText(b.pct) + '</span>'); }).join('') + '</div>';
    }
    if (kinds.indexOf("gamble") !== -1 && GM_DICE && String(GM_DICE.prizeEgg) === id) {
      html += '<div style="font-size:13px;margin-bottom:14px;">帶 ' + itemChip(GM_DICE.entryEgg) + ' 找〔復活節兔子〕擲十八啦，贏了（50%）得到這隻，輸了入場蛋會被收走。</div>';
    }
    var others = kinds.filter(function (k) { return ["drop", "box", "gamble"].indexOf(k) === -1; });
    if (others.length) {
      html += '<div style="font-size:13px;margin-bottom:14px;">也可以從「' + others.map(function (k) { return OBTAIN_KIND_LABEL[k] || k; }).join("、") +
        '」取得，詳細請看物品頁 ' + itemChip(id) + '。</div>';
    }
    return html + '</details>';
  }

  // ---------- 7 階寵物（2026-10-08 新增，規則照遊戲 bundle）----------
  // 6 階寵物沒有材料進化了，7 階改成兩套機制：
  //  A. 寵物大師「7 階進化」（petMasterPlan／Fx／Mx／Nx／Vx）：交出 5 隻「+9 而且經驗餵滿」的 6 階寵物＋手續費，5 隻都會消失。
  //     稀有度點數決定抽一般／稀有／超稀有，種族權重決定哪一族，類型權重決定攻擊／魔法／綜合，同一格有好幾隻就平分；
  //     抽到的「稀有度＋種族」沒有對應的 7 階寵物就是失敗。
  //  B. 寵物冶煉家「寵物冶煉」（petSmeltRows／petSmelt／SS）：7 階本體養到 +9，吃掉指定的寵物＋寵物之魂＋金幣，
  //     有機率變成 .G 寵物；失敗時本體照 PET_SMELT_FAIL 的權重掉到 +0～+9，被吃掉的寵物和材料一樣沒了。
  // 下面這幾張表寫死在遊戲程式裡（不在資料檔），遊戲改了要跟著改：xx／Sx／Cx／wx／Tx／Dx／Ox／kx／Ax／Bx。
  var PET_SMELT_FAIL = window.PET_SMELT_FAIL || [];
  var PET_SOUL_ID = window.PET_SOUL_ID;
  var PET_NPC_TOWNS = window.PET_NPC_TOWNS || {};
  var PET_FAMILY_LABEL = { seed: "種子", piya: "咕咕", bird: "鳥蛋", sky: "天蛋", dragon: "黑龍", mand: "曼德拉", fox: "三尾狐" };
  var PET_RARITY_LABEL = { normal: "一般", rare: "稀有", super: "超稀有" };
  var PET_KIND_LABEL = { atk: "攻擊", mag: "魔法", mix: "綜合" };
  var PET_MASTER_FAMILIES = ["seed", "piya", "bird", "sky", "dragon", "mand", "fox"];
  var PET_MASTER_RARITIES = ["normal", "rare", "super"];
  var PET_MASTER_KINDS = ["atk", "mag", "mix"];
  var PET_MASTER_COUNT = 5;
  var PET_MASTER_SPECIAL = { dragon: 1, mand: 1, fox: 1 };
  // 一隻 6 階提供多少「種族權重」；null＝這一族沒有一般，資料寫 normal 的也當稀有算
  var PET_MASTER_FAMILY_PT = {
    seed: { normal: 80, rare: 100, super: 120 }, piya: { normal: 60, rare: 80, super: 100 }, bird: { normal: 40, rare: 60, super: 80 },
    sky: { normal: null, rare: 60, super: 80 }, dragon: { normal: null, rare: 10, super: 20 },
    mand: { normal: null, rare: 10, super: 20 }, fox: { normal: null, rare: 10, super: 20 }
  };
  var PET_MASTER_RARITY_AT = { normal: 100, rare: 200, super: 400 }; // 稀有度點數的三條門檻
  var PET_MASTER_KIND_OWN = 20, PET_MASTER_KIND_OTHER = 2;
  var PET_MASTER_FEE = {
    seed: { normal: 2e6, rare: 4e6, super: 8e6 }, piya: { normal: 6e6, rare: 12e6, super: 24e6 }, bird: { normal: 18e6, rare: 36e6, super: 72e6 },
    sky: { normal: 36e6, rare: 36e6, super: 72e6 }, dragon: { normal: 108e6, rare: 108e6, super: 216e6 },
    mand: { normal: 108e6, rare: 108e6, super: 216e6 }, fox: { normal: 108e6, rare: 108e6, super: 216e6 }
  };
  function petMasterRarity(m) {
    return m.rarity === "normal" && PET_MASTER_FAMILY_PT[m.family].normal === null ? "rare" : m.rarity;
  }
  function petMasterRarityPt(m) {
    var r = petMasterRarity(m);
    if (PET_MASTER_SPECIAL[m.family]) return r === "super" ? 80 : 50;
    return r === "super" ? 50 : r === "rare" ? 40 : 20;
  }
  // 6 階沒有 kind 欄位，遊戲 jx() 用攻擊／魔法的基礎值判斷：只有一邊的看那邊；兩邊都有的話，一般＝綜合，稀有以上看哪邊高
  function petMasterKind(p) {
    if (p.master && p.master.kind) return p.master.kind;
    var atk = p.stats.atk, mag = p.stats.mag;
    if (mag === 0 && atk > 0) return "atk";
    if (atk === 0 && mag > 0) return "mag";
    if (p.master && petMasterRarity(p.master) === "normal") return "mix";
    return atk > mag ? "atk" : mag > atk ? "mag" : "mix";
  }
  function petMasterRarityOdds(pt) {
    var at = PET_MASTER_RARITY_AT;
    function lerp(lo, hi) { return Math.min(1, Math.max(0, (pt - lo) / (hi - lo))); }
    var t;
    if (pt >= at.rare) { t = lerp(at.rare, at.super); return { fail: 0, normal: 0, rare: 1 - t, super: t }; }
    if (pt >= at.normal) { t = lerp(at.normal, at.rare); return { fail: 0, normal: 1 - t, rare: t, super: 0 }; }
    t = lerp(0, at.normal);
    return { fail: 1 - t, normal: t, rare: 0, super: 0 };
  }
  function petMasterShare(weights, keys) {
    var total = keys.reduce(function (s, k) { return s + weights[k]; }, 0), out = {};
    keys.forEach(function (k) { out[k] = total > 0 ? weights[k] / total : 1 / keys.length; });
    return out;
  }
  var PET_MASTER_OUTPUT_IDS = Object.keys(PET_INFO).filter(function (id) { return PET_INFO[id].master && PET_INFO[id].master.kind; });
  // pets：交出去的 6 階寵物資料（PET_INFO 的項目）。回傳各種點數、手續費、失敗機率、每隻 7 階的機率（0～1）
  function petMasterOdds(pets) {
    var family = {}, kind = { atk: 0, mag: 0, mix: 0 }, rarityPt = 0, fee = 0;
    PET_MASTER_FAMILIES.forEach(function (f) { family[f] = 0; });
    pets.forEach(function (p) {
      var r = petMasterRarity(p.master), own = petMasterKind(p);
      rarityPt += petMasterRarityPt(p.master);
      family[p.master.family] += PET_MASTER_FAMILY_PT[p.master.family][r] || 0;
      PET_MASTER_KINDS.forEach(function (k) { kind[k] += k === own ? PET_MASTER_KIND_OWN : PET_MASTER_KIND_OTHER; });
      fee += PET_MASTER_FEE[p.master.family][r];
    });
    function match(r, f, k) {
      return PET_MASTER_OUTPUT_IDS.filter(function (id) {
        var m = PET_INFO[id].master;
        return petMasterRarity(m) === r && m.family === f && (k === undefined || m.kind === k);
      });
    }
    var rarity = petMasterRarityOdds(rarityPt), familyShare = petMasterShare(family, PET_MASTER_FAMILIES);
    var fail = rarity.fail, odds = {};
    PET_MASTER_RARITIES.forEach(function (r) {
      if (!(rarity[r] > 0)) return;
      PET_MASTER_FAMILIES.forEach(function (f) {
        if (!(familyShare[f] > 0)) return;
        if (!match(r, f).length) { fail += rarity[r] * familyShare[f]; return; }
        var kinds = PET_MASTER_KINDS.filter(function (k) { return match(r, f, k).length > 0; });
        var kindShare = petMasterShare(kind, kinds);
        kinds.forEach(function (k) {
          if (!(kindShare[k] > 0)) return;
          var hit = match(r, f, k);
          hit.forEach(function (id) { odds[id] = (odds[id] || 0) + rarity[r] * familyShare[f] * kindShare[k] / hit.length; });
        });
      });
    });
    return { rarityPt: rarityPt, rarity: rarity, family: family, familyShare: familyShare, kind: kind, fee: fee, fail: fail, odds: odds };
  }
  // 反查：這隻寵物可以由哪幾隻 7 階冶煉出來
  var PET_SMELT_FROM = {};
  Object.keys(PET_INFO).forEach(function (id) {
    ((PET_INFO[id].smelt || {}).to || []).forEach(function (t) {
      (PET_SMELT_FROM[String(t.to)] || (PET_SMELT_FROM[String(t.to)] = [])).push({ from: id, rate: t.rate });
    });
  });

  function pct1(p) { return (Math.round(p * 1000) / 10) + "%"; }
  function petMasterTagText(p) {
    return PET_FAMILY_LABEL[p.master.family] + "・" + PET_RARITY_LABEL[petMasterRarity(p.master)] + "・" + PET_KIND_LABEL[petMasterKind(p)];
  }
  function petNpcText(role, fallback) {
    var n = PET_NPC_TOWNS[role];
    return n ? n.towns.map(townName).join("、") + "的「" + n.name + "」" : "「" + fallback + "」";
  }
  function petLinkChip(id, suffixHtml) {
    var p = PET_INFO[String(id)];
    return '<span class="map-chip" data-open-pet="' + id + '">' + itemIconHtml(id, 20) + escapeHtml(p ? p.name : "#" + id) +
      (suffixHtml ? ' ' + suffixHtml : '') + '</span>';
  }
  // 7 階進化模擬器：選 5 隻 6 階，照遊戲公式算出每隻 7 階的機率。prefill：預先選好的寵物 id（不足 5 隻的留空）
  function petMasterSimHtml(prefill) {
    var sixIds = Object.keys(PET_INFO).filter(function (id) { return PET_INFO[id].tier === 6 && PET_INFO[id].master; });
    if (!sixIds.length) return '';
    var html = '<div class="equip-box" style="margin-bottom:14px;">' +
      '<div style="font-size:13.5px;margin-bottom:8px;">🧮 <b>7 階進化模擬器</b>：選 ' + PET_MASTER_COUNT + ' 隻要交出去的 6 階寵物（可以重複選同一種）</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">';
    for (var i = 0; i < PET_MASTER_COUNT; i++) {
      var cur = prefill && prefill[i] != null ? String(prefill[i]) : "";
      html += '<select class="pm-sim-pick" style="padding:7px 8px;max-width:100%;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:3px;color:var(--text);">' +
        '<option value="">（第 ' + (i + 1) + ' 隻）</option>';
      PET_MASTER_FAMILIES.forEach(function (f) {
        var ids = sixIds.filter(function (id) { return PET_INFO[id].master.family === f; });
        if (!ids.length) return;
        html += '<optgroup label="' + PET_FAMILY_LABEL[f] + '">' + ids.map(function (id) {
          var p = PET_INFO[id];
          return '<option value="' + id + '"' + (id === cur ? ' selected' : '') + '>' + escapeHtml(p.name) + '（' +
            PET_RARITY_LABEL[petMasterRarity(p.master)] + '・' + PET_KIND_LABEL[petMasterKind(p)] + '）</option>';
        }).join('') + '</optgroup>';
      });
      html += '</select>';
    }
    return html + '</div><div id="pmSimOut"></div></div>';
  }
  function renderPetMasterSim() {
    var out = document.getElementById("pmSimOut");
    if (!out) return;
    var pets = Array.prototype.map.call(document.querySelectorAll(".pm-sim-pick"), function (s) { return PET_INFO[s.value]; }).filter(Boolean);
    if (pets.length < PET_MASTER_COUNT) {
      out.innerHTML = '<div class="empty-note" style="padding:0;">還要再選 ' + (PET_MASTER_COUNT - pets.length) + ' 隻。</div>';
      return;
    }
    var r = petMasterOdds(pets);
    function parts(share, labels) {
      return Object.keys(labels).filter(function (k) { return share[k] > 0; })
        .map(function (k) { return labels[k] + ' <span class="rate">' + pct1(share[k]) + '</span>'; }).join('　') || '-';
    }
    var kindShare = petMasterShare(r.kind, PET_MASTER_KINDS);
    var html = '<div style="font-size:13px;line-height:1.9;margin-bottom:8px;">' +
      '稀有度點數 <b>' + r.rarityPt + '</b> → ' + parts(r.rarity, PET_RARITY_LABEL) + '<br>' +
      '種族 → ' + parts(r.familyShare, PET_FAMILY_LABEL) + '<br>' +
      '類型 → ' + parts(kindShare, PET_KIND_LABEL) + '<span style="color:var(--text-faint);">（那一族沒有的類型會剔掉再重新分配）</span><br>' +
      '手續費 ' + bigNumHtml(r.fee) + ' 希望幣　失敗（' + PET_MASTER_COUNT + ' 隻都不會回來）<span class="rate' + (r.fail > 0 ? '' : ' low') + '">' + pct1(r.fail) + '</span></div>';
    var ids = Object.keys(r.odds).filter(function (id) { return r.odds[id] > 0; }).sort(function (a, b) { return r.odds[b] - r.odds[a] || a - b; });
    html += '<div style="overflow-x:auto;"><table class="dtable"><thead><tr><th>可能進化成</th><th>分類</th><th>機率</th></tr></thead><tbody>';
    ids.forEach(function (id) {
      html += '<tr class="clickable" data-open-pet="' + id + '"><td>' + itemIconHtml(id, 28) + '<span class="name-link">' + escapeHtml(PET_INFO[id].name) + '</span></td>' +
        '<td>' + petMasterTagText(PET_INFO[id]) + '</td><td><span class="' + rateClassP(r.odds[id]) + '">' + pct1(r.odds[id]) + '</span></td></tr>';
    });
    out.innerHTML = html + '</tbody></table></div>';
  }
  function bindPetMasterSim() {
    Array.prototype.forEach.call(document.querySelectorAll(".pm-sim-pick"), function (s) { s.addEventListener("change", renderPetMasterSim); });
    renderPetMasterSim();
  }
  // 7 階進化的共通規則（6 階、7 階的詳細頁和寵物列表共用）
  function petMasterRulesHtml() {
    var at = PET_MASTER_RARITY_AT;
    function row(f) {
      var pt = PET_MASTER_FAMILY_PT[f], fee = PET_MASTER_FEE[f];
      return '<tr><td>' + PET_FAMILY_LABEL[f] + '</td>' + PET_MASTER_RARITIES.map(function (r) {
        return '<td>' + (pt[r] === null ? '<span class="rate low">-</span>' : '權重 ' + pt[r] + '・點數 ' + petMasterRarityPt({ family: f, rarity: r }) +
          '・' + bigNumHtml(fee[r])) + '</td>';
      }).join('') + '</tr>';
    }
    var families = PET_MASTER_FAMILIES.filter(function (f) {
      return Object.keys(PET_INFO).some(function (id) { return PET_INFO[id].tier === 6 && PET_INFO[id].master && PET_INFO[id].master.family === f; });
    });
    return '<details class="fold-section"><summary class="section-title">7 階進化規則<span class="fold-hint">點擊展開</span></summary>' +
      '<ol style="font-size:13px;line-height:1.85;margin:0 0 10px;padding-left:20px;">' +
      '<li>到 ' + escapeHtml(petNpcText("petMaster", "寵物大師")) + '，交出 <b>' + PET_MASTER_COUNT + ' 隻 6 階寵物</b>：每隻都要 <b>+9 而且經驗餵到 100%</b>，出戰中的那隻不能交。</li>' +
      '<li>不管成功或失敗，<b>' + PET_MASTER_COUNT + ' 隻都會消失</b>，手續費（' + PET_MASTER_COUNT + ' 隻各自的金額加總）也照扣。成功拿到的是 +0、未鑑定的 7 階。</li>' +
      '<li><b>稀有度</b>：把 ' + PET_MASTER_COUNT + ' 隻的「點數」加起來。' + at.normal + ' 點＝100% 一般，' + at.rare + ' 點＝100% 稀有，' + at.super +
      ' 點＝100% 超稀有，中間照比例混（例：150 點＝一般 50%、稀有 50%；250 點＝稀有 75%、超稀有 25%）。</li>' +
      '<li><b>種族</b>：照 ' + PET_MASTER_COUNT + ' 隻的「權重」比例抽。混到別族時，如果抽中的稀有度在那一族沒有 7 階寵物，就算<b>失敗</b>。</li>' +
      '<li><b>類型</b>（攻擊／魔法／綜合）：每隻給自己的類型 ' + PET_MASTER_KIND_OWN + '、另外兩種各 ' + PET_MASTER_KIND_OTHER +
      '，照比例抽；同一格有好幾隻 7 階就平分。6 階的類型看基礎能力：只有攻擊或只有魔法的就是那一種，兩種都有的「一般」算綜合、「稀有以上」看哪個高。</li>' +
      '</ol><div style="overflow-x:auto;margin-bottom:14px;"><table class="dtable"><thead><tr><th>一隻 6 階提供</th>' +
      PET_MASTER_RARITIES.map(function (r) { return '<th>' + PET_RARITY_LABEL[r] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      families.map(row).join('') + '</tbody></table></div></details>';
  }
  function petMasterSectionHtml(petId, p) {
    if (!p.master || (p.tier !== 6 && !p.master.kind)) return '';
    var m = p.master, r = petMasterRarity(m), html = '', prefill = [];
    if (p.tier === 6) {
      html += '<div class="section-title">7 階進化 <span class="count">(' + escapeHtml(petMasterTagText(p)) + ')</span></div>' +
        '<div style="font-size:13.5px;line-height:1.8;margin-bottom:10px;">這隻沒有材料進化，要湊 <b>' + PET_MASTER_COUNT + ' 隻 +9、經驗 100% 的 6 階</b>交給' +
        escapeHtml(petNpcText("petMaster", "寵物大師")) + '，會全部被吃掉、換一隻 7 階。<br>牠交出去時算：種族〔' + PET_FAMILY_LABEL[m.family] +
        '〕權重 <span class="rate">+' + (PET_MASTER_FAMILY_PT[m.family][r] || 0) + '</span>、稀有度點數 <span class="rate">+' + petMasterRarityPt(m) +
        '</span>、類型〔' + PET_KIND_LABEL[petMasterKind(p)] + '〕、手續費 ' + bigNumHtml(PET_MASTER_FEE[m.family][r]) + '。</div>';
      for (var i = 0; i < PET_MASTER_COUNT; i++) prefill.push(petId);
    } else {
      // 預設幫忙選一組「同族、同稀有度、同類型」的 6 階，讓玩家先看到大概的機率再自己換
      var six = Object.keys(PET_INFO).filter(function (id) { var q = PET_INFO[id]; return q.tier === 6 && q.master && q.master.family === m.family; });
      var sameRarity = six.filter(function (id) { return petMasterRarity(PET_INFO[id].master) === r; });
      var sameKind = sameRarity.filter(function (id) { return petMasterKind(PET_INFO[id]) === m.kind; });
      var pool = sameKind.length ? sameKind : sameRarity.length ? sameRarity : six;
      for (var j = 0; pool.length && j < PET_MASTER_COUNT; j++) prefill.push(pool[j % pool.length]);
      html += '<div class="section-title">取得方式：7 階進化 <span class="count">(' + escapeHtml(petMasterTagText(p)) + ')</span></div>' +
        '<div style="font-size:13.5px;line-height:1.8;margin-bottom:10px;">湊 <b>' + PET_MASTER_COUNT + ' 隻 +9、經驗 100% 的 6 階</b>交給' +
        escapeHtml(petNpcText("petMaster", "寵物大師")) + '，' + PET_MASTER_COUNT + ' 隻全部被吃掉，有機率換到這隻。要抽中牠，三關都要中：' +
        '稀有度抽到〔' + PET_RARITY_LABEL[r] + '〕、種族抽到〔' + PET_FAMILY_LABEL[m.family] + '〕、類型抽到〔' + PET_KIND_LABEL[m.kind] + '〕' +
        '（同一格還有別隻就再平分）。所以盡量交〔' + PET_FAMILY_LABEL[m.family] + '〕族、類型是〔' + PET_KIND_LABEL[m.kind] + '〕的 6 階：</div>' +
        '<div class="map-chip-row" style="margin-bottom:10px;">' + six.map(function (id) {
          return petLinkChip(id, '<span class="rate low">' + PET_RARITY_LABEL[petMasterRarity(PET_INFO[id].master)] + '・' + PET_KIND_LABEL[petMasterKind(PET_INFO[id])] + '</span>');
        }).join('') + '</div>';
    }
    return html + petMasterSimHtml(prefill) + petMasterRulesHtml();
  }
  function petSmeltCondHtml(fromId, sm) {
    var needs = sm.needs.map(function (n) {
      return petLinkChip(n.id, '<span class="rate low">' + (n.grow > 0 ? '+' + n.grow + ' 以上' : '不限成長') + '</span>');
    }).join('');
    return '<div style="font-size:13px;line-height:1.8;">本體 ' + petLinkChip(fromId, '<span class="rate low">+' + sm.grow + '</span>') + '（不能是出戰中）</div>' +
      '<div style="font-size:12.5px;color:var(--text-dim);margin:6px 0;">要吃掉的寵物（共 ' + sm.needs.length + ' 隻，出戰中的不算）：</div>' +
      '<div class="map-chip-row">' + needs + '</div>' +
      '<div style="font-size:12.5px;color:var(--text-dim);margin:8px 0 6px;">另外要：</div>' +
      '<div class="map-chip-row">' + itemChip(PET_SOUL_ID, sm.soul) + '<span class="map-chip" style="cursor:default;">' + bigNumHtml(sm.gold) + ' 希望幣</span></div>';
  }
  function petSmeltFailHtml() {
    var total = PET_SMELT_FAIL.reduce(function (s, w) { return s + w; }, 0);
    if (!total) return '';
    return '<div style="font-size:12.5px;color:var(--text-faint);line-height:1.8;margin-top:8px;">失敗時：被吃掉的寵物、寵物之魂、希望幣都不會退，' +
      '本體留著但經驗歸零，成長階段重抽 → ' + PET_SMELT_FAIL.map(function (w, g) { return '+' + g + '：' + pct1(w / total); }).join('、') + '。</div>';
  }
  function petSmeltSectionHtml(petId, p) {
    var html = '';
    var from = PET_SMELT_FROM[String(petId)] || [];
    if (from.length) {
      html += '<div class="section-title">取得方式：寵物冶煉 <span class="count">(' + from.length + ' 隻 7 階可以冶煉成牠)</span></div>' +
        '<div class="empty-note" style="padding:0 0 10px;">到 ' + escapeHtml(petNpcText("petSmelt", "寵物冶煉家")) +
        '，拿下面任何一隻 7 階當本體冶煉。成功後本體直接變成這隻（+0）；機率高的排前面。</div>';
      from.slice().sort(function (a, b) { return b.rate - a.rate || a.from - b.from; }).forEach(function (f) {
        var sm = PET_INFO[f.from].smelt;
        html += '<details class="fold-section equip-box" style="margin-bottom:10px;"><summary style="font-size:13.5px;">' +
          '<span class="name-link" data-open-pet="' + f.from + '">' + escapeHtml(PET_INFO[f.from].name) + '</span> 冶煉，' +
          '<span class="rate">' + pct1(f.rate / 10000) + '</span><span class="fold-hint">看條件</span></summary>' +
          '<div style="margin-top:10px;">' + petSmeltCondHtml(f.from, sm) + '</div></details>';
      });
      html += petSmeltFailHtml();
    }
    if (p.smelt) {
      var sm2 = p.smelt, okRate = sm2.to.reduce(function (s, t) { return s + t.rate; }, 0) / 10000;
      html += '<div class="section-title">寵物冶煉 <span class="count">(成功率 ' + pct1(okRate) + ')</span></div>' +
        '<div class="equip-box" style="margin-bottom:10px;">' +
        '<div class="empty-note" style="padding:0 0 8px;">到 ' + escapeHtml(petNpcText("petSmelt", "寵物冶煉家")) + '，把這隻當本體冶煉：</div>';
      sm2.to.forEach(function (t) {
        var toPet = PET_INFO[String(t.to)];
        html += '<div style="font-size:13.5px;margin-bottom:4px;">可冶煉成 <span class="name-link" data-open-pet="' + t.to + '">' +
          escapeHtml(toPet ? toPet.name : "#" + t.to) + '</span>，<span class="rate">' + pct1(t.rate / 10000) + '</span></div>';
      });
      html += '<div style="font-size:13px;color:var(--text-faint);margin-bottom:8px;">冶煉失敗，<span class="rate low">' + pct1(1 - okRate) + '</span></div>' +
        petSmeltCondHtml(petId, sm2) + petSmeltFailHtml() + '</div>';
    }
    return html;
  }

  function showPetBrowser(tierFilter) {
    var allIds = Object.keys(PET_INFO).sort(function (a, b) {
      return (PET_INFO[a].tier - PET_INFO[b].tier) || (PET_INFO[a].lv - PET_INFO[b].lv);
    });
    var tiers = Array.from(new Set(allIds.map(function (id) { return PET_INFO[id].tier; }))).sort(function (a, b) { return a - b; });
    var petIds = tierFilter ? allIds.filter(function (id) { return PET_INFO[id].tier === tierFilter; }) : allIds;

    if (tierFilter === "bpet") {
      var html2 = '<h2 style="margin-top:0;">🐉 戰寵列表 <span class="count">(' + BATTLE_PET_INFO.kinds.length + ')</span></h2>';
      html2 += '<div style="margin-bottom:12px;">' +
        '<label style="font-size:12.5px;color:var(--text-faint);margin-right:8px;">跳到階級</label>' +
        '<select id="petTierFilter" style="padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:3px;color:var(--text);">' +
        '<option value="">全部</option>' +
        tiers.map(function (t) { return '<option value="' + t + '">' + t + ' 階</option>'; }).join('') +
        '<option value="bpet" selected>戰寵</option>' +
        '</select></div>';
      html2 += '<div class="empty-note" style="padding:0 0 10px;">戰寵是跟一般寵物完全獨立的系統，同一時間只能帶一隻出戰，可以升級、進化、裝備、學技能。點名稱看完整資料。</div>';
      html2 += '<ul class="result-list">';
      BATTLE_PET_INFO.kinds.forEach(function (k) {
        html2 += '<li class="result-item" data-open-bpet="' + k.kind + '">' +
          '<span class="rname">' + itemIconHtml(k.itemId, 32) + escapeHtml(k.name) + '</span>' +
          '<span class="rmeta">' + escapeHtml(ELEMENT_LABEL[k.element] || k.element) + '屬性　' + (k.stages || []).length + ' 個進化階段</span>' +
          '</li>';
      });
      html2 += '</ul>';
      $detail.innerHTML = html2;
      document.getElementById("petTierFilter").addEventListener("change", function (e) {
        showPetBrowser(e.target.value ? (e.target.value === "bpet" ? "bpet" : Number(e.target.value)) : null);
      });
      return;
    }

    var html = '<h2 style="margin-top:0;">🐾 寵物列表 <span class="count">(' + petIds.length + (tierFilter ? " / 共 " + allIds.length : "") + ')</span></h2>';
    html += '<div style="margin-bottom:12px;">' +
      '<label style="font-size:12.5px;color:var(--text-faint);margin-right:8px;">跳到階級</label>' +
      '<select id="petTierFilter" style="padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:3px;color:var(--text);">' +
      '<option value=""' + (!tierFilter ? " selected" : "") + '>全部</option>' +
      tiers.map(function (t) { return '<option value="' + t + '"' + (tierFilter === t ? " selected" : "") + '>' + t + ' 階</option>'; }).join('') +
      '<option value="bpet">戰寵</option>' +
      '</select></div>';
    html += '<div class="empty-note" style="padding:0 0 10px;">出戰中的寵物才會生效（遊戲改版後已經沒有飽食度，加成只看成長階段）。點寵物名稱看牠 9 個成長階段各自提供多少能力。</div>';
    if (tierFilter === 6 || tierFilter === 7) {
      html += '<div class="empty-note" style="padding:0 0 10px;">7 階有兩種：一種是把 ' + PET_MASTER_COUNT + ' 隻 6 階交給寵物大師換來的，' +
        '另一種（名字有 .G）是拿 7 階去找寵物冶煉家、吃掉指定的寵物冶煉出來的。點寵物看牠各自的條件。</div>' +
        petMasterSimHtml([]) + petMasterRulesHtml();
    }
    if (!petIds.length) {
      html += '<div class="empty-note">這個階級沒有寵物資料。</div>';
    } else {
      html += '<ul class="result-list">';
      petIds.forEach(function (pid) {
        var p = PET_INFO[pid];
        html += '<li class="result-item" data-open-pet="' + pid + '">' +
          '<span class="rname">' + itemIconHtml(pid, 32) + '<span>' + escapeHtml(p.name) +
          '<span class="pet-obtain">取得：' + escapeHtml(petObtainText(pid)) + '</span></span></span>' +
          '<span class="rmeta">' + (p.master ? escapeHtml(petMasterTagText(p)) + '　' : '') + p.tier + '階　Lv' + p.lv + '・名聲 ' + fmtNum(p.fame) + '</span>' +
          '</li>';
      });
      html += '</ul>';
    }
    $detail.innerHTML = html;
    bindPetMasterSim();
    document.getElementById("petTierFilter").addEventListener("change", function (e) {
      showPetBrowser(e.target.value ? (e.target.value === "bpet" ? "bpet" : Number(e.target.value)) : null);
    });
  }

  function showBattlePetDetail(kind, growthTypeId) {
    kind = String(kind);
    var k = BATTLE_PET_INFO.kinds.find(function (kk) { return String(kk.kind) === kind; });
    if (!k) return;
    growthTypeId = growthTypeId != null ? String(growthTypeId) : "0";

    var html = backButtonHtml();
    html += '<div class="section-title"><span class="name-link" id="bpetBackToList" style="cursor:pointer;">← 戰寵列表</span></div>';
    html += '<div class="detail-title" style="font-size:19px;margin-bottom:8px;">' + itemIconHtml(k.itemId, 64) + escapeHtml(k.name) + '</div>';
    html += '<div class="badge-row" style="margin-bottom:14px;">' +
      '<span class="el-chip" style="color:var(--' + (ELEMENT_CLASS[k.element] || "el-none") + ')">' + escapeHtml(ELEMENT_LABEL[k.element] || k.element) + '屬性</span>' +
      '<span class="badge">最高等級 ' + BATTLE_PET_INFO.maxLevel + '</span>' +
      '</div>';

    if (k.stages && k.stages.length) {
      html += '<div class="section-title">進化階段</div>';
      // 每個階段的外觀：遊戲 buildArenaBattlePet 用 models[grade]，沒有就用 model
      html += '<div class="map-chip-row" style="margin-bottom:14px;">' + k.stages.map(function (s, idx) {
        var stageIcon = modelIconHtml((k.models && k.models[idx]) || k.model, 48);
        return '<span class="map-chip' + (stageIcon ? ' bpet-stage-chip' : '') + '">' + stageIcon + (idx + 1) + '. ' + escapeHtml(s) + '</span>';
      }).join('') + '</div>';
    }

    if (BATTLE_PET_INFO.upgrades && BATTLE_PET_INFO.upgrades.length) {
      html += '<div class="section-title">進化需求（所有戰寵共用）</div>';
      html += '<table class="dtable" style="margin-bottom:14px;"><thead><tr><th>階段</th><th>等級</th><th>材料</th><th>金幣</th><th>成功率</th></tr></thead><tbody>';
      BATTLE_PET_INFO.upgrades.forEach(function (u) {
        html += '<tr><td>' + (k.stages ? escapeHtml(k.stages[u.fromGrade] || u.fromGrade) : u.fromGrade) + ' → ' + (k.stages ? escapeHtml(k.stages[u.toGrade] || u.toGrade) : u.toGrade) + '</td>' +
          '<td>Lv' + u.level + '</td>' +
          '<td>' + itemChip(u.itemId, u.itemCount) + '</td>' +
          '<td>' + fmtNum(u.cost) + '</td>' +
          '<td><span class="rate' + (u.ratePct < 50 ? " low" : "") + '">' + u.ratePct + '%</span></td>' +
          '</tr>';
      });
      html += '</tbody></table>';
    }

    var growthTypes = BATTLE_PET_INFO.growthTypes || [];
    if (growthTypes.length) {
      html += '<div class="section-title">屬性成長（依天賦分級，天賦要進化到第2階段之後才會知道是哪一種）</div>';
      html += '<div style="margin-bottom:10px;">' + growthTypes.map(function (gt) {
        var active = String(gt.id) === growthTypeId;
        return '<span class="hint-chip bpet-gt-tab" data-gt="' + gt.id + '" style="cursor:pointer;margin-right:6px;' + (active ? "border-color:var(--gold);color:var(--gold-hi);" : "") + '">' + escapeHtml(gt.name) + '（機率 ' + (gt.weight / 100).toFixed(1) + '%）</span>';
      }).join('') + '</div>';

      var levelRows = (BATTLE_PET_INFO.levels[kind] || {})[growthTypeId] || [];
      var sampleLevels = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].filter(function (lv) { return lv <= levelRows.length; });
      if (levelRows.length) {
        var statKeys = ["hp", "ap", "atk", "hit", "crit", "def", "eva", "sp", "reviveCost", "exp"];
        html += '<div class="empty-note" style="padding:0 0 8px;">下面只抽樣列出幾個等級（1/10/20.../100），不是全部100等都列出來。</div>';
        html += '<table class="dtable" style="margin-bottom:14px;"><thead><tr><th>等級</th>' + statKeys.map(function (sk) { return '<th>' + BPET_STAT_LABEL[sk] + '</th>'; }).join('') + '</tr></thead><tbody>';
        sampleLevels.forEach(function (lv) {
          var row = levelRows[lv - 1];
          html += '<tr><td>Lv' + lv + '</td>' + statKeys.map(function (sk) { return '<td>' + fmtNum(row[sk]) + '</td>'; }).join('') + '</tr>';
        });
        html += '</tbody></table>';
      }

      var auraRows = (BATTLE_PET_INFO.auras[kind] || {})[growthTypeId] || [];
      if (auraRows.length) {
        var auraKeys = Object.keys(BPET_AURA_LABEL);
        html += '<div class="section-title">給主人的加成（戰寵出戰時，主人會額外獲得這些加成）</div>';
        html += '<div class="empty-note" style="padding:0 0 8px;">一樣只抽樣列出幾個等級。</div>';
        html += '<table class="dtable" style="margin-bottom:14px;"><thead><tr><th>等級</th>' + auraKeys.map(function (ak) { return '<th>' + BPET_AURA_LABEL[ak] + '</th>'; }).join('') + '</tr></thead><tbody>';
        sampleLevels.forEach(function (lv) {
          var row = auraRows[lv - 1];
          if (!row) return;
          html += '<tr><td>Lv' + lv + '</td>' + auraKeys.map(function (ak) { return '<td>' + fmtNum(row[ak]) + '</td>'; }).join('') + '</tr>';
        });
        html += '</tbody></table>';
      }
    }

    var skills = (BATTLE_PET_INFO.skills || []).filter(function (s) { return s.pet === 0 || String(s.pet) === kind; });
    if (skills.length) {
      html += '<div class="section-title">技能 <span class="count">(' + skills.length + ')</span></div>';
      skills.forEach(function (s) {
        html += '<div class="equip-box" style="margin-bottom:10px;">';
        html += '<div class="row1"><span class="slot">' + bpetSkillIconHtml(s.icon, 32) + escapeHtml(s.name) + '</span><span class="rate">開放等級 Lv' + s.unlockLevel + '</span></div>';
        html += '<div class="empty-note" style="padding:0 0 8px;">' + escapeHtml((s.levels && s.levels[0] && s.levels[0].tip) || "") + '</div>';
        if (s.levels && s.levels.length) {
          html += '<table class="dtable"><thead><tr><th>技能等級</th><th>SP</th><th>AP</th><th>威力</th><th>冷卻</th></tr></thead><tbody>';
          s.levels.forEach(function (lvl, idx) {
            html += '<tr><td>' + (idx + 1) + '</td><td>' + lvl.sp + '</td><td>' + lvl.ap + '</td><td>' + lvl.power + '</td><td>' + (lvl.cooldownMs / 1000) + '秒</td></tr>';
          });
          html += '</tbody></table>';
        }
        html += '</div>';
      });
    }

    var gearForKind = (BATTLE_PET_INFO.gear || []).filter(function (g) { return String(g.pet) === kind; });
    if (gearForKind.length) {
      html += '<div class="section-title">專屬裝備 <span class="count">(' + gearForKind.length + ')</span></div>';
      html += '<table class="dtable"><thead><tr><th>裝備</th><th>需求等級</th><th>攻擊</th><th>防禦</th><th>HP</th><th>AP</th></tr></thead><tbody>';
      gearForKind.sort(function (a, b) { return a.lv - b.lv; }).forEach(function (g) {
        html += itemLinkRow(g.id, '<td>Lv' + g.lv + '</td><td>' + fmtNum(g.atk) + '</td><td>' + fmtNum(g.def) + '</td><td>' + fmtNum(g.hp) + '</td><td>' + fmtNum(g.ap) + '</td>');
      });
      html += '</tbody></table>';
    }

    $detail.innerHTML = html;
    document.getElementById("bpetBackToList").addEventListener("click", function () { showPetBrowser("bpet"); });
    Array.prototype.slice.call(document.querySelectorAll(".bpet-gt-tab")).forEach(function (tab) {
      tab.addEventListener("click", function () { showBattlePetDetail(kind, tab.getAttribute("data-gt")); });
    });
  }

  // 進化要準備的材料：跟在「可進化 ○○，xx%」下一行
  function petEvolveMatsHtml(mats) {
    if (!mats || !mats.length) return '<div style="font-size:12.5px;color:var(--text-dim);margin-top:6px;">需要材料：不需要材料</div>';
    return '<div style="font-size:12.5px;color:var(--text-dim);margin-top:8px;margin-bottom:6px;">需要材料：</div>' +
      '<div class="map-chip-row">' + mats.map(function (mid) { return itemChip(mid); }).join('') + '</div>';
  }

  // ---------- 寵物鑑定（2026-09 新系統，規則照遊戲 bundle 的 appraisePet／petAppraisalInput／O_／E_／A_）----------
  //   新收養的寵物都是「未鑑定」；到寵物鑑定師付「寵物賣價」的金幣鑑定一次，出戰中的那隻不能鑑定
  //   10-16 改版（bundle _m(rng, "pet", "pet")）：先照 PET_APPR_COUNT 抽「出幾條」（跟階級無關），再從下面 12 種不重複挑那麼多種，
  //   每條再抽檔位 k（PET_APPR_ROLL，沒有 0 檔），數值 = k × 權重 ÷ 5
  //   只有「出戰中」那隻的鑑定屬性會加到角色身上；進化成 6 階的寵物，鑑定會清掉、變回未鑑定
  //   種類編號照遊戲現行的 c_：1攻 2魔 3命中 4迴避 5防禦 6必殺 7攻速 8移速 11 HP% 12 AP% 13增傷 14減傷
  //   （10-16 起攻速權重 15、移速 10，跟之前對調）
  var PET_APPR_KINDS = [[1, 25], [2, 25], [5, 25], [7, 15], [8, 10], [3, 10], [4, 10], [6, 10], [11, 10], [12, 10], [13, 5], [14, 5]];
  var PET_APPR_KIND_NAME = { 1: "攻擊力", 2: "魔法力", 3: "命中率", 4: "迴避率", 5: "防禦力", 6: "必殺技", 7: "攻擊速度", 8: "移動速度", 11: "HP", 12: "AP", 13: "增加傷害", 14: "減少傷害" };
  var PET_APPR_PCT_KINDS = { 11: 1, 12: 1, 13: 1, 14: 1 };
  var PET_APPR_ROLL = [[-2, 15], [-1, 29], [1, 29.5], [2, 25], [3, 1], [4, 0.5]]; // [倍率 k, 機率%]（遊戲 om.pet）
  var PET_APPR_COUNT = [330000, 354000, 180000, 80000, 20000, 6000, 6000, 5000, 5000, 4000, 4000, 3000, 3000]; // 抽到 0～12 條（遊戲 fm.pet，百萬分比）
  var PET_APPRAISERS = "雪山礦村、獅子城的「寵物鑑定師‧瑪亞」，努瓦村的「寵物鑑定師瑪麗」";
  function petApprValueText(kind, v) { return (v > 0 ? "+" : "") + v + (PET_APPR_PCT_KINDS[kind] ? "%" : ""); }
  function petAppraisalHtml(petId, p) {
    var item = ITEMS[String(petId)];
    var fee = item ? item.sell : null;
    var expect = PET_APPR_COUNT.reduce(function (s, ppm, n) { return s + Math.min(n, PET_APPR_KINDS.length) * ppm / 1e6; }, 0);
    // 每一種屬性被挑中的機率 = Σ P(n 條) × n / 12（不重複均勻挑）
    var chance = expect / PET_APPR_KINDS.length;
    var html = '<details class="fold-section" open><summary class="section-title">寵物鑑定<span class="fold-hint">點擊收合</span></summary>';
    html += '<div class="equip-box" style="margin-bottom:10px;font-size:13px;line-height:1.8;">' +
      '<div>鑑定地點：' + PET_APPRAISERS + '。</div>' +
      '<div>費用：<b>' + (fee != null ? fmtNum(fee) + '</b> 金幣（等於這隻寵物的賣價）' : '</b>這隻寵物的賣價') + '，每隻只能鑑定一次。</div>' +
      '<div>出幾條（跟階級無關）：' + PET_APPR_COUNT.slice(0, 5).map(function (ppm, n) { return n + ' 條 ' + (ppm / 1e4) + '%'; }).join('、') +
      '、5 條以上合計 ' + (Math.round(PET_APPR_COUNT.slice(5).reduce(function (s, x) { return s + x; }, 0) / 100) / 100) + '%；' +
      '平均每隻約 <b>' + Math.round(expect * 100) / 100 + '</b> 條。</div>' +
      '<div style="color:var(--text-faint);font-size:12px;margin-top:4px;">' +
      '・新收養的寵物都是「未鑑定」；<b>出戰中的那隻不能鑑定</b>，要先換另一隻出戰。<br>' +
      '・只有<b>出戰中</b>那隻的鑑定屬性會加到角色身上。<br>' +
      '・進化成 <b>6 階</b>寵物時鑑定會被清掉、變回未鑑定（要再付一次錢）；進化成 5 階以下會保留。<br>' +
      '・屬性可能是負的（下表紅字），鑑定完不能重來。</div>' +
      '</div>';
    html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>屬性</th>' +
      PET_APPR_ROLL.map(function (r) { return '<th>' + (r[0] > 0 ? '+' : '') + r[0] + ' 檔<br><span style="font-weight:400;color:var(--text-faint);">' + r[1] + '%</span></th>'; }).join('') +
      '<th>出現率</th></tr></thead><tbody>';
    PET_APPR_KINDS.forEach(function (pair) {
      var kind = pair[0], w = pair[1];
      html += '<tr><td>' + PET_APPR_KIND_NAME[kind] + '</td>' +
        PET_APPR_ROLL.map(function (r) {
          var v = r[0] * w / 5;
          return '<td><span class="rate' + (v < 0 ? ' low" style="color:var(--red,#c0392b);' : '') + '">' + petApprValueText(kind, v) + '</span></td>';
        }).join('') +
        '<td>' + Math.round(chance * 1000) / 10 + '%</td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin:6px 0 16px;">' +
      '表頭的 % 是「這條屬性出現時」落在哪一檔的機率（10-16 改版後沒有 0 檔，挑中就一定有數值）；' +
      '「出現率」＝平均條數 ÷ 12 種。+3、+4 檔非常少見（合計 1.5%）。</div>';
    html += '</details>';
    return html;
  }

  function showPetDetail(petId) {
    var p = PET_INFO[String(petId)];
    if (!p) return;
    var html = backButtonHtml();
    html += '<div class="section-title"><span class="name-link" id="petBackToList" style="cursor:pointer;">← 寵物列表</span></div>';
    html += '<div class="detail-title" style="font-size:19px;margin-bottom:8px;">' + itemIconHtml(petId, 64) + escapeHtml(p.name) + '</div>';
    html += '<div class="badge-row" style="margin-bottom:14px;">' +
      '<span class="badge">' + p.tier + ' 階</span>' +
      '<span class="badge">出戰需求 Lv' + p.lv + '</span>' +
      '<span class="badge">出戰需求名聲 ' + fmtNum(p.fame) + '</span>' +
      '<span class="badge">升一階要餵 ' + fmtNum(p.feedFull) + ' 起（每階 +10%）</span>' +
      '</div>';
    // 遊戲 by()：第 g 階升下一階要累積 round(feedFull × (10 + g) / 10) 的餵食量；飽食度 hunger 在存檔 v39 就拿掉了
    html += '<div class="empty-note" style="padding:0 0 14px;">出戰中就會套用下面的加成（遊戲改版後已經沒有飽食度）；沒有成長曲線的屬性，不管幾階都固定不變。</div>';
    html += petObtainHtml(petId);

    var evolveFrom = PET_EVOLVE_FROM[String(petId)] || [];
    if (evolveFrom.length) {
      html += '<div class="section-title">進化來源 <span class="count">(從這幾隻進化過來)</span></div>';
      evolveFrom.forEach(function (f) {
        var fromPet = PET_INFO[String(f.from)];
        html += '<div class="equip-box" style="margin-bottom:10px;">' +
          '<div style="font-size:13.5px;margin-bottom:8px;">由 <span class="name-link" data-open-pet="' + f.from + '">' +
          escapeHtml(fromPet ? fromPet.name : "#" + f.from) + '</span> 進化而來，<span class="rate">' + f.rate + '%</span></div>' +
          petEvolveMatsHtml(f.mats) +
          '</div>';
      });
    }

    if (p.evolve && p.evolve.length) {
      html += '<div class="section-title">可能進化成</div>';
      // 一組材料可能進化出好幾種結果：先一行一行列「可進化 ○○，xx%」，下面再列這組要準備的材料
      p.evolve.forEach(function (ev, idx) {
        html += '<div class="equip-box" style="margin-bottom:10px;">';
        if (p.evolve.length > 1) html += '<div class="empty-note" style="padding:0 0 6px;">材料組合 ' + (idx + 1) + '：</div>';
        var totalRate = ev.targets.reduce(function (s, t) { return s + t.rate; }, 0);
        ev.targets.forEach(function (t) {
          var toPet = PET_INFO[String(t.to)];
          html += '<div style="font-size:13.5px;margin-bottom:4px;">可進化 <span class="name-link" data-open-pet="' + t.to + '">' +
            escapeHtml(toPet ? toPet.name : "#" + t.to) + '</span>，<span class="rate">' + t.rate + '%</span></div>';
        });
        if (totalRate < 100) {
          html += '<div style="font-size:13px;color:var(--text-faint);margin-bottom:4px;">進化失敗（掉成長階段或經驗歸零），' +
            '<span class="rate low">' + (100 - totalRate) + '%</span></div>';
        }
        html += petEvolveMatsHtml(ev.mats) + '</div>';
      });
    }

    html += petMasterSectionHtml(petId, p) + petSmeltSectionHtml(petId, p);

    html += petAppraisalHtml(petId, p);

    var statKeys = Object.keys(PET_STAT_LABEL);
    html += '<table class="dtable"><thead><tr><th>成長階段</th>' + statKeys.map(function (k) { return '<th>' + PET_STAT_LABEL[k] + '</th>'; }).join('') + '</tr></thead><tbody>';
    for (var grow = 1; grow <= 9; grow++) {
      html += '<tr><td>+' + grow + '</td>' + statKeys.map(function (k) {
        var v = petStatAt(p, k, grow);
        return '<td>' + (v ? '<span class="rate">' + v + '</span>' : '<span class="rate low">-</span>') + '</td>';
      }).join('') + '</tr>';
    }
    html += '</tbody></table>';

    $detail.innerHTML = html;
    bindPetMasterSim();
    document.getElementById("petBackToList").addEventListener("click", showPetBrowser);
  }

  // ---------- 副本詳細頁 ----------
  // ---------- 怪物戰鬥反應（變身／召喚）----------
  // 規則對照遊戲 bundle：tickReactions()/Xg() 判斷 hp、timer 觸發；onEnemyDown() 處理 death；
  // morphOnLethal()：有「血量變身（沒有機率）」的怪，致命一擊也會改成觸發變身，所以牠永遠不會被擊倒、不會掉落。
  // death 變身則是先照常擊倒（給經驗、掉落）再變成下一個型態。
  function monsterReactions(mid) {
    var mon = MONSTERS[String(mid)];
    return (mon && mon.reactions) || [];
  }
  function monsterNeverKilled(mid) {
    return monsterReactions(mid).some(function (r) { return r.on === "hp" && r.act === "morph" && r.chance == null; });
  }
  function fmtSec(ms) {
    var s = ms / 1000;
    return s >= 60 && s % 60 === 0 ? (s / 60) + " 分鐘" : (Math.round(s * 10) / 10) + " 秒";
  }
  // 回傳一句觸發條件＋動作的說明（HTML），例如「血量降到 80% 以下時 → 變身成 生氣變大的哈比兔(中)」
  function reactionHtml(r, withTarget) {
    var cond = reactionCond(r);
    var target = MONSTERS[String(r.to)];
    var targetHtml = !withTarget ? "" : target
      ? ' <span class="name-link" data-goto-monster="' + r.to + '">' + escapeHtml(target.name) + '</span>'
      : " 無資料";
    var act;
    if (r.act === "morph") act = "變身成" + targetHtml;
    else {
      var n = r.n || 1, nMax = r.nMax || n;
      act = "召喚" + targetHtml + " ×" + (nMax > n ? n + "~" + nMax : n);
    }
    var note = "";
    if (r.act === "morph" && r.on === "hp" && r.chance == null) note = "（這個型態不會被擊倒，不會掉落）";
    else if (r.act === "morph" && r.on === "death") note = "（會先拿到這個型態的經驗與掉落）";
    return cond + " → " + act + (note ? '<span style="color:var(--text-faint);">' + note + '</span>' : "");
  }
  function reactionCond(r) {
    var cond;
    if (r.on === "hp") {
      cond = "血量降到 " + Math.round((r.at || 0) * 1000) / 10 + "% 以下時";
      if (r.times > 1) cond += "（最多 " + r.times + " 次" + (r.ms ? "，每次間隔 " + fmtSec(r.ms) : "") + "）";
      else if (r.times == null && r.act === "summon") cond += "（不限次數" + (r.ms ? "，每次間隔 " + fmtSec(r.ms) : "") + "）";
    } else if (r.on === "timer") {
      cond = "上場後每 " + fmtSec(r.ms || 0);
      cond += r.times != null ? "（最多 " + r.times + " 次）" : "";
    } else if (r.on === "death") {
      cond = "被擊倒時";
    } else if (r.on === "roll") {
      cond = "戰鬥中隨機觸發";
    } else {
      cond = escapeHtml(r.on || "");
    }
    if (r.chance != null) cond += "，機率 " + Math.round(r.chance * 1000) / 10 + "%";
    return cond;
  }
  function reactionListHtml(mid) {
    var rs = monsterReactions(mid);
    if (!rs.length) return "";
    return '<ul style="margin:0;padding-left:18px;line-height:1.9;font-size:13px;">' +
      rs.map(function (r) { return '<li>' + reactionHtml(r, true) + '</li>'; }).join("") + '</ul>';
  }

  // 副本裡不重複的怪物：[{id, role:"spawn"|"morph"|"summon", isBoss, from, rooms:[區域名稱...]}]
  // 出生點上的怪（首領排前面、依等級）後面緊接著牠變身／召喚出來的型態
  // 房間的首領：新資料一個房間可以有好幾隻（bosses），舊資料只有單一 boss
  function roomBosses(isl) {
    if (isl.bosses && isl.bosses.length) return isl.bosses;
    return isl.boss != null ? [isl.boss] : [];
  }
  function dungeonMonsterList(dg) {
    var byId = {}, base = [], children = {};
    (dg.islands || []).forEach(function (isl) {
      var roomName = isl.name || isl.key;
      function touch(mid, role, from) {
        var e = byId[mid];
        if (!e) {
          e = byId[mid] = { id: String(mid), role: role, isBoss: false, from: from != null ? String(from) : null, rooms: [] };
          if (role === "spawn") base.push(e);
          else (children[e.from] || (children[e.from] = [])).push(e);
        }
        if (roomName && e.rooms.indexOf(roomName) === -1) e.rooms.push(roomName);
        return e;
      }
      var ids = (isl.monsters || []).slice();
      var bosses = roomBosses(isl);
      bosses.forEach(function (b) { if (ids.indexOf(b) === -1) ids.push(b); });
      ids.forEach(function (mid) {
        var e = touch(mid, "spawn");
        if (bosses.indexOf(mid) !== -1) e.isBoss = true;
      });
      (isl.derived || []).forEach(function (d) {
        var r = monsterReactions(d.from).filter(function (x) { return x.to === d.id; })[0];
        touch(d.id, r && r.act === "summon" ? "summon" : "morph", d.from);
      });
    });
    base.sort(function (a, b) {
      var ma = MONSTERS[a.id], mb = MONSTERS[b.id];
      return (b.isBoss - a.isBoss) || ((ma ? ma.lv : 0) - (mb ? mb.lv : 0));
    });
    var out = [], placed = {};
    function place(e) {
      if (placed[e.id]) return;
      placed[e.id] = true;
      out.push(e);
      (children[e.id] || []).forEach(place);
    }
    base.forEach(place);
    Object.keys(byId).forEach(function (k) { place(byId[k]); });
    return out;
  }

  function dungeonRoleHtml(m) {
    var html;
    if (m.role === "morph" || m.role === "summon") {
      var src = MONSTERS[m.from];
      html = '<span class="badge" title="由 ' + escapeHtml(src ? src.name : "") + (m.role === "morph" ? ' 變身' : ' 召喚') + '">' +
        (m.role === "morph" ? "變身" : "召喚") + '</span>';
    } else if (m.isBoss) {
      html = '<span class="badge" style="color:var(--gold-hi);border-color:var(--gold);">首領</span>';
    } else {
      html = '一般';
    }
    if (monsterNeverKilled(m.id)) html += ' <span class="group-tag" style="margin-left:2px;">不掉落</span>';
    return html;
  }

  function monsterNameLink(mid) {
    var mon = MONSTERS[String(mid)];
    if (!mon) return '<span class="name-link" style="cursor:default;opacity:.5;">無資料</span>';
    return monsterIconHtml(mid, 32) + '<span class="lv-tag">Lv.' + mon.lv + '</span><span class="name-link" data-goto-monster="' + mid + '">' + escapeHtml(mon.name) + '</span>';
  }

  // 同名不同編號的怪物（例如好幾隻「[Boss]貝里教徒」）在來源清單裡只列一次，取最高機率
  function dedupeSourcesByName(sources) {
    var byName = {}, out = [];
    sources.forEach(function (s) {
      var name = MONSTERS[s.mid].name;
      var e = byName[name];
      if (!e) { byName[name] = s; out.push(s); }
      else if (s.p > e.p) { out[out.indexOf(e)] = s; byName[name] = s; }
    });
    return out.sort(function (a, b) { return b.p - a.p; });
  }

  // 寶箱內容。新格式（有 draws／tierMeta）照遊戲開箱規則：開一次抽 draws 次，每次先照權重抽一組、再在組內抽一件，
  // 組內機率加起來不到 100% 的部分是「什麼都沒開到」；舊格式是每組各開出一件。
  function boxTiersHtml(box) {
    var html = "";
    var isNew = !!box.tierMeta;
    if (isNew) {
      html += '<div class="empty-note" style="padding:10px 0 4px;">每開一次會抽 <b>' + (box.draws || 1) + '</b> 次；每次先抽一組' +
        (box.tiers.length > 1 ? '（各組機率寫在標題）' : '') + '，再從那一組抽一件，下面的機率是「抽到這一組之後」拿到各物品的機率。</div>';
    }
    box.tiers.forEach(function (tier, tIdx) {
      var meta = isNew ? box.tierMeta[tIdx] || {} : null;
      html += '<div class="empty-note" style="padding:10px 0 4px;">開出物品（第 ' + (tIdx + 1) + ' 組' +
        (isNew ? (box.tiers.length > 1 ? '，抽到這組 ' + meta.pct + '%' : '') : '，每組開出一件') + '）</div>';
      html += '<table class="dtable"><thead><tr><th>物品</th><th>機率</th></tr></thead><tbody>';
      tier.slice().sort(function (a, b) { return b.pct - a.pct; }).forEach(function (t) {
        html += itemLinkRow(t.itemId, '<td><span class="rate' + (t.pct < 1 ? " low" : "") + '">' + t.pct + '%</span></td>');
      });
      if (isNew && meta.nothingPct > 0) {
        html += '<tr><td style="color:var(--text-faint);">（什麼都沒開到）</td><td><span class="rate low">' + meta.nothingPct + '%</span></td></tr>';
      }
      html += '</tbody></table>';
    });
    return html;
  }

  function showDungeonDetail(dungeonId) {
    dungeonId = String(dungeonId);
    var dg = DUNGEON_BY_ID[dungeonId];
    if (!dg) return;
    if (!peekMode) currentDetail = null;
    var monsters = dungeonMonsterList(dg);

    // 掉落彙整：{物品id: {best, sources:[{mid, p, groups}]}}；怪物的掉落裡有寶箱就歸到寶箱區
    var drops = {}, dropOrder = [];
    var boxes = {}, boxOrder = [];
    monsters.forEach(function (m) {
      var mon = MONSTERS[m.id];
      if (!mon || monsterNeverKilled(m.id)) return;
      var chances = monsterDropChances(mon, 1);
      Object.keys(chances).forEach(function (iid) {
        var c = chances[iid];
        var d = drops[iid];
        if (!d) { d = drops[iid] = { id: iid, best: 0, sources: [] }; dropOrder.push(d); }
        d.sources.push({ mid: m.id, p: c.p, groups: c.groups });
        if (c.p > d.best) d.best = c.p;
        if (BOX_BY_ID[iid]) {
          if (!boxes[iid]) { boxes[iid] = { id: iid, guess: false, sources: [] }; boxOrder.push(boxes[iid]); }
          boxes[iid].sources.push({ mid: m.id, p: c.p });
        }
      });
    });
    // 名稱比對猜出來的寶箱（怪物掉落表裡找不到的才補上，標成推測）
    (DUNGEON_TO_BOXES[dungeonId] || []).forEach(function (b) {
      var bid = String(b.boxId);
      if (!boxes[bid] && BOX_BY_ID[bid]) { boxes[bid] = { id: bid, guess: true, sources: [] }; boxOrder.push(boxes[bid]); }
    });
    dropOrder.sort(function (a, b) { return (!!BOX_BY_ID[b.id] - !!BOX_BY_ID[a.id]) || (b.best - a.best); });
    dropOrder.forEach(function (d) { d.sources = dedupeSourcesByName(d.sources); });
    boxOrder.forEach(function (bx) { bx.sources = dedupeSourcesByName(bx.sources); });

    var html = backButtonHtml();
    if (!peekMode) html += '<div class="section-title"><span class="name-link" id="dungeonBackToList" style="cursor:pointer;">← 副本列表</span></div>';
    html += '<div class="detail-head"><div>' +
      '<div class="detail-title">' + escapeHtml(dg.name) + '</div>' +
      '<div class="detail-sub">副本編號 #' + dungeonId + '</div>' +
      '<div class="badge-row">' +
      (dg.group ? '<span class="badge">' + escapeHtml(dg.group) + '系列</span>' : '') +
      (dg.difficulty ? '<span class="badge">' + escapeHtml(dg.difficulty) + '</span>' : '') +
      '</div></div></div>';

    html += '<div class="stat-grid">' +
      '<div class="stat-tile"><div class="v">Lv' + (dg.minLv || 0) + (dg.maxLv ? '~' + dg.maxLv : '+') + '</div><div class="k">等級限制</div></div>' +
      '<div class="stat-tile"><div class="v">' + (dg.entries || 0) + ' 次</div><div class="k">每日進場</div></div>' +
      statTile("怪物種類", monsters.length) + statTile("掉落物品", dropOrder.length) + statTile("寶箱", boxOrder.length) +
      '</div>';
    html += '<div style="font-size:11.5px;color:var(--text-faint);margin:-14px 0 18px;">等級限制：角色等級需在 ' + (dg.minLv || 0) +
      (dg.maxLv ? ' ~ ' + dg.maxLv + ' 之間' : ' 以上') + '才能進入；每日進場次數每天台灣時間早上 6 點重置。</div>';

    // 進場時會被丟掉的道具（遊戲 enterDungeon() 的 forbid）
    if (dg.forbid && dg.forbid.length) {
      html += '<div class="ruin-warn" style="margin-top:12px;"><div class="ruin-warn-title">⚠️ 進入時會把身上這些道具全部丟掉</div>' +
        '<div class="ruin-warn-body">進場前記得先存到倉庫：</div><div class="map-chip-row" style="margin-top:6px;">' +
        dg.forbid.map(function (iid) { return itemChip(iid); }).join("") + '</div></div>';
    }

    // 進場條件（遊戲 dungeonBlock()）：要二轉、要有隊友
    var req = dg.requires || {};
    if (req.secondJob || req.party) {
      var reqs = [];
      if (req.secondJob) reqs.push("<b>已經二轉</b>");
      if (req.party) reqs.push("<b>隊伍裡至少要有 1 名隊友</b>");
      html += '<div class="equip-box" style="margin-top:12px;font-size:13px;line-height:1.8;">🚪 進場條件：除了等級，還要' + reqs.join("、而且") + '，不然進不去。</div>';
    }

    // 限時（10-16 新增）：副本時間上限 = min(一般上限, timeLimitMs)（bundle Hv()）；
    // clearBonus：通關時花的時間 < withinMs 就多給那一檔的道具，由快到慢只給第一個符合的（bundle Uv()）
    if (dg.timeLimitMs || (dg.clearBonus && dg.clearBonus.length)) {
      var minText = function (ms) { return Math.round(ms / 60000) + ' 分鐘'; };
      html += '<div class="equip-box" style="margin-top:12px;font-size:13px;line-height:1.8;">';
      if (dg.timeLimitMs) html += '⏱️ 限時：這個副本最多只能待 <b>' + minText(dg.timeLimitMs) + '</b>。';
      if (dg.clearBonus && dg.clearBonus.length) {
        html += (dg.timeLimitMs ? '<br>' : '') + '🏁 限時通關獎勵（只給最快符合的那一檔）：' + dg.clearBonus.map(function (b) {
          return '<br>・<b>' + minText(b.withinMs) + '內</b>通關：' + (b.items || []).map(function (r) { return itemChip(r[0]) + ' ×' + r[1]; }).join(' ');
        }).join('');
      }
      html += '</div>';
    }

    // 每層減益（賢者之塔Another）：每層固定的增減傷；累計名聲不到該層門檻時，再疊上名聲懲罰（遊戲 vg()／副本「減益」視窗）
    if (dg.floors && dg.floors.length) {
      var fp = dg.famePenalty || null;
      var fameGates = dg.floors.map(function (f) { return f.fame || 0; });
      var maxGate = Math.max.apply(null, fameGates);
      function signedPct(v, reverse) {
        // taken 跟裝備的「減少傷害」同一個欄位：負的代表受到的傷害變多，所以顯示時反過來
        var shown = reverse ? -v : v;
        return (shown > 0 ? "+" : "") + shown + "%";
      }
      html += '<div class="section-title">每層減益 <span class="count">（副本裡「減益」按鈕看到的同一份）</span></div>';
      if (fp) {
        html += '<div class="ruin-warn"><div class="ruin-warn-title">⚠️ 累計名聲不到該層門檻（最高 ' + fmtNum(maxGate) + '），減益會加重、掉落率 ' + (fp.dropPct || 0) + '%！</div>' +
          '<div class="ruin-warn-body">名聲不足時，除了下表的基本減益，還會再：' + escapeHtml(penaltyEffectText({ stats: fp.stats, taken: fp.taken, dealt: fp.dealt })) +
          (fp.dropPct ? '；掉落率 ' + fp.dropPct + '%' : '') + '。</div></div>';
      }
      html += '<table class="dtable"><thead><tr><th>樓層</th><th>名聲門檻</th><th>造成的傷害</th><th>受到的傷害</th>' + (fp ? '<th>名聲不足時</th>' : '') + '</tr></thead><tbody>';
      dg.floors.forEach(function (f) {
        var shortCell = "";
        if (fp) {
          shortCell = '<td style="font-size:12.5px;color:#c0392b;">造成 ' + signedPct((f.dealt || 0) + (fp.dealt || 0)) +
            '、受到 ' + signedPct((f.taken || 0) + (fp.taken || 0), true) + '</td>';
        }
        html += '<tr><td>第 ' + f.floor + ' 層</td><td>' + fmtNum(f.fame || 0) + '</td>' +
          '<td>' + signedPct(f.dealt || 0) + '</td><td>' + signedPct(f.taken || 0, true) + '</td>' + shortCell + '</tr>';
      });
      html += '</tbody></table>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">看的是<b>累計名聲</b>（fame.total）。名聲夠的話只有「造成／受到的傷害」那兩欄的基本減益。</div>';
    }

    // 單人加成：這趟從頭到尾沒帶隊友才有（遊戲 soloBuff）
    if (dg.soloBuffs && dg.soloBuffs.length && !req.party) {
      html += '<div class="section-title">單人挑戰加成 <span class="count">（整趟都沒帶隊友時才有）</span></div>';
      dg.soloBuffs.forEach(function (b) {
        html += '<div class="equip-box"><div class="equip-stat-grid">' +
          '<div>攻擊<br><b>+' + fmtNum(b.atk || 0) + '</b></div>' +
          '<div>魔法<br><b>+' + fmtNum(b.mag || 0) + '</b></div>' +
          '<div>防禦<br><b>+' + fmtNum(b.def || 0) + '</b></div>' +
          '<div>命中<br><b>+' + fmtNum(b.hit || 0) + '</b></div>' +
          '<div>迴避<br><b>+' + fmtNum(b.eva || 0) + '</b></div>' +
          '<div>必殺<br><b>+' + fmtNum(b.crit || 0) + '</b></div>' +
          '<div>增加傷害<br><b>+' + (b.dealtPct || 0) + '%</b></div>' +
          '<div>減少傷害<br><b>+' + (b.takenPct || 0) + '%</b></div>' +
          '</div>' + (dg.soloBuffs.length > 1 ? '<div class="empty-note" style="padding:6px 0 0;">在〔' + escapeHtml(mapName(b.mapId)) + '〕的區域</div>' : '') + '</div>';
      });
    }

    // 寶箱
    if (boxOrder.length) {
      html += '<div class="section-title">寶箱 <span class="count">(' + boxOrder.length + ')</span></div>';
      boxOrder.forEach(function (bx) {
        var box = BOX_BY_ID[bx.id];
        var srcText = bx.guess ? '<span class="group-tag" title="遊戲資料裡目前沒有任何怪物會掉這個寶箱，只能照名稱推測屬於這個副本">推測・目前沒有怪物會掉</span>' :
          bx.sources.map(function (s) {
            return escapeHtml(MONSTERS[s.mid].name) + ' <span class="' + rateClassP(s.p) + '">' + pctP(s.p) + '</span>';
          }).join('、');
        html += '<details class="equip-box" style="padding:10px 14px;margin-bottom:10px;">' +
          '<summary style="cursor:pointer;"><span class="slot" style="color:var(--gold-hi);font-weight:700;">' + escapeHtml(box.name) + '</span>' +
          '<span style="font-size:12px;color:var(--text-faint);margin-left:8px;">' + srcText + '</span></summary>' +
          '<div style="margin-top:10px;"><div class="empty-note" style="padding:0 0 6px;">開啟需要的鑰匙：</div>' +
          '<div class="map-chip-row">' + (box.keyId ? itemChip(box.keyId) : '<span class="map-chip" style="cursor:default;">不需要</span>') + '</div>' +
          boxTiersHtml(box) + '</div></details>';
      });
    }

    // 怪物與能力
    html += '<div class="section-title">怪物與能力 <span class="count">(' + monsters.length + ')</span></div>';
    if (!monsters.length) {
      html += '<div class="empty-note">這個副本目前沒有怪物資料。</div>';
    } else {
      var multiRoom = (dg.islands || []).length > 1;
      html += '<div class="swipe-hint">↔ 表格可以左右滑動，看 HP、攻擊等完整能力</div>';
      html += '<div style="overflow-x:auto;"><table class="dtable" style="white-space:nowrap;"><thead><tr><th>怪物</th><th>身分</th><th>屬性</th><th>HP</th><th>攻擊</th><th>防禦</th>' +
        '<th>命中</th><th>迴避</th><th>必殺</th><th>抗爆</th><th>經驗</th><th>主動</th>' + (multiRoom ? '<th>出現區域</th>' : '') + '</tr></thead><tbody>';
      monsters.forEach(function (m) {
        var mon = MONSTERS[m.id];
        if (!mon) {
          html += '<tr><td>' + monsterNameLink(m.id) + '</td><td colspan="' + (multiRoom ? 12 : 11) + '"><span class="rate low">無資料</span></td></tr>';
          return;
        }
        html += '<tr class="clickable" data-goto-monster="' + m.id + '">' +
          '<td>' + monsterNameLink(m.id) + '</td>' +
          '<td>' + dungeonRoleHtml(m) + '</td>' +
          '<td><span class="el-chip" style="color:var(--' + (ELEMENT_CLASS[mon.element] || "el-none") + ')">' + (ELEMENT_LABEL[mon.element] || mon.element) + '</span></td>' +
          '<td>' + bigNumHtml(mon.hp) + '</td><td>' + bigNumHtml(mon.atk) + '</td><td>' + bigNumHtml(mon.def) + '</td>' +
          '<td>' + bigNumHtml(mon.hit) + '</td><td>' + bigNumHtml(mon.eva) + '</td><td>' + bigNumHtml(mon.crit) + '</td>' +
          '<td>' + bigNumHtml(mon.critRes) + '</td><td>' + bigNumHtml(mon.exp) + '</td>' +
          '<td>' + (mon.aggressive ? '是' : '否') + '</td>' +
          (multiRoom ? '<td style="white-space:normal;min-width:140px;">' + escapeHtml(m.rooms.join('、')) + '</td>' : '') +
          '</tr>';
      });
      html += '</tbody></table></div>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">點怪物可以看完整能力、五行寶石建議，以及依你的等級換算後的掉落率／經驗。' +
        '「變身」「召喚」是戰鬥中才會出現的型態，出生點上看不到。</div>';
    }

    // 變身與召喚條件
    var reacting = monsters.filter(function (m) { return monsterReactions(m.id).length; });
    if (reacting.length) {
      html += '<div class="section-title">變身與召喚條件 <span class="count">(' + reacting.length + ')</span></div>';
      reacting.forEach(function (m) {
        html += '<div class="equip-box" style="padding:10px 14px;margin-bottom:8px;">' +
          '<div style="margin-bottom:4px;">' + monsterNameLink(m.id) + ' ' + dungeonRoleHtml(m) + '</div>' +
          reactionListHtml(m.id) + '</div>';
      });
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">血量變身時會保留當下的血量比例；' +
        '血量變身的型態就算被一擊打到 0 也會先變身，所以不會掉落，下面的掉落表已經排除這些型態。</div>';
    }

    // 區域配置（多房間的副本才列）
    var rooms = dg.islands || [];
    if (rooms.length > 1) {
      // 同名的區域（例如好幾個「第五層」「入口」）合併成一筆，怪物／道具取聯集
      var byName = {}, shown = [], emptyCount = 0;
      function addUnique(arr, v) { if (v != null && arr.indexOf(v) === -1) arr.push(v); }
      rooms.forEach(function (isl) {
        var bosses = roomBosses(isl);
        var hasContent = (isl.monsters || []).length || bosses.length || (isl.drops || []).length || (isl.needItems || []).length;
        if (!hasContent) { emptyCount++; return; }
        var name = isl.name || isl.key;
        var r = byName[name];
        if (!r) { r = byName[name] = { name: name, bosses: [], monsters: [], drops: [], needItems: [] }; shown.push(r); }
        bosses.forEach(function (b) { addUnique(r.bosses, b); });
        (isl.monsters || []).forEach(function (mid) { addUnique(r.monsters, mid); });
        (isl.drops || []).forEach(function (iid) { addUnique(r.drops, iid); });
        (isl.needItems || []).forEach(function (iid) { addUnique(r.needItems, iid); });
      });
      html += '<div class="section-title">區域配置 <span class="count">(' + shown.length + ')</span></div>';
      shown.forEach(function (isl) {
        var others = isl.monsters.filter(function (mid) { return isl.bosses.indexOf(mid) === -1; });
        var bossNames = isl.bosses.map(function (b) { return MONSTERS[String(b)] ? MONSTERS[String(b)].name : "無資料"; });
        html += '<details class="equip-box" style="padding:10px 14px;margin-bottom:8px;">' +
          '<summary style="cursor:pointer;"><span style="font-weight:700;">' + escapeHtml(isl.name) + '</span>' +
          '<span style="font-size:12px;color:var(--text-faint);margin-left:8px;">' +
          (bossNames.length ? '首領：' + escapeHtml(bossNames.join('、')) + '　' : '') + (others.length ? others.length + ' 種怪物' : '') + '</span></summary>' +
          '<div style="margin-top:10px;">';
        if (isl.bosses.length) {
          html += '<div class="empty-note" style="padding:0 0 6px;">首領：</div><div class="map-chip-row" style="margin-bottom:8px;">' +
            isl.bosses.map(function (b, i) {
              return '<span class="map-chip" data-goto-monster="' + b + '">' + monsterIconHtml(b, 20) + escapeHtml(bossNames[i]) + '</span>';
            }).join("") + '</div>';
        }
        if (others.length) {
          html += '<div class="empty-note" style="padding:0 0 6px;">怪物：</div><div class="map-chip-row" style="margin-bottom:8px;">' +
            others.map(function (mid) {
              var mon = MONSTERS[String(mid)];
              return '<span class="map-chip" data-goto-monster="' + mid + '">' + monsterIconHtml(mid, 20) + escapeHtml(mon ? mon.name : "無資料") + '</span>';
            }).join("") + '</div>';
        }
        if ((isl.drops || []).length) {
          html += '<div class="empty-note" style="padding:0 0 6px;">這個區域會取得：</div><div class="map-chip-row" style="margin-bottom:8px;">' +
            isl.drops.map(function (iid) { return itemChip(iid); }).join("") + '</div>';
        }
        if ((isl.needItems || []).length) {
          html += '<div class="empty-note" style="padding:0 0 6px;">前往下一個區域需要：</div><div class="map-chip-row">' +
            isl.needItems.map(function (iid) { return itemChip(iid); }).join("") + '</div>';
        }
        html += '</div></details>';
      });
      if (emptyCount) html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">另有 ' + emptyCount + ' 個沒有怪物的區域（入口、通道等）未列出。</div>';
    }

    // 首領直接給的獎勵（update_data.py 的 bossRewards）；partyRolls（10-27 新增）的首領不照一般掉落表掉，
    // 改成隊伍每人各從「普通掉落組」抽一次（bundle rewardKill()／bossTableRolls()）
    var bossRewardRows = [];
    rooms.forEach(function (isl) {
      (isl.bossRewards || []).forEach(function (b) { bossRewardRows.push({ room: isl.name || isl.key, b: b }); });
    });
    if (bossRewardRows.length) {
      html += '<div class="section-title">首領獎勵 <span class="count">(' + bossRewardRows.length + ')</span></div>' +
        '<table class="dtable"><thead><tr><th>首領</th><th>區域</th><th>打倒必得</th></tr></thead><tbody>';
      bossRewardRows.forEach(function (x) {
        var mon = MONSTERS[String(x.b.id)];
        html += '<tr><td><span class="name-link" data-goto-monster="' + x.b.id + '">' + monsterIconHtml(x.b.id, 20) + escapeHtml(mon ? mon.name : "無資料") + '</span>' +
          (x.b.partyRolls ? '<br><span class="group-tag" title="這隻首領不照一般掉落表掉，改成隊伍每人各從普通掉落組抽一次">隊伍每人抽一次</span>' : '') + '</td>' +
          '<td>' + escapeHtml(x.room || "") + '</td><td><div class="map-chip-row">' +
          x.b.rewards.map(function (r) { return itemChip(r[0], r[1]); }).join("") + '</div></td></tr>';
      });
      html += '</tbody></table>';
      if (bossRewardRows.some(function (x) { return x.b.partyRolls; })) {
        html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">標「隊伍每人抽一次」的首領：一般掉落表不算，改成隊伍裡每個人各從牠的普通掉落組抽一次。</div>';
      }
    }

    // 掉落總表
    html += '<div class="section-title">掉落物品總表 <span class="count">(' + dropOrder.length + ')</span></div>';
    if (!dropOrder.length) {
      html += '<div class="empty-note">這個副本的怪物目前沒有紀錄任何掉落物。</div>';
    } else {
      html += '<table class="dtable"><thead><tr><th>物品</th><th>最高機率</th><th>掉落來源</th></tr></thead><tbody>';
      // 列本身不設 data-goto-item：來源欄裡有怪物連結，整列可點的話會被物品連結搶走
      dropOrder.forEach(function (d) {
        var it = ITEMS[d.id];
        html += '<tr><td>' + (it ? '<span class="name-link" data-goto-item="' + d.id + '">' + escapeHtml(it.name) + '</span>'
          : '<span class="name-link" style="cursor:default;opacity:.5;">無資料</span>') + '</td>' +
          '<td><span class="' + rateClassP(d.best) + '">' + pctP(d.best) + '</span>' + (BOX_BY_ID[d.id] ? '<span class="group-tag">寶箱</span>' : '') + '</td>' +
          '<td style="font-size:12.5px;">' + d.sources.map(function (s) {
            return '<span class="name-link" data-goto-monster="' + s.mid + '">' + escapeHtml(MONSTERS[s.mid].name) + '</span> ' +
              '<span class="' + rateClassP(s.p) + '">' + pctP(s.p) + '</span>' + dropGroupTags(s.groups);
          }).join('<br>') + '</td></tr>';
      });
      html += '</tbody></table>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + escapeHtml(DROP_FORMULA_NOTE) +
        '這裡是未套用等級差衰減的機率，點怪物名稱可以看依你的等級換算後的數字。</div>';
    }

    detailTarget().innerHTML = html;
    if (!peekMode) document.getElementById("dungeonBackToList").addEventListener("click", function () {
      resetNavHistory();
      showDungeonBrowser();
    });
  }

  // ---------- 地圖頁（從怪物頁的「出現地圖」點進來）----------
  // 這張地圖出生的怪物（MONSTERS[].maps）＋牠們變身／召喚出來的型態，再把所有掉落合併成一張總表。
  // 掉落機率跟怪物頁一樣：有輸入等級就套等級差衰減和〔乞討〕加成（playerDropMultiplier），沒輸入就是原始機率。
  function mapMonsterList(mid) {
    var midNum = Number(mid), seen = {}, list = [];
    Object.keys(MONSTERS).forEach(function (id) {
      if ((MONSTERS[id].maps || []).indexOf(midNum) === -1) return;
      seen[id] = true;
      list.push({ id: id, role: "spawn", from: null });
    });
    // 變身／召喚型態沒有自己的出生點，跟著來源怪物算（可能好幾層）
    for (var i = 0; i < list.length; i++) {
      monsterReactions(list[i].id).forEach(function (r) {
        var to = String(r.to);
        if (seen[to] || !MONSTERS[to]) return;
        seen[to] = true;
        list.push({ id: to, role: r.act === "summon" ? "summon" : "morph", from: list[i].id });
      });
    }
    return list;
  }

  // 地圖下拉選單的選項：有怪物出生的地圖（沒有名字的「地圖 #N」不列），依怪物最低等級排序，副本地圖另外一組
  var mapBrowserLast = null; // 上次在地圖頁選的地圖，按「🗺️ 地圖」回來時還在
  var mapOptionCache = null;
  function mapOptions() {
    if (mapOptionCache) return mapOptionCache;
    var info = {};
    Object.keys(MONSTERS).forEach(function (id) {
      var mon = MONSTERS[id];
      (mon.maps || []).forEach(function (mid) {
        var e = info[mid] || (info[mid] = { id: String(mid), count: 0, minLv: null, maxLv: null, lvs: [] });
        e.count++;
        if (mon.isHarvest) return;
        e.lvs.push(mon.lv);
        if (e.minLv == null || mon.lv < e.minLv) e.minLv = mon.lv;
        if (e.maxLv == null || mon.lv > e.maxLv) e.maxLv = mon.lv;
      });
    });
    // 排序用中位數：低等小怪常常散在很多張地圖，用最低等級排會讓高等地圖跑到前面
    Object.keys(info).forEach(function (k) {
      var l = info[k].lvs.sort(function (a, b) { return a - b; });
      info[k].midLv = l.length ? l[Math.floor(l.length / 2)] : null;
    });
    var dungeonMaps = {};
    Object.keys(DUNGEON_BY_ID).forEach(function (did) { dungeonMaps[String(DUNGEON_BY_ID[did].mapId)] = true; });
    var list = Object.keys(info).map(function (k) { return info[k]; }).filter(function (e) {
      return MAPS[e.id] && !/^地圖 ?#/.test(MAPS[e.id]);
    });
    list.forEach(function (e) { e.dungeon = !!dungeonMaps[e.id]; });
    list.sort(function (a, b) {
      return ((a.midLv == null ? 9999 : a.midLv) - (b.midLv == null ? 9999 : b.midLv)) || (Number(a.id) - Number(b.id));
    });
    mapOptionCache = list;
    return list;
  }
  function mapSelectHtml(mid) {
    var list = mapOptions();
    function opt(e) {
      var lv = e.minLv == null ? "只有採集點" : "Lv" + e.minLv + (e.maxLv !== e.minLv ? "~" + e.maxLv : "");
      return '<option value="' + e.id + '"' + (e.id === mid ? " selected" : "") + '>' + escapeHtml(MAPS[e.id]) + '（' + lv + '）' +
        (MAP_PENALTY[e.id] ? '⚠️廢墟' : '') + '</option>';
    }
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;">' +
      '<label for="mapSelect" style="font-size:13px;color:var(--text-dim);">選擇地圖</label>' +
      '<select id="mapSelect" style="flex:1;min-width:200px;max-width:420px;padding:8px 10px;background:var(--ink-2);border:1px solid var(--line-hi);border-radius:4px;color:var(--text);font-size:14px;">' +
      '<option value="">請選擇地圖（' + list.length + ' 張，依怪物的主要等級排序）...</option>' +
      '<optgroup label="野外地圖">' + list.filter(function (e) { return !e.dungeon; }).map(opt).join("") + '</optgroup>' +
      '<optgroup label="副本地圖">' + list.filter(function (e) { return e.dungeon; }).map(opt).join("") + '</optgroup>' +
      '</select></div>';
  }
  function wireMapSelect() {
    var sel = document.getElementById("mapSelect");
    if (!sel) return;
    sel.addEventListener("change", function () {
      if (!sel.value) return;
      currentView = { kind: "map", id: sel.value };
      showMapDetail(sel.value);
    });
  }

  function showMapDetail(mid) {
    mid = mid == null ? "" : String(mid);
    currentDetail = { type: "map", id: mid };
    if (mid) mapBrowserLast = mid;
    if (!mid) {
      $detail.innerHTML = backButtonHtml() + '<h2 style="margin-top:0;" data-detail-of="map:">🗺️ 地圖</h2>' + mapSelectHtml("") +
        '<div class="empty-note">選一張地圖，會列出這張地圖出現的所有怪物，以及合併起來的掉落物品總表。' +
        '上方輸入你的等級的話，掉落機率會換算成你實際打得到的數字。</div>';
      wireMapSelect();
      return;
    }
    var monsters = mapMonsterList(mid);

    var drops = {}, dropOrder = [];
    monsters.forEach(function (m) {
      var mon = MONSTERS[m.id];
      if (!mon || monsterNeverKilled(m.id)) return;
      var chances = monsterDropChances(mon, playerDropMultiplier(mon));
      Object.keys(chances).forEach(function (iid) {
        var c = chances[iid];
        var d = drops[iid];
        if (!d) { d = drops[iid] = { id: iid, best: 0, sources: [] }; dropOrder.push(d); }
        d.sources.push({ mid: m.id, p: c.p, groups: c.groups });
        if (c.p > d.best) d.best = c.p;
      });
    });
    dropOrder.sort(function (a, b) { return (!!BOX_BY_ID[b.id] - !!BOX_BY_ID[a.id]) || (b.best - a.best); });
    dropOrder.forEach(function (d) {
      d.sources = dedupeSourcesByName(d.sources).sort(function (a, b) { return b.p - a.p; });
    });

    var spawnMons = monsters.filter(function (m) { return m.role === "spawn"; }).map(function (m) { return MONSTERS[m.id]; });
    var lvs = spawnMons.filter(function (m) { return !m.isHarvest; }).map(function (m) { return m.lv; });
    var dungeonsHere = Object.keys(DUNGEON_BY_ID).filter(function (did) { return String(DUNGEON_BY_ID[did].mapId) === mid; });

    var html = backButtonHtml() + mapSelectHtml(mid);
    html += '<div class="detail-head" data-detail-of="map:' + mid + '"><div>' +
      '<div class="detail-title">🗺️ ' + escapeHtml(mapName(mid)) + '</div>' +
      '<div class="detail-sub">地圖編號 #' + mid + '</div>' +
      '<div class="badge-row">' +
      (mapAccessText(mid) ? '<span class="badge">' + escapeHtml(mapAccessText(mid)) + '</span>' : '') +
      (MAP_PENALTY[mid] ? '<span class="badge" style="color:#c0392b;">廢墟地圖</span>' : '') +
      '</div></div></div>';
    html += ruinPenaltyWarningHtml([mid]);

    if (dungeonsHere.length) {
      html += '<div class="equip-box" style="margin-bottom:14px;font-size:13px;">這張地圖是副本：' +
        dungeonsHere.map(function (did) { return '<span class="name-link" data-open-dungeon="' + did + '">' + escapeHtml(DUNGEON_BY_ID[did].name) + '</span>'; }).join("、") +
        '（副本頁有首領、區域配置和寶箱）</div>';
    }
    if (DUNGEON_DROPS[mid]) {
      html += '<div class="equip-box" style="margin-bottom:14px;font-size:13px;line-height:1.9;">名聲材料：在這張地圖打倒任何怪物，每隻都會各自擲 ' +
        DUNGEON_DROPS[mid].map(function (r) { return itemChip(r[0], null, '<span class="' + rateClass(r[1]) + '">' + pct(r[1]) + '</span>'); }).join(' ') +
        '（不在下面的掉落表裡）</div>';
    }

    html += '<div class="stat-grid">' +
      statTile("怪物種類", monsters.length) + statTile("掉落物品", dropOrder.length) +
      (lvs.length ? '<div class="stat-tile"><div class="v">Lv' + Math.min.apply(null, lvs) + '~' + Math.max.apply(null, lvs) + '</div><div class="k">怪物等級</div></div>' : '') +
      '</div>';

    // 怪物清單
    html += '<div class="section-title">出現的怪物 <span class="count">(' + monsters.length + ')</span></div>';
    if (!monsters.length) {
      html += '<div class="empty-note">資料裡沒有怪物在這張地圖出生。</div>';
    } else {
      var ordered = monsters.filter(function (m) { return m.role === "spawn"; }).sort(function (a, b) {
        var ma = MONSTERS[a.id], mb = MONSTERS[b.id];
        return (!!ma.isHarvest - !!mb.isHarvest) || (ma.lv - mb.lv);
      });
      var childrenOf = {};
      monsters.forEach(function (m) { if (m.from) (childrenOf[m.from] || (childrenOf[m.from] = [])).push(m); });
      html += '<table class="dtable"><thead><tr><th>怪物</th><th>等級</th><th>類型</th>' +
        (dropCalcState.level != null ? '<th>換算後經驗</th>' : '') + '</tr></thead><tbody>';
      function row(m, depth) {
        var mon = MONSTERS[m.id];
        var tag = mon.isHarvest ? "採集點" : m.role === "morph" ? "變身型態" : m.role === "summon" ? "召喚" : (mon.aggressive ? "主動攻擊" : "被動");
        html += '<tr class="clickable" data-goto-monster="' + m.id + '">' +
          '<td style="padding-left:' + (10 + depth * 18) + 'px;">' + (depth ? '↳ ' : '') + monsterIconHtml(m.id, 32) + '<span class="name-link">' + escapeHtml(mon.name) + '</span></td>' +
          '<td>' + mon.lv + '</td><td style="font-size:12.5px;">' + tag + '</td>' +
          (dropCalcState.level != null ? '<td>' + (mon.isHarvest ? '－' : bigNumHtml(monsterExpAt(mon, dropCalcState.level))) + '</td>' : '') +
          '</tr>';
        (childrenOf[m.id] || []).forEach(function (c) { row(c, depth + 1); });
      }
      ordered.forEach(function (m) { row(m, 0); });
      html += '</tbody></table>';
    }

    // 掉落總表
    html += '<div class="section-title">掉落物品總表 <span class="count">(' + dropOrder.length + ')</span></div>';
    if (dropOrder.length) html += dropCalcBar();
    if (!dropOrder.length) {
      html += '<div class="empty-note">這張地圖的怪物目前沒有紀錄任何掉落物。</div>';
    } else {
      html += '<div class="empty-note" style="padding:0 0 8px;">' + (dropCalcState.level != null
        ? '機率已照你輸入的 Lv' + dropCalcState.level + (dropCalcState.blacksmith ? ' 換算（鐵匠／匠師不受等級差衰減）' : ' 換算等級差衰減') +
          (dropBegBonusPct() ? '，加上〔乞討〕+' + dropBegBonusPct() + '%' : '') + '。'
        : '上方輸入你的等級，這裡會換算成你實際打得到的機率。') + '</div>';
      html += '<table class="dtable"><thead><tr><th>物品</th><th>最高機率</th><th>掉落來源</th></tr></thead><tbody>';
      dropOrder.forEach(function (d) {
        var it = ITEMS[d.id];
        html += '<tr><td>' + (it ? '<span class="name-link" data-goto-item="' + d.id + '">' + escapeHtml(it.name) + '</span>'
          : '<span class="name-link" style="cursor:default;opacity:.5;">無資料</span>') + '</td>' +
          '<td><span class="' + rateClassP(d.best) + '">' + pctP(d.best) + '</span>' + (BOX_BY_ID[d.id] ? '<span class="group-tag">寶箱</span>' : '') + '</td>' +
          '<td style="font-size:12.5px;">' + d.sources.map(function (s) {
            return '<span class="name-link" data-goto-monster="' + s.mid + '">' + escapeHtml(MONSTERS[s.mid].name) + '</span> ' +
              '<span class="' + rateClassP(s.p) + '">' + pctP(s.p) + '</span>' + dropGroupTags(s.groups);
          }).join('<br>') + '</td></tr>';
      });
      html += '</tbody></table>';
      html += '<div style="font-size:11.5px;color:var(--text-faint);margin-top:6px;">' + escapeHtml(DROP_FORMULA_NOTE) + '</div>';
    }

    $detail.innerHTML = html;
    wireMapSelect();
    wireDropCalcBar(function () { showMapDetail(mid); });
  }

  $changelogBtn.addEventListener("click", openChangelogList);

  // ---------- 使用說明（原本放在標題下方的長說明，改成按鈕點開，沿用更新紀錄的彈窗）----------
  var HELP_SECTIONS = [
    ["🔍 搜尋", "輸入物品名稱，查出會掉落它的怪物、出現地圖與掉落機率，以及哪些商店有賣；輸入怪物名稱，查出牠的能力與完整掉落表。名稱的字不用連在一起，例如「木劍」也會找到「木製劍」。查詢頁裡的頁面也搜得到：輸入「更新紀錄」「任務」「寵物」「副本」「地圖」「技能」「鐵匠」，或是寵物、副本、地圖、技能的名稱，結果最上面的「頁面／功能」點一下就會跳到那一頁。"],
    ["🗂️ 分類下拉選單", "搜尋欄左邊可以選裝備部位（武器、頭部…）或物品分類（恢復、材料、任務…）。選了分類只會列物品；不輸入關鍵字時會直接列出整個分類。"],
    ["⚔️ 僅查詢裝備能力", "勾選後輸入能力名稱（例如「魔法」「攻速」「減傷」），只列出有這項能力加成的裝備並依數值排序，不比對物品名稱。可用空白同時查多項；能力後面可以加 >（大於等於）、<（小於等於）、=（等於）縮小範圍，例如「魔法力>20 攻速<10」。"],
    ["✅ 僅顯示目前可取得裝備", "搜尋結果上方的勾選框。勾選後只列出遊戲裡目前有取得管道（掉落、商店、NPC 兌換、任務、製作、合成、開箱、釣魚、分解、每日任務等）的物品。"],
    ["📈 你目前的等級", "輸入後，掉落表會多一欄「換算後機率」（你比怪物高 30 級以上，掉落會打折），怪物頁也會顯示換算後的每隻經驗。"],
    ["⚒️ 鐵匠／〔乞討〕", "掉落表上方的選項：勾「鐵匠／匠師」是不受等級差打折（不是提升掉落率，要先輸入等級、而且比怪物高 30 級以上才看得出差別）；〔乞討〕是初心者技能，直接把掉落率乘上 +3%～+30%。"],
    ["🧰 職業／裝備位置篩選", "搜尋列下方可以依職業、裝備位置列出所有符合的裝備。"],
    ["🗺️ 地圖", "用下拉選單選一張地圖，列出這張地圖的所有怪物和合併的掉落總表（有輸入等級就換算成實際機率）。怪物頁的「出現地圖」也可以直接點進去。"],
    ["⚒️ 鐵匠相關", "發條強化屬性表，以及兩種分解：找雷分解（鎔解，選裝備就能算出每個精煉值的費用、各種鎔解石機率）和強硬分解（艾希頓裝備換凝結之魂的費用、機率、精煉加成）。"],
    ["✨ 技能", "各職業（含二轉分支）的技能列表；點技能看前置技能、特殊效果，以及每一級的威力、AP、冷卻、詠唱、收招、仇恨等數值。"],
    ["📚 其他功能", "寵物列表、副本，以及任務總覽（每日、書信、委託、藍圖任務、轉職）。寶箱可以從副本頁或物品頁點進去看。物品頁會列出 NPC 兌換、技能寶石等資訊；有變體的怪物會列出各型態能力。"],
    ["💠 鑲嵌石", "角色身上四顆石頭的玩法、每一階的強化花費與成功率、會抽到哪些能力與數值機率、材料怎麼來（打碎寶石、找 NPC 兌換），以及相關的名品館道具。材料、可打碎的寶石、兩張券的物品頁也會列出用途。"],
    ["💎 技能寶石", "鑲在技能上的寶石：位置的解鎖等級與費用、附魔每種符號的成功率、每顆寶石各符號加多少與平均／最高效果、合成的費用與機率。寶石的物品頁有連結可以回到這一頁。"],
    ["✨ 光環", "光環裝備四個階級的能力、精煉成功率與加成、G 化（升階）的條件與風險，以及靈魂結晶的製作機率（條數、顏色、每種屬性的數值範圍）、鑲嵌與分解。"],
    ["👗 時裝強化", "時裝每一階的強化成功率與花費、線團能加多少成功率、各等級時裝的強化加成，以及繼承、分解、兌換、合成、寶石提煉的規則。"],
    ["🎲 哈比兔大富翁", "棋盤 32 格的配置、每種格子的獎勵與機率、寶箱開出時裝的機率（會隨圈數提高）、可開出的時裝清單，以及氣球的取得方式。"]
  ];
  function openHelp() {
    var html = '<div class="section-title">使用說明</div>';
    HELP_SECTIONS.forEach(function (s) {
      html += '<div style="margin-bottom:14px;"><div style="font-weight:700;color:var(--gold-hi);margin-bottom:4px;">' + escapeHtml(s[0]) + '</div>' +
        '<div style="font-size:13.5px;color:var(--text-dim);line-height:1.8;">' + escapeHtml(s[1]) + '</div></div>';
    });
    $changelogBody.innerHTML = html;
    $changelogBackdrop.style.display = "flex";
  }
  var $helpBtn = document.getElementById("helpBtn");
  if ($helpBtn) $helpBtn.addEventListener("click", openHelp);
  // ---------- 快速查看視窗 ----------
  // 疊在所有畫面（包括寶箱／委託那個彈窗）上面；視窗裡再點連結會疊一層，可以「← 上一個」退回，
  // 關掉就回到原本的畫面，主畫面、左側清單、上一頁紀錄都不會被動到。
  var $peekBackdrop = document.createElement("div");
  $peekBackdrop.id = "peekBackdrop";
  $peekBackdrop.style.cssText = "display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:1000;align-items:center;justify-content:center;padding:20px;";
  $peekBackdrop.innerHTML =
    '<div id="peekModal" style="background:var(--panel);border:1px solid var(--line-hi);border-radius:6px;width:100%;max-width:780px;max-height:86vh;overflow-y:auto;overscroll-behavior:contain;position:relative;">' +
    '<div style="position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:14px;padding:12px 18px;background:var(--panel);border-bottom:1px solid var(--line);">' +
    '<span class="name-link" id="peekBack" style="cursor:pointer;display:none;">← 上一個</span>' +
    '<span class="name-link" id="peekOpenFull" style="cursor:pointer;font-size:12.5px;color:var(--text-dim);">在主畫面開啟</span>' +
    '<span style="flex:1;"></span>' +
    '<button id="peekClose" style="background:none;border:none;color:var(--text-faint);font-size:20px;cursor:pointer;line-height:1;">✕</button>' +
    '</div><div id="peekBody" style="padding:18px 22px 22px;"></div></div>';
  document.body.appendChild($peekBackdrop);
  $peekBody = document.getElementById("peekBody");
  var $peekModal = document.getElementById("peekModal");
  var $peekBack = document.getElementById("peekBack");
  var peekStack = []; // [{kind, id}]，最後一筆是目前顯示的

  var PEEK_RENDER = { item: showItem, monster: showMonster, dungeon: showDungeonDetail, box: openBoxDetail, mission: openMissionDetail };
  function renderPeek() {
    var cur = peekStack[peekStack.length - 1];
    peekMode = true;
    try { PEEK_RENDER[cur.kind](cur.id); } finally { peekMode = false; }
    $peekBack.style.display = peekStack.length > 1 ? "" : "none";
    // 寶箱沒有主畫面的頁面可以開
    document.getElementById("peekOpenFull").style.display = (cur.kind === "box" || cur.kind === "mission") ? "none" : "";
    $peekModal.scrollTop = 0;
  }
  function openPeek(kind, id) {
    if (!PEEK_RENDER[kind]) return;
    var cur = peekStack[peekStack.length - 1];
    if (cur && cur.kind === kind && cur.id === String(id)) return;
    peekStack.push({ kind: kind, id: String(id) });
    $peekBackdrop.style.display = "flex";
    renderPeek();
  }
  function closePeek() {
    peekStack = [];
    $peekBackdrop.style.display = "none";
    $peekBody.innerHTML = "";
  }
  $peekBack.addEventListener("click", function () {
    if (peekStack.length > 1) { peekStack.pop(); renderPeek(); }
  });
  document.getElementById("peekOpenFull").addEventListener("click", function () {
    var cur = peekStack[peekStack.length - 1];
    closePeek();
    closeChangelog();
    if (cur) navigateTo(cur.kind, cur.id, true);
  });
  document.getElementById("peekClose").addEventListener("click", closePeek);
  $peekBackdrop.addEventListener("click", function (e) { if (e.target === $peekBackdrop) closePeek(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if ($peekBackdrop.style.display !== "none") closePeek();
    else if ($changelogBackdrop.style.display !== "none") closeChangelog();
  });

  $changelogClose.addEventListener("click", closeChangelog);
  $changelogBackdrop.addEventListener("click", function (e) { if (e.target === $changelogBackdrop) closeChangelog(); });
  $changelogBody.addEventListener("click", function (e) {
    var item = e.target.closest("[data-changelog-idx]");
    if (item) { openChangelogDetail(Number(item.getAttribute("data-changelog-idx"))); return; }
    var goto = e.target.closest("[data-changelog-goto]");
    if (goto) {
      // 更新紀錄裡的物品／怪物：用快速查看疊在上面，關掉還能繼續看更新紀錄
      var parts = goto.getAttribute("data-changelog-goto").split(":");
      openPeek(parts[0] === "monster" ? "monster" : "item", parts[1]);
    }
  });

  document.addEventListener("click", function (e) {
    // 縮寫的大數字：點一下在「4兆1千多億」和「4,127,547,868,864」之間切換
    var numToggle = e.target.closest("[data-num-toggle]");
    if (numToggle) {
      var showFull = numToggle.getAttribute("data-num-toggle") === "short";
      numToggle.textContent = numToggle.getAttribute(showFull ? "data-full" : "data-short");
      numToggle.setAttribute("data-num-toggle", showFull ? "full" : "short");
      numToggle.title = showFull ? "點一下縮短" : "點一下看完整數字";
      return;
    }
    var sitePageLink = e.target.closest("[data-site-page]");
    if (sitePageLink) { openSitePage(Number(sitePageLink.getAttribute("data-site-page")), true); return; }
    // 在彈出視窗（委託詳細／寶箱）裡點寵物、任務線這類還是會換掉主畫面的連結時，先把視窗關掉，不然新頁面會被蓋住
    if (e.target.closest("#changelogBackdrop, #peekBackdrop") && e.target.closest("[data-open-questline],[data-open-pet],[data-open-bpet],[data-goto-questtab],[data-open-map],[data-goto-smith],[data-goto-stones],[data-goto-sys],[data-goto-skill]")) {
      closePeek();
      closeChangelog();
    }
    var gotoCommission = e.target.closest("[data-goto-commission]");
    if (gotoCommission) {
      closePeek();
      closeChangelog();
      // 帶目前的捲動位置進去＝navigateTo 不要自己捲回頂端，交給 focusCommissionTarget 捲到那一筆
      navigateTo("questtab", "commission", true, window.pageYOffset);
      focusCommissionTarget(gotoCommission.getAttribute("data-goto-commission"));
      return;
    }
    var commissionDetail = e.target.closest("[data-commission-detail]");
    if (commissionDetail) { openCommissionDetail(commissionDetail.getAttribute("data-commission-detail"), commissionDetail.getAttribute("data-commission-detail-town")); return; }
    var backLink = e.target.closest("[data-go-back]");
    if (backLink) { goBackOneView(); return; }
    // 技能頁：換職業／分支分頁不記上一頁（跟鐵匠分頁一樣），點進某個技能才記
    var skillList = e.target.closest("[data-skill-list]");
    if (skillList) {
      var listKey = skillList.getAttribute("data-skill-list");
      if (currentView && currentView.kind === "skills") { currentView.id = listKey; showSkillBrowser(listKey); }
      else navigateTo("skills", listKey, true);
      return;
    }
    var skillLink = e.target.closest("[data-goto-skill]");
    if (skillLink) { navigateTo("skill", skillLink.getAttribute("data-goto-skill"), true); return; }
    // 詳細頁／彈窗裡的物品、怪物、副本連結 → 快速查看視窗；左側清單、各種列表（.result-item）照舊換主畫面
    var peekLink = e.target.closest("[data-goto-item],[data-goto-monster],[data-open-dungeon]");
    if (peekLink && !peekLink.closest(".result-item") && peekLink.closest("#detailPanel, #peekBackdrop, #changelogBackdrop")) {
      if (peekLink.hasAttribute("data-goto-item")) openPeek("item", peekLink.getAttribute("data-goto-item"));
      else if (peekLink.hasAttribute("data-goto-monster")) openPeek("monster", peekLink.getAttribute("data-goto-monster"));
      else openPeek("dungeon", peekLink.getAttribute("data-open-dungeon"));
      return;
    }
    var gotoItemLink = e.target.closest("[data-goto-item]");
    if (gotoItemLink) { navigateTo("item", gotoItemLink.getAttribute("data-goto-item"), true); return; }
    var gotoMonsterLink = e.target.closest("[data-goto-monster]");
    if (gotoMonsterLink) { navigateTo("monster", gotoMonsterLink.getAttribute("data-goto-monster"), true); return; }
    var petLink = e.target.closest("[data-open-pet]");
    if (petLink) { navigateTo("pet", petLink.getAttribute("data-open-pet"), true); return; }
    var bpetLink = e.target.closest("[data-open-bpet]");
    if (bpetLink) { navigateTo("bpet", bpetLink.getAttribute("data-open-bpet"), true); return; }
    var dgLink = e.target.closest("[data-open-dungeon]");
    if (dgLink) { navigateTo("dungeon", dgLink.getAttribute("data-open-dungeon"), true); return; }
    var boxLink = e.target.closest("[data-open-box]");
    if (boxLink) { openPeek("box", boxLink.getAttribute("data-open-box")); return; }
    // 藍圖任務列：列裡的怪物／物品／副本連結在上面已經先處理掉了，點到列的其他地方才開詳細彈窗
    var missionDetail = e.target.closest("[data-mission-detail]");
    if (missionDetail) { openPeek("mission", missionDetail.getAttribute("data-mission-detail")); return; }
    var questTab = e.target.closest("[data-quest-tab]");
    if (questTab) { openQuestTab(questTab.getAttribute("data-quest-tab")); return; }
    var smithTab = e.target.closest("[data-smith-tab]");
    if (smithTab) { openSmithTab(smithTab.getAttribute("data-smith-tab")); return; }
    var gotoSmith = e.target.closest("[data-goto-smith]");
    if (gotoSmith) { navigateTo("smith", gotoSmith.getAttribute("data-goto-smith"), true); return; }
    if (e.target.closest("[data-goto-stones]")) { navigateTo("stones", "", true); return; }
    var gotoSys = e.target.closest("[data-goto-sys]");
    if (gotoSys) { navigateTo(gotoSys.getAttribute("data-goto-sys"), "", true); return; }
    var mapLink = e.target.closest("[data-open-map]");
    if (mapLink) { navigateTo("map", mapLink.getAttribute("data-open-map"), true); return; }
    var gotoQuestTab = e.target.closest("[data-goto-questtab]");
    if (gotoQuestTab) { navigateTo("questtab", gotoQuestTab.getAttribute("data-goto-questtab"), true); return; }
    var questLineLink = e.target.closest("[data-open-questline]");
    if (questLineLink) navigateTo("questline", questLineLink.getAttribute("data-open-questline"), true);
  });

  // ---------- 網址參數：書籤工具「📊 掉落查詢」從遊戲帶資料過來 ----------
  // ?lv=等級&smith=1(鐵匠／匠師)&beg=乞討等級&map=目前地圖&from=game，另外 q=關鍵字 可以直接搜尋
  // mon=正在打的怪物編號（野外狩獵時）、dg=正在跑的副本編號（副本裡）；開啟順序：q > mon > dg > map
  (function applyUrlParams() {
    var p;
    try { p = new URLSearchParams(location.search); } catch (e) { return; }
    var lv = Number(p.get("lv"));
    if (lv >= 1) dropCalcState.level = Math.floor(lv);
    if (p.get("smith") === "1") dropCalcState.blacksmith = true;
    var beg = Number(p.get("beg"));
    if (beg >= 1) dropCalcState.beg = Math.min(DROP_BEG_SKILL_LEVELS.length, Math.floor(beg));
    var map = p.get("map"), q = p.get("q"), mon = p.get("mon"), dg = p.get("dg");
    if (map) gameCurrentMap = String(map);
    if (mon && !MONSTERS[String(mon)]) mon = null;
    if (dg && !DUNGEON_BY_ID[String(dg)]) dg = null;
    if (p.get("from") === "game") {
      var parts = [];
      if (dropCalcState.level != null) parts.push("Lv" + dropCalcState.level);
      parts.push(dropCalcState.blacksmith ? "鐵匠／匠師（不受等級差衰減）" : "非鐵匠系");
      parts.push(dropCalcState.beg ? "〔乞討〕Lv" + dropCalcState.beg : "沒學〔乞討〕");
      if (dg) parts.push("正在副本〔" + DUNGEON_BY_ID[String(dg)].name + "〕");
      else if (map) parts.push("目前在〔" + mapName(map) + "〕");
      if (mon) parts.push("正在打〔" + MONSTERS[String(mon)].name + "〕");
      var bar = document.createElement("div");
      bar.style.cssText = "margin:8px 0 0;padding:8px 12px;border-radius:6px;background:var(--panel-hi);border:1px solid var(--gold);font-size:12.5px;color:var(--text);";
      bar.textContent = "🎮 已從遊戲帶入：" + parts.join("・") + "。想查別的東西，直接用上面的搜尋框。";
      $hintRow.parentNode.insertBefore(bar, $hintRow.nextSibling);
    }
    var opened = true;
    if (q) {
      $input.value = q;
      $input.dispatchEvent(new Event("input"));
      opened = false;
    } else if (mon) {
      // 跟點左邊清單一樣打開怪物頁（同名不同隻也分得出來，因為是用編號）；頁面上的地圖標籤可以點回整張地圖
      navigateTo("monster", String(mon), false);
    } else if (dg) {
      navigateTo("dungeon", String(dg), false);
    } else if (map && MAPS[String(map)]) {
      showMapDetail(map);
    } else {
      opened = false;
    }
    // 窄畫面（手機、或書籤開在遊戲裡的視窗比較窄時）是上下排版，詳細頁在搜尋區下面。
    // 這段在頁面還在載入時就執行了，字型／圖片載完後版面會被撐高，當下捲的位置會跑掉（看起來像停在初始畫面），
    // 所以等整頁載完再直接捲一次（不用 smooth，免得被後續的版面變動打斷）。
    if (opened && stackedLayoutQuery && stackedLayoutQuery.matches) {
      var scrollNow = function () {
        window.scrollTo(0, Math.max(0, $detail.getBoundingClientRect().top + window.pageYOffset - 8));
      };
      if (document.readyState === "complete") setTimeout(scrollNow, 50);
      else window.addEventListener("load", function () { setTimeout(scrollNow, 50); });
    }
  })();

  wireGlobalLevelField();
})();
