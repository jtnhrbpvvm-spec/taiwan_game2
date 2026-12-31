"use strict";
// 掛機設置：照遊戲「設置」頁。每個選項一按就呼叫遊戲自己的設定函式（遊戲會自己存、在線上就送給伺服器），
// 桌寵也會把這些設定記一份，下次啟動遊戲前寫回去（見 game-preload.js）。
const $ = (id) => document.getElementById(id);
const api = window.idleApi;
let snap;
let shareState;
let skillsKey = "";
let busy = false;
let viewEpoch = 0;
function loaded() { document.body.dataset.petSettingsReady="true"; window.dispatchEvent(new Event("petsettings:loaded")); }

const GRAPHICS = [["auto", "推薦"], ["performance", "效能優先"], ["quality", "畫面優先"]];
const EFFECTS = [["auto", "推薦"], ["high", "高"], ["mid", "中"], ["low", "低"]];
// 另外可以自己填 0～90（遊戲 v1.3.5446 起）
const POTION_AT = [[0, "關"], [30, "30%"], [40, "40%"], [50, "50%"], [60, "60%"]];
const PICKUP = [[0, "全部"], [1, "稀有以上"], [2, "高級以上"]];
const ALLY_SUPPORT = [["self", "自己"], ["party", "隊伍"], ["nearby", "附近本國"]];
const RARITY = [[1, "普通"], [2, "稀有"], [4, "高級"]];
// 新版遊戲（跟遊戲「自動拾取」「背包快滿時自動賣出」一樣）：位元見 game-hook pickupMaskOf；sellExtra 的位元左移 8 跟 sellRarity 分開
const PICK_KINDS = [[1, "普通"], [2, "稀有"], [4, "高級"], [8, "傳說"], [16, "史詩"], [128, "獨特"]];
const PICK_EXTRA = [[32, "另外撿 ★ 裝"], [64, "另外撿首領飾品"]];
const SELL_EXTRA_COLORS = [[256, "傳說（含獨特）"], [512, "史詩"]]; // 遊戲把獨特歸在橙色（傳說）
const SELL_MORE = [[8, "含一般飾品"], [16, "含披風、翅膀"], [1024, "含珍品裝備"]];
// 遊戲 v1.3.5446 起：珍品拆成 ★、滿值、獨特三項，獨特不再跟著傳說；拾取多「滿值」
const PICK_EXTRA_NEW = [[32, "★"], [256, "滿值"], [64, "首領飾品"]];
const SELL_COLORS_NEW = [[256, "傳說"], [512, "史詩"]];
const SELL_MORE_NEW = [[2048, "★ 也賣"], [4096, "滿值也賣"], [8192, "獨特也賣"], [8, "含一般飾品"], [16, "含披風、翅膀"]];
const GEAR_MODE = [[0, "賣店"], [1, "分解"]];
/** 多選按鈕列：choices [[位元, 文字]]，mask 目前的值，onToggle(位元) */
function bits(el, choices, mask, onToggle) {
  const key = choices.map((c) => c[1]).join("|");
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.replaceChildren(...choices.map(() => Object.assign(document.createElement("button"), { type: "button" })));
  }
  [...el.children].forEach((b, i) => {
    const on = (mask & choices[i][0]) !== 0;
    b.setAttribute("aria-pressed", String(on));
    b.textContent = `${on ? "✓ " : ""}${choices[i][1]}`;
    b.onclick = () => onToggle(choices[i][0]);
  });
}
const RULE_OFF = 4;
const RULES = [[4, "關閉"], [0, "一直用"], [1, "只打菁英首領"], [2, "HP 低於 50%"], [3, "2 隻以上或菁英"]];
const RULE_NO_SUPPORT = [5, "無需補助才放"]; // 遊戲 beta-v1.2.2483 起，只給攻擊魔法
const HEAL_RULES = [[6, "我方低於 80%"], [7, "有人受傷就放"], [8, "有魔力就放"]]; // 補血類魔法才有
const CAST_STYLES = [[0, "均衡"], [1, "補助優先"], [2, "戰鬥優先"]];
const FOLLOW_RANGES = [[4, "4 格"], [6, "6 格"], [8, "8 格"]];
let setsKey = "";

