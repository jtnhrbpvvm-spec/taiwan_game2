"use strict";
(() => {
  const api = window.petSettingsApi;
  if (!api) return;
  const bar = document.createElement("div");
  bar.id = "pet-settings-switcher";
  bar.style.cssText = "padding:10px 12px;margin:0 0 12px;border:1px solid #5a4a30;border-radius:10px;background:#17130e;font-size:13px";
  const label = document.createElement("label");
  label.textContent = "正在設定：";
  label.dataset.helpText = "先儲存再切換；未儲存的內容不會帶到另一隻桌寵。請先從選單選擇要設定的角色，再調整下方功能。";
  const select = document.createElement("select");
  select.id = "settings-pet"; select.setAttribute("aria-label", "切換要設定的桌寵");
  select.style.cssText = "max-width:100%;padding:4px;color:#fff;background:#0d0b08;border:1px solid #5a4a30;border-radius:6px";
  label.append(select);
  const note = document.createElement("div");
  note.style.cssText = "font-size:12px;color:#98a2b6;margin-top:4px";
  note.textContent = "";
  bar.append(label, note); document.body.prepend(bar);
  let loading = document.body.dataset.petSettingsReady!=="true", changing = false, context;
  function fill(c) {
    if (!c || c.error) { note.textContent = c?.error || "無法讀取桌寵名單"; return; }
    context = c;
    const key = JSON.stringify(c.pets.map(p => [p.accountId, p.character, p.label, p.status, p.paused, p.trainMode]));
    if (select.dataset.key !== key) {
      select.dataset.key = key;
      select.replaceChildren(...c.pets.map(p => new Option(`${p.character || p.label}・${p.status === "ingame" ? p.paused ? "停止練功" : p.trainMode === "life" ? "生活技能" : "遊戲中" : "尚未進入遊戲"}`, JSON.stringify(p.accountId))));
    }
    if (!c.available) {
      if (![...select.options].some(o => o.value === JSON.stringify(c.targetId))) select.append(new Option("原選桌寵已關閉，請另選", JSON.stringify(c.targetId)));
      loading = true; note.textContent = "原選桌寵已關閉，請選擇另一隻。";
    }
    select.value = JSON.stringify(c.targetId);
  }
  for (const type of ["click", "input", "change"]) document.addEventListener(type, e => {
    if (loading && !bar.contains(e.target) && !e.target.closest?.("#training-tabs") && !e.target.closest?.(".feature-help-button,.feature-help-dialog") && e.target.closest?.("button,input,select,textarea")) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("petsettings:loaded", () => { loading = false; if (context?.available !== false) note.textContent = ""; });
  select.addEventListener("change", async () => {
    if (changing) return;
    changing = true; loading = true; document.body.dataset.petSettingsReady="false"; select.disabled = true;
    note.textContent = "切換中，正在讀取這隻桌寵的設定…";
    try {
      const next = await api.select(JSON.parse(select.value));
      fill(next);
      if (!next?.error) window.dispatchEvent(new CustomEvent("petsettings:change", { detail: next }));
    } catch { note.textContent = "切換失敗，請重新選擇。"; }
    finally { changing = false; select.disabled = false; }
  });
  api.context().then(fill).catch(() => { note.textContent = "讀不到桌寵名單，稍後重試。"; });
  const timer = setInterval(async () => { if (!changing) { try { fill(await api.context()); } catch {} } }, 2000);
  window.addEventListener("unload", () => clearInterval(timer), { once: true });
})();
