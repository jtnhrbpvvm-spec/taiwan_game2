// ── 寵物自動照顧（自動進化、養滿自動換下一隻、便當盒空了提醒）──────────────
//
// 書籤工具 loader.js 裡有一份一模一樣的 iwPetCareTick（改這裡要一起改那裡）。
// 規則全部照遊戲 bundle（2026-11-23 版）：
//   餵食：tickActivePet 每 181 秒從便當盒拿一份餵出戰寵物；+9 而且經驗滿（r_）就不再吃（每日任務「餵食」進行中例外）。
//   門檻：第 g 段要 round(feedFull × (10 + g) / 10)（t_）。
//   進化：evolvePet(uid, 配方序號, 材料 id 陣列)。條件 u_：+9、經驗滿、材料夠（Wg 最少幾種）。
//         配方有 rates：只放 1 種材料，成功率＝那種材料的 rate；沒有 rates：放 5～10 種不同材料，每種 +10%（Gg）。
//         失敗（f_）：1～3 階寵物沒事、4 階這一段經驗歸零、5 階以上掉回 +0。成功的寵物 uid 不變。
//   換寵物：equipPet(uid)。卸下沒養滿的寵物會把這一段經驗歸零（a_），所以只在出戰寵物養滿時才換。
//         要符合等級／名聲（e_），寄養中的寵物不換（equipPet 會把寄養直接結束）。
//
//   變成哪一隻（d_）：GameRng(seed ^ id×2654435761).next() × max(100, 目標機率加總)，照 targets 順序扣。
//         跟失敗幾次、用哪些材料都無關，所以同一隻寵物（同 seed、同 id）每條配方會變成誰是固定的；進化後沿用 seed。
//         2 階、3 階有好幾條配方（分支），4、5 階只有一條配方、目標隨機。
//
// cfg：{ evolve, evolveMode: "safe"|"noloss"|"any", evolveBag, switch, switchOrder: "fast"|"order", switchTier: "any"|"same", switchStored, warnEmpty,
//        autoBuy（材料不夠就到商店買，見 buyPlan）, routeMode: "best"|"branch"|"goal", branch: { 寵物id: 配方序號 }, goals: [最終目標寵物id…], offRoute: "keep"|"evolve" }
//   evolveMode／routeMode、switchOrder／switchTier 是空字串（玩家還沒選「請選擇」）時，自動進化／自動換寵物暫停，提醒一次（needPick）
//   switchTier "same"：只換跟出戰中同一階的（例：一階寵物有幾百隻，就一隻一隻輪流養滿）
//   倉庫的寵物：遊戲寵物欄「含倉庫」打開時一起當換的人選（equipStoredPet）；cfg.switchStored 已不用
//   routeMode "branch"：有指定分支的寵物只用那條配方（材料不夠就等）；沒指定的照成功率挑
//   routeMode "goal"：照每隻寵物固定的進化結果挑配方，走向 goals（第 1 目標優先，到不了才看第 2、第 3…）；已經停在能到的最優先目標就不再進化；
//                     這一隻怎麼走都到不了、但同一系有機會的：offRoute "keep" 不進化也不拿來養，"evolve" 照一般規則；跟目標無關的系照一般規則
//   書籤的設定畫面在 loader.js（openPetCareModal）；桌寵從遊戲頁 localStorage "iw-petcare-v1" 讀 routeMode／branch／goals／offRoute。
// st：跨次呼叫保留的狀態（只講一次的提醒用）
// 回傳這次做了什麼：[{ kind, text }]