let nativeTargetSnapshot,nativeTargetKey="";
function nativeTargetEditor(s){
  const n=s.nativeTargets;nativeTargetSnapshot=n;
  $("nativeTargetsRow").hidden=!n?.available;
  if(!n?.available)return;
  const map=$("nativeTargetMap"),maps=n.maps||[],previous=map.value;
  const listKey=JSON.stringify(maps.map(m=>[m.id,m.name]));
  if(map.dataset.key!==listKey){map.dataset.key=listKey;map.replaceChildren(...maps.map(m=>new Option(m.name,m.id)));if(maps.some(m=>m.id===previous))map.value=previous;else if(maps.some(m=>m.id===n.mapId))map.value=n.mapId;}
  const selected=maps.find(m=>m.id===map.value),chosen=n.byMap?.[map.value]||[];
  const key=JSON.stringify([map.value,selected?.monsters,chosen]);
  if(nativeTargetKey!==key){nativeTargetKey=key;$("nativeTargetList").replaceChildren(...(selected?.monsters||[]).map(m=>{
    const label=document.createElement("label"),input=document.createElement("input");label.style.cssText="display:inline-flex;gap:4px;margin:6px 12px 6px 0";input.type="checkbox";input.value=String(m.no);input.checked=chosen.includes(m.no);
    input.onchange=()=>{const monsters=[...$("nativeTargetList").querySelectorAll("input:checked")].map(i=>Number(i.value));set("targetMonsters",{mapId:map.value,monsters});};
    label.append(input,document.createTextNode((m.boss?"【首領】":"")+m.name+(Number.isFinite(m.levelMax??m.levelMin)?"（Lv."+(m.levelMax??m.levelMin)+"）":"")));return label;
  }));}
}
$("nativeTargetMap").onchange=()=>{nativeTargetKey="";nativeTargetEditor({nativeTargets:nativeTargetSnapshot});};
$("nativeTargetClear").onclick=()=>set("targetMonsters",{mapId:$("nativeTargetMap").value,monsters:[]});

/** 送一個設定給遊戲，拿回最新的狀態重畫。 */
async function set(key, value) {
  busy = true;
  const epoch=viewEpoch;
  try {
    const s = await api.set(key, value);
    if(epoch!==viewEpoch||s?.stale)return null;
    if (s && s.ready) render(s);
    if(key==="targetMonsters"&&s?.error)$("nativeTargetMessage").textContent=s.error;
    if (s?.turnedOff?.length) skillMsg(`已自動關掉：${s.turnedOff.join("、")}`, "warn");
    else if (s?.error && (key === "quickSlot" || key === "rule")) skillMsg(`沒有成功：${s.error}`, "warn");
    return s;
  } finally {
    busy = false;
  }
}

function seg(el, choices, current, onPick) {
  if (el.childElementCount !== choices.length) {
    el.replaceChildren(...choices.map(([v, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.textContent = label;
      b.addEventListener("click", () => onPick(v));
      return b;
    }));
  }
  [...el.children].forEach((b, i) => b.setAttribute("aria-checked", String(choices[i][0] === current)));
}
function sw(el, on, onChange) {
  el.setAttribute("aria-checked", String(!!on));
  el.onclick = () => onChange(el.getAttribute("aria-checked") !== "true");
}
/** 自訂喝藥門檻：0～90，0＝關 */
function customPotion(key, value) {
  const el = $(`${key}Custom`);
  if (document.activeElement !== el) el.value = String(value ?? 0);
  el.onchange = () => { const v = Math.max(0, Math.min(90, Math.round(Number(el.value) || 0))); el.value = String(v); set(key, v); };
}
let noPickupKey = "";
function renderNoPickup(np) {
  $("noPickupRow").hidden = !np;
  if (!np) return;
  const key = JSON.stringify(np);
  if (key === noPickupKey) return;
  noPickupKey = key;
  const add = $("noPickupAdd"), old = add.value;
  add.replaceChildren(...(np.choices.length ? np.choices.map((c) => new Option(`${c.kind}・${c.name}`, String(c.no))) : [new Option("背包裡沒有可以標記的道具", "")]));
  if (np.choices.some((c) => String(c.no) === old)) add.value = old;
  $("noPickupGo").disabled = !np.choices.length;
  $("noPickupList").replaceChildren(...(np.list.length ? np.list.map((c) => {
    const row = document.createElement("span"), b = document.createElement("button");
    b.type = "button"; b.className = "small"; b.textContent = "取消"; b.setAttribute("aria-label", `取消不撿 ${c.name}`);
    b.onclick = () => setNoPickup(c.no, false);
    row.append(c.name, b);
    return row;
  }) : [Object.assign(document.createElement("div"), { className: "hint", textContent: "目前沒有標記不撿的道具" })]));
}
async function setNoPickup(no, on) {
  $("noPickupMsg").textContent = "";
  const r = await set("noPickup", { no, on });
  if (r?.error) $("noPickupMsg").textContent = `沒有成功：${r.error}`;
}
$("noPickupGo").onclick = () => { const no = Number($("noPickupAdd").value); if (no) setNoPickup(no, true); };
function slider(id, value) {
  const el = $(id);
  if (document.activeElement !== el) el.value = value;
  $(`${id}Text`).textContent = `${el.value}%`;
}
function potionSelect(el, kind, list, current) {
  const key = JSON.stringify(list);
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.replaceChildren(new Option("自動選擇", "0"), ...list.map((t) => new Option(`${t.name} · ${t.heal}`, String(t.itemNo))));
  }
  if (document.activeElement !== el) el.value = String(current ?? 0);
}

