"use strict";
// 裝備強化視窗（使用者 2026-12-06）：身上的裝備，強化、提升稀有度全自動；洗鍊、重擲品質、升階按一次做一次。
// 資料從桌寵的遊戲視窗來（game-hook.js 的 __rajaPetForge：遊戲自己算的成功率、材料），按鈕送跟遊戲裝備頁一樣的封包。
const $ = (id) => document.getElementById(id);
const api = window.forgeApi;
const RAR = ["普通", "稀有", "高級", "史詩"];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const money = (n) => (n >= 1e4 ? `${Math.floor(n / 1e4).toLocaleString()} 萬` : Number(n || 0).toLocaleString());
let info = null, pick = null, filledFor = "";

const gearAt = (slot) => (info?.gear || []).find((g) => g.slot === slot) || null;
// 跟遊戲卡片一樣顯示實際數值，後面附可洗區間與品質；舊資料（沒有 text）退回只顯示品質
const affText = (a) => `${a.greater ? "★ " : ""}${a.text
  ? `${a.text}${a.fixed ? "（固定）" : a.range ? `（${a.range}・品質 ${a.q}%）` : `（品質 ${a.q}%）`}`
  : `${a.name} ${a.fixed ? "（固定）" : `品質 ${a.q}%`}`}`;

function renderGear() {
  const gear = info?.gear || [];
  if (pick === null || !gearAt(pick)) pick = gear[0]?.slot ?? null;
  // 資料沒變就不重畫（每 1.5 秒刷新，重畫會讓按到一半的點擊失效）
  const key = JSON.stringify([pick, gear.map((g) => [g.slot, g.name, g.enhance, g.grade, g.rarity, g.damaged, g.locked, g.rerolls, g.affixes])]);
  if ($("gear").dataset.key === key && gear.length) return renderHave();
  $("gear").dataset.key = key;
  $("gear").replaceChildren(...gear.map((g) => el("div", { className: `card${g.slot === pick ? " on" : ""}`, onclick: () => { pick = g.slot; filledFor = ""; render(); } },
    el("div", { className: `t r${g.rarity}`, textContent: `${g.enhance ? `+${g.enhance} ` : ""}${g.name}` }),
    el("div", { className: "s", textContent: `${g.part || "裝備"}・${RAR[g.rarity]}・G${g.grade}${g.damaged ? "・損壞" : ""}${g.locked ? "・鎖定" : ""}${g.rerolls ? `・洗過 ${g.rerolls} 次` : ""}` }),
    ...g.affixes.map((a) => el("div", { className: `aff${a.greater ? " star" : ""}`, textContent: affText(a) })))));
  if (!gear.length) $("gear").textContent = info?.ok === false ? "還沒連上遊戲（角色進遊戲後才會列出）" : "身上沒有可以點的裝備";
  renderHave();
}
function renderHave() {
  const h = info?.have;
  $("have").textContent = h ? `金幣 ${money(info.gold)}・藍色印記（武器）${h.sealWeapon}・紅色印記（其他）${h.sealOther}・守護捲軸 ${h.guard}・纏絲瑪瑙 ${h.agate}・封印之石的破片 ${h.stone}` : "";
}

function renderPanel() {
  const g = pick === null ? null : gearAt(pick);
  $("panel").hidden = !g;
  if (!g) return;
  $("p-title").textContent = `${g.part ? `${g.part}：` : ""}${g.enhance ? `+${g.enhance} ` : ""}${g.name}（${RAR[g.rarity]}・G${g.grade}）`;
  $("p-title").className = `r${g.rarity}`;
  const busy = !!info?.job;
  // 換了一件才重填預設值，免得蓋掉正在改的
  const key = `${g.slot}:${g.no}`;
  if (filledFor !== key) {
    filledFor = key;
    $("en-target").value = Math.min(20, g.enhance + 1);
    $("fu-target").value = String(Math.min(3, Math.max(1, g.rarity + 1)));
    delete $("rr-line").dataset.key;
  }
  const lineKey = JSON.stringify(g.affixes);
  if ($("rr-line").dataset.key !== lineKey) { // 詞綴變了才重建（下拉選單開著時重建會被關掉）
    const keep = $("rr-line").dataset.key ? $("rr-line").value : "0";
    $("rr-line").dataset.key = lineKey;
    $("rr-line").replaceChildren(...g.affixes.map((a) => new Option(`第 ${a.line + 1} 條：${affText(a)}`, String(a.line))));
    $("rr-line").value = keep;
  }
  // 強化
  const e = g.enhance_;
  if (g.damaged) $("en-info").innerHTML = `<span class="bad">這件損壞了，要先修理。</span>`;
  else if (!e) $("en-info").textContent = "這一版遊戲找不到強化的檢查函式，送出後由伺服器判斷。";
  else if (e.error && !e.next) $("en-info").textContent = e.error;
  else $("en-info").textContent = `下一次 +${g.enhance} → +${e.next}：成功率 ${e.rate}%・${e.seal === 10059 ? "藍色" : "紅色"}印記 ${e.cost}（有 ${e.have}）${e.fee ? `・手續費 ${money(e.fee)}` : ""}${e.risky ? `・失敗 ${e.dropChance}% 掉級` : "・失敗不掉級"}${e.breakChance ? `・失敗 ${e.breakChance}% 損壞` : ""}${e.ok ? "" : `（${e.error || "現在不能強化"}）`}`;
  // 提升稀有度
  const f = g.fuse_;
  $("fu-go").disabled = busy || !f;
  $("fu-info").textContent = !f ? "已經是最高（史詩），不能再提升。" : `下一次 ${RAR[g.rarity]} → ${RAR[g.rarity + 1]}：成功率 ${f.rate}%・每次用 ${f.need} 件${RAR[g.rarity]}材料（照自動合成規則可用 ${f.plain} 件，連 ★、強化過的算進去 ${f.have} 件）・失敗只吃材料，主件保留。`;
  // 洗鍊、重擲品質
  const a = g.affixes[Number($("rr-line").value) || 0];
  const r = g.reroll_ || {};
  $("rr-info").textContent = a ? `洗鍊：把「${a.name}」換成這個部位隨機的一條（破片 ${r.stones} 顆、${money(r.gold)} 金幣；同一件每洗一次多 1 顆，最多 5 顆）。重擲品質：${a.fixed ? "這條是固定數值，不能擲。" : a.q >= 100 ? "品質已經 100%。" : `在${a.range ? `「${a.range}」` : "可洗區間"}裡重擲「${a.name}」的數值${a.text ? `（現在 ${a.text}）` : ""}，品質比 ${a.q}% 高才會變（${money(500000 + a.q * 10000)} 金幣）。`}` : "這件沒有詞綴。";
  $("rr-go").disabled = busy || !a || (a.greater && !$("rr-star").checked);
  $("qt-go").disabled = busy || !a || a.fixed || a.q >= 100;
  // 升階
  const u = g.upgrade_;
  $("up-info").textContent = !u ? "這一版遊戲找不到升階的檢查函式，送出後由伺服器判斷。" : u.error && !u.nextGrade ? u.error : `G${g.grade} → G${u.nextGrade}：成功率 ${u.rate}%・纏絲瑪瑙 ${u.cost}（有 ${u.have}）・${u.dropChance > 0 ? `失敗 ${u.dropChance}% 掉一階` : "失敗不掉階"}${u.ok ? "" : `（${u.error || "現在不能升階"}）`}`;
  $("up-guard").disabled = !(u && u.guardOk);
  $("en-go").disabled = busy || g.damaged;
  $("up-go").disabled = busy || !u || !u.ok;
}

