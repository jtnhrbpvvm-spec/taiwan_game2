// 存檔管理：匯出成檔案、從檔案匯入、轉移碼（產生／使用）。
// 匯入（檔案或轉移碼）都會先跳確認框列出裡面的角色，按「匯入」才真的蓋掉桌寵裡的存檔。
const $ = (id) => document.getElementById(id);

function say(id, text, kind = "") {
  const el = $(id);
  el.textContent = text;
  el.className = `msg ${kind}`;
}

/** 按鈕按下去到結果回來之間先鎖住，免得連按。 */
async function busy(button, work) {
  button.disabled = true;
  try {
    return await work();
  } finally {
    button.disabled = false;
  }
}

// ── 帳號清單（只有主桌寵的存檔管理有） ────────────────────

let yesAction; // 確認框按下「確定」要做的事；沒有設定就是匯入
function askConfirm({ title, text, items = [], warn = "", yes }, action) {
  yesAction = action;
  $("confirm-title").textContent = title;
  $("confirm-from").textContent = text;
  $("confirm-list").replaceChildren(
    ...items.map((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      return li;
    })
  );
  $("confirm-warn").textContent = warn;
  $("confirm-yes").textContent = yes;
  $("confirm").classList.add("on");
}

/** 開始類的操作：記憶體不夠時先問一次，要的話再硬開。 */
async function startWith(run) {
  say("account-msg", "處理中…");
  const r = await run(false);
  if (r.warn) {
    say("account-msg", "");
    askConfirm({ title: "記憶體快不夠了", text: r.warn, yes: "仍要開啟" }, async () => showResult(await run(true)));
  } else showResult(r);
}
function showResult(r) {
  say("account-msg", r.error ?? "", r.error ? "bad" : "");
  drawAccounts();
}

function button(text, onClick, className = "") {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = text;
  el.className = className;
  el.addEventListener("click", () => busy(el, onClick));
  return el;
}

const api = window.savesApi.accounts;
let renaming; // 正在改名的帳號，這時候不要重畫清單把輸入框弄掉
async function drawAccounts() {
  if (renaming) return;
  const list = await api.list();
  if (renaming) return;
  $("account-list").replaceChildren(...list.map((a) => accountRow(a, list)));
}

function accountRow(a, list) {
  const row = document.createElement("div");
  row.className = "account";
  const name = document.createElement("div");
  name.className = "name";
  const state = document.createElement("span");
  state.className = `state ${a.open ? "on" : ""}`;
  state.textContent = a.busy ? "處理中" : a.open ? "掛機中" : "停止";
  name.append(a.name, state);
  const who = document.createElement("div");
  who.className = "who";
  const shown = a.characters.slice(0, 4).join("、") + (a.characters.length > 4 ? `…共 ${a.characters.length} 個角色` : "");
  who.textContent = a.characters.length ? `${shown}　最後存檔 ${new Date(a.savedAt).toLocaleString("zh-TW", { hour12: false })}` : "還沒有角色";
  const buttons = document.createElement("div");
  buttons.className = "row";
  buttons.append(button("遊戲", () => startWith((force) => api.open(a.id, "show", force)), "primary"));
  buttons.append(a.open ? button("關閉桌寵", async () => showResult(await api.stop(a.id))) : button("開啟桌寵", () => startWith((force) => api.start(a.id, force))));
  if (list.length > 1) buttons.append(button("只玩這個", async () => (say("account-msg", "正在停止其他帳號…"), showResult(await api.solo(a.id)))));
  if (!a.main) buttons.append(button("存檔", () => startWith((force) => api.open(a.id, "saves", force))));
  buttons.append(button("改名", () => startRename(a, name), "link"));
  if (!a.main) {
    buttons.append(button("刪除", () => askConfirm({
      title: `要刪除「${a.name}」嗎？`,
      text: a.characters.length ? a.characters.join("、") : "裡面還沒有角色。",
      warn: "這個帳號的存檔和備份會一起移到資源回收筒。",
      yes: "刪除",
    }, async () => showResult(await api.remove(a.id))), "link"));
  }
  const info = document.createElement("div");
  info.className = "info";
  info.append(name, who);
  row.append(info, buttons);
  return row;
}