function render(s) {
  if(!s?.ready||s.stale)return;
  snap = s;
  loaded();
  renderPeers(s);
  const miss = s.missing || [];
  $("status").className = s.connected ? "ok" : "warn";
  $("status").textContent = s.connected
    ? "已連上遊戲：改了馬上生效，遊戲會自己存檔並送給伺服器。"
    : "遊戲還沒連上：改了會先存在遊戲裡，連上時照這份送給伺服器。";
  if (miss.length) $("status").textContent += `（遊戲改版，讀不到：${miss.join("、")}）`;

  if (s.graphics !== undefined) seg($("graphics"), GRAPHICS, s.graphics, (v) => set("graphics", v));
  if (s.effects !== undefined) seg($("effects"), EFFECTS, s.effects, (v) => set("effects", v));
  if (s.sound) {
    sw($("soundOn"), s.sound.on, (v) => set("soundOn", v));
    $("soundVolumeRow").hidden = !s.sound.on;
    slider("soundVolume", s.sound.volume);
  }
  if (s.music) {
    sw($("musicOn"), s.music.on, (v) => set("musicOn", v));
    $("musicVolumeRow").hidden = !s.music.on;
    slider("musicVolume", s.music.volume);
  }
  if (s.shake !== undefined) sw($("shake"), s.shake, (v) => set("shake", v));
  if (s.potionAt !== undefined) seg($("potionAt"), POTION_AT, s.potionAt, (v) => set("potionAt", v));
  customPotion("potionAt", s.potionAt);
  const splitPotion = s.mpPotionAt !== undefined;
  $("mpPotionRow").style.display = splitPotion ? "" : "none";
  $("hpHint").textContent = splitPotion ? "血量低於門檻時喝紅水。" : "血量低於門檻時喝紅水，魔力不足時喝藍水。";
  if (splitPotion) seg($("mpPotionAt"), POTION_AT, s.mpPotionAt, v => set("mpPotionAt", v));
  if (splitPotion) customPotion("mpPotionAt", s.mpPotionAt);
  if (s.potionChoices && s.potionPriority) {
    potionSelect($("hpItem"), "hp", s.potionChoices.hp, s.potionPriority.hp);
    potionSelect($("mpItem"), "mp", s.potionChoices.mp, s.potionPriority.mp);
  }

  renderCombos(s);
  nativeTargetEditor(s);
  const u = s.upkeep;
  if (u) {
    // 遊戲 beta-v1.2.2989 拿掉自動修理：repair 是 null 就藏起那一列
    $("repair").closest(".item").hidden = u.repair === null;
    for (const k of ["hold", "repair", "expLock", "sell"]) if (u[k] !== null) sw($(k), u[k], (v) => set(k, v));
    // 舊版遊戲沒有「附近本國」，只有開（隊伍）／關（自己）
    seg($("allySupport"), u.allySupportNew === false ? ALLY_SUPPORT.slice(0, 2) : ALLY_SUPPORT, u.allySupport, (v) => set("allySupport", v));
    // 新版遊戲的掛機選項：遊戲沒有這個欄位（null）就藏起那一列
    for (const k of ["autoBasic", "bossPriority"]) { $(`${k}Row`).hidden = u[k] === null; if (u[k] !== null) sw($(k), u[k], (v) => set(k, v)); }
    $("spellMeleeRow").hidden = u.spellMelee === null || !u.caster || !u.autoBasic;
    if (u.spellMelee !== null) sw($("spellMelee"), u.spellMelee, (v) => set("spellMelee", v));
    // 撿裝備：新版是多選（pickupMask），舊版三選一
    const multi = u.pickupMask !== null && u.pickupMask !== undefined;
    $("pickupMinRow").hidden = multi;
    $("pickupMaskRow").hidden = !multi;
    if (multi) {
      bits($("pickupMask"), PICK_KINDS, u.pickupMask, (bit) => set("pickupMask", snap.upkeep.pickupMask ^ bit));
      bits($("pickupMaskExtra"), u.lootNew ? PICK_EXTRA_NEW : PICK_EXTRA, u.pickupMask, (bit) => set("pickupMask", snap.upkeep.pickupMask ^ bit));
    } else seg($("pickupMin"), PICKUP, u.pickupMin, (v) => set("pickupMin", v));
    $("skipArrowsRow").hidden = typeof u.skipArrows !== "boolean";
    if (typeof u.skipArrows === "boolean") sw($("skipArrows"), u.skipArrows, (v) => set("skipArrows", v));
    renderNoPickup(s.noPickup);
    $("potionCapRow").hidden = u.potionCap === null;
    if (u.potionCap !== null && document.activeElement !== $("potionCap")) $("potionCap").value = String(u.potionCap);
    // 自動賣出：顏色（普通／稀有／高級＋新版的傳說／史詩）、飾品、披風翅膀、珍品
    const newSell = u.sellExtra !== null && u.sellExtra !== undefined;
    // 遊戲內建「背包快滿時分解」：分解只處理普通、稀有，其他選項先收起來
    const canDismantle = Number.isInteger(u.gearMode), dismantling = canDismantle && u.gearMode === 1;
    $("sellName").textContent = dismantling ? "背包快滿時自動分解" : "背包快滿時自動賣裝";
    $("gearModeRow").hidden = !u.sell || !canDismantle;
    $("gearModeHint").hidden = !u.sell || !dismantling;
    $("sellHint").hidden = dismantling;
    if (canDismantle) seg($("gearMode"), GEAR_MODE, u.gearMode, (v) => {
      if (v === snap.upkeep.gearMode) return;
      if (v === 1 && !confirm("改成自動分解？\n背包快滿時，有勾的普通、稀有裝備會直接拆成材料，拆掉的不能買回。\n每天有件數上限，同帳號的角色共用；到上限後會改成賣店。")) return;
      set("gearMode", v);
    });
    $("sellRarity").hidden = !u.sell;
    bits($("sellRarity"), dismantling ? RARITY.slice(0, 2) : newSell ? [...RARITY, ...(u.lootNew ? SELL_COLORS_NEW : SELL_EXTRA_COLORS)] : RARITY, newSell ? (u.sellRarity & 7) | ((u.sellExtra & 3) << 8) : u.sellRarity,
      (bit) => bit >= 256 ? set("sellExtra", snap.upkeep.sellExtra ^ (bit >> 8)) : set("sellRarity", snap.upkeep.sellRarity ^ bit));
    $("sellMore").hidden = !u.sell || !newSell || dismantling;
    $("sellMoreHint").textContent = u.lootNew
      ? "★、滿值、獨特沒勾就保留。晨鐘、回鴉看上面的開關。鎖定、追蹤詞綴、追蹤的裝備、裝備組、強化、升階與損壞裝備會保留。"
      : "勾選顏色中的 ★、滿值也會賣出。獨特裝另需勾「傳說」；晨鐘、回鴉看上面的開關。鎖定、追蹤詞綴、裝備組、強化、升階與損壞裝備會保留。";
    if (newSell) {
      bits($("sellExtra"), u.lootNew ? SELL_MORE_NEW : SELL_MORE, (u.sellRarity & 24) | ((u.sellExtra & (u.lootNew ? 56 : 4)) << 8),
        (bit) => bit >= 256 ? set("sellExtra", snap.upkeep.sellExtra ^ (bit >> 8)) : set("sellRarity", snap.upkeep.sellRarity ^ bit));
      sw($("sellTrinkets"), u.sellTrinkets, (v) => set("sellTrinkets", v));
      if (u.keepBossRelics !== null) sw($("keepBossRelics"), u.keepBossRelics, (v) => set("keepBossRelics", v));
    }
    // 新版遊戲才有的：施法風格、跟隨隊友、技能組（舊版遊戲整區藏起來）
    for (const el of document.querySelectorAll(".newOpt")) el.hidden = !u.newOptions;
    if (u.newOptions) {
      seg($("castStyle"), CAST_STYLES, u.castStyle, (v) => set("castStyle", v));
      const party = s.party || [];
      const names = u.follow && !party.includes(u.follow) ? [...party, u.follow] : party;
      seg($("follow"), [["", "不跟隨"], ...names.map((n) => [n, n])], u.follow, (v) => set("follow", v));
      $("followHint").textContent = party.length
        ? "自動戰鬥時跟著這位隊友走（開了會關掉「原地自動戰鬥」）。隊友不在房間、倒下、離太遠會暫停，回來後繼續。"
        : "組隊後可以選隊友。自動戰鬥時跟著這位隊友走（開了會關掉「原地自動戰鬥」）。";
      $("followOpts").hidden = !u.follow;
      seg($("followRange"), FOLLOW_RANGES, u.followRange, (v) => set("followRange", v));
      sw($("followStay"), u.followStay, (v) => set("followStay", v));
      renderSkillSets(s);
    }
    renderSkills(s);
  }
}

