"use strict";
// 遊戲圖示格子（物品欄、倉庫共用）：格子 HTML 是遊戲自己的背包元件畫的，樣式用遊戲的 CSS，放在 shadow DOM 裡不影響這頁其他東西。
// 遊戲沒連上或這一版讀不到時，格子顯示道具名稱。
(() => {
  const api = window.invApi;
  const html = new Map();   // 內容 → 遊戲畫好的格子
  const failed = new Map(); // 內容 → 什麼時候試過（30 秒後再試）
  const cards = new Map();  // 桌寵|位置|內容 → 卡片
  const gameSheet = new CSSStyleSheet();
  let styled = false, styling = false, styleAt = 0;
  const redraw = new Set(); // 樣式讀好後每個格子區都要重畫
  async function loadStyle(id) {
    if (styled || styling || !api.style || Date.now() - styleAt < 10000) return;
    styling = true; styleAt = Date.now();
    try {
      const r = await api.style(id);
      if (!r?.css) return;
      // 字型、@property 要放在整頁才有效（不會改到這頁的外觀），其他規則只給格子用
      const tmp = new CSSStyleSheet();
      tmp.replaceSync(r.css);
      const top = [...tmp.cssRules].filter((x) => x instanceof CSSFontFaceRule || (window.CSSPropertyRule && x instanceof CSSPropertyRule)).map((x) => x.cssText);
      const doc = new CSSStyleSheet();
      doc.replaceSync(top.join("\n"));
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, doc];
      gameSheet.replaceSync(r.css.replace(/:root/g, ":host"));
      styled = true;
      for (const fn of redraw) fn();
    } catch {} finally { styling = false; }
  }
  const baseSheet = new CSSStyleSheet();
  baseSheet.replaceSync(`
    :host { display: block; color: var(--text, #eef1f7); font-family: var(--font-sans, "Microsoft JhengHei", sans-serif); line-height: 1.5; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 4px; }
    .grid.col { grid-template-columns: 56px; }
    .cell { position: relative; min-width: 0; aspect-ratio: 1; cursor: pointer; }
    .cell > button, .cell > .plain { width: 100%; height: 100%; }
    .cell.empty, .cell.empty > button { cursor: default; }
    .cell img { opacity: 1 !important; }
    .cell [data-icon-loading] { animation: none !important; background: none !important; }
    .cell:not(.empty):hover::before { content: ""; position: absolute; inset: 0; z-index: 2; pointer-events: none; border-radius: 3px; background: #ffffff14; }
    .plain { box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 2px; overflow: hidden; border-radius: 3px; background: #0e0d10; box-shadow: inset 0 0 0 1px #3a342b; color: #c9c2b2; font-size: 10px; line-height: 1.15; text-align: center; word-break: break-all; }
    .plain b { position: absolute; right: 3px; bottom: 1px; font-size: 10px; color: #fff; text-shadow: 0 1px 2px #000; }
    .cell.sel::after { content: "✓"; position: absolute; inset: 0; z-index: 3; pointer-events: none; display: flex; align-items: flex-start; justify-content: flex-end; padding: 2px; box-sizing: border-box; border-radius: 3px; background: rgb(242 187 79 / .22); box-shadow: inset 0 0 0 2px #f2bb4f; color: #f2bb4f; font: 900 12px/1 sans-serif; text-shadow: 0 0 2px #000, 0 0 2px #000; }
    .cell.focus { outline: 2px solid #fff; outline-offset: -1px; border-radius: 3px; }
    .cell.dim { opacity: .38; }
    .mark { position: absolute; left: 1px; top: 1px; z-index: 2; pointer-events: none; padding: 0 3px; font-size: 10px; line-height: 14px; font-weight: 700; color: #fff; background: #b3372bd9; border-radius: 3px; }
    .tip { width: 300px; }
    .tip img { opacity: 1 !important; }
    .box { padding: 8px 10px; border-radius: 4px; background: #17161a; border: 1px solid #6b5d49; box-shadow: 0 10px 24px #0000008c; font-size: 12.5px; white-space: pre-wrap; }
  `);
  function shadow(el) {
    if (!el.shadowRoot) el.attachShadow({ mode: "open" }).adoptedStyleSheets = [gameSheet, baseSheet];
    return el.shadowRoot;
  }

  // ── 滑鼠提示（跟遊戲一樣的裝備卡片） ──
  const tip = document.createElement("div");
  tip.id = "item-tip";
  tip.style.cssText = "position:fixed;z-index:70;pointer-events:none;display:none;overflow:hidden;padding:2px";
  document.addEventListener("DOMContentLoaded", () => document.body.append(tip));
  let hover = 0;
  function place(rect) {
    const w = 304, right = rect.right + 8 + w <= innerWidth ? rect.right + 8 : Math.max(8, rect.left - 8 - w);
    tip.style.left = `${right}px`;
    tip.style.maxHeight = `${innerHeight - 16}px`;
    tip.style.display = "block";
    const h = Math.min(tip.scrollHeight, innerHeight - 16);
    tip.style.top = `${Math.max(8, Math.min(rect.top, innerHeight - h - 8))}px`;
  }
  function hideTip() { hover++; tip.style.display = "none"; }
  async function showTip(row, petId, where, cell) {
    const no = ++hover, root = shadow(tip);
    await new Promise((r) => setTimeout(r, 180));
    if (no !== hover || window.itemTipOff) return;
    const key = `${JSON.stringify(petId)}|${where}|${row.sig}`;
    let card = cards.get(key);
    if (!card && api.hover) {
      const r = await api.hover(petId, row.sig, where).catch(() => null);
      if (r?.html) {
        card = { html: r.html, at: Date.now() };
        if (cards.size > 80) cards.clear();
        cards.set(key, card);
        setTimeout(() => cards.delete(key), 60000); // 換了身上裝備，比較的數字會變
      }
    }
    if (no !== hover || !cell.isConnected || window.itemTipOff) return;
    const box = document.createElement("div");
    box.className = "tip";
    if (card && styled) box.innerHTML = card.html;
    else { const b = document.createElement("div"); b.className = "box"; b.textContent = row.tip || row.name; box.append(b); }
    // 遊戲的卡片不含這頁自己的說明（不能存入的原因…）
    if (row.note) { const b = document.createElement("div"); b.className = "box"; b.textContent = row.note; box.append(b); }
    root.replaceChildren(box);
    place(cell.getBoundingClientRect());
  }
  /** 把遊戲的裝備卡片畫進 el（不是滑鼠提示，固定顯示；選物品視窗用）。fallback＝讀不到卡片時顯示的文字 */
  window.showItemCard = async (el, petId, sig, where, fallback) => {
    const root = shadow(el), no = (el.dataset.cardNo = String(Number(el.dataset.cardNo || 0) + 1));
    await loadStyle(petId);
    const key = `${JSON.stringify(petId)}|${where}|${sig}`;
    let card = cards.get(key);
    if (!card && api.hover) {
      const r = await api.hover(petId, sig, where).catch(() => null);
      if (r?.html) { card = { html: r.html }; cards.set(key, card); setTimeout(() => cards.delete(key), 60000); }
    }
    if (el.dataset.cardNo !== no) return; // 又點了別件
    const box = document.createElement("div");
    box.className = "tip";
    if (card && styled) box.innerHTML = card.html;
    else { const b = document.createElement("div"); b.className = "box"; b.textContent = fallback || ""; box.append(b); }
    root.replaceChildren(box);
  };
  addEventListener("blur", hideTip);
  document.addEventListener("scroll", hideTip, true);

  /**
   * el＝放格子的元素；opts { col 直排, where, onClick(row, 格子), onDouble(row) }。
   * render(petId, rows)：rows 每格 { key, sig 內容（沒有＝空格）, label 空格的字, name, n, tip, note, sel, focus, dim, mark }
   */
  window.createItemGrid = (el, opts = {}) => {
    const root = shadow(el), grid = document.createElement("div");
    grid.className = `grid${opts.col ? " col" : ""}`;
    root.append(grid);
    const cells = [];
    let rows = [], petId = null, asking = false;
    const want = (r) => r.sig || `empty:${r.label || ""}`;
    function paint(cell, r) {
      const id = want(r), got = styled && html.get(id);
      const sig = JSON.stringify([id, !!got, r.name, r.n, r.label]);
      if (cell.dataset.sig !== sig) {
        cell.dataset.sig = sig;
        if (got) { cell.innerHTML = got; const b = cell.querySelector("button"); if (b) { b.tabIndex = -1; b.removeAttribute("data-slot"); } }
        else {
          const p = document.createElement("div");
          p.className = "plain";
          p.textContent = r.sig ? r.name : r.label || "";
          if (r.sig && r.n > 1) { const b = document.createElement("b"); b.textContent = r.n; p.append(b); }
          cell.replaceChildren(p);
        }
      }
      cell.className = `cell${r.sig ? "" : " empty"}${r.sel ? " sel" : ""}${r.focus ? " focus" : ""}${r.dim ? " dim" : ""}`;
      cell.dataset.key = r.key;
      let m = cell.querySelector(":scope > .mark");
      if (r.mark) { if (!m) { m = document.createElement("span"); m.className = "mark"; cell.append(m); } m.textContent = r.mark; } else m?.remove();
      cell.setAttribute("aria-label", r.sig ? r.name : r.label || "空格");
    }
    function draw() {
      while (cells.length < rows.length) { const c = document.createElement("div"); cells.push(c); grid.append(c); }
      while (cells.length > rows.length) cells.pop().remove();
      rows.forEach((r, i) => paint(cells[i], r));
    }
    async function ask() {
      if (asking || !api.slots || !rows.length) return;
      const now = Date.now();
      const miss = [...new Set(rows.map(want))].filter((id) => !html.has(id) && now - (failed.get(id) || 0) > 30000).slice(0, 60);
      if (!miss.length && styled) return;
      asking = true;
      const id = petId;
      try {
        await loadStyle(id);
        if (miss.length) {
          const r = await api.slots(id, miss).catch(() => null);
          for (const k of miss) { if (r?.slots?.[k]) html.set(k, r.slots[k]); else failed.set(k, now); }
          if (html.size > 1500) html.clear();
        }
      } catch {} finally { asking = false; }
      draw();
      if (miss.length && rows.some((r) => !html.has(want(r)) && Date.now() - (failed.get(want(r)) || 0) > 30000)) ask();
    }
    redraw.add(draw);
    const rowOf = (ev) => { const c = ev.target.closest?.(".cell"); return c ? [rows.find((r) => String(r.key) === c.dataset.key), c] : []; };
    grid.addEventListener("click", (ev) => { const [r, c] = rowOf(ev); if (r?.sig) { hideTip(); opts.onClick?.(r, c); } });
    grid.addEventListener("dblclick", (ev) => { const [r] = rowOf(ev); if (r?.sig) opts.onDouble?.(r); });
    let over = null;
    grid.addEventListener("pointerover", (ev) => {
      const [r, c] = rowOf(ev);
      if (c === over) return;
      over = c;
      if (r?.sig) showTip(r, petId, opts.where || "", c); else hideTip();
    });
    grid.addEventListener("pointerleave", () => { over = null; hideTip(); });
    return { render(id, list) { petId = id; rows = list; draw(); ask(); } };
  };
})();