function iwPetCareTick(session, cfg, st) {
  var out = [];
  if (!session || !session.data || !session.data.petById || !Array.isArray(session.pets) || typeof session.activePet !== "function") return out;
  var data = session.data, player = session.player || {};
  st = st || {};

  function need(def, grow) { return Math.round(def.feedFull * (10 + grow) / 10); }
  function isFull(p, def) { return p.grow >= 9 && p.exp >= need(def, 9); }
  function feedLeft(p, def) {
    var n = Math.max(0, need(def, p.grow) - p.exp);
    for (var g = p.grow + 1; g <= 9; g++) n += need(def, g);
    return n;
  }
  // 寵物可能有好幾百隻，同一次檢查裡材料數量只查一次
  var haveCache = {};
  function have(id) {
    if (!(id in haveCache)) { try { haveCache[id] = session.usableCount(id, "petEvolve") || 0; } catch (e) { haveCache[id] = 0; } }
    return haveCache[id];
  }
  function fostering(uid) {
    try { return typeof session.fosterSlotOf === "function" && session.fosterSlotOf(uid) !== undefined; } catch (e) { return false; }
  }
  function canEquip(def) {
    var fame = (player.fame && player.fame.total) || 0;
    return (player.level || 0) >= (def.lv || 0) && fame >= (def.fame || 0);
  }
  function nameOf(id) { var d = data.petById.get(id); return d ? d.name : "寵物 #" + id; }
  function nameOf2(id) { try { var it = data.itemById && data.itemById.get(id); return it ? it.name : "#" + id; } catch (e) { return "#" + id; } }

  // 這條配方現在能放哪些材料、成功率多少（材料不夠就回傳 null）
  function plan(r) {
    if (!r || !Array.isArray(r.targets) || !r.targets.length || !Array.isArray(r.mats)) return null;
    if (r.rates) {
      var best = -1;
      for (var i = 0; i < r.mats.length; i++) {
        if (have(r.mats[i]) > 0 && (best < 0 || (r.rates[i] || 0) > (r.rates[best] || 0))) best = i;
      }
      return best < 0 ? null : { mats: [r.mats[best]], rate: Math.min(100, r.rates[best] || 0) };
    }
    var maxN = Math.min(10, r.mats.length), minN = Math.min(5, r.mats.length), seen = {};
    var list = r.mats.map(function (id, i) { return { id: id, i: i, n: have(id) }; })
      .filter(function (x) { if (x.n <= 0 || seen[x.id]) return false; seen[x.id] = 1; return true; })
      .sort(function (a, b) { return b.n - a.n || a.i - b.i; })
      .slice(0, maxN);
    return list.length < minN ? null : { mats: list.map(function (x) { return x.id; }), rate: Math.min(100, list.length * 10) };
  }
  function allowed(def, rate) {
    if (rate >= 100) return true;
    if (cfg.evolveMode === "any") return true;
    if (cfg.evolveMode === "noloss") return (def.tier || 0) <= 3;
    return false;
  }

  // ── 進化路線 ──
  function rng01(s) {
    s = (s + 1831565813) >>> 0;
    var e = Math.imul(s ^ (s >>> 15), 1 | s);
    e = (e + Math.imul(e ^ (e >>> 7), 61 | e)) ^ e;
    return ((e ^ (e >>> 14)) >>> 0) / 4294967296;
  }
  // 這隻寵物（seed）用配方 r 從 id 進化，會變成哪一隻（遊戲 d_ 的第二段）
  function predictTo(seed, id, r) {
    var sum = 0;
    r.targets.forEach(function (t) { sum += t.rate; });
    var x = rng01((seed ^ Math.imul(id, 2654435761)) >>> 0) * Math.max(100, sum);
    for (var i = 0; i < r.targets.length; i++) { x -= r.targets[i].rate; if (x < 0) return r.targets[i].to; }
    return r.targets[r.targets.length - 1].to;
  }
  var goals = cfg.routeMode === "goal" && Array.isArray(cfg.goals) ? cfg.goals.map(Number) : [];
  function recipes(id) {
    var d = data.petById.get(id);
    return d && Array.isArray(d.evolve) ? d.evolve.filter(function (r) { return r && Array.isArray(r.targets) && r.targets.length; }) : [];
  }
  // 不看亂數，這一系有沒有可能走到任何一個目標
  var everMemo = {};
  function canEver(id, depth) {
    if (goals.indexOf(id) >= 0) return true;
    if (id in everMemo) return everMemo[id];
    everMemo[id] = false;
    var ok = (depth || 0) < 8 && recipes(id).some(function (r) { return r.targets.some(function (t) { return canEver(t.to, (depth || 0) + 1); }); });
    return (everMemo[id] = ok);
  }
  // 這隻（seed 固定）從 id 出發（含 id 自己），最多能走到 goals 裡第幾個（越小越優先，-1 到不了）
  // 例：第 2 目標是第 1 目標的前一階，停在第 2 目標的寵物如果還走得到第 1 目標，就繼續進化
  function goalRank(seed, id, depth) {
    var best = goals.indexOf(id);
    if (depth > 8) return best;
    recipes(id).forEach(function (r) {
      var k = goalRank(seed, predictTo(seed, id, r), depth + 1);
      if (k >= 0 && (best < 0 || k < best)) best = k;
    });
    return best;
  }
  // 回傳 null：這隻不要進化；否則回傳 function(配方序號, 配方) → 這條能不能用
  function routeFilter(p) {
    var any = function () { return true; };
    if (cfg.routeMode === "branch") {
      var b = cfg.branch && cfg.branch[p.id];
      if (b === undefined || b === null || b === "") return any;
      return function (i) { return i === Number(b); };
    }
    if (goals.length) {
      if (!canEver(p.id, 0)) return any;
      var seed = p.seed >>> 0, rank = goalRank(seed, p.id, 0);
      if (rank < 0) return cfg.offRoute === "evolve" ? any : null;
      if (rank === goals.indexOf(p.id)) return null; // 已經是能到的最優先目標了
      return function (i, r) { return goalRank(seed, predictTo(seed, p.id, r), 1) === rank; };
    }
    return any;
  }
  // 目標模式下，這一隻怎麼走都到不了、又設定「不進化」→ 養它也沒用，不拿來換
  function offRouteSkip(p) {
    if (!goals.length || cfg.offRoute === "evolve" || goals.indexOf(p.id) >= 0 || !canEver(p.id, 0)) return false;
    return goalRank(p.seed >>> 0, p.id, 0) < 0;
  }

  // 自動購買（cfg.autoBuy）：這條配方的材料湊不到最高成功率時，到商店（session.buy，要在村莊）把缺的種類各買 1 個。
  //   例：6 階進化材料商人的進化之石、櫻花花瓣（2,500 萬～3,000 萬一個）。商店沒賣的（進化的樹葉等）不買；買不齊或錢不夠就整批不買。
  function buyPlan(r) {
    if (!cfg.autoBuy || r.rates || !data.shopPrice || typeof session.buy !== "function") return null;
    var inVillage = false;
    try { inVillage = !!session.inVillage; } catch (e) { inVillage = false; }
    if (!inVillage) return null;
    var maxN = Math.min(10, r.mats.length), seen = {}, owned = 0, shop = [];
    r.mats.forEach(function (id) {
      if (seen[id]) return;
      seen[id] = 1;
      if (have(id) > 0) { owned++; return; }
      var price = data.shopPrice.get(id);
      if (price !== undefined) shop.push({ id: id, price: price });
    });
    if (owned >= maxN || shop.length < maxN - owned) return null;
    shop.sort(function (a, b) { return a.price - b.price; });
    var list = shop.slice(0, maxN - owned), cost = 0;
    list.forEach(function (x) { cost += x.price; });
    var wallet = 0;
    try { wallet = session.wallet || 0; } catch (e) { wallet = 0; }
    return cost > wallet ? null : { list: list, cost: cost, rate: Math.min(100, maxN * 10) };
  }

  function tryEvolve(p) {
    var def = data.petById.get(p.id);
    if (!def || !isFull(p, def) || !Array.isArray(def.evolve)) return false;
    var ok0 = routeFilter(p);
    if (!ok0) return false;
    var best = null;
    def.evolve.forEach(function (r, i) {
      if (!r || !Array.isArray(r.targets) || !r.targets.length || !ok0(i, r)) return;
      var pl = plan(r);
      if (pl && allowed(def, pl.rate) && (!best || pl.rate > best.rate || pl.rate === best.rate && best.buy)) best = { i: i, mats: pl.mats, rate: pl.rate };
      var bp = buyPlan(r);
      if (bp && (!pl || bp.rate > pl.rate) && allowed(def, bp.rate) && (!best || bp.rate > best.rate || bp.rate === best.rate && best.buy && bp.cost < best.buy.cost)) best = { i: i, rate: bp.rate, buy: bp, r: r };
    });
    if (!best) return false;
    if (best.buy) {
      best.buy.list.forEach(function (x) { try { session.buy(x.id, 1); } catch (e) { /* 買不到就算了，下面會重查 */ } });
      haveCache = {};
      var pl2 = plan(best.r);
      if (!pl2 || !allowed(def, pl2.rate)) return false;
      best.mats = pl2.mats;
      best.rate = pl2.rate;
      out.push({ kind: "buy", text: "為了讓 " + def.name + " 進化，買了 " + best.buy.list.map(function (x) { return nameOf2(x.id); }).join("、") + "（共 " + Number(best.buy.cost).toLocaleString() + " 金幣）" });
    }
    var ok = false;
    try { ok = session.evolvePet(p.uid, best.i, best.mats); } catch (e) { ok = false; }
    if (!ok) return false;
    haveCache = {}; // 材料用掉了，重查
    var after = session.pets.find(function (x) { return x.uid === p.uid; });
    if (after && after.id !== p.id) {
      out.push({ kind: "evolve", text: def.name + " 進化成 " + nameOf(after.id) + "！" });
    } else {
      var lost = after && after.grow < p.grow ? "，掉回 +" + after.grow : after && after.exp < p.exp ? "，這一段經驗歸零" : "";
      out.push({ kind: "evolveFail", text: def.name + " 進化失敗（成功率 " + best.rate + "%）" + lost });
    }
    return true;
  }

  var act = session.activePet();

  // 下拉選單還停在「請選擇」的功能先暫停，提醒一次（玩家要自己看過選項再選）
  var missing = [];
  if (cfg.evolve && !cfg.evolveMode) missing.push("進化條件");
  if (cfg.evolve && !cfg.routeMode) missing.push("進化路線");
  if (cfg.evolve && cfg.routeMode === "goal" && !cfg.offRoute) missing.push("到不了目標的寵物");
  if (cfg.switch && !cfg.switchOrder) missing.push("換哪一隻");
  if (cfg.switch && !cfg.switchTier) missing.push("換哪一階");
  var evolveReady = cfg.evolve && !!cfg.evolveMode && !!cfg.routeMode && (cfg.routeMode !== "goal" || !!cfg.offRoute);
  var switchReady = cfg.switch && !!cfg.switchOrder && !!cfg.switchTier;
  var missKey = missing.join("、");
  if (missKey && st.missSaid !== missKey) out.push({ kind: "needPick", text: "寵物照顧還沒選「" + missKey + "」，相關功能先暫停" });
  st.missSaid = missKey;

  if (evolveReady) {
    if (act) tryEvolve(act);
    if (cfg.evolveBag) {
      session.pets.slice().forEach(function (p) {
        if (act && p.uid === act.uid) return;
        if (fostering(p.uid)) return;
        tryEvolve(p);
      });
    }
  }

  act = session.activePet();
  var actDef = act && data.petById.get(act.id);

  if (switchReady && act && actDef) {
    if (isFull(act, actDef)) {
      var cands = [];
      // 倉庫的寵物：照遊戲寵物欄的「含倉庫」開關（readsWarehouse("petEquip")），開了才拿得到（equipStoredPet）
      var whOn = false;
      try { whOn = typeof session.equipStoredPet === "function" && typeof session.readsWarehouse === "function" && !!session.readsWarehouse("petEquip"); } catch (e) { whOn = false; }
      var whPets = session.warehouse && Array.isArray(session.warehouse.pets) ? session.warehouse.pets : [];
      var why = { wh: 0, lv: 0, tier: 0, route: 0 }; // 沒養滿、卻沒被選上的原因（沒得換時告訴玩家）
      function addCand(p, i, stored) {
        var d = data.petById.get(p.id);
        if (!d || p.uid === act.uid && !stored || isFull(p, d) || !stored && fostering(p.uid)) return;
        if (stored && !whOn) { why.wh++; return; }
        if (!canEquip(d)) { why.lv++; return; }
        if (cfg.switchTier === "same" && d.tier !== actDef.tier) { why.tier++; return; }
        if (offRouteSkip(p)) { why.route++; return; }
        cands.push({ p: p, d: d, i: i, left: feedLeft(p, d), stored: stored });
      }
      session.pets.forEach(function (p, i) { addCand(p, i, false); });
      whPets.forEach(function (p, i) { addCand(p, 100000 + i, true); });
      cands.sort(cfg.switchOrder === "order"
        ? function (a, b) { return a.i - b.i; }
        : function (a, b) { return a.left - b.left || a.i - b.i; });
      var moved = false;
      for (var k = 0; k < cands.length && !moved; k++) {
        try { moved = !!(cands[k].stored ? session.equipStoredPet(cands[k].p.uid) : session.equipPet(cands[k].p.uid)); } catch (e) { moved = false; }
        if (moved) out.push({ kind: "switch", text: actDef.name + " 養滿了，換 " + (cands[k].stored ? "倉庫裡的 " : "") + cands[k].d.name + "（+" + cands[k].p.grow + "）出戰" });
      }
      if (!moved && !st.allFullSaid) {
        st.allFullSaid = true;
        var notes = [];
        if (why.wh) notes.push("倉庫有 " + why.wh + " 隻，要打開寵物欄的「含倉庫」");
        if (why.lv) notes.push(why.lv + " 隻等級或名聲不夠");
        if (why.tier) notes.push(why.tier + " 隻不是 " + (actDef.tier || "?") + " 階");
        if (why.route) notes.push(why.route + " 隻到不了目標");
        out.push({ kind: "allFull", text: actDef.name + " 養滿了，" + (whOn ? "背包和倉庫" : "背包") + "裡沒有還沒養滿、能出戰的寵物可以換" + (notes.length ? "（" + notes.join("、") + "）" : "") });
      }      if (moved) st.allFullSaid = false;
    } else {
      st.allFullSaid = false;
    }
  }

  if (cfg.warnEmpty) {
    act = session.activePet();
    actDef = act && data.petById.get(act.id);
    var empty = false;
    if (act && actDef && typeof session.petHunger === "function") {
      try { var h = session.petHunger(act, actDef); empty = !!(h && h.kind === "empty"); } catch (e) { empty = false; }
    }
    if (empty && !st.emptySaid) out.push({ kind: "empty", text: "寵物便當盒空了，" + actDef.name + " 沒東西吃" });
    st.emptySaid = empty;
  }

  return out;
}

module.exports = { iwPetCareTick };