function renderSkillSets(s) {
  const sets = s.skillSets || [];
  const key = JSON.stringify(sets);
  const box = $("skillSets");
  if (key === setsKey && box.childElementCount) return;
  if (box.contains(document.activeElement)) return; // 正在打名字：先不要重畫
  setsKey = key;
  box.replaceChildren(...Array.from({ length: 6 }, (_, i) => {
    const st = sets[i];
    const row = document.createElement("div");
    row.className = `set${st ? "" : " empty"}`;
    const name = document.createElement("input");
    name.type = "text"; name.maxLength = 24; name.className = "sname"; name.value = st ? st.name : `技能組 ${i + 1}`;
    name.style.cssText = "padding:2px 6px;border-radius:6px;border:1px solid #3a2f20;background:#17130e;color:#e9e4d8;font:inherit;width:110px";
    const skills = document.createElement("span");
    skills.className = "skills";
    skills.textContent = st ? (st.skills.length ? st.skills.join("、") : "（快捷欄是空的）") : "（空）";
    const btn = (text, fn, cls = "small") => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; b.addEventListener("click", fn); return b; };
    const msg = (t, ok) => { $("setMsg").textContent = t; $("setMsg").className = `hint ${ok ? "ok" : "warn"}`; };
    row.append(name, skills);
    if (st) row.append(btn("套用", async (e) => {
      e.target.disabled = true;
      const r = await set("skillSetApply", i);
      if(!r||r.stale)return;
      msg(r?.error ? `套用失敗：${r.error}` : `已套用「${st.name}」`, !r?.error);
      e.target.disabled = false;
    }));
    row.append(btn(st ? "存成目前的" : "把目前的存進來", async () => {
      const r = await set("skillSetSave", { index: i, name: name.value.trim() || `技能組 ${i + 1}` });
      if(!r||r.stale)return;
      msg(r?.error ? `存不進去：${r.error}` : `已儲存「${name.value.trim() || `技能組 ${i + 1}`}」`, !r?.error);
    }));
    if (st) row.append(btn("刪除", () => set("skillSetDelete", i)));
    return row;
  }));
}

