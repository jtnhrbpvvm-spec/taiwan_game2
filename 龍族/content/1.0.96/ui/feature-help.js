"use strict";
// 僅整理說明文字，不讀寫遊戲設定。原節點暫移到說明視窗，保留即時更新與按鈕事件。
(() => {
  if (window.FeatureHelp) return;
  const page = location.pathname.split("/").pop();
  const groups = new Map();
  const titles = new WeakMap();
  const shortLabels = {
    "rev-wait": "等待祭司復活", "rev-supply": "復活後補給",
    "rev-spot": "返回倒下位置", "rev-rest": "頻繁倒下時休息",
    roomBest: "優先人數最多的公開房", bossFirst: "優先打首領", spot: "返回倒下位置",
    "fu-star": "使用 ★／強化／追蹤材料", "rr-star": "允許洗掉 ★ 詞綴",
    chain: "自製中間材料", buy: "自動購買材料與工具",
    useUp: "用盡現有原料", fuse: "製作後自動合成",
    '[name="mode"][value="best"]': "自動選擇最高等級配方",
  };
  const introductions = {
    "強化": "選擇一件裝備，設定目標強化值、最多嘗試次數、守護捲軸及損壞後的處理方式，再按「開始強化」。會自動做到目標、材料不足或次數用完；可按「停止」。背景工作進行中會先等待，等待時也能取消。",
    "提升稀有度": "選擇裝備與目標稀有度後按「開始提升稀有度」，自動重複到達標、材料不足或次數用完。預設依自動合成規則挑材料，每次消耗 4 件同稀有度的合格裝備；失敗仍會消耗材料。",
    "洗鍊／重擲品質": "先選要處理的詞綴。洗鍊會將該條換成部位詞綴池內的隨機詞綴；重擲品質只在擲出更高品質時更新。可選指定詞綴種類及最多次數，自動洗到指定種類即停止，不要求數值；不指定則洗一次，重擲品質仍按一次做一次。機率依部位權重並排除已有詞綴計算，消耗畫面所列的金幣或材料。",
    "升階": "選擇裝備、目標階級（最高 G10）、最多次數與守護捲軸，再按「開始升階」。自動重試直到達標、材料不足或次數用完；失敗可能掉階，隨時可按停止。",
    "掛機自動合成": "勾選要合成的檔次並設定件數，變更會自動記住。需要優先提升指定裝備時，先點選那件，再按「掛機時優先升級這件」。",
    "裝備欄": "點選身上的裝備，右側會顯示它的資料與可用操作。背包中的裝備也可以選取；暗掉的格子不是可操作的裝備。",
    "物品欄": "點選一件背包裝備，再使用右側功能。請先確認選中的是正確裝備；進入遊戲後每 10 分鐘自動合併並排序物品欄，強化或交易中會等工作完成再整理；整理不會重設已指定的優先升級物品。",
    "音效音量": "拖動滑桿設定遊戲音效音量。桌寵遊戲視窗維持靜音，這裡只記錄遊戲的音量設定。",
    "音樂音量": "拖動滑桿設定遊戲背景音樂音量。桌寵遊戲視窗維持靜音。",
    "優先紅水": "選擇自動喝藥時優先使用的治療藥水，用完後會切換同類備用藥。",
    "優先藍水": "選擇自動喝藥時優先使用的魔力藥水，用完後會切換同類備用藥。",
    "指定打怪": "先選地圖，再勾選要打的怪物，可選多種。勾選立即套用並依地圖保存，與遊戲「掛機自動化」共用；全部取消表示不指定。",
    "不追怪": "開啟後，跟隨隊友時只攻擊目前打得到的怪物，不另外追過去。",
    "賣出一般晨鐘、回鴉": "開啟後允許自動販售一般晨鐘、回鴉飾品；其他保留條件仍照原設定。",
    "保護首領飾品免賣": "開啟後保留首領飾品，避免被自動販售。",
    "要分解的部位": "勾選允許分解的裝備部位，並搭配稀有度設定。下方會列出目前背包符合條件的裝備；請確認後再儲存或立即分解。",
    "新增帳號": "輸入遊戲帳號、密碼及選填顯示名稱後儲存，再從帳號清單開啟桌寵。登入的人機驗證由你自己完成。",
    "技能等級": "先選擇要練的生活技能，查看目前等級及可用配方，再到練習設定選擇目標與數量。",
    "目前狀態": "這裡顯示功能當下的執行狀態與結果。錯誤或等待訊息會直接保留在主畫面。",
    "分解紀錄": "查看自動分解與手動分解的執行結果。",
    "紀錄": "查看這隻桌寵的裝備操作結果、嘗試次數與停止原因。",
    "最近做了什麼": "查看這隻桌寵最近執行的自動工作及錯誤訊息。",
  };
  const getTitle = anchor => {
    if (titles.has(anchor)) return titles.get(anchor);
    const clone = anchor.cloneNode(true);
    clone.querySelectorAll("small,.hint,.feature-help-button,input,select").forEach(n => n.remove());
    return clone.textContent.trim().replace(/\s+/g, " ");
  };
  function register(anchor, source, text) {
    if (!anchor) return;
    let group = groups.get(anchor);
    if (!group) {
      const title = getTitle(anchor);
      if (!title) return;
      group = { anchor, title, sources: [], texts: [] };
      groups.set(anchor, group);
    }
    if (source && !group.sources.includes(source)) {
      source.classList.add("feature-help-source"); group.sources.push(source);
    }
    if (text && !group.texts.includes(text)) group.texts.push(text);
    return group;
  }
  function owner(source) {
    if (source.dataset.helpTarget) return document.querySelector(source.dataset.helpTarget);
    const heading = source.closest("h1,h2,h3"); if (heading) return heading;
    const row = source.closest(".item,.row");
    const name = row?.querySelector(".name"); if (name?.textContent.trim()) return name;
    const scope = source.closest("section") || document.body;
    const headings = [...scope.querySelectorAll("h1,h2,h3")].filter(h => h.textContent.trim());
    return headings.filter(h => h.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
      || headings[0] || document.querySelector("h1,h2");
  }
  // 只縮短標籤的文字節點，保留 checkbox 本身及既有事件。
  for (const [id, title] of Object.entries(shortLabels)) {
    const input = id.startsWith("[") ? document.querySelector("input" + id) : document.getElementById(id);
    const label = input?.closest("label");
    if (!label) continue;
    const original = label.textContent.trim();
    for (const n of [...label.childNodes]) if (n.nodeType === Node.TEXT_NODE) n.remove();
    label.append(document.createTextNode(" " + title)); titles.set(label, title);
    register(label.closest("h2,h3") || label, null, original);
  }
  // 明確選取說明節點；狀態、錯誤、數量、紀錄與設定控制項不會被隱藏。
  const ids = page === "forge.html" ? ["en-info", "fu-info", "rr-info", "up-info", "en-repair-hint"]
    : page === "idle.html" ? ["allySupportHint", "followHint", "pickupMaskHint"]
    : page === "auto.html" ? ["mob-info"]
    : page === "team.html" ? ["roomHint"]
    : page === "life.html" ? ["gatherNote"]
    : page === "dismantle.html" ? ["tier-hint", "seal-hint"] : [];
  const sources = [...document.querySelectorAll(".hint:not([id]),h1 small:not([id]),h2 small:not([id]),h3 small:not([id]),#detail > .muted:not([id])"), ...ids.map(id => document.getElementById(id)).filter(Boolean)];
  for (const source of sources) {
    if ((!source.textContent.trim() && !source.id) || source.querySelector("input,select,textarea")) continue;
    // 含編號的 small 是數量，帶 id 的上層容器可能是即時狀態；不從中抽走資料。
    if (source.querySelector("[id]:not(button):not(#fp-info)")) continue;
    register(owner(source), source);
  }
  for (const anchor of document.querySelectorAll("h2:not([id]),h3:not([id]),.item > .name,.subrow > .name")) {
    const original = getTitle(anchor), short = original.replace(/（全自動）|（按一次做一次）|（背包「合成」）|（遊戲原生）/g, "").trim();
    if (short !== original) {
      for (const n of anchor.childNodes) if (n.nodeType === Node.TEXT_NODE) n.textContent = n.textContent.replace(/（全自動）|（按一次做一次）|（背包「合成」）|（遊戲原生）/g, "");
      titles.set(anchor, short);
      if (groups.has(anchor)) groups.get(anchor).title = short;
    }
    const intro = introductions[short];
    if (intro) register(anchor, null, intro);
  }
  for (const anchor of document.querySelectorAll("[data-help-text]")) register(anchor, null, anchor.dataset.helpText);
  const difficulty = document.getElementById("difficulty-info")?.closest("details");
  if (difficulty) {
    const tier = document.querySelector('label[for="tier"]') || document.getElementById("tier")?.closest("label");
    if (tier) register(tier, difficulty, "選擇私人房難度後再套用；下表列出各難度的怪物與收益差異。");
  }
  const dialog = document.createElement("dialog");
  dialog.className = "feature-help-dialog"; dialog.setAttribute("aria-labelledby", "feature-help-title");
  const head = document.createElement("div"); head.className = "feature-help-head";
  const title = document.createElement("h2"); title.id = "feature-help-title"; title.className = "feature-help-title";
  const close = document.createElement("button"); close.type = "button"; close.className = "feature-help-close";
  close.textContent = "關閉"; close.autofocus = true;
  const content = document.createElement("div"); content.className = "feature-help-content";
  head.append(title, close); dialog.append(head, content); document.body.append(dialog);
  let moved = [], opener = null;
  function restore() {
    for (const { source, marker } of moved) {
      if (marker.parentNode) marker.replaceWith(source); else source.remove();
    }
    moved = []; content.replaceChildren();
  }
  function open(group, button) {
    if (dialog.open) dismiss();
    restore(); opener = button; title.textContent = group.title;
    for (const text of group.texts) { const p = document.createElement("p"); p.textContent = text; content.append(p); }
    for (const source of group.sources) {
      if (!source.isConnected || source.hidden) continue;
      const marker = document.createComment("feature help source"); source.before(marker);
      moved.push({ source, marker }); content.append(source);
    }
    dialog.showModal(); content.scrollTop = 0;
  }
  function dismiss() {
    if (dialog.open) dialog.close();
    restore(); if (opener?.isConnected) opener.focus();
  }
  close.addEventListener("click", dismiss);
  dialog.addEventListener("cancel", e => { e.preventDefault(); dismiss(); });
  dialog.addEventListener("click", e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return; // 忽略快速切換說明時，前一次延後派送的 close 事件。
    restore(); if (opener?.isConnected) opener.focus();
  });
  window.addEventListener("petsettings:change", dismiss);
  for (const group of groups.values()) {
    const button = document.createElement("button"); button.type = "button"; button.className = "feature-help-button";
    button.textContent = "?"; button.setAttribute("aria-label", "查看「" + group.title + "」使用說明");
    button.setAttribute("aria-haspopup", "dialog"); button.title = "使用說明";
    button.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); open(group, button); });
    if (group.anchor.matches("label") && getComputedStyle(group.anchor).display === "block") {
      const row = document.createElement("div"); row.className = "feature-help-label-row";
      group.anchor.before(row); row.append(group.anchor, button);
    } else if (group.anchor.matches("h1[id],h2[id],h3[id]")) {
      // 有 id 的標題可能被既有程式改 textContent；按鈕放在旁邊避免被清掉。
      const row = document.createElement("div"); row.className = "feature-help-heading";
      group.anchor.before(row); row.append(group.anchor, button);
    } else if (group.anchor.matches("label")) group.anchor.after(button);
    else group.anchor.append(button);
  }
  window.FeatureHelp = Object.freeze({ close: dismiss, count: groups.size });
})();