function startRename(a, holder) {
  renaming = a.id;
  const input = document.createElement("input");
  input.value = a.name;
  input.maxLength = 20;
  let finished = false;
  const finish = async (save) => {
    if (finished) return;
    finished = true;
    const r = save && input.value.trim() !== a.name ? await api.rename(a.id, input.value) : {};
    renaming = undefined;
    showResult(r);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
  holder.replaceChildren(input);
  input.select();
}

// ── 新增帳號：先取名，再選存檔從哪裡來 ────────────────────

/** 從幾個帳號裡選一個，回傳它的 id；取消是 undefined。 */
function choose(list) {
  return new Promise((resolve) => {
    const done = (id) => {
      $("choose").classList.remove("on");
      resolve(id);
    };
    $("choose-list").replaceChildren(...list.map((a) => button(a.name, () => done(a.id))));
    $("choose-no").onclick = () => done(undefined);
    $("choose").classList.add("on");
  });
}

async function pickFromPet() {
  const list = await window.savesApi.listVertical();
  if (!list.length) return { error: "這台電腦找不到「放置希望桌寵」（直式版）的存檔。在瀏覽器玩的話請用「網頁匯入」。" };
  const id = list.length > 1 ? await choose(list) : list[0].id;
  if (!id) return { canceled: true };
  say("new-msg", "讀取中…");
  return window.savesApi.pickVertical(id);
}

/** 建立帳號並開起來。從頭開始的話遊戲視窗會自己跳出來，讓玩家建角色。 */
async function createAccount(name, withSave) {
  const r = await api.add(name, withSave);
  if (r.error) return say("new-msg", r.error, "bad");
  $("new-name").value = "";
  say("new-msg", `已新增「${name}」${withSave ? "並匯入存檔" : ""}，桌寵正在開啟。`, "ok");
  await startWith((force) => api.start(r.id, force));
}

/** pick：讓玩家選存檔，回傳讀到的摘要。沒給就是從頭開始。 */
const addFrom = (id, pick) =>
  $(id).addEventListener("click", () =>
    busy($(id), async () => {
      const checked = await api.checkName($("new-name").value);
      if (checked.error) {
        say("new-msg", checked.error, "bad");
        return $("new-name").focus();
      }
      say("new-msg", "");
      if (!pick) return createAccount(checked.name, false);
      const staged = await pick();
      if (staged.canceled) return say("new-msg", "");
      if (staged.error) return say("new-msg", staged.error, "bad");
      say("new-msg", "");
      askConfirm({ title: `建立「${checked.name}」並匯入這份存檔？`, text: `來源：${staged.from}`, items: staged.characters, yes: "建立並匯入" }, () => createAccount(checked.name, true));
    })
  );
addFrom("from-pet", pickFromPet);
addFrom("from-web", pickFromWeb);
addFrom("from-file", () => window.savesApi.pickFile());
addFrom("from-new");

// ── 網頁匯入 ──────────────────────────────────────────────

/** 選瀏覽器打開遊戲網頁，再用那邊產生的轉移碼把存檔讀回來。回傳讀到的摘要，取消是 { canceled }。 */
async function pickFromWeb() {
  const info = await window.savesApi.webInfo();
  $("web-site").replaceChildren(...info.sites.map((s) => new Option(s.name, s.id)));
  $("web-site").hidden = info.sites.length < 2;
  $("web-browsers").replaceChildren(
    ...info.browsers.map((b) => {
      const el = button(b.name, async () => {
        const r = await window.savesApi.webOpen(b.id, $("web-site").value);
        document.querySelectorAll("#web-browsers button").forEach((x) => x.classList.toggle("used", !r.error && x === el));
        say("web-msg", r.error ?? `已經用「${b.name}」打開遊戲網頁。`, r.error ? "bad" : "ok");
      });
      return el;
    })
  );
  $("web-code").value = "";
  say("web-msg", "");
  $("web").classList.add("on");
  return new Promise((resolve) => {
    const done = (r) => {
      $("web").classList.remove("on");
      resolve(r);
    };
    const go = () =>
      busy($("web-go"), async () => {
        say("web-msg", "讀取中…");
        const r = await window.savesApi.fetchCode($("web-code").value.trim());
        if (r.error) say("web-msg", r.error, "bad");
        else done(r);
      });
    $("web-go").onclick = go;
    $("web-code").onkeydown = (e) => e.key === "Enter" && go();
    $("web-no").onclick = () => done({ canceled: true });
  });
}
$("import-web").addEventListener("click", () => busy($("import-web"), async () => handleStaged(await pickFromWeb(), "import-msg")));

async function drawInfo() {
  const info = await window.savesApi.info();
  const picked = $("backup-list").value;
  $("backup-list").replaceChildren(...info.backups.map((b) => new Option(b.label, b.key)));
  if (info.backups.some((b) => b.key === picked)) $("backup-list").value = picked;
  $("restore").disabled = !info.backups.length;
  if (info.child) $("title").textContent = `存檔管理・${info.name}`;
  else {
    $("accounts").hidden = $("new-account").hidden = $("below").hidden = false;
    $("below").textContent = `「${info.name}」的存檔`;
  }
  return info;
}
drawInfo().then((info) => {
  if (info.child) return;
  drawAccounts();
  api.onChanged(() => (drawAccounts(), drawInfo()));
  setInterval(drawAccounts, 15000);
});

// ── 匯出 ──────────────────────────────────────────────────

$("export").addEventListener("click", () =>
  busy($("export"), async () => {
    const r = await window.savesApi.exportToFile();
    if (r.error) say("export-msg", r.error, "bad");
    else if (r.path) say("export-msg", `已匯出到 ${r.path}`, "ok");
  })
);

// ── 匯入前的確認 ──────────────────────────────────────────

let confirmMsg; // 確認框的結果要顯示在哪一個訊息欄

function askImport(staged, msgId) {
  confirmMsg = msgId;
  yesAction = undefined;
  $("confirm-title").textContent = "要匯入這份存檔嗎？";
  $("confirm-yes").textContent = "匯入";
  $("confirm-from").textContent = `來源：${staged.from}`;
  $("confirm-list").replaceChildren(
    ...(staged.characters.length ? staged.characters : ["（裡面沒有角色）"]).map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    })
  );
  $("confirm-warn").textContent = staged.willOverwrite ? "這個帳號現在的存檔會被整份蓋掉。蓋掉前會先備份，選錯可以用「從備份還原」的「上次匯入之前」救回來。" : "";
  $("confirm").classList.add("on");
}