function skillMsg(text, cls = "ok") {
  const el = $("skillMsg");
  el.textContent = text;
  el.className = `hint ${cls}`;
}

function overlapNotes(skill,s=snap) {
  if(!s||!skill||!window.RajaSupportOverlap)return [];
  const self={...s.support,...s.caster,name:s.support?.name||s.caster?.character||"",allySupport:s.upkeep?.allySupport,party:s.party||[]};
  const u=s.upkeep||{};
  const full=(q)=>({...q,target:u.allyTargets?.[q.slot]||"",enabled:!s.quickAutoOff||(u.rules?.[q.slot]??RULE_OFF)!==RULE_OFF});
  const quick=(s.quick||[]).map(full);
  const me=full(skill);
  // 選技能視窗裡還沒放進這一格的：當作「開了之後」；已在別格的用那一格的設定看
  if(!quick.some(q=>q.id===skill.id&&q.slot===skill.slot)){me.enabled=false;me.target="";}
  return [...window.RajaSupportOverlap.selfNotes(self,me,quick),
    ...window.RajaSupportOverlap.overlaps(self,me,s.peers||[]).map(window.RajaSupportOverlap.message)];
}
function renderPeers(s) {
  const box=$("peerSupport");box.replaceChildren();
  const title=document.createElement("b");title.textContent="其他桌寵的自動輔助：";box.append(title);
  if(!s.peers?.length){box.append(document.createTextNode("目前沒有其他開啟的桌寵。"));return;}
  for(const p of s.peers){const row=document.createElement("div"),name=p.name||p.character||p.label;
    const mode=p.paused?"（停止練功）":p.trainMode==="life"?"（生活技能）":"";
    const skills=(p.skills||[]).filter(q=>q.enabled).map(q=>q.name+(q.target?"→"+q.target:""));
    row.textContent=name+mode+"："+(!p.ready||!p.connected?"尚未讀到遊戲設定":skills.length?skills.join("、"):"未啟用自動輔助");box.append(row);
  }
  if(pickSlot!==null)for(const b of $("pickList").querySelectorAll("[data-skill-id]")){const skill=s.learned?.find(l=>l.id===Number(b.dataset.skillId));if(skill){const note=b.querySelector('.cross-note');note.textContent=overlapNotes({...skill,slot:pickSlot},s).join("\n");}}
}