function render() {
  renderGear();
  renderPanel();
  const job = info?.job;
  $("stop").disabled = !job;
  if (job) $("msg").textContent = `${job.auto ? "自動合成中：" : ""}正在${job.label}「${job.name}」…（第 ${job.tries + 1} 次）`;
  $("log").textContent = (info?.log || []).length ? info.log.slice().reverse().join("\n") : "還沒有紀錄";
  $("status").textContent = info?.name ? `角色：${info.name}` : info?.status === "ingame" ? "" : "桌寵還沒連上遊戲";
}

async function refresh() {
  const s = await api.get();
  if (!s || s.stale) return;
  document.body.dataset.petSettingsReady = "true"; window.dispatchEvent(new Event("petsettings:loaded"));
  info = s;
  render();
}

async function go(job, ask) {
  if (pick === null) return;
  if (ask && !confirm(ask)) return;
  $("msg").textContent = "送出中…";
  const p = api.run({ slot: pick, ...job });
  setTimeout(refresh, 600); // 全自動的會跑很久，先刷新顯示進度
  const r = await p;
  if (r?.stale) return;
  $("msg").textContent = r?.error ? `沒有完成：${r.error}` : r?.done || "完成";
  if (r?.info) { info = r.info; render(); }
}

$("en-go").addEventListener("click", () => {
  const g = gearAt(pick), target = Number($("en-target").value) || 0;
  if (!g || target <= g.enhance) { $("msg").textContent = "目標要比現在的強化值高"; return; }
  go({ action: "enhance", target, max: Number($("en-max").value) || 50, guard: $("en-guard").checked, repair: document.querySelector('input[name="en-repair"]:checked').value },
    `把「${g.name}」從 +${g.enhance} 強化到 +${target}？\n+5 以上失敗可能掉級，+8 以上失敗可能損壞（會照設定付金幣修）。會用掉印記和金幣。`);
});
$("fu-go").addEventListener("click", () => {
  const g = gearAt(pick), target = Number($("fu-target").value) || 3;
  if (!g || target <= g.rarity) { $("msg").textContent = "目標要比現在的稀有度高"; return; }
  go({ action: "fuse", target, max: Number($("fu-max").value) || 30, useStar: $("fu-star").checked },
    `把「${g.name}」提升到${RAR[target]}？\n每次用掉 4 件同稀有度的裝備當材料，失敗只吃材料。`);
});
$("rr-go").addEventListener("click", () => {
  const g = gearAt(pick), a = g && g.affixes[Number($("rr-line").value) || 0];
  if (!a) return;
  go({ action: "reroll", line: a.line, allowStar: $("rr-star").checked }, a.greater ? `確定洗掉 ★「${a.name}」？洗掉就沒了。` : "");
});
$("qt-go").addEventListener("click", () => {
  const g = gearAt(pick), a = g && g.affixes[Number($("rr-line").value) || 0];
  if (a) go({ action: "quality", line: a.line });
});
$("up-go").addEventListener("click", () => go({ action: "upgrade", guard: $("up-guard").checked }));
$("rr-line").addEventListener("change", renderPanel);
$("rr-star").addEventListener("change", renderPanel);
$("stop").addEventListener("click", async () => { await api.stop(); $("msg").textContent = "做完這一次就停"; });
window.addEventListener("petsettings:change", () => { info = null; pick = null; filledFor = ""; $("msg").textContent = ""; refresh(); });
refresh();
setInterval(refresh, 1500);
