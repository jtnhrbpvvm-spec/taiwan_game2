// 安卓版：在遊戲程式之前放進遊戲網頁（WebViewCompat.addDocumentStartJavaScript），跟電腦版 game-preload.js 做一樣的事。
// 後面接著 potion-supply.js、game-hook.js（GameService 串在一起放進去）。
//   1. 不裝遊戲的 Service Worker（它會把主程式存起來直接用，載入時加的補丁就不見了）
//   2. 自動「接手上次登入」、接著上次的房間（見電腦版 game-preload.js 的說明）
//   3. 遊戲以為自己一直被看著；藏起來時畫面每秒只畫 5 格；螢幕關掉時用計時器補畫面更新
//   4. game-hook.js 送出來的狀態、自動功能紀錄轉給 Kotlin（RajaPetNative）；Kotlin 用 __rajaPetApply 送設定進來
(() => {
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = () => Promise.reject(new Error("disabled in desktop pet"));
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
    }
  } catch {}
  try {
    const rem = JSON.parse(localStorage.getItem("idle:rememberedSession") || "null");
    const prof = JSON.parse(localStorage.getItem("idle:profileLogin") || "null");
    if (rem && /^[a-f0-9]{24}$/.test(rem.scope) && !sessionStorage.getItem("idle:token")) {
      sessionStorage.setItem("idle:token", "@cookie");
      sessionStorage.setItem("idle:sessionScope", rem.scope);
      if (typeof rem.characterId === "string") sessionStorage.setItem("idle:lastCharacter", rem.characterId);
      if (prof && typeof prof.id === "string") sessionStorage.setItem("idle:profileLogin", prof.id);
      if (prof && typeof prof.username === "string") sessionStorage.setItem("idle:profileAccount", prof.username);
    }
  } catch {}
  try {
    const KEY = "idle:resumeRoom", COPY = "rajaPet:resumeRoom";
    const saved = localStorage.getItem(COPY);
    if (saved && !sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, saved);
    setInterval(() => {
      const v = sessionStorage.getItem(KEY);
      if (v) localStorage.setItem(COPY, v);
    }, 10000);
  } catch {}
})();
(() => {
  Object.defineProperty(Document.prototype, "hidden", { get: () => false, configurable: true });
  Object.defineProperty(Document.prototype, "visibilityState", { get: () => "visible", configurable: true });
  document.addEventListener("visibilitychange", (e) => e.stopImmediatePropagation(), true);
  const PARKED_FPS = 5;
  const realRaf = window.requestAnimationFrame.bind(window), realCancel = window.cancelAnimationFrame.bind(window);
  let parked = false, nextId = 1;
  const pending = new Map();
  Object.defineProperty(window, "__rajaPetParked", { value: (on) => (parked = !!on) });
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    const run = (t) => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      realCancel(p.raf);
      clearTimeout(p.timer);
      cb(t);
    };
    pending.set(id, parked
      ? { raf: 0, timer: setTimeout(() => run(performance.now()), 1000 / PARKED_FPS) }
      : { raf: realRaf(run), timer: setTimeout(() => run(performance.now()), 100) });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    realCancel(p.raf);
    clearTimeout(p.timer);
  };
})();
(() => {
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || typeof e.data !== "object" || !window.RajaPetNative) return;
    if (e.data.__rajaPet) RajaPetNative.state(JSON.stringify(e.data.__rajaPet));
    if (e.data.__rajaPetLog) RajaPetNative.log(JSON.stringify(e.data.__rajaPetLog));
  });
  // Kotlin 送設定進來：settings＝自動補給／合成／復活設定（跟電腦版同一個格式），watching＝遊戲畫面叫出來了沒
  Object.defineProperty(window, "__rajaPetApply", {
    value: (settings, watching, lastHuntMap) =>
      window.postMessage({ __rajaPetCmd: { type: "settings", settings, watching, lastHuntMap } }, location.origin),
  });
})();