// ── 快捷欄 12 格：點一格就跳出學會的魔法／戰技，選了就放進去（使用者 2026-11-23） ──
let pickSlot = null, barKey = "";
function renderBar(s) {
  const all = s.quickAll || [];
  const byId = new Map((s.learned || []).map((l) => [l.id, l]));
  const key = JSON.stringify([all, (s.quick || []).map((q) => [q.id, q.icon])]);
  if (key === barKey) return;
  barKey = key;
  const bar = $("quickBar");
  bar.replaceChildren(...all.map((id, slot) => {
    const q = (s.quick || []).find((x) => x.slot === slot);
    const b = document.createElement("button");
    b.type = "button";
    b.className = `qslot${id ? "" : " empty"}`;
    b.title = id ? `快捷第 ${slot + 1} 格：${q?.name || byId.get(id)?.name || id}（點一下換技能）` : `快捷第 ${slot + 1} 格：空（點一下放技能）`;
    const n = document.createElement("span"); n.className = "n"; n.textContent = slot + 1;
    b.append(n);
    const ic = q?.icon || byId.get(id)?.icon;
    if (ic) { const img = document.createElement("img"); img.src = ic; img.alt = ""; b.append(img); }
    else { const t = document.createElement("span"); t.className = "t"; t.textContent = id ? (q?.name || byId.get(id)?.name || id) : "空"; b.append(t); }
    b.addEventListener("click", () => openPicker(slot));
    return b;
  }));
}
function openPicker(slot) {
  pickSlot = slot;
  const s = snap;
  const cur = (s.quickAll || [])[slot] || 0;
  $("pickTitle").textContent = `快捷第 ${slot + 1} 格：選要放的技能`;
  const order = ["攻擊", "治療", "保護", "增益", "結界", "詛咒", "其他", "戰技"];
  const list = [...(s.learned || [])].sort((a, b) => (order.indexOf(a.type) - order.indexOf(b.type)) || a.id - b.id);
  const box = $("pickList");
  const groups = new Map();
  for (const l of list) { if (!groups.has(l.type)) groups.set(l.type, []); groups.get(l.type).push(l); }
  box.replaceChildren(...[...groups].map(([type, items]) => {
    const sec = document.createElement("div");
    sec.innerHTML = `<div class="ptype">${type || "其他"}</div>`;
    const grid = document.createElement("div");
    grid.className = "pgrid";
    grid.append(...items.map((l) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `pitem${l.id === cur ? " cur" : ""}`;
      if (l.icon) { const img = document.createElement("img"); img.src = l.icon; img.alt = ""; b.append(img); }
      b.append(document.createTextNode(l.name));
      b.dataset.skillId=l.id;
      const note=document.createElement("small");note.className="cross-note";note.textContent=overlapNotes({...l,slot}).join("\n");b.append(note);
      const inBar = (s.quickAll || []).indexOf(l.id);
      if (inBar >= 0 && inBar !== slot) { const t = document.createElement("small"); t.textContent = `（在第 ${inBar + 1} 格）`; b.append(t); }
      b.addEventListener("click", () => pick(l.id));
      return b;
    }));
    sec.append(grid);
    return sec;
  }));
  if (!list.length) box.innerHTML = '<div class="hint">還沒學會魔法或戰技（遊戲連上後才讀得到）。</div>';
  $("pickClear").disabled = !cur;
  $("picker").hidden = false;
}
async function pick(skill) {
  const slot = pickSlot;
  $("picker").hidden = true;
  if (slot === null) return;
  const r = await set("quickSlot", { slot, skill });
      if(!r||r.stale)return;
  if (r && !r.error) skillMsg(skill ? `已放進快捷第 ${slot + 1} 格（新放的技能先只手動施放，要掛機用請在下面開自動施放）` : `已清空快捷第 ${slot + 1} 格`);
}
$("pickClear").addEventListener("click", () => pick(0));
$("pickClose").addEventListener("click", () => ($("picker").hidden = true));
$("picker").addEventListener("click", (e) => { if (e.target === $("picker")) $("picker").hidden = true; });

function renderSkills(s) {
  renderBar(s);
  if (s.conflictsFixed?.length) skillMsg(`已自動關掉：${s.conflictsFixed.join("、")}`, "warn");
  const quick = s.quick || [];
  const u = s.upkeep;
  const offAllowed = !!s.quickAutoOff;
  const shown = (slot) => {
    const r = u.rules[slot] ?? RULE_OFF;
    if (!s.healRules && r >= 6) return 0;
    return !offAllowed && r === RULE_OFF ? 0 : r;
  };
  const active = quick.filter((q) => !offAllowed || (u.rules[q.slot] ?? RULE_OFF) !== RULE_OFF).length;
  $("ruleCount").textContent = `掛機會用 ${active}／${quick.length} 招`;
  $("allOff").hidden = !offAllowed;
  $("allOff").disabled = active === 0;
  // 技能、隊友名單變了才整個重畫，不然只更新選中的格子
  const newRules = !!u.newOptions;
  const key = JSON.stringify([quick.map((q) => [q.slot, q.id, q.ally, q.attack, q.group, q.heal]), s.party, offAllowed, newRules, s.healRules]);
  const box = $("skills");
  if (key !== skillsKey) {
    skillsKey = key;
    if (!quick.length) {
      box.innerHTML = '<div class="hint" style="margin-top:8px">從魔法或戰技頁放入技能後，就能設定自動施放。</div>';
      return;
    }
    box.replaceChildren(...quick.map((q) => {
      const div = document.createElement("div");
      div.className = "skill";
      div.dataset.slot = q.slot;
      const head = document.createElement("div");
      head.className = "head";
      if (q.icon) {
        const img = document.createElement("img");
        img.src = q.icon;
        img.alt = "";
        head.append(img);
      }
      const t = document.createElement("div");
      t.innerHTML = `<div class="slot">快捷第 ${q.slot + 1} 格</div>`;
      const name = document.createElement("div");
      name.style.fontWeight = "bold";
      name.textContent = q.name || `技能 ${q.id}`;
      t.append(name);
      head.append(t);
      const rules = document.createElement("div");
      if (q.group) {
        const tag = document.createElement("div");
        tag.className = "slot";
        tag.textContent = q.soft ? `${q.group}類：跟同類的會互相蓋掉（只提醒，不自動關）` : `${q.group}類：同一人身上同類只能有一個，放給同一人的自動施放只能開一個`;
        t.append(tag);
      }
      const combat = window.RajaSupportOverlap?.combatTag(q.id);
      if (combat) {
        const tag = document.createElement("div");
        tag.className = "slot";
        tag.textContent = combat;
        t.append(tag);
      }
      const n = (offAllowed ? 5 : 4) + (q.attack && newRules ? 1 : 0) + (q.heal && s.healRules ? 3 : 0);
      rules.className = `seg rules${n === 4 ? " four" : n >= 6 ? " six" : ""}`;
      const note=document.createElement("div");note.className="cross-note";note.setAttribute("aria-live","polite");
      div.append(head, note, rules);
      if (q.ally) {
        const tg = document.createElement("div");
        tg.className = "targets";
        div.append(tg);
      }
      return div;
    }));
  }
  for (const div of box.querySelectorAll(".skill")) {
    const slot = Number(div.dataset.slot);
    const skill=quick.find(q=>q.slot===slot);
    div.querySelector(".cross-note").textContent=overlapNotes(skill,s).join("\n");
    // 「沒人需要補助才放」只給攻擊魔法（跟遊戲一樣；萬一已經選了也照樣顯示）
    const attack = !!quick.find((q) => q.slot === slot)?.attack;
    const label = ([v, t]) => [v, v === 2 && skill?.support ? "我方低於 50%" : t];
    const choices = [...RULES.filter(([v]) => offAllowed || v !== RULE_OFF).map(label), ...((attack && newRules) || shown(slot) === 5 ? [RULE_NO_SUPPORT] : []), ...(skill?.heal && s.healRules ? HEAL_RULES : [])];
    seg(div.querySelector(".rules"), choices, shown(slot), (v) => set("rule", { slot, rule: v }));
    const tg = div.querySelector(".targets");
    if (tg) {
      const cur = u.allyTargets[slot] ?? "";
      const names = cur && !s.party.includes(cur) ? [...s.party, cur] : s.party;
      if (!names.length) {
        tg.textContent = "組隊後可以指定只放給某位隊友。";
      } else {
        if (!tg.querySelector(".seg")) {
          tg.textContent = "放給";
          const sg = document.createElement("span");
          sg.className = "seg";
          tg.append(sg);
        }
        seg(tg.querySelector(".seg"), [["", "所有隊友"], ...names.map((n) => [n, n])], cur, (v) => set("allyTarget", { slot, name: v }));
      }
    }
  }
}