$("confirm-no").addEventListener("click", () => {
  $("confirm").classList.remove("on");
  window.savesApi.cancelImport();
  if (yesAction) return void (yesAction = undefined);
  say(confirmMsg, "已取消，沒有匯入。");
});
$("confirm-yes").addEventListener("click", () =>
  busy($("confirm-yes"), async () => {
    if (yesAction) {
      const action = yesAction;
      yesAction = undefined;
      $("confirm").classList.remove("on");
      return action();
    }
    const r = await window.savesApi.confirmImport();
    $("confirm").classList.remove("on");
    if (r.error) say(confirmMsg, r.error, "bad");
    else say(confirmMsg, "匯入完成，遊戲已經重新載入。角色如果在村莊，到遊戲視窗按「出發」。", "ok");
  })
);

/** 檔案跟轉移碼共用：把讀到的結果交給確認框，或顯示錯誤。 */
function handleStaged(r, msgId) {
  if (r.canceled) return;
  if (r.error) say(msgId, r.error, "bad");
  else {
    say(msgId, "");
    askImport(r, msgId);
  }
}

$("import").addEventListener("click", () => busy($("import"), async () => handleStaged(await window.savesApi.pickFile(), "import-msg")));

const importVertical = () =>
  busy($("vertical"), async () => {
    say("vertical-msg", "讀取中…");
    handleStaged(await window.savesApi.pickVertical($("vertical-list").value || undefined), "vertical-msg");
  });
$("vertical").addEventListener("click", importVertical);
// 原版有好幾個帳號時才需要選
window.savesApi.listVertical().then((list) => {
  $("vertical-list").replaceChildren(...list.map((a) => new Option(a.name, a.id)));
  $("vertical-list").hidden = list.length < 2;
});
// 第一次開、3D 版還沒有角色時，桌寵會自己打開這個視窗並直接讀好，等使用者按「匯入」
window.savesApi.offerVertical().then((offer) => offer && importVertical());

$("restore").addEventListener("click", () =>
  busy($("restore"), async () => handleStaged(await window.savesApi.pickBackup($("backup-list").value), "backup-msg"))
);

// ── 轉移碼 ────────────────────────────────────────────────

$("make-code").addEventListener("click", () =>
  busy($("make-code"), async () => {
    say("make-msg", "上傳中…");
    const r = await window.savesApi.makeCode();
    if (r.error) {
      $("code-box").classList.remove("on");
      say("make-msg", r.error, "bad");
      return;
    }
    $("code").textContent = r.code;
    $("code-box").classList.add("on");
    say("make-msg", "24 小時內在另一台裝置輸入這六碼。", "ok");
  })
);

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("code").textContent);
  say("make-msg", "已複製。", "ok");
});

const useCode = () =>
  busy($("use-code"), async () => {
    const code = $("code-input").value.trim();
    if (!code) return say("use-msg", "先輸入轉移碼。", "bad");
    say("use-msg", "讀取中…");
    handleStaged(await window.savesApi.fetchCode(code), "use-msg");
  });
$("use-code").addEventListener("click", useCode);
$("code-input").addEventListener("keydown", (e) => e.key === "Enter" && useCode());