// Android's installed shell patches boot only. Reuse the original session module
// and resolve its exported bindings from the actual response, without eval or a
// second copy of the game's connection/state. Unknown shapes keep features disabled.
(() => {
  window.__rajaPetModuleBridge = async function(relative) {
    try {
      const url = new URL(relative, 'https://play.17raja.com/app/');
      if (url.origin !== location.origin || !/^\/app\/session-[\w-]+\.js$/.test(url.pathname)) return;
      const response = await fetch(url.href, { cache: 'no-cache' });
      if (!response.ok) throw Error('無法讀取遊戲 session 模組');
      const source = await response.text(), session = await import(url.href);
      const pairs = text => text.split(',').map(x => { const [local, exported] = x.trim().split(/\s+as\s+/); return [local, exported || local]; });
      const end = source.match(/export\{([^}]+)\}(?:;|$)/);
      if (!end) throw Error('無法辨識遊戲 session 匯出');
      const exports = new Map(pairs(end[1]));
      const imports = new Map();
      for (const m of source.matchAll(/import\{([^}]+)\}from["']([^"']+)["']/g)) {
        for (const [exported, local] of pairs(m[1])) imports.set(local, [new URL(m[2], url).href, exported]);
      }
      const resolve = async name => {
        if (exports.has(name)) return session[exports.get(name)];
        if (imports.has(name)) { const [href, key] = imports.get(name); return (await import(href))[key]; }
        throw Error('遊戲模組未提供必要介面：' + name);
      };
      const found = {};
      for (const f of [{"keys":["roomTiers"],"re":"([\\w$]+)=\\[\\{name:`普通`,hp:100,attack:100,density:100,elite:5,bossRespawn:100,reward:100(?:,expReward:100)?\\}"},{"keys":["net"],"re":"([\\w$]+)=new [\\w$]+\\(\\{onState:"},{"keys":["stackName"],"re":"function ([\\w$]+)\\(e,t\\)\\{if\\([\\w$]+\\(e\\?\\.\\[0\\]\\)\\)return t;let n=[\\w$]+\\(e\\);return [\\w$]+\\(t,n\\?\\.kind"},{"keys":["quickPotion","potionKinds","countHp","countMp"],"re":"function ([\\w$]+)\\(e,t,n,r,i\\)\\{let a=r===([\\w$]+)\\[2\\]\\?[\\w$]+:[\\w$]+,o=e=>[^,]*?,s=r===[\\w$]+\\[2\\]\\?([\\w$]+)\\(e\\):([\\w$]+)\\(e\\)"},{"keys":["shopList","shopItems"],"re":"[\\w$]+=([\\w$]+)\\.flatMap\\(\\(e,t\\)=>([\\w$]+)\\(t\\)\\.filter\\(e=>[\\w$]+\\(e\\)&&![\\w$]+\\(e\\)\\)\\.map\\(e=>\\[t,e\\]\\)\\)"},{"keys":["buyLimit"],"re":"Math\\.ceil\\(\\(n-s\\)\\/d\\.count\\),Math\\.floor\\(t\\/d\\.price\\),([\\w$]+)\\(u\\)"},{"keys":["quickArrow","countArrow"],"re":"function ([\\w$]+)\\(e,t,n,r\\)\\{if\\(!n\\|\\|([\\w$]+)\\(e,r\\)>=1\\)return;"},{"keys":["countThrown"],"re":"function ([\\w$]+)\\(e\\)\\{let t=e\\.equip\\[[\\w$]+\\.weapon\\];return!t\\|\\|"},{"keys":["quickThrown"],"re":"function ([\\w$]+)\\(e,t\\)\\{let n=e\\.equip\\[[\\w$]+\\.weapon\\];if\\(!n\\|\\|![\\w$]+\\([\\w$]+\\(n\\[0\\]\\)\\)\\)return;"},{"keys":["unitOf"],"re":"function ([\\w$]+)\\(e,t\\)\\{let n=[\\w$]+\\(e\\);if\\(!n\\|\\|n\\.price<=0\\)return;"},{"keys":["roomLine"],"re":"function ([\\w$]+)\\(e,t\\)\\{if\\(!Number\\.isInteger\\(e\\)\\|\\|e<[\\w$]+\\.min\\|\\|e>[\\w$]+\\.max\\)return;if\\(t<=1\\)return 0;"},{"keys":["item"],"res":["([\\w$]+)=e=>[\\w$]+\\.get\\(e\\),[\\w$]+=e=>!!e&&\\(e\\.itemKind===16","([\\w$]+)=e=>[\\w$]+\\.get\\(e\\),[^;]{0,500}?,[\\w$]+=e=>(?:!!e|e!==void 0)&&\\(e\\.itemKind===16"]},{"keys":["itemTags"],"re":"function ([\\w$]+)\\(e,t=\\[\\]\\)\\{let n=[\\w$]+\\(e\\[0\\]\\);if\\(n&&![\\w$]+\\(n\\)\\)\\{let e=[\\w$]+\\(n\\);return e\\?\\[e\\]:\\[\\]\\}"},{"keys":["skillHeal"],"re":"([\\w$]+)=e=>[\\w$]+\\[e\\]!==void 0;function [\\w$]+\\(e\\)\\{return e===179\\?"},{"keys":["skillSupport"],"re":"([\\w$]+)=e=>[\\w$]+\\(e\\)\\|\\|[\\w$]+\\(e\\)\\|\\|[\\w$]+\\(e\\)\\|\\|e===164,"},{"keys":["wbBoss"],"re":"([\\w$]+)=e=>([\\w$]+)\\[e\\]\\?\\?\\2\\[0\\],[\\w$]+=\\{idle:0,warn:1,active:2,ended:3\\}"},{"keys":["combatDef"],"re":"function [\\w$]+\\(e,t,n\\)\\{let r=([\\w$]+)\\(n\\),i=[\\w$]+\\(e,n\\);if\\([\\w$]+\\(n\\)\\)return`UNSUPPORTED`"},{"keys":["chatPhrases","chatEmotes"],"re":"([\\w$]+)=\\[`大家好！`[^\\]]*\\],([\\w$]+)=\\[\\{cmd:"},{"keys":["forgeGear"],"re":"function ([\\w$]+)\\(e\\)\\{if\\(!e\\|\\|![\\w$]+\\(e\\)\\)return;let t=e\\[5\\];return\\{\\.\\.\\.t&"},{"keys":["forgeAffixes"],"re":"function ([\\w$]+)\\(e\\)\\{if\\(!e\\|\\|![\\w$]+\\(e\\)\\)return\\[\\];let t=\\[\\];for\\(let n=0;n<4;n\\+\\+\\)\\{let r=e\\[6\\+n\\]\\?\\?0;r&255&&t\\.push"},{"keys":["forgeAffixValues"],"re":"[\\w$]+=\\(e,t=\\[\\],n\\)=>[\\w$]+\\(e\\.equip,t,[\\w$]+,n\\),([\\w$]+)=e=>e\\?[\\w$]+\\(e,[\\w$]+\\(e\\)\\):\\[\\]"},{"keys":["forgeAffixPool","forgeAffixDefs"],"re":"([\\w$]+)=e=>([\\w$]+)\\.filter\\(t=>\\(t\\.parts\\[e\\]\\?\\?0\\)>0\\)"},{"keys":["forgeGearPart"],"re":"([\\w$]+)=e=>[\\w$]+\\(e\\?\\.\\[0\\]\\?\\?-1\\);function [\\w$]+\\(e,t=!1,n\\)\\{"},{"keys":["forgeEnhancePlan"],"re":"function ([\\w$]+)\\(e,t,n,r=e\\[t\\],i=!1\\)\\{let a=[\\w$]+\\(r\\);if\\(!r\\|\\|!a\\)return\\{ok:!1,error:`NOT_GEAR`\\};if\\(a\\.damaged\\)return\\{ok:!1,error:`DAMAGED`\\};let o=a\\.enhance\\+1"},{"keys":["forgeUpgradePlan"],"re":"function ([\\w$]+)\\(e,t,n=e\\[t\\]\\)\\{let r=[\\w$]+\\(n\\);if\\(!r\\)return\\{ok:!1,error:`NOT_RARE`\\};if\\(r\\.damaged\\)return\\{ok:!1,error:`DAMAGED`\\};let i=r\\.grade\\+1"},{"keys":["forgeFuseMaterials"],"re":"var ([\\w$]+)=\\(e,t,n=e\\[t\\]\\)=>e\\.flatMap\\(\\(r,i\\)=>r&&i!==t&&[\\w$]+\\(e,t,i,n\\)===void 0\\?\\[i\\]:\\[\\]\\)"},{"keys":["forgeFuseConf"],"re":"([\\w$]+)=\\{copies:\\d+,rate:\\d+,rateHigh:\\d+,rateEpic:\\d+\\}"},{"keys":["forgeRerollStones","forgeRerollGold"],"re":"([\\w$]+)=e=>Math\\.min\\(5,1\\+Math\\.max\\(0,e\\)\\),[\\w$]+=\\[[\\de,]+\\],([\\w$]+)=e=>"},{"keys":["expProgress"],"re":"function ([\\w$]+)\\(e,t\\)\\{let n=[\\w$]+\\(e\\);return\\{current:Math\\.max\\(0,t-n\\.expMin\\),needed:n\\.expMax-n\\.expMin\\+1\\}\\}"},{"keys":["store"],"re":"([\\w$]+)=([\\w$]+)\\(\\)\\(\\(e,t\\)=>\\(\\{player:[\\w$]+,connection:\\{status:\\x60connecting\\x60\\}"},{"keys":["invView"],"re":"function ([\\w$]+)\\(e\\)\\{let t=[\\w$]+\\(\\);if\\(!e\\|\\|typeof e!=\\x60object\\x60\\)return t;let n="},{"keys":["fusePick"],"re":"function ([\\w$]+)\\(e,t,n,r\\)\\{let i=\\[\\.\\.\\.n\\]\\.filter\\(n=>\\{let r=e\\[n\\];return!!r&&r\\[4\\]!==1"},{"keys":["rng"],"re":"(?:var |,)([\\w$]+)=e=>Math\\.floor\\(Math\\.random\\(\\)\\*e\\);function [\\w$]+\\(e\\)\\{let t=e>>>0"}]) {
        let match;
        for (const re of f.res || [f.re]) if ((match = source.match(new RegExp(re)))) break;
        if (match) f.keys.forEach((key, index) => found[key] = match[index + 1]);
      }
      const g = window.__rajaGame;
      if (!g) return;
      for (const [key, name] of Object.entries(found)) if (exports.has(name)) g[key] = await resolve(name);
      // These tables remain private/imported in session. Resolve the original
      // category decoder and shop data through their actual import declarations.
      const escape = name => name.replace(/[^a-zA-Z0-9_]/g, char => String.fromCharCode(92) + char);
      const category = source.match(new RegExp(escape(found.potionKinds) + '=([\\w$]+)\\(`([^`]+)`,(\\[[^\\]]+\\])\\)'));
      if (!category) throw Error('無法辨識補給類別');
      g.potionKinds = (await resolve(category[1]))(category[2], JSON.parse(category[3]));
      g.shopList = await resolve(found.shopList);
      // Count-only helpers are private; verify the inspected native shapes before
      // reproducing their read-only logic. Buying still uses the native planners.
      const thrown = source.match(new RegExp('function ' + escape(found.countThrown) + '\\(e\\)\\{let t=e\\.equip\\[([\\w$]+)\\.weapon\\];return!t\\|\\|!([\\w$]+)\\(([\\w$]+)\\(t\\[0\\]\\)\\)\\?0:'));
      if (!thrown || !source.includes('?.itemKind;return t===16||t===139}')) throw Error('無法辨識彈藥計數');
      const slots = await resolve(thrown[1]), isThrown = await resolve(thrown[2]), item = await resolve(thrown[3]);
      g.countArrow = (inv, predicate) => [inv.equip[slots.shield], ...inv.bag].reduce((total, stack, index) => total + (stack && [16,139].includes(item(stack[0])?.itemKind) && (index === 0 || !predicate || predicate(stack[0])) ? (stack.length === 2 ? stack[1] : 1) : 0), 0);
      g.countThrown = inv => { const held = inv.equip[slots.weapon]; return !held || !isThrown(item(held[0])) ? 0 : [held, ...inv.bag].reduce((n, stack) => n + (stack && stack[0] === held[0] ? (stack.length === 2 ? stack[1] : 1) : 0), 0); };
      g.missing = ["net","targetEntity","monsterKinds","tracked","state","store","invView","fusePick","rng","stackName","fuse","fuseExclude","keepList","fuseCandidates","quickPotion","potionKinds","countHp","countMp","shopList","shopItems","buyLimit","quickArrow","countArrow","countThrown","quickThrown","unitOf","joinRoom","partyAct","lines","roomLine","toggleAuto","towns","talkNpc","currentTown","npcSheet","npcFunctions","npcList","selfPos","world","item","itemTags","sound","music","shakeGet","shakeSet","graphicsStore","effectsStore","itemCat","itemSub","sellCheck","potionAtGet","potionPriority","potionAtSet","potionPrioritySet","potionChoices","upkeepGet","upkeepSet","feature","skillName","skillIcon","skillAlly","skillHeal","skillSupport","wbStore","wbBoss","combatDef","weaponKindOf","weaponKinds","huntMaps","mapMonsters","powerSave","canDismantle","dismantleOk","chatEmoji","chatPhrases","chatEmotes","itemSheet","itemCard","reactDom","reactJsx","expProgress"].filter(key => g[key] === undefined);
    } catch (e) {
      window.__rajaPetModuleBridgeError = String(e?.message || e);
    }
  };
})();