let comboDraft=null,comboBase=null,comboKey="",comboRulesKey="",comboDirty=false,comboBusy=false;
function comboMessage(text){$("comboMsg").textContent=text;}
function renderCombos(s,force=false) {
  const c=s.combos,box=$("comboRows");
  $("comboInfo").textContent=c?.available?"目前解鎖 "+c.slots+"／5 組（轉職後增加）。":"遊戲連技尚未就緒，請重新開啟遊戲視窗。";
  for(const id of ["comboMage","comboSave","comboReload"])$(id).disabled=!c?.available||!s.connected||comboBusy;
  if(!c?.available){box.replaceChildren();comboKey="";comboRulesKey="";return;}
  const key=JSON.stringify([c,s.connected]);
  const rulesKey=JSON.stringify([c.slots,c.skills,c.compatible,s.connected]);
  const rulesChanged=rulesKey!==comboRulesKey;
  if(!force&&!rulesChanged&&(comboDirty||comboKey===key||box.contains(document.activeElement)))return;
  comboKey=key;comboRulesKey=rulesKey;
  if(!comboDirty){comboBase=c.pairs.map(p=>[...p]);comboDraft=c.pairs.map(p=>[...p]);}
  box.replaceChildren(...Array.from({length:5},(_,i)=>{
    const row=document.createElement("div");row.className="item";
    const label=document.createElement("span");label.textContent="第 "+(i+1)+" 組";row.append(label);
    if(i>=c.slots){const text=document.createElement("span");const p=comboDraft[i];text.textContent="（"+i+" 轉解鎖）"+(p?" 已保留："+p.map(id=>c.skills.find(m=>m.id===id)?.name||id).join(" → "):"");row.append(text);return row;}
    for(const side of [0,1]){
      const sel=document.createElement("select");sel.setAttribute("aria-label","第 "+(i+1)+" 組"+(side?"副招":"主招"));sel.style.maxWidth="40%";
      sel.append(new Option(side?"選擇副招":"未設定",0));
      const main=comboDraft[i]?.[0],allowed=c.compatible.find(p=>p[0]===main)?.[1]||[];
      for(const m of c.skills){
        // 完全使用遊戲回傳的主招／副招資格及配對結果，不按技能名稱另列例外。
        const why=(side?m.subReason:m.mainReason)||(side&&!allowed.includes(m.id)?"不能搭配目前主招":"");
        if(why&&m.id!==comboDraft[i]?.[side])continue;
        // 已保存但因換武器、改版等失效的選項，只顯示原因，不能重新選用。
        const opt=new Option(m.name+(why?"（"+why+"）":""),m.id);opt.disabled=!!why;sel.append(opt);
      }
      sel.value=String(comboDraft[i]?.[side]||0);sel.disabled=!s.connected||comboBusy;
      sel.onchange=()=>{const value=Number(sel.value);if(!comboDraft[i])comboDraft[i]=[0,0];comboDraft[i][side]=value;if(!side)comboDraft[i][1]=0;comboDirty=true;comboMessage("尚未儲存");renderCombos(s,true);};row.append(sel);
      if(!side)row.append(document.createTextNode(" → "));
    }
    const p=comboDraft[i],sub=c.skills.find(m=>m.id===p?.[1]);
    if(sub){const note=document.createElement("div");note.className="hint";note.textContent=sub.description.join(" ");row.append(note);}
    return row;
  }));
}
$("comboReload").onclick=()=>{comboDirty=false;comboKey="";comboMessage("");if(snap)renderCombos(snap,true);};
$("comboMage").onclick=()=>{
  const c=snap?.combos;if(!c?.available||comboBusy)return;
  const plan=[[54,36],[45,36],[36,45]].slice(0,c.slots);
  if(plan.some(([m,n])=>!c.compatible.find(p=>p[0]===m)?.[1].includes(n))){comboMessage("目前角色尚未學會這組法師技能，請手動選擇。");return;}
  const dormant=comboBase.slice(c.slots);
  if(dormant.some(p=>plan.some(q=>q[0]===p[0]))){comboMessage("休眠格有相同主招，請先在遊戲中調整。");return;}
  comboDraft=[...plan,...dormant];comboDirty=true;comboMessage("已填入建議，按儲存連技後生效。");renderCombos(snap,true);
};
$("comboSave").onclick=async()=>{
  if(comboBusy||!snap?.connected)return;
  const pairs=(comboDraft||[]).filter(p=>p&&p.some(Boolean));
  if(pairs.some(p=>!p.every(Boolean))){comboMessage("每組都需要主招和副招。");return;}
  const epoch=viewEpoch;comboBusy=true;renderCombos(snap,true);
  try{
    const result=await set("combos",{pairs,expected:comboBase});
    if(epoch!==viewEpoch||!result)return;
    if(result.error){comboMessage("儲存失敗："+result.error);return;}
    comboDirty=false;comboKey="";renderCombos(result,true);comboMessage("連技已儲存，與遊戲角色連技共用。");
  }catch(e){if(epoch===viewEpoch)comboMessage("儲存失敗，請重新讀取確認。");}
  finally{if(epoch===viewEpoch){comboBusy=false;if(snap)renderCombos(snap,true);}}
};

async function refresh() {
  if (busy) return;
  const epoch=viewEpoch;
  const s = await api.get();
  if(epoch!==viewEpoch||s?.stale)return;
  if (!s || !s.ready) {
    $("status").className = "warn";
    $("status").textContent = "遊戲還在載入，等一下會自動讀到設定…";
    return;
  }
  render(s);
  if (!shareState && s.connected) loadShare();
}
async function loadShare(on) {
  const epoch=viewEpoch;
  const r = await api.share(on);
  if (!r||r.stale||epoch!==viewEpoch) return;
  shareState = r;
  $("shareRow").hidden = !r.available;
  if (r.available && !r.error) sw($("share"), r.on, (v) => { $("share").disabled = true; loadShare(v).finally(() => ($("share").disabled = false)); });
}

for (const id of ["soundVolume", "musicVolume"]) {
  const el = $(id);
  el.addEventListener("input", () => ($(`${id}Text`).textContent = `${el.value}%`));
  el.addEventListener("change", () => set(id, Number(el.value)));
}
$("hpItem").addEventListener("change", (e) => set("hpItem", Number(e.target.value)));
$("potionCap").addEventListener("change", (e) => {
  const n = Number(e.target.value);
  if (e.target.value !== "" && Number.isInteger(n) && n >= 0 && n <= 9999) set("potionCap", n);
  else if (snap?.upkeep) e.target.value = String(snap.upkeep.potionCap ?? 200);
});
$("mpItem").addEventListener("change", (e) => set("mpItem", Number(e.target.value)));
$("allOff").addEventListener("click", () => set("allRulesOff"));
for (const b of document.querySelectorAll(".tabs button")) {
  b.addEventListener("click", () => {
    for (const x of document.querySelectorAll(".tabs button")) x.setAttribute("aria-selected", String(x === b));
    $("tab-general").hidden = b.dataset.tab !== "general";
    $("tab-idle").hidden = b.dataset.tab !== "idle";
  });
}

window.addEventListener("petsettings:change",()=>{
  comboDraft=null;comboBase=null;comboKey="";comboRulesKey="";comboDirty=false;comboBusy=false;comboMessage("");
  viewEpoch++;nativeTargetKey="";delete $("nativeTargetMap").dataset.key;$("nativeTargetMap").value="";snap=null;shareState=null;skillsKey="";setsKey="";barKey="";pickSlot=null;busy=false;
  $("picker").hidden=true;$("shareRow").hidden=true;$("skillMsg").textContent="";$("setMsg").textContent="";
  $("status").textContent="正在讀取所選桌寵…";refresh();
});
refresh();
setInterval(refresh, 2000);
