// 在遊戲網頁裡（main world）執行：攔下遊戲和伺服器之間的 WebSocket，解開封包，整理出桌寵要的角色狀態，
// 用 window.postMessage 交給 game-preload.js 轉給主程式。只讀，不送任何東西給伺服器。
//
// 封包是 MessagePack：{ seq, msg: { op, … } }。用到的：
//   auth / character      角色基本資料（名字、職業、等級、經驗、血量、金幣、性別…）。auth 裡還有登入用的 ticket、token：一律不碰、不轉出去
//   room                  進房間：selfId、mapId、me（角色數值）、inv（b 背包、e 身上裝備）、entities（房間裡每個人）
//   roomInfo / roomDelta  房間名稱、是不是主城（town）、成員清單（含性別、膚色、衣服顏色）
//   delta                 每 tick 的變化：me（整份數值）、mep（只有變動的數值）、inv、up（有變化的人：位置、血量、身上裝備的物品編號）
//   error / loggedOut     被踢、登入過期、登出
//
// 人的資料是陣列（遊戲程式的寫法）：[編號, 種類, x, y, 方向, hp, maxHp, ?, 動作, 等級, 衣服, 頭盔, 武器, 盾, 狀態, 披風, 武器等級, 發光]
// 房間成員：[編號, 名字, 等級, 職業, ?, ?, 國家, 性別(1 男 0 女), 臉, 膚色, 衣服顏色, …]
(() => {
  "use strict";
  if (window.__rajaPetHooked) return;
  window.__rajaPetHooked = true;

  // ---------- MessagePack 解碼 ----------
  const td = new TextDecoder();
  function decode(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 0;
    const str = (n) => { const s = td.decode(bytes.subarray(p, p + n)); p += n; return s; };
    const bin = (n) => { const b = bytes.subarray(p, p + n); p += n; return b; };
    const arr = (n) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = read(); return a; };
    const map = (n) => { const o = {}; for (let i = 0; i < n; i++) { const k = read(); o[k] = read(); } return o; };
    const ext = (n) => { p++; return bin(n); };
    function read() {
      const b = bytes[p++];
      if (b <= 0x7f) return b;
      if (b <= 0x8f) return map(b & 0x0f);
      if (b <= 0x9f) return arr(b & 0x0f);
      if (b <= 0xbf) return str(b & 0x1f);
      if (b >= 0xe0) return b - 0x100;
      let v;
      switch (b) {
        case 0xc0: return null;
        case 0xc2: return false;
        case 0xc3: return true;
        case 0xc4: v = bytes[p]; p += 1; return bin(v);
        case 0xc5: v = dv.getUint16(p); p += 2; return bin(v);
        case 0xc6: v = dv.getUint32(p); p += 4; return bin(v);
        case 0xc7: v = bytes[p]; p += 1; return ext(v);
        case 0xc8: v = dv.getUint16(p); p += 2; return ext(v);
        case 0xc9: v = dv.getUint32(p); p += 4; return ext(v);
        case 0xca: v = dv.getFloat32(p); p += 4; return v;
        case 0xcb: v = dv.getFloat64(p); p += 8; return v;
        case 0xcc: return bytes[p++];
        case 0xcd: v = dv.getUint16(p); p += 2; return v;
        case 0xce: v = dv.getUint32(p); p += 4; return v;
        case 0xcf: v = Number(dv.getBigUint64(p)); p += 8; return v;
        case 0xd0: return dv.getInt8(p++);
        case 0xd1: v = dv.getInt16(p); p += 2; return v;
        case 0xd2: v = dv.getInt32(p); p += 4; return v;
        case 0xd3: v = Number(dv.getBigInt64(p)); p += 8; return v;
        case 0xd4: return ext(1);
        case 0xd5: return ext(2);
        case 0xd6: return ext(4);
        case 0xd7: return ext(8);
        case 0xd8: return ext(16);
        case 0xd9: v = bytes[p]; p += 1; return str(v);
        case 0xda: v = dv.getUint16(p); p += 2; return str(v);
        case 0xdb: v = dv.getUint32(p); p += 4; return str(v);
        case 0xdc: v = dv.getUint16(p); p += 2; return arr(v);
        case 0xdd: v = dv.getUint32(p); p += 4; return arr(v);
        case 0xde: v = dv.getUint16(p); p += 2; return map(v);
        case 0xdf: v = dv.getUint32(p); p += 4; return map(v);
      }
      throw new Error("msgpack 0x" + b.toString(16));
    }
    return read();
  }

  // ---------- 角色狀態 ----------
  const CHAR_FIELDS = ["name", "classId", "level", "exp", "hp", "maxHp", "mp", "maxMp", "gold", "fame", "gender", "face"];
  const ME_FIELDS = ["level", "exp", "hp", "maxHp", "mp", "maxMp", "gold", "fame", "huntKills", "huntDeaths", "huntMinutes"];
  const S = {
    status: "connecting", // connecting 連線中、queue 登入排隊、login 還沒登入、ingame 遊戲中、kicked 被踢、expired 登入過期、closed 斷線
    queue: null,           // 登入排隊（遊戲 v1.3.4238 起分流滿了要排隊）：{ ahead 前方人數, total 總人數, line 分流, eta 預估秒數, at }
    character: null,       // 只放 CHAR_FIELDS
    selfId: undefined,
    mapId: undefined,
    roomName: undefined,
    town: false,
    gear: [0, 0, 0, 0, 0], // 衣服、頭盔、武器、盾、披風（物品編號）
    sex: undefined,
    colors: undefined,     // [膚色, 衣服顏色]
    bag: {},               // 物品編號 → 數量（背包＋身上）
    errors: 0,
  };
  const pick = (o, fields) => {
    const out = {};
    for (const f of fields) if (o && o[f] !== undefined && (typeof o[f] === "number" || typeof o[f] === "string")) out[f] = o[f];
    return out;
  };
  let helloTimer = 0;
  const deathTimes = []; // 最近倒下的時間（自動復活判斷是不是一直送死）
  // 最後一次倒下的地方 { mapId, x, y, at }：復活回到同一張練功圖後走回這附近（使用者 2026-11-22）
  let deathSpot = null;
  function noteDeathSpot() {
    try {
      const p = window.__rajaGame && window.__rajaGame.selfPos && window.__rajaGame.selfPos();
      if (S.mapId && !S.town && Array.isArray(p)) deathSpot = { mapId: S.mapId, x: p[0], y: p[1], at: Date.now() };
    } catch {}
  }
  const mergeChar =(o, fields) => { S.character = { ...(S.character || {}), ...pick(o, fields) }; };

  function readInv(inv) {
    if (!inv || !Array.isArray(inv.b)) return;
    const bag = {};
    for (const slot of [...inv.b, ...(Array.isArray(inv.e) ? inv.e : [])]) {
      if (!Array.isArray(slot) || !slot[0]) continue;
      bag[slot[0]] = (bag[slot[0]] || 0) + (slot.length === 2 ? slot[1] : 1);
    }
    S.bag = bag;
    // 桌寵頭上「撿到」用遊戲自己的物品名（桌寵內建名稱表沒有新物品，例如藏寶圖會顯示成「物品 10277」）
    const names = {};
    try { const g = window.__rajaGame; if (g && typeof g.item === "function") for (const id of Object.keys(bag)) { const n = g.item(+id)?.name; if (n) names[id] = n; } } catch {}
    S.bagNames = names;
  }
  function readEntity(t) {
    if (!Array.isArray(t) || t[0] !== S.selfId) return;
    if (typeof t[5] === "number" && S.character) S.character.hp = t[5];
    if (typeof t[6] === "number" && S.character) S.character.maxHp = t[6];
    const g = [t[10], t[11], t[12], t[13], t[15]].map((v) => (typeof v === "number" ? v : 0));
    if (g.some((v, i) => v !== S.gear[i])) S.gear = g;
  }
  function readMembers(rows) {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      if (!Array.isArray(r) || r[0] !== S.selfId) continue;
      if (r[7] === 0 || r[7] === 1) S.sex = r[7];
      if (typeof r[9] === "number" && typeof r[10] === "number") S.colors = [r[9], r[10]];
    }
  }


  // 離線生活收穫：登入時已入帳；先保存核對紀錄，收到本機存檔確認才確認閱讀。
  let harvest = null, harvestId = null, harvestInv = null, harvestRunning = false, harvestNext = 0;
  function harvestPacket(msg) {
    if ((msg.op === "auth" || msg.op === "character") && msg.character) {
      harvestId = msg.character.id;
      harvestInv = null;
      const r = msg.character.offlineReport;
      harvest = r && Number.isSafeInteger(r.claimedAt) ? { report: JSON.parse(JSON.stringify(r)), characterId: harvestId, characterName: msg.character.name } : null;
    }
    if (harvest && msg.inv && Array.isArray(msg.inv.b) && !harvestInv) {
      const counts = {};
      for (const s of [...msg.inv.b, ...(msg.inv.e || [])]) if (Array.isArray(s) && s[0]) counts[s[0]] = (counts[s[0]] || 0) + (s.length === 2 ? s[1] : 1);
      harvestInv = counts; // 登入第一份背包，不用稍後已消耗、合成的庫存核對
    }
  }
  function harvestBaseline() {
    try {
      const c = G()?.state?.().character, inv = G()?.store?.getState?.().inventory;
      if (!c?.id || !Array.isArray(inv?.b)) return;
      const counts = {};
      for (const s of [...inv.b, ...(inv.e || [])]) if (s?.[0]) counts[s[0]] = (counts[s[0]] || 0) + (s.length === 2 ? s[1] : 1);
      localStorage.setItem('rajaPet:harvestBefore:' + c.id, JSON.stringify({ at: Date.now(), counts }));
    } catch {}
  }
  async function harvestSave(entry) {
    const token = entry.characterId + ':' + entry.report.claimedAt + ':' + Date.now();
    return new Promise(resolve => {
      const receive = e => {
        if (e.source !== window || e.data?.__rajaPetHarvestSaved?.token !== token) return;
        clearTimeout(timer); window.removeEventListener('message', receive); resolve(e.data.__rajaPetHarvestSaved.ok === true);
      };
      const timer = setTimeout(() => { window.removeEventListener('message', receive); resolve(false); }, 8000);
      window.addEventListener('message', receive);
      window.postMessage({ __rajaPetHarvest: { token, entry } }, location.origin);
    });
  }
  async function harvestTick() {
    if (!harvest || !harvestInv || harvestRunning || Date.now() < harvestNext) return;
    const job = harvest, g = G(), c = g?.state?.().character;
    if (!g?.net || c?.id !== job.characterId) return;
    harvestRunning = true; harvestNext = Date.now() + 30000;
    try {
      if (!job.entry) {
        let before = null;
        try { before = JSON.parse(localStorage.getItem('rajaPet:harvestBefore:' + job.characterId)); } catch {}
        const made = new Map();
        for (const pair of job.report.job?.made || job.report.materials || []) {
          if (Array.isArray(pair) && Number.isSafeInteger(pair[0]) && Number.isSafeInteger(pair[1]) && pair[1] > 0) made.set(pair[0], (made.get(pair[0]) || 0) + pair[1]);
        }
        const items = [...made].map(([no, expected]) => {
          const actual = harvestInv[no] || 0, old = before?.counts?.[no] || 0;
          const hasBefore = !!before?.counts && before.at <= job.report.claimedAt && job.report.job?.kind === 'gather';
          const increase = hasBefore ? actual - old : null;
          // 製作可能消耗同款材料；沒逐筆流水，不能把現有庫存當作新增入帳的證明。
          return { no, name: g.item?.(no)?.name || '#' + no, expected, actual, before: hasBefore ? old : null, increase,
            status: increase !== null && increase >= expected ? 'confirmed' : actual >= expected ? 'present_unverified' : 'shortfall' };
        });
        job.entry = { characterId: job.characterId, characterName: job.characterName, at: Date.now(), report: job.report, items,
          verification: items.some(x => x.status === 'shortfall') ? 'shortfall' : items.every(x => x.status === 'confirmed') ? 'confirmed' : 'present_unverified',
          note: '伺服器報告顯示收益已入帳；核對登入第一份背包。沒有可信離線前庫存或製作消耗流水時，只能確認現有數量，不能證明本次新增。' };
      }
      if (!await harvestSave(job.entry)) { log('離線收穫：紀錄存檔失敗，保留收穫視窗，稍後重試', 'warn'); return; }
      for (const it of job.entry.items) log(`離線收穫：${it.name} ×${it.expected}；登入庫存 ${it.actual}；${it.status === 'confirmed' ? '新增數量核對通過' : it.status === 'shortfall' ? '數量不足，尚未確認入帳' : '庫存足夠，本次新增尚無法完整核實'}`, it.status === 'confirmed' ? 'info' : 'warn');
      if (!job.entry.items.length) log('離線收穫：沒有物品產出，已記錄經驗與工作結果');
      // 與遊戲「領取收穫」相同：只確認閱讀，絕不另外發放物品。
      if (harvest !== job || g.state().character?.id !== job.characterId) return;
      // 玩家或遊戲已自行關掉的也保存核對紀錄，不讓自動功能一直等住。
      if (g.state().character?.offlineReport?.claimedAt === job.report.claimedAt) {
        const ack = await timed(g.net.request({ op: 'ackOfflineReport', claimedAt: job.report.claimedAt }), 15000, '確認離線收穫');
        if (ack?.op !== 'offlineReportRead' || ack.claimedAt !== job.report.claimedAt) throw new Error('伺服器尚未確認閱讀');
      }
      const current = g.state().character;
      if (current?.id === job.characterId && current.offlineReport?.claimedAt === job.report.claimedAt) {
        const { offlineReport, ...rest } = current;
        g.store.setState({ character: rest });
      }
      if (harvest === job) harvest = null;
      log('離線收穫：清單與入帳核對已存檔，收穫視窗已關閉');
    } catch (e) { log('離線收穫：' + errText(e) + '，保留紀錄並稍後重試', 'warn'); }
    finally { harvestRunning = false; }
  }
  setInterval(() => { harvestTick().catch(() => {}); }, 1000);

  // RED-PACKET-AUTO-BEGIN
  function makeRedPacketAuto({ game, storage, writeLog, now = Date.now, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
    const queue = [], seen = new Map();
    let running = false, claimed = 0;
    const enabled = () => { try { return storage.getItem('rajaPet:autoRedPackets') !== '0'; } catch { return true; } };
    const serverNow = g => { const n = g.net.serverNow?.(); return Number.isFinite(n) ? n : now(); };
    const context = () => { const g = game(), s = g?.state?.(), c = s?.character; return g?.net?.request && s?.auth?.status === 'ready' && s.connection?.status === 'open' && c?.id && c.level >= 25 ? {g, c} : null; };
    function remember(character, id) {
      const key = 'rajaPet:redPackets:' + character;
      let ids = [];
      try { ids = JSON.parse(storage.getItem(key) || '[]'); } catch {}
      if (!Array.isArray(ids)) ids = [];
      if (ids.includes(id)) return false;
      ids.push(id);
      try { storage.setItem(key, JSON.stringify(ids.slice(-300))); } catch {}
      return true;
    }
    async function drain() {
      if (running) return;
      running = true;
      try {
        while (queue.length) {
          const job = queue.shift(), ctx = context();
          if (!enabled() || !ctx || ctx.c.id !== job.character || job.expiresAt <= serverNow(ctx.g)) continue;
          if (!remember(job.character, job.id)) continue;
          for (let attempt = 0; attempt < 3; attempt++) {
            const current = context();
            if (!enabled() || !current || current.c.id !== job.character || job.expiresAt <= serverNow(current.g)) break;
            try {
              const r = await current.g.net.request({op:'redPacketClaim', id:job.id});
              if (r?.op === 'redPacketClaimed' && r.id === job.id && Number.isFinite(r.amount)) {
                claimed++;
                writeLog('自動領紅包：' + job.sender + '（' + (job.ch === 5 ? '世界' : '公會') + '） +' + r.amount.toLocaleString('zh-TW') + ' 金幣');
              }
              break;
            } catch (e) {
              if (e?.code === 'BUSY' && attempt < 2) { await wait(700); continue; }
              if (!['ALREADY_CLAIMED','UNAVAILABLE'].includes(e?.code)) writeLog('自動領紅包：未領取（' + String(e?.code || e?.message || '連線失敗').slice(0,80) + '）', 'warn');
              break;
            }
          }
        }
      } finally { running = false; }
    }
    function receive(msg) {
      const p = msg?.redPacket, ctx = context();
      if (!enabled() || msg?.op !== 'chat' || ![4,5].includes(msg.ch) || !ctx || !p || !Number.isSafeInteger(p.id) || p.id <= 0 || msg.name === ctx.c.name || !Number.isFinite(p.expiresAt) || p.expiresAt <= serverNow(ctx.g) || p.claimed >= p.shares) return;
      const key = ctx.c.id + ':' + p.id;
      if (seen.has(key)) return;
      // 只接受遊戲送來的紅包編號，不依聊天文字或玩家連結領取。
      seen.set(key, true);
      if (seen.size > 600) seen.delete(seen.keys().next().value);
      if (queue.length >= 100) return;
      queue.push({id:p.id, ch:msg.ch, sender:String(msg.name || '').slice(0,32), expiresAt:p.expiresAt, character:ctx.c.id});
      void drain();
    }
    return Object.freeze({receive, status:()=>({enabled:enabled(), running, queued:queue.length, claimed}), setEnabled(value) { if (typeof value !== 'boolean') return {error:'設定格式錯誤'}; try { storage.setItem('rajaPet:autoRedPackets',value?'1':'0'); } catch { return {error:'設定儲存失敗'}; } if (!value) queue.length=0; return {enabled:enabled()}; }});
  }
  const redPacketAuto = makeRedPacketAuto({ game:()=>window.__rajaGame, storage:localStorage, writeLog:(...args)=>log(...args) });
  Object.defineProperty(window, '__rajaPetRedPackets', {value:redPacketAuto});
  // RED-PACKET-AUTO-END

  let logoutSerial = 0;
  function onMessage(msg) {
    if (!msg || typeof msg.op !== "string") return;
    harvestPacket(msg);
    if(msg.op === "guild" || msg.op === "guildInvite") guildReceive(msg);
    switch (msg.op) {
      case "hello":
        // 有登入的話緊接著就會收到 auth；等一下都沒有才算「還沒登入」（不然主程式會在這一瞬間以為沒登入）
        clearTimeout(helloTimer);
        helloTimer = setTimeout(() => {
          if (S.status === "connecting" || S.status === "closed") {
            S.status = "login";
            schedulePost();
          }
        }, 6000);
        break;
      case "loginPosition":
        // 登入排隊中：伺服器還沒回 auth，不是「沒登入」。不能讓主程式以為沒登入而清掉登入資料、開 Chrome（會丟掉排隊位置，2026-12-05 實測）
        clearTimeout(helloTimer);
        S.status = "queue";
        S.queue = { ahead: +msg.ahead || 0, total: +msg.total || 0, line: typeof msg.line === "number" ? msg.line : undefined,
          eta: typeof msg.etaSec === "number" ? msg.etaSec : undefined, at: Date.now() };
        break;
      case "auth":
        S.queue = null;
        S.status = msg.character ? "ingame" : "login";
        if (typeof msg.nation === "number") S.nation = msg.nation;
        if (msg.character) mergeChar(msg.character, CHAR_FIELDS);
        break;
      case "character":
        if (msg.character) mergeChar(msg.character, CHAR_FIELDS);
        S.queue = null;
        S.status = "ingame";
        break;
      case "room":
        S.queue = null;
        S.status = "ingame";
        S.selfId = msg.selfId;
        S.mapId = msg.mapId;
        if (msg.me) mergeChar(msg.me, ME_FIELDS);
        if (msg.me && typeof msg.me.hp === "number") S.dead = msg.me.hp <= 0; // 倒下後回主城，進城時血量還是 0
        readInv(msg.inv);
        if (Array.isArray(msg.entities)) msg.entities.forEach(readEntity);
        if (msg.info) readRoomInfo(msg.info);
        break;
      case "roomInfo":
        readRoomInfo(msg.info);
        break;
      case "roomDelta":
        readMembers(msg.add);
        break;
      case "delta":
        if (msg.me) mergeChar(msg.me, ME_FIELDS);
        if (msg.mep) mergeChar(msg.mep, ME_FIELDS); // 只有變動的欄位（遊戲程式叫 stats patch），打怪時的經驗、金幣、血量都在這裡
        // 倒下：血量 0＋事件 [6, 自己]；復活：事件 [7, 自己]（2026-11-21 在 Chrome 實錄）
        if (msg.mep && typeof msg.mep.hp === "number") {
          if (msg.mep.hp <= 0) {
            if (!S.dead && !wbIn() && !towerIn()) { deathTimes.push(Date.now()); noteDeathSpot(); } // 血量 0 跟事件 [6] 常在同一包，先到的這邊就要記
            S.dead = true;
          } else S.dead = false;
        }
        if (Array.isArray(msg.ev)) {
          for (const ev of msg.ev) {
            if (Array.isArray(ev) && ev[0] === 36) { noteDodgeTelegraph(ev); continue; }
            if (Array.isArray(ev) && ev[0] === 18) { noteUpkeep(ev); continue; } // 掛機自動化的通知（遊戲右上角跳的那種）
            if (!Array.isArray(ev) || ev[1] !== S.selfId) continue;
            if (ev[0] === 6) {
              if (!S.dead && !wbIn() && !towerIn()) { deathTimes.push(Date.now()); noteDeathSpot(); }
              S.dead = true;
            } else if (ev[0] === 7) S.dead = false;
          }
        }
        if (msg.inv) readInv(msg.inv);
        if (Array.isArray(msg.up)) msg.up.forEach(readEntity);
        break;
      case "chat":
        redPacketAuto.receive(msg);
        // 聊天（遊戲 parse：from、name、text、ch 頻道 0 一般／1 密語／2 國家／3 系統／4 公會／5 世界、to 密語對象、item [道具號,…]、gm）
        pushChat({ ch: typeof msg.ch === "number" ? msg.ch : 0, name: msg.name || "", text: msg.text || "", to: msg.to || "", gm: !!msg.gm,
          item: Array.isArray(msg.item) && msg.item.length >= 2 ? msg.item : undefined });
        return;
      case "chats":
        // 進房間時的頭上對話（[編號, 名字, 內容]）
        if (Array.isArray(msg.list)) for (const r of msg.list) if (Array.isArray(r)) pushChat({ ch: 0, name: r[1] || "", text: r[2] || "", recent: true });
        return;
      case "trade":
        // 交易視窗的狀態（遊戲 vK()）：view {partner, state 0 被邀請／1 等回覆／2 交易中, mine/theirs {items, slots, gold, ok}}；結束時 end（1＝成交）
        tradeMsg = { view: msg.view || null, end: msg.end, at: Date.now() };
        return;
      case "towerMatch":
        towerNote(msg); // 試煉之塔集合（見 TOWER-BEGIN）
        return;
      case "roomLeft":
        S.roomName = undefined;
        S.town = false;
        break;
      case "loggedOut":
        logoutSerial++;
        S.status = "login";
        S.character = null;
        break;
      case "error":
        if (msg.code === "KICKED") S.status = "kicked";
        else if (msg.code === "SESSION_EXPIRED" || msg.code === "NOT_AUTHENTICATED") S.status = "expired";
        else if (msg.code === "NO_CHARACTER" && !S.character) S.status = "login";
        else if ((msg.code === "QUEUE_EXPIRED" || msg.code === "QUEUE_CANCELLED") && S.status === "queue") { S.queue = null; S.status = "login"; }
        break;
      default:
        return;
    }
    schedulePost();
  }
  function readRoomInfo(info) {
    if (!info || typeof info !== "object") return;
    if (typeof info.name === "string") S.roomName = info.name;
    if (typeof info.mapId === "string") S.mapId = info.mapId;
    if (typeof info.code === "string") S.roomCode = info.code; // 房號：別隻桌寵用 joinRoom(地圖,{code}) 進同一間（交易用）
    S.town = !!info.town;
    if (!S.town && S.mapId && info.worldBoss === undefined && info.treasure === undefined && info.borderWar !== true && !towerRoomName(S.roomName) && !(towerJob && towerJob.entered && S.mapId === TOWER_MAP)) S.lastHuntMap = { id: S.mapId, name: S.roomName || S.mapId };
    readMembers(info.members);
  }

  let tradeMsg = null; // 最近一次交易訊息（見 onMessage 的 trade）

  // ---------- 聊天（桌寵的對話視窗用，使用者 2026-11-23：不用開遊戲視窗也能看、能回）----------
  // 道具格的顯示：名稱、稀有度（決定顏色）、+強化、G 階（聊天貼道具、貼道具清單用）
  const RARITY = ["普通", "稀有", "高級", "史詩"];
  // 強化值：低 4 位在 bit1～4，+16 以上另用 bit17（遊戲 Ao()），只看低 4 位會把 +16 當成沒強化
  const enhOf = (m) => ((m >> 1) & 15) | ((m >> 13) & 16);
  function itemLabel(s) {
    if (!Array.isArray(s) || !s.length) return null;
    const g = window.__rajaGame || {};
    let name = String(s[0]), def = null;
    try { def = g.item(s[0]); name = def?.name || name; } catch {}
    try { if (def && s.length >= 3) name = g.stackName(s, def.name) || name; } catch {}
    const m = s.length > 5 && (s[5] & 1) === 1 ? s[5] : null;
    if (m === null && s.length === 2) return { name, count: s[1] };
    const L = { name, rarity: -1, rarityName: "", enh: m === null ? 0 : enhOf(m), grade: m === null ? 0 : (m >> 5) & 15, damaged: m !== null && (m & 65536) !== 0 };
    if (m !== null) { L.rarity = (m >> 9) & 3; L.rarityName = RARITY[L.rarity]; }
    // 顏色、稀有度名稱照遊戲聊天框（r：0 普通 1 稀有 2 高級 3 史詩 4 傳說 5 獨特；不是裝備 -1）
    try {
      if (g.rarityOf && def) {
        if (!(g.wearSlots(def.wearAble) > 0)) { L.rarity = -1; L.rarityName = ""; }
        else {
          const r = g.rarityOf(s), unique = g.uniqueOf(s[0]);
          L.rarity = unique ? 5 : r === 3 ? 4 : r === 4 ? 3 : r;
          L.rarityName = unique ? "獨特" : r === 3 ? "傳說" : r === 4 ? "史詩" : g.rarityNames[r] || "";
        }
        const grade = g.gradeOf(s);
        L.grade = grade > 0 && (m !== null || grade > 1) ? grade : 0;
      }
    } catch {}
    return L;
  }
  function pushChat(c) {
    let text = String(c.text).slice(0, 240);
    const item = Array.isArray(c.item) ? c.item.slice(0, 20).map((v) => (Number.isFinite(v) ? v : 0)) : undefined;
    const label = item ? itemLabel(item) : null;
    if (label) text = text.replace("[道具]", `[${label.name}]`);
    window.postMessage({ __rajaPetChat: { at: Date.now(), ch: c.ch, name: String(c.name).slice(0, 32), text, to: String(c.to || "").slice(0, 32), gm: !!c.gm, recent: !!c.recent,
      ...(item ? { item, itemLabel: label } : {}),
      me: !!S.character && c.name === S.character.name } }, location.origin);
  }
  const CHAT_SEND = [0, 1, 2, 4, 5]; // 能發話的頻道：一般、密語、國家、公會、世界（系統不行）
  /** 跟遊戲聊天框按送出一樣（遊戲 Oj）：拿掉控制字元，送 chat{text, ch, to}。 */
  function chatSend(text, ch = 0, to = "") {
    const g = window.__rajaGame;
    const t = [...String(text || "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")].slice(0, 120).join("").trim();
    if (!t) return { error: "沒有內容" };
    if (!CHAT_SEND.includes(ch)) return { error: "這個頻道不能說話" };
    if (ch === 1 && !to) return { error: "密語要填對象" };
    if (S.status !== "ingame" || !g || !g.net) return { error: "還沒連上遊戲" };
    g.net.post({ op: "chat", text: t, ...(ch ? { ch } : {}), ...(ch === 1 ? { to: String(to).slice(0, 32) } : {}) });
    return {};
  }
  // 聊天框的其他功能（遊戲 beta-v1.2.2989，照遊戲自己送的封包）：
  //   角色表情 emote{no}、快捷語 say{phrase}、貼道具 chat{text:"[道具]", item:[0 背包／1 身上, 格子], ch, to}
  const chatReady = () => S.status === "ingame" && !!window.__rajaGame && !!window.__rajaGame.net;
  function chatExtras() {
    const g = window.__rajaGame || {};
    const inv = (() => { try { return g.store.getState().inventory; } catch { return null; } })();
    const list = (arr, where) => (arr || []).flatMap((s, index) => (s && s.length ? [{ where, index, label: itemLabel(s) }] : []));
    return {
      emoji: Array.isArray(g.chatEmoji) ? g.chatEmoji.map(([c, n]) => [String(c), String(n)]) : [],
      phrases: Array.isArray(g.chatPhrases) ? g.chatPhrases.map(String) : [],
      emotes: Array.isArray(g.chatEmotes) ? g.chatEmotes.map((e, i) => ({ no: i, name: String(e.name), cmd: String(e.cmd), img: `${location.origin}/ui/emote/${i}.webp` })) : [],
      items: [...list(inv && inv.e, 1), ...list(inv && inv.b, 0)],
    };
  }
  function chatEmote(no) {
    if (!chatReady()) return { error: "還沒連上遊戲" };
    if (!Number.isInteger(no) || no < 0 || no >= ((window.__rajaGame.chatEmotes || []).length || 0)) return { error: "沒有這個表情" };
    window.__rajaGame.net.post({ op: "emote", no });
    return {};
  }
  function chatSay(phrase) {
    if (!chatReady()) return { error: "還沒連上遊戲" };
    if (!Number.isInteger(phrase) || phrase < 0 || phrase >= ((window.__rajaGame.chatPhrases || []).length || 0)) return { error: "沒有這句" };
    window.__rajaGame.net.post({ op: "say", phrase });
    return {};
  }
  function chatItem(where, index, ch = 0, to = "") {
    if (!chatReady()) return { error: "還沒連上遊戲" };
    if (![0, 1].includes(where) || !Number.isInteger(index) || index < 0) return { error: "沒有這件道具" };
    if (!CHAT_SEND.includes(ch)) return { error: "這個頻道不能說話" };
    if (ch === 1 && !to) return { error: "密語要填對象" };
    window.__rajaGame.net.post({ op: "chat", text: "[道具]", item: [where, index], ...(ch ? { ch } : {}), ...(ch === 1 ? { to: String(to).slice(0, 32) } : {}) });
    return {};
  }
  // ---------- 道具卡片（對話視窗看別人貼的裝備，畫面跟遊戲一樣）----------
  // 用遊戲自己的道具卡片元件畫在畫面外，把畫好的 HTML 交給對話視窗（圖轉成 data:，樣式用遊戲的 CSS，見 chatCardStyle）。
  // 不開遊戲的道具視窗：省電掛機、遊戲視窗藏著時也讀得到，也不會擋到玩家正在看的畫面。
  const card = { root: null, box: null, err: "" };
  const dataUrls = new Map(); // 網址 → Promise<data:…>
  function toDataUrl(url) {
    if (!dataUrls.has(url)) {
      if (dataUrls.size > 200) dataUrls.clear();
      const p = fetch(url).then(async (r) => {
        const b = await r.blob();
        if (!r.ok || /html/.test(b.type)) throw new Error("no file");
        return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = no; f.readAsDataURL(b); });
      }).catch(() => { dataUrls.delete(url); return ""; });
      dataUrls.set(url, p);
    }
    return dataUrls.get(url);
  }
  async function inlineUrls(text) {
    const map = new Map();
    const re = /url\(\s*(?:&quot;|["'])?(\/[^)"'&\s]+|https:\/\/play\.17raja\.com\/[^)"'&\s]+)(?:&quot;|["'])?\s*\)/g;
    for (const m of text.matchAll(re)) map.set(m[1], null);
    await Promise.all([...map.keys()].map(async (u) => map.set(u, await toDataUrl(u))));
    return text.replace(re, (all, u) => (map.get(u) ? `url(${map.get(u)})` : "none"));
  }
  const CARD_ACTS = "button,select";
  async function cardHtml(box = card.box) {
    // 等圖示載入（讀不到時遊戲自己會改用別張或名字）
    for (let i = 0; i < 25 && [...box.querySelectorAll("img")].some((x) => !x.complete); i++) await sleep(80);
    await sleep(60);
    const live = [...box.querySelectorAll(CARD_ACTS)];
    const copy = box.cloneNode(true);
    [...copy.querySelectorAll(CARD_ACTS)].forEach((x, i) => {
      x.setAttribute("data-act", String(i));
      if (x.tagName === "SELECT") [...x.options].forEach((o, k) => o.toggleAttribute("selected", k === live[i].selectedIndex));
    });
    await Promise.all([...copy.querySelectorAll("img")].map(async (x) => {
      const d = await toDataUrl(x.src);
      if (d) x.src = d; else x.removeAttribute("src");
    }));
    return inlineUrls(copy.innerHTML);
  }
  function chatCardClose() {
    try { card.root && card.root.unmount(); } catch {}
    try { card.box && card.box.remove(); } catch {}
    card.root = card.box = null;
    return {};
  }
  async function chatItemDetail(stack) {
    const g = window.__rajaGame;
    if (!g || !g.itemCard || !g.reactDom || !g.reactJsx) return { error: "遊戲改版了，這一版讀不到道具內容" };
    if (!Array.isArray(stack)) return { error: "沒有道具資料" };
    chatCardClose();
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;left:-10000px;top:0;width:400px;pointer-events:none";
    document.body.append(box);
    let err = "";
    const root = g.reactDom.createRoot(box, { onUncaughtError: (e) => { err = String((e && e.message) || e); } });
    card.box = box; card.root = root;
    try {
      root.render(g.reactJsx.jsx(g.itemCard, { stack: stack.slice(0, 20) }));
      for (let i = 0; i < 40 && !err && !box.firstElementChild; i++) await sleep(50);
      if (card.box !== box) return { error: "已經改看別件道具" };
      if (!box.firstElementChild) { chatCardClose(); return { error: err ? `遊戲畫不出這件道具（${err}）` : "遊戲裡沒有這件道具的資料" }; }
      return { html: await cardHtml() };
    } catch (e) {
      chatCardClose();
      return { error: String((e && e.message) || e) };
    }
  }
  /** 卡片上的按鈕（比較身上裝備…）：在畫面外那張真的按下去，回傳新的畫面。 */
  async function chatCardAct(i, value) {
    const el = card.box && card.box.querySelectorAll(CARD_ACTS)[i];
    if (!el) return { error: "這張卡片已經關掉了" };
    if (el.tagName === "SELECT") {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, String(value));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else el.click();
    await sleep(80);
    return card.box ? { html: await cardHtml() } : { error: "這張卡片已經關掉了" };
  }
  // ---------- 物品欄視窗的格子（跟遊戲背包同一個元件，圖片直接用遊戲的）----------
  /** 用遊戲的元件在畫面外畫一次，回傳 HTML（圖已轉 data:），畫完就收掉；畫不出來回空字串。 */
  async function renderOnce(Component, props, ready) {
    const g = window.__rajaGame;
    if (!g || !Component || !g.reactDom || !g.reactJsx) return "";
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;left:-10000px;top:0;width:300px;pointer-events:none";
    document.body.append(box);
    let err = false;
    const root = g.reactDom.createRoot(box, { onUncaughtError: () => { err = true; } });
    try {
      root.render(g.reactJsx.jsx(Component, props));
      for (let i = 0; i < 40 && !err && !box.firstElementChild; i++) await sleep(25);
      if (ready) for (let i = 0; i < 20 && !err && !ready(box); i++) await sleep(100);
      return err || !box.firstElementChild ? "" : await cardHtml(box);
    } catch { return ""; } finally {
      try { root.unmount(); } catch {}
      box.remove();
    }
  }
  const slotCache = new Map(); // 格子內容 → HTML
  const STACK_MAX = 32; // 遊戲 v1.3.5519 起製作裝備帶製作者名字，一格最多 22 個數字（以前 10 個）
  const parseStack = (sig) => { try { const s = JSON.parse(sig); return Array.isArray(s) && s.length >= 2 && s.length <= STACK_MAX && s.every(Number.isFinite) ? s : null; } catch { return null; } };
  /** list＝格子內容（JSON）或 "empty:名稱"（空格）；回 { 內容: HTML }，畫不出來的是空字串。 */
  async function itemSlots(list) {
    const g = window.__rajaGame, out = {};
    if (!g || !g.itemSlot || !Array.isArray(list)) return { error: "這一版遊戲讀不到道具圖示" };
    const todo = list.filter((x) => typeof x === "string" && x.length <= 300).slice(0, 120);
    const one = async (sig) => {
      if (!slotCache.has(sig)) {
        const empty = sig.startsWith("empty:"), stack = empty ? undefined : parseStack(sig);
        const html = !empty && (!stack || !g.item(stack[0])) ? "" : await renderOnce(g.itemSlot, { where: "pet", index: 0, stack, label: empty ? sig.slice(6) : undefined, onTap() {}, onHover() {} });
        if (!html) { out[sig] = ""; return; }
        if (slotCache.size > 600) slotCache.clear();
        slotCache.set(sig, html);
      }
      out[sig] = slotCache.get(sig);
    };
    for (let i = 0; i < todo.length; i += 12) await Promise.all(todo.slice(i, i + 12).map(one));
    return { slots: out };
  }
  /** 滑鼠移到格子上的卡片：裝備跟遊戲一樣比較身上同部位那件，其他道具用道具卡片。 */
  async function itemHover(sig, slot) {
    const g = window.__rajaGame, stack = parseStack(sig);
    if (!g || !stack) return { error: "讀不到道具內容" };
    let html = "";
    if (stack.length >= 3 && g.gearCard) {
      let compare, worn;
      try {
        worn = invNow().equip;
        const def = g.item(stack[0]);
        const at = (g.gearSlotsOfItem ? g.gearSlotsOfItem(def) : g.gearSlotsOf(def.wearAble))[0], other = at === undefined ? undefined : worn[at];
        if (other && slot !== "equip" && JSON.stringify(other) !== sig) compare = other;
      } catch {}
      html = await renderOnce(g.gearCard, { dense: true, stack, ...(compare ? { compare } : {}), ...(Array.isArray(worn) ? { worn } : {}) });
      if (!html) html = await renderOnce(g.gearCard, { dense: true, stack });
    }
    if (!html) html = await renderOnce(g.itemCard, { stack });
    return html ? { html } : { error: "讀不到道具內容" };
  }
  /** 角色立繪（遊戲背包中間那張）：遊戲畫得出來就是全身圖，不然是頭像。 */
  async function itemFigure() {
    const g = window.__rajaGame, c = (() => { try { return g.state().character; } catch { return null; } })();
    if (!c || !g.heroFigure) return { html: "" };
    const equip = (() => { try { return invNow().equip || []; } catch { return []; } })();
    return { html: await renderOnce(g.heroFigure, { height: 150, equipKey: equip.map((e) => (e ? e.join(".") : "")).join("|"), gender: c.gender ?? 1, face: c.face ?? 0 },
      (box) => box.querySelector('[data-hero-figure="scene"] img')) };
  }
  Object.defineProperty(window, "__rajaPetItems", { value: Object.freeze({ slots: itemSlots, hover: itemHover, figure: itemFigure, style: chatCardStyle }) });
  /** 遊戲的樣式（含字型、底圖，網址都換成 data:）。 */
  async function chatCardStyle() {
    let css = "";
    for (const sheet of document.styleSheets) {
      try { css += [...sheet.cssRules].map((r) => r.cssText).join("\n") + "\n"; } catch {} // 別的網站的樣式（Google 字型）讀不到就算了
    }
    if (!css) return { error: "讀不到遊戲的樣式" };
    return { css: await inlineUrls(css), cls: document.documentElement.className };
  }
  Object.defineProperty(window, "__rajaPetChat", { value: Object.freeze({ send: chatSend, extras: chatExtras, emote: chatEmote, say: chatSay, item: chatItem, label: itemLabel, itemDetail: chatItemDetail, cardAct: chatCardAct, cardStyle: chatCardStyle, cardClose: chatCardClose }) });

  // ---------- 交給 preload ----------
  let postTimer = 0;
  function post() {
    postTimer = 0;
    // 經驗 %（遊戲視窗標題用）：遊戲自己的經驗條算法，找不到就不放
    try {
      const c = S.character, f = window.__rajaGame && window.__rajaGame.expProgress;
      const x = c && f && typeof c.level === "number" && typeof c.exp === "number" ? f(c.level, c.exp) : null;
      S.expPct = x && x.needed > 0 ? Math.min(100, Math.floor((x.current / x.needed) * 10000) / 100) : undefined;
    } catch { S.expPct = undefined; }
    // 這個帳號的角色格（遊戲選角畫面那份 account.characters，最多 4 格）：桌寵管理點名稱可以選要開哪一隻（使用者 2026-12-06）
    try {
      const st = window.__rajaGame && window.__rajaGame.state();
      const cs = st && st.account && st.account.characters;
      if (Array.isArray(cs)) S.roster = cs.slice(0, 4).map((c) => ({ id: String(c.id), name: String(c.name || ""), cls: String(c.classId || ""), lv: c.level | 0, ds: c.ds | 0 }));
      S.charId = (st && st.character && st.character.id) || undefined;
      // 維護預告（遊戲 ops 封包的 maint，start／end 是毫秒時間）：主程式看到剩 1 分鐘就全部回城掛生產（使用者 2026-12-08）
      const mt = st && st.maintenance;
      S.maint = mt && typeof mt.start === "number" ? { start: mt.start, end: mt.end, active: !!mt.active, text: String(mt.text || "") } : undefined;
    } catch {}
    try { S.breath = breathStatus(); } catch { S.breath = undefined; }
    try { S.tower = towerStatus(); } catch { S.tower = undefined; }
    try { S.treasure = treasureStatus(); } catch { S.treasure = undefined; }
    window.postMessage({ __rajaPet: JSON.parse(JSON.stringify(S)) }, location.origin);
  }
  function schedulePost() {
    if (!postTimer) postTimer = setTimeout(post, 300);
  }

  // ---------- 自動補給、自動合成 ----------
  // 用 game-patch.js 接出來的遊戲函式（window.__rajaGame）做事：跟玩家按傳送、商店「快速補給」、背包「合成」一樣的流程。
  // 設定由主程式（設定視窗）送來；玩家把遊戲視窗叫出來看著的時候不動作，免得跟玩家搶。
  let AUTO = null; // { supply:{enabled,town,hpMin,hpTo,mpMin,mpTo,ammoMin,ammoTo}, fuse:[{enabled,count}×3] }
  let watching = false;
  let busy = false;
  // 停止練功：PAUSED＝主程式說停；pauseTownDone＝停下後已經回過主城（之後玩家自己出城就不再拉回）；resumePending＝按了開始，等著回去打
  let PAUSED = false, pauseTownDone = false, resumePending = false, resumeAt = 0;
  // 練生活技能模式：LIFE_ONLY＝主程式說只練生活技能；lifeTownPending＝剛切過來，還沒回過主城
  let LIFE_ONLY = false, lifeTownPending = false;
  let nextSupplyAt = 0, nextFuseAt = 0;
  let supplyError = "";
  let supplyResumeMode;
  // 補給要先走到賣那樣東西的商人旁邊、商店打開了才買（使用者 2026-11-21：站在原地就買像外掛），所以走路、NPC 視窗那幾個也是必要的
  const SUPPLY_NEED = ["joinRoom", "store", "invView", "state", "quickPotion", "potionKinds", "countHp", "countMp", "net", "towns",
    "talkNpc", "currentTown", "npcSheet", "npcList"];
  const FUSE_NEED = ["store", "invView", "state", "fuseCandidates", "fuseExclude", "fusePick", "rng", "fuse", "tracked"];
  const TIER_NAMES = ["普通→稀有", "稀有→高級", "高級→史詩"];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const G = () => window.__rajaGame;
  const potions = window.RajaPotionSupply;
  const potionCount = (cfg, inv, kind) => {
    const id = potions.selection(kind, cfg?.[`${kind}Item`]);
    return id ? potions.count(inv, id) : kind === "hp" ? G().countHp(inv) : G().countMp(inv);
  };
  // 追蹤的裝備（遊戲 v1.3.5446 起：圖鑑裡「追蹤」某種裝備，自動賣、分解、合成都不碰）；舊版遊戲沒有＝空的
  function trackedItemsNow() {
    try {
      const g = G(), id = g.state().character && g.state().character.id;
      if (!id) return [];
      if (g.trackedItems) return g.trackedItems(id) || [];
      const list = JSON.parse(localStorage.getItem("idle:tracked-items:" + id) || "[]");
      return Array.isArray(list) ? list.filter(Number.isInteger).slice(0, 20) : [];
    } catch { return []; }
  }
  /** 合成預設不碰的背包格。v1.3.5446 起遊戲多收「追蹤的裝備」：(背包, 追蹤詞綴, 追蹤裝備, 稀有度)；舊版 (背包, 追蹤詞綴, 稀有度) */
  function fuseSkipOf(bag, tracked, tier) {
    const g = G();
    return g.fuseExclude.length >= 4 ? g.fuseExclude(bag, tracked, trackedItemsNow(), tier) : g.fuseExclude(bag, tracked, tier);
  }
  const has = (keys) => { const g = G(); return !!g && keys.every((k) => g[k] !== undefined); };
  const log = (text, level = "info") => window.postMessage({ __rajaPetLog: { text, level } }, location.origin);
  const invNow = () => { const g = G(); const raw = g.store.getState().inventory; return raw ? g.invView(raw) : null; };
  async function waitFor(pred, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (pred()) return true;
      await sleep(250);
    }
    return false;
  }
  const errText = (e) => (e && (e.code || e.message)) || String(e);
  /** 跟伺服器要東西最多等 ms；斷線時遊戲的 promise 可能永遠不回，會讓 busy 一直卡著、之後都不再檢查藥水。 */
  const timed = (p, ms, what) => new Promise((resolve, reject) => {
    let done = false;
    Promise.resolve(p).then((v) => { done = true; resolve(v); }, (e) => { done = true; reject(e); });
    setTimeout(() => Promise.resolve().then(() => { if (!done) reject(new Error(`${what}等太久沒有回應`)); }), ms);
  });

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || !e.data.__rajaPetCmd) return;
    const c = e.data.__rajaPetCmd;
    if (c.type === "settings") {
      if (offlineLifeJob) return; // 離線生產交接期間凍結自動設定，避免隊伍或補給拉走角色。
      AUTO = c.settings || null;
      if (!S.lastHuntMap && c.lastHuntMap && typeof c.lastHuntMap.id === "string") S.lastHuntMap = c.lastHuntMap;
      // 遊戲視窗開著也照常掛機（使用者 2026-11-23：開遊戲畫面就停止掛機不好，要停由玩家用右鍵「停止目前所有動作」）。
      // watching 留著但一律 false，原本「看著遊戲就暫停」的判斷都不再生效
      watching = false;
      nextSupplyAt = 0; // 儲存設定或收起遊戲後，不沿用之前失敗的等待時間
      supplyError = "";
      nextFuseAt = 0;
      nextReviveAt = 0;
      // 停止練功（遊戲視窗上方「停止練功／開始練功」按鈕）：停下時回主城一次；按開始就回去打，順便取消倒下太多次的休息
      const paused = !!(AUTO && AUTO.paused);
      if (paused && !PAUSED) { pauseTownDone = false; resumePending = false; }
      if (!paused && PAUSED) { resumePending = true; resumeAt = 0; reviveHoldUntil = 0; }
      PAUSED = paused;
      // 休息中把「頻繁倒下先休息」取消勾選：馬上結束休息、回去打
      if (AUTO && AUTO.revive && AUTO.revive.rest === false && reviveHoldUntil > Date.now()) { reviveHoldUntil = 0; if (!PAUSED) resumePending = true; resumeAt = 0; }
      TRADE = (AUTO && AUTO.trade) || null;
      // 生活技能關掉：如果正在做就叫遊戲停
      // 組隊練功中先不練生活技能（2026-11-23 實測：隊長一進練功房，生活技能就把它拉回主城，隊伍出不了門）；解散後自動接著練
      // 練功設定選「練生活技能」（LIFE_ONLY，使用者 2026-11-25）：不管組隊，待在主城練；不回練功地圖、不跟隊伍出門
      const lifeOnly = !!(AUTO && AUTO.lifeOnly);
      if (lifeOnly && !LIFE_ONLY) lifeTownPending = true;
      LIFE_ONLY = lifeOnly;
      if (LIFE_ONLY) resumePending = false;
      const lifeOn = !!(AUTO && AUTO.life && AUTO.life.enabled) && (LIFE_ONLY || !(AUTO && AUTO.team));
      if (!lifeOn && LIFE_ON) lifeStopPending = true;
      LIFE_ON = lifeOn;
      nextLifeAt = 0;
      const team = (AUTO && AUTO.team) || null;
      // room（隊長換房間）、dest（主程式轉來的隊長公開房）變了只換內容，不算重新開始組隊
      // 組隊中換地圖也一樣（mapId/mapName/mob 跟著 room.rev 一起變，由 rev 觸發隊長換房）
      const core = (t) => t && JSON.stringify({ ...t, room: undefined, dest: undefined, handover: undefined, mapId: undefined, mapName: undefined, mob: undefined, bossFirst: undefined, treasureSkip: undefined });
      const restart = core(team) !== core(TEAM);
      const travelChanged = !restart && !!team && !!TEAM && teamTravelKey(team) !== teamTravelKey(TEAM);
      TEAM = team;
      if (restart) {
        leaderPub = null;
        leaderPrivRev = (team && team.room && team.room.rev) || 0;
        // 轉移隊長：新隊長沿用全隊正在用的公開房，不另外找房
        const hd = team && team.role === "leader" && team.handover && team.handover.dest;
        if (hd) leaderPub = { rev: leaderPrivRev, mapId: hd.mapId, no: hd.no, code: hd.code };
        teamStartAt = Date.now();
        nextTeamAt = 0;
        teamInvited = {};
        teamWentTown = false;
        // 組隊練功一律開自動戰鬥（使用者 2026-11-22：進地圖後沒馬上開打——在主城時自動戰鬥是關的，原本照「開始組隊時的樣子」恢復就一直關著）
        if (team) teamAutoMode = "auto";
        teamAutoDone = false;
      }
      if (travelChanged) {
        nextTeamAt = 0;
        leaderPrivRev = -1;
        teamStartAt = 0; // 已按套用換位置，不再等待初次組隊的兩分鐘。
        teamTravelPending = true;
        setTimeout(autoTick, 0);
      }
    }
  });

  function townInfo(mapId) {
    const t = (G().towns || []).find((x) => x.mapId === mapId);
    return t ? { mapId: t.mapId, name: t.name, nation: t.nation, shops: new Set((t.npcs || []).flatMap((n) => n.shops || [])) } : undefined;
  }

  /** 要不要回城補給：任一種低於門檻（門檻填 0 就是不看這一種）。回傳不夠的說明，夠就回傳空陣列。 */
  function lacking(cfg, inv) {
    const g = G(), out = [];
    const hp = potionCount(cfg, inv, "hp"), mp = potionCount(cfg, inv, "mp");
    if (cfg.hpMin > 0 && hp < cfg.hpMin) out.push(`${potions.name("hp", cfg.hpItem)} ${hp}`);
    if (cfg.mpMin > 0 && mp < cfg.mpMin) out.push(`${potions.name("mp", cfg.mpItem)} ${mp}`);
    const ammo = ammoCount(inv);
    if (cfg.ammoMin > 0 && ammo && ammo.n < cfg.ammoMin) out.push(`${ammo.name} ${ammo.n}`);
    return out;
  }
  /** 彈藥：弓用箭（遊戲說箭不會消耗，沒有才需要買）、投擲武器用身上那一疊。沒用這兩種就是 undefined。 */
  function ammoCount(inv) {
    const g = G();
    const weaponId = S.gear[2];
    const weaponSlot = inv.equip.findIndex((s) => s && s[0] === weaponId);
    if (g.countThrown && weaponSlot >= 0 && g.countThrown(inv) > 0) return { kind: "thrown", n: g.countThrown(inv), name: "投擲武器", slot: weaponSlot };
    if (g.countArrow && g.quickArrow && S.gear[3]) return { kind: "arrow", n: g.countArrow(inv), name: "箭" };
    return undefined;
  }

  const randMs = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const STUCK_MS = 10000; // 走去商人時，站著不動這麼久就放棄

  /** 用小地圖下方「NPC」清單的自動導航走到這間店（shop 編號）的商人旁邊，等遊戲把商店打開
   *  （跟玩家按 NPC 清單那一項一樣：遊戲自己找路、走過去、到了才開）。 */
  async function walkToShop(shop, patient = false) {
    const g = G();
    const area = g.currentTown();
    if (!area) throw new Error("還沒進到主城，沒辦法去找商人");
    const fnOf = { kind: "shop", shop };
    // 這個主城裡賣這間店東西的商人：NPC 清單那位排第一，其他也賣的排後面（被擋住時可以換一位）
    const first = g.npcList().find((e) => e.fn.kind === "shop" && e.fn.shop === shop && e.npcIndex !== undefined);
    const indexes = first ? [first.npcIndex] : [];
    if (g.npcFunctions) area.npcs.forEach((n, i) => {
      try { if (!indexes.includes(i) && (g.npcFunctions(n) || []).some((f) => f.kind === "shop" && f.shop === shop)) indexes.push(i); } catch {}
    });
    if (!indexes.length) throw new Error("NPC 清單裡找不到賣這樣東西的商人");
    // 採集中遊戲不會移動（2026-12-04 實測 v1.3.4230：點 NPC 只顯示「走向…」，人站著不動，補給報「走不到」）。
    // 先停採集；生活技能下一輪會自己接回去。
    if (charNow()?.gat) {
      await timed(g.net.request({ op: "gather", skill: 0 }), 20000, "停止採集");
      log("商店：先停下採集再去找商人");
      await sleep(1000);
    }
    // 新版進房後要等場景載完、遊戲送出 loaded，伺服器才接受移動；之前送的 move 會被吃掉
    // （2026-12-04 實測：打怪回雷諾斯市 1.5 秒就點商人，人不動，10 秒後報「走不到煉金術士」，再點一次就走了）。
    await waitFor(() => !g.state().sceneLoading, 20000);
    await sleep(500);
    const nameOf = (i) => String(area.npcs[i].name || "").split("/")[0] || "商人";
    const openNpc = () => g.npcSheet.getState().open?.npc;
    const opened = indexes.find((i) => openNpc() === area.npcs[i]);
    if (opened !== undefined) return nameOf(opened);
    g.npcSheet.getState().close();
    await sleep(randMs(800, 2000));
    const tryNpc = async (i) => {
      g.talkNpc(i, fnOf);
      // 走得動就一直等到商店打開（最多 45 秒）；站著 10 秒都沒動＝找不到路或被擋住，放棄（使用者 2026-11-22：不要一直卡著）
      let last = g.selfPos && g.selfPos(), movedAt = Date.now(), moved = false, reclicked = false;
      const start = Date.now();
      const done = await waitFor(() => {
        if (openNpc() === area.npcs[i]) return true;
        const p = g.selfPos && g.selfPos();
        if (p && last && (p[0] !== last[0] || p[1] !== last[1])) { last = p; movedAt = Date.now(); moved = true; }
        // 一步都還沒動：像玩家一樣再點一次（第一次的移動可能在場景載完前送出被吃掉）
        if (!moved && !reclicked && Date.now() - start > 4000) { reclicked = true; try { g.talkNpc(i, fnOf); } catch {} }
        return Date.now() - movedAt > STUCK_MS || Date.now() - start > 45000;
      }, 46000);
      if (done && openNpc() === area.npcs[i]) {
        log(`商店：走到「${nameOf(i)}」旁邊`);
        await sleep(randMs(1000, 2500)); // 打開商店後看一下再買
        return true;
      }
      if (!S.town) throw new Error("走去商人的途中離開了主城");
      return false;
    };
    // 走去最近的那位；10 秒走不動就直接換別的主城（buyAnywhere／sellHere 接 unreachable）
    if (await tryNpc(indexes[0])) return nameOf(indexes[0]);
    // 生活技能買材料（patient）：不能換主城，改試同城其他賣這間店的商人，最後再走一次第一位
    // （使用者 2026-11-23 弓手裁縫：連兩次「走不到武器店老闆」，第三次就走到了）
    if (patient) {
      for (const i of [...indexes.slice(1), indexes[0]]) {
        if (!S.town) break;
        g.npcSheet.getState().close();
        await sleep(randMs(1500, 3000));
        if (await tryNpc(i)) return nameOf(i);
      }
    }
    const err = new Error(`走不到「${nameOf(indexes[0])}」旁邊（10 秒沒有走動，可能被擋住或找不到路）`);
    err.unreachable = true;
    throw err;
  }
  function closeShop() {
    try { G().npcSheet.getState().close(); } catch {}
  }

  async function buy(plan, units, what) {
    const g = G();
    if (units <= 0) return;
    await walkToShop(plan.shop, !!plan.patient);
    // 一次買太多可能放不下；伺服器拒絕後縮小數量，絕不丟棄或出售物品。
    let amount = units;
    for (;;) {
      try {
        const result = await timed(g.net.request({ op: "buy", shop: plan.shop, item: plan.itemNo, n: amount }), 30000, "購買");
        if (result?.error) throw new Error(errText(result.error));
        log(`購買：買了${what.replace(/\d+ 份$/, `${amount} 份`)}`);
        await sleep(800);
        return amount;
      } catch (e) {
        if (errText(e) !== "BAG_FULL") throw e;
        if (amount <= 1) throw new Error("背包已滿（BAG_FULL），連一份藥水也放不下，請先整理背包");
        amount = Math.max(1, Math.floor(amount / 2));
      }
    }
  }

  /** 要回去的練功地圖：組隊中＝隊伍的地圖 > 設定指定的 > 現在所在的練功圖 > 最後一次待過的練功圖。 */
  function huntTarget(cfg) {
    const g = G();
    const teamMap = TEAM && TEAM.mapId && g.huntMaps?.find(m => m.id === TEAM.mapId);
    if (teamMap) return { id: teamMap.id, name: teamMap.name };
    const back = cfg?.huntMap || (!S.town && S.mapId) || S.lastHuntMap?.id;
    if (!back) throw new Error("尚未記錄最後狩獵區，請先到狩獵地圖，或在設定中指定地圖");
    if (cfg?.huntMap && (!Array.isArray(g.huntMaps) || !g.huntMaps.some(m => m.id === back))) throw new Error("指定的狩獵地圖目前不在遊戲清單中，請重新選擇");
    const name = g.huntMaps?.find(m => m.id === back)?.name || (S.lastHuntMap?.id === back ? S.lastHuntMap.name : null) || back;
    return { id: back, name };
  }

  // 念咒語復活、出村回練功圖之前都先等一下：5 秒＋隨機 1～10 秒（使用者 2026-11-21：太快了不像人在按）
  const humanPause = () => sleep(5000 + (1 + Math.floor(Math.random() * 10)) * 1000);

  // ---------- 組隊練功（主程式協調好幾隻桌寵，見 main.js 的「組隊練功」）----------
  // TEAM：{ role:"leader", members:[角色名], mapId, mapName } 或 { role:"member", leader:角色名 }；AUTO.teamLeave＝解散時間（離開隊伍一次）
  // 都用遊戲自己的做法（2026-11-22 讀遊戲程式）：
  //   邀請 party{act:"invite",name}、接受 party{act:"accept"}（收到的邀請在 state.partyAsk {id,from}）、建隊 party{act:"create",open:false}、離隊 party{act:"leave"}
  //   隊長帶隊去私人房＝joinRoom(地圖,{hunt:"private"})，伺服器把房間記在 state.party.destination {from,mapId,code}，隊員收到「隊長出發」
  //   隊員「跟上隊伍」＝joinRoom(destination.mapId,{code})；倒下、補給回來也用同一個 code 回到同一間
  let TEAM = null, teamStartAt = 0, nextTeamAt = 0, teamInvited = {}, teamWentTown = false, teamAutoMode, teamLeaveDone = 0, teamAutoDone = false;
  let teamTravelPending = false, teamXferSince = 0;
  const teamTravelKey = t => t && JSON.stringify([t.mapId, t.room?.kind, t.room?.no || 0, t.room?.tier || 0, !!t.room?.best, t.room?.rev || 0]);
  const partyNow = () => { try { return G().state().party || null; } catch { return null; } };
  const roomCode = () => { try { const st = G().state(); return st.room && st.room.status === "in" ? st.roomMeta && st.roomMeta.code : undefined; } catch { return undefined; } };
  const myName = () => (S.character && S.character.name) || "";
  // 隊伍正在練功的房間（遊戲「跟上隊伍」按鈕用的同一份 party.destination）。
  // 不限桌寵的「組隊練功」：桌寵重開後 TEAM 清掉了但遊戲裡隊伍還在，隊長回城補給、復活後也要回隊伍那間（使用者 2026-11-22）
  // 公開房組隊（使用者 2026-11-23）：遊戲的「帶隊伍去」只有私人房，隊長自己去公開房時遊戲不會通知隊員（party.destination 不變）。
  //   所以隊長進了公開房後把房號回報（auto.teamRoom），主程式轉給隊員（TEAM.dest），隊員用遊戲「選擇房間」同樣的 joinRoom(地圖,{hunt:"public",room:房號}) 進去。
  //   TEAM.room＝{ kind:"private" } 或 { kind:"public", no:房號（0＝快速加入）, rev:第幾次指定 }；組隊中隊長換房間 rev 會 +1。
  let leaderPub = null; // 隊長目前帶隊的公開房 { rev, mapId, no, code }
  let leaderPrivRev = 0; // 隊長最近一次開私人房時的 room.rev
  let memberFail = null; // 隊員跟不上公開房 { no:房號, n:連續失敗次數 }
  const teamPublic = () => !!(TEAM && TEAM.room && TEAM.room.kind === "public");
  const roomMetaNow = () => { try { const st = G().state(); return st.room && st.room.status === "in" ? st.roomMeta || null : null; } catch { return null; } };
  /** 現在是不是在 dest 那間：公開房比地圖＋房號，私人房比 code。 */
  function inRoom(dest) {
    if (!dest) return false;
    if (!dest.pub) return roomCode() === dest.code;
    const m = roomMetaNow();
    return !!m && m.vis === 0 && m.no === dest.no && !S.town && S.mapId === dest.mapId;
  }
  const teamDest = () => {
    if (teamPublic()) {
      if (TEAM.role === "leader") return leaderPub ? { pub: true, from: myName(), mapId: leaderPub.mapId, no: leaderPub.no, code: leaderPub.code } : null;
      return TEAM.dest ? { pub: true, from: TEAM.leader, ...TEAM.dest } : null;
    }
    const p = partyNow(); return (p && p.destination) || null;
  };
  /** 讀公開房清單（跟遊戲傳送頁「選擇房間」一樣：listRooms{publicHunts,huntMap,huntAfter}），回 { total, rooms:[[房號,人數]], more }。 */
  async function listPublicRooms(mapId, after) {
    if (!G()?.net || typeof G().net.request !== "function") throw new Error("遊戲連線介面尚未就緒，請更新桌寵並重新開啟遊戲");
    const r = await timed(G().net.request({ op: "listRooms", publicHunts: true, ...(mapId ? { huntMap: mapId } : {}), ...(after ? { huntAfter: after } : {}) }), 20000, "讀公開房");
    if (!r || r.op !== "rooms" || !r.huntCounts) throw new Error("遊戲沒有回公開房清單");
    const counts = new Map(r.huntCounts);
    const m = roomMetaNow();
    return { total: counts.get(mapId) || 0, rooms: (r.huntRooms || []).map((x) => [x[0], x[1]]), more: r.huntMore === true, max: 16,
      here: m && m.vis === 0 && S.mapId === mapId ? m.no : null };
  }
  Object.defineProperty(window, "__rajaPetRooms", { value: Object.freeze({
    list: (mapId, after) => listPublicRooms(String(mapId || ""), Number(after) || 0).catch((e) => ({ error: errText(e) })),
  }) });
  /** 進公開房：no＝房號，0／沒有＝快速加入（遊戲幫你挑一間）。回傳進到的房號。 */
  async function enterPublic(mapId, no, name) {
    const g = G();
    const go = () => timed(g.joinRoom(mapId, { hunt: "public", ...(no ? { room: no } : {}) }), 30000, "進公開房");
    let err = await go();
    // 剛進過一次房（例如原本的房間已解散）馬上再進，伺服器會回「操作太頻繁了」：等幾秒再試一次（2026-11-24 卡在一直回同一間）
    if (err && /頻繁/.test(String(err))) { await sleep(randMs(5000, 8000)); err = await go(); }
    if (err) throw new Error(`進不了「${name}」公開房${no ? ` ${no}` : ""}（${err}）`);
    if (!(await waitFor(() => { const m = roomMetaNow(); return !!m && m.vis === 0 && !S.town && S.mapId === mapId; }, 20000))) throw new Error(`等太久還沒進到「${name}」公開房`);
    await sleep(1000);
    const m = roomMetaNow();
    return { no: m && m.no, code: m && m.code };
  }
  /** 自動挑人數最多、還擠得下全隊的公開房（使用者 2026-11-23）。回房號清單（多的在前），沒有就空陣列。 */
  async function bestPublicRooms(mapId, size, skip) {
    const all = [];
    let after = 0;
    for (let page = 0; page < 10; page++) {
      const r = await listPublicRooms(mapId, after);
      all.push(...r.rooms);
      if (!r.more || !r.rooms.length) break;
      after = r.rooms[r.rooms.length - 1][0];
      await sleep(randMs(300, 700));
    }
    // 遊戲 2026-11-24 起有分流：別的分流的房間進去要切分流，隊伍（在原本的分流上）就散了 → 同分流的房間排前面（遊戲「快速加入」也是先找同分流）
    const g = G(), line = (no) => { try { const v = g.lines.view; return v.count > 1 ? g.roomLine(no, v.count) : 0; } catch { return 0; } };
    let self = 0; try { self = g.lines.view.self || 0; } catch {}
    return all.filter(([no, n]) => no !== skip && n + size <= 16)
      .sort((a, b) => (line(a[0]) === self ? 0 : 1) - (line(b[0]) === self ? 0 : 1) || b[1] - a[1]);
  }
  /** 隊長帶隊去公開房（TEAM.room 指定的那間；滿了／沒了就快速加入），記下房號給主程式轉給隊員。 */
  async function leaderToPublic(team, skip) {
    const want = team.room, name = team.mapName || team.mapId;
    let got;
    if (want.best) {
      const size = (team.members || []).length + 1;
      let list = [];
      try { list = await bestPublicRooms(team.mapId, size, skip || want.skip); } catch (e) { log(`組隊：讀不到公開房（${errText(e)}），改快速加入`, "warn"); }
      for (const [no, n] of list.slice(0, 3)) {
        try {
          log(`組隊：帶隊伍去「${name}」人最多的公開房 ${no}（${n} 人，全隊 ${size} 人）`);
          got = await enterPublic(team.mapId, no, name);
          break;
        } catch (e) { log(`組隊：${errText(e)}，換下一間`, "warn"); await sleep(randMs(1000, 2000)); }
      }
      if (!got) {
        if (!list.length) log(`組隊：「${name}」沒有擠得下全隊 ${size} 人的公開房，改快速加入`, "warn");
        got = await enterPublic(team.mapId, 0, name);
      }
    } else try {
      log(`組隊：帶隊伍去「${name}」${want.no ? `公開房 ${want.no}` : "公開房（快速加入）"}`);
      got = await enterPublic(team.mapId, want.no || 0, name);
    } catch (e) {
      if (!want.no) throw e;
      log(`組隊：${errText(e)}，改快速加入`, "warn");
      got = await enterPublic(team.mapId, 0, name);
    }
    leaderPub = { rev: want.rev || 0, mapId: team.mapId, no: got.no, code: got.code };
    restoreAuto(teamAutoMode);
    schedulePost();
    log(`組隊：已進「${name}」公開房 ${got.no ?? ""}，隊員會跟上`);
  }
  async function partyReq(body) {
    const g = G();
    // 遊戲 2026-11-24 起有分流：隊伍在別的分流時，遊戲自己的組隊函式會先切過去再接受／加入（直接送封包會回 PARTY_NONE）。
    // 它成功回 null、失敗回錯誤文字；切分流要連線重來，所以時間放寬
    if (g.partyAct && (body.act === "accept" || body.act === "join")) {
      const err = await timed(g.partyAct(body), 45000, "組隊");
      if (err) throw new Error(errText(err));
      return null;
    }
    const r = await timed(g.net.request({ op: "party", ...body }), 20000, "組隊");
    if (r && r.error) throw new Error(errText(r.error));
    return r;
  }
  /** 自動戰鬥恢復成 mode：auto＝開（用 setAuto，manual 時也能直接開；toggleAuto 從 manual 會切成 locked＝關），locked＝關。 */
  function restoreAuto(mode) {
    const g = G();
    const now = g.state().auto && g.state().auto.mode;
    if (mode === "auto" && now !== "auto") g.net.post({ op: "setAuto", locked: false });
    else if (mode === "locked" && now === "auto" && g.toggleAuto) g.toggleAuto();
  }
  /** 隊長帶隊伍進私人房（隊員會收到「隊長出發」）。 */
  async function enterPrivate(team) {
    const g = G();
    const name = team.mapName || team.mapId;
    log(`組隊：帶隊伍去「${name}」私人房`);
    const err = await timed(g.joinRoom(team.mapId, { hunt: "private", ...(roomTier(team.room) ? { tier: roomTier(team.room) } : {}) }), 30000, "進私人房");
    if (err) throw new Error(`進不了「${name}」私人房（${err}）`);
    if (!(await waitFor(() => !S.town && S.mapId === team.mapId, 20000))) throw new Error(`等太久還沒進到「${name}」`);
    await sleep(1000);
    restoreAuto(teamAutoMode);
    log(`組隊：已進「${name}」私人房，等隊員跟上`);
  }
  // ---------- 跟隨隊長：用遊戲內建的（使用者 2026-11-30）----------
  //   私人房：隊伍頁的「自動跟隨隊長」（autoFollowSet）。組隊練功時隊員自動打開，解散後恢復原本的開關。
  //     補給、倒下、停止練功…時先關著，不然隊長一換圖就被拉走，藥水買到一半。
  //   公開房：遊戲不通知隊友（「自己去公開房，隊友不會收到通知」），「自動跟隨隊長」不會動 →
  //     改用遊戲隊友欄的「前往」＝joinRoom(隊長所在地圖,{mate:隊長})。
  //   遊戲內建只在隊長換圖時動；補給、倒下復活後回隊伍房間（backToHunt）一律用桌寵自己的。
  //   遊戲的跟不上（房間滿、對方剛好在換房…）才用桌寵自己的房號／房間代碼去跟，免得隊員落單。
  const FOLLOW_KEY = "rajaPet:autoFollowBefore";
  let followHold = false, mateRetryAt = 0;
  // 世界王期間只暫停跟隨，不關閉自動戰鬥、技能條件或補血。
  // 按角色保存，重新載入或斷線重連後仍能恢復；未離開戰場前不恢復。
  function syncWorldBossFollow(g) {
    if (!g?.state || S.status !== "ingame") return false;
    const id = g.state().character?.id;
    if (id === undefined || id === null) return false;
    const key = "rajaPet:worldBossFollowBefore:" + id;
    const raw = localStorage.getItem(key);
    const before = raw ? JSON.parse(raw) : null;
    const meta = roomMetaNow(), s = wbState();
    const hold = wbIn() || wbWant() || !!(before && (!meta || wbBack || s?.phase === WB_ACTIVE));
    if (hold) {
      const prefs = g.upkeepGet?.();
      const native = g.autoFollowStore?.getState();
      const saved = before || {};
      // 可用函式稍晚才接好時，也能在下一輪補記原設定。
      if (!("native" in saved) && native && g.autoFollowSet) saved.native = !!native.on;
      if (!("follow" in saved) && typeof prefs?.follow === "string" && g.upkeepSet) saved.follow = prefs.follow;
      localStorage.setItem(key, JSON.stringify(saved));
      if (native?.on && g.autoFollowSet) g.autoFollowSet(false);
      if (prefs?.follow && g.upkeepSet) g.upkeepSet({ ...prefs, follow: "" });
      return true; // 包括 followHold、解散還原在內，這輪都不得重新打開跟隨。
    }
    if (!before) return false;
    // 仍在載入／重連時保留備份；普通房間確認就緒後才恢復。
    if (!meta) return true;
    if ("native" in before) {
      if (!g.autoFollowStore || !g.autoFollowSet) return true;
      if (before.native) {
        // autoFollowSet(true) 會立即傳送到隊長；只恢復開關，避免戰後被拉去另一張圖。
        g.autoFollowStore.setState({ on: true });
        localStorage.setItem("idle:autoFollowLeader", "1");
      } else if (g.autoFollowStore.getState().on) g.autoFollowSet(false);
    }
    if ("follow" in before) {
      if (!g.upkeepGet || !g.upkeepSet) return true;
      const prefs = g.upkeepGet();
      if (prefs.follow === "") g.upkeepSet({ ...prefs, follow: before.follow });
    }
    localStorage.removeItem(key);
    return true; // 讓原本的組隊管理下輪接手，不在同一輪覆蓋還原值。
  }
  function syncAutoFollow() {
    if (dodgeBusy()) return;
    try { if (syncWorldBossFollow(G())) return; } catch { return; }
    if (offlineLifeJob) return;
    try {
      const g = G();
      if (!AUTO || !g || !g.autoFollowSet || !g.autoFollowStore || S.status !== "ingame") return;
      const on = !!g.autoFollowStore.getState().on, before = localStorage.getItem(FOLLOW_KEY);
      if (!(TEAM && TEAM.role === "member" && !teamPublic())) {
        if (before !== null) { localStorage.removeItem(FOLLOW_KEY); if ((before === "1") !== on) { if (on) g.autoFollowSet(false); else { g.autoFollowStore.setState({ on: true }); localStorage.setItem("idle:autoFollowLeader", "1"); } } }
        return;
      }
      if (before === null) localStorage.setItem(FOLLOW_KEY, on ? "1" : "0");
      const party = partyNow();
      const allow = followHold || (!busy && !PAUSED && !LIFE_ONLY && !S.dead && !reviveHolding() && !wbWant() && !!party && party.leader === TEAM.leader);
      if (allow === on) return;
      if (!allow) return g.autoFollowSet(false);
      // 打開時不叫它馬上跟（autoFollowSet(true) 會），只等隊長下次帶隊：補給、復活後回房間由桌寵自己回（使用者 2026-11-30）
      g.autoFollowStore.setState({ on: true });
      localStorage.setItem("idle:autoFollowLeader", "1");
    } catch {}
  }
  setInterval(syncAutoFollow, 1000);
  const withLeader = () => { const m = roomMetaNow(); return !!m && !S.town && (m.members || []).some((x) => x[1] === TEAM.leader); };
  /** 用遊戲內建的方式跟上隊長；跟上了回 true，沒跟上（或這版遊戲沒有）回 false。 */
  async function followByGame(dest) {
    const g = G();
    if (!TEAM || TEAM.role !== "member") return false;
    if (!dest.pub) {
      const party = partyNow();
      if (!g.autoFollowSet || !party || party.leader !== TEAM.leader) return false;
      followHold = true;
      try { g.autoFollowSet(true); return await waitFor(() => inRoom(dest), 12000); } catch { return false; } finally { followHold = false; }
    }
    if (Date.now() < mateRetryAt) return false;
    const m = (partyNow()?.members || []).find((x) => x[0] === TEAM.leader);
    if (!m || m[4] === 1 || m[3] !== dest.mapId) return false; // 隊長在主城、換房中：照房號回那間等
    try {
      const err = await timed(g.joinRoom(m[3], { mate: TEAM.leader }), 30000, "前往隊長");
      if (!err && (await waitFor(withLeader, 12000))) return true;
      mateRetryAt = Date.now() + 600000; // 這種房間不能用「前往」：10 分鐘內直接照房號跟
      log(`組隊：遊戲的「前往隊長」沒成功（${err || "沒有進到隊長的房間"}），改照房號跟上`, "warn");
    } catch { mateRetryAt = Date.now() + 600000; }
    await sleep(randMs(2000, 3500));
    return false;
  }
  /** 回到隊伍的房間（隊長出發的那間）。隊長回不去（房間沒了）就重開一間私人房。 */
  async function joinTeamRoom(dest, autoMode, what, byGame = false) {
    const g = G();
    if (inRoom(dest)) return;
    if (byGame && (await followByGame(dest))) {
      clearPartyGo();
      await sleep(1000);
      restoreAuto(teamAutoMode);
      log(`${what}，${dest.pub ? "前往隊長的房間" : "自動跟隨隊長"}（${TEAM ? TEAM.leader : dest.from} 帶隊）繼續打`);
      return;
    }
    if (inRoom(dest)) return;
    if (dest.pub) {
      // 公開房：用房號進（跟遊戲「選擇房間」一樣）。隊長回不去（滿了／房間沒了）就另找一間，隊員會跟著換
      try { await enterPublic(dest.mapId, dest.no, dest.mapId); }
      catch (e) {
        if (TEAM && TEAM.role === "leader" && TEAM.mapId) {
          const best = !!(TEAM.room && TEAM.room.best);
          log(`組隊：回不了公開房 ${dest.no}（${errText(e)}），${best ? "改找人最多的別間" : "快速加入別間"}`, "warn");
          // 原本的房間不要再記著：不然換房沒成功（例如操作太頻繁）時，下次又回去試那間已經沒了的房間，一直卡住（使用者 2026-11-24）
          if (leaderPub && leaderPub.no === dest.no && leaderPub.mapId === dest.mapId) { leaderPub = null; schedulePost(); }
          await sleep(randMs(3000, 5000));
          await leaderToPublic({ ...TEAM, room: { kind: "public", no: 0, best, rev: (TEAM.room && TEAM.room.rev) || 0 } }, dest.no);
          return;
        }
        // 隊員連續 2 次進不了：回報給主程式，「自動進人最多的房間」時讓隊長換一間（使用者 2026-11-23：房間滿了／解散了）
        memberFail = memberFail && memberFail.no === dest.no ? { no: dest.no, n: memberFail.n + 1 } : { no: dest.no, n: 1 };
        if (memberFail.n >= 2) schedulePost();
        throw new Error(`跟不上隊伍（${errText(e)}）`);
      }
      if (!inRoom(dest)) throw new Error(`進到的不是隊長的公開房 ${dest.no}`);
    } else {
      const err = await timed(g.joinRoom(dest.mapId, { code: dest.code }), 30000, "跟上隊伍");
      if (err) {
        if (TEAM && TEAM.role === "leader" && TEAM.mapId) { log(`組隊：回不了原本的房間（${err}），重開一間私人房`, "warn"); await enterPrivate(TEAM); return; }
        throw new Error(`跟不上隊伍（${err}）`);
      }
      if (!(await waitFor(() => roomCode() === dest.code, 20000))) throw new Error("等太久還沒進到隊伍的房間");
    }
    clearPartyGo();
    await sleep(1000);
    // 組隊練功中一律開自動戰鬥（倒下前若是關著，autoMode 會是 locked，照它恢復弓手就一直不打：2026-11-22 實測）
    restoreAuto(TEAM ? teamAutoMode : autoMode || teamAutoMode);
    log(`${what}，回到隊伍的房間（${dest.from} 帶隊）繼續打`);
  }
  /** 組隊的人互加好友（遊戲「社交」的加好友；使用者 2026-11-22：先變好友比較好組隊）。每個人只試一次。 */
  const teamFriended = new Set();
  async function ensureFriends(names) {
    const todo = names.filter((n) => n && !teamFriended.has(n));
    if (!todo.length) return;
    let list = [];
    try { const r = await timed(G().net.request({ op: "friends" }), 20000, "好友清單"); list = (r && r.list) || []; } catch {}
    const have = new Set(list.map((f) => f && f[0]));
    for (const n of todo) {
      teamFriended.add(n);
      if (have.has(n)) continue;
      try { await timed(G().net.request({ op: "addFriend", name: n }), 20000, "加好友"); log(`組隊：加 ${n} 為好友`); }
      catch (e) { log(`組隊：加 ${n} 為好友沒成功（${errText(e)}），照樣組隊`, "warn"); }
      await sleep(randMs(600, 1200));
    }
  }
  /** 隊伍要去的房間：伺服器記的 party.destination，或剛收到的「隊長出發」（state.partyGo）。 */
  function teamTarget(st, party, leader) {
    if (party && party.destination) return party.destination;
    const go = st.partyGo;
    return go && go.code && (!leader || go.from === leader) ? go : null;
  }
  /** 關掉「隊長出發」對話框（遊戲自己按「跟上」後也是這樣關；不關會在畫面上留 60 秒）。 */
  function clearPartyGo() {
    try { const st = G().state(); if (st.partyGo && st.setPartyGo) st.setPartyGo(null); } catch {}
  }
  /** 組隊狀態每 5 秒看一次，該做的做一步。 */
  async function teamTick() {
    const g = G();
    if (AUTO && AUTO.teamLeave && AUTO.teamLeave !== teamLeaveDone) {
      teamLeaveDone = AUTO.teamLeave;
      if (partyNow()) { await partyReq({ act: "leave" }); log("組隊：已離開隊伍"); }
    }
    const team = TEAM, me = myName();
    if (!team || !me || S.dead || Date.now() < nextTeamAt) return;
    // 藏寶圖優先（使用者 2026-12-16：組隊頁拉的人在藏寶圖和組隊地圖之間跑來跑去）：有藏寶圖要打時組隊先不帶人走，打完再接回
    // 使用者 2026-12-17：組隊頁按「套用」或藏寶圖打完由主程式接回（team.treasureSkip）＝直接照組隊走，不再等藏寶圖
    if (treasureSkipNow()) { treasureFollowReq = null; treasureHoldUntil = 0; if (teamTreasureHold) { teamTreasureHold = false; log("組隊：照組隊設定直接出發"); } }
    else if (treasureBusyNow()) { if (!teamTreasureHold) { teamTreasureHold = true; log("組隊：藏寶圖進行中，組隊地圖先暫停，打完再回去"); } return; }
    if (teamTreasureHold) { teamTreasureHold = false; log("組隊：藏寶圖結束，回組隊地圖"); }
    const st = g.state(), party = st.party || null;
    // 轉移隊長中：遊戲裡還是舊隊長，先不動（不要以為跟錯隊伍就離隊）
    if (team.handover && Date.now() < team.handover.until && party && party.leader === team.handover.from) return;
    // 已經在「隊長出發」說的那間房（或自己就是隊長）：對話框不用留著
    if (st.partyGo && (roomCode() === st.partyGo.code || st.partyGo.from === me)) clearPartyGo();
    // 開始組隊時已經在隊伍的房間（例如剛復活回來）就不會再進一次房間：這種時候也要把自動戰鬥開起來（每次開始組隊做一次）
    const dest0 = teamDest();
    if (!teamAutoDone && dest0 && inRoom(dest0)) { teamAutoDone = true; restoreAuto(teamAutoMode); }
    await ensureFriends(team.role === "member" ? [team.leader] : team.members || []);
    // 遊戲裡已經是同一隊、只是隊長還在隊上另一隻（例如藏寶圖轉過隊長）：等主程式轉回來，不離隊重組（使用者 2026-12-17，最多等 1 分鐘）
    const samePartyWait = (names) => {
      if (!party || !names.every((n) => party.members.some((m) => m[0] === n))) { teamXferSince = 0; return false; }
      if (!teamXferSince) { teamXferSince = Date.now(); log(`組隊：已經在同一個遊戲隊伍（隊長 ${party.leader}），等隊長轉過來，不重新組隊`); }
      return Date.now() - teamXferSince < 60000;
    };
    if (team.role === "member") {
      if (party && party.leader !== team.leader && samePartyWait([me, team.leader])) return;
      if (party && party.leader !== team.leader) { await partyReq({ act: "leave" }); log(`組隊：先離開原本 ${party.leader} 的隊伍`); return; }
      teamXferSince = 0;
      if (!party) {
        if (st.partyAsk && st.partyAsk.from === team.leader) {
          await sleep(randMs(1000, 3000));
          await partyReq({ act: "accept" });
          try { st.setPartyAsk && st.setPartyAsk(null); } catch {}
          log(`組隊：加入 ${team.leader} 的隊伍`);
          return;
        }
        if (!S.town && !teamWentTown) {
          teamWentTown = true;
          const own = (g.towns || []).find((t) => t.nation === S.nation);
          const town = (AUTO.supply && AUTO.supply.town && townInfo(AUTO.supply.town)) || (own && townInfo(own.mapId));
          if (town) {
            log(`組隊：回「${town.name}」等 ${team.leader} 邀請`);
            const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
            if (err) throw new Error(`回不了主城（${err}）`);
          }
        }
        return;
      }
      // 公開房：只跟主程式轉來的隊長房號（party.destination 可能還是之前私人房的）
      const dest = teamPublic() ? teamDest() : teamTarget(st, party, team.leader);
      if (dest && (!team.mapId || dest.mapId === team.mapId) && !inRoom(dest)) {
        await sleep(randMs(2000, 5000));
        if (teamTravelKey(TEAM) !== teamTravelKey(team)) return;
        await joinTeamRoom(dest, teamAutoMode, `組隊：跟上 ${dest.from}`, true);
      }
      return;
    }
    if (team.role === "leader") {
      if (party && party.leader !== me && (team.members || []).includes(party.leader) && samePartyWait([me])) return;
      if (party && party.leader !== me) { await partyReq({ act: "leave" }); log(`組隊：先離開 ${party.leader} 的隊伍，自己當隊長`); return; }
      teamXferSince = 0;
      if (!party) { await partyReq({ act: "create", open: false }); log("組隊：建立隊伍"); return; }
      const inParty = new Set(party.members.map((m) => m[0]));
      const missing = (team.members || []).filter((n) => !inParty.has(n));
      for (const n of missing) {
        if (Date.now() < (teamInvited[n] || 0)) continue;
        teamInvited[n] = Date.now() + 20000;
        try { await partyReq({ act: "invite", name: n }); log(`組隊：邀請 ${n}`); }
        catch (e) { log(`組隊：邀請 ${n} 沒成功（${errText(e)}），20 秒後再試`, "warn"); }
        await sleep(randMs(800, 1500));
      }
      if (teamPublic()) {
        const rev = team.room.rev || 0;
        // 重開桌寵自動接回／加隊員重新開始時，人已經在這張圖的公開房（指定的那間或快速加入）就直接沿用，不重新進房
        const m = roomMetaNow();
        if (!leaderPub && m && m.vis === 0 && !S.town && S.mapId === team.mapId && (!team.room.no || m.no === team.room.no) && m.no !== team.room.skip) {
          leaderPub = { rev, mapId: team.mapId, no: m.no, code: m.code };
          schedulePost();
          log(`組隊：已經在「${team.mapName || team.mapId}」公開房 ${m.no}，隊員會跟上`);
          return;
        }
        if (!leaderPub || leaderPub.rev !== rev || leaderPub.mapId !== team.mapId) {
          // 第一次出發等大家進隊（同私人房）；組隊中換房間就直接去
          if (!leaderPub && missing.length && Date.now() - teamStartAt < 120000) return;
          await humanPause();
          if (teamTravelKey(TEAM) !== teamTravelKey(team)) return;
          await leaderToPublic(team);
          return;
        }
        const dest = teamDest();
        if (!inRoom(dest)) await joinTeamRoom(dest, teamAutoMode, "組隊：隊長");
        return;
      }
      // 組隊中隊長從公開房換回私人房：重開一間私人房（隊員照遊戲「跟上隊伍」過來）
      const privRev = (team.room && team.room.rev) || 0;
      if (party.destination && (party.destination.mapId !== team.mapId || privRev !== leaderPrivRev || (roomCode() === party.destination.code && (roomMetaNow()?.tier || 0) !== roomTier(team.room)))) {
        await humanPause();
        if (teamTravelKey(TEAM) !== teamTravelKey(team)) return;
        await enterPrivate(team);
        leaderPrivRev = privRev;
        return;
      }
      if (!party.destination) {
        // 等大家都進隊（最多 2 分鐘，沒到齊也先出發，晚到的之後收到邀請、跟上）
        if (missing.length && Date.now() - teamStartAt < 120000) return;
        await humanPause();
        if (teamTravelKey(TEAM) !== teamTravelKey(team)) return;
        await enterPrivate(team);
        leaderPrivRev = privRev;
        return;
      }
      if (roomCode() !== party.destination.code) await joinTeamRoom(party.destination, teamAutoMode, "組隊：隊長");
    }
  }
  /** 轉移隊長：跟遊戲組隊頁「管理 → 轉移隊長」一樣送 party{act:"transfer",name}。遊戲裡還沒有隊伍就不用轉（新隊長會自己建隊）。 */
  async function partyTransfer(name) {
    try {
      if (S.status !== "ingame") return { error: "現在的隊長還沒連上遊戲" };
      const party = partyNow();
      if (!party) return {};
      if (party.leader === name) return {};
      if (party.leader !== myName()) return { error: `遊戲裡的隊長現在是 ${party.leader}` };
      if (!party.members.some((m) => m[0] === name)) return { error: `${name} 還沒進到遊戲隊伍，等他加入再轉` };
      await partyReq({ act: "transfer", name });
      await waitFor(() => { const p = partyNow(); return !p || p.leader === name; }, 10000);
      log(`組隊：隊長交給 ${name}`);
      return {};
    } catch (e) { return { error: errText(e) }; }
  }
  Object.defineProperty(window, "__rajaPetParty", { value: Object.freeze({ transfer: partyTransfer }) });
  function teamState() {
    const party = partyNow();
    if (!TEAM) return party ? `在 ${party.leader} 的隊伍（沒有用桌寵組隊）` : "";
    const dest = teamDest();
    const here = inRoom(dest);
    const kind = dest && dest.pub ? `公開房 ${dest.no ?? ""}` : "私人房";
    if (TEAM.role === "leader") {
      if (!party) return "隊長：建立隊伍中";
      const n = party.members.length;
      return dest ? `隊長：${here ? "在" : "回"}「${TEAM.mapName || dest.mapId}」${kind}，隊伍 ${n} 人` : `隊長：邀請隊員中（${n}/${(TEAM.members || []).length + 1}）`;
    }
    if (!party) return `隊員：等 ${TEAM.leader} 邀請`;
    return dest ? (here ? `隊員：在 ${TEAM.leader} 的${kind}` : `隊員：跟上 ${TEAM.leader}（${kind}）中`) : `隊員：已入隊，等 ${TEAM.leader} 出發`;
  }

  // ---------- 指定交易（主程式協調兩隻桌寵，見 main.js 的物品欄視窗）----------
  // TRADE：{ id, role:"give", to:角色名, items:[{slot, sig}], gold } 或 { id, role:"take", from:角色名, count, gold, meet:{mapId,code}|null }
  // 跟玩家自己交易一樣（遊戲 vK()／VA()）：要在同一間房、雙方 Lv25 以上、5 格內；tradeAsk{to:對方 id} → 對方 tradeAnswer{accept} →
  // tradeSet{slots:背包格,gold} → 雙方 tradeOk{ok:true} → 收到 trade{end:1} 成交。給的一方先回主城，收的一方用房號 joinRoom 進同一間、走過去。
  let TRADE = null, tradeStatus = null;
  const tradeDone = {};
  const TRADE_END = ["交易取消", "交易成功", "對方拒絕了交易", "想要交易的物品被使用掉了", "背包放不下，交易取消", "金幣不夠，交易取消", "距離太遠，交易已取消",
    "交易一方已達每日成交額度（直接交易與交易所共用）", "新帳號前 48 小時有成交額度限制", "交易一方帳號未滿 48 小時，淨收金幣的一方須提供道具"];
  const setTradeStep = (id, step, extra = {}) => { tradeStatus = { id, step, at: Date.now(), ...extra }; schedulePost(); };
  const memberByName = (name) => { try { return (G().state().roomMeta?.members || []).find((m) => m[1] === name) || null; } catch { return null; } };
  const posOf = (id) => { try { const e = G().world.entities.get(id); return e ? [e[2], e[3]] : null; } catch { return null; } };
  function isNear(id) {
    const a = G().selfPos && G().selfPos(), b = posOf(id);
    return !!a && !!b && Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 4; // 遊戲要 5 格內，留一格餘裕
  }
  /** 走到對方旁邊；try＝第幾次（旁邊被人站住就換一個方向的空位）。 */
  function walkNextTo(id, tryNo = 0) {
    const a = G().selfPos && G().selfPos(), b = posOf(id);
    if (!a || !b) return;
    const side = a[0] <= b[0] ? -1 : 1;
    const offs = [[side, 0], [0, -1], [0, 1], [-side, 0], [side * 2, 0], [side, -1], [side, 1]];
    const [dx, dy] = offs[tryNo % offs.length];
    G().net.post({ op: "move", x: b[0] + dx, y: b[1] + dy });
  }
  async function tradeReq(body) {
    const r = await timed(G().net.request(body), 20000, "交易");
    if (r && r.error) throw new Error(errText(r.error));
    return r;
  }
  const rawBag = () => { try { return G().store.getState().inventory?.b || []; } catch { return []; } };
  /** 選的物品現在在背包第幾格（選完到交易之間可能撿東西、合成而換格子，用物品內容比對）。 */
  function resolveSlots(items) {
    const bag = rawBag(), used = new Set();
    return items.map((it) => {
      const same = (i) => bag[i] && bag[i].length && JSON.stringify(bag[i]) === it.sig && !used.has(i);
      const i = same(it.slot) ? it.slot : bag.findIndex((_, k) => same(k));
      if (i < 0) throw new Error(`「${it.name || "物品"}」已經不在背包裡了`);
      used.add(i);
      return i;
    });
  }
  /** 交易挑人最少的主城（使用者 2026-11-23：回城被人群擋住走不到對方旁邊）。
   *  遊戲傳送頁「城鎮」同一份資料：listRooms → towns [[地圖, 人數, 分流數]]；只有一個分流的優先（兩隻才會進到同一間）。 */
  async function quietTown() {
    const g = G();
    try {
      const r = await timed(g.net.request({ op: "listRooms" }), 20000, "讀主城人數");
      const rows = (r && r.towns) || [];
      const known = new Set((g.towns || []).map((t) => t.mapId));
      const pick = rows.filter((x) => known.has(x[0])).sort((a, b) => ((a[2] || 1) > 1) - ((b[2] || 1) > 1) || a[1] - b[1] || (townInfo(b[0]).nation === S.nation) - (townInfo(a[0]).nation === S.nation))[0];
      if (pick) { const t = townInfo(pick[0]); log(`交易：挑人最少的主城「${t.name}」（${pick[1]} 人${(pick[2] || 1) > 1 ? `、${pick[2]} 個分流` : ""}）`); return t; }
    } catch (e) { log(`交易：讀不到主城人數（${errText(e)}），照平常回城`, "warn"); }
    return null;
  }
  async function tradeTown(quiet) {
    const g = G();
    const pick = quiet ? await quietTown() : null;
    if (S.town && (!pick || S.mapId === pick.mapId)) return;
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    const town = pick || (AUTO.supply && AUTO.supply.town && townInfo(AUTO.supply.town)) || (own && townInfo(own.mapId));
    if (!town) throw new Error("找不到要去的主城");
    log(`交易：回「${town.name}」`);
    const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
    if (err) throw new Error(`回不了主城（${err}）`);
    if (!(await waitFor(() => S.town && S.mapId === town.mapId, 20000))) throw new Error("等太久還沒進到主城");
    await sleep(1500);
  }
  /** 交易途中的等待：主程式取消（換了交易或按取消）就馬上停。 */
  async function tradeWait(job, pred, ms) {
    const alive = () => !!TRADE && TRADE.id === job.id;
    const ok = await waitFor(() => !alive() || S.dead || pred(), ms);
    if (!alive()) throw new Error("交易已取消");
    if (S.dead) throw new Error("角色倒下了，交易中止");
    return ok;
  }
  async function approach(job, name, ms) {
    let m = null;
    if (!(await tradeWait(job, () => (m = memberByName(name)), ms))) return null;
    for (let i = 0; i < 6 && !isNear(m[0]); i++) {
      walkNextTo(m[0], i);
      if (await tradeWait(job, () => isNear(m[0]), 8000)) break;
    }
    return m;
  }
  async function tradeFinish(job) {
    if (!(await tradeWait(job, () => tradeMsg && tradeMsg.end !== undefined, 90000))) throw new Error("等太久交易都沒有成交");
    if (tradeMsg.end !== 1) throw new Error(TRADE_END[tradeMsg.end] || `交易結束（${tradeMsg.end}）`);
  }
  // 交易一律在主城做（使用者 2026-11-23：練功地點就地交易太危險，交易到一半被打死）。
  // 兩邊都先回主城；收的一方到了給的一方那座主城、看到人、走到旁邊後回報 ready，給的一方才發邀請（避免邀請比對方準備好還早到）。
  async function tradeGive(job) {
    await tradeTown(true);
    setTradeStep(job.id, `在主城等 ${job.to} 過來`, { meet: { mapId: S.mapId, code: roomCode(), town: true } });
    log(`交易：在主城等 ${job.to}`);
    const m = await approach(job, job.to, 180000);
    if (!m) throw new Error(`等了 3 分鐘 ${job.to} 都沒有到主城同一個房間`);
    if (!(await tradeWait(job, () => isNear(m[0]), 30000))) throw new Error(`走不到 ${job.to} 旁邊（要 5 格內）`);
    setTradeStep(job.id, `等 ${job.to} 準備好`);
    if (!(await tradeWait(job, () => TRADE.ready, 60000))) throw new Error(`${job.to} 一直沒有準備好`);
    await sleep(randMs(1000, 2000));
    tradeMsg = null;
    setTradeStep(job.id, `邀請 ${job.to} 交易`);
    await tradeReq({ op: "tradeAsk", to: m[0] });
    if (!(await tradeWait(job, () => tradeMsg && (tradeMsg.end !== undefined || (tradeMsg.view && tradeMsg.view.state === 2)), 60000))) throw new Error(`${job.to} 沒有回應交易邀請`);
    if (!tradeMsg.view) throw new Error(TRADE_END[tradeMsg.end] || "交易取消");
    const slots = resolveSlots(job.items || []);
    setTradeStep(job.id, "放上物品");
    await tradeReq({ op: "tradeSet", slots, gold: job.gold || 0 });
    await tradeWait(job, () => tradeMsg && tradeMsg.view && tradeMsg.view.mine.slots.length === slots.length && tradeMsg.view.mine.gold === (job.gold || 0), 10000);
    await sleep(randMs(800, 1500));
    await tradeReq({ op: "tradeOk", ok: true });
    setTradeStep(job.id, "按了 OK，等對方確認");
    await tradeFinish(job);
  }
  /** 收的一方：進給的一方那座主城、找到人。先照一般回城進那座主城；不在同一間再試好友清單的房間碼、對方回報的房間碼。 */
  async function tradeMeet(job, meet) {
    const g = G();
    const here = () => !!memberByName(job.from);
    if (S.town && S.mapId === meet.mapId && here()) return;
    const tries = [];
    if (!(S.town && S.mapId === meet.mapId)) tries.push({ mapId: meet.mapId, opts: { town: true } });
    await ensureFriends([job.from]);
    try {
      const r = await timed(g.net.request({ op: "friends" }), 20000, "好友清單");
      const f = ((r && r.list) || []).find((x) => x && x[0] === job.from);
      if (f && f[2] && f[3]) tries.push({ mapId: f[2], opts: { code: f[3] } });
    } catch {}
    if (meet.code && !tries.some((t) => t.opts.code === meet.code)) tries.push({ mapId: meet.mapId, opts: { code: meet.code } });
    let lastErr = `主城裡沒看到 ${job.from}`;
    for (const t of tries) {
      log(`交易：去 ${job.from} 所在的主城`);
      const err = await timed(g.joinRoom(t.mapId, t.opts), 30000, "進同一個房間");
      if (!err && (await tradeWait(job, () => S.town && here(), 10000))) return;
      lastErr = err || `進去了但沒看到 ${job.from}`;
      await sleep(randMs(1500, 2500));
    }
    throw new Error(`到不了 ${job.from} 那裡（${lastErr}）`);
  }
  async function tradeTake(job) {
    await tradeTown(); // 先回主城等（不在練功地點等）；對方挑好人最少的主城後再過去
    setTradeStep(job.id, `等 ${job.from} 到主城`);
    if (!(await tradeWait(job, () => TRADE.meet && TRADE.meet.mapId, 180000))) throw new Error(`等了 3 分鐘 ${job.from} 都沒有到主城`);
    await tradeMeet(job, TRADE.meet);
    await sleep(1500);
    setTradeStep(job.id, `走到 ${job.from} 旁邊`);
    const m = await approach(job, job.from, 30000);
    if (!m) throw new Error(`主城裡找不到 ${job.from}`);
    // 等邀請：不清掉 tradeMsg，已經收到的邀請（state 0）也算
    setTradeStep(job.id, `等 ${job.from} 發交易邀請`, { ready: true });
    log(`交易：到 ${job.from} 旁邊了，等交易邀請`);
    const invited = () => tradeMsg && tradeMsg.view && tradeMsg.view.state === 0 && tradeMsg.view.partner === job.from;
    if (!(await tradeWait(job, invited, 90000))) throw new Error(`${job.from} 沒有發交易邀請`);
    await sleep(randMs(800, 1500));
    await tradeReq({ op: "tradeAnswer", accept: true });
    // 對方放的東西要跟指定的一樣（件數、金幣）才按 OK
    setTradeStep(job.id, "確認對方放的物品");
    const match = () => { const v = tradeMsg && tradeMsg.view; return v && v.state === 2 && v.theirs.items.length === (job.count || 0) && v.theirs.gold === (job.gold || 0); };
    if (!(await tradeWait(job, match, 60000))) throw new Error("對方放的物品跟指定的不一樣，沒有按 OK");
    await sleep(randMs(800, 1500));
    await tradeReq({ op: "tradeOk", ok: true });
    setTradeStep(job.id, "按了 OK，等成交");
    await tradeFinish(job);
  }
  async function tradeRun(job) {
    const g = G();
    const autoMode = g.state().auto && g.state().auto.mode;
    const wasHunting = !S.town;
    let back = null;
    try { back = huntTarget(AUTO.supply || {}); } catch {}
    tradeDone[job.id] = true;
    try {
      if (((g.state().character && g.state().character.level) || 0) < 25) throw new Error("等級要 25 以上才能交易");
      log(job.role === "give" ? `交易：要把物品交給 ${job.to}` : `交易：要收 ${job.from} 的物品`);
      if (job.role === "give") await tradeGive(job); else await tradeTake(job);
      setTradeStep(job.id, "交易成功", { done: true, ok: true });
      log("交易：成功");
    } catch (e) {
      try { if (tradeMsg && tradeMsg.view) await tradeReq({ op: "tradeCancel" }); } catch {}
      setTradeStep(job.id, errText(e), { done: true, error: true });
      log(`交易沒有完成：${errText(e)}`, "warn");
    }
    if (wasHunting && !S.dead) { try { await backToHunt(back, autoMode, "交易結束"); } catch (e) { log(`交易後回練功地圖失敗：${errText(e)}`, "warn"); } }
  }
  /** 物品欄（物品欄視窗顯示、選要交易的物品）：用遊戲自己的道具名稱、標籤（稀有度、+強化…）。 */
  function invSummary() {
    const g = G();
    let raw;
    try { raw = g.store.getState().inventory; } catch {}
    if (!raw) return null;
    const label = (s, i) => {
      if (!s || !s.length) return null;
      let it = null, tags = [];
      try { it = g.item ? g.item(s[0]) : null; } catch {}
      try { tags = g.itemTags ? g.itemTags(s) : []; } catch {}
      const nameOf = codex && codex.itemNames ? codex.itemNames[s[0]] : undefined;
      return { slot: i, no: s[0], name: (it && it.name) || nameOf || `#${s[0]}`, n: s.length === 2 ? s[1] : 1, tags: Array.isArray(tags) ? tags.map(String) : [],
        ...(s.length >= 3 ? { dur: [s[1] & 65535, s[2] & 65535] } : {}), sig: JSON.stringify(s) };
    };
    return { bag: (raw.b || []).map(label), equip: (raw.e || []).map(label), gold: (g.state().character && g.state().character.gold) || 0 };
  }

  // ---------- 自動販售 ----------
  // 規則（主程式整理好送來的 AUTO.sellRules）：{kind:"item", no} 這種道具；{kind:"cat", cat, sub?} 這一類（商店分類，見 itemCatOf）。
  // 能不能賣、貴重與否都問遊戲自己的 sellCheck（商店「賣」頁一樣：鎖定的不能賣；稀有、+強化、追蹤詞綴＝貴重，預設不賣）。
  // 賣法跟玩家一樣：在主城走到商人旁、商店開了才 sellMany{slots, expected:各格內容}。
  const CAT_NAMES = { weapon: "武器", armor: "防具", mount: "坐騎鞍", potion: "藥水", material: "材料", tool: "工具", other: "其他" };
  // 坐騎鞍（1.1.17，使用者 2026-12-17）：鞍是鞋子格裝備（itemKind 110），獨立一類，不再算「防具＞鞋子」，免得鞋子整類賣掉時把鞍賣了。
  // 8044～8048、8324～8327 是遊戲執行時複製出來的新鞍／三國名駒，codex.itemNames 沒有，清單要自己補。
  const SADDLE_NOS = [8041, 8042, 8043, 8044, 8045, 8046, 8047, 8048, 8324, 8325, 8326, 8327, 8328, 8329, 8330, 8331];
  const isSaddleDef = (def) => !!def && (def.itemKind === 110 || SADDLE_NOS.includes(def.itemNo));
  let nextSellAt = 0, sellError = "";
  /** 商店分類：[大類, 小類]。武器小類照遊戲商店（弓、法杖與令牌、單手劍術…），防具照裝備位置。 */
  function itemCatOf(no) {
    const g = G();
    const def = g.item && g.item(no);
    if (!def || !g.itemCat) return null;
    if (isSaddleDef(def)) return ["mount", ""];
    const cat = g.itemCat(def);
    const sub = cat === "weapon" && g.itemSub ? g.itemSub(def) : cat === "armor" && codex ? codex.slots[def.wearAble] || "其他防具" : "";
    return [cat, sub];
  }
  /** 給設定視窗的道具清單（每次進遊戲送一次）：[編號, 名稱, 大類, 小類]。 */
  function postCatalog() {
    const g = G();
    if (!g || !g.item || !g.itemCat || !codex || !codex.itemNames) return false;
    const list = [];
    for (const no of new Set([...Object.keys(codex.itemNames).map(Number), ...SADDLE_NOS])) {
      try { const c = itemCatOf(no); const def = g.item(no); if (c && def) list.push([no, def.name, c[0], c[1], isUnique([no]) ? 1 : 0]); } catch {}
    }
    if (!list.length) return false;
    window.postMessage({ __rajaPetCatalog: { cats: CAT_NAMES, items: list } }, location.origin);
    return true;
  }
  let catalogSent = false;
  /** 一格道具對販售規則的比對（販售、分解共用）：match(規則)、rarOf()＝遊戲的稀有度名稱。 */
  function ruleMatcher(s) {
    const c = itemCatOf(s[0]);
    // 品階（1.1.16）：整類規則帶 rar＝只賣這幾種稀有度（遊戲的稀有度名稱，itemLabel 算）
    let rarName;
    const rarOf = () => { if (rarName === undefined) { if (isUnique(s)) rarName = "獨特"; else try { rarName = itemLabel(s)?.rarityName || ""; } catch { rarName = ""; } } return rarName; };
    const match = (r) => (r.kind === "item" ? r.no === s[0] : !!c && c[0] !== "potion" && r.cat === c[0] && (!r.sub || r.sub === c[1])) && (!r.rar || !r.rar.length || r.rar.includes(rarOf()));
    // 獨特（1.1.21，使用者 2026-12-19）：沒分品階的整類販售規則不含獨特，要明確勾「獨特」（或指定那一件）才算
    const skipUnique = (r) => r.kind !== "item" && !r.keep && !(r.rar && r.rar.length) && rarOf() === "獨特";
    return { match, rarOf, skipUnique };
  }
  /** 是不是獨特裝備（遊戲的獨特清單；這版遊戲找不到清單時看商店標的「獨特」）。獨特的道具格可能沒有詞綴資料，只看旗標會被當成普通。 */
  function isUnique(s) {
    if (!s || !s.length) return false;
    const g = G() || {};
    try { if (g.uniqueOf) return !!g.uniqueOf(s[0]); } catch {}
    try { return !!(g.sellCheck && (g.sellCheck(s, []).precious || []).includes("獨特")); } catch { return false; }
  }
  /** 自動合成的候選：遊戲的候選扣掉獨特裝備（1.1.21）。 */
  const fuseCands = (bag, tier) => G().fuseCandidates(bag, tier).filter((i) => !isUnique(bag[i]));
  /** 「保留不賣」規則（1.1.19，使用者 2026-12-18：自動分解也照這份不拆）。電腦版主程式送 AUTO.keepRules（自己的＋全部桌寵的，
   *  不管販售有沒有開）；安卓版沒有這個欄位，改從 sellRules／sell.rules 裡挑 keep。 */
  function keepRules() {
    if (!AUTO) return [];
    if (Array.isArray(AUTO.keepRules)) return AUTO.keepRules.filter((r) => r && r.keep);
    const seen = new Set();
    return [...(AUTO.sellRules || []), ...((AUTO.sell && AUTO.sell.rules) || [])].filter((r) => r && r.keep && !seen.has(JSON.stringify(r)) && seen.add(JSON.stringify(r)));
  }
  /** 這格符合「保留不賣」的那條規則（沒有＝null）。 */
  function keptBy(s, keeps = keepRules()) {
    if (!keeps.length || !s || !s.length) return null;
    const { match } = ruleMatcher(s);
    return keeps.find(match) || null;
  }
  /** 一律不賣、不分解的貴重原因（使用者 2026-12-18）：有強化值（+N）、G2 以上（遊戲標「G2」…；沒有 sellCheck 時桌寵自己標「升階過」）。
   *  勾了「貴重的也賣／也分解」也不動。 */
  const hardPrecious = (list) => (list || []).filter((x) => /^\+\d+$/.test(x) || /^G\d+$/.test(x) || x === "升階過");
  /** 背包裡現在要賣的格子（照規則、遊戲的能不能賣、貴重設定；自動補給用的紅藍水不賣）。 */
  function sellPlan(cfg) {
    const g = G();
    const rules = (AUTO && AUTO.sellRules) || [];
    if (!rules.length || !g.sellCheck) return { slots: [], gold: 0, names: [] };
    let tracked = [];
    try { tracked = (g.tracked && g.tracked(g.state().character && g.state().character.id)) || []; } catch {}
    const trackedItems = trackedItemsNow();
    const keepNo = new Set([AUTO.supply && AUTO.supply.hpItem, AUTO.supply && AUTO.supply.mpItem].filter(Boolean));
    const keeps = [...rules.filter((r) => r.keep), ...keepRules()];
    const bag = rawBag(), out = { slots: [], gold: 0, names: [], kept: [], keptWhy: {} }; // keptWhy（1.1.22）：格子 → 符合規則但不賣的原因，物品欄標記用
    bag.forEach((s, i) => {
      if (!s || !s.length || keepNo.has(s[0])) return;
      const { match, rarOf, skipUnique } = ruleMatcher(s);
      // 保留不賣（1.1.17）：符合任何一條 keep 規則就不賣，優先於販售規則
      if (keeps.some(match)) return;
      const all = rules.filter((r) => !r.keep && match(r)), hits = all.filter((r) => !skipUnique(r));
      if (!hits.length) { if (all.length) { out.kept.push(`${(g.item(s[0]) || {}).name || s[0]}（獨特，規則沒勾「獨特」不賣）`); out.keptWhy[i] = "獨特，規則沒勾「獨特」"; } return; }
      let chk;
      try { chk = g.sellCheck(s, tracked, trackedItems); } catch { return; }
      if (!chk || !chk.sell) return;
      // 遊戲把稀有／高級等品階也算「貴重」：規則明確勾了這個品階就照賣，其他貴重原因（強化、追蹤詞綴…）仍要勾「允許販售貴重」
      const okRar = hits.some((r) => r.rar && r.rar.includes(rarOf())) ? rarOf() : null;
      const precious = (chk.precious || []).filter((x) => x !== okRar);
      const def = g.item(s[0]), name = `${(def && def.name) || s[0]}${s.length === 2 && s[1] > 1 ? ` ×${s[1]}` : ""}`;
      // 貴重（遊戲 sellCheck 標的：稀有、+強化、G 階、追蹤詞綴…）：勾了「允許販售貴重」（這隻的，或規則來自有勾的「全部桌寵」）才賣（1.1.20）
      const hard = hardPrecious(precious);
      if (hard.length || (precious.length && !(cfg && cfg.sellPrecious) && !hits.some((r) => r.precious))) { const why = `${(hard.length ? hard : precious).join("、")}${hard.length ? "，一律不賣" : ""}`; out.kept.push(`${name}（${why}）`); out.keptWhy[i] = why; return; }
      out.slots.push(i);
      out.gold += chk.price || 0;
      out.names.push(name);
    });
    return out;
  }
  const freeSlots = () => rawBag().filter((s) => !s || !s.length).length;
  /** 在主城：走到商人旁賣掉。賣了幾件。 */
  async function sellHere(cfg, town) {
    let plan = sellPlan(cfg);
    if (!plan.slots.length) return 0;
    const shops = [...((town && town.shops) || [])];
    let opened = false;
    for (const shop of shops) {
      try { await walkToShop(shop); opened = true; break; }
      catch (e) { if (e && e.unreachable) break; log(`販售：${errText(e)}，換一位商人`, "warn"); } // 走不動（被擋住）就不在這個主城耗時間
    }
    if (!opened) throw new Error("主城裡走不到任何商人旁邊，這次沒有賣");
    try { return await sellRun(cfg, plan, ""); } finally { closeShop(); }
  }
  /** 照 plan 一批最多 20 格送 sellMany，賣到沒有要賣的。where＝紀錄裡的地點說明。賣了幾件。 */
  async function sellRun(cfg, plan, where) {
    const g = G();
    let sold = 0, gold = 0;
    for (let round = 0; round < 10 && plan.slots.length; round++) {
      const slots = plan.slots.slice(0, 20), bag = rawBag();
      const before = (g.state().character && g.state().character.gold) || 0;
      const r = await timed(g.net.request({ op: "sellMany", slots, expected: slots.map((i) => bag[i]) }), 30000, "販售");
      if (r && r.error) throw new Error(errText(r.error));
      await waitFor(() => slots.every((i) => !rawBag()[i] || !rawBag()[i].length || JSON.stringify(rawBag()[i]) !== JSON.stringify(bag[i])), 5000);
      sold += slots.length;
      gold += Math.max(0, ((g.state().character && g.state().character.gold) || 0) - before);
      await sleep(randMs(600, 1200));
      plan = sellPlan(cfg);
    }
    log(`販售：${where}賣了 ${sold} 件${gold ? `，得到 ${gold.toLocaleString()} 金幣` : ""}`);
    return sold;
  }
  // 遊戲 2026-11-24 起物品欄點道具就能賣，不用回城、不用找商人（使用者 2026-11-24）。
  // 先就地賣；伺服器不讓（例如之後又改回要在商店）就記下來，改回原本「回主城找商人賣」的做法。
  let sellNeedShopUntil = 0; // 就地賣失敗後 30 分鐘內改回城賣，之後再試就地（一次失敗可能只是連線不穩）
  async function sellInPlace(cfg, plan) {
    try { return await sellRun(cfg, plan, "就地"); }
    catch (e) {
      sellNeedShopUntil = Date.now() + 30 * 60000;
      log(`販售：就地賣不了（${errText(e)}），改回主城找商人賣`, "warn");
      return -1;
    }
  }
  /** 背包快滿（剩 freeSlots 格以下）又有要賣的：回主城賣完再回去練功。在主城閒著就直接賣。 */
  async function sellTick(cfg) {
    if (Date.now() < nextSellAt) return;
    const plan = sellPlan(cfg);
    if (!plan.slots.length) { nextSellAt = Date.now() + 30000; return; }
    if (Date.now() >= sellNeedShopUntil) {
      // 就地賣：有要賣的就賣（不用等背包快滿），之後每分鐘看一次
      const n = await sellInPlace(cfg, plan);
      nextSellAt = Date.now() + 60000;
      if (n >= 0) return;
    }
    const g = G();
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    const town = (AUTO.supply && AUTO.supply.town && townInfo(AUTO.supply.town)) || (own && townInfo(own.mapId));
    if (!town) return;
    if (S.town) {
      if (S.mapId !== town.mapId) { const here = townInfo(S.mapId); if (here) { await sellHere(cfg, here); nextSellAt = Date.now() + 60000; return; } }
      await sellHere(cfg, town);
      nextSellAt = Date.now() + 60000;
      return;
    }
    if (freeSlots() > (cfg.freeSlots ?? 10)) { nextSellAt = Date.now() + 15000; return; }
    const autoMode = g.state().auto && g.state().auto.mode;
    let back = null;
    try { back = huntTarget(AUTO.supply || {}); } catch {}
    log(`販售：背包只剩 ${freeSlots()} 格，回「${town.name}」賣 ${plan.slots.length} 件`);
    const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
    if (err) throw new Error(`回不了主城（${err}）`);
    if (!(await waitFor(() => S.town && S.mapId === town.mapId, 20000))) throw new Error("等太久還沒進到主城");
    await sleep(1500);
    try { await sellHere(cfg, town); }
    finally { nextSellAt = Date.now() + 120000; await backToHunt(back, autoMode, "販售完成"); }
  }

  // ---------- 自動修理損壞的裝備（遊戲 beta-v1.2.2989 起）----------
  // 遊戲拿掉耐久，改成強化 +8 以上失敗可能「損壞」：損壞的裝備不能穿，要用「同名的裝備」當材料修（強化越高要越多件），或付金幣修。
  // 使用者 2026-11-26：預設先付金幣修；金幣不夠（或遊戲不讓）才去商店買修理要用的同名裝備，買不到就忽略那件。
  // 道具格 [道具號, 數量, …, 鎖定(4), 旗標(5), 詞綴×4(6..9)]；旗標 bit0＝有詞綴資料、bit11＝綁定、bit16＝損壞、強化＝>>1&15、階＝>>5&15、稀有度＝>>9&3
  // 材料條件照遊戲 Xd()：同道具號、有詞綴資料、沒鎖定、沒綁定、沒損壞（伺服器錯誤 REPAIR_BAD_MATERIAL）。
  // 另外桌寵自己只拿「不貴重」的當材料（沒強化、1 階、普通、沒有 ★／滿值詞綴），貴重的留給玩家自己決定。
  // 要幾件照遊戲 tf()：強化 8、9＝1 件，10、11＝2 件，12、13＝3 件，14 以上＝4 件。
  const REPAIR_FEE = [0, 0, 0, 0, 0, 0, 0, 0, 1e5, 1e5, 3e5, 3e5, 6e5, 6e5, 1e6];
  const metaOf = (s) => (s && s.length > 5 && (s[5] & 1) === 1 ? s[5] : null);
  const isDamaged = (s) => { const m = metaOf(s); return m !== null && (m & 65536) !== 0; };
  function repairNeed(s) {
    const tiers = [...new Set(REPAIR_FEE.filter((x) => x > 0))].sort((a, b) => a - b);
    const fee = REPAIR_FEE[(metaOf(s) >> 1) & 15] || 0;
    return Math.max(1, tiers.indexOf(fee > 0 ? fee : tiers[0]) + 1);
  }
  // 金幣修的價錢照遊戲 Qd()：強化 8、9＝10 萬，10、11＝30 萬，12、13＝60 萬，14＝100 萬（其他取最低的 10 萬）
  const repairFee = (s) => REPAIR_FEE[(metaOf(s) >> 1) & 15] || Math.min(...REPAIR_FEE.filter((x) => x > 0));
  function plainMaterial(main, s) {
    const m = metaOf(s);
    if (m === null || s === main || isUnique(s) || s[0] !== main[0] || s[4] === 1 || (m & 2048) || (m & 65536)) return false;
    if (enhOf(m) > 0 || ((m >> 5) & 15) > 1 || ((m >> 9) & 3) > 0) return false; // 強化、升階、稀有：貴重
    for (let i = 6; i < 10; i++) { const r = s[i] || 0; if ((r & 255) && ((r & 32768) || ((r >> 8) & 127) === 100)) return false; } // ★、滿值
    return true;
  }
  const repairSkip = new Map(); // 損壞那格的內容 → 到這個時間前不再試（買不到＝這次開著都不試）
  let nextRepairAt = 0;
  const repairKey = (s) => JSON.stringify(s);
  function damagedList() {
    const bag = rawBag(), now = Date.now();
    return bag.flatMap((s, i) => (isDamaged(s) && !(repairSkip.get(repairKey(s)) > now) ? [i] : []));
  }
  function repairMaterials(bag, from) {
    return bag.flatMap((s, i) => (i !== from && plainMaterial(bag[from], s) ? [i] : []));
  }
  /** 哪個主城有賣：設定的主城 → 現在待的主城 → 本國 → 其他。 */
  function repairTownFor(itemNo) {
    const g = G();
    const order = [AUTO.supply && AUTO.supply.town, S.town && S.mapId, ...(g.towns || []).filter((t) => t.nation === S.nation).map((t) => t.mapId), ...(g.towns || []).map((t) => t.mapId)];
    for (const id of [...new Set(order.filter(Boolean))]) { const t = townInfo(id); if (t && shopFor(itemNo, t)) return t; }
    return null;
  }
  async function repairOne(from) {
    const g = G();
    const bag = rawBag(), main = bag[from], key = repairKey(main);
    const name = (g.item(main[0]) || {}).name || main[0];
    const need = repairNeed(main);
    const skip = (ms, why) => { repairSkip.set(key, ms === Infinity ? Infinity : Date.now() + ms); log(`修理：${name}${why}，${ms === Infinity ? "先不管這件" : "30 分鐘後再試"}`, "warn"); };
    // 先用金幣修（使用者 2026-11-26：遊戲可以付金幣修就預設金幣修）；金幣不夠或遊戲不讓，才改用同名裝備當材料
    const fee = repairFee(main), gold = (g.state().character && g.state().character.gold) || 0;
    if (gold >= fee) {
      const r = await timed(g.net.request({ op: "repairGear", from, gold: true, expected: [...main] }), 20000, "修理");
      if (!(r && r.error)) { log(`修理：${name}付 ${fee.toLocaleString()} 金幣修好了`); return true; }
      log(`修理：${name}用金幣修不成（${errText(r.error)}），改用同名裝備當材料`, "warn");
    } else log(`修理：${name}要 ${fee.toLocaleString()} 金幣，身上只有 ${gold.toLocaleString()}，改用同名裝備當材料`);
    let mats = repairMaterials(bag, from);
    if (mats.length < need) {
      const town = repairTownFor(main[0]);
      if (!town) { skip(Infinity, `要 ${need} 件同名裝備當材料，身上 ${mats.length} 件、商店都沒有賣`); return false; }
      const goTown = !S.town || S.mapId !== town.mapId;
      let back = null;
      const autoMode = g.state().auto && g.state().auto.mode;
      if (goTown && !S.town) { try { back = huntTarget(AUTO.supply || {}); } catch {} }
      try {
        if (goTown) {
          log(`修理：${name}損壞了，去「${town.name}」買同名裝備當材料`);
          const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
          if (err) throw new Error(`回不了主城（${err}）`);
          if (!(await waitFor(() => S.town && S.mapId === town.mapId, 20000))) throw new Error("等太久還沒進到主城");
          await sleep(1500);
        }
        const short = need - mats.length;
        try {
          await buyItem(main[0], (bagCounts()[main[0]] || 0) + short, town);
        } catch (e) {
          closeShop();
          skip(/沒有賣|買不到/.test(errText(e)) ? Infinity : 30 * 60000, `的材料買不到（${errText(e)}）`);
          return false;
        }
        closeShop();
        await sleep(800);
        // 背包可能重新排過：用內容重新找損壞那件
        const nb = rawBag();
        from = nb.findIndex((s) => s && repairKey(s) === key);
        if (from < 0) return false;
        mats = repairMaterials(nb, from);
        if (mats.length < need) { skip(Infinity, `買回來的不能當修理材料（遊戲可能不收商店買的）`); return false; }
        return await repairSend(from, mats.slice(0, need), name);
      } finally {
        if (goTown && back) await backToHunt(back, autoMode, "修理完成");
      }
    }
    return await repairSend(from, mats.slice(0, need), name);
  }
  async function repairSend(from, use, name) {
    const g = G(), bag = rawBag();
    // 跟遊戲 JL() 送的一樣：一件時 use／expected 是單一值，多件時是陣列（expected＝送出當下那格的內容，伺服器用來確認格子沒變）
    const body = use.length === 1
      ? { op: "repairGear", from, use: use[0], expected: [...bag[use[0]]] }
      : { op: "repairGear", from, use, expected: use.map((i) => [...bag[i]]) };
    const r = await timed(g.net.request(body), 20000, "修理");
    if (r && r.error) {
      const key = repairKey(bag[from]);
      repairSkip.set(key, Infinity);
      log(`修理：${name}沒有修好（${errText(r.error)}），先不管這件`, "warn");
      return false;
    }
    log(`修理：${name}用 ${use.length} 件同名裝備修好了`);
    return true;
  }
  async function repairTick() {
    if (Date.now() < nextRepairAt) return;
    nextRepairAt = Date.now() + 60000;
    for (let n = 0; n < 10; n++) {
      const list = damagedList();
      if (!list.length) return;
      await repairOne(list[0]);
      if (S.dead) return;
    }
  }

  // ---------- 生活技能（練製作技能）----------
  // AUTO.life：{ enabled, skill, mode:"best"（只做目前最高等級能做的）|"recipe"（指定配方）, recipe, count（0＝一直做）, buy（自動買不足的材料、工具）, chain（用身上原料先做中間材料） }
  // 跟玩家在「生活」頁按製作一樣：在主城 craft{recipe, count}（一件 1.5 秒），做完或材料用完遊戲自己停；craft{recipe:0,count:0}＝停。
  // 計算（等級、能不能做、材料鏈、要買什麼）在 life-plan.js，跟生活技能視窗同一套。
  // （這裡比下面「自動配點」的 const codex 早執行，所以直接讀 window.RajaCodex）
  const LP = window.RajaLifePlan && window.RajaCodex && window.RajaCodex.recipes ? window.RajaLifePlan.make(window.RajaCodex) : null;
  let LIFE_ON = false;
  let lifeKey = "", lifeMade = 0, lifeState = "", lifeError = "", nextLifeAt = 0, lifeStopPending = false, lifeDoneLogged = false;
  let lifeRunOn = false; // 上一批是自己做完的：遊戲視窗開著時不用等 30 秒，馬上接著做
  let lifeSwitch = false; // 設定剛改過：正在做／採的先停，換成新的
  const lifeKeyOf = (cfg) => JSON.stringify([cfg.skill, cfg.mode, cfg.recipe, cfg.count, !!cfg.useUp]);
  function bagCounts() {
    const out = {};
    for (const s of rawBag()) if (s && s.length) out[s[0]] = (out[s[0]] || 0) + (s.length === 2 ? s[1] : 1);
    return out;
  }
  function hasToolKind(kind) {
    const g = G();
    let inv;
    try { inv = g.store.getState().inventory; } catch {}
    return [...((inv && inv.e) || []), ...((inv && inv.b) || [])].some((s) => s && s.length && ((g.item(s[0]) || {}).itemKind === kind));
  }
  /** 這個主城哪間店賣這樣東西（{shop, unit}）。 */
  function shopFor(itemNo, town) {
    const g = G();
    if (!town || !g.shopItems || !g.unitOf) return null;
    const unit = g.unitOf(itemNo);
    if (!unit || !(unit.price > 0)) return null;
    const shop = [...town.shops].find((s) => { try { return g.shopItems(s).includes(itemNo); } catch { return false; } });
    return shop === undefined ? null : { shop, unit };
  }
  function toolFor(kind, town) {
    const g = G();
    if (!town || !g.shopItems) return null;
    for (const s of town.shops) {
      let list = [];
      try { list = g.shopItems(s); } catch {}
      const no = list.find((n) => (g.item(n) || {}).itemKind === kind);
      if (no !== undefined) return no;
    }
    return null;
  }
  /** 在主城買到身上有 qty 個（走到商人旁、一次最多買 buyLimit 份）。 */
  async function buyItem(itemNo, qty, town) {
    const g = G();
    const name = (g.item(itemNo) || {}).name || itemNo;
    for (let round = 0; round < 20; round++) {
      const have = bagCounts()[itemNo] || 0;
      if (have >= qty) return;
      const s = shopFor(itemNo, town);
      if (!s) throw new Error(`「${town.name}」沒有賣${name}`);
      const gold = (g.state().character && g.state().character.gold) || 0;
      const units = Math.min(Math.ceil((qty - have) / (s.unit.count || 1)), Math.floor(gold / s.unit.price), g.buyLimit ? g.buyLimit(itemNo) : 99);
      if (!(units > 0)) throw new Error(`金幣不夠買${name}`);
      const bought = await buy({ shop: s.shop, itemNo, patient: true }, units, `${name} ${units} 份`);
      if (!bought || !(await waitFor(() => (bagCounts()[itemNo] || 0) > have, 5000))) throw new Error(`買不到${name}`);
    }
  }
  // 與遊戲生活頁相同：持有工具（背包或裝備）才顯示開始；缺少時快捷購買一件。
  function gatherToolStatus(skill) {
    const g = G(), sk = (window.RajaCodex.gatherSkills || []).find(s => s.skill === skill);
    if (!sk) return null;
    const owned = sk.tool <= 0 || hasToolKind(sk.tool);
    const no = g.gatherToolItems?.[sk.tool] || Number(Object.entries(window.RajaCodex.itemKinds || {}).find(([, kind]) => kind === sk.tool)?.[0]) || 0;
    const item = no && g.item(no), unit = no && g.unitOf?.(no);
    // 原生採集頁會從所有商店找工具，不要求角色走到 NPC 旁。
    const shop = Array.isArray(g.shopList) ? g.shopList.findIndex((_, i) => g.shopItems(i).includes(no)) :
      shopFor(no, townInfo(S.mapId))?.shop ?? -1;
    const gold = g.state()?.player?.gold ?? charNow()?.gold ?? 0;
    const price = unit?.price || 0;
    return { skill, owned, itemNo: no, name: item?.name || window.RajaCodex.toolNames?.[sk.tool] || "用具",
      shop, price, canBuy: !owned && !!item && shop >= 0 && price > 0 && gold >= price,
      reason: owned ? "" : !item || shop < 0 || !price ? "找不到販售用具的商店" : gold < price ? "金幣不足" : "" };
  }
  const gatherTools = () => (window.RajaCodex.gatherSkills || []).map(s => gatherToolStatus(s.skill));
  async function buyGatherTool(skill) {
    const sk = (window.RajaCodex.gatherSkills || []).find(s => s.skill === skill);
    if (!sk || !charNow() || S.status !== "ingame") throw new Error("請先登入角色並選擇採集技能");
    let tool = gatherToolStatus(skill);
    if (tool.owned) return { ok: true, alreadyOwned: true, tools: gatherTools() };
    if (!tool.canBuy) throw new Error(tool.reason || "目前無法購買用具");
    // 送出前再次確認，避免畫面尚未更新或連按造成重複購買。
    if (hasToolKind(sk.tool)) return { ok: true, alreadyOwned: true, tools: gatherTools() };
    log("生活技能：快捷購買「" + tool.name + "」1 件（" + tool.price + " 金幣）");
    const r = await timed(G().net.request({ op: "buy", shop: tool.shop, item: tool.itemNo, n: 1 }), 20000, "購買用具");
    if (r?.error) throw new Error(errText(r.error));
    if (!(await waitFor(() => hasToolKind(sk.tool), 5000))) throw new Error("尚未確認買到用具，請檢查背包後再試");
    return { ok: true, tools: gatherTools() };
  }
  async function manualBuyGatherTool(skill) {
    if (busy || offlineLifeJob && !offlineLifeJob.hold) return { error: "正在執行其他動作，請稍候" };
    busy = true;
    try { return await buyGatherTool(Number(skill)); }
    catch (e) { return { error: errText(e), tools: gatherTools() }; }
    finally { busy = false; }
  }
  Object.defineProperty(window, "__rajaPetLife", { value: Object.freeze({ buyTool: manualBuyGatherTool }) });

  /** 開始做、等遊戲做完（character.mk 回到 0）。回傳做出幾件成品。 */
  async function craftRun(recipe, count, offlineFinal = false) {
    const g = G();
    const before = bagCounts()[recipe.itemNo] || 0;
    const name = (g.item(recipe.itemNo) || {}).name || recipe.itemNo;
    closeShop();
    lifeState = `製作 ${name} ×${count}`;
    const r = await timed(g.net.request({ op: "craft", recipe: recipe.no, count }), 20000, "製作");
    if (r && r.error) throw new Error(errText(r.error));
    const busyNow = () => { const ch = charNow(); return !!ch && ch.mk === recipe.no; };
    const t0 = Date.now();
    const started = await waitFor(busyNow, 5000);
    if (offlineFinal) {
      if (!started) throw new Error("伺服器尚未確認開始製作");
      await offlineLifeLogout(() => S.town && busyNow() && charNow().mkn > 0);
      return 0;
    }
    // 做到一半設定改了或關掉生活技能：不等這批做完，交給下一輪去停、換新的（使用者 2026-11-23：最高等級改指定物品按套用沒馬上換）
    const cfgChanged = () => (offlineLifeJob && !offlineLifeJob.working) || !LIFE_ON || !AUTO || !AUTO.life || lifeKeyOf(AUTO.life) !== lifeKey;
    await waitFor(() => !busyNow() || cfgChanged(), count * 2500 + 30000);
    if (cfgChanged()) { lifeRunOn = false; lifeState = "設定改了，換新的"; return 0; }
    // 一件 1.5 秒：做的時間夠長＝自己做完（或材料用完），不是被玩家走位打斷 → 看著遊戲時也馬上接下一批
    lifeRunOn = Date.now() - t0 >= count * 1500 * 0.7;
    await sleep(800);
    const made = Math.max(0, (bagCounts()[recipe.itemNo] || 0) - before);
    log(`生活技能：${name} 做了 ${count} 次，得到 ${made} 個`);
    return made;
  }
  // 斷線重連（遊戲網頁重新載入）後接著做同一件工作：做了幾件記在 sessionStorage（同一個視窗重新載入還在）
  const LIFE_SAVE = "rajaPet:life";
  function saveLifeProgress(clear = false) {
    try { if (clear) sessionStorage.removeItem(LIFE_SAVE); else sessionStorage.setItem(LIFE_SAVE, JSON.stringify({ key: lifeKey, made: lifeMade })); } catch {}
  }
  try { const s = JSON.parse(sessionStorage.getItem(LIFE_SAVE) || "null"); if (s && typeof s.key === "string") { lifeKey = s.key; lifeMade = Number(s.made) || 0; } } catch {}

  /** 採集（採礦、伐木…）：跟遊戲「生活→採集」按開始一樣，在主城帶著工具送 gather{skill}，遊戲每 3 秒採一次、一直採；character.gat＝正在採的技能。
   *  斷線重連、被打斷（背包滿以外）後會再開始。 */
  let gatherStartedAt = 0, gatherQuickStops = 0;
  async function gatherTick(cfg, sk) {
    const g = G(), ch = charNow();
    if (ch.gat === sk.skill) {
      if (gatherStartedAt && Date.now() - gatherStartedAt >= 20000) gatherQuickStops = 0; // 有好好採一陣子：之前的「一開始就停」不算
      lifeState = `採集中：${sk.name}`; lifeError = ""; return;
    }
    if (ch.mk) { lifeState = "製作中（等這一批做完再採集）"; return; }
    if (ch.gat) { await timed(g.net.request({ op: "gather", skill: 0 }), 20000, "停止採集"); await sleep(1000); return; } // 在採別的：先停
    const town = townInfo(S.mapId);
    if (sk.tool > 0 && !hasToolKind(sk.tool)) {
      const tool = gatherToolStatus(sk.skill);
      if (!cfg.buy) {
        lifeError = "缺用具「" + tool.name + "」（可在生活技能頁購買，或勾自動購買）";
        lifeState = lifeError; nextLifeAt = Date.now() + 60000;
        log("生活技能：" + lifeError, "warn"); return;
      }
      lifeState = "購買用具「" + tool.name + "」";
      await buyGatherTool(sk.skill);
    }
    // 背包滿了：等 5 分鐘。剛開始沒多久就停（可能被玩家走位打斷，也可能採不到）：30 秒後再試，連續 3 次才等 5 分鐘
    const free = rawBag().filter((s) => !s || !s.length).length;
    const quickStop = gatherStartedAt && Date.now() - gatherStartedAt < 20000;
    if (quickStop) gatherQuickStops++;
    if (!free || gatherQuickStops >= 3) {
      lifeError = free ? "採集一開始就停下好幾次（可能這裡採不到）" : "背包滿了，採集停下";
      lifeState = lifeError;
      log(`生活技能：${lifeError}，5 分鐘後再試`, "warn");
      gatherStartedAt = 0; gatherQuickStops = 0;
      nextLifeAt = Date.now() + 300000;
      return;
    }
    if (quickStop) { lifeState = "採集剛開始就停了，30 秒後再開"; gatherStartedAt = 0; nextLifeAt = Date.now() + 30000; return; }
    const r = await timed(g.net.request({ op: "gather", skill: sk.skill }), 20000, "採集");
    if (r && r.error) throw new Error(errText(r.error));
    gatherStartedAt = Date.now();
    lifeError = "";
    lifeState = `採集中：${sk.name}`;
    log(`生活技能：開始採集「${sk.name}」`);
  }

  /** 生活技能做完一批後合成：照「自動合成」勾的等級和件數，都沒勾就三種等級都合（5 件起）。合成失敗不影響繼續練。 */
  async function lifeFuse() {
    if (!has(FUSE_NEED)) return;
    const list = Array.isArray(AUTO.fuse) ? AUTO.fuse : [];
    const any = list.some((f) => f && f.enabled);
    for (let t = 0; t < 3; t++) {
      const f = list[t] || {};
      if (any && !f.enabled) continue;
      try { await fuseTier(t, { count: f.count || 5 }); }
      catch (e) { log(`合成（${TIER_NAMES[t]}）沒有完成：${errText(e)}`, "warn"); }
    }
  }

  async function lifeTick(cfg) {
    const g = G(), ch = charNow();
    lifeRunOn = false;
    if (!LP || !ch || !Array.isArray(ch.life)) return;
    const gsk = (window.RajaCodex.gatherSkills || []).find((s) => s.skill === cfg.skill);
    const key = lifeKeyOf(cfg);
    // 設定改了（換技能、換配方…）：馬上換，不等之前的等待時間，正在做／採的先停（使用者 2026-11-23：法師伐木中換技能按套用沒切換）
    if (key !== lifeKey) { lifeKey = key; lifeMade = 0; lifeError = ""; lifeDoneLogged = false; gatherStartedAt = 0; gatherQuickStops = 0; nextLifeAt = 0; lifeSwitch = true; saveLifeProgress(); }
    if (Date.now() < nextLifeAt) return;
    if (lifeSwitch) {
      lifeSwitch = false;
      if (ch.mk) { await timed(g.net.request({ op: "craft", recipe: 0, count: 0 }), 20000, "停止製作"); log("生活技能：設定改了，先停下目前的製作"); await sleep(1000); return lifeTick(cfg); }
      if (ch.gat && ch.gat !== cfg.skill) { await timed(g.net.request({ op: "gather", skill: 0 }), 20000, "停止採集"); log("生活技能：設定改了，先停下目前的採集"); await sleep(1000); return lifeTick(cfg); }
    }
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    const home = (AUTO.supply && AUTO.supply.town && townInfo(AUTO.supply.town)) || (own && townInfo(own.mapId));
    if (!S.town) {
      if (!home) throw new Error("找不到主城");
      lifeState = `回「${home.name}」練生活技能`;
      log(`生活技能：回「${home.name}」`);
      const err = await timed(g.joinRoom(home.mapId, { town: true }), 30000, "回主城");
      if (err) throw new Error(`回不了主城（${err}）`);
      await waitFor(() => S.town, 20000);
      await sleep(1500);
      return;
    }
    if (gsk) { await gatherTick(cfg, gsk); return; }
    if (ch.gat) { await timed(g.net.request({ op: "gather", skill: 0 }), 20000, "停止採集"); await sleep(1000); return; } // 改練製作：先停採集
    if (ch.mk) { lifeState = "製作中（等這一批做完）"; return; }
    const remaining = cfg.count > 0 ? cfg.count - lifeMade : Infinity;
    const doneText = () => `完成：做了 ${lifeMade} 件${cfg.useUp ? "，身上原料能做的都做完了" : ""}`;
    if (remaining <= 0 && !cfg.useUp) {
      lifeState = doneText();
      if (!lifeDoneLogged) { lifeDoneLogged = true; log(`生活技能：${lifeState}`); }
      return;
    }
    const town = townInfo(S.mapId) || home;
    const opts = { life: ch.life, chain: !!cfg.chain, buy: !!cfg.buy, hasTool: hasToolKind,
      canBuy: (no) => !!shopFor(no, town), canBuyTool: (kind) => toolFor(kind, town) !== null };
    const have = bagCounts();
    const candidates = cfg.mode === "best" ? LP.bestOrder(cfg.skill, ch.life) : [LP.byNo.get(cfg.recipe)].filter(Boolean);
    if (!candidates.length) throw new Error(cfg.mode === "best" ? "這個技能現在沒有能做的配方" : "找不到指定的配方");
    if (cfg.mode !== "best" && !LP.unlocked(candidates[0], ch.life)) throw new Error(`技能等級不夠（要 ${candidates[0].min} 級）`);
    let chosen = null, batch = 0, useOpts = opts, extra = false;
    // 儘量用光身上原料（使用者 2026-11-23）：先只用背包現有的（不買），目標配方做不了就改做這個技能其他做得出來的（等級高的先）；
    // 指定數量做完也繼續，直到背包裡的原料什麼都做不出來為止。現有的都用不上了才照「自動購買」去買。
    if (cfg.useUp) {
      const noBuy = { ...opts, buy: false };
      const others = LP.bestOrder(cfg.skill, ch.life).filter((r) => !candidates.includes(r));
      const pool = remaining > 0 ? [...candidates, ...others] : LP.bestOrder(cfg.skill, ch.life);
      for (const r of pool) {
        const main = remaining > 0 && candidates.includes(r);
        const n = LP.maxCount(r, have, noBuy, main ? Math.min(remaining, 20) : 20);
        if (n > 0) { chosen = r; batch = n; useOpts = noBuy; extra = !main; break; }
      }
      if (!chosen && remaining <= 0) {
        lifeState = doneText();
        if (!lifeDoneLogged) { lifeDoneLogged = true; log(`生活技能：${lifeState}`); }
        return;
      }
    }
    if (!chosen) for (const r of candidates) {
      batch = LP.maxCount(r, have, opts, Math.min(remaining, 20));
      if (batch > 0) { chosen = r; break; }
    }
    if (!chosen) {
      const p = LP.plan(candidates[0], 1, have, opts);
      const lack = p.noTool ? `工具「${codex.toolNames[p.noTool] || p.noTool}」` : p.missing.map((m) => `${(g.item(m.itemNo) || {}).name || m.itemNo} ${m.amount}`).join("、");
      lifeError = `材料不夠：缺 ${lack}${cfg.buy ? "（主城買不到）" : "（可以勾「自動購買不足的材料」）"}`;
      lifeState = lifeError;
      log(`生活技能：${lifeError}，1 分鐘後再看`, "warn");
      nextLifeAt = Date.now() + 60000;
      return;
    }
    lifeError = "";
    lifeDoneLogged = false;
    const p = LP.plan(chosen, batch, have, useOpts);
    for (const kind of p.tools) {
      const no = toolFor(kind, town);
      lifeState = `買工具「${codex.toolNames[kind] || kind}」`;
      await buyItem(no, (bagCounts()[no] || 0) + 1, town);
    }
    for (const [no, qty] of Object.entries(p.buys)) {
      lifeState = `買材料 ${(g.item(Number(no)) || {}).name || no}`;
      await buyItem(Number(no), (have[no] || 0) + qty, town);
    }
    const step = p.steps[0];
    const offlineFinal = !!offlineLifeJob?.working && step.recipe.no === chosen.no;
    // 離線後不能再接桌寵批次：交給遊戲目前背包可持續製作的數量（最多 9999 次）。
    if (offlineFinal) step.count = Math.max(step.count, LP.maxCount(step.recipe, bagCounts(),
      { ...useOpts, chain: false, buy: false }, Math.min(remaining, 9999)));
    const made = await craftRun(step.recipe, step.count, offlineFinal);
    if (offlineLifeJob && offlineLifeJob.done) return;
    if (step.recipe.no === chosen.no && !extra) { lifeMade += made; saveLifeProgress(); }
    // 做完一批：看物品欄能不能合成（使用者 2026-11-23：裁縫做的帽子、手套直接合上去）
    if (cfg.fuse !== false && made > 0) await lifeFuse();
    lifeState = step.recipe.no !== chosen.no ? "做好中間材料，繼續" : extra ? `用光原料：做了 ${(g.item(chosen.itemNo) || {}).name || chosen.itemNo}` :
      `已做 ${lifeMade} 件${cfg.count > 0 ? ` / ${cfg.count}` : ""}`;
  }

  // 右鍵「回到城內掛生產後關閉」：只在工作與正常下線都確認後允許關閉。
  let offlineLifeJob = null;
  async function offlineLifeLogout(active) {
    if (!active()) throw new Error("生活技能尚未開始，保留桌寵");
    const g = G(), logout = g?.logoutCharacter;
    if (typeof logout !== "function" || !g.net || !g.logoutOp)
      throw new Error("遊戲下線功能尚未接妥，請更新後重新連線");
    harvestBaseline();
    const serial = logoutSerial, request = g.net.request;
    let receipt = null;
    // 遊戲原生下線會吞掉錯誤、清除角色；必須另外記錄這一筆 RPC 的成功回應。
    // 不把角色消失、網路斷線或回到選角畫面單獨當成伺服器確認。
    const trackedRequest = function (msg, ...args) {
      const result = request.call(this, msg, ...args);
      if (msg?.op === g.logoutOp) receipt = Promise.resolve(result).then(
        response => ({ ok: !!response?.op && response.op !== "error" && !response.error, op: response?.op }),
        error => ({ ok: false, error: errText(error) }));
      return result;
    };
    log("離線生產：工作已開始，執行遊戲的立即下線");
    if (!active()) throw new Error("工作已停止，保留桌寵");
    offlineLifeJob.logoutAttempted = true;
    g.net.request = trackedRequest;
    try {
      await timed(logout(), 20000, "遊戲下線");
      const ack = receipt ? await timed(receipt, 1000, "確認下線回應") : null;
      const confirmed = () => !charNow() && (ack?.ok || logoutSerial > serial);
      if (!(await waitFor(confirmed, 3000)))
        throw new Error("尚未確認下線成功，已暫停自動登入與練功；請重新連線後再試");
      S.status = "login"; S.character = null; schedulePost();
      log("離線生產：下線已確認" + (ack?.op ? "（" + ack.op + "）" : ""));
      offlineLifeJob.done = true;
    } finally {
      if (g.net.request === trackedRequest) g.net.request = request;
    }
  }
  async function offlineLifeStart(cfg) {
    if (offlineLifeJob?.hold) offlineLifeJob = null; // 使用者再次按鈕才重試，不自行恢復練功。
    if (offlineLifeJob) return { error: "已在執行回城掛生產" };
    if (!cfg || !cfg.skill || !LP || S.status !== "ingame" || !charNow())
      return { error: "請先登入角色並設定生活技能" };
    const api = G();
    const missing = ["item", "state", "joinRoom", "logoutCharacter"].filter(k => typeof api?.[k] !== "function");
    if (typeof api?.net?.request !== "function") missing.push("net.request");
    if (typeof api?.logoutOp !== "string" || !api.logoutOp) missing.push("logoutOp");
    if (missing.length) return { error: "離線生產介面尚未接妥（" + missing.join("、") + "），請更新並重新連線；尚未回城或停止工作" };
    const gather = (window.RajaCodex.gatherSkills || []).find(s => s.skill === cfg.skill);
    if (!gather && cfg.mode === "recipe" && !LP.byNo.has(cfg.recipe))
      return { error: "請先在生活技能設定選好製作配方" };
    const previous = { auto: AUTO, on: LIFE_ON, follow: !!G().autoFollowStore?.getState().on };
    const job = offlineLifeJob = { working: false, done: false };
    let owned = false;
    try {
      log("離線生產：準備回主城，沿用目前生活技能設定");
      if (!(await waitFor(() => !busy, 45000))) throw new Error("目前自動操作尚未完成，請稍後重試");
      busy = true; owned = true; job.working = true;
      if (S.dead) throw new Error("角色已倒下，請先復活再掛生產");
      AUTO = { ...AUTO, life: { ...cfg, enabled: true } }; LIFE_ON = true;
      if (previous.follow && G().autoFollowSet) await timed(G().autoFollowSet(false), 10000, "暫停跟隨隊長");
      const own = (G().towns || []).find(t => t.nation === S.nation);
      const home = (AUTO.supply?.town && townInfo(AUTO.supply.town)) || (own && townInfo(own.mapId));
      if (!S.town) {
        if (!home) throw new Error("找不到回城地點");
        const err = await timed(G().joinRoom(home.mapId, { town: true }), 30000, "回主城");
        if (err) throw new Error(errText(err));
        if (!(await waitFor(() => S.town && S.mapId === home.mapId, 20000))) throw new Error("尚未確認回到主城");
      }
      // 停下舊工作，確保交給離線的就是本次設定；不送停止指令到登出之後。
      if (charNow()?.mk) await timed(G().net.request({ op: "craft", recipe: 0, count: 0 }), 20000, "停止舊製作");
      if (charNow()?.gat) await timed(G().net.request({ op: "gather", skill: 0 }), 20000, "停止舊採集");
      if (!(await waitFor(() => charNow() && !charNow().mk && !charNow().gat, 5000))) throw new Error("舊工作尚未停止");
      lifeKey = ""; nextLifeAt = 0; lifeError = ""; lifeStopPending = false;
      const end = Date.now() + 180000;
      while (!job.done && Date.now() < end) {
        if (S.status !== "ingame" || !S.town || S.dead || !charNow()) throw new Error("角色連線或城內狀態已改變");
        await lifeTick(AUTO.life);
        if (job.done) break;
        if (lifeError) throw new Error(lifeError);
        if (gather) {
          const active = () => S.town && charNow()?.gat === cfg.skill;
          if (!(await waitFor(active, 5000))) throw new Error("伺服器尚未確認開始採集");
          await offlineLifeLogout(active);
        } else if (/^完成/.test(lifeState)) throw new Error(lifeState);
        if (!job.done) await sleep(250);
      }
      if (!job.done) throw new Error("準備生產逾時，保留桌寵");
      log("離線生產：伺服器已確認下線，可以關閉此桌寵");
      return { ok: true };
    } catch (e) {
      // 取消尚未執行的 5 秒倒數，避免錯誤後被遊戲自動下線。
      const panel = document.querySelector('[data-afk-logout]');
      if (panel) [...panel.querySelectorAll('button')].find(b => b.textContent.trim() === "取消")?.click();
      log("離線生產沒有完成：" + errText(e), "warn");
      return { error: errText(e), hold: true };
    } finally {
      AUTO = previous.auto; LIFE_ON = previous.on;
      if (owned) busy = false;
      // 成功後維持互斥，等主程式關閉視窗，防止自動重啟工作。
      if (!job.done) {
        job.hold = true;
        log("離線生產未完成：保持暫停，不恢復打怪或跟隨；可重試此按鈕或手動重新連線", "warn");
      }
    }
  }
  Object.defineProperty(window, "__rajaPetOfflineLife", { value: Object.freeze({ start: offlineLifeStart }) });

  /**
   * 在主城先喝藥把 HP／MP 補滿再回練功（使用者 2026-11-23：復活後、補給回城後先用設定的藥水補滿）。
   * 跟遊戲快捷列喝藥一樣送 useItem{from:背包格}；用自動補給設定的紅水／藍水，沒指定就用背包裡回得最少的那種（省著用好藥）。
   * 差不到半瓶的量就不喝（免得浪費一整瓶）；喝了沒回、出錯幾次就停，不影響回練功。
   */
  let townTopKey = "", townArrivedAt = 0, townWas = false;
  setInterval(() => { const t = !!S.town; if (t && !townWas) townArrivedAt = Date.now(); townWas = t; }, 500);
  async function topUpInTown(what, supplyCfg) {
    const g = G(), c = S.character;
    if (!c || S.dead || !S.town || !g.net || !g.store || !g.invView || !(c.maxHp > 0)) return;
    const cfg = supplyCfg || (AUTO && AUTO.supply) || {};
    const heals = (kind) => { try { return new Map((g.potionChoices[kind] || []).map((t) => [t.itemNo, kind === "hp" ? t.healHp : t.healMp])); } catch { return new Map(); } };
    const used = { hp: 0, mp: 0 };
    for (const kind of ["hp", "mp"]) {
      const maxKey = kind === "hp" ? "maxHp" : "maxMp";
      const heal = heals(kind);
      const pinned = potions.selection(kind, cfg[`${kind}Item`]);
      const ids = pinned ? [pinned] : potions.types[kind].map(([id]) => id);
      let fails = 0;
      for (let n = 0; n < 60 && fails < 3; n++) {
        const max = c[maxKey], cur = c[kind];
        if (!(max > 0) || !(cur < max) || S.dead || !S.town) break;
        const bag = (invNow() || {}).bag || [];
        // 沒指定：挑背包裡有的、回最少的那種
        const choices = ids.filter((id) => potions.count({ bag }, id) > 0).sort((a, b) => (heal.get(a) || 0) - (heal.get(b) || 0));
        const id = choices[0];
        if (!id) break;
        const h = heal.get(id) || 0;
        // 缺的量不到這瓶一半就不喝（省藥）；但 MP 很少的職業（最小的藍水都比缺的多很多）缺三成以上照喝，才會真的補滿（使用者 2026-12-17）
        if (h > 0 && max - cur < Math.min(h / 2, max * 0.3)) break;
        const slot = bag.findIndex((s) => Array.isArray(s) && s[0] === id);
        try {
          const r = await timed(g.net.request({ op: "useItem", from: slot }), 30000, "喝藥");
          if (r && r.error) throw new Error(errText(r.error));
        } catch (e) { fails++; await sleep(1200); continue; }
        used[kind]++;
        if (!(await waitFor(() => c[kind] > cur, 3000))) { fails++; continue; }
        fails = 0;
        // 遊戲的藥水是慢慢回（2026-12-17 劍士喝 3 瓶藍水時 MP 才回到一半）：等回復停下來再決定要不要喝下一瓶
        for (let k = 0, last = -1, still = 0; k < 12 && still < 2 && c[kind] < c[maxKey] && !S.dead; k++) { await sleep(600); if (c[kind] === last) still++; else { still = 0; last = c[kind]; } }
        await sleep(randMs(300, 700));
      }
    }
    if (used.hp || used.mp) { townTopKey = JSON.stringify([S.character?.name, roomMetaNow()?.id, townArrivedAt]); } // 已經補過，進城那次不再重喝
    if (used.hp || used.mp) log(`${what}：喝藥補滿（紅水 ${used.hp} 瓶、藍水 ${used.mp} 瓶，HP ${c.hp}/${c.maxHp}、MP ${c.mp}/${c.maxMp}）`);
  }


  const roomTier = room => Number.isInteger(room?.tier) && room.tier >= 0 && room.tier <= 3 ? room.tier : 0;
  let soloPrivate = null;
  async function enterSoloPrivate(target, room) {
    const g = G(), tier = roomTier(room), c = soloPrivate;
    if (c && c.mapId === target.id && c.tier === tier) {
      if (roomCode() === c.code && !S.town && S.mapId === c.mapId) return;
      const err = await timed(g.joinRoom(target.id, { code: c.code }), 30000, '回單人私人房');
      if (!err && await waitFor(() => !S.town && S.mapId === target.id && roomCode() === c.code, 10000)) return;
      soloPrivate = null;
    }
    if (!partyNow()) await partyReq({ act: 'create', open: false });
    const err = await timed(g.joinRoom(target.id, { hunt: 'private', ...(tier ? { tier } : {}) }), 30000, '開單人私人房');
    if (err) throw new Error('開不了單人私人房：' + err);
    if (!await waitFor(() => !S.town && S.mapId === target.id, 20000)) throw new Error('等待單人私人房逾時');
    const code = roomCode();
    soloPrivate = code ? { mapId: target.id, tier, code } : null;
  }

  /** 回練功地圖，自動戰鬥恢復成 autoMode（離開練功圖前的樣子）。 */
  async function backToHunt(target, autoMode, what, supplyCfg) {
    const g = G();
    if (wbWant()) { wbRemember(target, autoMode); log(`${what}：世界王進行中，先去世界王`); return; }
    if (LIFE_ONLY) { log(`${what}，練生活技能中：留在主城`); return; }
    try { await topUpInTown(what, supplyCfg); } catch (e) { log(`${what}：喝藥補滿沒有完成（${errText(e)}），照樣回去`, "warn"); }
    if (treasureJob && treasureRunOpen()) { await humanPause(); await treasureRejoin(`${what}，回藏寶圖`); restoreAuto(autoMode); return; }
    { const tm = treasureSkipNow() ? null : treasureMateRun(); if (tm) { await humanPause(); log(`${what}，跟 ${tm.mate} 回藏寶圖`); const err = await timed(G().joinRoom(tm.place, { mate: tm.mate }), 30000, "回藏寶圖"); if (!err) { restoreAuto(autoMode); return; } log(`回不了隊友的藏寶圖（${errText(err)}），改回練功圖`, "warn"); } } // 隊友開的藏寶圖 // 自動藏寶圖：補給、復活完回藏寶圖，不回練功圖
    const soloRoom = (supplyCfg || AUTO?.supply)?.huntRoom;
    if (!TEAM && soloRoom?.kind === 'private' && target) {
      await humanPause();
      await enterSoloPrivate(target, soloRoom);
      restoreAuto(autoMode);
      log(`${what}，回到「${target.name}」單人私人房（${['普通','困難','地獄','煉獄'][roomTier(soloRoom)]}）繼續打`);
      await walkBackToSpot(autoMode);
      return;
    }
    // 組隊中：回隊伍的房間；隊員還沒有隊伍房間就留在主城等隊長
    const dest = teamDest();
    if (dest) {
      await humanPause();
      try {
        await joinTeamRoom(dest, autoMode, what);
        await walkBackToSpot(autoMode);
        return;
      } catch (e) {
        if (TEAM || !target) throw e;
        log(`${what}：${errText(e)}，改回「${target.name}」`, "warn"); // 不是桌寵組隊、隊伍的房間又進不去：照一般回練功圖
      }
    } else {
      if (TEAM && TEAM.role === "member") { log(`${what}，組隊中：留在主城等 ${TEAM.leader}`); return; }
      // 公開房組隊的隊長，原本的房間已經沒了（leaderPub 清掉）：照組隊設定重新找一間，隊員會跟上
      if (TEAM && TEAM.role === "leader" && teamPublic() && TEAM.mapId) {
        await humanPause();
        await leaderToPublic(TEAM);
        await walkBackToSpot(autoMode);
        return;
      }
      if (TEAM?.role === 'leader' && !teamPublic() && TEAM.mapId) {
        await humanPause(); await enterPrivate(TEAM); leaderPrivRev = TEAM.room?.rev || 0;
        await walkBackToSpot(autoMode); return;
      }
      if (LIFE_ON) { log(`${what}，練生活技能中：留在主城`); return; }
      if (!target) { log(`${what}，不知道要回哪張練功地圖，先停在主城`, "warn"); return; }
      await humanPause();
    }
    const err2 =await timed(g.joinRoom(target.id, {}), 30000, "回狩獵地圖");
    if (err2) throw new Error(`回不了狩獵地圖「${target.name}」（${err2}）`);
    if (!(await waitFor(() => !S.town && S.mapId === target.id, 20000))) throw new Error(`等太久還沒進到狩獵地圖「${target.name}」`);
    await sleep(1000);
    restoreAuto(autoMode);
    log(`${what}，回到「${target.name}」繼續打`);
    await walkBackToSpot(autoMode);
  }

  // ---------- 練功圖裡走位：復活後走回倒下的地方、指定怪物 ----------
  // 2026-11-22 在主帳號實測遊戲指令：
  //   move{x,y}：伺服器自己找路走過去（遠的也行），自動戰鬥暫時變 manual，走到後約 3 秒自己恢復自動戰鬥
  //   seek{no}：小地圖下方「怪物」選單用的，走到最近一隻這種怪、用普攻開打（manual，打死後約 3 秒恢復自動）
  //   setAuto{locked:false}：manual 中送出就馬上回到自動戰鬥、目標不變，會照快捷欄設定放技能
  // auto.mode：auto＝自動戰鬥開著；locked＝玩家關掉自動戰鬥；manual＝自己操作中（過一下會自己恢復）。
  // 實體陣列：[id, 種類(1＝怪物), x, y, 方向, hp, maxHp, 外觀, 動作, 等級, …, 怪物編號(12)]
  const SPOT_NEAR = 4, MOB_NEAR = 6, SPOT_MAX_MS = 3 * 60 * 1000, SPOT_TTL_MS = 30 * 60 * 1000;
  let pendingSpot = null; // 復活時記下要走回去的地方，回到練功圖後才走
  let walking = false;
  const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const autoOn = () => G().net.post({ op: "setAuto", locked: false });
  /** 法師、祭司：遊戲允許一邊移動一邊施法（自動戰鬥中送 move 不會變 manual），走路時不必停下來打怪。 */
  const walkCaster = () => { try { return ["mage", "priest"].includes(G().state().character?.classId); } catch { return false; } };
  function liveMonsters() {
    const w = G().world;
    const out = [];
    if (!w || !w.entities) return out;
    for (const e of w.entities.values()) if (Array.isArray(e) && e[1] === 1 && e[5] > 0) out.push(e);
    return out;
  }
  /** 現在的戰鬥目標（活著的怪），沒有就 null。 */
  function currentTarget() {
    const w = G().world;
    const id = w && w.control && w.control[1];
    const e = id && w.entities.get(id);
    return Array.isArray(e) && e[1] === 1 && e[5] > 0 ? e : null;
  }
  /** 復活回到倒下的那張練功圖後，走回倒下的地方附近；路上看到怪就先開自動戰鬥打（會放技能），打完再走。 */
  async function walkBackToSpot(autoMode) {
    const spot = pendingSpot;
    pendingSpot = null;
    if (!spot || S.mapId !== spot.mapId || S.town || Date.now() - spot.at > SPOT_TTL_MS) return;
    const g = G();
    if (!g.world || !g.selfPos) return;
    if ((autoMode || (g.state().auto || {}).mode) === "locked") return; // 玩家關著自動戰鬥：不幫他走
    const here = g.selfPos();
    if (!here || cheb(here, [spot.x, spot.y]) <= SPOT_NEAR) return;
    // 有設「跟隨隊友」、隊友就在這間房：直接去找隊友（遊戲跟不上就由 guideTick 帶），不先繞回倒下的地方
    if (followName()) {
      await sleep(2500); // 等主程式把隊友座標轉過來
      const t = guideTarget(g.selfPos() || here);
      if (t) { log(`隊友 ${t.name} 在這間房：去找隊友，不繞回倒下的地方`); return; }
    }
    log(`走回倒下的地方附近（${spot.x}, ${spot.y}），${walkCaster() ? "一路走一路施法" : "路上看到怪就先打"}`);
    walking = true;
    try {
      const end = Date.now() + SPOT_MAX_MS;
      let lastMove = 0, lastPos = null, stillSince = Date.now();
      while (Date.now() < end) {
        if (S.dead || S.town || S.mapId !== spot.mapId || S.status !== "ingame") return;
        const me = g.selfPos();
        if (!me) return;
        if (cheb(me, [spot.x, spot.y]) <= SPOT_NEAR) { log("已走到倒下的地方附近，繼續打"); break; }
        if (!lastPos || cheb(me, lastPos) > 0) { lastPos = me; stillSince = Date.now(); }
        const mode = (g.state().auto || {}).mode;
        const near = liveMonsters().some((e) => cheb(me, [e[2], e[3]]) <= MOB_NEAR);
        const tgt = currentTarget();
        if (walkCaster()) {
          // 法師／祭司邊走邊放：送 move 後自動戰鬥仍是 auto、照快捷列施法（2026-12-08 實測），所以不停下來打，一路走過去。
          if (mode === "manual") autoOn();
          if (mode !== "auto" || Date.now() - lastMove > 2000 || Date.now() - stillSince > 3000) {
            g.net.post({ op: "move", x: spot.x, y: spot.y });
            lastMove = Date.now();
            stillSince = Date.now();
          }
        } else if (near || (mode === "auto" && tgt && cheb(me, [tgt[2], tgt[3]]) <= MOB_NEAR)) {
          if (mode !== "auto") autoOn(); // 看到怪：馬上開自動戰鬥（放技能）
        } else if (mode === "auto" || Date.now() - stillSince > 3000 || Date.now() - lastMove > 8000) {
          g.net.post({ op: "move", x: spot.x, y: spot.y });
          lastMove = Date.now();
          stillSince = Date.now();
        }
        await sleep(1000);
      }
      if (Date.now() >= end) log("走回倒下的地方太久了，就地繼續打", "warn");
    } finally {
      walking = false;
      try { if ((g.state().auto || {}).mode === "manual") autoOn(); } catch {}
    }
  }

  // ---------- 找隊友（使用者 2026-11-30）----------
  // 死亡、回補後回到地圖，離隊友超過 30 格遊戲的「跟隨隊友」就不動了（「離太遠，暫停跟隨」）。
  // 到了地圖 20 秒還沒找到隊友 → 桌寵用 move 帶過去，到旁邊再交還給遊戲。
  //   隊友在哪：同一間房的其他桌寵由主程式每 2 秒把座標轉過來（__rajaPetGuide.set）；不是桌寵的隊友只有畫面範圍內看得到才知道。
  //   找誰：「跟隨隊友」設的那位；沒設就組隊練功的隊長（自己是隊長就找最近的隊員），沒設的只在剛到地圖時帶一次，之後照自動戰鬥自己打。
  const GUIDE_WAIT_MS = 20000, GUIDE_MAX_MS = 180000;
  let guideMates = [], guideAt = 0, guideRoom = "", guideFound = false, guideFarSince = 0, guideNextAt = 0;
  function guidePos() {
    const g = G(), p = g && g.selfPos && g.selfPos();
    if (S.status !== "ingame" || S.town || S.dead || !Array.isArray(p) || !roomCode()) return null;
    return { name: myName(), room: roomCode(), x: p[0], y: p[1] };
  }
  Object.defineProperty(window, "__rajaPetGuide", { value: Object.freeze({
    pos: guidePos,
    set: (list) => { guideMates = Array.isArray(list) ? list.filter((m) => m && typeof m.name === "string" && Number.isFinite(m.x) && Number.isFinite(m.y)) : []; guideAt = Date.now(); },
  }) });
  function followName() { try { return (G().upkeepGet && G().upkeepGet().follow) || ""; } catch { return ""; } }
  /** 隊友現在的位置 [x, y]，不在同一間房或不知道在哪回 null。 */
  function matePos(name) {
    const m = Date.now() - guideAt < 8000 && guideMates.find((x) => x.name === name && x.room === roomCode());
    if (m) return [m.x, m.y];
    const row = memberByName(name), e = row && posOf(row[0]);
    return e && Number.isFinite(e[0]) ? e : null;
  }
  function guideTarget(me) {
    const name = followName();
    if (name && name !== myName()) { const at = matePos(name); return at ? { name, at } : null; }
    if (!TEAM) return null;
    const names = TEAM.role === "member" ? [TEAM.leader] : TEAM.members || [];
    return names.map((n) => ({ name: n, at: matePos(n) })).filter((x) => x.at).sort((a, b) => cheb(me, a.at) - cheb(me, b.at))[0] || null;
  }
  const guideOk = () => {
    const meta = roomMetaNow();
    return S.status === "ingame" && !S.dead && !S.town && !PAUSED && !LIFE_ONLY && !reviveHolding() && !wbIn() && !towerIn() && !wbWant() && !TRADE && !!meta && !meta.duel && !meta.practice && !meta.dmg &&
      (G().state().auto || {}).mode !== "locked";
  };
  async function guideTick() {
    if (dodgeBusy()) return;
    const g = G();
    if (!AUTO || !g || !g.world || !g.selfPos || !g.net) return;
    const room = S.town ? "" : roomCode() || "";
    if (room !== guideRoom) { guideRoom = room; guideFound = false; guideFarSince = 0; guideNextAt = 0; }
    if (!room || walking || busy || !guideOk()) { if (!walking) guideFarSince = 0; return; }
    const me = g.selfPos(), t = me && guideTarget(me);
    if (!t) { guideFarSince = 0; return; }
    const follow = followName() === t.name, range = follow ? (g.upkeepGet().followRange || 6) : 8;
    if (cheb(me, t.at) <= (follow ? Math.max(range + 4, 12) : 20)) { guideFarSince = 0; guideFound = true; return; }
    if (!follow && guideFound) return;
    if (!guideFarSince) guideFarSince = Date.now();
    if (Date.now() - guideFarSince < GUIDE_WAIT_MS || Date.now() < guideNextAt) return;
    await guideRun(room, range);
  }
  /** 帶到隊友旁邊；路上被擋住不動就先打一下再走。 */
  async function guideRun(room, range) {
    const g = G();
    walking = true;
    let done = false, name = "";
    try {
      const end = Date.now() + GUIDE_MAX_MS, stop = Math.max(3, range - 1);
      let goal = null, lastMove = 0, lastPos = null, stillSince = Date.now(), lostSince = 0, fightUntil = 0, n = 0;
      while (Date.now() < end) {
        if (!guideOk() || roomCode() !== room) return;
        const me = g.selfPos(), t = me && guideTarget(me);
        if (!t) {
          if (!lostSince) lostSince = Date.now();
          if (Date.now() - lostSince > 10000) return;
        } else {
          lostSince = 0;
          const d = cheb(me, t.at);
          if (!name) { name = t.name; log(`離隊友 ${name} 太遠（${d} 格），遊戲 20 秒內沒有帶過去，由桌寵帶路`); }
          if (d <= stop) { done = true; log(`已走到隊友 ${t.name} 附近`); return; }
          if (!lastPos || cheb(me, lastPos) > 0) { lastPos = me; stillSince = Date.now(); }
          const still = Date.now() - stillSince;
          if (Date.now() < fightUntil) { /* 先打擋路的怪 */ }
          else if (!walkCaster() && still > 8000 && liveMonsters().some((e) => cheb(me, [e[2], e[3]]) <= MOB_NEAR)) { autoOn(); fightUntil = Date.now() + 8000; stillSince = Date.now() + 8000; }
          else if (!goal || cheb(goal, t.at) > 4 || Date.now() - lastMove > 5000 || (still > 2500 && Date.now() - lastMove > 2500) || (g.state().auto || {}).mode === "auto") {
            // 隊友站的那格走不上去：走他旁邊，走不動就換一邊
            const side = me[0] <= t.at[0] ? -1 : 1, offs = [[side, 0], [0, -1], [0, 1], [-side, 0], [side * 2, 1], [side * 2, -1]];
            const [dx, dy] = offs[still > 2500 ? n++ % offs.length : 0];
            g.net.post({ op: "move", x: Math.max(0, t.at[0] + dx), y: Math.max(0, t.at[1] + dy) });
            goal = t.at; lastMove = Date.now();
          }
        }
        await sleep(1000);
      }
      log(`走去隊友 ${name} 旁邊太久了，先就地打，1 分鐘後再試`, "warn");
    } finally {
      walking = false;
      guideFarSince = 0;
      guideFound = guideFound || done;
      guideNextAt = Date.now() + (done ? 5000 : 60000);
      try { if ((g.state().auto || {}).mode === "manual" && !S.dead && !S.town) autoOn(); } catch {}
    }
  }
  setInterval(() => { guideTick().catch(() => {}); }, 1000);

  // 指定怪物（自動補給設定裡選的；只在那隻怪出現的地圖生效）：
  //   目標不是指定的怪、身邊 MOB_NEAR 格內也沒有正在打的 → 用遊戲「怪物」選單的 seek 走過去；走到旁邊就開回自動戰鬥（放技能）。
  //   被別的怪貼身（目前目標在 3 格內）就先照自動戰鬥打掉再找（使用者 2026-11-22 選「先打身邊的再找」）。
  function mobsOf(m){
    const g=G();
      try { if (g.mapMonsters) return g.mapMonsters(m).monsters.map(x => ({ no: x.no, name: x.name, levelMin: x.levelMin, levelMax: x.levelMax, boss: !!x.boss })); } catch {}
      return (m.monsters || []).map(x => ({ no: x.no, name: `#${x.no}`, levelMin: x.levelMin, levelMax: x.levelMax, boss: false }));
  }

  // 原生掛機指定怪物：讀寫遊戲 targetMonstersByMap，由遊戲自己選怪與尋路。
  function nativeTargets(){
    try{const u=G()?.upkeepGet?.();if(!u||!("targetMonstersByMap" in u))return {available:false};
      return {available:true,byMap:u.targetMonstersByMap||{},mapId:S.mapId||""};
    }catch{return {available:false};}
  }
  function writeNativeTargets(mapId,monsters){
    const current=nativeTargets();
    if(!current.available)return {error:"遊戲原生指定怪物尚未就緒"};
    const map=(G().huntMaps||[]).find(m=>m.id===mapId);
    if(!map||!Array.isArray(monsters)||monsters.length>32)return {error:"指定怪物的地圖或數量不正確"};
    const allowed=new Set(mobsOf(map).map(m=>m.no));
    if(monsters.some(n=>!Number.isInteger(n)||!allowed.has(n)))return {error:"指定怪物不在這張地圖"};
    const list=[...new Set(monsters)],byMap={...current.byMap};
    if(list.length)byMap[mapId]=list;else delete byMap[mapId];
    if(JSON.stringify(current.byMap[mapId]||[])!==JSON.stringify(list))setUpkeep({targetMonstersByMap:byMap});
    return {ok:true};
  }
  function writeUserNativeTargets(mapId,monsters){
    const result=writeNativeTargets(mapId,monsters);
    const cmd=AUTO?.nativeTarget;
    if(result.ok&&cmd?.mapId===mapId){
      nativeCommandDone=cmd.id;
      const id=G()?.state?.().character?.id;
      if(id&&typeof localStorage!=="undefined")localStorage.setItem("idle:petTargetsCommand:"+id,cmd.id);
    }
    return result;
  }
  let nativeCommandDone="",nativeMigrated=false;
  function syncNativeTargets(){
    if(!nativeTargets().available)return false;
    if(!AUTO)return true;
    if(!nativeMigrated){
      const id=G()?.state?.().character?.id;
      if(id&&typeof localStorage!=="undefined"){
        const key="idle:petTargetsNative:"+id;
        if(!localStorage.getItem(key)){
          for(const old of [AUTO.supply,TEAM&&{huntMob:TEAM.mob,huntMobMap:TEAM.mapId}]){
            if(old?.huntMob>0&&old.huntMobMap&&!Object.prototype.hasOwnProperty.call(nativeTargets().byMap,old.huntMobMap))writeNativeTargets(old.huntMobMap,[old.huntMob]);
          }
          localStorage.setItem(key,"1");
        }
        nativeMigrated=true;
      }
    }
    const cmd=AUTO.nativeTarget;
    if(cmd&&cmd.id!==nativeCommandDone){
      const id=G()?.state?.().character?.id;
      const key=id?"idle:petTargetsCommand:"+id:null;
      if(key&&typeof localStorage!=="undefined"&&localStorage.getItem(key)===cmd.id){nativeCommandDone=cmd.id;return true;}
      const result=writeNativeTargets(cmd.mapId,cmd.monsters);
      nativeCommandDone=cmd.id;
      if(key&&typeof localStorage!=="undefined")localStorage.setItem(key,cmd.id);
      if(result.error)log("指定怪物："+result.error,"warn");
    }
    return true;
  }

  Object.defineProperty(window,"__rajaPetTargets",{value:Object.freeze({get:nativeTargets,set:writeUserNativeTargets})});
  function huntTargetSettings() {
    if(TEAM)return {huntMob:TEAM.mob||0,huntMobMap:TEAM.mapId||"",huntBossFirst:TEAM.bossFirst===true,huntBossMap:TEAM.mapId||""};
    return AUTO?.supply||{};
  }
  // 首領標記讀遊戲的怪物種類，不靠名字或一般怪的怪物編號猜。
  function liveBosses(me) {
    const g=G();
    if(!g?.monsterKinds||!Number.isInteger(g.monsterKinds.boss))return [];
    return liveMonsters().filter(e=>e[10]===g.monsterKinds.boss)
      .sort((a,b)=>cheb(me,[a[2],a[3]])-cheb(me,[b[2],b[3]])||a[0]-b[0]);
  }

  let bossNativeActive = false, bossNativeSignature = '', bossNativeAt = 0;
  function bossNativeFilter(g, bosses) {
    if (!g?.upkeepSend || !g.upkeepGet) return;
    const prefs = g.upkeepGet();
    if (!prefs || !('targetMonstersByMap' in prefs)) return;
    if (!bosses.length) {
      if (bossNativeActive) { g.upkeepSend(prefs); bossNativeActive = false; bossNativeSignature = ''; }
      return;
    }
    const list = [...new Set(bosses.map(b => b[12]).filter(n => Number.isInteger(n) && n > 0))];
    if (!list.length) return;
    // 優先打王不能改成「只准打王」：保留玩家原本可打的小怪，沒指定則仍代表全打。
    const selected = prefs.targetMonstersByMap[S.mapId] || [];
    const allowed = selected.length ? [...new Set([...selected, ...list])] : [];
    const temporary = { ...prefs, ...('bossPriority' in prefs ? { bossPriority: true } : {}), targetMonstersByMap: { ...prefs.targetMonstersByMap, [S.mapId]: allowed } };
    const sig = JSON.stringify(temporary), now = Date.now();
    if (sig === bossNativeSignature && now - bossNativeAt < 5000) return;
    // 用遊戲原函式傳送一次性設定；upkeepGet、localStorage、UI 勾選都保留原值。
    g.upkeepSend(temporary); bossNativeActive = true; bossNativeSignature = sig; bossNativeAt = now;
  }

  const BOSS_SEARCH_PAUSE_MS = 60000;
  const nearbyBosses = (me) => liveBosses(me).filter(b => cheb(me, [b[2], b[3]]) <= 12);
  let bossSearchHold = null;
  const bossSearchKey = (g) => JSON.stringify([g.state().character?.id ?? myName(), S.mapId, roomMetaNow()?.code]);
  const bossSearchPaused = (g) => !!bossSearchHold && bossSearchHold.key === bossSearchKey(g) && Date.now() < bossSearchHold.until;
  function pauseBossSearch(g, id, selected = false) {
    const key = bossSearchKey(g);
    // 同一場持續打王不延長時間；找到新王才重新計時。
    if (!selected && bossSearchHold?.key === key && bossSearchHold.id === id) return;
    bossSearchHold = { key, id, until: Date.now() + BOSS_SEARCH_PAUSE_MS };
    log("已找到首領：暫停尋找 BOSS 1 分鐘，維持自動戰鬥");
  }
  let lastBossTargetAt=0,bossTargetId=0;
  function preferBoss(g,me,mode) {
    if (dodgeBusy()) return false;
    if(typeof g.targetEntity!=="function")return false;
    if (bossSearchHold && bossSearchHold.key !== bossSearchKey(g)) {
      bossSearchHold = null; bossTargetId = 0; lastBossTargetAt = 0;
    }
    if (bossSearchPaused(g)) {
      seekPending = false; seekMissUntil = 0;
      const held = g.world?.entities?.get(bossSearchHold.id);
      // 只保留已找到的王；王死或暫時不在視野，也等滿一分鐘才找下一隻。
      const alive = Array.isArray(held) && held[1] === 1 && held[5] > 0 && held[10] === g.monsterKinds?.boss && cheb(me, [held[2], held[3]]) <= 12;
      bossNativeFilter(g, alive ? [held] : []);
      if (mode === "manual") autoOn();
      return true; // 不落到尋怪／seek，也不重新點王。
    }
    const bosses=nearbyBosses(me);
    if(!bosses.length){bossTargetId=0;bossNativeFilter(g,[]);return false;}
    bossApproach=null; // 走到附近了：交給下面鎖定＋自動戰鬥
    bossNativeFilter(g,bosses);
    const target=currentTarget();
    // 已在攻擊活著的首領就保持目標；auto.lockId 與目前目標可不同，不能因此重複點王。
    if(target&&bosses.some(b=>b[0]===target[0])){
      pauseBossSearch(g, target[0]);
      seekPending=false;seekMissUntil=0;
      if(mode==="manual")autoOn();
      return true;
    }
    const boss=bosses[0],now=Date.now();
    if(boss[0]===bossTargetId&&now-lastBossTargetAt<3000)return true;
    bossTargetId=boss[0];lastBossTargetAt=now;seekPending=false;seekMissUntil=0;
    // 與玩家點怪物相同的鎖定函式，指定實體，避免 seek 找到同編號的一般怪。
    if(g.targetEntity(boss[0])===false)return false;
    pauseBossSearch(g, boss[0], true);
    // target 命令可能讓伺服器切進手動攻擊；原本開著就緊接 setAuto，不能只檢查鎖定前是否 manual。
    if(mode==="auto"||mode==="manual")autoOn();
    return true;
  }
  // 遠方首領只能用座標接近，不能直接target整張地圖外的實體。
  // 2026-12-05 玩家回報「不管王在哪都不去找」：舊做法每走 3 格就開回自動戰鬥，自動戰鬥又把角色拉回身邊的小怪，等於原地踏步。
  // 改成一路走到王附近（12 格內）才交給 preferBoss 鎖定＋開自動戰鬥；走的途中不開自動戰鬥。
  // 走不動（卡 10 秒）或走太久（90 秒）就放棄這隻王 1 分鐘，接回自動戰鬥。
  const BOSS_WALK_MAX_MS = 90000, BOSS_WALK_STILL_MS = 10000;
  let bossApproach = null;
  const bossGiveUp = new Map();
  const stepToward = (me, to, keep) => [to[0] - Math.sign(to[0] - me[0]) * keep, to[1] - Math.sign(to[1] - me[1]) * keep];
  function endBossApproach(g, resume) {
    if (!bossApproach) return;
    bossApproach = null;
    if (resume && g?.state?.().auto?.mode === 'manual') autoOn();
  }
  function approachBoss(g, me, mode) {
    const key = bossSearchKey(g), now = Date.now();
    const boss = liveBosses(me).find(b => !(bossGiveUp.get(key + ':' + b[0]) > now));
    if (!boss || mode === 'locked') { endBossApproach(g, mode !== 'locked'); return false; }
    if (bossApproach?.key !== key || bossApproach?.id !== boss[0]) {
      bossApproach = { key, id: boss[0], start: now, still: now, last: me.slice(), moveAt: 0 };
      log(`優先首領：走向遠方的首領（約 ${cheb(me, [boss[2], boss[3]])} 格），到附近再鎖定`);
    }
    const a = bossApproach;
    if (cheb(me, a.last) > 0) { a.last = me.slice(); a.still = now; }
    if (now - a.start > BOSS_WALK_MAX_MS || now - a.still > BOSS_WALK_STILL_MS) {
      bossGiveUp.set(key + ':' + boss[0], now + BOSS_SEARCH_PAUSE_MS);
      log('優先首領：走不到首領附近，先照自動戰鬥打，1 分鐘後再找', 'warn');
      endBossApproach(g, true);
      return false;
    }
    // 自動戰鬥把角色拉走、或停下來了才重送；王會走動，每 5 秒照新位置再送一次。
    if (mode === 'auto' || (now - a.still > 2000 && now - a.moveAt > 3000) || now - a.moveAt > 5000) {
      const to = stepToward(me, [boss[2], boss[3]], 2);
      g.net.post({ op: 'move', x: to[0], y: to[1] });
      a.moveAt = now;
    }
    return true;
  }

  // ---------- 往怪多的地方前進（使用者 2026-12-05）----------
  // 練功時身邊沒什麼怪就走去整張地圖怪最密集的地方，免得在空地亂晃。設定在 worldBoss.crowd（安卓 Prefs 會原樣帶過這個物件）。
  // 順序：世界王 → 先找 BOSS → 這個 → 其他（法師短距離移動、指定怪物 seek）。
  const CROWD_R = 5, CROWD_MIN = 3, CROWD_NEAR = 8, CROWD_MAX_MS = 45000, CROWD_STILL_MS = 8000;
  let crowdWalk = null, crowdNextAt = 0;
  const crowdOn = () => AUTO?.worldBoss?.crowd === true;
  function endCrowd(g, resume, wait) {
    if (wait) crowdNextAt = Date.now() + wait;
    if (!crowdWalk) return;
    crowdWalk = null;
    if (resume && g?.state?.().auto?.mode === 'manual') autoOn();
  }
  function crowdMobs(g) {
    const prefs = g.upkeepGet?.() || {}, allowed = prefs.targetMonstersByMap?.[S.mapId], hunt = huntTargetSettings();
    return liveMonsters().filter(e => (!Array.isArray(allowed) || !allowed.length || allowed.includes(e[12])) &&
      (!hunt?.huntMob || hunt.huntMobMap && hunt.huntMobMap !== S.mapId || e[12] === hunt.huntMob));
  }
  function crowdTick(g, me, mode) {
    const now = Date.now();
    if (!crowdOn() || mode === 'locked' || (g.upkeepGet?.() || {}).follow) { endCrowd(g, mode !== 'locked'); return false; }
    const key = JSON.stringify([g.state().character?.id ?? myName(), S.mapId, roomMetaNow()?.code]);
    const mobs = crowdMobs(g), around = p => mobs.filter(e => cheb(p, [e[2], e[3]]) <= CROWD_R).length;
    const nearMe = mobs.filter(e => cheb(me, [e[2], e[3]]) <= CROWD_NEAR).length;
    if (crowdWalk) {
      const w = crowdWalk;
      if (w.key !== key) { crowdWalk = null; return false; }
      if (cheb(me, w.last) > 0) { w.last = me.slice(); w.still = now; }
      if (cheb(me, w.to) <= 3 || nearMe >= CROWD_MIN) { endCrowd(g, true, 20000); return false; }
      if (now - w.start > CROWD_MAX_MS || now - w.still > CROWD_STILL_MS) { endCrowd(g, true, 30000); return false; }
      if (mode === 'auto' || (now - w.still > 2000 && now - w.moveAt > 3000)) { g.net.post({ op: 'move', x: w.to[0], y: w.to[1] }); w.moveAt = now; }
      return true;
    }
    if (now < crowdNextAt || mode !== 'auto') return false;
    const tgt = currentTarget();
    if (tgt && cheb(me, [tgt[2], tgt[3]]) <= CROWD_NEAR) return false; // 正在打身邊的怪
    if (nearMe >= CROWD_MIN) return false; // 這裡怪夠多
    let best = null, bestCount = 0;
    for (const m of mobs) {
      const d = cheb(me, [m[2], m[3]]);
      if (d <= CROWD_NEAR) continue;
      const c = around([m[2], m[3]]);
      if (c > bestCount || (c === bestCount && best && d < cheb(me, [best[2], best[3]]))) { best = m; bestCount = c; }
    }
    if (!best || bestCount < CROWD_MIN || bestCount <= nearMe) { crowdNextAt = now + 10000; return false; }
    const to = stepToward(me, [best[2], best[3]], 1);
    crowdWalk = { key, to, start: now, still: now, last: me.slice(), moveAt: now };
    log(`附近怪太少：往怪多的地方移動（約 ${cheb(me, to)} 格外有 ${bestCount} 隻）`);
    g.net.post({ op: 'move', x: to[0], y: to[1] });
    return true;
  }

  // 法師無目標又原地停留時，只在附近試走幾格，不傳送、不重選BOSS。
  let mageTargetStep = null;
  const MAGE_HIT_MS = 5000, MAGE_HIT_R = 15;
  function mageTargetStepTick() {
    if (dodgeBusy()) return;
    const g = G(), meta = roomMetaNow(), st = g?.state?.(), me = g?.selfPos?.();
    if (!AUTO || PAUSED || LIFE_ONLY || busy || walking || reviveHolding() || S.dead || S.town || S.status !== "ingame" || !meta || meta.worldBoss !== undefined || meta.duel || meta.practice || meta.dmg || st?.character?.classId !== "mage" || !g.net || !me || !me.every(Number.isFinite)) {
      mageTargetStep = null; return false;
    }
    const key = JSON.stringify([st.character.id, S.mapId, meta.code]), now = Date.now(), mode = st.auto?.mode;
    if (mageTargetStep?.key !== key) mageTargetStep = null;
    if (currentTarget()) { mageTargetStep = null; return false; }
    if (mageTargetStep?.pending) return true;
    if (mode !== "auto") { mageTargetStep = null; return false; }
    if (!mageTargetStep) mageTargetStep = { key, anchor: [...me], last: [...me], since: now, nextAt: now + 6000, attempts: 0, pending: false, lost: now, hitAt: 0, tried: [] };
    const step = mageTargetStep;
    if (cheb(me, step.last) > 0) { step.last = [...me]; step.since = now; if (!step.attempts) step.anchor = [...me]; }
    const prefs = g.upkeepGet?.() || {}, followAt = prefs.follow ? matePos(prefs.follow) : null;
    const followLimit = followAt ? Math.max(prefs.followRange || 6, cheb(me, followAt)) : 0;
    const allowed = prefs.targetMonstersByMap?.[S.mapId], hunt = huntTargetSettings();
    const nearby = liveMonsters().filter(e => (!Array.isArray(allowed) || !allowed.length || allowed.includes(e[12])) && (!hunt?.huntMob || hunt.huntMobMap && hunt.huntMobMap !== S.mapId || e[12] === hunt.huntMob))
      .sort((a,b) => cheb(me,[a[2],a[3]]) - cheb(me,[b[2],b[3]]));
    // 使用者 2026-12-08：法師 5 秒還沒目標，就直接鎖定最近的怪（跟玩家點怪同一個函式），3 秒沒打上換下一隻。
    // 只鎖附近的怪（1.0.74 實測：鎖 60 格外的怪伺服器不理）；跟隨中只鎖隊友附近的怪，不擅自走散。
    if (now - step.lost >= MAGE_HIT_MS && now - step.hitAt >= 3000 && typeof g.targetEntity === "function") {
      const ok = e => cheb(me,[e[2],e[3]]) <= MAGE_HIT_R && (followAt ? cheb([e[2],e[3]],followAt) <= followLimit + 6 : !prefs.follow || cheb(me,[e[2],e[3]]) <= 6);
      let mob = nearby.find(e => ok(e) && !step.tried.includes(e[0]));
      if (!mob && step.tried.length) { step.tried = []; mob = nearby.find(ok); }
      if (mob) {
        step.hitAt = now; step.tried.push(mob[0]);
        log(`法師 ${Math.round((now - step.lost) / 1000)} 秒找不到目標：改打最近的怪（約 ${cheb(me,[mob[2],mob[3]])} 格）`);
        if (g.targetEntity(mob[0]) !== false) {
          autoOn(); // target 可能讓伺服器切成手動攻擊，緊接著開回自動戰鬥（同 preferBoss）
          step.nextAt = Math.max(step.nextAt, now + 3000);
          return true;
        }
      }
    }
    if (now - step.since < 6000 || now < step.nextAt) return false;
    if (prefs.follow && !followAt) return false; // 不知道隊友在哪時不擅自走散。
    const toward = nearby[0] ? [Math.sign(nearby[0][2]-me[0]), Math.sign(nearby[0][3]-me[1])] : null;
    const directions = [[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]];
    if (toward && (toward[0] || toward[1])) directions.unshift(toward);
    const occupied = new Set([...g.world.entities.values()].filter(e => Array.isArray(e) && e[5] > 0).map(e => e[2] + "," + e[3]));
    let dest;
    for (let i=0; i<directions.length && !dest; i++) {
      const [dx,dy] = directions[(step.attempts+i)%directions.length];
      for (const distance of [3,2]) {
        const p = [me[0]+dx*distance,me[1]+dy*distance];
        if (p[0] < 0 || p[1] < 0 || cheb(p,step.anchor) > 6 || occupied.has(p.join(",")) || followAt && cheb(p,followAt) > followLimit) continue;
        dest=p; break;
      }
    }
    step.nextAt = now + 8000;
    if (!dest) return false;
    step.attempts++; step.pending=true;
    log("法師附近找不到目標：短距離移動 " + cheb(me,dest) + " 格後接回自動戰鬥");
    // 留短暫時間走出原格，避免move後立刻setAuto取消移動；不切成locked。
    // 計時器及下一輪都會確認角色／房間，避免切圖後恢復到另一個角色。
    const resume = () => {
      step.pending=false;
      const latest=g.state(), room=roomMetaNow();
      if (dodgeBusy() || !AUTO || S.status !== "ingame" || S.dead || S.town || PAUSED || LIFE_ONLY || busy || walking || !room || room.worldBoss !== undefined || JSON.stringify([latest.character?.id,S.mapId,room.code]) !== key) return;
      if (latest.auto?.mode === "manual") restoreAuto("auto");
    };
    try { g.net.post({op:"move",x:dest[0],y:dest[1]}); }
    finally { setTimeout(resume, 1000); }
    return true;
  }
  // 試煉之塔：自動戰鬥開著卻 4 秒沒有目標（法師實測會站著不打，使用者 2026-12-09），直接鎖最近的怪（不看指定怪物、不走位），3 秒沒打上換下一隻。
  let towerTarget = null;
  function towerTargetTick() {
    const g = G(), st = g?.state?.(), me = g?.selfPos?.(), now = Date.now();
    if (dodgeBusy() || S.dead || PAUSED || LIFE_ONLY || !st || st.auto?.mode !== "auto" || typeof g.targetEntity !== "function" || !Array.isArray(me) || !me.every(Number.isFinite)) { towerTarget = null; return; }
    // 首領「減傷中」要引它放招（閃掉）才會露出「破綻」幾秒：破綻時全隊集火首領（塔有時間限制，打不完會被送出去）
    // 第 15 層等首領層是兩隻一組、一隻會吸收傷害（使用者 2026-12-09）：全隊一律集火同一隻首領。
    // 挑選順序全隊一致：露出破綻的 → 沒在減傷的 → 血量百分比低的 → 編號小的。
    const sNow = dodgeServerNow(g), alive = new Set(liveMonsters().map(e => e[0]));
    const chief = (st.roomMeta?.towerBoard?.chiefs || []).filter(c => c && alive.has(c.id))
      .sort((a, b) => ((b.exposedUntil || 0) > sNow) - ((a.exposedUntil || 0) > sNow) || !!a.shielded - !!b.shielded || (a.percent ?? 100) - (b.percent ?? 100) || a.id - b.id)[0];
    if (chief) {
      const cur = currentTarget(), curId = cur ? cur[0] : undefined;
      if (curId !== chief.id && now - (towerTarget?.chiefAt || 0) > 1500) {
        (towerTarget ||= { lost: now, hitAt: 0, tried: [] }).chiefAt = now;
        log((chief.exposedUntil || 0) > sNow ? "試煉之塔：首領露出破綻，集火首領" : "試煉之塔：集火首領");
        if (g.targetEntity(chief.id) !== false) autoOn();
      }
      return;
    }
    if (currentTarget()) { towerTarget = null; return; }
    const t = towerTarget || (towerTarget = { lost: now, hitAt: 0, tried: [] });
    if (now - t.lost < 4000 || now - t.hitAt < 3000) return;
    const mobs = liveMonsters().filter(e => cheb(me, [e[2], e[3]]) <= MAGE_HIT_R).sort((a, b) => cheb(me, [a[2], a[3]]) - cheb(me, [b[2], b[3]]));
    let mob = mobs.find(e => !t.tried.includes(e[0]));
    if (!mob && t.tried.length) { t.tried = []; mob = mobs[0]; }
    if (!mob) return;
    t.hitAt = now; t.tried.push(mob[0]);
    log(`試煉之塔：${Math.round((now - t.lost) / 1000)} 秒沒有目標，改打最近的怪（約 ${cheb(me, [mob[2], mob[3]])} 格）`);
    if (g.targetEntity(mob[0]) !== false) autoOn();
  }
  let lastSeekAt = 0, seekMissUntil = 0, seekNo = 0, seekPending = false;
  function mobTick() {
    if (dodgeBusy()) return;
    const native=syncNativeTargets();
    if (wbIn()) { bossNativeFilter(G(),[]); seekPending = false; bossApproach = null; crowdWalk = null; wbFight(); return; }
    if (towerIn()) { bossNativeFilter(G(),[]); seekPending = false; bossApproach = null; crowdWalk = null; towerTargetTick(); return; } // 試煉之塔裡交給遊戲自動戰鬥，不找怪、不走位
    // 組隊練功有指定怪物就用組隊的（只在組隊那張圖），不然用自動補給設定裡的
    const sup = huntTargetSettings();
    const no = sup && sup.huntMob;
    const bossFirst=!!sup.huntBossFirst&&(!sup.huntBossMap||sup.huntBossMap===S.mapId);
    const g = G();
    const mode = g && g.state && (g.state().auto || {}).mode;
    const me = g && g.world && g.selfPos && g.selfPos();
    const crowd = crowdOn();
    if (!bossFirst) bossApproach = null;
    if (!crowd) crowdWalk = null;
    if (!no && !bossFirst && !crowd) { bossNativeFilter(g,[]); seekPending=false; mageTargetStepTick(); return; }
    const seekHere = !!no && !(sup.huntMobMap && sup.huntMobMap !== S.mapId);
    if (PAUSED || LIFE_ONLY || reviveHolding() || busy || walking || S.dead || S.town || S.status !== "ingame" || !me || !g.net ||
      (!bossFirst && !crowd && !seekHere) || mode === "locked") { // locked＝玩家關掉自動戰鬥
      bossNativeFilter(g,[]);
      seekPending = false; // 中斷過就重新算
      bossApproach = null; crowdWalk = null; // 補給、復活等其他工作接手時不再送移動
      return;
    }
    if(bossFirst&&preferBoss(g,me,mode)){crowdWalk=null;return;}
    if(bossFirst&&approachBoss(g,me,mode)){crowdWalk=null;return;}
    if(crowd&&!seekHere&&crowdTick(g,me,mode))return;
    if (mageTargetStepTick()) return;
    bossNativeFilter(g,[]);
    if(native){seekPending=false;return;} // 原生掛機接手後不再另外送 seek。
    if(!seekHere||(g.net.supports&&!g.net.supports("seek")))return;
    if (no !== seekNo) { seekNo = no; seekMissUntil = 0; seekPending = false; }
    const now = Date.now();
    const tgt = currentTarget();
    if (tgt && tgt[12] === no) {
      seekPending = false;
      if (mode === "manual" && cheb(me, [tgt[2], tgt[3]]) <= 3) autoOn();
      return;
    }
    if (seekPending) {
      if (now - lastSeekAt < 8000) return; // 還在走過去
      // 8 秒都沒對上這種怪：大概這附近沒有，20 秒後再找，中間照自動戰鬥打
      seekPending = false;
      seekMissUntil = now + 20000;
      if (mode === "manual") autoOn();
      return;
    }
    if (tgt && cheb(me, [tgt[2], tgt[3]]) <= 3) return; // 先打身邊的
    if (now < seekMissUntil || now - lastSeekAt < 3000) return;
    g.net.post({ op: "seek", no });
    lastSeekAt = now;
    seekPending = true;
  }
  setInterval(() => { try { mobTick(); } catch {} }, 1500);

  // ---------- 自動戰鬥忽然停掉（使用者 2026-11-24：角色站樁被打死） ----------
  // 遊戲伺服器自己會停自動戰鬥／站著不動的情況（2026-11-24 讀遊戲程式，事件 [18, 種類, n, r]）：
  //   種類 5＝5 分鐘內死了 n 次「這張圖太難了：已暫停自動戰鬥」
  //   種類 10＝設置→掛機的「跟隨隊友」：n===1 隊友回來繼續跟隨；否則暫停跟隨、原地不動（r：1 不在房間、2 不在隊伍、3 倒下、4 太遠、5 走不過去）
  // 這兩種寫進紀錄；組隊練功中（一律開自動戰鬥）自動戰鬥被關掉超過 10 秒就打開，manual 卡超過 20 秒也接回自動。
  const FOLLOW_WHY = { 1: "不在這個房間", 2: "不在隊伍裡", 3: "倒下了", 4: "離太遠", 5: "走不過去" };
  function noteUpkeep(ev) {
    const [, kind, n, r] = ev;
    if (kind === 5) log(`遊戲：5 分鐘內死了 ${n} 次，遊戲暫停了自動戰鬥`, "warn");
    else if (kind === 10) {
      let who = "隊友";
      try { who = (G().upkeepGet && G().upkeepGet().follow) || who; } catch {}
      log(n === 1 ? `遊戲：${who} 回來了，繼續跟隨` : `遊戲：${who}${FOLLOW_WHY[r] || "走不過去"}，暫停跟隨（設置→掛機的「跟隨隊友」，暫停時原地不動）`, n === 1 ? "info" : "warn");
    }
  }
  // 王戰中維持 auto，讓原生攻擊／補血／輔助技能繼續運作。
  // 只在活著的首領戰或進行中的世界王恢復；停止練功、回城、離線與走位工作不介入。
  let bossAutoWatch = null;
  function watchBossAuto(g, mode) {
    if (dodgeBusy() || bossApproach || crowdWalk) return true; // 走向遠方首領／怪多的地方途中不開自動戰鬥
    const meta = roomMetaNow();
    if (!AUTO || PAUSED || LIFE_ONLY || S.dead || S.town || S.status !== "ingame" || busy || walking || reviveHolding() || !meta || meta.duel || meta.practice || meta.dmg) {
      bossAutoWatch = null;
      return false;
    }
    const now = Date.now(), key = JSON.stringify([g.state().character?.id ?? myName(), S.mapId, meta.code]);
    if (bossAutoWatch?.key !== key) bossAutoWatch = { key, mode, since: now, fixedAt: -Infinity, target: 0 };
    const watch = bossAutoWatch;
    if (watch.mode !== mode) { watch.mode = mode; watch.since = now; }
    const worldBoss = wbIn() && wbState()?.phase === WB_ACTIVE;
    if (wbIn() && !worldBoss) { bossAutoWatch = null; return false; }
    const bossKind = g.monsterKinds?.boss, target = currentTarget();
    if (Number.isInteger(bossKind) && target?.[10] === bossKind) watch.target = target[0];
    const remembered = watch.target && g.world?.entities?.get(watch.target);
    const stillAlive = Array.isArray(remembered) && remembered[1] === 1 && remembered[5] > 0 && remembered[10] === bossKind;
    const settings = huntTargetSettings();
    const preferred = settings?.huntBossFirst && (!settings.huntBossMap || settings.huntBossMap === S.mapId) && nearbyBosses(g.selfPos?.() || [0, 0]).length > 0;
    if (!worldBoss && !stillAlive && !preferred) { watch.target = 0; return false; }
    if (mode === "auto") return true;
    if (mode !== "locked" && mode !== "manual") return true;
    const delay = 3000;
    if (now - watch.since < delay || now - watch.fixedAt < delay) return true;
    watch.fixedAt = now; // 先記時間，送失敗也不要每輪連發。
    autoOn(); // setAuto locked:false，不用 toggleAuto，manual 才不會被切成關閉。
    log(worldBoss ? "世界王：自動戰鬥中斷，已重新開啟（攻擊與補血繼續）" : "首領戰：自動戰鬥中斷，已重新開啟（攻擊與補血繼續）", "warn");
    return true;
  }
  let modeNow = "", modeSince = 0, lastAutoFixAt = 0;
  function autoWatch() {
    if (dodgeBusy()) return;
    const g = G();
    if (!g || !g.state || !g.net) return;
    const mode = (g.state().auto || {}).mode || "";
    if (mode !== modeNow) { modeNow = mode; modeSince = Date.now(); }
    if (watchBossAuto(g, mode)) return;
    if (wbIn()) return; // 世界王已結束時不再開戰
    if (mode === "auto" || !AUTO || S.dead || S.town || S.status !== "ingame" || busy || walking || watching || PAUSED || reviveHolding()) return;
    const held = Date.now() - modeSince;
    if (Date.now() - lastAutoFixAt < 30000) return;
    if (mode === "locked" && TEAM && held > 10000) {
      lastAutoFixAt = Date.now();
      autoOn();
      log("自動戰鬥被關掉了（組隊練功中），重新打開", "warn");
    } else if (mode === "manual" && held > 20000) {
      lastAutoFixAt = Date.now();
      autoOn();
      log("自動戰鬥卡在手動操作 20 秒，接回自動戰鬥", "warn");
    }
  }
  setInterval(() => { try { autoWatch(); } catch {} }, 2000);
  /** 設定視窗顯示用：指定怪物現在在做什麼。 */
  function mobState() {
    const native=nativeTargets();
    if (bossApproach && !PAUSED && !LIFE_ONLY) return "先找 BOSS：走向遠方的首領";
    if (crowdWalk && !PAUSED && !LIFE_ONLY) return "往怪多的地方移動中";
    if(native.available && !huntTargetSettings()?.huntBossFirst){
      const list=native.byMap[S.mapId]||[];
      return list.length?"使用遊戲原生掛機指定怪物："+list.map(no=>{const map=(G().huntMaps||[]).find(m=>m.id===S.mapId);return (map&&mobsOf(map).find(m=>m.no===no)?.name)||String(no);}).join("、"):"使用遊戲原生掛機選怪（目前地圖不指定）";
    }
    const sup = huntTargetSettings();
    const bossFirst=!!sup?.huntBossFirst;
    if (!sup || (!sup.huntMob&&!bossFirst)) return crowdOn() ? "練功時會往怪多的地方前進" : "";
    if(PAUSED)return "停止練功中，暫停找怪";
    if(LIFE_ONLY)return "練生活技能中，暫停找怪";
    if (walking) return "走回倒下的地方中";
    if (watching) return "遊戲視窗開著，暫停找怪";
    if (S.dead || S.town || S.status !== "ingame") return "不在練功圖，回到練功圖後開始找";
    if (bossFirst && sup.huntBossMap && sup.huntBossMap !== S.mapId) return "不在優先BOSS的地圖，照一般自動戰鬥";
    if (bossFirst && bossSearchPaused(G())) return `已找到首領：暫停尋找 BOSS，剩 ${Math.ceil((bossSearchHold.until - Date.now()) / 1000)} 秒（自動戰鬥繼續）`;
    if (sup.huntMobMap && sup.huntMobMap !== S.mapId) return "不在指定怪物的地圖，照一般自動戰鬥";
    try {
      const g = G();
      if ((g.state().auto || {}).mode === "locked") return "自動戰鬥關著，不找怪";
      const tgt = currentTarget();
      if(bossFirst&&(!sup.huntBossMap||sup.huntBossMap===S.mapId)){
        if(!g.targetEntity||!g.monsterKinds)return "遊戲首領鎖定介面尚未就緒，暫用原本尋怪";
        const bosses=nearbyBosses(g.selfPos());
        if(bosses.length)return tgt&&bosses.some(b=>b[0]===tgt[0])?"優先打 BOSS：正在攻擊首領":"優先找 BOSS：正在鎖定首領";
        if(native.available && native.byMap[S.mapId]?.length) return "先找 BOSS：目前沒有存活首領，繼續打遊戲指定的怪物";
        if(!sup.huntMob)return "先找 BOSS：目前沒有存活首領，" + (native.available && native.byMap[S.mapId]?.length ? "繼續打遊戲指定的怪物" : "照一般自動戰鬥");
      }
      if (tgt && tgt[12] === sup.huntMob) return "正在打指定的怪";
      if (Date.now() < seekMissUntil) return "附近找不到指定的怪，稍後再找（先打身邊的）";
      if (seekPending) return "走去找指定的怪";
      return tgt ? "先打身邊的怪" : "找怪中";
    } catch { return ""; }
  }

  async function supplyRun(cfg, opts = {}) {
    const g = G();
    let town = townInfo(cfg.town);
    if (!town) throw new Error("設定的主城不在遊戲的主城清單裡");
    const target = huntTarget(cfg);
    const back = target.id, backName = target.name;
    const autoMode = opts.autoMode || supplyResumeMode || (g.state().auto && g.state().auto.mode);
    supplyResumeMode = autoMode;
    const enterTown = async (t, why) => {
      if (S.town && S.mapId === t.mapId) return; // 已經在這個主城（例如剛復活）就不用再進一次
      log(`補給：${why}「${t.name}」買東西`);
      const err = await timed(g.joinRoom(t.mapId, { town: true }), 30000, "回主城");
      if (err) throw new Error(`回不了主城「${t.name}」（${err}）`);
      if (!(await waitFor(() => S.town && S.mapId === t.mapId, 20000))) throw new Error(`等太久還沒進到主城「${t.name}」`);
      await sleep(1500);
    };
    await enterTown(town, "回");
    // 有自動販售規則：先賣掉要賣的（空出背包、拿到金幣再買藥）
    if (AUTO && AUTO.sellRules && AUTO.sellRules.length) { try { await sellHere(AUTO.sell || {}, town); } catch (e) { log(`販售沒有完成：${errText(e)}`, "warn"); } }
    // 商人被擋住、走位後還是走不到：傳送到其他有賣這間店東西、傳送得過去的主城買（使用者 2026-11-22）
    const tried = new Set([town.mapId]);
    const buyAnywhere = async (plan, units, what) => {
      for (;;) {
        try {
          return await buy(plan, units, what);
        } catch (e) {
          if (!e || !e.unreachable) throw e;
          closeShop();
          const own = S.nation;
          const others = (g.towns || []).map((t) => townInfo(t.mapId)).filter((t) => t && !tried.has(t.mapId) && t.shops.has(plan.shop))
            .sort((a, b) => Number(b.nation === own) - Number(a.nation === own)); // 自己國家的主城先試
          let moved = false;
          if (others.length) log(`補給：${errText(e)}，改去別的主城`, "warn");
          for (const t of others) {
            tried.add(t.mapId);
            try {
              await enterTown(t, "傳送到");
              town = t;
              moved = true;
              break;
            } catch (e2) {
              log(`補給：${errText(e2)}，再換一個`, "warn");
            }
          }
          if (!moved) throw new Error(`${errText(e)}，其他主城也去不了，這次沒有買`);
        }
      }
    };
    const c = S.character || {};
    // 指定種類只計算並購買該種；未指定時保留遊戲快速補給的選法。
    const before = invNow();
    if (!before) throw new Error("背包資料尚未載入，沒有購買藥水");
    const order = [["hp", cfg.hpTo, c.maxHp, "紅水"], ["mp", cfg.mpTo, c.maxMp, "藍水"]];
    const priority = kind => {
      const n = potionCount(cfg, before, kind), min = cfg[`${kind}Min`] || 0;
      return min > 0 && n < min ? (n === 0 ? 0 : 1) : 2;
    };
    order.sort((a, b) => priority(a[0]) - priority(b[0]));
    for (const [kind, to, max, name] of order) {
      if (!(to > 0)) continue;
      // 遊戲一次最多買 buyLimit 份（藥水 9999），一格可疊到 100 萬，超過就分好幾次買，直到身上的數量到設定值
      for (let round = 0; round < 120; round++) {
        const inv = invNow();
        if (!inv) throw new Error("背包資料尚未載入，沒有購買藥水");
        const have = potionCount(cfg, inv, kind);
        const selected = potions.selection(kind, cfg[`${kind}Item`]);
        let plan, title = name;
        if (selected) {
          title = potions.name(kind, selected);
          plan = potions.plan(g, inv, selected, to, (S.character || {}).gold || 0, town.shops);
          if (plan.status === "enough") break;
          if (plan.status === "unavailable") { log(`補給：這一版遊戲無法讀取指定藥水的商店資料，沒有購買${title}`, "warn"); break; }
          if (plan.status === "not-sold") { log(`補給：「${town.name}」沒有販售${title}，請換主城或藥水種類`, "warn"); break; }
          if (plan.status === "no-gold") { if (!round) log(`補給：金幣不夠買${title}`, "warn"); break; }
        } else {
          plan = g.quickPotion(inv, (S.character || {}).gold || 0, to, g.potionKinds[kind === "hp" ? 2 : 3], max || 1);
          if (plan === g.potionKinds[4]) { if (!round) log(`補給：金幣不夠買${name}`, "warn"); break; }
          if (!plan) break; // 已經夠了
          if (!town.shops.has(plan.shop)) { log(`補給：「${town.name}」沒有賣這種${name}的店，換一個主城試試`, "warn"); break; }
        }
        const bought = await buyAnywhere(plan, plan.units, `${title} ${plan.units} 份`);
        if (!bought) break;
        // 等背包數量更新再算下一次要買多少；數量沒變（伺服器沒給）就不再重複買
        if (!(await waitFor(() => { const b = invNow(); return b && potionCount(cfg, b, kind) > have; }, 5000))) break;
      }
    }
    // 彈藥
    const inv = invNow();
    const ammo = ammoCount(inv);
    if (ammo && cfg.ammoTo > ammo.n) {
      const gold = ((S.character || {}).gold || 0) * 2; // 遊戲自己算的時候只花一半的錢，傳兩倍進去等於可以花全部
      let plan, units;
      if (ammo.kind === "arrow") {
        plan = g.quickArrow(inv, gold, true);
        units = plan && plan !== g.potionKinds[4] ? plan.units : 0;
      } else if (g.quickThrown && g.unitOf) {
        // 遊戲的函式只在「一個都沒有」時才回答要買什麼，先假裝身上那疊是 0 個問它，數量自己照設定算
        const fake = { ...inv, equip: inv.equip.map((s, i) => (i === ammo.slot ? [s[0], 0] : s)) };
        plan = g.quickThrown(fake, gold);
        const per = plan && plan !== g.potionKinds[4] ? (g.unitOf(plan.itemNo) || {}).count || 1 : 1;
        units = plan && plan !== g.potionKinds[4] ? Math.min(plan.units, Math.ceil((cfg.ammoTo - ammo.n) / per)) : 0;
      }
      if (plan === g.potionKinds[4]) log(`補給：金幣不夠買${ammo.name}`, "warn");
      else if (plan && !town.shops.has(plan.shop)) log(`補給：「${town.name}」沒有賣${ammo.name}的店`, "warn");
      else if (plan) await buyAnywhere(plan, units, `${ammo.name} ${units} 份`);
    }
    closeShop();
    // 沒買到足以越過門檻的藥水就先留在主城，避免空手回去又倒下。
    if (!(await waitFor(() => { const bag = invNow(); return bag && !lacking(cfg, bag).length; }, 3000))) {
      throw new Error(`補給後仍不足：${lacking(cfg, invNow()).join("、")}，先留在主城等待補給`);
    }
    // 回指定地圖或最後狩獵區，自動戰鬥恢復成原本的樣子。
    // 練功圖和主城可能是同一張地圖（例如雷諾市練功房和雷諾斯市主城都是 RENES_C，差在進的是不是主城），所以不比地圖名稱，一律回去
    if (back) await backToHunt({ id: back, name: backName }, autoMode, opts.doneText || "補給完成", cfg);
    supplyResumeMode = undefined;
  }

  // WEEKLY-BUY-BEGIN：只以伺服器本週已購數量計算，消耗或重開程式都不會重新補到持有量。
  function weeklyBuyMake(x) {
    let key = null, configKey = "", next = 0, message = "", progress = [];
    function catalog() {
      const table = x.tiers() || {};
      return Object.entries(table).flatMap(([id, rows]) => {
        if (![1046,10058,10059].includes(Number(id))) return [];
        if (!Array.isArray(rows) || rows.length < 2) return [];
        const finite = rows.slice(0,-1).map(r => r.upTo);
        if (!finite.every(Number.isSafeInteger) || !finite.every(n => n > 0) || !rows.every(r => Number.isSafeInteger(r.price) && r.price > 0)) return [];
        const target = finite[finite.length-1] + 1;
        return [{ no: Number(id), name: x.name(Number(id)), target, rows }];
      });
    }
    const status = () => ({ message, items: catalog().map(({rows,...i})=>i), progress });
    async function tick(cfg) {
      const who = x.character();
      const config = JSON.stringify(cfg);
      if (key !== who || configKey !== config) { key = who; configKey = config; next = 0; progress = []; message = ""; }
      if (!who || !cfg?.enabled || x.now() < next || !x.eligible()) return;
      const active = () => x.character() === who && x.enabled();
      const check = () => { if (!active()) throw Error("角色或每週補購設定已變更，已停止"); };
      next = x.now() + 300000;
      const selected = catalog().filter(i => cfg.items?.includes(i.no));
      if (!selected.length) { message = "請勾選要每週購買的材料，或等待遊戲價格資料"; return; }
      let travelled = false;
      const read = async () => {
        check(); const r = await x.request({op:"weeklyShop"}); check();
        if (r?.op !== "weeklyShop" || !Array.isArray(r.bought) || !Number.isFinite(r.resetAt) || r.resetAt <= x.now()) throw Error("本週購買資料未就緒，沒有購買");
        return { week:r.week, resetAt:r.resetAt, bought:new Map(r.bought) };
      };
      try {
        let state = await read();
        const refreshProgress = () => { progress = selected.map(i=>({no:i.no,name:i.name,bought:state.bought.get(i.no)||0,target:i.target})); };
        refreshProgress();
        if (progress.every(i=>i.bought>=i.target)) { message="本週材料已買到最高價區間第一顆";next=state.resetAt+1000;return; }
        message="每週材料補購中";
        check();travelled=true;await x.enter();check();
        for (const item of selected) {
          check();if (!x.selected(item.no) || (state.bought.get(item.no)||0)>=item.target) continue;
          await x.open(item.no);check();
          // 每批依目前區間邊界、金幣與遊戲單次上限分批，送出 bought 防止並行購買價格變更。
          for (let round=0;round<40;round++) {
            check();if (!x.selected(item.no)) break;
            state=await read();refreshProgress();
            const bought=state.bought.get(item.no)||0;
            if (!Number.isSafeInteger(bought)||bought<0) throw Error("本週數量異常，沒有購買");
            if (bought>=item.target) break;
            const tier=item.rows.find(r=>bought+1<=r.upTo);
            if(!tier)throw Error("找不到目前價格區間");
            const n=Math.min(item.target-bought,Number.isFinite(tier.upTo)?tier.upTo-bought:1,x.limit(item.no),Math.floor(x.gold()/tier.price));
            if(!Number.isSafeInteger(n)||n<=0)throw Error(item.name+"：金幣不足或無法購買");
            check();const r=await x.buy(item.no,n,bought);check();
            if(r?.error)throw Error(String(r.error));
            await x.sleep();
            const after=await read();
            if(after.week!==state.week || (after.bought.get(item.no)||0)!==bought+n)throw Error("購買結果尚未確認或週次已變更，停止避免重複購買");
            state=after;refreshProgress();x.log("每週補購："+item.name+" +"+n+"，本週累計 "+(bought+n)+" / "+item.target);
          }
        }
        if(progress.every(i=>i.bought>=i.target)){message="本週材料已買到最高價區間第一顆";next=state.resetAt+1000;}else message="本週尚有材料未買完，稍後再試";
      } catch(e) { message="每週補購暫停："+x.error(e);x.log(message,"warn"); }
      finally { if(travelled && x.character()===who) await x.leave(); }
    }
    return {tick,status};
  }
  let weeklyTrip = null, weeklyShop = null;
  const weeklyBuyer = weeklyBuyMake({
    now:()=>Date.now(),tiers:()=>G()?.weeklyPriceTiers,
    name:no=>G()?.item?.(no)?.name||String(no),character:()=>S.status==="ingame"?G()?.state?.().character?.id:null,
    enabled:()=>AUTO?.weeklyBuy?.enabled===true,selected:no=>AUTO?.weeklyBuy?.items?.includes(no),
    eligible:()=>!S.dead&&(S.town||G()?.state?.().auto?.mode === "auto")&&!reviveHolding()&&!wbIn()&&!towerIn()&&!wbWant()&&!wbBack&&!PAUSED&&!LIFE_ONLY&&(!TEAM||S.town)&&!bossApproach&&!(currentTarget() && currentTarget()[10]===G()?.monsterKinds?.boss),
    request:body=>timed(G().net.request(body),20000,"本週購買資料"),
    gold:()=>G()?.state?.().character?.gold||0,limit:no=>G().buyLimit?G().buyLimit(no):99,
    open:async no=>{const town=townInfo(S.mapId),shop=shopFor(no,town);if(!shop)throw Error("目前主城沒有賣這項材料");weeklyShop=shop.shop;await walkToShop(weeklyShop,true);},
    buy:(no,n,bought)=>timed(G().net.request({op:"buy",shop:weeklyShop,item:no,n,bought}),30000,"每週補購"),
    enter:async()=>{
      weeklyTrip=null;if(S.town)return;
      const g=G(),town=townInfo(AUTO?.supply?.town)||(g.towns||[]).map(t=>townInfo(t.mapId)).find(t=>t?.nation===S.nation);
      if(!town)throw Error("找不到補給主城");
      const target=huntTarget(AUTO?.supply),mode=g.state().auto?.mode;
      const err=await timed(g.joinRoom(town.mapId,{town:true}),30000,"每週補購回城");if(err)throw Error(String(err));
      weeklyTrip={target,mode};
      if(!await waitFor(()=>S.town&&S.mapId===town.mapId,20000))throw Error("每週補購等待回城逾時");
      if(!await waitFor(()=>!g.state().sceneLoading,20000))throw Error("場景仍在載入，尚未購買");
    },
    leave:async()=>{closeShop();const trip=weeklyTrip;weeklyTrip=null;if(trip&&!S.dead&&!PAUSED&&!wbIn()&&!wbWant())await backToHunt(trip.target,trip.mode,"每週材料補購完成",AUTO?.supply);},
    sleep:()=>sleep(800),log,error:errText,
  });
  // WEEKLY-BUY-END

  // ---------- 自動復活 ----------
  // 跟玩家按「回主城」「念咒語復活」一樣（2026-11-21 實錄）：
  //   回主城＝joinRoom(主城, {town:true})；念咒語＝在聊天送出原版龍族的復活咒語，伺服器回血量約七成、魔力 0、事件 [7, 自己]。
  const REVIVE_WORDS = "以宇宙和大風暴的艾德布洛伊之名";
  const REVIVE_NEED = ["joinRoom", "net", "state", "towns"];
  const DEATH_LIMIT = 3, DEATH_WINDOW_MS = 10 * 60 * 1000;
  const REVIVE_REST_MS = 30 * 60 * 1000;
  let autoBeforeDeath; // 倒下前的自動戰鬥模式（倒下後遊戲可能自己關掉）
  // 一直送死：先在主城休息到這個時間（倒下照樣復活，只是不回練功區、組隊也不跟），時間到自己回去（使用者 2026-11-23：
  // 原本停住後組隊又把角色帶回去，再倒下就不復活，躺了一整晚）
  let reviveHoldUntil = 0;
  const reviveHolding = () => Date.now() < reviveHoldUntil;

  async function reviveRun(rcfg, scfg) {
    const g = G();
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    const town = (scfg?.town && townInfo(scfg.town)) || (own && townInfo(own.mapId));
    if (!town) throw new Error("找不到要回去復活的主城");
    let target;
    try { target = huntTarget(scfg); } catch {}
    const autoMode = autoBeforeDeath;
    // 復活回到同一張練功圖後要不要走回倒下的地方（設定預設開著）
    // 組隊練功時照組隊頁的勾選，不然照自動復活設定
    const wantSpot = TEAM && typeof TEAM.spot === "boolean" ? TEAM.spot : rcfg.spot !== false;
    pendingSpot = wantSpot && deathSpot && Date.now() - deathSpot.at < SPOT_TTL_MS ? deathSpot : null;
    log(`倒下了：回「${town.name}」念咒語復活`);
    if (!(S.town && S.mapId === town.mapId)) {
      const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
      if (err) throw new Error(`回不了主城（${err}）`);
      if (!(await waitFor(() => S.town && S.mapId === town.mapId, 20000))) throw new Error("等太久還沒進到主城");
      await sleep(1500);
    }
    await humanPause();
    // 念咒語；還在倒數（REVIVE_WAIT）的話等一下再念，最多試 6 次
    for (let i = 0; i < 6 && S.dead; i++) {
      g.net.post({ op: "chat", text: REVIVE_WORDS });
      if (await waitFor(() => !S.dead, 5000)) break;
    }
    if (S.dead) throw new Error("念了咒語還是沒有復活");
    log("復活了");
    await sleep(1000);
    if (PAUSED) { log("復活：停止練功中，留在主城"); return; }
    if (reviveHolding()) { log("復活：休息中，留在主城"); return; }
    const recent = deathTimes.filter((t) => Date.now() - t < DEATH_WINDOW_MS);
    // 「頻繁倒下先休息」可關（使用者 2026-11-23）：沒勾就不休息，一直回去打
    if (recent.length >= DEATH_LIMIT && rcfg.rest !== false) {
      reviveHoldUntil = Date.now() + REVIVE_REST_MS;
      deathTimes.length = 0; // 休息完重新算
      log(`復活：10 分鐘內倒下 ${recent.length} 次，先在主城休息 30 分鐘再回去（按「停止練功」再「開始練功」可以馬上回去）`, "warn");
      return;
    }
    if (wbWant()) { wbRemember(target, autoMode); log("復活：世界王進行中，先去世界王"); return; }
    const wantSupply = rcfg.supply && scfg && (scfg.hpTo > 0 || scfg.mpTo > 0 || scfg.ammoTo > 0);
    if (wantSupply) {
      // 補給的主城沒指定時就在復活的這個主城買
      await supplyRun({ ...scfg, town: scfg.town || town.mapId }, { autoMode, doneText: "復活、補給完成" });
    } else if (target || teamDest() || (TEAM && TEAM.role === "member")) await backToHunt(target, autoMode, "復活完成");
    else log("復活：不知道要回哪張練功地圖，先停在主城（在設定裡指定練功地圖就會自動回去）", "warn");
  }

  /** 停止練功：回主城（補給設定的主城，沒設就本國主城）待著；只做一次，之後玩家自己出城不再拉回。 */
  async function pauseRun(what = "停止練功", doing = "休息") {
    if (what === "停止練功") pauseTownDone = true; else lifeTownPending = false;
    if (S.town) { log(`${what}：留在主城`); return; }
    const g = G(), sup = AUTO && AUTO.supply;
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    const town = (sup && sup.town && townInfo(sup.town)) || (own && townInfo(own.mapId));
    if (!town) { restoreAuto("locked"); log(`${what}：找不到主城，先關掉自動戰鬥`, "warn"); return; }
    log(`${what}：回「${town.name}」${doing}`);
    try {
      const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
      if (err) throw new Error(err);
    } catch (e) {
      restoreAuto("locked");
      log(`${what}：回不了主城（${errText(e)}），先關掉自動戰鬥`, "warn");
    }
  }
  /** 開始練功（或休息完）：在主城就回練功區／隊伍的房間，自動戰鬥打開；已經在外面就只把自動戰鬥打開。 */
  async function resumeRun() {
    resumePending = false;
    if (!S.town) { restoreAuto("auto"); log("開始練功：開啟自動戰鬥"); return; }
    let target = null;
    try { target = huntTarget(AUTO && AUTO.supply); } catch {}
    if (TEAM) { nextTeamAt = 0; log("開始練功：照組隊回隊伍"); return; } // 組隊的進出交給 teamTick
    try { await backToHunt(target, "auto", "開始練功"); }
    catch (e) { log(`開始練功沒有完成：${errText(e)}。1 分鐘後再試`, "warn"); resumePending = true; resumeAt = Date.now() + 60000; }
  }

  /** 不組隊自己打：離開遊戲裡的隊伍，去指定的練功地圖（一般房間）開自動戰鬥；指定怪物由 mobTick 照自動補給設定的 huntMob 找。 */
  let goHuntDone = 0, goHuntAt = 0;
  async function goHuntRun(job) {
    const g = G();
    reviveHoldUntil = 0;
    resumePending = false;
    try {
      if (partyNow()) {
        await partyReq({ act: "leave" });
        if (AUTO.teamLeave) teamLeaveDone = AUTO.teamLeave;
        log("自己打：已離開隊伍");
      }
      const target = huntTarget({ huntMap: job.mapId });
      const room = job.room || AUTO?.supply?.huntRoom;
      const wasPrivate = !!soloPrivate;
      if (room?.kind === 'private') {
        soloPrivate = null;
        await enterSoloPrivate(target, room);
      } else if (S.town || S.mapId !== target.id || wasPrivate || (roomMetaNow()?.vis !== undefined && roomMetaNow().vis !== 0)) { // 一般房沿用原設定；從私人房切換時確實離開
        soloPrivate = null;
        const err = await timed(g.joinRoom(target.id, {}), 30000, "去練功地圖");
        if (err) throw new Error(`進不了「${target.name}」（${err}）`);
        if (!(await waitFor(() => !S.town && S.mapId === target.id, 20000))) throw new Error(`等太久還沒進到「${target.name}」`);
        await sleep(1000);
      }
      restoreAuto("auto");
      goHuntDone = job.id;
      log(`自己打：到「${target.name}」${room?.kind === "private" ? "私人房・" + ["普通","困難","地獄","煉獄"][roomTier(room)] : "一般房"}開打`);
    } catch (e) {
      log(`自己打沒有完成：${errText(e)}。30 秒後再試`, "warn");
      goHuntAt = Date.now() + 30000;
    }
  }

  /** 背包裡沒進自動合成的裝備和原因（使用者 2026-11-29：有些帶前綴的裝備沒被合到）。mainOnly＝會合，但只能當主件。 */
  function fuseSkipped(inv) {
    const g = G();
    const tracked = g.tracked(g.state().character && g.state().character.id) || [];
    let keep = [];
    try { keep = (g.keepList && g.keepList()) || []; } catch {}
    const inPool = new Set(), trackedItems = trackedItemsNow();
    for (const t of [0, 1, 2]) { const skip = fuseSkipOf(inv.bag, tracked, t); for (const i of fuseCands(inv.bag, t)) if (!skip.has(i)) inPool.add(i); }
    const groups = new Map();
    inv.bag.forEach((s, i) => {
      if (!s || s.length < 3) return;
      const def = (() => { try { return g.item(s[0]); } catch { return null; } })();
      if (!def || !PART_OF[def.wearAble]) return;
      const m = metaOf(s), rarity = m === null ? 0 : (m >> 9) & 3;
      if (m !== null && rarity >= 3) return; // 史詩已是最高
      const kinds = [6, 7, 8, 9].map((k) => s[k] || 0).filter((r) => r & 255);
      const star = kinds.some((r) => r & 32768);
      let why = "", mainOnly = false;
      if (inPool.has(i)) {
        mainOnly = star || !(m !== null && (m & 32768));
        if (!mainOnly) return;
        why = star ? "★ 只能當主件，不能當材料" : "商店買的（或沒有材料標記）只能當主件，不能當材料";
      } else if (s[3]) why = "舊制稀有屬性，遊戲的合成不收";
      else if (isUnique(s)) why = "獨特裝備，桌寵不拿去合成";
      else if (s[4] === 1) why = "鎖定";
      else if (m !== null && (m & 65536)) why = "損壞，要先修理";
      else if (m !== null && (m & 2048)) why = "綁定";
      else if (kinds.some((r) => tracked.includes(r & 255))) why = "有追蹤詞綴";
      else if (trackedItems.includes(s[0])) why = "追蹤的裝備";
      else if (keep.includes(s[0])) why = "在裝備組／保留清單";
      else if (m !== null && (enhOf(m) > 0 || ((m >> 5) & 15) > 1)) why = "強化或升階過";
      else why = "這種裝備遊戲不能合成";
      let name = def.name;
      try { if (g.stackName) name = g.stackName(s, def.name) || name; } catch {}
      const key = `${name}|${rarity}|${why}`;
      const row = groups.get(key) || { name, rarity: RARITY[rarity] || "", why, mainOnly, n: 0 };
      row.n++;
      groups.set(key, row);
    });
    return [...groups.values()].slice(0, 120);
  }
  async function fuseTier(tier, cfg) {
    const g = G();
    const allowed = () => {
      const inv = invNow();
      if (!inv) return { bag: [], slots: [] };
      const tracked = g.tracked(g.state().character && g.state().character.id) || [];
      const skip = fuseSkipOf(inv.bag, tracked, tier);
      const fp = AUTO?.fusePriority, main = fp?.enabled && fp.bag ? forge.locate(fp) : null;
      if (main) skip.add(main.slot); // 指定的背包主件不能被一般隨機合成拿走
      return { bag: inv.bag, slots: fuseCands(inv.bag, tier).filter((i) => !skip.has(i)) };
    };
    let { bag, slots } = allowed();
    if (slots.length < Math.max(5, cfg.count || 5)) return;
    let ok = 0, fail = 0, started = false;
    while (slots.length >= 5) {
      const pick = g.fusePick(bag, tier, new Set(slots), g.rng);
      if (!pick) break; // 件數夠但湊不成一組（遊戲挑不出來）：不記「開始合成」，免得每批生活技能做完都洗一行
      if (!started) { started = true; log(`合成（${TIER_NAMES[tier]}）：可合的裝備 ${slots.length} 件，開始合成`); }
      const r = await timed(g.fuse(pick.from, pick.use), 30000, "合成");
      if (r && r.error) { log(`合成（${TIER_NAMES[tier]}）停止：${r.error}`, "warn"); break; }
      r && r.success ? ok++ : fail++;
      await sleep(1500);
      ({ bag, slots } = allowed());
    }
    if (ok + fail) log(`合成（${TIER_NAMES[tier]}）完成：成功 ${ok} 次、失敗 ${fail} 次`, ok ? "good" : "info");
  }

  // ---------- 世界王（使用者 2026-11-29：世界王出來，不論如何優先前往）----------
  // 伺服器推 {op:"worldBoss", state}，遊戲存在 wbStore。按「立即參戰」＝joinRoom(王的戰場地圖, {worldBoss:true})；在戰場裡 roomMeta.worldBoss 有值。
  // 規則（17raja.com/worldboss）：倒下 15 秒原地復活；對王命中 5 下＋待滿 10 秒才有獎；結束後遊戲自己送回原本的地方（約 12～20 秒）。
  // 在戰場裡：補給、販售、組隊跟隨、復活回城…全部先停，只維持自動戰鬥、鎖定王。停止練功（玩家按的）時不去。
  const WB_ACTIVE = 2, WB_RETRY_MS = 20000, WB_BACK_WAIT_MS = 70000;
  let wbReturnAt = 0;
  let wbBack = null, nextWbAt = 0, wbErrKey = "", wbOutAt = 0, wbEndedAt = 0, wbMoveAt = 0, wbDoneEvent = "";
  function wbState() { try { return (G().wbStore && G().wbStore.getState().state) || null; } catch { return null; } }
  /** 在國戰（斷魂山）或邊境戰的戰場裡（遊戲 v1.3.5519）。 */
  function warIn() { const m = roomMetaNow(); return !!m && m.borderWar === true; }
  function wbIn() { const m = roomMetaNow(); return !!m && m.worldBoss !== undefined; }
  function wbInfo(bossId) {
    try { const b = G().wbBoss && G().wbBoss(bossId); if (b && b.arena) return b; } catch {}
    return ((codex && codex.worldBosses) || []).find((b) => b.id === bossId && b.arena) || null;
  }
  const wbOn = () => !!(AUTO && AUTO.worldBoss && AUTO.worldBoss.enabled) && !PAUSED;
  /** 世界王進行中、要去、現在不在戰場。 */
  function wbWant() {
    if (!wbOn() || S.status !== "ingame" || wbIn()) return false;
    const s = wbState(), m = roomMetaNow();
    return !!s && s.phase === WB_ACTIVE && !!wbInfo(s.bossId) && !(m && m.duel) && has(["joinRoom", "wbStore", "net", "state"]);
  }
  /** 打完要回哪：在練功圖記地圖和自動戰鬥；補給、復活途中被叫去的由 backToHunt 記。 */
  function wbRemember(target, autoMode) {
    if (wbBack) return;
    const hunting = !S.town;
    let t = target || null;
    if (!t && hunting) { try { t = { id: S.mapId, name: S.roomName || S.mapId }; } catch {} }
    wbBack = { hunt: !!target || hunting, target: t, mode: autoMode || (hunting && (G().state().auto || {}).mode) || "auto" }; // 主城裡自動戰鬥一律是關的，不能當成要恢復的樣子
  }
  async function wbRun() {
    const g = G(), s = wbState(), boss = s && wbInfo(s.bossId);
    if (!boss) return;
    nextWbAt = Date.now() + WB_RETRY_MS;
    wbRemember();
    syncAutoFollow();
    log(`世界王「${boss.name}」出現了，放下手邊的事前往「${boss.arena.name || boss.arena.mapId}」`);
    closeShop();
    await sleep(randMs(1000, 6000)); // 好幾隻桌寵不要同一瞬間進場
    if (!wbWant()) return;
    try {
      // 跟按「立即參戰」一樣先讓遊戲記下原本的地圖，結算後遊戲的「返回原本位置」才會回到這裡（不然會回上次的練功圖或主城）
      try { if (typeof g.wbMark === "function") g.wbMark(); } catch {}
      const err = await timed(g.joinRoom(boss.arena.mapId, { worldBoss: true }), 30000, "前往世界王");
      if (err) throw new Error(err);
      if (!(await waitFor(wbIn, 15000))) throw new Error("等太久還沒進到世界王戰場");
      wbErrKey = "";
      await sleep(1000);
      restoreAuto("auto");
      log(`世界王：已參戰「${boss.name}」`, "good");
    } catch (e) {
      const key = s.eventId + errText(e);
      if (key !== wbErrKey) log(`世界王：進不去（${errText(e)}），每 20 秒再試到結束`, "warn");
      wbErrKey = key;
    }
  }
  /** 閃紅圈時挑落點用的「打得到王」距離（格）：實測法師平常站 5 格打王，遠程抓 6、近戰抓 2。 */
  function dodgeReach() { return ["archer", "mage", "priest"].includes(S.character && S.character.classId) ? 6 : 2; }
  /** 在戰場裡（每 1.5 秒）：自動戰鬥開著、鎖定王（小怪不算命中門檻）；開了「原地自動戰鬥」打不到王就自己走近。 */
  function wbFight() {
    if (dodgeBusy()) return;
    const g = G(), s = wbState();
    if (!g || !g.net || !wbOn() || S.dead || busy || !s || s.phase !== WB_ACTIVE) return;
    const mode = (g.state().auto || {}).mode, now = Date.now();
    watchBossAuto(g, mode);
    const me = g.world && g.selfPos && g.selfPos();
    if (!me) return;
    const boss = liveBosses(me)[0], info = wbInfo(s.bossId);
    const at = boss ? [boss[2], boss[3]] : info && info.arena.bossX ? [info.arena.bossX, info.arena.bossY] : null;
    let hold = false;
    try { hold = !!g.upkeepGet().hold; } catch {}
    const ranged = ["archer", "mage", "priest"].includes(S.character && S.character.classId);
    const reach = ranged ? 7 : 3;
    // 實測（2026-12-06）：離王 10 格以上遊戲的自動戰鬥就不選王（targetId 0）、原地發呆；所以只要超過攻擊距離就自己走近，不只限原地模式
    const lost = !boss || !(g.state().auto || {}).targetId;
    if (!bossSearchPaused(g) && at && (hold || lost || cheb(me, at) > reach + 2) && cheb(me, at) > reach && now - wbMoveAt > 4000) {
      wbMoveAt = now;
      const step = (d) => Math.sign(d) * Math.min(Math.abs(d), reach); // 停在王旁邊，不踩到王身上
      g.net.post({ op: "move", x: at[0] + step(me[0] - at[0]), y: at[1] + step(me[1] - at[1]) });
      return;
    }
    preferBoss(g, me, mode);
  }
  /** 離開戰場後：回到原本在做的事（遊戲自己會送回原本的地方，這裡把自動戰鬥接回來，沒回到就自己回去）。 */
  async function wbFinish() {
    const back = wbBack;
    wbBack = null;
    const s = wbState();
    const prog = s && Array.isArray(s.prog) ? s.prog : null;
    log(`世界王結束${s && s.killed ? "（討伐成功）" : ""}${prog ? `：命中 ${prog[0]}/5、在場 ${prog[1]}/10 秒` : ""}，回到原本的工作`);
    if (!back || !back.hunt) return; // 原本就在主城（生活技能、休息）
    if (LIFE_ONLY) { if (!S.town) lifeTownPending = true; return; }
    if (TEAM) { nextTeamAt = 0; if (!S.town) restoreAuto(teamAutoMode || "auto"); return; } // 組隊的進出交給 teamTick
    if (reviveHolding()) return; // 休息中：時間到自己回去
    // 單人私人房：遊戲的「返回原本位置」是 quick 進同地圖的公開房，房號不同就照私人房設定回原本那間
    const privLost = AUTO?.supply?.huntRoom?.kind === 'private' && soloPrivate && back.target && soloPrivate.mapId === back.target.id && roomCode() !== soloPrivate.code;
    if (S.town || (back.target && S.mapId !== back.target.id) || privLost) await backToHunt(back.target, back.mode, "世界王結束");
    else restoreAuto(back.mode);
  }
  /** 每 5 秒：回傳 true＝這一輪由世界王處理，其他自動功能都不做。 */
  async function wbTick() {
    const s = wbState(), now = Date.now();
    if (wbIn()) {
      wbOutAt = 0;
      if (s && s.phase === WB_ACTIVE) { wbEndedAt = 0; return true; }
      // 結束了（phase 3＝已結算，獎勵寄到信箱）：遊戲跳「返回原本位置」，倒數 60 秒才自己送回（實測 2026-12-06）。
      // 王死、結算完就按遊戲自己的「返回原本位置」（wbReturn，跟玩家按一樣：joinRoom 回原本地圖），只按一次；
      // 遊戲倒數到了也會自己送，所以按過還在場內就等，70 秒還在才自己走。
      if (!wbEndedAt) { wbEndedAt = now; wbReturnAt = now + randMs(3000, 6000); nextMailAt = Math.min(nextMailAt, now + 20000); } // 獎勵信很快就到，不等 10 分鐘
      const g = G();
      if (S.dead) return true; // 倒下 15 秒原地復活，活了再走
      if (wbReturnAt && now >= wbReturnAt && typeof g.wbReturn === "function") {
        wbReturnAt = 0;
        log("世界王結算完成（獎勵寄到信箱），按「返回原本位置」回原本的地圖");
        const err = await timed(g.wbReturn(), 30000, "返回原本位置");
        if (err) log(`世界王：返回原本位置沒有成功（${err}），等遊戲自己送回`, "warn");
      } else if (now - wbEndedAt > WB_BACK_WAIT_MS) {
        wbEndedAt = now;
        const t = wbBack && wbBack.hunt && wbBack.target;
        const own = (g.towns || []).find((x) => x.nation === S.nation);
        const err = t ? await timed(g.joinRoom(t.id, {}), 30000, "離開世界王") : own ? await timed(g.joinRoom(own.mapId, { town: true }), 30000, "離開世界王") : null;
        if (err) log(`世界王結束，離開戰場失敗（${err}），稍後再試`, "warn");
      }
      return true;
    }
    if (wbWant()) {
      wbOutAt = 0;
      if (S.dead) return false; // 先復活（復活完由 backToHunt 讓路給世界王）
      if (now >= nextWbAt) await wbRun();
      return true;
    }
    if (wbBack) {
      // 剛離開戰場：等遊戲把人送回（最多 25 秒），倒下的先復活
      if (!wbOutAt) wbOutAt = now;
      const m = roomMetaNow();
      if (PAUSED) { wbBack = null; return false; }
      if (S.dead) return false;
      if ((!m || S.mapId === undefined) && now - wbOutAt < 25000) return true;
      if (now - wbOutAt < 4000) return true;
      await wbFinish();
      return true;
    }
    return false;
  }
  /** 設定視窗顯示用。 */
  function wbText() {
    const s = wbState();
    if (!has(["joinRoom", "wbStore"])) return "這一版遊戲找不到世界王要用的函式，自動前往停用。";
    if (wbIn()) return S.dead ? "在世界王戰場，倒下中（15 秒後原地復活）" : `在世界王戰場${s && Array.isArray(s.prog) ? `：命中 ${s.prog[0]}/5、在場 ${s.prog[1]}/10 秒` : ""}`;
    const b = s && wbInfo(s.bossId);
    const hm = (t) => { try { return new Date(t).toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
    if (s && s.phase === 1 && b) return `預告：${b.name}，${hm(s.startsAt)} 開戰`;
    if (s && s.phase === WB_ACTIVE && b) return `進行中：${b.name}${PAUSED ? "（停止練功中，不前往）" : ""}`;
    return s && s.nextAt ? `目前沒有世界王，下一場 ${hm(s.nextAt)}` : "目前沒有世界王";
  }

  // ---------- 公會（讀狀態、自動簽到，2026-11-29）----------
  // 跟打開遊戲「公會」頁一樣送 {op:"guild"}，回 {op:"guild", info?}；沒公會＝沒有 info。info.checkedIn＝今天簽到了沒、checkinToday＝今天幾人簽到。
  // 沒簽到、開了 AUTO.guild.checkin、沒停止練功就送 guildCheckin（跟按「每日簽到」一樣；成功回新的 guild info）。結果放 S.auto.guild，狀態有變才記一行。
  const GUILD_POLL = 30 * 60000;
  let guildInfo = null, guildAt = 0, guildChar, guildBusy = false, guildTried = false, guildSaid = "";
  async function guildTick() {
    const g = G(), id = g && g.state && g.state().character && g.state().character.id;
    if (!id || !g.net || S.status !== "ingame" || guildBusy) return;
    if (id !== guildChar) { guildChar = id; guildInfo = null; guildSaid = ""; guildAt = 0; guildTried = false; }
    const wantSign = !!(AUTO && AUTO.guild && AUTO.guild.checkin && !PAUSED);
    // 剛打開簽到、剛恢復練功：已知沒簽就不等 30 分鐘（但同一次讀取只試簽一次，失敗等下一輪）
    const early = wantSign && guildInfo && guildInfo.checkedIn === false && !guildTried;
    if (guildAt && !early && Date.now() - guildAt < GUILD_POLL) return;
    guildAt = Date.now();
    guildBusy = true;
    guildTried = !!early; // 提早讀的這次不管成不成，下次都等 30 分鐘，免得讀取失敗時每 3 秒重試
    try {
      const same = () => { const me = g.state().character; return !!me && me.id === id; };
      const r = await timed(g.net.request({ op: "guild" }), 20000, "讀取公會");
      if (!r || r.op !== "guild" || !same()) return;
      guildReceive(r);
      let i = r.info;
      if (i && i.checkedIn === false && wantSign) {
        guildTried = true;
        await humanPause();
        // 等待中可能換角色、停止練功、關掉開關、斷線：再看一次
        if (same() && S.status === "ingame" && !PAUSED && AUTO && AUTO.guild && AUTO.guild.checkin) {
          try {
            const c = await timed(g.net.request({ op: "guildCheckin" }), 20000, "公會簽到");
            if (!same()) return;
            if (c && c.op === "guild" && c.info) i = c.info;
            if (i.checkedIn === true) log(`公會「${i.name}」：自動簽到成功`, "good");
            else log("公會簽到：伺服器沒有回報已簽到，30 分鐘後再看", "warn");
          } catch (e) {
            if (errText(e) === "GUILD_COOLDOWN") i = { ...i, checkedIn: true }; // 今天已經簽過
            else log(`公會簽到沒有成功：${errText(e)}。30 分鐘後再試`, "warn");
          }
        }
      }
      guildInfo = i ? { name: i.name, level: i.level || 1, exp: i.exp || 0, members: (i.members || []).length, rank: i.rank,
        checkedIn: typeof i.checkedIn === "boolean" ? i.checkedIn : null, checkinToday: i.checkinToday ?? null, at: Date.now() } : { name: "", at: Date.now() };
      const say = i ? `公會「${i.name}」：${guildInfo.checkedIn === true ? "今日已簽到" : guildInfo.checkedIn === false ? "今日尚未簽到" : "讀不到簽到狀態"}（今日 ${guildInfo.checkinToday ?? "?"} 人簽到）` : "";
      const key = i ? `${i.name}|${guildInfo.checkedIn}` : "";
      if (say && key !== guildSaid) log(say, guildInfo.checkedIn === false ? "warn" : undefined);
      guildSaid = key;
    } catch {} finally { guildBusy = false; }
  }

  // 倉庫操作只由物品頁明確觸發，不自動重送存取，物品改變時必須重新選擇。
  let warehouseBusy = false;
  const warehouseErrors = { GUILD_NONE:"這個角色沒有公會",GUILD_BOX_FORMAL:"正式公會才能使用公會倉庫",GUILD_BOX_CHANGED:"倉庫內容已變動，請重新整理後選擇",GUILD_BOX_FULL:"公會倉庫已滿",GUILD_BOX_NEW:"入會滿 3 天才能取出",GUILD_BOX_QUOTA:"今天的取出件數已用完",GUILD_BOX_ITEM:"這種道具不能放進公會倉庫",GUILD_BOX_TOWN:"要在主城才能存取公會倉庫",BAG_FULL:"背包已滿",BOX_FULL:"個人倉庫已滿",ITEM_LOCKED:"物品已鎖定",ITEM_BOUND:"物品已綁定",INVALID_SLOT:"格子內容已變動，請重新選擇" };
  const warehouseError = e => warehouseErrors[errText(e)] || errText(e) || "倉庫操作未完成，請重新整理確認結果";
  function warehouseItem(stack,slot){
    if(!Array.isArray(stack)||!stack.length)return null;
    const g=G(),label=itemLabel(stack);let tags=[];
    try{tags=g.itemTags?.(stack)||[];}catch{}
    return {slot,no:stack[0],name:label?.name||g.item?.(stack[0])?.name||"#"+stack[0],n:stack.length===2?stack[1]:1,tags:tags.map(String),sig:JSON.stringify(stack)};
  }
  async function warehouseRead(kind,same){
    const g=G(),response=await timed(g.net.request({op:"guild"}),20000,"確認公會資格");same();
    if(response?.op!=="guild")throw Error("讀不到公會資格，請重新整理");
    guildReceive(response);
    const guild=response.info||null,inv=invNow();if(!inv)throw Error("背包資料尚未載入");
    let box=null,error="";
    if(kind==="guild"&&guild){
      if(guild.formal!==1)error="正式公會才能使用公會倉庫";
      else{const r=await timed(g.net.request({op:"guildBox"}),20000,"讀取公會倉庫");same();if(r?.op!=="guildBox"||!r.box)throw Error("讀不到公會倉庫資料");box=r.box;}
    }
    const rows=kind==="guild"?(box?.slots||[]):inv.box||[];
    const view={ready:true,kind,characterId:g.state().character.id,guildId:guild?.id??null,canGuild:!!guild,guildName:guild?.name||"",town:!!S.town,
      cap:kind==="guild"?(box?.cap||0):(inv.box?.length||90),left:box?.left??null,bag:[],stored:[],error:kind==="guild"&&!guild?"這個角色沒有公會":error,
      note:kind==="guild"?"公會取出的物品會綁定，不能交易；資格與額度依遊戲規則。":"個人倉庫依遊戲方式整格存取；操作時會走到主城銀行。"};
    const label=(stack,slot,action)=>{
      const item=warehouseItem(stack,slot);if(!item)return null;
      let reason=!S.town?"請先回主城":S.dead?"倒下時不能存取":"",limit=item.n;
      if(kind==="guild"){
        if(!guild||!box){reason=view.error||"公會倉庫尚未就緒";limit=0;}
        else if(action==="put"){
          if(!g.guildBoxPutReason||!g.guildBoxPutLimit){reason="遊戲公會倉庫介面尚未就緒";limit=0;}
          else try{reason=reason||g.guildBoxPutReason(box,inv,slot)||"";limit=g.guildBoxPutLimit(box,inv,slot);}catch{reason="讀不到可存數量";limit=0;}
        }else{
          if(!g.guildBoxTakeReason||!g.guildBoxTakeLimit){reason="遊戲公會倉庫介面尚未就緒";limit=0;}
          else try{reason=reason||g.guildBoxTakeReason(box,inv,slot,Date.now(),!!S.town)||"";limit=g.guildBoxTakeLimit(box,inv,slot);}catch{reason="讀不到可取數量";limit=0;}
        }
      }
      return {...item,limit:reason?0:Math.max(0,limit),reason};
    };
    view.bag=(inv.bag||[]).map((s,i)=>label(s,i,"put")).filter(Boolean);
    view.stored=rows.map((s,i)=>label(s,i,"take")).filter(Boolean);
    return {view,inv,box,guild};
  }
  async function warehouseBank(same){
    const g=G();if(!g.currentTown||!g.npcList||!g.talkNpc||!g.npcSheet)throw Error("銀行導航介面尚未就緒");
    const area=g.currentTown(),entry=g.npcList().find(e=>e.fn?.kind==="bank");
    if(!area||!entry||!area.npcs[entry.npcIndex])throw Error("這個主城找不到銀行 NPC");
    const npc=area.npcs[entry.npcIndex],opened=()=>g.npcSheet.getState().open?.npc===npc;
    if(!opened()){
      g.talkNpc(entry.npcIndex,{kind:"bank"});
      const ok=await waitFor(()=>{same();if(!S.town)throw Error("已離開主城，請重新操作");return opened();},30000);
      same();if(!ok||!opened())throw Error("還沒走到銀行，請稍後再操作");
    }
  }
  async function warehouseCall(method,req){
    const g=G(),id=g?.state?.().character?.id;
    if(!id||S.status!=="ingame"||!g?.net)return {ready:false,error:"角色尚未進入遊戲"};
    if(!["get","move"].includes(method)||!["personal","guild"].includes(req?.kind))return {error:"不允許的倉庫操作"};
    if(warehouseBusy||method==="move"&&(busy||TRADE))return {error:"角色正在進行其他動作，請稍候"};
    const same=()=>{if(g.state().character?.id!==id||S.status!=="ingame")throw Error("角色已切換或離線，請重新整理");};
    if(method==="move"){if(req.characterId!==id)return {error:"角色已切換，請重新整理"};warehouseBusy=true;busy=true;}
    try{
      const ctx=await warehouseRead(req.kind,same);same();
      if(method==="get")return ctx.view;
      if(!S.town||S.dead)throw Error("請先回主城並復活後再存取");
      if(ctx.view.error)throw Error(ctx.view.error);
      if(!["put","take"].includes(req.action)||!Number.isInteger(req.slot)||req.slot<0||!Number.isSafeInteger(req.n)||req.n<1)throw Error("存取資料不正確");
      if(req.kind==="guild"&&(!ctx.guild||ctx.guild.id!==req.guildId))throw Error("公會資格已變動，請重新整理");
      const list=req.action==="put"?ctx.view.bag:ctx.view.stored,item=list.find(i=>i.slot===req.slot);
      if(!item||item.sig!==req.sig)throw Error("物品內容已變動，請重新整理後選擇");
      if(item.reason||req.n>item.limit)throw Error(item.reason||"數量超過可存取的數量");
      if(req.kind==="personal"){
        if(req.n!==item.n)throw Error("個人倉庫請整格存取");
        await warehouseBank(same);same();
      }
      const inv=invNow(),source=req.action==="put"?inv?.bag:(req.kind==="guild"?ctx.box.slots:inv?.box),stack=source?.[req.slot];
      if(!stack?.length||JSON.stringify(stack)!==req.sig)throw Error("物品內容已變動，請重新選擇");
      if(req.kind==="guild"&&guildDetail?.id!==ctx.guild.id)throw Error("公會資格已變動，請重新整理");
      const body=req.kind==="guild"?(req.action==="put"?{op:"guildBoxPut",from:req.slot,n:req.n,expected:[...stack]}:{op:"guildBoxTake",slot:req.slot,n:req.n,expected:[...stack]}):
        req.action==="put"?{op:"boxPutMany",slots:[req.slot],expected:[[...stack]]}:{op:"boxTake",from:req.slot};
      same();await timed(g.net.request(body),20000,"倉庫存取");same();
      log("倉庫："+(req.action==="put"?"存入":"取出")+item.name+" ×"+req.n);
      const next=await warehouseRead(req.kind,same);return {...next.view,moved:true};
    }catch(e){return {error:warehouseError(e)};}
    finally{if(method==="move"){warehouseBusy=false;busy=false;}}
  }
  Object.defineProperty(window,"__rajaPetWarehouse",{value:Object.freeze({call:warehouseCall})});

  // 公會管理僅由設定頁明確操作；不自動接受陌生邀請、不自動退會。
  let guildDetail = null, guildDetailAt = 0, guildOwner, guildInvite = null, guildActionBusy = false;
  const guildCharacter = () => G()?.state?.().character?.id;
  function guildReset() {
    const id=guildCharacter();
    if(id!==guildOwner){guildOwner=id;guildDetail=null;guildDetailAt=0;guildInvite=null;}
    return id;
  }
  function guildReceive(msg){
    if(!guildReset())return;
    if(msg.op==="guild"){
      guildDetail=msg.info||null;guildDetailAt=Date.now();
      if(guildDetail)guildInvite=null;
    }else if(msg.op==="guildInvite")guildInvite={guild:String(msg.guild||""),from:String(msg.from||""),at:Date.now()};
  }
  function guildSnapshot(){
    const i=guildDetail;
    return {ready:true,info:i?{id:i.id,name:i.name,level:i.level||1,rank:i.rank,
      canInvite:i.rank===1||i.rank===2,notice:i.notice||"",intro:i.intro||"",titles:i.titles||[],
      checkedIn:i.checkedIn,checkinToday:i.checkinToday,
      members:(i.members||[]).map(m=>({name:m[0],rank:m[1],level:m[2],online:!!m[3]}))}:null,
      invite:guildInvite?{...guildInvite}:null};
  }
  async function guildCall(method,value){
    const id=guildReset(),g=G();
    if(!id||S.status!=="ingame"||!g?.net)return {ready:false,error:"角色尚未連上遊戲"};
    if(!["get","invite","answer"].includes(method))return {error:"不允許的公會操作"};
    if(guildActionBusy)return {error:"公會操作進行中，請稍候"};
    guildActionBusy=true;
    const same=()=>guildCharacter()===id&&S.status==="ingame";
    const request=async req=>{
      if(!same())throw Error("角色已切換或離線，請重新讀取");
      const r=await timed(g.net.request(req),20000,"公會操作");
      if(!same())throw Error("角色已切換或離線，請重新讀取");
      if(req.op==="guild"&&r?.op!=="guild")throw Error("伺服器未回傳公會資料，請重試");
      if(r?.op==="guild")guildReceive(r);
      return r;
    };
    try{
      if(method!=="get"||!guildDetailAt||Date.now()-guildDetailAt>10000)await request({op:"guild"});
      if(method==="get")return guildSnapshot();
      if(method==="invite"){
        const name=typeof value==="string"?value.trim():"";
        if(!name||name.length>32)return {error:"邀請對象不正確"};
        if(!guildDetail)return {error:"這隻桌寵尚未加入公會"};
        if(![1,2].includes(guildDetail.rank))return {error:"只有會長或副會長可以邀請入會"};
        if((guildDetail.members||[]).some(m=>m[0]===name))return {error:"對方已在這個公會"};
        await request({op:"guildInvite",name});
        return {...guildSnapshot(),sent:true};
      }
      const pending=guildInvite;
      if(!pending||!value||typeof value.accept!=="boolean"||pending.guild!==value.invite?.guild||pending.from!==value.invite?.from||pending.at!==value.invite?.at)return {error:"邀請已變動，請重新整理後再操作"};
      if(guildDetail)return {error:"這隻桌寵已經有公會"};
      const r=await request({op:"guildAnswer",accept:value.accept});
      if(guildInvite===pending)guildInvite=null;
      if(r?.op!=="guild")await request({op:"guild"});
      return {...guildSnapshot(),accepted:value.accept&&!!guildDetail};
    }catch(e){return {error:errText(e)||"公會操作失敗，請重新整理確認結果"};}
    finally{guildActionBusy=false;}
  }
  Object.defineProperty(window,"__rajaPetGuild",{value:Object.freeze({call:guildCall})});

  // ---------- 自動分解（遊戲 beta-v1.2.2989 背包「分解」）----------
  // 背包剩 AUTO.dismantle.freeSlots 格以下就把可分解的普通裝（遊戲 canDismantle：不在保留清單、沒有追蹤詞綴、不是商店買的…）
  // 拆成強化素材，跟按背包「分解」一樣送 dismantle{slots, expected}（一次最多 50 格）。不用回主城、不用找 NPC。
  // 桌寵另外不拆：鎖定、損壞；貴重的（+強化、升階、獨特、★／滿值詞綴…，見 preciousWhy）要勾「貴重的也分解」（AUTO.dismantle.precious，1.1.20）才拆。
  // 分解視窗（ui/dismantle.html，使用者 2026-11-26）：勾稀有度（普通／稀有／高級／史詩／獨特）＋部位（武器／防具／飾品），跟遊戲分解視窗一樣。
  // 部位照遊戲 zM（道具 wearAble）：武器 2、10；防具 3、4、5、7；飾品 6、8
  const DISMANTLE_MAX = 50;
  const PART_OF = { 2: "weapon", 10: "weapon", 3: "armor", 4: "armor", 5: "armor", 7: "armor", 6: "acc", 8: "acc" };
  let nextDismantleAt = 0, dismantleError = "";
  /** 背包裡的裝備：能不能分解（遊戲規則＋桌寵自己不拆的）、稀有度、部位。 */
  function dismantleList() {
    const g = G(), bag = rawBag();
    let tracked = [], keep = [];
    try { tracked = g.tracked(g.state().character && g.state().character.id) || []; } catch {}
    try { keep = (g.keepList && g.keepList()) || []; } catch {}
    const trackedItems = trackedItemsNow();
    const ctx = { tracked, trackedItems, keep }, keeps = keepRules();
    return bag.flatMap((s, index) => {
      if (!s || !s.length) return [];
      const def = (() => { try { return g.item(s[0]); } catch { return null; } })();
      const part = def && PART_OF[def.wearAble];
      if (!part) return []; // 不是裝備
      const m = metaOf(s);
      const label = itemLabel(s) || { name: String(s[0]) };
      let why = "", precious = "";
      const kept = keptBy(s, keeps);
      if (kept) why = `保留不賣（${kept.kind === "item" ? kept.name || "此物品" : kept.label || "整類"}${kept.rar && kept.rar.length ? "：" + kept.rar.join("、") : ""}）`;
      else if (s[4] === 1) why = "鎖定";
      else if (m !== null && (m & 65536)) why = "損壞";
      else {
        const ok = (() => { try { return g.dismantleOk ? g.dismantleOk(s, ctx) : g.canDismantle(s, ctx); } catch { return false; } })();
        if (!ok) why = keep.includes(s[0]) ? "保留清單" : trackedItems.includes(s[0]) ? "追蹤的裝備" : "遊戲不能分解（追蹤詞綴、裝備組、商店買的…）";
        else {
          precious = preciousWhy(s, m, tracked);
          const hard = hardPrecious(precious.split("、"));
          if (hard.length) { why = `有強化值或 G2 以上（${hard.join("、")}），一律不分解`; precious = ""; }
        }
      }
      // 貴重的（1.1.20）：ok 仍是 true，另外標 precious，分解設定勾了「貴重的也分解」才拆
      return [{ index, no: s[0], name: label.name, rarity: isUnique(s) ? 4 : m !== null ? (m >> 9) & 3 : 0, part, ok: !why, precious, why: why || (precious ? `貴重（${precious}）` : "") }];
    });
  }
  // 稀有度由分解視窗的勾選決定，不算貴重原因
  const RARITY_NAMES = new Set(["普通", "稀有", "高級", "傳說", "史詩", "獨特"]);
  /** 貴重原因（1.1.20，使用者 2026-12-18：分解也要認得貴重）：遊戲商店標的（+強化、衝裝、G 階、獨特、追蹤詞綴…）＋★／滿值詞綴。不貴重＝""。 */
  function preciousWhy(s, m, tracked) {
    const g = G(), out = new Set();
    let game = false;
    try { const c = g.sellCheck && g.sellCheck(s, tracked, trackedItemsNow()); if (c && Array.isArray(c.precious)) { game = true; for (const x of c.precious) if (!RARITY_NAMES.has(x)) out.add(x); } } catch {}
    if (!game && m !== null) { if (enhOf(m) > 0) out.add(`+${enhOf(m)}`); if (((m >> 5) & 15) > 1) out.add("升階過"); }
    // 遊戲已經標「★」「滿值」就不重複（實機 1.1.20：會顯示「滿值、★／滿值詞綴」）
    if (![...out].some((x) => x === "★" || x === "滿值") && m !== null && [6, 7, 8, 9].some((k) => { const r = s[k] || 0; return (r & 255) && ((r & 32768) || ((r >> 8) & 127) === 100); })) out.add("★／滿值詞綴");
    return [...out].join("、");
  }
  function dismantleSlots(cfg = (AUTO && AUTO.dismantle) || {}) {
    const rar = Array.isArray(cfg.rarities) ? cfg.rarities : [true, false, false, false];
    const parts = cfg.parts || { weapon: true, armor: true, acc: true };
    return dismantleList().filter((x) => x.ok && (!x.precious || cfg.precious) && rar[x.rarity] && parts[x.part]).map((x) => x.index);
  }
  async function dismantleTick(cfg) {
    if (Date.now() < nextDismantleAt) return;
    nextDismantleAt = Date.now() + 30000;
    if (freeSlots() > (cfg.freeSlots ?? 10)) return;
    await dismantleRun(cfg, "背包快滿了，");
  }
  /** 照設定分解到沒有符合的（一次最多 50 格）。回傳 { count, got:[[道具號, 數量]…] }。 */
  async function dismantleRun(cfg, why = "") {
    const g = G();
    let total = 0;
    const got = new Map();
    for (let round = 0; round < 5; round++) {
      const slots = dismantleSlots(cfg).slice(0, DISMANTLE_MAX);
      if (!slots.length) break;
      const bag = rawBag();
      const r = await timed(g.net.request({ op: "dismantle", slots, expected: slots.map((i) => bag[i]) }), 30000, "分解");
      if (r && r.error) throw new Error(errText(r.error));
      for (const it of (r && r.items) || []) if (Array.isArray(it)) got.set(it[0], (got.get(it[0]) || 0) + (it[1] || 0));
      total += slots.length;
      await waitFor(() => slots.every((i) => JSON.stringify(rawBag()[i] || []) !== JSON.stringify(bag[i])), 5000);
      await sleep(randMs(600, 1200));
    }
    if (!total) return { count: 0, got: [] };
    const names = [...got].map(([no, n]) => `${(g.item(no) || {}).name || no} ×${n}`).join("、");
    log(`分解：${why}分解 ${total} 件裝備${names ? `，得到 ${names}` : ""}（現在剩 ${freeSlots()} 格）`);
    return { count: total, got: [...got] };
  }
  // 分解視窗用：背包清單、馬上照勾選的分解一次（不管背包剩幾格）
  Object.defineProperty(window, "__rajaPetDismantle", { value: Object.freeze({
    list: () => (S.status === "ingame" && G() ? { items: dismantleList(), free: freeSlots(), ok: has(["net"]) && !!(G().dismantleOk || G().canDismantle) } : { items: [], free: 0, ok: false }),
    run: async (cfg) => {
      if (S.status !== "ingame" || !G() || !G().net) return { error: "還沒連上遊戲" };
      if (busy) return { error: "桌寵正在忙別的（補給、販售…），稍後再試" };
      busy = true;
      try { return await dismantleRun(cfg || {}, "手動："); }
      catch (e) { return { error: errText(e) }; }
      finally { busy = false; }
    },
  }) });

  // ---------- 自動點裝備（使用者 2026-12-06）：強化、洗鍊、重擲品質、升階、提升稀有度 ----------
  // FORGE-BEGIN（實測時會把這段單獨注入遊戲視窗，不要在段落裡用到段落外沒列在 forgeMake 參數的東西）
  // 跟遊戲「裝備」頁按鈕送一樣的封包（遊戲 v1.3.4239 之後的 boot：uM／dM／fM／sM／cM）：
  //   強化 enhance{from, equipped, protect}、洗鍊 reroll{from, slot, equipped}、重擲品質 rerollQuality{from, slot, equipped}、
  //   升階 upgradeRare{from, equipped, protect}、提升稀有度 fuseRare{from, use:[4 件材料], equipped}；成功回 op:"upgraded"／"qualityRolled"。
  // 只點「身上穿的」：from＝裝備格。強化 +8 以上失敗可能損壞：遊戲把它卸到背包（movedTo），預設付金幣修（repairGear gold）再穿回去（equip）。
  // 能不能做、要多少材料，先問遊戲自己的檢查函式（game-patch 接出的 forge*，跟遊戲畫面算的一樣），最後由伺服器決定。
  function forgeMake(x) {
    const { G, rawBag, invNow, log, timed, sleep, randMs, errText, waitFor, isDead, setBusy, fuseAllowed, isInGame = () => true, sealPrice = null, buySeals = null, inTown = () => true, chaosKeep = null } = x;
    const RARITY = ["普通", "稀有", "高級", "史詩"];
    const PART = ["", "武器", "盾牌", "頭盔", "鎧甲", "鞋子", "飾品", "飾品", "箭"];
    const SEAL_WEAPON = 10059, SEAL_OTHER = 10058, GUARD = 9971, AGATE = 1046, STONE = 10232;
    const SEAL_BATCH = 50, SEAL_FEE_KEEP = 10; // 自動買印記：一次買 50 次強化的用量、留 10 次手續費（視窗說明要跟著改）
    const MAX_TRIES = 99999;
    const F = { job: null, stop: false, log: [], last: null };
    const say = (text, level) => { F.log.push(`${new Date().toLocaleTimeString("zh-TW", { hour12: false })} ${text}`); if (F.log.length > 300) F.log.splice(0, F.log.length - 300); log(`裝備強化：${text}`, level); };
    const g = () => G();
    const meta = (s) => (s && s.length > 5 && (s[5] & 1) === 1 ? s[5] : null);
    // 道具格旗標（遊戲 Ut／C）：強化 bit1～4＋bit17、階 bit5～8、稀有度 bit9～10、綁定 bit11、洗過次數 bit12～14、合成材料 bit15、損壞 bit16
    function gearOf(s) {
      const m = meta(s);
      if (m === null) return null;
      try { const r = g().forgeGear && g().forgeGear(s); if (r) return r; } catch {}
      return { enhance: ((m >> 1) & 15) | ((m >> 13) & 16), grade: Math.max(1, (m >> 5) & 15), rarity: (m >> 9) & 3, bound: ((m >> 11) & 1) === 1, rerolls: (m >> 12) & 7, ...(m & 32768 ? { fuseMaterial: true } : {}), ...(m & 65536 ? { damaged: true } : {}) };
    }
    const defOf = (kind) => { try { const d = g().forgeAffixDefs; return d ? d.find((a) => a.id === kind) : null; } catch { return null; } };
    // 詞綴：[{line（第幾條，送封包用）, kind, name, q, greater（★）, fixed（固定數值，重擲品質沒用）}]
    function affixesOf(s) {
      if (meta(s) === null) return [];
      let list = null;
      try { list = g().forgeAffixes && g().forgeAffixes(s); } catch {}
      if (!list) { list = []; for (let i = 6; i < 10; i++) { const r = s[i] || 0; if (r & 255) list.push({ kind: r & 255, q: Math.min(100, (r >> 8) & 127), ...(r & 32768 ? { greater: true } : {}) }); } }
      // 實際數值跟可洗區間（跟遊戲卡片一樣，含強化加成）；遊戲會略過不認得的詞綴，所以照種類＋品質依序對
      let vals = [];
      try { vals = (g().forgeAffixValues && g().forgeAffixValues(s)) || []; } catch {}
      let k = 0;
      return list.map((a, line) => {
        const d = defOf(a.kind);
        const v = vals[k] && vals[k].roll && vals[k].roll.kind === a.kind && vals[k].q === a.q ? vals[k++] : null;
        const tpl = v && v.def && typeof v.def.text === "string" ? v.def.text : "";
        return {
          line, kind: a.kind, name: d ? d.name : `詞綴 ${a.kind}`, q: a.q, greater: !!a.greater,
          fixed: !!(d && d.min === d.cap && d.max === d.cap) || !!(v && v.min === v.max),
          ...(v ? { value: v.value, min: v.min, max: v.max, text: v.text, range: tpl.includes("{v}") && v.min !== v.max ? tpl.replace("{v}", `${v.min}～${v.max}`) : "" } : {}),
        };
      });
    }
    // 給紀錄用：「力量+3（範圍 力量+2～4、品質 57%）」；拿不到數值時退回「力量 品質 57%」
    const affText = (a) => !a ? "" : a.text ? `${a.text}${a.range ? `（範圍 ${a.range}、品質 ${a.q}%）` : ""}` : `${a.name} 品質 ${a.q}%`;
    const partOf = (s) => { try { return g().forgeGearPart ? g().forgeGearPart(s) : 0; } catch { return 0; } };
    /** 這件可以洗出的詞綴（遊戲 Fp：部位的詞綴池） */
    function poolOf(s) {
      try { const p = partOf(s); return p && g().forgeAffixPool ? g().forgeAffixPool(p).map((d) => ({ kind: d.id, name: d.name, weight: d.parts?.[p] || 0 })) : []; } catch { return []; }
    }
    const nameOf = (s) => { try { const d = g().item(s[0]); return (g().stackName && d ? g().stackName(s, d.name) : d && d.name) || String(s[0]); } catch { return String(s[0]); } };
    const count = (bag, no) => bag.reduce((n, s) => n + (s && s[0] === no ? (s.length === 2 ? s[1] : 1) : 0), 0);
    const gold = () => { try { return g().state().character.gold || 0; } catch { return 0; } };
    const equipAt = (slot) => { try { return (invNow().equip || [])[slot] || null; } catch { return null; } };
    // 1.0.85 起背包裡的裝備也能點（使用者 2026-12-06：視窗做成跟遊戲物品欄＋裝備欄一樣）：bag＝true 時 slot 是背包格，封包 equipped:false
    const itemAt = (bag, slot) => (bag ? rawBag()[slot] || null : equipAt(slot));
    const at = (job) => itemAt(job.bag, job.slot);
    // 遊戲錯誤表沒有的代碼（例如 ENHANCE_NO_GOLD 會顯示「發生錯誤…請重新整理後再試」），先用自己的說法
    const ERR_LOCAL = { ENHANCE_NO_GOLD: "金幣不夠付強化手續費", UPGRADE_NO_GOLD: "金幣不夠", REROLL_NO_GOLD: "金幣不夠", QUALITY_NO_GOLD: "金幣不夠", NO_GOLD: "金幣不夠" };
    const errMsg = (code) => { if (ERR_LOCAL[code]) return ERR_LOCAL[code]; try { return g().forgeErr ? g().forgeErr(code) : code; } catch { return code; } };
    /** 送封包：遊戲錯誤會 throw（code），轉成遊戲自己的中文訊息 */
    async function send(body, what) {
      try { return await timed(g().net.request(body), 20000, what); }
      catch (e) { const code = e && e.code; throw new Error(code ? errMsg(code) : errText(e)); }
    }
    /** 等遊戲把道具變化送回來（回應和背包更新是分開的） */
    const settle = (pred) => waitFor(pred, 4000).then(() => sleep(150));

    function enhancePlan(s, guard) {
      try { if (g().forgeEnhancePlan) return g().forgeEnhancePlan(rawBag(), -1, gold(), s, !!guard); } catch {}
      return null;
    }
    function upgradePlan(s) {
      try { if (g().forgeUpgradePlan) return g().forgeUpgradePlan(rawBag(), -1, s); } catch {}
      return null;
    }
    /** 提升稀有度可用的材料（遊戲 n_：同稀有度、打怪掉或製作的、沒鎖定…）。
     *  使用者 2026-12-06：跟原本的「自動合成」綁在一起 → 預設只拿自動合成也會拿的（x.fuseAllowed：遊戲合成的候選扣掉追蹤詞綴、裝備組、★、強化或升階過…）；
     *  useStar＝連合成不碰的（★／滿值、強化過）也拿，貴重的排最後。 */
    function fuseMaterials(s, useStar, self = -1) {
      let idx = [];
      try { idx = g().forgeFuseMaterials ? g().forgeFuseMaterials(rawBag(), self, s) : []; } catch {}
      idx = idx.filter((i) => i !== self); // 背包裡的主件自己不能當材料
      const bag = rawBag(), x = gearOf(s) || {};
      idx = idx.filter((i) => { try { return !(g().uniqueOf && g().uniqueOf(bag[i][0])); } catch { return true; } }); // 獨特裝備一律不當材料（1.1.21）
      let ok = null;
      try { ok = !useStar && fuseAllowed ? fuseAllowed(x.rarity) : null; } catch {}
      const precious = (t) => { const y = gearOf(t) || {}; return y.enhance > 0 || y.grade > 1 || affixesOf(t).some((a) => a.greater || a.q >= 100); };
      return idx.filter((i) => (ok ? ok.has(i) : useStar || !precious(bag[i]))).sort((a, b) => Number(precious(bag[a])) - Number(precious(bag[b])) || a - b);
    }
    const fuseConf = () => { try { return g().forgeFuseConf || { copies: 5, rate: 50, rateHigh: 30, rateEpic: 15 }; } catch { return { copies: 5, rate: 50, rateHigh: 30, rateEpic: 15 }; } };
    const fuseRate = (rar) => { const c = fuseConf(); return rar >= 2 ? c.rateEpic : rar >= 1 ? c.rateHigh : c.rate; };
    const rerollStones = (n) => { try { return g().forgeRerollStones ? g().forgeRerollStones(n) : Math.min(5, 1 + n); } catch { return Math.min(5, 1 + n); } };
    const rerollGold = (n) => { try { return g().forgeRerollGold ? g().forgeRerollGold(n) : [1e5, 2e5, 3e5, 4e5, 5e5][Math.min(4, n)]; } catch { return 0; } };
    const qualityGold = (q) => 5e5 + Math.max(0, Math.min(100, q)) * 1e4;

    /** 一件裝備的完整資料（成功率、材料…）：bag＝在背包、slot＝格子 */
    function detail(bag, slot) {
      const s = itemAt(bag, slot), x = gearOf(s);
      if (!x) return null;
      const ep = enhancePlan(s, false), up = upgradePlan(s), self = bag ? slot : -1;
      const fm = x.rarity < 3 ? fuseMaterials(s, true, self) : [];
      return {
        bag: !!bag, slot, no: s[0], sig: JSON.stringify(s), name: nameOf(s), part: PART[partOf(s)] || (!bag && slot === 8 ? "背部" : ""), locked: s[4] === 1, ...x,
        affixes: affixesOf(s), pool: poolOf(s),
        enhance_: ep ? { ok: ep.ok, error: ep.error && errMsg(`ENHANCE_${ep.error}`), ...(ep.plan || {}), ...(ep.plan && ep.plan.seal && sealPrice ? { sealShop: sealPrice(ep.plan.seal) } : {}) } : null,
        upgrade_: up ? { ok: up.ok, error: up.error && errMsg(`UPGRADE_${up.error}`), ...(up.plan || {}) } : null,
        fuse_: x.rarity < 3 ? { rate: fuseRate(x.rarity), need: fuseConf().copies - 1, have: fm.length, plain: fuseMaterials(s, false, self).length } : null,
        reroll_: { stones: rerollStones(x.rerolls), gold: rerollGold(x.rerolls) },
      };
    }
    /** 視窗用：裝備欄 8 格（新版遊戲 9 格，第 9 格背部＝披風／翅膀）、背包每一格（跟遊戲物品欄一樣），加上選中那件（sel＝{bag, slot}）的完整資料；
     *  gear＝身上裝備的完整資料（舊視窗、自動合成「優先升級」用） */
    function list(sel) {
      const inv = invNow();
      if (!inv) return { ok: false, gear: [], equip: [], bagCells: [] };
      const bag = rawBag();
      // 背包空格是 []（不是 null）
      const cell = (s, slot) => { if (!s || !s.length) s = null; const x = s && gearOf(s); return s ? { slot, sig: JSON.stringify(s), name: nameOf(s), gear: !!x, ...(x ? { enhance: x.enhance, rarity: x.rarity, damaged: !!x.damaged } : {}) } : { slot }; };
      const equip = Array.from({ length: Math.max(8, Math.min(9, (inv.equip || []).length)) }, (_, i) => cell((inv.equip || [])[i] || null, i));
      const bagCells = bag.map((s, i) => cell(s || null, i));
      let pick = sel && Number.isInteger(sel.slot) ? detail(!!sel.bag, sel.slot) : null;
      if (!pick) { const first = equip.find((c) => c.gear); pick = first ? detail(false, first.slot) : null; }
      return {
        ok: true, equip, bagCells, pick, gold: gold(),
        gear: (inv.equip || []).flatMap((s, slot) => (gearOf(s) ? [detail(false, slot)] : [])),
        have: { sealWeapon: count(bag, SEAL_WEAPON), sealOther: count(bag, SEAL_OTHER), guard: count(bag, GUARD), agate: count(bag, AGATE), stone: count(bag, STONE) },
      };
    }

    // 損壞（強化失敗被卸到背包）：預設付金幣修，修好穿回原來的格子
    // 背包裡的裝備（wear＝false）：修好就好，回傳修好後在背包第幾格
    async function repairAndWear(slot, no, from, how, wear = true) {
      let bag = rawBag(), s = bag[from];
      if (!s || s[0] !== no || !(gearOf(s) || {}).damaged) { from = bag.findIndex((t) => t && t[0] === no && gearOf(t) && gearOf(t).damaged); s = bag[from]; }
      if (from < 0 || !s) throw new Error("找不到損壞的那件（背包裡沒有）");
      if (how !== "gold") throw new Error("裝備損壞了，設定是不自動修理，先停下來");
      const before = gold();
      await send({ op: "repairGear", from, gold: true, expected: [...s] }, "修理");
      await settle(() => { const t = rawBag()[from]; return !t || !(gearOf(t) || {}).damaged; });
      bag = rawBag();
      let at = bag.findIndex((t) => t && t[0] === no && JSON.stringify(t.slice(6)) === JSON.stringify(s.slice(6)) && !(gearOf(t) || {}).damaged);
      if (at < 0) throw new Error("修理後找不到那件");
      if (!wear) { say(`修好了（花 ${(before - gold()).toLocaleString()} 金幣）`); return at; }
      say(`修好了（花 ${(before - gold()).toLocaleString()} 金幣），穿回去`);
      await send({ op: "equip", from: at, expected: [...bag[at]] }, "穿裝備");
      await settle(() => { const e = equipAt(slot); return !!e && e[0] === no; });
      const e = equipAt(slot);
      if (!e || e[0] !== no) throw new Error("修好了但沒有穿回原本的格子，先停下來");
      return slot;
    }

    async function runEnhance(job, no) {
      for (let n = 0; n < job.max && !F.stop; n++) {
        const s = at(job);
        if (!s || s[0] !== no) throw new Error("那一格的裝備換掉了");
        const x = gearOf(s);
        if (x.enhance >= job.target) return `已經 +${x.enhance}，達到目標 +${job.target}`;
        let p = enhancePlan(s, false);
        // 印記不夠＋勾了自動買印記：一次買最多 SEAL_BATCH 次的用量（印記每週越買越貴），保留幾次手續費的金幣
        if (p && !p.ok && p.error === "NO_SEAL" && job.autoSeal) {
          const q = p.plan || {};
          if (!buySeals || !q.seal || !(q.cost > 0)) throw new Error("這一版找不到買印記的方法，先停下來");
          const tries = Math.min(job.max - n, SEAL_BATCH);
          const want = q.cost * tries - (q.have || 0);
          const reserve = (q.fee || 0) * SEAL_FEE_KEEP;
          say(`印記不夠（要 ${q.cost}、有 ${q.have || 0}），去買 ${want} 顆（${tries} 次的用量，保留 ${reserve.toLocaleString()} 金幣付手續費）`);
          const b = await buySeals(q.seal, want, reserve, () => { if (F.stop) throw new Error("手動停止"); if (isDead()) throw new Error("角色倒下了"); });
          say(`買了 ${b.n} 顆印記，花 ${b.gold.toLocaleString()} 金幣`);
          if (!(b.n > 0)) throw new Error("沒有買到印記");
          await sleep(300);
          const s2 = at(job);
          if (!s2 || s2[0] !== no) throw new Error("那一格的裝備換掉了");
          if (JSON.stringify(s2) !== JSON.stringify(s)) throw new Error("買印記期間裝備有變動，先停下來");
          p = enhancePlan(s, false);
        }
        if (p && !p.ok && p.error === "NO_GOLD") { const q = p.plan || {}; throw new Error(`金幣不夠付強化手續費（這次要 ${(q.fee || 0).toLocaleString()}，身上 ${gold().toLocaleString()}）`); }
        let guard = false;
        if (job.guard && p && p.plan && p.plan.guardOk && p.plan.guards > 0) { const pg = enhancePlan(s, true); if (pg && pg.ok) { p = pg; guard = true; } }
        if (p && !p.ok) throw new Error(errMsg(`ENHANCE_${p.error}`));
        const pl = (p && p.plan) || {};
        const r = await send({ op: "enhance", from: job.slot, equipped: !job.bag, ...(guard ? { protect: true } : {}) }, "強化");
        const cur = x.enhance;
        F.tries++;
        if (r.success || r.damaged || r.grade !== cur) await settle(() => { const e = at(job); return !e || JSON.stringify(e) !== JSON.stringify(s); });
        const tail = `（成功率 ${r.rate ?? pl.rate}%${pl.cost ? `，印記 ${pl.cost}` : ""}${pl.fee ? `，手續費 ${pl.fee.toLocaleString()}` : ""}${r.guardUsed ? "，用掉守護捲軸" : ""}）`;
        if (r.success) say(`+${cur} → +${r.grade} 成功${tail}`);
        else if (r.damaged) say(`+${cur} 失敗，裝備損壞${tail}`, "warn");
        else if (r.grade < cur) say(`+${cur} 失敗，掉到 +${r.grade}${tail}`);
        else say(`+${cur} 失敗，沒掉級${tail}`);
        if (r.damaged) {
          if (job.bag) job.slot = await repairAndWear(job.slot, no, r.movedTo ?? job.slot, job.repair, false);
          else await repairAndWear(job.slot, no, r.movedTo ?? -1, job.repair);
        }
        await sleep(randMs(600, 1200));
      }
      return F.stop ? "手動停止" : `做了 ${job.max} 次還沒到目標，先停`;
    }

    // 單次升階；由 runUpgrade 依目標與次數控制重試。
    async function upgradeOnce(job, no) {
      const s = at(job);
      if (!s || s[0] !== no) throw new Error("那一格的裝備換掉了");
      const x = gearOf(s);
      const p = upgradePlan(s);
      if (p && !p.ok) throw new Error(errMsg(`UPGRADE_${p.error}`));
      const pl = (p && p.plan) || {};
      const guard = !!(job.guard && pl.guardOk && pl.guards > 0);
      const r = await send({ op: "upgradeRare", from: job.slot, equipped: !job.bag, ...(guard ? { protect: true } : {}) }, "升階");
      F.tries++;
      await settle(() => { const e = at(job); return !e || JSON.stringify(e) !== JSON.stringify(s); });
      const tail = `（成功率 ${r.rate}%，瑪瑙 ${pl.cost ?? "?"}${r.guardUsed ? "，用掉守護捲軸" : ""}）`;
      if ((r.success || r.gradeDrop) && gearOf(at(job))?.grade !== r.grade) throw new Error("升階結果尚未同步，已停止");
      if (r.success) return `G${x.grade} → G${r.grade} 成功${tail}`;
      if (r.gradeDrop) return `G${x.grade} 失敗，掉到 G${r.grade}${tail}`;
      return `G${x.grade} 失敗，沒掉階${tail}`;
    }

    // 提升稀有度：全自動，一直合到目標稀有度或材料不夠
    async function runFuse(job, no) {
      for (let n = 0; n < job.max && !F.stop; n++) {
        const s = at(job);
        if (!s || s[0] !== no) throw new Error("那一格的裝備換掉了");
        const x = gearOf(s);
        if (x.rarity >= job.target) return `已經是${RARITY[x.rarity]}，達到目標`;
        if (s[4] === 1) throw new Error("這件鎖著，先解鎖才能提升稀有度");
        const need = fuseConf().copies - 1;
        const mats = fuseMaterials(s, !!job.useStar, job.bag ? job.slot : -1);
        if (mats.length < need) return `材料不夠：要 ${need} 件${RARITY[x.rarity]}、打怪掉或製作的裝備，現在只有 ${mats.length} 件${job.useStar ? "" : "（照自動合成的規則，★、追蹤詞綴、強化過的不拿）"}`;
        const use = mats.slice(0, need), bag = rawBag();
        const names = use.map((i) => nameOf(bag[i])).join("、");
        const r = await send({ op: "fuseRare", from: job.slot, use, equipped: !job.bag }, "提升稀有度");
        F.tries++;
        await settle(() => use.every((i) => JSON.stringify(rawBag()[i] || []) !== JSON.stringify(bag[i])));
        if (r.success) say(`${nameOf(s)}：${RARITY[x.rarity]} → ${RARITY[Math.min(3, x.rarity + 1)]} 成功（成功率 ${r.rate}%，用掉 ${names}）`, "good");
        else say(`${nameOf(s)}：${RARITY[x.rarity]} 提升失敗（成功率 ${r.rate}%，用掉 ${names}）`);
        await sleep(randMs(800, 1500));
      }
      return F.stop ? "手動停止" : `做了 ${job.max} 次還沒到目標，先停`;
    }

    // 洗鍊：按一次洗一次，把那一條換成部位詞綴池裡隨機的一條
    async function rerollOnce(job, no) {
      const s = at(job);
      if (!s || s[0] !== no) throw new Error("那一格的裝備換掉了");
      const a = affixesOf(s)[job.line];
      if (!a) throw new Error("這件沒有那一條詞綴");
      if (a.greater && !job.allowStar) throw new Error(`第 ${job.line + 1} 條是 ★ 詞綴，要洗掉請先勾「★ 也洗」`);
      const x = gearOf(s), stones = rerollStones(x.rerolls), cost = rerollGold(x.rerolls);
      if (count(rawBag(), STONE) < stones) throw new Error(`封印之石的破片不夠（這次要 ${stones} 顆）`);
      if (gold() < cost) throw new Error(`金幣不夠（這次要 ${cost.toLocaleString()}）`);
      const r = await send({ op: "reroll", from: job.slot, slot: job.line, equipped: !job.bag }, "洗鍊");
      F.tries++;
      await settle(() => { const e = at(job); return !e || JSON.stringify(e) !== JSON.stringify(s); });
      const now = affixesOf(at(job) || [])[job.line];
      return `第 ${job.line + 1} 條「${affText(a)}」→「${now ? affText(now) : (defOf(r.kind ?? r.grade) || {}).name || "新詞綴"}」（破片 ${stones}、${cost.toLocaleString()} 金幣）`;
    }

    // 重擲品質：按一次擲一次，擲得比現在高才會變
    async function runQuality(job, no) {
      const s = at(job);
      if (!s || s[0] !== no) throw new Error("那一格的裝備換掉了");
      const a = affixesOf(s)[job.line];
      if (!a) throw new Error("這件沒有那一條詞綴");
      if (a.fixed) throw new Error(`「${a.name}」是固定數值，重擲品質不會改變`);
      if (a.q >= 100) throw new Error(`「${a.name}」品質已經 100%`);
      if (s[4] === 1) throw new Error("這件鎖著，先解鎖才能重擲品質");
      const cost = qualityGold(a.q);
      if (gold() < cost) throw new Error(`金幣不夠（這次要 ${cost.toLocaleString()}）`);
      const r = await send({ op: "rerollQuality", from: job.slot, slot: job.line, equipped: !job.bag }, "重擲品質");
      F.tries++;
      if (r.after > r.before) await settle(() => { const e = at(job); return !e || JSON.stringify(e) !== JSON.stringify(s); });
      const now = r.after > r.before ? affixesOf(at(job) || [])[job.line] : null;
      const val = a.text ? `，${a.text}${now && now.text ? ` → ${now.text}` : ""}${a.range ? `（範圍 ${a.range}）` : ""}` : "";
      return `「${a.name}」擲到 ${r.rolled}，品質 ${r.before}% → ${r.after}%${r.after > r.before ? "" : "（沒有比較高，不變）"}${val}（${(r.cost ?? cost).toLocaleString()} 金幣）`;
    }

    // 每次送出前重新檢查角色及裝備，回應未同步就停止，避免重複消耗。
    async function repeatJob(job, no, once, reached) {
      for (let n = 0; n < job.max && !F.stop; n++) {
        job.check?.();
        const s = at(job);
        if (!s || s[0] !== no) throw new Error("裝備已變更，已停止");
        const done = reached(s); if (done) return done;
        const before = JSON.stringify(s), msg = await once(job, no);
        say(msg);
        if (job.action === "reroll" && JSON.stringify(at(job)) === before) throw new Error("洗鍊結果尚未同步，已停止；請確認遊戲結果後再操作");
        job.accept?.();
        if (reached(at(job))) return reached(at(job));
        await sleep(randMs(600, 1200));
      }
      return F.stop ? "手動停止" : `已達最多 ${job.max} 次，先停止`;
    }
    async function runUpgrade(job, no) {
      if (!Number.isInteger(job.target) || job.target < 2 || job.target > 10) throw new Error("升階目標須為 G2～G10");
      if (!g().forgeUpgradePlan) throw new Error("找不到遊戲升階規則，沒有執行");
      return repeatJob(job, no, upgradeOnce, s => gearOf(s)?.grade >= job.target ? `已達目標 G${job.target}` : "");
    }
    async function runReroll(job, no) {
      if (!job.targetKind) return rerollOnce(job, no);
      if (!poolOf(at(job)).some(a => a.kind === job.targetKind)) throw new Error("這個部位洗不到指定詞綴");
      return repeatJob(job, no, async (j,n) => {
        const aff = affixesOf(at(j));
        if (aff.some(a => a.line !== j.line && a.kind === j.targetKind)) throw new Error("其他欄已有指定詞綴，遊戲不允許重複洗出");
        return rerollOnce(j,n);
      }, s => affixesOf(s)[job.line]?.kind === job.targetKind ? `已洗到「${defOf(job.targetKind)?.name || job.targetKind}」，不限制數值` : "");
    }

    const ACTIONS = { enhance: ["強化", runEnhance], fuse: ["提升稀有度", runFuse], reroll: ["洗鍊", runReroll], quality: ["重擲品質", runQuality], upgrade: ["升階", runUpgrade] };
    const ONCE = new Set(["quality"]);
    function clean(j) {
      const n = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
      return {
        action: ACTIONS[j && j.action] ? j.action : "", bag: !!(j && j.bag), slot: n(j && j.slot, 0, j && j.bag ? 999 : 20, -1), line: n(j && j.line, 0, 3, 0),
        target: n(j && j.target, 0, 20, 0), max: n(j && j.max, 1, MAX_TRIES, 50), guard: !!(j && j.guard), repair: j && j.repair === "none" ? "none" : "gold",
        allowStar: !!(j && j.allowStar), useStar: !!(j && j.useStar), targetKind: n(j && j.targetKind, 0, 255, 0), autoSeal: !!(j && j.autoSeal),
      };
    }
    // 混沌熔爐（遊戲 v1.3.5446 起，主城「賭石」NPC 的分頁）：投入 3 件史詩或 3 件獨特，付金幣換一份結果，投入的裝備永久消失。
    // 只做手動：玩家自己選 3 件、確認後送一次 chaosFurnace{mode, slots}，不會自己重複（使用者 2026-12-22）。
    function chaosList() {
      const o = g();
      if (!o || !o.chaosCandidates || !o.chaosGold) return null;
      const bag = rawBag();
      const modes = [0, 1].map((mode) => {
        let idx = [];
        try { idx = o.chaosCandidates(bag, mode) || []; } catch {}
        const items = idx.map((slot) => {
          const s = bag[slot], y = gearOf(s) || {};
          let grown = false, keep = "";
          try { grown = !!o.chaosPrecious(s); } catch { grown = true; }
          try { keep = (chaosKeep && chaosKeep(s)) || ""; } catch {}
          return { slot, sig: JSON.stringify(s), name: nameOf(s), enhance: y.enhance || 0, grade: y.grade || 1, part: PART[partOf(s)] || "背部", bound: !!y.bound, grown, keep, affixes: affixesOf(s).map((a) => `${a.greater ? "★ " : ""}${a.text || a.name}`) };
        });
        let auto = [];
        try { auto = o.chaosAuto(bag, mode, new Set(), new Set(items.filter((t) => t.keep || t.grown).map((t) => t.slot))) || []; } catch {}
        const rates = ((o.chaosRates || [])[mode] || []).map((t) => ({ name: (o.chaosTiers || [])[t.tier] || `結果 ${t.tier}`, rate: Math.round(t.weight) / 100, agate: t.agate || 0, shard: t.shard || 0, guard: t.guard || 0 }));
        return { mode, name: (o.chaosNames || [])[mode] || ["史詩重鑄爐", "獨特獻祭爐"][mode], cost: o.chaosGold[mode] || 0, items, auto: auto.length === 3 ? auto : [], rates };
      });
      return { town: !!inTown(), modes };
    }
    async function runChaos(raw) {
      const o = g(), mode = raw.mode === 1 ? 1 : raw.mode === 0 ? 0 : -1, picks = Array.isArray(raw.picks) ? raw.picks : [];
      if (!o || !o.chaosCandidates || !o.chaosGold) return { error: "這一版遊戲沒有混沌熔爐" };
      if (mode < 0 || picks.length !== 3 || new Set(picks.map((p) => p && p.slot)).size !== 3) return { error: "要剛好選 3 件裝備" };
      if (isDead()) return { error: "角色倒下了" };
      if (!inTown()) return { error: "要在主城才能用混沌熔爐，請先回主城" };
      if (!setBusy(true)) return { error: "桌寵正在忙別的（補給、販售…），稍後再試" };
      const name = (o.chaosNames || [])[mode] || "混沌熔爐";
      F.job = { action: "chaos", label: "投入", name, started: Date.now(), waiting: false }; F.stop = false; F.tries = 0;
      let result;
      try {
        const bag = rawBag(), slots = picks.map((p) => p.slot), can = new Set(o.chaosCandidates(bag, mode));
        for (const p of picks) {
          if (JSON.stringify(bag[p.slot]) !== p.sig) throw new Error("背包有變動，請重新選 3 件");
          if (!can.has(p.slot)) throw new Error(`「${nameOf(bag[p.slot])}」現在不能放進熔爐`);
          if (!raw.precious && (o.chaosPrecious(bag[p.slot]) || (chaosKeep && chaosKeep(bag[p.slot])))) throw new Error(`「${nameOf(bag[p.slot])}」是貴重或保留的裝備，沒有確認就不投入`);
        }
        const cost = o.chaosGold[mode];
        if (gold() < cost) throw new Error(`金幣不夠（要 ${cost.toLocaleString()}）`);
        const before = slots.map((i) => JSON.stringify(bag[i])), names = slots.map((i) => nameOf(bag[i]));
        say(`${name}：投入 ${names.join("、")}（${cost.toLocaleString()} 金幣）`);
        const r = await send({ op: "chaosFurnace", mode, slots }, name);
        if (!r || r.op !== "chaosFurnaced") throw new Error("遊戲沒有回應結果，請到遊戲背包確認後再操作");
        F.tries = 1;
        await settle(() => slots.every((i, k) => JSON.stringify(rawBag()[i] || []) !== before[k]));
        const got = (r.items || []).map((s) => (s.length >= 3 ? nameOf(s) : `${nameOf(s)} ×${s[1]}`)).join("、");
        const msg = `${(o.chaosTiers || [])[r.tier] || "結果"}：${got}${r.samePartLocked ? "（同部位鎖定生效）" : ""}${r.bound ? "（綁定）" : ""}`;
        say(`${name}結果：${msg}`, "good");
        result = { done: `得到 ${msg}`, tries: 1 };
      } catch (e) {
        result = { error: errText(e), tries: F.tries };
        say(`${name}沒有完成：${errText(e)}`, "warn");
      } finally { F.last = { ...F.job, ...result, ended: Date.now() }; F.job = null; setBusy(false); }
      return result;
    }
    async function run(raw) {
      if (F.job) return { error: "已經在點裝備或等待執行了，先按停止" };
      if (raw && raw.action === "chaos") return runChaos(raw);
      const job = clean(raw);
      if (job.bag && raw?.sig) { const where = locate({ ...job, sig: raw.sig }); if (!where) return { error: "選中的背包裝備已不存在，請重新選取" }; job.slot = where.slot; }
      if (!job.action) return { error: "沒有選要做什麼" };
      const s = at(job);
      if (!s || !gearOf(s)) return { error: job.bag ? "背包那一格不是可以點的裝備" : "那一格沒有穿可以點的裝備" };
      const characterId = g()?.state?.().character?.id;
      // 耐久會隨戰鬥改變；其餘數值變了就不再是送出時確認的裝備。
      const identity = (v) => v && JSON.stringify([v[0], ...v.slice(3)]);
      let expected = identity(s);
      job.check = () => { const reason = cancelled(); if (reason) throw new Error(reason); if (F.stop) throw new Error("手動停止"); };
      job.accept = () => { expected = identity(at(job)); };
      const cancelled = () => isDead() ? "角色倒下了" : !isInGame() ? "遊戲已離線，請重新確認後再操作" :
        g()?.state?.().character?.id !== characterId ? "角色已切換，請重新確認後再操作" :
        identity(at(job)) !== expected ? "等待期間裝備已變更，請重新選取後再操作" : "";
      const [label, fn] = ACTIONS[job.action];
      F.job = { ...Object.fromEntries(Object.entries(job).filter(([,v]) => typeof v !== "function")), label, name: nameOf(s), started: Date.now(), waiting: false }; F.stop = false; F.tries = 0;
      let result, owned = false;
      try {
        owned = setBusy(true);
        if (!owned) {
          F.job.waiting = true;
          say(`等待目前的自動工作結束，再${label}「${nameOf(s)}」（可按停止取消）`);
          const ready = await waitFor(() => {
            if (F.stop || cancelled()) return true;
            owned = setBusy(true);
            return owned;
          }, 120000);
          if (!ready) throw new Error("等待自動工作超過 2 分鐘，已取消；請稍後重新操作");
        }
        if (F.stop) result = { done: "已取消等待，沒有執行", tries: 0 };
        else {
          const reason = cancelled();
          if (reason) throw new Error(reason);
          F.job.waiting = false;
          if (!ONCE.has(job.action)) say(`開始${label}：${nameOf(s)}`);
          const msg = await fn(job, s[0]);
          result = { done: msg, tries: F.tries };
          say(ONCE.has(job.action) ? `${label}：${nameOf(s)} ${msg}` : `${label}結束：${msg}（共 ${F.tries} 次）`);
        }
      } catch (e) {
        result = { error: errText(e), tries: F.tries };
        say(`${label}${ONCE.has(job.action) ? "沒有做" : "停下來"}：${errText(e)}${ONCE.has(job.action) ? "" : `（共 ${F.tries} 次）`}`, "warn");
      } finally { F.last = { ...F.job, ...result, ended: Date.now() }; F.job = null; if (owned) setBusy(false); }
      return { ...result, selection: { bag: job.bag, slot: job.slot, sig: at(job) ? JSON.stringify(at(job)) : "" } };
    }
    /** 自動合成那邊呼叫（已經在 busy 裡）：cfg＝{enabled, slot, target}，優先把指定的身上裝備提升稀有度；材料照自動合成的規則 */
    /** 優先升級指定的那件在哪：身上照裝備格；背包照格子，格子換了東西（整理過）就照道具編號＋詞綴找回同一件
     *  （提升稀有度成功會多一條詞綴，所以只比原本那幾條是不是還在前面） */
    function locate(cfg) {
      if (!cfg) return null;
      if (!cfg.bag) return { bag: false, slot: cfg.slot };
      let want = null;
      try { want = JSON.parse(cfg.sig || "null"); } catch {}
      const bag = rawBag();
      if (!Array.isArray(want)) return gearOf(bag[cfg.slot]) ? { bag: true, slot: cfg.slot } : null;
      const affs = want.slice(6, 10); // 原本有的詞綴（0＝沒有，合成成功可能多一條）要都還在
      const same = (s) => !!s && s.length > 5 && s[0] === want[0] && !!gearOf(s) && affs.every((v, i) => !v || s[6 + i] === v);
      if (same(bag[cfg.slot])) return { bag: true, slot: cfg.slot };
      const i = bag.findIndex(same);
      return i >= 0 ? { bag: true, slot: i } : null;
    }
    async function fuseAuto(cfg) {
      if (F.job || !cfg || !cfg.enabled) return;
      const where = locate(cfg);
      if (!where) return;
      const self = where.bag ? where.slot : -1;
      const s = itemAt(where.bag, where.slot), x = s && gearOf(s);
      if (!x || x.rarity >= cfg.target || s[4] === 1) return;
      if (fuseMaterials(s, false, self).length < fuseConf().copies - 1) return;
      F.job = { action: "fuse", label: "提升稀有度", name: nameOf(s), bag: where.bag, slot: where.slot, started: Date.now(), auto: true }; F.stop = false; F.tries = 0;
      say(`自動合成：優先提升「${nameOf(s)}」的稀有度`);
      try { const msg = await runFuse({ bag: where.bag, slot: where.slot, target: cfg.target, max: 30, useStar: false }, s[0]); say(`優先提升稀有度：${msg}（共 ${F.tries} 次）`); }
      catch (e) { say(`優先提升稀有度停下來：${errText(e)}`, "warn"); }
      finally { F.last = { ...F.job, ended: Date.now() }; F.job = null; }
    }
    /** 身上裝備簡表（補給、合成設定視窗選「優先升級哪件」用） */
    const brief = () => { try { return (invNow().equip || []).flatMap((s, slot) => { const x = gearOf(s); return x ? [{ slot, name: nameOf(s), part: PART[partOf(s)] || (slot === 8 ? "背部" : ""), rarity: x.rarity }] : []; }); } catch { return []; } };
    return {
      list, detail, locate, run, fuseAuto, brief, chaosList,
      stop: () => { if (F.job) { F.stop = true; say(F.job.waiting ? "已要求取消等待，不會開始操作" : "收到停止，做完這一次就停"); } return { ok: true }; },
      status: () => ({ job: F.job ? { ...F.job, tries: F.tries } : null, last: F.last, log: F.log.slice(-80) }),
    };
  }
  // FORGE-END
  // 提升稀有度的材料跟「自動合成」同一套：遊戲合成的候選（某稀有度）扣掉不合的（追蹤詞綴、裝備組、強化或升階過、壞掉…）
  function fuseAllowed(tier) {
    const g = G(), inv = invNow();
    if (!inv || !has(["fuseCandidates", "fuseExclude", "tracked"]) || tier > 2) return new Set();
    const tracked = g.tracked(g.state().character && g.state().character.id) || [];
    const skip = fuseSkipOf(inv.bag, tracked, tier);
    return new Set(fuseCands(inv.bag, tier).filter((i) => !skip.has(i)));
  }
  /** 混沌熔爐：玩家另外標記要留的裝備（追蹤、裝備組、販售規則「保留不賣」）；選它要多確認一次。沒有＝"" */
  function chaosKeepWhy(s) {
    const g = G();
    const tracked = (g.tracked && g.tracked(g.state().character && g.state().character.id)) || [];
    if (trackedItemsNow().includes(s[0])) return "追蹤的裝備";
    if ([6, 7, 8, 9].some((k) => tracked.includes((s[k] || 0) & 255))) return "有追蹤詞綴";
    try { if (((g.keepList && g.keepList()) || []).includes(s[0])) return "在裝備組／保留清單"; } catch {}
    return keptBy(s) ? "販售規則設了保留不賣" : "";
  }
  // 強化用印記：遊戲每週越買越貴（weeklyPriceTiers，照伺服器 weeklyShop.bought 本週已買數計價，買時要帶 bought 驗價）
  let sealWeek = null, sealWeekAt = 0, sealWeekReading = false;
  async function sealWeekRead() {
    const r = await timed(G().net.request({ op: "weeklyShop" }), 20000, "本週購買資料");
    if (r?.op !== "weeklyShop" || !Array.isArray(r.bought)) throw new Error("本週購買資料未就緒，沒有購買");
    sealWeek = { week: r.week, bought: new Map(r.bought) }; sealWeekAt = Date.now();
    return sealWeek;
  }
  /** 視窗試算用：{rows:[{upTo,price}], bought（本週已買，讀取中＝null）} */
  function sealPrice(no) {
    const rows = G()?.weeklyPriceTiers?.[no];
    if (!Array.isArray(rows) || !rows.length) return null;
    if (Date.now() - sealWeekAt > 30000 && !sealWeekReading && S.status === "ingame") {
      sealWeekReading = true;
      sealWeekRead().catch(() => {}).finally(() => { sealWeekReading = false; });
    }
    return { rows: rows.map((r) => ({ upTo: Number.isFinite(r.upTo) ? r.upTo : null, price: r.price })), bought: sealWeek ? sealWeek.bought.get(no) || 0 : null };
  }
  /** 強化途中買印記：不在主城就先回城，走到賣的商人，照價格區間分批買，買完回原本練功的地方 */
  async function buySeals(no, want, reserve, check) {
    const g = G(), name = g?.item?.(no)?.name || String(no);
    const rows = g?.weeklyPriceTiers?.[no];
    if (!Array.isArray(rows) || !rows.length) throw new Error("找不到印記價格資料，沒有購買");
    let trip = null, total = 0, spent = 0, shop = null;
    try {
      if (!S.town) {
        const town = townInfo(AUTO?.supply?.town) || (g.towns || []).map((t) => townInfo(t.mapId)).find((t) => t?.nation === S.nation);
        if (!town) throw new Error("找不到補給主城，沒辦法買印記");
        let target = null; try { target = huntTarget(AUTO?.supply); } catch {}
        const mode = g.state().auto?.mode;
        const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回城買印記"); if (err) throw new Error(String(err));
        trip = { target, mode };
        if (!(await waitFor(() => S.town && S.mapId === town.mapId, 20000))) throw new Error("回城買印記逾時");
        if (!(await waitFor(() => !g.state().sceneLoading, 20000))) throw new Error("場景還在載入，沒有買印記");
      }
      check();
      const sh = shopFor(no, townInfo(S.mapId));
      if (!sh) throw new Error(`這個主城沒有賣${name}`);
      shop = sh.shop;
      await walkToShop(shop, true);
      for (let round = 0; round < 60 && total < want; round++) {
        check();
        const st = await sealWeekRead();
        const bought = st.bought.get(no) || 0;
        const tier = rows.find((r) => bought + 1 <= r.upTo);
        if (!tier) throw new Error("找不到目前的印記價格區間");
        const cash = g.state().character.gold || 0;
        const n = Math.min(want - total, Number.isFinite(tier.upTo) ? tier.upTo - bought : Infinity, g.buyLimit ? g.buyLimit(no) : 99, Math.floor((cash - reserve) / tier.price));
        if (!(n > 0)) { if (total > 0) break; throw new Error(`金幣不夠買${name}（現在一顆 ${tier.price.toLocaleString()}，要留 ${reserve.toLocaleString()} 付手續費，身上 ${cash.toLocaleString()}）`); }
        check();
        const r = await timed(g.net.request({ op: "buy", shop, item: no, n, bought }), 30000, "買印記");
        if (r?.error) throw new Error(String(r.error));
        await sleep(800);
        const after = await sealWeekRead();
        if (after.week !== st.week || (after.bought.get(no) || 0) !== bought + n) throw new Error("買印記的結果還沒確認，先停下來避免重複購買");
        total += n; spent += n * tier.price;
      }
    } finally {
      closeShop();
      if (trip && trip.target && !S.dead && !PAUSED && !wbIn() && !wbWant()) { try { await backToHunt(trip.target, trip.mode, "買印記完成", AUTO?.supply); } catch (e) { log(`買印記後回練功區失敗：${errText(e)}`, "warn"); } }
    }
    return { n: total, gold: spent };
  }
  const forge = forgeMake({ G, rawBag, invNow, log, timed, sleep, randMs, errText, waitFor, fuseAllowed, sealPrice, buySeals,
    inTown: () => !!S.town, chaosKeep: chaosKeepWhy,
    isDead: () => !!S.dead, isInGame: () => S.status === "ingame", setBusy: (on) => { if (on) { if (busy) return false; busy = true; return true; } busy = false; return true; } });
  Object.defineProperty(window, "__rajaPetForge", { value: Object.freeze({
    get: (sel) => (S.status === "ingame" && G() && G().net ? { ...forge.list(sel), chaos: forge.chaosList(), ...forge.status() } : { ok: false, gear: [], equip: [], bagCells: [], ...forge.status() }),
    run: (job) => (S.status === "ingame" && G() && G().net ? forge.run(job) : { error: "還沒連上遊戲" }),
    stop: () => forge.stop(),
  }) });

  // ---------- 自動配點 ----------
  // 有可分配點數就照設定的比例分：每一點給「目前最落後比例」的能力（stat-alloc.js），
  // 用遊戲「能力」頁按「分配」送的同一個 allocate（add＝照能力順序每格加幾點）。
  const codex = window.RajaCodex, statAlloc = window.RajaStatAlloc;
  let nextAllocAt = 0;
  /** 遊戲狀態裡的角色：能力 ab（照 codex.statKeys 順序）、可分配點數 point、職業 classId、轉職階段 ds。 */
  const charNow = () => { try { return G().state().character || null; } catch { return null; } };
  async function allocRun(cfg) {
    const g = G(), ch = charNow();
    if (!g || !g.net || !codex || !statAlloc || !ch || !Array.isArray(ch.ab) || !(ch.point > 0)) return;
    const item = cfg.target && codex.items.find((i) => i.no === cfg.target.itemNo);
    const { add } = statAlloc.planWithTarget(codex, ch, item, cfg.ratio, cfg.enabled);
    const total = add.reduce((a, b) => a + b, 0);
    if (!total) { nextAllocAt = Date.now() + 60000; return; } // 目標已達成（等主程式清掉）、或有比例的能力都到上限了
    await sleep(randMs(1000, 3000));
    try {
      const r = await timed(g.net.request({ op: "allocate", add }), 30000, "配點");
      if (r && r.error) throw new Error(errText(r.error));
      log(`配點${item ? `（目標：${item.name}）` : ""}：${statAlloc.describe(codex, add)}`);
      nextAllocAt = Date.now() + 10000; // 等遊戲把新的能力值送回來再看下一次
    } catch (e) {
      log(`配點沒有完成：${errText(e)}。5 分鐘後再試`, "warn");
      nextAllocAt = Date.now() + 300000;
    }
  }

  // 遊戲視窗藏起來時自動開遊戲的「省電掛機」，叫出來時關掉（使用者 2026-11-23）。主程式用 __rajaPetPowerSave(on) 指定；
  // 遊戲自己可能把它關掉（例如畫面重建），所以每 5 秒對一次。只在遊戲中才開。
  let wantPowerSave = false;
  // 遊戲省電模式（遊戲視窗藏起來時開）不畫信箱等介面：打開信箱後 mail-list 永遠不出現（2026-12-07 劍士實測），
  // 用遊戲按鈕領信、刪信那幾秒先關掉省電模式，處理完再開回去。
  let mailUiHold = false;
  function applyPowerSave() {
    try {
      const ps = G() && G().powerSave;
      if (!ps || !ps.getState) return;
      const want = wantPowerSave && S.status === "ingame" && !mailUiHold && !inBreath();
      if (!!ps.getState().active !== want) ps.getState().setActive(want);
    } catch {}
  }
  Object.defineProperty(window, "__rajaPetPowerSave", { value: (on) => { wantPowerSave = !!on; applyPowerSave(); } });

  // 生活技能停多久了：遊戲沒在製作（mk）也沒在採集（gat）時開始算，有在做就歸零（每 5 秒更新）
  const LIFE_WATCH_MS = 30000;
  let lifeIdleSince = 0;
  function lifeIdleFor(ms) { return !!lifeIdleSince && Date.now() - lifeIdleSince >= ms; }
  function noteLifeIdle() {
    const ch = charNow();
    if (!LIFE_ON || !ch || ch.mk || ch.gat) lifeIdleSince = 0;
    else if (!lifeIdleSince) lifeIdleSince = Date.now();
  }

  let nextReviveAt = 0;
  // 等待祭司復活（使用者 2026-11-29）：倒下先躺在原地等祭司的「回溯聖言」，3 分鐘沒人救才回城念咒語
  const PRIEST_WAIT_MS = 3 * 60 * 1000;
  let deadAt = 0, priestWait = false, priestMode, priestAutoPending = false;
  /** 每 5 秒更新；回傳 true＝還在等祭司（先不回城）。 */
  function priestWaitTick() {
    const rev = AUTO && AUTO.revive, now = Date.now();
    if (!S.dead) {
      if (priestWait) {
        priestWait = false;
        // 沒有回城就活過來＝被救起來：自動戰鬥接回倒下前的樣子
        if (!S.town && !PAUSED) { log("被祭司救起來了，原地繼續打", "good"); priestAutoPending = true; }
      }
      deadAt = 0;
      return false;
    }
    if (!deadAt) { deadAt = now; priestMode = autoBeforeDeath; }
    const want = !!(rev && rev.enabled && rev.wait) && !S.town && !PAUSED && !wbIn() && !towerIn() && !wbWant();
    if (!want) { priestWait = false; return false; }
    const left = PRIEST_WAIT_MS - (now - deadAt);
    if (left <= 0) {
      if (priestWait) { priestWait = false; log("等了 3 分鐘沒有祭司來救，回城復活", "warn"); }
      return false;
    }
    if (!priestWait) { priestWait = true; log("倒下了：先在原地等祭司復活，3 分鐘沒人救才回城"); }
    return true;
  }
  // 組隊全滅（使用者 2026-12-08）：隊伍裡的桌寵全部倒下時主程式叫每隻立即回城（不等祭司、不等延遲），
  // 回城後照原本的自動復活設定念咒語、補給、回隊伍。世界王場內原地復活，不處理。
  let wipePending = false;
  async function wipeRecallRun() {
    wipePending = false;
    if (!S.dead || S.town || wbIn() || towerIn() || S.status !== "ingame" || !has(REVIVE_NEED)) return;
    busy = true;
    try {
      const g = G(), sup = AUTO && AUTO.supply;
      const own = (g.towns || []).find((t) => t.nation === S.nation);
      const town = (sup && sup.town && townInfo(sup.town)) || (own && townInfo(own.mapId));
      if (!town) throw new Error("找不到主城");
      priestWait = false; nextReviveAt = 0;
      log(`組隊全部倒下：立即回「${town.name}」`, "warn");
      const err = await timed(g.joinRoom(town.mapId, { town: true }), 30000, "回主城");
      if (err) throw new Error(errText(err));
    } catch (e) {
      log(`全滅回城沒有完成：${errText(e)}`, "warn");
    } finally { busy = false; }
  }
  Object.defineProperty(window, "__rajaPetWipe", { value: () => {
    if (!S.dead || S.town || wbIn() || towerIn()) return { skip: true }; // 世界王、試煉之塔裡遊戲會原地復活
    wipePending = true;
    if (!busy && !offlineLifeJob && !harvest) wipeRecallRun();
    return { ok: true };
  } });
  // 維護預告是 ops 封包改的遊戲狀態，不一定有別的事件觸發回報：5 秒看一次，變了就回報主程式
  let maintKey = "";
  setInterval(() => {
    try { const k = JSON.stringify((G() && G().state && G().state().maintenance) || null); if (k !== maintKey) { maintKey = k; schedulePost(); } } catch {}
  }, 5000);

  // 信箱：自動領取信件附件、領完（或讀過）就刪除（使用者 2026-12-06）。AUTO.mail＝{ enabled, del（領完刪除，預設開） }
  // 封包跟遊戲「系統信箱」一樣：mailbox{claim:id} 領取／讀信、mailbox{remove:id} 刪除（只刪已領取或已讀的），每次回第一頁最多 20 封。
  // 遊戲 v1.3.4444 起打怪房間裡可以直接領（2026-12-07 實測）：原生「全部領取／已讀」逐封送 mailbox{claim}，5 封約 2 秒，
  // 不離房、不換房、自動戰鬥不停；「多選刪除 → 全選已領 → 刪除已選」逐封送 mailbox{remove}，5 封約 2 秒，也不離房。
  // 帳號信（世界王獎勵）領完會留在信箱顯示「已領取」，要刪才會消失。
  const MAIL_EVERY_MS = 10 * 60000, MAIL_FLAG_MIN_MS = 60000;
  let nextMailAt = 0, lastMailAt = 0, mailState = "", mailError = "";
  const mailHasItem = (l) => (l.item | 0) > 0 || (l.gold ?? 0) > 0;
  const itemName = (no) => { try { return (G().item && G().item(no) || {}).name || `道具 #${no}`; } catch { return `道具 #${no}`; } };
  async function mailReq(extra, what) {
    const r = await timed(G().net.request({ op: "mailbox", ...extra }), 20000, what);
    if (!r || r.op !== "mailbox") throw new Error(r && r.op === "marketNotice" ? r.text : "信箱暫時無法讀取");
    return r;
  }
  // 操作遊戲的「全部領取／已讀」按鈕；附件離房與返回完全交給原生 handler。
  let mailUiPending = null;
  function mailUiState() {
    const list = document.querySelector('[data-testid="mail-list"]');
    const dialog = list?.closest('[role="dialog"]');
    if (!list || !dialog) return null;
    return { list, dialog, claim: dialog.querySelector('[data-testid="mail-claim-all"]'),
      notice: [...dialog.querySelectorAll('[role="status"]')].map(e => e.textContent || "").join(" "),
      next: [...dialog.querySelectorAll('button')].find(e => e.textContent?.trim() === "下一頁"),
      selectMode: dialog.querySelector('[data-testid="mail-select-mode"]'),
      selectAll: dialog.querySelector('[data-testid="mail-select-all"]'),
      remove: dialog.querySelector('[data-testid="mail-delete-selected"]') };
  }
  const mailUiFinished = ui => !!ui?.notice && (!ui.claim || !ui.claim.disabled) && ui.notice !== "處理中…";
  async function mailClaimNative(del = false) {
    const g = G(), st = g.state(), id = st.character?.id;
    if (!id || !g.store?.setState || !g.net?.supports?.("fieldMailbox")) throw Error("遊戲原生信箱介面尚未就緒");
    if (st.mailboxOpen || st.marketMap || st.marketField || st.sheet || g.npcSheet?.getState?.().open) return { deferred: true, processed: 0 };
    const same = () => { if (G().state().character?.id !== id || S.status !== "ingame") throw Error("角色已切換或離線，停止領信"); };
    const waitUi = async predicate => {
      const end = Date.now() + 90000;
      while (Date.now() < end) { same(); const ui = mailUiState(); if (predicate(ui)) return ui; await sleep(200); }
      throw Error("遊戲全部領取尚未完成，請查看信箱");
    };
    let processed = 0, removed = 0, running = false;
    mailUiHold = true;
    applyPowerSave();
    await sleep(300);
    g.store.setState({ mailboxOpen: true });
    try {
      // 信箱視窗會先出現空的列表、約 0.5 秒後信才載入（2026-12-07 實測）。只等「視窗出現」就找按鈕會一顆都找不到、直接結束，
      // 世界王獎勵因此一直沒領；要等「全部領取」或「多選刪除」按鈕出來（讀信箱已確定有信要處理才會呼叫這裡）。
      const loadEnd = Date.now() + 15000;
      for (;;) {
        same();
        const ui = mailUiState();
        if (ui && (ui.claim || ui.selectMode)) break;
        if (Date.now() > loadEnd) throw Error("信箱列表沒有載入");
        await sleep(200);
      }
      // 每次按鈕處理一頁；先處理完這頁再翻頁，有上限避免異常狀態無限重送。
      for (let page = 0; page < 20; page++) {
        let ui = await waitUi(ui => !!ui && (!ui.claim || !ui.claim.disabled));
        for (let batch = 0; ui.claim && batch < 40; batch++) {
          same(); running = true; mailUiPending = { id, at: Date.now() };
          ui.claim.click();
          await sleep(200);
          ui = await waitUi(mailUiFinished);
          running = false; mailUiPending = null;
          const done = ui.notice.match(/已全部處理[（(](\d+)\s*封/);
          if (!done) throw Error(ui.notice || "遊戲全部領取沒有完成");
          processed += Number(done[1]);
          if (!ui.claim) break;
        }
        if (ui.claim) throw Error("信件處理數量較多，稍後繼續");
        if (del && ui.selectMode && !ui.selectMode.disabled) {
          same(); ui.selectMode.click();
          ui = await waitUi(u => !!u?.selectAll && !u.selectAll.disabled);
          // 全選的是遊戲已驗證可刪的「已領／已讀」，不選未領附件或未讀信。
          ui.selectAll.click();
          ui = await waitUi(u => !!u?.remove && !u.remove.disabled);
          same(); running = true; mailUiPending = { id, at: Date.now() };
          ui.remove.click();
          await sleep(200);
          ui = await waitUi(mailUiFinished);
          running = false; mailUiPending = null;
          const done = ui.notice.match(/^已刪除\s*(\d+)\s*封信件/);
          if (!done) throw Error(ui.notice || "遊戲批量刪信沒有完成");
          removed += Number(done[1]);
          if (ui.claim || ui.selectMode) continue; // 刪除後同頁補入新信，先處理這頁。
        }
        if (!ui.next || ui.next.disabled) return { processed, removed };
        const before = ui.list.textContent;
        ui.next.click();
        await waitUi(next => !!next && next.list.textContent !== before && (!next.claim || !next.claim.disabled));
      }
      return { processed, removed };
    } finally {
      // 超時時保留原生畫面與鎖定，讓遊戲尚在進行的請求完成；不能重按。
      if (!running && G().state().character?.id === id) g.store.setState({ mailboxOpen: false });
      if (!running) { mailUiHold = false; applyPowerSave(); } // 還在等遊戲請求時，由 autoTick 清掉 mailUiPending 後再開回省電
    }
  }

  // 最近領到的信件內容（使用者 2026-12-07：記最近 10 次領信的內容物跟時間）。主程式收進設定檔保存，這裡只放這次開遊戲後的。
  // 一次領信＝一筆 { at, letters:[{ subject, items:["名稱 ×N", "N 金幣"] }] }
  let mailGot = [];
  function mailGotAdd(letters) {
    if (!letters.length) return;
    const fmt = (l) => {
      const items = [];
      if ((l.gold ?? 0) > 0) items.push(`${Number(l.gold).toLocaleString("en-US")} 金幣`);
      if ((l.item | 0) > 0) items.push(`${itemName(l.item)} ×${Math.max(1, l.amount | 0)}`);
      return { subject: String(l.subject || "").slice(0, 60), items };
    };
    mailGot = [...mailGot, { at: Date.now(), letters: letters.slice(0, 20).map(fmt) }].slice(-10);
    log(`信箱：領到 ${letters.map(l => fmt(l).items.join("、")).join("；")}`);
  }
  async function mailTick(cfg) {
    const g = G(), st = g.state();
    const flagged = !!(st.serviceAttention && st.serviceAttention.mail), now = Date.now();
    // 信箱亮了（新信、世界王獎勵）就提早看，但最快 1 分鐘一次：領不到的信會讓它一直亮，不能每 5 秒讀一次信箱
    if (flagged ? now < Math.min(nextMailAt, lastMailAt + MAIL_FLAG_MIN_MS) : now < nextMailAt) return;
    lastMailAt = now;
    nextMailAt = now + MAIL_EVERY_MS;
    let r = await mailReq({}, "讀信箱");
    let removed = 0;
    let waiting = r.letters.filter(x => !x.received).length, refused = "";
    if (waiting || cfg.del !== false && r.letters.some(x => x.received)) {
      const native = await mailClaimNative(cfg.del !== false);
      if (native.deferred) { mailState = "遊戲介面使用中，稍後自動全部領取"; nextMailAt = Date.now() + MAIL_FLAG_MIN_MS; return; }
      if (native.processed) log(`信箱：使用遊戲「全部領取／已讀」處理 ${native.processed} 封`);
      removed = native.removed || 0;
      if (native.processed) { // 只有真的領了才再讀一次確認（背包滿等領不到的會留著）
        const before = r.letters.filter(x => !x.received && mailHasItem(x));
        r = await mailReq({}, "確認領信結果");
        waiting = r.letters.filter(x => !x.received).length;
        // 領到的＝原本沒領、現在已領取或已被刪掉（遊戲只刪已領的信）
        const left = new Set(r.letters.filter(x => !x.received).map(x => x.id));
        mailGotAdd(before.filter(x => !left.has(x.id)));
      }
    }
    if (removed) log(`信箱：刪除 ${removed} 封已領取／已讀的信件`);
    mailState = waiting ? `還有 ${waiting} 封附件沒領${refused ? `（${refused}，稍後再試）` : ""}` : `已處理（${new Date().toLocaleTimeString("zh-TW", { hour12: false })}）`;
    if (waiting) nextMailAt = Date.now() + 60000;
    try { if (g.store && st.serviceAttention && st.serviceAttention.mail && !waiting && !r.letters.some((x) => !x.received)) g.store.setState({ serviceAttention: { ...st.serviceAttention, mail: false } }); } catch {}
  }

  async function autoTick() {
    if (breathJoining || inBreath()) return;
    if (warIn()) return; // 國戰、邊境戰：玩家自己參戰，補給、復活、組隊、換地圖都不插手
    if (dodgeBusy() && !S.dead && !PAUSED && !LIFE_ONLY) return;
    if (mailUiPending) {
      if (G()?.state?.().character?.id !== mailUiPending.id || S.status !== "ingame" || !G().state().mailboxOpen || mailUiFinished(mailUiState())) { mailUiPending = null; mailUiHold = false; }
      else return; // 原生領信尚在進行，不與補給／組隊等流程互搶
    }
    if (offlineLifeJob || harvest) return;
    if (wipePending && !busy) { await wipeRecallRun(); return; }
    applyPowerSave();
    noteLifeIdle();
    // 記下還活著時的自動戰鬥模式，復活回去後照這個恢復
    const waitingPriest = priestWaitTick();
    if (priestAutoPending && !S.dead && S.status === "ingame") {
      priestAutoPending = false;
      try { restoreAuto(TEAM ? teamAutoMode || "auto" : priestMode); } catch {}
    } else if (!S.dead) try { autoBeforeDeath = (G() && G().state && G().state().auto && G().state().auto.mode) || autoBeforeDeath; } catch {}
    // 隊長進了藏寶圖：隊員跟進去（主程式轉來的 follow 要求，30 秒內有效）；沒開自動練功也照跟（是使用者按的藏寶圖）
    if (treasureFollowReq && treasureSkipNow()) treasureFollowReq = null;
    if (treasureFollowReq && !busy && S.status === "ingame" && !S.dead && !treasureInRoom() && !wbIn() && !breathRepeat && !towerJob) {
      const f = treasureFollowReq, party = G().state().party;
      if (Date.now() - f.at > 30000 || !party || party.leader !== f.name || !(party.members || []).some((m) => m[0] === f.name && m[3] === f.place)) treasureFollowReq = null;
      else if (!sceneBusy()) {
        treasureFollowReq = null; busy = true;
        try {
          log(`藏寶圖：跟隊長 ${f.name} 進「${treasureMapName(f.place)}」`);
          const err = await timed(G().joinRoom(f.place, { mate: f.name }), 30000, "跟隊長進藏寶圖");
          if (err) log(`藏寶圖：跟不進去（${errText(err)}）`, "warn");
        } catch (e) { log(`藏寶圖：跟不進去（${errText(e)}）`, "warn"); }
        finally { busy = false; }
        return;
      }
    }
    // 有還沒打完的藏寶圖（自己開的、或隊長正在打的）：不管練功設定的地圖，一律先回藏寶圖（使用者 2026-12-16）
    if (!busy && S.status === "ingame" && !S.dead && !treasureInRoom() && !wbIn() && !wbWant() && !breathRepeat && !towerJob && !towerIn() && !sceneBusy() && Date.now() >= treasurePullAt) {
      const st = G().state(), inTown = !!st.roomMeta?.town;
      if (!inTown) treasureTownSince = 0; else if (!treasureTownSince) treasureTownSince = Date.now();
      const skip = treasureSkipNow(), mate = skip ? null : treasureMateRun(), mine = !skip && !treasureLeaderOther() && treasureRunOpen() && !treasureJob;
      // 剛回主城先讓補給跑（15 秒）
      if ((mate || mine) && (!inTown || Date.now() - treasureTownSince > 15000)) {
        treasurePullAt = Date.now() + 20000; busy = true;
        try {
          const err = mate ? await timed(G().joinRoom(mate.place, { mate: mate.mate }), 30000, "回藏寶圖") : await treasureRejoin("有一張藏寶圖還沒打完，先回去打").then(() => null, (e) => errText(e));
          if (err) log(`藏寶圖：回不去（${errText(err)}）`, "warn");
          else if (mate) log(`藏寶圖：跟 ${mate.mate} 回藏寶圖`);
        } catch (e) { log(`藏寶圖：回不去（${errText(e)}）`, "warn"); }
        finally { busy = false; }
        return;
      }
    }
    // 隊友進來藏寶圖（不是自己開的）：一樣開著自動戰鬥
    if (!treasureJob && !busy && S.status === "ingame" && !S.dead && treasureInRoom()) {
      const r = treasureStore(), mode = (G().state().auto || {}).mode;
      if (r && r.who === myName() && r.state >= 2 && treasureDoneNo !== r.no) {
        treasureDoneNo = r.no; const own = (G().towns || []).find((t) => t.nation === S.nation);
        if (own) { busy = true; try { await sleep(1500); const err = await timed(G().joinRoom(own.mapId, { town: true }), 30000, "回主城"); log(err ? `藏寶圖結束，回主城沒有成功（${errText(err)}）` : "藏寶圖結束，回主城"); } catch {} finally { busy = false; } return; }
      }
      if (G().state().party && r && r.who === myName() && (r.state === 0 || r.state === 1) && mode && mode !== "auto") { if (!treasureMateAutoAt) treasureMateAutoAt = Date.now(); else if (Date.now() - treasureMateAutoAt > 800) { treasureMateAutoAt = 0; autoOn(); log("藏寶圖：跟隊友打，開啟自動戰鬥"); } }
      else treasureMateAutoAt = 0;
    }
    if (busy || !AUTO || S.status !== "ingame") return;
    // 一律：回到主城（任何原因：補給、藏寶圖過關、龍息結算、手動回城…）先喝藥補滿，一次進城喝一次（使用者 2026-12-17）
    if (S.town && !S.dead && !LIFE_ONLY) {
      const key = JSON.stringify([S.character?.name, roomMetaNow()?.id, townArrivedAt]);
      if (townTopKey !== key && Date.now() - townArrivedAt > 2000) {
        townTopKey = key; busy = true;
        try { await topUpInTown("回到主城"); } catch (e) { log(`回到主城：喝藥補滿沒有完成（${errText(e)}）`, "warn"); }
        finally { busy = false; }
        return;
      }
    }
    if (forge.status().job?.waiting && !S.dead) return; // 手動操作已在等，不再插入下一輪背景工作
    // 遊戲視窗開著（玩家在看）時補給、合成先停，但倒下了照樣自動復活（使用者 2026-11-21：看著弓手倒下卻沒復活）
    const rev = AUTO.revive;
    // 世界王：比什麼都優先（停止練功除外）；在戰場裡其他自動功能全部先停（倒下會原地復活，不回城）
    if (wbIn() ? !(PAUSED && !pauseTownDone) : wbWant() || wbBack) {
      busy = true;
      try { if (await wbTick()) return; }
      catch (e) { log(`世界王沒有完成：${errText(e)}。20 秒後再試`, "warn"); nextWbAt = Date.now() + WB_RETRY_MS; return; }
      finally { busy = false; }
    }
    // 試煉之塔（使用者 2026-12-09）：集合、進場、塔裡、出塔接回練功都比補給／組隊優先；塔裡其他自動功能全部先停（倒下由遊戲原地復活）
    if (towerIn() || (towerJob && !S.dead)) {
      busy = true;
      try { await towerTick(); }
      catch (e) { log(`試煉之塔：${errText(e)}`, "warn"); }
      finally { busy = false; }
      return;
    }
    // 龍息躲避戰「打到通關為止」（使用者 2026-12-16）：重複挑戰期間其他自動功能先停，留在主城等下一場
    if (breathRepeat) return;
    // 自動藏寶圖（使用者 2026-12-16）：鑑定、出發、清完換下一張；在藏寶圖裡打怪時回 false，照一般練功（補給、首領優先…）
    if (treasureJob && !S.dead && !wbIn() && !wbWant()) {
      busy = true;
      let took = false;
      try { took = await treasureTick(); }
      catch (e) { log(`藏寶圖：${errText(e)}`, "warn"); if (treasureJob) treasureJob.waitUntil = Date.now() + 20000; took = true; }
      finally { busy = false; }
      if (took) return;
    }
    // 倒下就復活（休息中、停止練功中也一樣，只是復活後留在主城）
    const reviveNow = !waitingPriest && rev && (rev.enabled || wbWant()) && S.dead && Date.now() >= nextReviveAt && has(REVIVE_NEED);
    // 休息時間到了：回去繼續打（跟按「開始練功」一樣）
    if (reviveHoldUntil && !reviveHolding()) { reviveHoldUntil = 0; if (!PAUSED) { resumePending = true; log("復活：休息 30 分鐘了，回去繼續打"); } }
    // 停止練功、開始練功、休息中都是玩家看著遊戲時也要照做的（按鈕就在遊戲視窗上）
    const pauseNow = PAUSED && !pauseTownDone && !S.dead && has(REVIVE_NEED);
    // 切到「練生活技能」：回主城一次（之後由生活技能自己待在主城）
    const lifeTownNow = LIFE_ONLY && !PAUSED && lifeTownPending && !S.dead && has(REVIVE_NEED);
    const resumeNow = !PAUSED && !LIFE_ONLY && resumePending &&Date.now() >= resumeAt && !S.dead && !reviveHolding() && has(REVIVE_NEED);
    // 不組隊自己打（組隊練功頁的按鈕）：玩家下的指令，看著遊戲也照做
    const goNow = !!(AUTO.goHunt && AUTO.goHunt.id && AUTO.goHunt.id !== goHuntDone) && !S.dead && Date.now() >= goHuntAt && has(REVIVE_NEED);
    const resting = PAUSED || reviveHolding();
    // 組隊、指定交易是玩家下的指令：遊戲視窗開著也照做（使用者 2026-11-22：看著遊戲時「隊長出發」不會按）
    const teamNow = !resting && !LIFE_ONLY && (!!TEAM ||!!(AUTO.teamLeave && AUTO.teamLeave !== teamLeaveDone));
    const tradeNow = !!(TRADE && TRADE.id && !tradeDone[TRADE.id]);
    // 生活技能每 30 秒檢查有沒有在做（使用者 2026-11-23：玩家點畫面走位、斷線重連後遊戲就停了，遊戲視窗又開著，桌寵就一直沒接下去）：
    // 遊戲那邊停了（沒在製作也沒在採集）超過 30 秒就接著做。看著遊戲時只在主城接，不把玩家拉回主城。
    // 上一批是自己做完的（lifeRunOn）就不用等 30 秒，馬上接下一批（使用者 2026-11-23：弓手裁縫每做一批都停 30 秒）
    const lifeNext = lifeRunOn && !!lifeIdleSince && Date.now() >= nextLifeAt;
    // 生活技能設定剛改過：遊戲視窗開著、遊戲還在做／採舊的也馬上換（不然一直在採，30 秒閒置永遠不會到）
    const lifeChanged = LIFE_ON && !!AUTO.life && lifeKeyOf(AUTO.life) !== lifeKey;
    const lifeWatchNow = watching && LIFE_ON && !resting && !S.dead && S.town && (lifeNext || lifeChanged || lifeIdleFor(LIFE_WATCH_MS));
    if (watching && !reviveNow && !goNow && !pauseNow && !lifeTownNow && !resumeNow && !teamNow && !tradeNow && !lifeWatchNow) return;
    busy = true;
    try {
      if (reviveNow) {
        try {
          await reviveRun(rev, AUTO.supply || null);
        } catch (e) {
          log(`復活沒有完成：${errText(e)}。1 分鐘後再試`, "warn");
          nextReviveAt = Date.now() + 60000;
        }
        return; // 這一輪只做復活
      }
      if (goNow) { await goHuntRun(AUTO.goHunt); return; }
      if (pauseNow) { await pauseRun(); return; }
      if (lifeTownNow) { await pauseRun("練生活技能", "練"); return; }
      if (resumeNow) { await resumeRun(); return; }
      if (resting) {
        // 停止練功／休息中：只照指定交易（玩家下的指令），其他自動功能（補給、組隊跟隨、販售、合成…）都先停
        if (tradeNow && !S.dead) await tradeRun(TRADE);
        return;
      }
      // 玩家套用的新目的地優先於下一輪補給／合成；沿用 busy 避免重複進房。
      if (teamTravelPending && teamNow && !S.dead) {
        teamTravelPending = false;
        try { await teamTick(); }
        catch (e) { log(`組隊沒有完成：${errText(e)}。30 秒後再試`, "warn"); nextTeamAt = Date.now() + 30000; }
        return;
      }
      // 指定交易（物品欄視窗）：比補給優先，做完才繼續其他自動功能
      if (TRADE && TRADE.id && !tradeDone[TRADE.id] && !S.dead) { await tradeRun(TRADE); return; }
      if (watching) {
        // 玩家在看：只做組隊，其他自動功能（補給、販售、合成、配點、生活技能）等藏回去再做
        if (teamNow) {
          try { await teamTick(); }
          catch (e) { log(`組隊沒有完成：${errText(e)}。30 秒後再試`, "warn"); nextTeamAt = Date.now() + 30000; }
        }
        if (lifeWatchNow) {
          if (!lifeNext && !lifeChanged) log("生活技能：停下來 30 秒了，接著做");
          lifeIdleSince = Date.now(); // 這次沒接成功也再等 30 秒
          try { await lifeTick(AUTO.life); }
          catch (e) { lifeError = errText(e); lifeState = lifeError; log(`生活技能沒有完成：${lifeError}`, "warn"); }
        }
        return;
      }
      const sup = AUTO.supply;
      if (sup && sup.enabled && !reviveHolding() && !S.dead && Date.now() >= nextSupplyAt && has(SUPPLY_NEED) && S.character && S.character.hp > 0) {
        const inv = invNow();
        const low = inv ? lacking(sup, inv) : [];
        if (low.length) {
          log(`補給：${low.join("、")}，低於設定`);
          try {
            await supplyRun(sup);
            supplyError = "";
            nextSupplyAt = Date.now() + 60000;
          } catch (e) {
            supplyError = errText(e);
            // 身上已經一瓶都沒有的話不能等 5 分鐘（使用者 2026-11-22：沒魔力水還一直在練功區）
            const empty = (() => { const b = invNow(); return !!b && ["hp", "mp"].some(k => sup[`${k}Min`] > 0 && potionCount(sup, b, k) === 0); })();
            const delay = /BAG_FULL|背包已滿|補給後仍不足/.test(supplyError) ? 30000 : empty ? 60000 : 300000;
            log(`補給沒有完成：${supplyError}。${delay === 30000 ? "30 秒" : delay === 60000 ? "1 分鐘" : "5 分鐘"}後再試`, "warn");
            nextSupplyAt = Date.now() + delay;
          }
        }
      }
      if (AUTO.weeklyBuy?.enabled) await weeklyBuyer.tick(AUTO.weeklyBuy);
      const fusePrio = AUTO.fusePriority && AUTO.fusePriority.enabled && !S.dead ? AUTO.fusePriority : null;
      if (((Array.isArray(AUTO.fuse) && AUTO.fuse.some((f) => f && f.enabled)) || fusePrio) && Date.now() >= nextFuseAt && has(FUSE_NEED)) {
        nextFuseAt = Date.now() + 20000;
        // 使用者 2026-12-06：勾了「優先升級指定裝備」就先拿材料把那件身上裝備提升稀有度，剩下的才照原本的合成
        if (fusePrio) await forge.fuseAuto(fusePrio);
        for (let t = 0; t < 3; t++) if (AUTO.fuse[t] && AUTO.fuse[t].enabled) await fuseTier(t, AUTO.fuse[t]);
      }
      // 組隊練功：邀請／接受／帶隊進私人房／跟上隊伍（主程式指定角色）
      if (!LIFE_ONLY && (TEAM || (AUTO.teamLeave && AUTO.teamLeave !== teamLeaveDone))) {
        try { await teamTick(); }
        catch (e) { log(`組隊沒有完成：${errText(e)}。30 秒後再試`, "warn"); nextTeamAt = Date.now() + 30000; }
      }
      // 自動分解：背包快滿就把普通裝拆成強化素材（在販售前，拆完空出來就不用回城賣）
      if (AUTO.dismantle && AUTO.dismantle.enabled && !S.dead && has(["net"]) && (G().dismantleOk || G().canDismantle)) {
        try { await dismantleTick(AUTO.dismantle); dismantleError = ""; }
        catch (e) { dismantleError = errText(e); log(`分解沒有完成：${dismantleError}。5 分鐘後再試`, "warn"); nextDismantleAt = Date.now() + 300000; }
      }
      // 自動販售：背包快滿就回城賣；在主城閒著就直接賣
      if (AUTO.sellRules && AUTO.sellRules.length && !S.dead && !reviveHolding()) {
        try { await sellTick(AUTO.sell || {}); sellError = ""; }
        catch (e) { sellError = errText(e); log(`販售沒有完成：${sellError}。5 分鐘後再試`, "warn"); nextSellAt = Date.now() + 300000; }
      }
      // 信箱：自動領附件、刪信
      if (AUTO.mail && AUTO.mail.enabled && !S.dead && !reviveHolding() && has(["net"])) {
        try { await mailTick(AUTO.mail); mailError = ""; }
        catch (e) { mailError = errText(e); mailState = `沒有完成：${mailError}`; log(`信箱沒有處理完：${mailError}。5 分鐘後再試`, "warn"); nextMailAt = Date.now() + 300000; }
      }
      // 自動修理損壞的裝備：買同名裝備當材料修，買不到就不管那件
      if (AUTO.repair && AUTO.repair.enabled && !S.dead && !reviveHolding() && (!TEAM || S.town)) { // 組隊中不離隊去買，只在主城時修
        try { await repairTick(); }
        catch (e) { log(`修理沒有完成：${errText(e)}。5 分鐘後再試`, "warn"); nextRepairAt = Date.now() + 300000; }
      }
      // 生活技能：在主城練（關掉時叫遊戲停止製作）
      if (lifeStopPending) {
        lifeStopPending = false;
        try { const ch = charNow(); if (ch && ch.mk) { await timed(G().net.request({ op: "craft", recipe: 0, count: 0 }), 20000, "停止製作"); log("生活技能：已停止製作"); } } catch {}
        try { const ch = charNow(); if (ch && ch.gat) { await timed(G().net.request({ op: "gather", skill: 0 }), 20000, "停止採集"); log("生活技能：已停止採集"); } } catch {}
        saveLifeProgress(true);
        lifeState = "";
      }
      if (LIFE_ON && !S.dead) {
        try { await lifeTick(AUTO.life); }
        catch (e) { lifeError = errText(e); lifeState = lifeError; log(`生活技能沒有完成：${lifeError}。1 分鐘後再試`, "warn"); nextLifeAt = Date.now() + 60000; }
      }
      // 配點：有小百科指定的目標裝備就先配到剛好能用（不管比例配點有沒有開），剩下的點數有開比例配點才照比例分
      if (AUTO.alloc && (AUTO.alloc.enabled || AUTO.alloc.target) && !S.dead && Date.now() >= nextAllocAt) await allocRun(AUTO.alloc);
    } catch (e) {
      log(`自動功能出錯：${errText(e)}`, "warn");
    } finally {
      busy = false;
    }
  }
  setInterval(autoTick, 5000);

  // TOWER-BEGIN
  // ---------- 警衛的秘密金庫（使用者 2026-12-09：傳送清單最底下那張，只有六日能進） ----------
  // 遊戲 game-data 的 Pe()：台灣時間（UTC+8）週五 22:30～週六 24:00 才開（v1.3.5446 起；以前是週六、週日），另需 Lv110（錯誤碼 TREASURE_CLOSED／TREASURE_LEVEL）。
  // 桌寵所有進房都經過 __rajaGame.joinRoom，在那裡擋：不能進就不送，直接回錯誤文字（呼叫的地方照「進不去」處理）。
  const VAULT_MAP = "RELIC_HOLLOW", VAULT_LEVEL = 110;
  const gameNow = () => { try { const n = G().net.serverNow?.(); return Number.isFinite(n) ? n : Date.now(); } catch { return Date.now(); } };
  function vaultOpenAt(t) { const d = new Date(t + 288e5), day = d.getUTCDay(); return day === 6 || (day === 5 && d.getUTCHours() * 60 + d.getUTCMinutes() >= 1350); }
  /** 回傳不能進金庫的原因；能進（或不是金庫）回空字串。 */
  function vaultBlock(mapId) {
    if (mapId !== VAULT_MAP) return "";
    if (!vaultOpenAt(gameNow())) return "警衛的秘密金庫只在台灣時間週五 22:30～週六 24:00 開放，現在不能進去";
    const lv = (() => { try { return G().state().character?.level || 0; } catch { return 0; } })();
    return lv && lv < VAULT_LEVEL ? `警衛的秘密金庫需要 Lv${VAULT_LEVEL}` : "";
  }
  let vaultSaid = 0;
  function vaultWrap() {
    const g = G();
    if (!g || typeof g.joinRoom !== "function" || g.joinRoom.__rajaVault) return;
    const orig = g.joinRoom;
    const wrapped = function (mapId, ...rest) {
      const why = vaultBlock(mapId);
      if (why) {
        if (Date.now() - vaultSaid > 60000) { vaultSaid = Date.now(); log(why, "warn"); }
        return Promise.resolve(why);
      }
      return orig.call(this, mapId, ...rest);
    };
    wrapped.__rajaVault = true;
    g.joinRoom = wrapped;
  }
  setInterval(() => { try { vaultWrap(); } catch {} }, 1000);

  // ---------- 試煉之塔（使用者 2026-12-09：遊戲「傳送 → 副本」，桌寵也要能進） ----------
  // 2026-12-09 讀遊戲 boot-GcPFSv3P（rY／nY／eY）：
  //   單人＝joinRoom("DESERT2",{towerDiff:難度,slime:樓層碼})，樓層碼：1／6／11 層＝121+(層-1)/5，其他＝130+層；raidAssist:true＝助戰。
  //   組隊＝隊長 towerMatch{act:"party",floor,assist,id:"",diff} → 伺服器推 towerMatch{phase:"ready",id,floor,diff,assist,names,ready,confirmed}
  //   給全隊（含隊長），每人送 towerMatch{act:"ready",floor,assist,id}；phase:"enter" 時遊戲自己 joinRoom（帶 towerMatchId），phase:"closed"＝取消（note）。
  //   塔裡 roomMeta.name「試煉之塔・…」，towerBoard.prepareUntil＝進場準備 30 秒，房主可送 towerStartNow{room}。
  //   名稱含「通關成功」「挑戰結束」＝結束，raidExitAt 倒數後送回；中途離開＝joinRoom("DESERT2",{slime:0})（離開後重打從第 1 層）。
  //   難度 0 Lv60／1 Lv90／2 Lv120+（Lv120+ 30 層，其他 20 層）；每週一 0 點重置；26 層起不會自動復活。
  const TOWER_MAP = "DESERT2", TOWER_DIFFS = [60, 90, 120], TOWER_ENTER_MS = 3 * 60000, TOWER_MAX_MS = 4 * 3600000;
  const towerSlime = (f) => (f <= 11 && (f - 1) % 5 === 0 ? 121 + (f - 1) / 5 : 130 + f);
  const towerTop = (diff) => (diff === 2 ? 30 : 20);
  const towerRoomName = (name) => typeof name === "string" && name.startsWith("試煉之塔・");
  function towerIn() { const m = roomMetaNow(); return !!m && towerRoomName(m.name); }
  let towerJob = null, towerMsg = null, towerLast = null;
  const towerSay = (text, level = "info") => { log(`試煉之塔：${text}`, level); schedulePost(); };
  function towerNote(msg) { // onMessage 的 towerMatch
    if (!msg || typeof msg.phase !== "string") return;
    towerMsg = { phase: msg.phase, id: String(msg.id || ""), floor: +msg.floor || 0, diff: Number.isInteger(msg.diff) ? msg.diff : undefined, assist: !!msg.assist,
      names: Array.isArray(msg.names) ? msg.names.map(String) : [], ready: Array.isArray(msg.ready) ? msg.ready.map(String) : [], confirmed: !!msg.confirmed, note: String(msg.note || ""), at: Date.now() };
    schedulePost();
  }
  function towerEnd(result, ok) {
    const j = towerJob;
    towerLast = { result, ok: !!ok, at: Date.now(), floor: j ? j.best || 0 : 0, diff: j ? j.diff : undefined };
    towerJob = null;
    towerSay(result, ok ? "good" : "warn");
  }
  async function towerLeave(why) {
    const err = await timed(G().joinRoom(TOWER_MAP, { slime: 0 }), 30000, "離開試煉之塔");
    if (err) throw new Error(`離不開試煉之塔（${errText(err)}）`);
    towerSay(why);
  }
  /** 主程式叫這隻進塔：job＝{ id, role:"solo"|"leader"|"member", diff, floor, until(打完第幾層就出來，0＝打到結束), size(全隊人數) } */
  async function towerStart(job) {
    const g = G();
    if (S.status !== "ingame" || !g || !g.net || typeof g.joinRoom !== "function") return { error: "遊戲還沒準備好" };
    if (!g.state().ops || g.state().ops.trialTowerOpen !== 1 || !g.net.supports?.("trialTower")) return { error: "遊戲目前沒有開放試煉之塔" };
    if (towerIn()) return { error: "已經在試煉之塔裡了" };
    if (towerJob) return { error: "已經在準備進試煉之塔了" };
    if (S.dead) return { error: "倒下中，復活後再進" };
    if (wbIn() || wbWant()) return { error: "世界王進行中，結束後再進" };
    const role = ["solo", "leader", "member"].includes(job?.role) ? job.role : "";
    const diff = Number(job?.diff), floor = Number(job?.floor) || 1, until = Math.max(0, Number(job?.until) || 0);
    if (!role || !Number.isInteger(diff) || diff < 0 || diff >= TOWER_DIFFS.length) return { error: "難度不正確" };
    const lv = g.state().character?.level || 0;
    if (lv < TOWER_DIFFS[diff]) return { error: `等級 ${lv} 未達 Lv${TOWER_DIFFS[diff]}` };
    const party = g.state().party, me = myName();
    if (role !== "solo") {
      if (!party || !party.members?.some((m) => m[0] === me)) return { error: "不在遊戲隊伍裡" };
      if (role === "leader" && party.leader !== me) return { error: "不是遊戲隊伍的隊長" };
      if (role === "leader" && party.members.length > 4) return { error: "試煉之塔隊伍最多 4 人" };
    } else if (party && party.members?.length > 1) return { error: "在遊戲隊伍裡，要單人進塔請先離開隊伍" };
    let assist = false;
    if (role !== "member") {
      if (!g.net.supports?.("towerMatch") && role === "leader") return { error: "這一版遊戲不能組隊進塔" };
      let q;
      try { q = await timed(g.net.request({ op: "slimeQuota" }), 15000, "讀試煉之塔進度"); } catch (e) { return { error: `讀不到本週進度（${errText(e)}）` }; }
      const d = Array.isArray(q?.towerDiffs) ? q.towerDiffs[diff] : null;
      const best = d ? +d.floor || 0 : 0, top = towerTop(diff), open = Math.min(top - 4, Math.floor(best / 5) * 5 + 1);
      if (![1, 6, 11, 16, 21, 26].includes(floor) || floor > open) return { error: `第 ${floor} 層還不能直接開始（本週最高到第 ${best} 層）` };
      const cid = g.state().character?.id;
      assist = !!(d && d.lock && d.lock.cid !== cid); // 本週獎勵綁在別隻角色＝只能助戰
    }
    let back = null; try { back = huntTarget(AUTO && AUTO.supply); } catch {}
    towerJob = { id: String(job.id || Date.now()), role, diff, floor, until: Math.min(until, towerTop(diff)), size: Math.max(1, Math.min(4, Number(job.size) || 1)), assist,
      leader: String(job.leader || ""), startedAt: Date.now(), deadline: Date.now() + TOWER_ENTER_MS, back, backLast: S.lastHuntMap || null,
      autoMode: (g.state().auto || {}).mode || "auto", best: 0, phase: role === "member" ? "等隊長集合" : "準備進場" };
    towerMsg = null;
    towerSay(role === "member" ? `等 ${towerJob.leader || "隊長"} 發起，收到就自動確認` : `準備進場（${["Lv 60", "Lv 90", "Lv 120+"][diff]}・第 ${floor} 層${assist ? "・助戰" : ""}）`);
    return { ok: true };
  }
  async function towerStop() {
    const j = towerJob, g = G();
    if (!j && !towerIn()) return { ok: true };
    if (towerIn()) {
      if (j) { j.until = -1; j.reason = "玩家按停止"; } else towerJob = { id: "stop", role: "solo", until: -1, reason: "玩家按停止", entered: Date.now(), best: 0, startedAt: Date.now(), deadline: Infinity };
      return { ok: true, leaving: true };
    }
    if (j.role !== "solo" && towerMsg && towerMsg.id && ["queue", "ready"].includes(towerMsg.phase)) {
      try { await timed(g.net.request({ op: "towerMatch", act: "cancel", floor: towerMsg.floor || j.floor, assist: towerMsg.assist, id: towerMsg.id }), 10000, "取消集合"); } catch {}
    }
    towerEnd("已取消", false);
    return { ok: true };
  }
  async function towerTick() {
    const g = G(), now = Date.now();
    if (towerIn()) {
      const m = roomMetaNow(), b = m.towerBoard || {}, name = m.name;
      let j = towerJob;
      if (j && !j.entered) { j.entered = now; towerSay(`進塔了（${name.split("・").slice(1).join("・")}）`); }
      if (j) { j.phase = name.split("・").slice(1).join("・") || "塔裡"; if (b.floor) j.best = Math.max(j.best || 0, +b.floor || 0); }
      // 塔裡一律開著自動戰鬥（遊戲原生攻擊、補血、輔助技能）；倒下由遊戲原地復活
      const mode = (g.state().auto || {}).mode;
      if (!S.dead && mode && mode !== "auto") {
        const st = towerTick.autoOff || (towerTick.autoOff = { at: now });
        if (now - st.at > 4000) { towerTick.autoOff = null; autoOn(); }
      } else towerTick.autoOff = null;
      if (!j) return true; // 玩家自己進的塔：只維持自動戰鬥，不替玩家開始或離開
      const over = /通關成功|挑戰結束/.test(name);
      if (over) {
        if (!j.over) { j.over = now; j.result = name.includes("通關成功") ? `通關成功（第 ${j.best} 層）` : `挑戰結束（到第 ${j.best} 層）`; towerSay(j.result, j.result.startsWith("通關") ? "good" : "info"); }
        // 遊戲倒數完會自己送出去；倒數過了 15 秒還在就自己離開
        if (now > (Number(m.raidExitAt) || j.over + 20000) + 15000 && now - (j.leaveAt || 0) > 20000) { j.leaveAt = now; await towerLeave("結束後離開"); }
        return true;
      }
      const stopNow = j.until === -1 || (j.until > 0 && (+b.floor || 0) > j.until) || now - j.startedAt > TOWER_MAX_MS;
      if (stopNow && now - (j.leaveAt || 0) > 20000) {
        j.leaveAt = now;
        j.result = j.until === -1 ? `${j.reason || "停止"}，離開（到第 ${j.best} 層）` : j.until > 0 ? `打完第 ${j.until} 層，離開` : "在塔裡太久，離開";
        await towerLeave(j.result);
        return true;
      }
      // 進場準備：房主（單人／隊長）等人到齊（或進來 12 秒）就按「立即開始」
      if (b.prepareUntil !== undefined && m.host !== undefined && m.host === S.selfId && j.role !== "member" && g.net.supports?.("towerStartNow")) {
        const key = `${m.id}:${b.floor || 0}`, present = Array.isArray(m.members) ? m.members.length : 1;
        if (j.startKey !== key && (present >= j.size || now - j.entered > 12000)) {
          j.startKey = key;
          try { await timed(g.net.request({ op: "towerStartNow", room: m.id }), 10000, "立即開始"); towerSay(present >= j.size ? "人到齊，立即開始" : `${present}／${j.size} 人，先開始`); }
          catch (e) { log(`試煉之塔：立即開始沒有成功（${errText(e)}），等準備時間結束`, "warn"); }
        }
      }
      return true;
    }
    const j = towerJob;
    if (!j) return false;
    if (j.entered) { // 打完出來了：接回原本的練功
      const result = j.result || `離開了（到第 ${j.best} 層）`;
      if (j.backLast) S.lastHuntMap = j.backLast;
      towerEnd(`結束：${result}`, /通關|打完/.test(result));
      if (!PAUSED && !LIFE_ONLY) {
        try { await backToHunt(j.back, j.autoMode === "locked" ? "locked" : "auto", "試煉之塔結束"); }
        catch (e) { log(`試煉之塔結束後回練功沒有完成：${errText(e)}`, "warn"); }
      }
      return true;
    }
    if (now > j.deadline) { towerEnd("等太久沒有進到塔裡，取消", false); return true; }
    if (j.role === "solo") {
      if (!j.sent) {
        j.sent = now; j.phase = "進場中";
        const err = await timed(g.joinRoom(TOWER_MAP, { towerDiff: j.diff, slime: towerSlime(j.floor), ...(j.assist ? { raidAssist: true } : {}) }), 30000, "進試煉之塔");
        if (err) towerEnd(`進不去（${errText(err)}）`, false);
      }
      return true;
    }
    const tm = towerMsg && towerMsg.at >= j.startedAt ? towerMsg : null;
    if (tm && tm.phase === "closed") { towerEnd(`集合取消：${tm.note || "有人取消或離開隊伍"}`, false); return true; }
    if (j.role === "leader" && !j.sent) {
      j.sent = now; j.phase = "發起集合";
      try { await timed(g.net.request({ op: "towerMatch", act: "party", floor: j.floor, assist: j.assist, id: "", diff: j.diff }), 15000, "發起試煉之塔"); towerSay("已發起，等隊員確認"); }
      catch (e) { towerEnd(`發起沒有成功（${errText(e)}）`, false); }
      return true;
    }
    if (tm && tm.phase === "ready") {
      j.phase = `等確認 ${tm.ready.length}／${tm.names.length}`;
      if (!tm.confirmed && j.readyId !== tm.id) {
        j.readyId = tm.id;
        try { await timed(g.net.request({ op: "towerMatch", act: "ready", floor: tm.floor, assist: tm.assist, id: tm.id }), 15000, "確認出發"); towerSay(`我準備好了（第 ${tm.floor} 層）`); }
        catch (e) { j.readyId = ""; log(`試煉之塔：確認沒有成功（${errText(e)}），再試`, "warn"); }
      }
      return true;
    }
    if (tm && tm.phase === "enter") {
      j.phase = "進場中";
      // 遊戲收到 enter 會自己進場；15 秒還沒進去就自己送一次
      if (now - tm.at > 15000 && !j.enterSent) {
        j.enterSent = now;
        const err = await timed(g.joinRoom(TOWER_MAP, { slime: 130 + tm.floor, towerMatchId: tm.id, ...(tm.diff !== undefined ? { towerDiff: tm.diff } : {}), ...(tm.assist ? { raidAssist: true } : {}) }), 30000, "進試煉之塔");
        if (err) towerEnd(`進不去（${errText(err)}）`, false);
      }
    }
    return true;
  }
  function towerStatus() {
    const m = roomMetaNow(), inside = !!m && towerRoomName(m.name), j = towerJob;
    return {
      in: inside, room: inside ? m.name : "", floor: inside && m.towerBoard ? +m.towerBoard.floor || 0 : 0,
      job: j ? { id: j.id, role: j.role, diff: j.diff, floor: j.floor, until: j.until, phase: j.phase || "", best: j.best || 0, startedAt: j.startedAt } : null,
      match: towerMsg && Date.now() - towerMsg.at < 120000 ? { phase: towerMsg.phase, floor: towerMsg.floor, names: towerMsg.names, ready: towerMsg.ready } : null,
      last: towerLast,
    };
  }
  /** 主程式讀進度（slimeQuota：每個難度本週最高樓層、已領獎勵、綁定角色）。 */
  async function towerQuota() {
    const g = G();
    if (S.status !== "ingame" || !g?.net) return { error: "遊戲還沒準備好" };
    const open = g.state().ops?.trialTowerOpen === 1 && !!g.net.supports?.("trialTower");
    if (!open) return { open: false };
    const q = await timed(g.net.request({ op: "slimeQuota" }), 15000, "讀試煉之塔進度");
    const cid = g.state().character?.id;
    return { open: true, level: g.state().character?.level || 0, party: g.state().party ? { leader: g.state().party.leader, members: g.state().party.members.map((x) => x[0]) } : null,
      diffs: (Array.isArray(q?.towerDiffs) ? q.towerDiffs : []).map((d) => ({ floor: +d.floor || 0, claims: +d.claims || 0, lock: d.lock ? { mine: d.lock.cid === cid, name: String(d.lock.name || "") } : null })) };
  }
  Object.defineProperty(window, "__rajaPetTower", { value: Object.freeze({
    start: (job) => towerStart(job).catch((e) => ({ error: errText(e) })),
    stop: () => towerStop().catch((e) => ({ error: errText(e) })),
    quota: () => towerQuota().catch((e) => ({ error: errText(e) })),
    status: () => towerStatus(),
  }) });
  // TOWER-END
  // TREASURE-BEGIN
  // ---------- 自動藏寶圖（使用者 2026-12-16：放在特殊副本；開了就自動鑑定、出發，打到背包裡的藏寶圖都完成） ----------
  // 2026-12-16 讀遊戲 v1.3.5307（boot-BTuDAYkR／session-DcCO9Jx3）：
  //   未鑑定 10279／10281／10282／10283（稀有度 0～3），鑑定＝useItem{from:格,expectedBox:物品號}（同開寶盒，回 ok.boxReward）。
  //   已鑑定 10990／10277／10276／10278；session 的 Jf(格內容)＝{rarity,place,odd}，place＝出發的地圖。
  //   出發＝joinRoom(place,{treasure:[格,...格內容]})，要在練功圖或主城、Lv110、ops.treasureMapOpen===1。
  //   進行中存在 sessionStorage「idle.treasureRun」{state:{run:{no,who,kills,goal,state,endsAt,own}}}，state 0 清怪／1 首領／2 過關／3 時間到／4 放棄。
  //   離開後回去＝joinRoom(目前地圖,{treasure:[],room:no})；倒下要回主城復活再回去。過關後 60 秒遊戲會送回原地。
  const TREASURE_LEVEL = 110, TREASURE_UNID = [10279, 10281, 10282, 10283], TREASURE_MAPS = [10990, 10277, 10276, 10278];
  const TREASURE_RESULT = { 2: "過關", 3: "時間到", 4: "已放棄" };
  let treasureJob = null, treasureLast = null;
  const treasureSay = (text, level = "info") => { log(`藏寶圖：${text}`, level); if (treasureJob) treasureJob.note = { text, level, at: Date.now() }; schedulePost(); };
  /** 自動藏寶圖現在為什麼沒在動（使用者 2026-12-17：組隊後按開始卻不出發，要桌寵列出原因）。沒卡住回空字串。 */
  function treasureWhy() {
    const j = treasureJob, now = Date.now();
    if (!j || treasureInRoom()) return "";
    const out = [];
    if (S.status !== "ingame") out.push("遊戲沒連上");
    if (S.dead) out.push("倒下中，等復活");
    if (wbIn() || wbWant()) out.push("世界王優先，打完才繼續");
    if (towerIn() || towerJob) out.push("試煉之塔優先");
    if (breathRepeat) out.push("龍息躲避戰「打到通關」進行中");
    try { if (sceneBusy()) out.push("場景還在載入"); } catch {}
    const lead = treasureLeaderOther();
    if (lead) out.push(`在隊伍裡當隊員：只有隊長能開藏寶圖，要等隊長「${lead}」開，或把隊長轉給這隻`);
    if (j.waitUntil > now) out.push(`${Math.ceil((j.waitUntil - now) / 1000)} 秒後再試`);
    if (!out.length && j.tickAt && now - j.tickAt > 20000) out.push(`${Math.round((now - j.tickAt) / 1000)} 秒沒輪到藏寶圖（正在做別的自動工作，例如補給、販售、合成）`);
    if (!out.length && j.phase && /出發|鑑定|回藏寶圖/.test(j.phase)) return "";
    if (j.note && j.note.level === "warn" && now - j.note.at < 120000) out.push(`上次：${j.note.text}`);
    return out.join("；");
  }
  function treasureStore() {
    try { const r = JSON.parse(sessionStorage.getItem("idle.treasureRun") || "null")?.state?.run; return r && typeof r === "object" ? r : null; } catch { return null; }
  }
  function treasureInRoom() { const m = roomMetaNow(); return !!m && m.treasure !== undefined; }
  /** 自己開的藏寶圖還沒結束（可以「回藏寶圖」）。 */
  function treasureRunOpen() {
    const r = treasureStore();
    return !!r && r.own === true && r.who === myName() && (r.state === 0 || r.state === 1) && Date.now() < (+r.endsAt || 0) && r.no !== treasureJob?.goneNo;
  }
  /** 跟隊友進別人開的藏寶圖、還沒結束：回傳 {place, mate}（補給完跟隊友回去，不回自己的練功圖）。 */
  // 使用者 2026-12-16：進藏寶圖的「藏寶圖說明」、結算的「藏寶圖過關／時間到／已放棄」自動按掉
  const TREASURE_POPUPS = ["藏寶圖說明", "藏寶圖過關", "藏寶圖時間到", "藏寶圖已放棄"];
  setInterval(() => {
    try {
      if (S.status !== "ingame") return;
      for (const d of document.querySelectorAll('section[role="dialog"]')) {
        const t = d.getAttribute("aria-label");
        if (!TREASURE_POPUPS.includes(t)) continue;
        const btn = [...d.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "關閉") || [...d.querySelectorAll("button")].find((b) => b.textContent.trim() === "確定");
        if (btn) { btn.click(); log("藏寶圖：關掉「" + t + "」視窗"); }
      }
    } catch {}
  }, 700);
  /** 藏寶圖頁「拉桌寵進隊伍」（使用者 2026-12-16）：lead＝自己當隊長並邀請 names；join＝接受 from 的邀請（遊戲自己的組隊函式會切分流）。 */
  async function treasureParty(op) {
    const g = G(), me = myName();
    if (!g || S.status !== "ingame") return { error: "還沒進遊戲" };
    if (TEAM) return { error: "這隻在組隊練功中，請先解散組隊" };
    if (inBreath() || towerIn() || towerJob) return { error: "正在副本裡" };
    // 剛解散組隊練功留下的「離開隊伍」先吃掉，免得新隊伍一建好又被它離開（2026-12-16 劍士建隊後自己離隊）
    if (AUTO && AUTO.teamLeave) teamLeaveDone = AUTO.teamLeave;
    if (op?.act === "lead") {
      const names = Array.isArray(op.names) ? op.names.filter((n) => typeof n === "string" && n && n !== me).slice(0, 15) : [];
      let party = g.state().party;
      if (party && party.leader !== me) { await partyReq({ act: "leave" }); log(`藏寶圖：先離開 ${party.leader} 的隊伍，自己當隊長`); await sleep(1200); party = g.state().party; }
      if (!party) { await partyReq({ act: "create", open: false }); log("藏寶圖：建立隊伍"); await waitFor(() => g.state().party, 8000); }
      const invited = [];
      // 隊員可能還在舊隊伍裡（PARTY_IN）：它們同時在離隊，隔一下再邀，最多 5 輪（1.1.16）
      let todo = names.slice();
      for (let round = 0; round < 5 && todo.length; round++) {
        if (round) await sleep(2000);
        const inParty = new Set((g.state().party?.members || []).map((m) => m[0]));
        const again = [];
        for (const n of todo) {
          if (inParty.has(n)) continue;
          try { await partyReq({ act: "invite", name: n }); invited.push(n); log(`藏寶圖：邀請 ${n} 進隊伍`); }
          catch (e) {
            if (/PARTY_IN/.test(errText(e)) && round < 4) again.push(n);
            else log(`藏寶圖：邀請 ${n} 沒成功（${errText(e)}）`, "warn");
          }
          await sleep(randMs(600, 1100));
        }
        todo = again;
      }
      return { ok: true, invited };
    }
    if (op?.act === "join" && typeof op.from === "string") {
      const party = g.state().party;
      if (party && party.leader === op.from) return { ok: true, already: true };
      if (party) { await partyReq({ act: "leave" }); log(`藏寶圖：先離開 ${party.leader} 的隊伍`); await sleep(1200); }
      if (!(await waitFor(() => g.state().partyAsk?.from === op.from || g.state().party?.leader === op.from, 20000))) return { error: `沒收到 ${op.from} 的邀請` };
      if (g.state().party?.leader === op.from) return { ok: true, already: true }; // 主程式的自動接受邀請先接了
      const ask = g.state().partyAsk;
      await sleep(randMs(500, 1200));
      await partyReq({ act: "accept", id: ask.id });
      try { g.state().setPartyAsk && g.state().setPartyAsk(null); } catch {}
      log(`藏寶圖：加入 ${op.from} 的隊伍`);
      return { ok: true };
    }
    return { error: "bad" };
  }
  /** 有藏寶圖正在打或要打（自己的工作、在藏寶圖裡、自己或隊長的圖還沒打完、隊長叫跟）。 */
  function treasureBusyNow() {
    let core = false;
    try { core = !!treasureJob || treasureInRoom() || treasureRunOpen() || !!treasureMateRun() || !!treasureFollowReq; } catch {}
    if (core) treasureHoldUntil = Date.now() + 90000; // 兩張圖中間回主城的空檔也算（隊長馬上會開下一張）
    return core || Date.now() < treasureHoldUntil;
  }
  let teamTreasureHold = false, treasureHoldUntil = 0;
  /** 組隊頁按了「套用」／主程式在藏寶圖打完接回組隊（10 分鐘內）：組隊優先，不被藏寶圖拉走。 */
  const treasureSkipNow = () => !!(TEAM && TEAM.treasureSkip && !treasureJob && Date.now() - TEAM.treasureSkip < 600000);
  /** 場景載入中（省電時遊戲的 sceneLoading 會一直是 true，不能拿來擋：2026-12-16 隱藏的遊戲視窗不跟進藏寶圖）。 */
  const sceneBusy = () => { try { const g = G(); return !!g.state().sceneLoading && !g.powerSave?.getState?.().active; } catch { return false; } };
  let treasureMateAutoAt = 0, treasureDoneNo = 0, treasureFollowReq = null, treasurePullAt = 0, treasureTownSince = 0, treasureOpened = [];
  /** 在隊伍裡、隊長是別人：回傳隊長名字（隊員不自己開藏寶圖，跟隊長進）。 */
  function treasureLeaderOther() { const party = G()?.state?.()?.party, me = myName(); return party && (party.members || []).length > 1 && party.leader && party.leader !== me ? party.leader : null; }
  function treasureMateRun() {
    const r = treasureStore(), me = myName(), party = G()?.state?.()?.party;
    if (!r || r.own === true || r.who !== me || !(r.state === 0 || r.state === 1) || Date.now() >= (+r.endsAt || 0) || !party) return null;
    const place = treasureInfo(r.map)?.place;
    const mate = place && (party.members || []).find((m) => m[0] !== me && m[3] === place);
    return mate ? { place, mate: mate[0] } : null;
  }
  const treasureUnid = () => { const l = G()?.treasureUnid; return Array.isArray(l) && l.length ? l : TREASURE_UNID; };
  const treasureIsMap = (no) => { const f = G()?.treasureIsMap; try { return typeof f === "function" ? !!f(no) : TREASURE_MAPS.includes(no); } catch { return TREASURE_MAPS.includes(no); } };
  function treasureInfo(stack) {
    const g = G();
    try { if (typeof g.treasureInfo === "function") { const i = g.treasureInfo(stack); if (i && i.place) return i; } } catch {}
    const places = g.treasurePlaces, n = Array.isArray(stack) ? +stack[1] : NaN;
    if (!Array.isArray(places) || !Number.isInteger(n)) return null;
    const place = places[(n % 100) - 1];
    return place ? { place, rarity: Math.max(0, TREASURE_MAPS.indexOf(stack[0])), odd: Math.floor(n / 100) } : null;
  }
  const treasureBag = () => { try { const b = G().store.getState().inventory?.b; return Array.isArray(b) ? b : []; } catch { return []; } };
  const treasureMapName = (id) => G()?.huntMaps?.find((m) => m.id === id)?.name || id;
  const treasureItemName = (no) => { try { return G().item(no)?.name || String(no); } catch { return String(no); } };
  function treasureCounts() {
    const unid = treasureUnid(); let u = 0, m = 0;
    for (const s of treasureBag()) {
      if (!Array.isArray(s) || !s.length) continue;
      if (unid.includes(s[0])) u += Math.max(1, +s[1] || 1);
      else if (treasureIsMap(s[0]) && treasureInfo(s)) m += 1;
    }
    return { unid: u, maps: m };
  }
  async function treasureRejoin(why) {
    const g = G(), r = treasureStore();
    if (!r) throw new Error("找不到進行中的藏寶圖");
    const mapId = g.state().room?.mapId || S.mapId;
    treasureSay(why || "回藏寶圖");
    const err = await timed(g.joinRoom(mapId, { treasure: [], room: r.no }), 30000, "回藏寶圖");
    if (err) {
      if (/已經結束/.test(String(err)) && treasureJob) treasureJob.goneNo = r.no;
      throw new Error(`回不了藏寶圖（${errText(err)}）`);
    }
    if (!(await waitFor(() => treasureInRoom(), 20000))) throw new Error("等太久還沒回到藏寶圖");
    await sleep(1000);
  }
  function treasureEnd(result, ok) {
    const j = treasureJob;
    treasureLast = { result, ok: !!ok, at: Date.now(), done: j ? j.done : 0 };
    if (j && j.backLast) S.lastHuntMap = j.backLast;
    treasureJob = null;
    treasureSay(result, ok ? "good" : "warn");
  }
  async function treasureStart(opts) {
    const g = G();
    if (S.status !== "ingame" || !g || !g.net || typeof g.joinRoom !== "function") return { error: "遊戲還沒準備好" };
    if (g.state().ops?.treasureMapOpen !== 1) return { error: "遊戲目前沒有開放藏寶圖" };
    if (treasureJob) return { error: "已經在自動打藏寶圖了" };
    if (towerJob || towerIn()) return { error: "正在試煉之塔，結束後再開始" };
    if (breathRepeat || inBreath()) return { error: "正在龍息躲避戰，結束後再開始" };
    if (TEAM) return { error: "組隊練功中不能自動打藏寶圖，請先解散組隊" };
    if (S.dead) return { error: "倒下中，復活後再開始" };
    const lv = g.state().character?.level || 0;
    if (lv < TREASURE_LEVEL) return { error: `等級 ${lv}，Lv${TREASURE_LEVEL} 才能開藏寶圖` };
    const identify = opts?.identify !== false, c = treasureCounts();
    if (!c.maps && !(identify && c.unid) && !treasureRunOpen()) return { error: "背包裡沒有可以打的藏寶圖" };
    let back = null; try { back = huntTarget(AUTO && AUTO.supply); } catch {}
    const pick = ["low", "high"].includes(opts?.pick) ? opts.pick : "";
    treasureJob = { identify, pick, ch: g.state().character?.id, startedAt: Date.now(), back, backLast: S.lastHuntMap || null,
      autoMode: (g.state().auto || {}).mode === "locked" ? "locked" : "auto", done: 0, identified: 0, started: 0, errors: 0, bad: new Set(), phase: "準備中", waitUntil: 0, tickAt: Date.now() };
    treasureSay(`開始（未鑑定 ${c.unid} 張、可出發 ${c.maps} 張${identify ? "" : "・不鑑定"}${pick === "low" ? "・最低等先用" : pick === "high" ? "・最高等先用" : ""}）`);
    return { ok: true };
  }
  function treasureStop() {
    if (!treasureJob) return { ok: true };
    treasureEnd(`已停止（完成 ${treasureJob.done} 張）${treasureInRoom() ? "，人還在藏寶圖裡，沒有放棄" : ""}`, false);
    return { ok: true };
  }
  /** 回 true＝這一輪由藏寶圖處理；false＝在藏寶圖裡打怪，交給一般練功。 */
  async function treasureTick() {
    const g = G(), j = treasureJob, now = Date.now();
    if (!j) return false;
    j.tickAt = now;
    if (g.state().character?.id !== j.ch) { treasureEnd("換角色了，停止", false); return true; }
    const inRoom = treasureInRoom();
    if (inRoom) {
      const r = treasureStore();
      j.entered = true;
      if (r && r.state >= 2) {
        if (j.endNo !== r.no) {
          j.endNo = r.no; j.endAt = now;
          if (r.state === 2) j.done += 1;
          j.phase = `這張${TREASURE_RESULT[r.state] || "結束"}`;
          treasureSay(`第 ${j.started} 張${TREASURE_RESULT[r.state] || "結束"}（${r.kills ?? "?"}／${r.goal ?? "?"} 隻）`, r.state === 2 ? "good" : "warn");
        }
        if (now - j.endAt < 1500) return true;
        // 離開：立刻回主城（使用者 2026-12-16），下一輪從主城開下一張；全部打完才回原本的練功圖
        j.endAt = now + 30000;
        const own = (g.towns || []).find((t) => t.nation === S.nation);
        if (own) { const err = await timed(g.joinRoom(own.mapId, { town: true }), 30000, "回主城"); if (err) treasureSay(`回主城沒有成功（${errText(err)}）`, "warn"); else treasureSay("結算完成，回主城"); }
        else if (j.back) await backToHunt(j.back, j.autoMode, "藏寶圖結束");
        return true;
      }
      j.phase = r ? (r.state === 1 ? "打守護首領" : `清怪 ${r.kills ?? 0}／${r.goal ?? "?"}`) : "藏寶圖裡";
      // 一律開著自動戰鬥（玩家剛進來或被打斷時）
      const mode = (g.state().auto || {}).mode;
      if (!S.dead && mode && mode !== "auto") {
        if (!j.autoOffAt) j.autoOffAt = now;
        else if (now - j.autoOffAt > 800) { j.autoOffAt = 0; autoOn(); }
      } else j.autoOffAt = 0;
      return false;
    }
    if (j.waitUntil > now) return true;
    if (sceneBusy()) return true; // 省電時 sceneLoading 一直是 true（2026-12-17 法師接隊長後卡在「準備中」）
    const lead = treasureLeaderOther();
    if (lead) { j.phase = `隊員：等隊長 ${lead} 開藏寶圖`; return false; }
    // 還有沒打完的：先回去
    if (treasureRunOpen()) {
      j.phase = "回藏寶圖";
      await humanPause();
      if (treasureJob !== j || treasureInRoom() || S.dead) return true;
      await treasureRejoin("回去打完這張");
      restoreAuto("auto");
      return true;
    }
    if ((g.state().character?.level || 0) < TREASURE_LEVEL) { treasureEnd(`等級未達 Lv${TREASURE_LEVEL}，停止`, false); return true; }
    if (g.state().ops?.treasureMapOpen !== 1) { treasureEnd("遊戲關閉了藏寶圖，停止", false); return true; }
    const bag = treasureBag(), unid = treasureUnid();
    // 背包滿（2026-12-17 依序使用換到祭司，鑑定 BAG_FULL 三次就停、大家罷工）：先照販售規則賣一次；還是滿就不鑑定，先打已鑑定的
    const identifyFull = async () => {
      if (!j.bagSold) {
        j.bagSold = true;
        let n = 0;
        try { const cfg = AUTO.sell || {}, plan = AUTO.sellRules && AUTO.sellRules.length ? sellPlan(cfg) : { slots: [] }; if (plan.slots.length) n = await sellRun(cfg, plan, "鑑定前"); } catch (e2) { log(`藏寶圖：背包滿了，賣東西沒有成功（${errText(e2)}）`, "warn"); }
        treasureSay(n > 0 ? `背包滿了，先賣掉 ${n} 件再鑑定` : "背包滿了，沒有可以賣的東西", "warn");
        if (n > 0) { await sleep(900); return; }
      }
      j.identify = false; j.bagFull = true;
      treasureSay("背包滿了，未鑑定的藏寶圖先不鑑定，打已鑑定的", "warn");
    };
    // 批量鑑定（遊戲 v1.3.5446 起的「批量鑑定」按鈕，一次最多 100 張）；遊戲不收就改回一張一張鑑定
    if (j.identify && !j.batchOff && g.trackedItems) {
      const need = new Map();
      let total = 0;
      bag.forEach((s, k) => {
        if (!Array.isArray(s) || !unid.includes(s[0]) || j.bad.has(`u${k}:${s[0]}`)) return;
        const n = Math.min(100 - total, s.length === 2 ? s[1] : 1);
        if (n > 0) { need.set(s[0], (need.get(s[0]) || 0) + n); total += n; }
      });
      if (total > 1) {
        j.phase = "批量鑑定中";
        try {
          const r = await timed(g.net.request({ op: "identifyMaps", items: [...need] }), 20000, "批量鑑定藏寶圖");
          const maps = r && r.op === "identified" && Array.isArray(r.maps) ? r.maps : null;
          if (!maps) throw new Error(r && r.error ? errText(r.error) : "遊戲沒有回應結果");
          const got = new Map();
          for (const m of maps) { const n = treasureItemName(m[0]); got.set(n, (got.get(n) || 0) + 1); }
          j.identified += maps.length; j.errors = 0;
          treasureSay(`批量鑑定 ${maps.length} 張 → ${[...got].map(([n, c]) => `${n}${c > 1 ? ` ×${c}` : ""}`).join("、")}`);
          await sleep(900 + Math.floor(Math.random() * 600));
          if (maps.length < total) await identifyFull(); // 只鑑定了一部分＝背包放不下
        } catch (e) {
          if (/BAG_FULL|背包已滿/.test(errText(e))) await identifyFull();
          else { j.batchOff = true; treasureSay(`批量鑑定沒有成功（${errText(e)}），改成一張一張鑑定`, "warn"); }
        }
        return true;
      }
    }
    // 鑑定：一次一張
    if (j.identify) {
      const i = bag.findIndex((s, k) => Array.isArray(s) && unid.includes(s[0]) && !j.bad.has(`u${k}:${s[0]}`));
      if (i >= 0) {
        const no = bag[i][0];
        j.phase = "鑑定中";
        try {
          const r = await timed(g.net.request({ op: "useItem", from: i, expectedBox: no }), 15000, "鑑定藏寶圖");
          const got = r && r.op === "ok" && Array.isArray(r.boxReward) ? r.boxReward : null;
          j.identified += 1; j.errors = 0;
          treasureSay(`鑑定${treasureItemName(no)}${got && got[0] ? ` → ${treasureItemName(got[0])}` : ""}`);
        } catch (e) {
          if (/BAG_FULL|背包已滿/.test(errText(e))) { await identifyFull(); return true; }
          j.bad.add(`u${i}:${no}`); j.errors += 1;
          treasureSay(`鑑定第 ${i + 1} 格沒有成功（${errText(e)}），略過`, "warn");
          if (j.errors >= 3) { treasureEnd("連續失敗 3 次，停止", false); return true; }
        }
        await sleep(900 + Math.floor(Math.random() * 600));
        return true;
      }
    }
    // 出發：照背包順序一張一張打；j.pick＝low／high 時照稀有度挑最低／最高等的那張（同稀有度照背包順序，1.1.20）
    let pick = -1, info = null, best = null;
    const rarOf = (s, inf) => (Number.isInteger(inf.rarity) ? inf.rarity : Math.max(0, TREASURE_MAPS.indexOf(s[0])));
    for (let k = 0; k < bag.length; k++) {
      const s = bag[k];
      if (!Array.isArray(s) || !s.length || !treasureIsMap(s[0]) || j.bad.has(`m${k}:${JSON.stringify(s)}`)) continue;
      const inf = treasureInfo(s);
      if (!inf || !inf.place) continue;
      if (!j.pick) { pick = k; info = inf; break; }
      const r = rarOf(s, inf);
      if (best === null || (j.pick === "low" ? r < best : r > best)) { best = r; pick = k; info = inf; }
    }
    if (pick < 0) {
      treasureEnd(`背包裡的藏寶圖都打完了（完成 ${j.done} 張${j.identified ? `、鑑定 ${j.identified} 張` : ""}）${j.bagFull ? "；背包滿了，還有未鑑定的沒打，請整理背包" : ""}`, true);
      if (j.back && (S.town || S.mapId !== j.back.id) && !PAUSED && !LIFE_ONLY) {
        try { await backToHunt(j.back, j.autoMode, "藏寶圖打完"); } catch (e) { log(`藏寶圖打完後回練功沒有完成：${errText(e)}`, "warn"); }
      }
      return true;
    }
    const stack = bag[pick];
    j.phase = `出發：${treasureMapName(info.place)}`;
    await humanPause();
    if (treasureJob !== j || S.dead || treasureInRoom()) return true;
    const now2 = treasureBag()[pick];
    if (JSON.stringify(now2) !== JSON.stringify(stack)) return true; // 背包動過，下一輪重找
    const err = await timed(g.joinRoom(info.place, { treasure: [pick, ...stack] }), 30000, "出發藏寶圖");
    if (err) {
      j.bad.add(`m${pick}:${JSON.stringify(stack)}`); j.errors += 1;
      treasureSay(`第 ${pick + 1} 格出發不了（${errText(err)}），換下一張`, "warn");
      if (j.errors >= 3) treasureEnd("連續失敗 3 次，停止", false);
      else j.waitUntil = Date.now() + 5000;
      return true;
    }
    if (!(await waitFor(() => treasureInRoom(), 20000))) { j.waitUntil = Date.now() + 10000; treasureSay("等太久還沒進到藏寶圖，稍後再看", "warn"); return true; }
    j.started += 1; j.errors = 0;
    treasureOpened.push({ at: Date.now(), no: stack[0], rarity: TREASURE_MAPS.indexOf(stack[0]), name: treasureItemName(stack[0]), place: info.place });
    if (treasureOpened.length > 30) treasureOpened.splice(0, treasureOpened.length - 30);
    treasureSay(`第 ${j.started} 張出發：${treasureMapName(info.place)}（${treasureItemName(stack[0])}）`);
    await sleep(1000);
    restoreAuto("auto");
    return true;
  }
  function treasureStatus() {
    const g = G(), j = treasureJob, r = treasureStore(), inside = treasureInRoom();
    let counts = { unid: 0, maps: 0 }; try { counts = treasureCounts(); } catch {}
    return {
      open: g?.state?.().ops?.treasureMapOpen === 1, level: g?.state?.().character?.level || 0, inside, counts,
      party: (() => { const pt = g?.state?.().party; return pt && (pt.members || []).length > 1 ? { leader: pt.leader, members: pt.members.map((m) => m[0]) } : null; })(),
      run: r && r.who === myName() ? { place: (() => { try { return treasureInfo(r.map)?.place || null; } catch { return null; } })(), kills: r.kills, goal: r.goal, state: r.state, left: Math.max(0, Math.ceil(((+r.endsAt || 0) - Date.now()) / 1000)), own: !!r.own, open: treasureRunOpen() } : null,
      job: j ? { why: (() => { try { return treasureWhy(); } catch { return ""; } })(), lead: (() => { try { return treasureLeaderOther(); } catch { return null; } })(), phase: inside && r && r.who === myName() && r.state < 2 ? (r.state === 1 ? "打守護首領" : `清怪 ${r.kills ?? 0}／${r.goal ?? "?"}`) : j.phase, done: j.done, identified: j.identified, started: j.started, identify: j.identify, startedAt: j.startedAt } : null,
      ask: (() => { try { return G().state().partyAsk?.from || null; } catch { return null; } })(),
      opened: treasureOpened.slice(), rarityNames: TREASURE_MAPS.map((no) => treasureItemName(no)),
      last: treasureLast,
    };
  }
  Object.defineProperty(window, "__rajaPetTreasure", { value: Object.freeze({
    start: (opts) => treasureStart(opts).catch((e) => ({ error: errText(e) })),
    stop: () => treasureStop(),
    party: (op) => treasureParty(op).catch((e) => ({ error: errText(e) })),
    follow: (name, place) => { if (typeof name !== "string" || typeof place !== "string") return { error: "bad" }; if (treasureInRoom()) return { skip: true }; treasureFollowReq = { name, place, at: Date.now() }; return { ok: true }; },
    status: () => treasureStatus(),
  }) });
  // TREASURE-END

  // BAG-SORT-BEGIN
  // 每隻角色進遊戲後每 10 分鐘整理一次；物品變動不會提早觸發。
  function bagSortMake({ snapshot, request, acquire, release, log, now = () => Date.now() }) {
    const PERIOD = 10 * 60 * 1000;
    let key = null, nextAt = null, running = false, count = 0, generation = 0;
    async function tick() {
      const s = snapshot(), t = now();
      if (!s?.ready || !Array.isArray(s.bag)) {
        if (key !== null) generation++;
        key = null; nextAt = null; return;
      }
      if (key !== s.key) { key = s.key; generation++; nextAt = t + PERIOD; }
      if (running || t < nextAt || !s.safe) return;
      if (!s.bag.some(item => Array.isArray(item) && item.length)) { nextAt = t + PERIOD; return; }
      if (!acquire()) return;
      running = true;
      const owner = generation;
      try {
        await request();
        if (generation === owner) { count++; nextAt = now() + PERIOD; }
      } catch (e) {
        if (generation === owner) { nextAt = now() + PERIOD; log(`背包自動整理沒有完成：${e?.code || e?.message || e}，10 分鐘後再試`, "warn"); }
      } finally { running = false; release(); }
    }
    return { tick, status: () => ({ running, pending: nextAt !== null && now() >= nextAt, nextAt, count }) };
  }
  const bagSort = bagSortMake({
    snapshot: () => {
      const g = G(), st = g?.state?.(), bag = g?.store?.getState?.().inventory?.b;
      return { key: st?.character?.id, bag, ready: S.status === "ingame" && !!st?.character?.id && !!g?.net && !st.sceneLoading,
        safe: !S.dead && !dodgeBusy() && !busy && !warehouseBusy && !mailUiPending && !offlineLifeJob && !harvest && !forge.status().job &&
          !(TRADE && TRADE.id && !tradeDone[TRADE.id]) && !st.trade && !st.tradeOpen && !st.mailboxOpen };
    },
    request: async () => { await timed(G().net.request({ op: "sortBag" }), 20000, "整理物品欄"); await sleep(350); },
    acquire: () => { if (busy) return false; busy = true; return true; }, release: () => { busy = false; }, log,
  });
  Object.defineProperty(window, "__rajaPetBagSort", { value: Object.freeze({ status: () => bagSort.status() }) });
  setInterval(() => { bagSort.tick().catch(() => {}); }, 1000);
  // BAG-SORT-END


  // 主城清單、哪些遊戲函式接得到（設定視窗要用）
  setInterval(() => {
    const g = G();
    if (!g) return;
    const towns = (g.towns || []).map((t) => ({ mapId: t.mapId, name: t.name, nation: t.nation }));
    const auto = { towns, missing: g.missing || [], supplyOk: has(SUPPLY_NEED), fuseOk: has(FUSE_NEED), nation: S.nation };
    auto.supplyState = !AUTO?.supply?.enabled ? "自動補給未開啟" : watching ? "遊戲視窗開著，補給暫停；收起遊戲後會檢查" :
      PAUSED ? "停止練功中" : reviveHolding() ? `頻繁倒下，在主城休息（約 ${Math.ceil((reviveHoldUntil - Date.now()) / 60000)} 分鐘後回去）` : S.dead ? "倒下中，等待復活後補給" : !has(SUPPLY_NEED) ? "遊戲補給介面尚未就緒" :
      Date.now() < nextSupplyAt ? `${supplyError || "補給完成後稍候"}（約 ${Math.ceil((nextSupplyAt - Date.now()) / 1000)} 秒後檢查）` :
      busy ? "正在執行補給、復活或合成" : "每 5 秒檢查藥水，主城內也會補給";
    // 每張圖的怪物（跟遊戲小地圖下方「怪物」選單同一份：同名合併、等級範圍、首領）
    auto.roomTiers = g.roomTiers || null;
    auto.huntMaps = (g.huntMaps || []).map(m => ({ id: m.id, name: m.name, levelMin: m.levelMin, levelMax: m.levelMax, coreLevelMin: m.coreLevelMin, coreLevelMax: m.coreLevelMax, monsters: mobsOf(m),
      ...(m.id === VAULT_MAP ? { vault: true, closed: vaultBlock(m.id) || "" } : {}) })); // 金庫：週五 22:30～週六才開（closed＝不能進的原因）
    auto.mobState = mobState();
    auto.nativeTargets = nativeTargets();
    auto.weeklyBuy = weeklyBuyer.status();
    auto.mailGot = mailGot;
    auto.mailState = !(AUTO && AUTO.mail && AUTO.mail.enabled) ? "" : mailState || (watching ? "遊戲視窗開著，收起後再檢查信箱" : "等待檢查信箱");
    // 目前有幾瓶、各檔可以合幾件（設定視窗顯示，方便決定數字）
    try {
      const inv = g.store && g.invView ? invNow() : null;
      if (inv && has(SUPPLY_NEED)) {
        const ammo = ammoCount(inv);
        const cfg = AUTO?.supply;
        auto.counts = { hp: potionCount(cfg, inv, "hp"), mp: potionCount(cfg, inv, "mp"), hpName: potions.name("hp", cfg?.hpItem), mpName: potions.name("mp", cfg?.mpItem), ammo: ammo ? ammo.n : null, ammoName: ammo ? ammo.name : null };
      }
      if (inv && has(FUSE_NEED)) {
        const tracked = g.tracked(g.state().character && g.state().character.id) || [];
        auto.fusable = [0, 1, 2].map((t) => {
          const skip = fuseSkipOf(inv.bag, tracked, t);
          return fuseCands(inv.bag, t).filter((i) => !skip.has(i)).length;
        });
        auto.fuseSkipped = fuseSkipped(inv);
      }
      if (inv) auto.equipGear = forge.brief();
    } catch {}
    try {
      // 「優先升級指定裝備」的材料夠不夠（設定視窗顯示）
      const fp = AUTO && AUTO.fusePriority;
      if (fp) { const w = forge.locate(fp), it = w && forge.detail(w.bag, w.slot); auto.fusePriority = it ? { bag: it.bag, slot: it.slot, sig: it.sig, name: it.name, rarity: it.rarity, have: it.fuse_ ? it.fuse_.plain : 0, need: it.fuse_ ? it.fuse_.need : 4, rate: it.fuse_ ? it.fuse_.rate : 0 } : null; }
    } catch {}
    // 生活技能（生活技能視窗要用）
    try {
      const ch = charNow();
      if (ch) auto.life = { life: Array.isArray(ch.life) ? ch.life.slice() : [], mk: ch.mk || 0, mkn: ch.mkn || 0, gat: ch.gat || 0, made: lifeMade, state: lifeState, error: lifeError, have: bagCounts(), tools: gatherTools() };
    } catch {}
    // 物品欄、交易進度、自動販售預覽（物品欄視窗要用）
    try { auto.inv = invSummary(); } catch {}
    try {
      if (!catalogSent && S.status === "ingame") catalogSent = postCatalog();
      const p = AUTO && AUTO.sellRules && AUTO.sellRules.length ? sellPlan(AUTO.sell || {}) : null;
      auto.sell = { free: freeSlots(), count: p ? p.slots.length : 0, gold: p ? p.gold : 0, names: p ? p.names.slice(0, 12) : [], precious: p ? p.kept.length : 0, preciousNames: p ? p.kept.slice(0, 12) : [], error: sellError,
        slots: p ? p.slots : [], keptWhy: (p && p.keptWhy) || {}, // 物品欄的「賣」標記直接用實際販售的判斷（1.1.22）
        next: Date.now() < nextSellAt ? nextSellAt : 0 };
    } catch {}
    auto.trade = tradeStatus;
    guildTick();
    try { auto.worldBoss = wbText(); } catch {}
    if (guildInfo) auto.guild = guildInfo;
    // 組隊（組隊練功視窗要用）
    try {
      const party = partyNow();
      const td = teamDest();
      auto.party = party ? { leader: party.leader, members: party.members.map((m) => m[0]), destination: td || party.destination || null, here: inRoom(td || party.destination) } : null;
      auto.teamState = teamState();
      // 隊長帶隊的公開房（主程式轉給隊員）
      auto.teamRoom = TEAM && TEAM.role === "leader" && teamPublic() && leaderPub ? { mapId: leaderPub.mapId, no: leaderPub.no, code: leaderPub.code, rev: leaderPub.rev } : null;
      if (memberFail && (!TEAM || TEAM.role !== "member" || !teamPublic() || !td || inRoom(td) || td.no !== memberFail.no)) memberFail = null;
      auto.teamStuck = memberFail && memberFail.n >= 2 ? memberFail.no : null;
      const rm = roomMetaNow();
      auto.room = rm && !S.town ? { mapId: S.mapId, vis: rm.vis, no: rm.no } : null;
    } catch {}
    // 角色能力（自動配點、小百科「我能不能用」要用）
    try {
      const ch = charNow();
      if (ch && Array.isArray(ch.ab)) {
        const st = g.state();
        auto.char = { classId: ch.classId, level: ch.level, ds: ch.ds || 0, gender: ch.gender, fame: typeof ch.fame === "number" ? ch.fame : undefined,
          nation: S.nation, ab: ch.ab.slice(), point: ch.point || 0, skillLv: Array.isArray(st.tactics?.lv) ? st.tactics.lv.slice() : undefined };
      }
    } catch {}
    if (JSON.stringify(auto) !== JSON.stringify(S.auto)) {
      S.auto = auto;
      schedulePost();
    }
  }, 3000);

  // ---------- 掛機設置（桌寵右鍵「掛機設置」視窗） ----------
  // 完整照遊戲「設置」頁：一般（畫面品質、特效、音效、音樂、打擊震動、自動喝藥、優先藥水、公開裝備）、
  // 掛機自動化（原地自動戰鬥、幫隊友施法、自動修理、撿裝備、停止升級、自動賣裝、自動施放設定）。
  // 讀寫都用遊戲自己的函式（game-patch.js 接出來的），跟在遊戲裡按一樣：遊戲會自己存、在線上就送給伺服器。
  // 主程式用 executeJavaScript 呼叫 window.__rajaPetPrefs。
  const GRAPHICS = ["auto", "performance", "quality"], EFFECTS = ["auto", "high", "mid", "low"];
  const potionAtOk = (v) => Number.isInteger(v) && v >= 0 && v <= 90; // 遊戲 v1.3.5446 起可自訂 0～90（0＝關）
  const ALLY_SUPPORT = ["self", "party", "nearby"];
  const RULE_OFF = 4, RULES = [0, 1, 2, 3, 4]; // 一直用、只打首領、HP 低於一半、身邊 2 隻怪以上、關閉
  // 遊戲 beta-v1.2.2483 起：施放條件多「沒人需要補助才放」(5，只給補助技能)、施法風格 castStyle（0 均衡／1 補助優先／2 戰鬥優先）、
  // 跟隨隊友 follow（名字）＋範圍 followRange（4／6／8 格）＋不追怪 followStay、快捷技能組（localStorage idle:skillsets:<角色編號>，6 組，op applySkillSet）
  const RULE_NO_SUPPORT = 5, CAST_STYLES = [0, 1, 2], FOLLOW_RANGES = [4, 6, 8], SKILLSET_N = 6;
  const newUpkeep = (u) => "castStyle" in u; // 新版遊戲才有的欄位，用來判斷新選項能不能用
  // 魔法分類（codex magicTypes＝遊戲魔法表的 magicType）：
  //   攻擊魔法＝50～59（遊戲「沒人需要補助才放」只給這種）
  //   互相覆蓋（2026-11-23 用法師實測）：21 保護類身上只能有一個（後放的換掉前一個）、33 魔力微增／增幅、32 武器加持／祈禱／高階祈禱（遊戲說明）
  const magicType = (id) => (window.RajaCodex && window.RajaCodex.magicTypes && window.RajaCodex.magicTypes[id]) ?? null;
  const isAttackMagic = (id) => { const t = magicType(id); return t !== null && Math.trunc(t / 10) === 5; };
  const CONFLICT = { 21: "保護", 32: "物理加攻", 33: "魔法增幅" };
  // 消除魔力(24)、絕對障壁(157) 也佔「保護」那一格（遊戲角色狀態 prm 只有一格），但多半是臨時用：只提醒，不自動關
  const SOFT_PROTECT = new Set([24, 157]);
  const conflictGroup = (id) => { if (SOFT_PROTECT.has(id)) return 21; const t = magicType(id); return t in CONFLICT ? t : 0; };
  // 補血類魔法的施放條件（祭司 2026-11-29）：6 我方低於 80%、7 有人受傷就放、8 有魔力就放；遊戲要有 healRules 功能
  const HEAL_RULES = [6, 7, 8], HEAL_FALLBACK = new Set([1, 6, 151, 156, 179]);
  const isHeal = (id) => { const g = G(); return g && g.skillHeal ? !!g.skillHeal(id) : HEAL_FALLBACK.has(id); };
  const isSupport = (id) => { const g = G(); if (g && g.skillSupport) return !!g.skillSupport(id); const t = magicType(id); return isHeal(id) || id === 164 || conflictGroup(id) !== 0; };
  const healRulesOn = () => { try { return !!G().feature("healRules"); } catch { return false; } };
  /** 戰技的武器條件：{ mask 可用武器, weapon 說明, badWeapon 目前武器不能用 }；不是戰技或讀不到就是空的。 */
  function combatInfo(id) {
    try {
      const g = G(), def = id >= COMBAT_FIRST && g.combatDef ? g.combatDef(id) : null;
      if (!def) return {};
      const out = { mask: def.weaponMask, weapon: String(def.weapon || "") };
      if (g.weaponKindOf && g.weaponKinds) {
        const inv = invNow(), no = inv && inv.equip && inv.equip[0] && inv.equip[0][0];
        if (inv) out.badWeapon = !(def.weaponMask & (1 << (g.weaponKindOf(no ? (g.item(no) || {}).skillAbility || 0 : 0) ?? g.weaponKinds.grapple)));
      }
      return out;
    } catch { return {}; }
  }
  /** 兩格輔助會不會放到同一個人：都指定了不同隊友（或一個只放自己、一個指定隊友）就不會。範圍技（奇蹟之盾、高階祈禱術）一律算會。 */
  const AREA_SUPPORT = new Set([158, 166]);
  function sameTarget(u, quick, a, b) {
    const g = G(), selfOnly = u.allySupport === "self" || (u.allySupport === undefined && u.allyCast === false);
    if (selfOnly || AREA_SUPPORT.has(quick[a]) || AREA_SUPPORT.has(quick[b])) return true;
    const who = (slot) => (g.skillAlly(quick[slot]) ? u.allyTargets?.[slot] || "*" : "");
    const x = who(a), y = who(b);
    return x === "*" || y === "*" || x === y;
  }
  const COMBAT_FIRST = 215; // 戰技編號從 215 起，combatSkills.levels[i] 是第 215+i 號的等級
  /** 快捷欄裡同一類（互相覆蓋）都開了自動施放的：只留 keepSlot（沒給就留最前面那格），其他關掉。回傳關掉的技能名。 */
  function fixConflicts(keepSlot) {
    const g = G();
    if (!g.feature || !g.feature("quickAutoOff")) return [];
    const u = g.upkeepGet(), quick = g.state().combatSkills?.quick ?? [], rules = [...u.rules], off = [];
    const kept = {};
    const groupOf = (id) => (SOFT_PROTECT.has(id) ? 0 : conflictGroup(id));
    if (keepSlot !== undefined) { const k = groupOf(quick[keepSlot]); if (k && rules[keepSlot] !== RULE_OFF) kept[k] = [keepSlot]; }
    quick.forEach((id, slot) => {
      const k = id && groupOf(id);
      if (!k || slot === keepSlot || (rules[slot] ?? RULE_OFF) === RULE_OFF) return;
      const list = kept[k] || (kept[k] = []);
      const hit = list.find((x) => sameTarget(u, quick, x, slot));
      if (hit === undefined) { list.push(slot); return; }
      rules[slot] = RULE_OFF;
      off.push(`${g.skillName(id)}（跟${g.skillName(quick[hit])}同屬${CONFLICT[k]}，會互相蓋掉）`);
    });
    if (off.length) setUpkeep({ rules });
    return off;
  }

  // 連技資料由遊戲原生規則判定；改版時缺少接點就停用，避免猜測規則。
  const COMBO_KEYS = ["comboSet","comboWho","comboDecode","comboMainReason","comboSubReason","comboCompatible","comboAll","comboDescribe"];
  const comboAvailable = () => { const g=G(); return !!g?.feature?.("freeCombo") && COMBO_KEYS.every(k=>typeof g[k]==="function"); };
  const comboPairs = () => G().comboDecode(G().state().freeCombo).pairs.map(p=>[...p]);
  function comboSnapshot() {
    if(!comboAvailable()) return {available:false};
    const g=G(),st=g.state(),c=st.character;
    if(!c)return {available:false};
    const weaponNo=invNow()?.equip?.[0]?.[0],who=g.comboWho(c,st.magic||[],st.combatSkills,weaponNo?(g.item(weaponNo)?.skillAbility||0):0,weaponNo);
    const reason=r=>r?(g.comboReasonText?.[r]||r):"";
    const skills=g.comboAll().map(m=>{const desc=g.comboDescribe(m.id);return {id:m.id,name:g.skillName(m.id)||desc?.label||String(m.id),
      mainReason:reason(g.comboMainReason(m.id,who)),subReason:reason(g.comboSubReason(m.id,who)),description:desc?.lines||[]};});
    return {available:true,slots:Math.max(1,Math.min(5,1+Math.trunc(c.ds||0))),pairs:comboPairs(),skills,
      compatible:skills.filter(m=>!m.mainReason).map(m=>[m.id,skills.filter(s=>!s.subReason&&s.id!==m.id&&g.comboCompatible(m.id,s.id)).map(s=>s.id)])};
  }
  function validateCombos(pairs, dormant=false) {
    const s=comboSnapshot();
    if(!s.available)return "遊戲連技介面尚未就緒，請重新開啟遊戲視窗";
    if(!Array.isArray(pairs)||pairs.length>5||pairs.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)||p.some(n=>n<=0)))return "連技格式不正確";
    if(new Set(pairs.map(p=>p[0])).size!==pairs.length)return "每個主招只能設定一次";
    if(pairs.length>s.slots&&!G().feature("dualRedo"))return "目前可用的連技格數不足";
    for(const [i,[main,sub]] of pairs.entries()) {
      if(dormant&&i>=s.slots)continue; // 退轉後保留遊戲原有的休眠設定。
      const mainReason=s.skills.find(m=>m.id===main)?.mainReason,subReason=s.skills.find(m=>m.id===sub)?.subReason;
      if(mainReason||subReason)return "第 "+(i+1)+" 組"+(mainReason?"主招："+mainReason:"副招："+subReason);
      if(!s.compatible.find(p=>p[0]===main)?.[1].includes(sub))return "第 "+(i+1)+" 組不適用目前角色、武器或尚未學會";
    }
    return "";
  }
  let comboSaving=false;
  async function comboSave(value) {
    if(comboSaving)return {error:"連技儲存中，請稍候"};
    if(S.status!=="ingame")return {error:"請連上遊戲後設定連技"};
    if(!comboAvailable())return {error:"遊戲連技介面尚未就緒"};
    if(JSON.stringify(value?.expected)!==JSON.stringify(comboPairs()))return {error:"連技已在遊戲中變更，請重新讀取後再設定"};
    const error=validateCombos(value?.pairs,true);if(error)return {error};
    // 只容許原樣保留休眠格，不能利用休眠格加入未解鎖的設定。
    const current=comboPairs(),slots=comboSnapshot().slots;
    if(JSON.stringify(value.pairs.slice(slots))!==JSON.stringify(current.slice(slots)))return {error:"尚未解鎖的連技只能保留原設定"};
    comboSaving=true;
    try { const error=await timed(G().comboSet(value.pairs.map(p=>[...p])),20000,"儲存連技");return error?{error:String(error)}:{}; }
    catch(e){return {error:errText(e)};} finally{comboSaving=false;}
  }

  const skillSetKey = () => `idle:skillsets:${G().state().character?.id}`;
  function readSkillSets() {
    const out = Array(SKILLSET_N).fill(null);
    try {
      const saved = JSON.parse(localStorage.getItem(skillSetKey()) || "[]");
      for (let i = 0; i < SKILLSET_N; i++) {
        const r = saved?.[i];
        if (r && typeof r.name === "string" && [r.quick, r.rules, r.allyTargets].every((a) => Array.isArray(a) && a.length === 12)) out[i] = r;
      }
    } catch {}
    return out;
  }
  async function skillSetApply(index) {
    const g = G(), set = readSkillSets()[index];
    if (!set) return { error: "這一組是空的" };
    if (S.status !== "ingame") return { error: "還沒連上遊戲" };
    if(set.combos!==undefined) {
      if(!g.feature("skillSetCombos")||typeof g.comboApplySet!=="function")return {error:"目前遊戲無法套用技能組連技"};
      const error=validateCombos(set.combos,true);if(error)return {error};
      const result=await timed(g.comboApplySet(set),20000,"套用技能組");
      return result?{error:String(result)}:{};
    }
    const id = g.state().character?.id;
    const r = await timed(g.net.request({ op: "applySkillSet", quick: set.quick, rules: healRulesOn() ? set.rules : set.rules.map((r) => (HEAL_RULES.includes(r) ? 0 : r)), allyTargets: set.allyTargets }), 20000, "套用技能組");
    if (r && r.error) return { error: errText(r.error) };
    if (g.state().character?.id === id) setUpkeep({ rules: set.rules, allyTargets: set.allyTargets }); // 跟遊戲一樣：伺服器換好快捷欄後，施放條件也跟著換
    return {};
  }
  function skillSetSave(index, name) {
    const g = G(), sets = readSkillSets(), u = g.upkeepGet(), quick = g.state().combatSkills?.quick;
    if (!quick) return { error: "還沒讀到快捷欄" };
    sets[index] = { name: String(name || `技能組 ${index + 1}`).slice(0, 24),
      quick: Array.from({ length: 12 }, (_, i) => quick[i] ?? 0), rules: Array.from({ length: 12 }, (_, i) => u.rules[i] ?? RULE_OFF),
      allyTargets: Array.from({ length: 12 }, (_, i) => u.allyTargets[i] ?? "") };
    if(comboAvailable())sets[index].combos=comboPairs();
    localStorage.setItem(skillSetKey(), JSON.stringify(sets));
    return {};
  }
  const vol = (v) => Math.max(0, Math.min(100, Math.round(Number(v) / 5) * 5 || 0));
  function prefsSnapshot() {
    const g = G();
    if (!g) return { ready: false };
    const out = { ready: true, connected: S.status === "ingame", missing: [] };
    const get = (name, fn) => { try { out[name] = fn(); } catch { out.missing.push(name); } };
    get("graphics", () => g.graphicsStore.getState().choice);
    get("effects", () => g.effectsStore.getState().choice);
    get("sound", () => ({ on: !!g.sound.enabled, volume: g.sound.volume }));
    get("music", () => ({ on: !!g.music.musicEnabled, volume: g.music.musicVolume }));
    get("shake", () => !!g.shakeGet());
    get("potionAt", () => g.potionAtGet());
    if (g.mpPotionAtGet && g.mpPotionAtSet) get("mpPotionAt", () => g.mpPotionAtGet());
    get("potionPriority", () => { const p = g.potionPriority.getState(); return { hp: p.hpItem, mp: p.mpItem }; });
    get("potionChoices", () => ({
      hp: g.potionChoices.hp.map((t) => ({ itemNo: t.itemNo, name: t.name, heal: t.healHp })),
      mp: g.potionChoices.mp.map((t) => ({ itemNo: t.itemNo, name: t.name, heal: t.healMp })),
    }));
    get("nativeTargets",()=>({...nativeTargets(),maps:(g.huntMaps||[]).map(m=>({id:m.id,name:m.name,monsters:mobsOf(m)}))}));
    get("upkeep", () => {
      const u = g.upkeepGet(), lf = u.lootFilter || null;
      // 遊戲 beta-v1.2.2264 起「自動幫隊友施法」開關改成「支援對象」三選一（allySupport：self／party／nearby）；舊版只有 allyCast
      const allySupport = ALLY_SUPPORT.includes(u.allySupport) ? u.allySupport : u.allyCast === false ? "self" : "party";
      return { hold: u.hold, allySupport, allySupportNew: "allySupport" in u,
        // 遊戲 beta-v1.2.2989 拿掉掛機自動修理（op repair → repairGear 用材料／金幣修單件），沒有就不顯示開關
        repair: "repair" in u ? u.repair : null, pickupMin: u.lootFilter?.pickupMin ?? 0, expLock: u.expLock,
        sell: u.sell, sellRarity: u.sellRarity, rules: u.rules, allyTargets: u.allyTargets,
        newOptions: newUpkeep(u), castStyle: u.castStyle ?? 0, follow: u.follow || "", followRange: u.followRange ?? 6, followStay: !!u.followStay,
        // 遊戲 v1.3.42xx 起的掛機設置（使用者 2026-12-06 要補齊）：沒有這個欄位的舊版遊戲回 null，視窗就藏起那一列
        autoBasic: "autoBasic" in u ? !!u.autoBasic : null, spellMelee: "spellMelee" in u ? !!u.spellMelee : null,
        bossPriority: "bossPriority" in u ? !!u.bossPriority : null, caster: ["mage", "priest"].includes(g.state().character?.classId),
        pickupMask: pickupMaskOf(u), potionCap: lf && "potionCap" in lf || "sellExtra" in u ? (Number.isInteger(lf?.potionCap) ? lf.potionCap : 200) : null,
        keepBossRelics: lf && "keepBossRelics" in lf ? lf.keepBossRelics !== false : null,
        sellExtra: "sellExtra" in u ? u.sellExtra | 0 : null, sellTrinkets: "sellTrinkets" in u ? !!u.sellTrinkets : null,
        // v1.3.5446 起：lootNew＝拾取有「滿值」、賣出把珍品拆成 ★／滿值／獨特；gearMode null＝遊戲沒開內建分解
        lootNew: gearModeUpkeep(u), skipArrows: gearModeUpkeep(u) ? !!lf?.skipArrows : null, gearMode: gearModeOn() ? u.gearMode | 0 : null };
    });
    get("noPickup", () => noPickupInfo());
    get("combos", () => comboSnapshot());
    get("skillSets", () => readSkillSets().map((s) => s && { name: s.name, skills: s.quick.filter(Boolean).map((id) => g.skillName(id)) }));
    get("healRules", () => healRulesOn());
    get("quickAutoOff", () => !!g.feature("quickAutoOff"));
    const icon = (id) => { try { return g.skillIcon(id) ? new URL(g.skillIcon(id), location.origin).href : null; } catch { return null; } };
    get("quick", () => (g.state().combatSkills?.quick ?? []).flatMap((id, slot) => (id ? [{
      slot, id, name: g.skillName(id), icon: icon(id), ally: !!g.skillAlly(id), attack: isAttackMagic(id), group: CONFLICT[conflictGroup(id)] || "", groupId: conflictGroup(id),
      soft: SOFT_PROTECT.has(id), heal: isHeal(id), support: isSupport(id), ...combatInfo(id),
    }] : [])));
    get("quickAll", () => Array.from({ length: 12 }, (_, i) => g.state().combatSkills?.quick?.[i] ?? 0));
    // 學會的魔法（state.magic）和戰技（combatSkills.levels 大於 0 的）：快捷格選技能用
    get("learned", () => {
      const st = g.state();
      const magic = (st.magic || []).map((id) => ({ id, kind: "魔法", t: magicType(id) }));
      const combat = (st.combatSkills?.levels || []).flatMap((lv, i) => (lv > 0 ? [{ id: COMBAT_FIRST + i, kind: "戰技", lv }] : []));
      const label = (t) => t === null ? "" : t === 11 ? "治療" : t === 21 ? "保護" : t === 22 || t === 23 ? "結界" : t >= 31 && t <= 36 ? "增益" : t >= 41 && t <= 45 ? "詛咒" : t === 9 || Math.trunc(t / 10) === 5 ? "攻擊" : "其他";
      return [...magic, ...combat].map((s) => ({ id: s.id, kind: s.kind, type: s.kind === "戰技" ? "戰技" : label(s.t), name: g.skillName(s.id) || `#${s.id}`, icon: icon(s.id), ally: !!g.skillAlly(s.id), groupId: conflictGroup(s.id), ...combatInfo(s.id) }));
    });
    // 互衝的自動施放：打開掛機設置時看到就關掉（使用者 2026-11-23）
    get("conflictsFixed", () => fixConflicts());
    get("support", () => supportSnapshot());
    get("party", () => { const st = g.state(); const me = st.character?.name; return (st.party?.members ?? []).map((m) => m[0]).filter((n) => n !== me); });
    return out;
  }
  // 跨桌寵只讀摘要：不呼叫 fixConflicts、不改規則、不送封包。
  function supportSnapshot() {
    try {
      const g=G(), st=g.state(), u=g.upkeepGet(), off=!!g.feature("quickAutoOff");
      const name=st.character?.name||S.character?.name||"";
      const allySupport=ALLY_SUPPORT.includes(u.allySupport)?u.allySupport:u.allyCast===false?"self":"party";
      const skills=(st.combatSkills?.quick||[]).flatMap((id,slot)=>{
        const t=magicType(id);
        if(!id||!(t===11||t===21||t===22||t===23||(t>=31&&t<=36)))return [];
        return [{id,slot,name:g.skillName(id)||String(id),groupId:conflictGroup(id),ally:!!g.skillAlly(id),target:u.allyTargets?.[slot]||"",rule:u.rules?.[slot]??RULE_OFF,enabled:!off||(u.rules?.[slot]??RULE_OFF)!==RULE_OFF}];
      });
      return {ready:true,connected:S.status==="ingame",name,allySupport,skills,
        party:(st.party?.members||[]).map(m=>m[0]).filter(n=>n!==name),roomCode:st.roomMeta?.code||"",line:g.lines?.view?.self??null,at:Date.now()};
    } catch { return {ready:false,connected:false,skills:[],at:Date.now()}; }
  }
  // 撿裝備（新版遊戲是多選）：lootFilter.pickupMask 位元 普通1 稀有2 高級4 傳說8 史詩16 ★32 首領飾品64 獨特128 滿值256（v1.3.5446 起）；
  // 舊存檔只有 pickupMin 時照遊戲 _g 換算。舊版遊戲（只有三選一）回 null。
  const PICK_ALL = 159;
  function pickupMaskOf(u) {
    const lf = u.lootFilter || {};
    if (Number.isInteger(lf.pickupMask) && lf.pickupMask >= 0 && lf.pickupMask <= 511) return lf.pickupMask;
    if (!("sellExtra" in u) && !("pickupMask" in lf)) return null;
    const m = [PICK_ALL, 30 | 128 | 32, 28 | 128, 24 | 128 | 32, 32], n = lf.pickupMin ?? 0;
    return (m[n] ?? PICK_ALL) | (lf.keepBossRelics !== false && n >= 1 && n <= 3 ? 64 : 0);
  }
  // 遊戲 v1.3.5446 起的掛機設置欄位（gearMode、拾取「滿值」、賣出 ★／滿值／獨特分開、不撿箭矢）
  const gearModeUpkeep = (u) => !!u && "gearMode" in u;
  const gearModeOn = () => { try { return gearModeUpkeep(G().upkeepGet()) && !!G().feature("autoDismantle"); } catch { return false; } };
  /** 標記「不撿」的道具號；舊版遊戲沒有＝null */
  const noPickupList = () => { try { const l = G().store.getState().noPickup; return Array.isArray(l) ? l : null; } catch { return null; } };
  /** 不撿的道具：已標記的、背包裡可以標記的（裝備；回復藥水要遊戲有開這個功能） */
  function noPickupInfo() {
    const list = noPickupList();
    if (!list) return null;
    const g = G(), name = (no) => (g.item(no) || {}).name || `#${no}`, out = new Map();
    const potion = (() => { try { return !!g.feature("noPickupPotion"); } catch { return false; } })();
    for (const s of rawBag()) {
      if (!s || !s.length || list.includes(s[0]) || out.has(s[0])) continue;
      const def = g.item(s[0]);
      if (!def) continue;
      const gear = !!PART_OF[def.wearAble] && !isUnique(s);
      if (gear || (potion && (def.healHp > 0 || def.healMp > 0))) out.set(s[0], { no: s[0], name: name(s[0]), kind: gear ? "裝備" : "藥水" });
    }
    return { list: list.map((no) => ({ no, name: name(no) })), choices: [...out.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "zh-Hant")) };
  }
  function setUpkeep(patch) {
    const g = G();
    g.upkeepSet({ ...g.upkeepGet(), ...patch });
  }
  function prefsSet(key, v) {
    const g = G();
    switch (key) {
      case "combos": return comboSave(v).then(r=>({...prefsSnapshot(),...r}));
      case "targetMonsters": {const r=writeUserNativeTargets(v?.mapId,v?.monsters);if(r.error)return {...prefsSnapshot(),error:r.error};break;}
      case "graphics": if (GRAPHICS.includes(v)) g.graphicsStore.getState().setChoice(v); break;
      case "effects": if (EFFECTS.includes(v)) g.effectsStore.getState().setChoice(v); break;
      case "soundOn": g.sound.setEnabled(!!v); break;
      case "soundVolume": g.sound.setVolume(vol(v)); break;
      case "musicOn": g.music.setMusicEnabled(!!v); break;
      case "musicVolume": g.music.setMusicVolume(vol(v)); break;
      case "shake": g.shakeSet(!!v); break;
      case "potionAt": if (potionAtOk(v)) g.potionAtSet(v); break;
      case "mpPotionAt": if (potionAtOk(v)) g.mpPotionAtSet?.(v); break;
      case "hpItem": case "mpItem": {
        const kind = key === "hpItem" ? "hp" : "mp", n = Number(v);
        if (n === 0 || g.potionChoices[kind].some((t) => t.itemNo === n)) g.potionPrioritySet(kind, n);
        break;
      }
      case "hold": case "repair": case "expLock": case "sell": setUpkeep({ [key]: !!v }); break;
      case "allySupport": {
        if (!ALLY_SUPPORT.includes(v)) break;
        if ("allySupport" in g.upkeepGet()) setUpkeep({ allySupport: v });
        else setUpkeep({ allyCast: v !== "self" }); // 舊版遊戲：只有開／關
        break;
      }
      case "pickupMin": if ([0, 1, 2].includes(v)) setUpkeep({ lootFilter: { ...g.upkeepGet().lootFilter, pickupMin: v } }); break;
      // 新版掛機設置（遊戲有這個欄位才改，舊版遊戲不亂加）
      case "autoBasic": case "spellMelee": case "bossPriority": case "sellTrinkets": if (key in g.upkeepGet()) setUpkeep({ [key]: !!v }); break;
      case "sellExtra": if (Number.isInteger(v) && v >= 0 && v <= (gearModeUpkeep(g.upkeepGet()) ? 63 : 7) && "sellExtra" in g.upkeepGet()) setUpkeep({ sellExtra: v }); break;
      case "pickupMask": if (Number.isInteger(v) && v >= 0 && v <= (gearModeUpkeep(g.upkeepGet()) ? 511 : 255)) setUpkeep({ lootFilter: { ...g.upkeepGet().lootFilter, pickupMask: v } }); break;
      // 不撿箭矢；背包快滿時賣店（0）或分解（1，遊戲內建，每日有件數上限，同帳號共用）
      case "skipArrows": if (gearModeUpkeep(g.upkeepGet())) { const lf = { ...g.upkeepGet().lootFilter }; if (v) lf.skipArrows = true; else delete lf.skipArrows; setUpkeep({ lootFilter: lf }); } break;
      case "gearMode": if ((v === 0 || v === 1) && gearModeOn()) setUpkeep({ gearMode: v }); break;
      // 不撿的道具：跟遊戲道具卡「不撿／取消不撿」按鈕送一樣的，存在伺服器
      case "noPickup": {
        if (!v || !Number.isInteger(v.no) || v.no <= 0 || typeof v.on !== "boolean" || !noPickupList()) break;
        return timed(g.net.request({ op: "setNoPickup", itemNo: v.no, on: v.on }), 20000, "設定不撿的道具")
          .then(async (r) => {
            if (r && r.error) return { ...prefsSnapshot(), error: errText(r.error) };
            await waitFor(() => (noPickupList() || []).includes(v.no) === v.on, 3000);
            return prefsSnapshot();
          }, (err) => ({ ...prefsSnapshot(), error: errText(err) }));
      }
      case "potionCap": if (Number.isInteger(v) && v >= 0 && v <= 9999) setUpkeep({ lootFilter: { ...g.upkeepGet().lootFilter, potionCap: v } }); break;
      case "keepBossRelics": setUpkeep({ lootFilter: { ...g.upkeepGet().lootFilter, keepBossRelics: !!v } }); break;
      // 普通1 稀有2 高級4，新版另有「含一般飾品」8、「含披風、翅膀」16
      case "sellRarity": if (Number.isInteger(v) && v >= 0 && v <= ("sellExtra" in g.upkeepGet() ? 31 : 7)) setUpkeep({ sellRarity: v }); break;
      case "rule": {
        // 「沒人需要補助才放」只給攻擊魔法（跟遊戲一樣）
        const quickId = g.state().combatSkills?.quick?.[v?.slot];
        const okRule = RULES.includes(v?.rule) || (v?.rule === RULE_NO_SUPPORT && newUpkeep(g.upkeepGet()) && isAttackMagic(quickId))
          || (HEAL_RULES.includes(v?.rule) && healRulesOn() && isHeal(quickId));
        if (!v || !Number.isInteger(v.slot) || v.slot < 0 || v.slot > 11 || !okRule) break;
        const rules = [...g.upkeepGet().rules];
        rules[v.slot] = v.rule;
        setUpkeep({ rules });
        // 開了自動施放：同一類（會互相蓋掉）的其他格自動關掉
        const off = v.rule !== RULE_OFF ? fixConflicts(v.slot) : [];
        if (off.length) return { ...prefsSnapshot(), turnedOff: off };
        break;
      }
      case "quickSlot": {
        // 把技能放進快捷第 slot 格（0＝清空）：跟遊戲快捷欄拖技能一樣送 setQuickSkill；換了技能、遊戲有「自動關閉」時新技能先只手動施放
        if (!v || !Number.isInteger(v.slot) || v.slot < 0 || v.slot > 11 || !Number.isInteger(v.skill) || v.skill < 0 || v.skill > 250) break;
        const st = g.state();
        const learned = v.skill === 0 || (st.magic || []).includes(v.skill) || ((st.combatSkills?.levels || [])[v.skill - COMBAT_FIRST] > 0);
        if (!learned) return { ...prefsSnapshot(), error: "還沒學會這個技能" };
        const changed = (st.combatSkills?.quick?.[v.slot] ?? 0) !== v.skill;
        const rule = changed && g.feature && g.feature("quickAutoOff") ? RULE_OFF : undefined;
        return timed(g.net.request({ op: "setQuickSkill", slot: v.slot, skill: v.skill, ...(rule === undefined ? {} : { rule }) }), 20000, "設定快捷格")
          .then(async (r) => {
            if (r && r.error) return { ...prefsSnapshot(), error: errText(r.error) };
            if (rule !== undefined) { const rules = [...g.upkeepGet().rules]; rules[v.slot] = rule; setUpkeep({ rules }); }
            await waitFor(() => (g.state().combatSkills?.quick?.[v.slot] ?? 0) === v.skill, 3000);
            return prefsSnapshot();
          }, (e) => ({ ...prefsSnapshot(), error: errText(e) }));
      }
      case "allRulesOff": setUpkeep({ rules: Array(12).fill(RULE_OFF) }); break;
      case "castStyle": if (CAST_STYLES.includes(v) && newUpkeep(g.upkeepGet())) setUpkeep({ castStyle: v }); break;
      case "followRange": if (FOLLOW_RANGES.includes(v) && newUpkeep(g.upkeepGet())) setUpkeep({ followRange: v }); break;
      case "followStay": if (newUpkeep(g.upkeepGet())) setUpkeep({ followStay: !!v }); break;
      case "follow": {
        // 遊戲：原地掛機（hold）開著時不能跟隨；只能選隊伍裡的人
        if (typeof v !== "string" || v.length > 24 || !newUpkeep(g.upkeepGet())) break;
        const party = (g.state().party?.members ?? []).map((m) => m[0]);
        if (v && !party.includes(v)) break;
        setUpkeep(v ? { follow: v, hold: false } : { follow: "" });
        break;
      }
      case "skillSetSave": if (v && Number.isInteger(v.index) && v.index >= 0 && v.index < SKILLSET_N) { const r = skillSetSave(v.index, v.name); if (r.error) return { ...prefsSnapshot(), error: r.error }; } break;
      case "skillSetDelete": if (Number.isInteger(v) && v >= 0 && v < SKILLSET_N) { const sets = readSkillSets(); sets[v] = null; localStorage.setItem(skillSetKey(), JSON.stringify(sets)); } break;
      case "skillSetApply":
        if (!Number.isInteger(v) || v < 0 || v >= SKILLSET_N) break;
        return skillSetApply(v).then((r) => ({ ...prefsSnapshot(), ...(r.error ? { error: r.error } : {}) }));
      case "allyTarget": {
        if (!v || !Number.isInteger(v.slot) || v.slot < 0 || v.slot > 11 || typeof v.name !== "string" || v.name.length > 24) break;
        const allyTargets = [...g.upkeepGet().allyTargets];
        allyTargets[v.slot] = v.name;
        setUpkeep({ allyTargets });
        break;
      }
    }
    return prefsSnapshot();
  }
  // 公開裝備存在伺服器（不在網頁裡），要連線才讀得到
  async function shareEquipment(on) {
    const g = G();
    if (!g || S.status !== "ingame" || !g.net.supports || !g.net.supports("equipmentPrivacy")) return { available: false };
    const r = await g.net.request({ op: "profile", birthdayText: true, ...(typeof on === "boolean" ? { shareEquipment: on } : {}) });
    if (r?.op !== "profile") return { available: true, error: true };
    return { available: true, on: r.profile.shareEquipment !== false };
  }
  // 換成同帳號的另一個角色（桌寵管理點名稱選角色）：在遊戲裡就先用遊戲自己的「換角色」回選角畫面，
  // 再按那個角色的「用 X 開始遊戲」（跟玩家自己按一樣）。選角畫面停太久會被踢回排隊，所以最多等 20 秒。
  let pickBusy = false;
  async function pickCharacter(id) {
    const g = G();
    if (!g || typeof g.state !== "function") return { error: "遊戲還沒載入" };
    const list = g.state().account?.characters || [];
    const c = list.find((x) => x && x.id === id);
    if (!c) return { error: "這個帳號沒有這個角色（可能被刪掉了）" };
    if (g.state().character?.id === id) return { ok: true, already: true };
    if (pickBusy) return { error: "正在換角色，請稍等" };
    pickBusy = true;
    try {
      if (g.state().character) {
        if (typeof g.logoutCharacter !== "function") return { error: "遊戲的換角色功能沒接上，請手動換" };
        log(`換角色：先回選角畫面，改用「${c.name}」`);
        await timed(g.logoutCharacter(), 20000, "回選角畫面");
      }
      const label = `用 ${c.name} 開始遊戲`;
      const btn = await (async () => {
        for (let i = 0; i < 40; i++) {
          const b = [...document.querySelectorAll("button[aria-label]")].find((x) => x.getAttribute("aria-label") === label && !x.disabled);
          if (b) return b;
          await sleep(500);
        }
        return null;
      })();
      if (!btn) return { error: "沒看到選角畫面，請打開遊戲視窗自己選" };
      btn.click();
      if (!(await waitFor(() => G().state().character?.id === id, 20000))) return { error: "按了開始但還沒進到遊戲，請打開遊戲視窗看看" };
      log(`換角色：已用「${c.name}」進入遊戲`);
      return { ok: true };
    } catch (e) {
      return { error: errText(e) };
    } finally { pickBusy = false; schedulePost(); }
  }
  Object.defineProperty(window, "__rajaPetPickChar", { value: pickCharacter });

  Object.defineProperty(window, "__rajaPetPrefs", {
    value: Object.freeze({ get: prefsSnapshot, set: prefsSet, share: shareEquipment, support: supportSnapshot }),
  });

  // 地面預警使用遊戲座標及伺服器毫秒時間；不依賴畫面或截圖。
  function createDodgeGeometry() {
    const margin = 0.4;
    function covers(h, p, pad = margin) {
      const dx = p[0] - h[2], dy = p[1] - h[3], r = Math.hypot(dx, dy), a = h[4], b = h[5];
      switch (h[1]) {
        case 0: case 4: case 5: return r <= Math.max(0, a + pad);
        case 1: return r >= Math.max(0, a - pad) && r <= b + pad;
        case 2: {
          const angle = Math.atan2(dy, dx) - b * Math.PI / 180;
          return r <= a + pad && (r <= pad || Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) <= Math.PI / 3 + Math.asin(Math.min(1, pad / r)));
        }
        case 3: {
          const vx = a - h[2], vy = b - h[3], len = vx * vx + vy * vy;
          const t = len ? Math.max(0, Math.min(1, (dx * vx + dy * vy) / len)) : 0;
          return Math.hypot(dx - t * vx, dy - t * vy) <= 1.7 + pad;
        }
        default: return false;
      }
    }
    const valid = (h, now) => Array.isArray(h) && h.length >= 8 && h.slice(1, 8).every(Number.isFinite) && h[1] >= 0 && h[1] <= 5 && h[7] > now && h[7] - now < 60000;
    // 這一格同一時段最多會被幾招打到（預警的 start～end 有交集才算同時）。
    // 池（4）會一直扣血，算 2；有金色安全圈（5）時站在圈外也算 2（一定要進圈）。
    const BIG = 2;
    function hits(hs, p) {
      const on = hs.filter(h => h[1] !== 5 && covers(h, p));
      let n = on.some(h => h[1] === 4) ? BIG : 0;
      for (const h of on) {
        let c = 0;
        for (const k of on) if (k[6] <= h[6] && k[7] > h[6]) c++;
        if (c > n) n = c;
      }
      const golds = hs.filter(h => h[1] === 5);
      if (golds.length && !golds.some(h => covers(h, p, -margin))) n = Math.max(n, BIG);
      return n;
    }
    // allow＝可以接受同時被幾招打到：世界王打固定百分比生命，只被一招打到不會死（使用者 2026-12-06），allow=1；一般怪 allow=0。
    const unsafe = (hs, p, allow = 0) => hits(hs, p) > allow;
    /**
     * 找落點：回傳逐格路線（最後一格是落點），不用動回 null。
     * opt.allow 可接受的同時命中數；opt.target＋opt.reach 王的位置與攻擊距離：優先挑在攻擊距離內、路最短、命中最少、離王近的格子；
     * opt.approach＝原地安全但離王太遠，找攻擊距離內的安全格靠過去（找不到就往王的方向盡量靠近）。
     */
    function plan(hs, start, area, occupied = new Set(), rejected = new Set(), opt = {}) {
      const allow = opt.allow | 0, target = Array.isArray(opt.target) ? opt.target : null, reach = Number.isFinite(opt.reach) ? opt.reach : Infinity;
      const near = p => !target || Math.max(Math.abs(p[0] - target[0]), Math.abs(p[1] - target[1])) <= reach;
      const gap = p => target ? Math.max(Math.abs(p[0] - target[0]), Math.abs(p[1] - target[1])) : 0;
      const startHits = hits(hs, start);
      if (startHits <= allow && !(opt.approach && target && !near(start))) return null;
      if (!area || ![area.x, area.y, area.width, area.height].every(Number.isFinite)) return null;
      const inside = p => p[0] >= area.x && p[1] >= area.y && p[0] < area.x + area.width && p[1] < area.y + area.height;
      const initial = hs.filter(h => h[1] !== 5 && covers(h, start));
      // 路上可以踩只打一下的預警；會被同時打兩下以上的格子，只有原本就站在那群預警裡、正在往外逃才能踩。
      const cross = p => hits(hs, p) > allow && hs.some(h => h[1] !== 5 && !initial.includes(h) && covers(h, p));
      const queue = [{p: start.map(Math.round), path: []}], seen = new Set([queue[0].p.join(',')]);
      const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
      const better = (a, b) => !b || (near(a.p) !== near(b.p) ? near(a.p) : a.path.length !== b.path.length ? a.path.length < b.path.length : a.n !== b.n ? a.n < b.n : gap(a.p) < gap(b.p));
      let best = null, closest = null, limit = 18;
      for (let i = 0; i < queue.length && i < 2600; i++) {
        const node = queue[i];
        if (node.path.length >= limit) continue;
        for (const d of dirs) {
          const p = [node.p[0] + d[0], node.p[1] + d[1]], key = p.join(',');
          if (seen.has(key) || !inside(p) || occupied.has(key) || rejected.has(key) || cross(p)) continue;
          // 斜走不能切過另一個預警的角落或被單位封住的窄縫。
          if (d[0] && d[1] && ([ [p[0],node.p[1]], [node.p[0],p[1]] ].some(q => occupied.has(q.join(',')) || cross(q)))) continue;
          seen.add(key);
          const path = [...node.path, p], n = hits(hs, p);
          if (n <= allow && (!target || gap(p) >= 1)) {
            const c = {p, path, n};
            if (opt.approach && !near(p)) { if (!closest || gap(p) < gap(closest.p)) closest = c; }
            else if (better(c, best)) best = c;
            // 找到攻擊距離內的落點就不再往更遠找；還沒有的話多找幾格看看有沒有能打到王的
            if (best && near(best.p)) limit = Math.min(limit, best.path.length);
            else if (best) limit = Math.min(limit, best.path.length + 6);
          }
          queue.push({p, path});
        }
      }
      if (best) return best.path;
      if (opt.approach && closest && gap(closest.p) < gap(start)) return closest.path;
      return null;
    }
    return { covers, valid, hits, unsafe, plan };
  }
  const dodgeGeometry = createDodgeGeometry();
  let dodgeSession = null, dodgeTelegraphs = [], dodgeSerial = 0;
  // BREATH-PLANNER-BEGIN
  // 追蹤中的藍圈會跟著人走，轉成固定紅圈後才計算落點。
  function breathPlan(board, me, now, motion, walkable) {
    const [x,y] = me, inferno = board.diff === 2;
    const zone = inferno ? Math.min(2,(board.zone || 0) + (board.ring ? 1 : 0)) : 0;
    const radius = [Infinity,23,18][zone];
    const hs = [];
    for (const z of board.hazards || []) {
      if (z.target > 0 || ![z.x,z.y,z.until].every(Number.isFinite) || z.until < now-40) continue;
      const a = Math.atan2(z.dy || 0,z.dx || 0);
      hs.push({x:z.x,y:z.y,dt:z.until-now,cos:Math.cos(a),sin:Math.sin(a),move:z.move});
    }
    function distance(z,i,j) {
      const a=i-z.x, b=j-z.y;
      if (z.move==='rock' || z.move==='meteor' || z.move==='venom')
        return Math.hypot(a,b)-(z.move==='rock'?2.25:3.25);
      const p=a*z.cos+b*z.sin, q=Math.abs(a*z.sin-b*z.cos);
      if (z.move==='fan' || z.move==='breath') return Math.max(Math.hypot(a,b)-8.2,(q-p)*.707);
      return Math.max(-p,p-52,q-1.5);
    }
    function clearance(i,j) {
      let v=radius-Math.hypot(i-133,j-39);
      for (const z of hs) v=Math.min(v,distance(z,i,j));
      return v;
    }
    // 中央高台和孤立障礙不可通行。逐格檢查斜走與直走路線。
    function open(i,j,k) {
      for(let step=1;step<=k;step++){
        const dx=i-x, dy=j-y;
        const a=x+Math.sign(dx)*Math.min(step,Math.abs(dx)), b=y+Math.sign(dy)*Math.min(step,Math.abs(dy));
        if (!walkable(a,b) || !walkable(Math.round(x+dx*step/k),Math.round(y+dy*step/k))) return false;
      }
      return true;
    }
    const here=clearance(x,y);
    if (now-motion.at<190) return;
    const moving=motion.goal && now-motion.at<660 && (x!==motion.goal[0] || y!==motion.goal[1]);
    if (moving && clearance(...motion.goal)>0 && now-motion.at<500) return;
    if (here>.15 && (!moving || clearance(...motion.goal)>0)) return;
    // 先避開即將結算的那一波，不為了下一波提早折返。
    const next=Math.min(...hs.filter(z=>z.dt>60).map(z=>z.dt));
    if (moving && next<240 && hs.every(z=>z.dt>next+100 || distance(z,...motion.goal)>0)) return;
    let best=-Infinity, goal;
    for (let i=x-6;i<=x+6;i++) for (let j=y-6;j<=y+6;j++) {
      const k=Math.max(Math.abs(i-x),Math.abs(j-y)), rad=Math.hypot(i-133,j-(inferno?52:58));
      if (!k || rad>Math.max(14,Math.hypot(x-133,y-(inferno?52:58))) || !open(i,j,k)) continue;
      const margin=clearance(i,j);
      if ((here>.38 && margin<=0) || (zone && Math.hypot(i-133,j-39)>radius && Math.hypot(i-133,j-39)>=Math.hypot(x-133,y-39))) continue;
      let score=Math.max(-2,Math.min(.65,margin)*4)-k*.72-rad*.10;
      if (zone && Math.hypot(i-133,j-39)>radius) score-=20;
      if (motion.goal && i===motion.goal[0] && j===motion.goal[1] && moving) score+=1.2;
      for (const z of hs) {
        const d=distance(z,i,j), soon=z.dt<=next+100;
        if (d<=0) score-=soon?48:6;
        if (z.dt<60) continue;
        else if (d<.33) score-=.75;
        if (z.dt>k*200+200) continue;
        for(const lag of [45,155]) {
          const step=Math.max(0,Math.min(k,Math.floor((z.dt+135-lag)/200)));
          if (!step) continue;
          const a=Math.round(x+(i-x)*step/k), b=Math.round(y+(j-y)*step/k);
          if (distance(z,a,b)<=0) score-=soon?28:4;
        }
      }
      if(score>best){best=score;goal=[i,j];}
    }
    if (goal && moving && goal[0]===motion.goal[0] && goal[1]===motion.goal[1]) return;
    return goal;
  }
  // BREATH-PLANNER-END
  // BREATH-CONTROL-BEGIN
  function isBreath(meta) {
    return !!meta?.breath || /^龍息躲避戰(?:・|$)/.test(meta?.name || "");
  }
  function inBreath() { return isBreath(G()?.state?.()?.roomMeta); }
  const breathNames = ["普通","困難","煉獄"];
  let breathMotion = null, breathJoining = false, breathFullBefore = 0;
  // 「打到通關為止」（使用者 2026-12-16）：沒撐滿就回主城再挑戰同一難度，直到通關（撐滿時間〔v1.3.5672 起 2 分鐘，以遊戲 endsAt 為準〕且還有愛心，或伺服器記錄這難度已通關）
  let breathRepeat = null, breathLast = null, breathRepeatRunning = false;
  const breathSay = (text, level = "info") => { log("龍息躲避戰：" + text, level); schedulePost(); };
  function breathRepeatEnd(text, ok) { breathLast = { ok: !!ok, text, at: Date.now(), tries: breathRepeat ? breathRepeat.tries : 0 }; breathRepeat = null; breathSay(text, ok ? "good" : "warn"); }
  async function breathRepeatTick() {
    const j = breathRepeat, g = G();
    if (!j || !g?.state) return;
    const st = g.state();
    if (S.status !== "ingame" || !st?.character) return; // 斷線、重連中：等連回來
    if (st.character.id !== j.ch) { breathRepeatEnd("換角色了，停止重複挑戰", false); return; }
    const m = st.roomMeta, b = m?.breath;
    if (isBreath(m)) {
      j.seen = true; j.phase = "挑戰中（第 " + (j.tries + 1) + " 次）";
      if (b) {
        const hearts = b.players?.find(row => row[0] === g.world?.info?.selfId)?.[1];
        if (Number.isFinite(hearts)) j.hearts = hearts;
        if (b.endsAt) j.endsAt = b.endsAt;
        j.lastNow = dodgeServerNow(g);
        if (b.ended) j.won = Array.isArray(b.players) && b.players.some(row => row[1] > 0); // 遊戲結算：有人還有愛心＝全隊通關
      }
      return;
    }
    const now = Date.now();
    if (j.seen) { // 一場剛結束：判斷有沒有通關
      j.seen = false; j.tries += 1;
      let ok = j.won === true || (j.won === undefined && j.hearts > 0 && j.endsAt > 0 && j.lastNow >= j.endsAt - 2500), full = null;
      try { const q = await timed(g.net.request({ op: "breathQuota" }), 8000, "查詢龍息躲避戰"); if (q?.op === "breathQuota") full = q.full; } catch {}
      if (full !== null && (full & (1 << j.diff)) && !(j.fullBefore & (1 << j.diff))) ok = true;
      if (full !== null) j.fullBefore = full;
      j.hearts = 0; j.endsAt = 0; j.lastNow = 0; j.won = undefined;
      if (ok) { breathRepeatEnd(breathNames[j.diff] + "難度通關（第 " + j.tries + " 次挑戰）", true); return; }
      breathSay(breathNames[j.diff] + "第 " + j.tries + " 次沒撐滿，準備再挑戰", "warn");
      j.nextAt = now + 8000 + Math.floor(Math.random() * 4000); j.entering = 0;
      return;
    }
    if (j.entering && now - j.entering < 40000) return; // 已送出進場，等遊戲換房
    if (now < (j.nextAt || 0) || busy || walking || harvest || offlineLifeJob || S.dead || sceneBusy()) { if (S.dead) j.phase = "倒下中，等復活"; return; }
    if (!m?.town) { // 結算後被送回練功圖：先回主城
      const own = (g.towns || []).find((t) => t.nation === S.nation);
      if (!own) { breathRepeatEnd("找不到主城，停止重複挑戰", false); return; }
      j.phase = "回主城";
      busy = true;
      try { const err = await timed(g.joinRoom(own.mapId, { town: true }), 30000, "回主城"); if (err) throw new Error(String(err)); await waitFor(() => S.town, 20000); }
      catch (e) { j.errors += 1; breathSay("回主城沒有成功（" + errText(e) + "）", "warn"); }
      finally { busy = false; }
      j.nextAt = Date.now() + 3000;
      if (j.errors >= 5) breathRepeatEnd("連續失敗 5 次，停止重複挑戰", false);
      return;
    }
    j.phase = "進場中（第 " + (j.tries + 1) + " 次）";
    const err = await breathEnter(j.diff);
    if (breathRepeat !== j) return;
    if (err) {
      j.errors += 1; j.nextAt = Date.now() + 10000;
      breathSay("進場沒有成功（" + err + "）", "warn");
      if (/請先通關/.test(err) || g.state().party || j.errors >= 5) breathRepeatEnd("停止重複挑戰：" + err, false);
      return;
    }
    j.errors = 0; j.entering = Date.now(); j.fullBefore = breathFullBefore;
  }
  // 使用者 2026-12-16：通關後遊戲的「回到主城」按了沒反應 → 結算 5 秒後桌寵自己離開（同遊戲按鈕 joinRoom("DESERT2",{slime:0})），再確定回到主城
  let breathLeave = null;
  async function breathLeaveTick() {
    const g = G(), st = g?.state?.(), m = st?.roomMeta, b = m?.breath, now = Date.now();
    if (!st || S.status !== "ingame") return;
    if (isBreath(m)) {
      if (!b?.ended) { breathLeave = null; return; }
      const key = JSON.stringify([st.character?.id, m.id, b.startAt]);
      if (breathLeave?.key !== key) breathLeave = { key, at: now, tries: 0, left: false };
      if (busy || sceneBusy() || breathLeave.tries >= 4 || now - breathLeave.at < 5000 + breathLeave.tries * 8000) return;
      breathLeave.tries += 1;
      busy = true;
      try {
        let err = await timed(g.joinRoom("DESERT2", { slime: 0 }), 30000, "離開龍息躲避戰");
        if (err) {
          const own = (g.towns || []).find((t) => t.nation === S.nation);
          breathSay("離開副本沒有成功（" + errText(err) + "），直接回主城", "warn");
          if (own) err = await timed(g.joinRoom(own.mapId, { town: true }), 30000, "回主城");
        }
        if (!err) { breathLeave.left = true; breathSay("結算完成，離開副本回主城"); }
      } catch (e) { breathSay("離開副本沒有成功（" + errText(e) + "）", "warn"); }
      finally { busy = false; breathLeave.at = Date.now(); }
      return;
    }
    if (!breathLeave) return;
    // 已經出來了：被送回的不是主城就再回主城（重複挑戰由 breathRepeatTick 自己回主城）
    if (m?.town || breathRepeat || now - breathLeave.at > 120000) { breathLeave = null; return; }
    if (busy || sceneBusy() || !m || breathLeave.townSent) return;
    const own = (g.towns || []).find((t) => t.nation === S.nation);
    if (!own) { breathLeave = null; return; }
    breathLeave.townSent = true;
    busy = true;
    try { const err = await timed(g.joinRoom(own.mapId, { town: true }), 30000, "回主城"); if (err) breathSay("回主城沒有成功（" + errText(err) + "）", "warn"); }
    catch (e) { breathSay("回主城沒有成功（" + errText(e) + "）", "warn"); }
    finally { busy = false; breathLeave = null; }
  }
  let breathLeaveRunning = false;
  setInterval(() => { if (breathLeaveRunning) return; breathLeaveRunning = true; breathLeaveTick().catch(() => {}).finally(() => { breathLeaveRunning = false; }); }, 1000);
  setInterval(() => { if (breathRepeatRunning || !breathRepeat) return; breathRepeatRunning = true; breathRepeatTick().catch(() => {}).finally(() => { breathRepeatRunning = false; }); }, 1000);
  function breathStatus() {
    const g = G(), st = g?.state?.(), m = st?.roomMeta, b = m?.breath;
    const inside = isBreath(m);
    const hearts = b?.players?.find(row => row[0] === g.world?.info?.selfId)?.[1];
    const seconds = b?.endsAt ? Math.max(0,Math.ceil((b.endsAt-dodgeServerNow(g))/1000)) : null;
    return { inside, hearts, seconds, difficulty:breathNames[b?.diff], name:inside ? m.name : "",
      available:typeof g?.breathWalkable==="function", canEnter:typeof g?.breathWalkable==="function" && !!m?.town && !st.party && !inside && !breathJoining && !busy && (!st.sceneLoading || g.powerSave?.getState?.().active) && !S.dead && S.status==="ingame",
      party:!!st?.party,
      repeat:breathRepeat?{diff:breathRepeat.diff,name:breathNames[breathRepeat.diff],tries:breathRepeat.tries,phase:breathRepeat.phase||""}:null,
      last:breathLast };
  }
  async function breathEnter(diff) {
    const g = G(), ch = g?.state?.()?.character?.id;
    if (!Number.isInteger(diff) || !breathNames[diff] || !ch || !breathStatus().canEnter || harvest || offlineLifeJob || walking)
      return "請先單人回到主城，等目前操作完成。組隊請用遊戲內的入口。";
    breathJoining = true;
    try {
      const q = await timed(g.net.request({op:"breathQuota"}),8000,"查詢龍息躲避戰");
      if (q?.op!=="breathQuota") return "無法取得活動進度，請稍後再試。";
      if (diff>0 && !(q.full & (1<<(diff-1)))) return "請先通關"+breathNames[diff-1]+"難度。";
      breathFullBefore = q.full;
      const st = g.state();
      if (G()!==g || st.character?.id!==ch || st.party || !st.roomMeta?.town || S.dead || busy || walking || harvest || offlineLifeJob) return "角色或地圖已變更，請重新確認。";
      return await timed(g.joinRoom("FIREDUN2",{slime:180+diff}),30000,"進入龍息躲避戰") || "";
    } catch(e) { return errText(e); }
    finally { breathJoining=false; }
  }
  function breathTick() {
    const g=G(), st=g?.state?.(), m=st?.roomMeta;
    if (!isBreath(m)) {
      if (breathMotion) { breathMotion=null; applyPowerSave(); }
      return;
    }
    const key=JSON.stringify([st.character?.id,m.id,m.breath?.startAt]);
    if (breathMotion?.key!==key) {
      breathMotion={key,at:-Infinity,goal:null};
      applyPowerSave();
    }
    const b=m.breath;
    if (g.powerSave?.getState?.().active) applyPowerSave();
    if (!b || st.sceneLoading || S.status!=="ingame" || !st.character || /結算/.test(m.name)) return;
    const now=dodgeServerNow(g);
    if (!b.startAt || now<b.startAt || now>=b.endsAt || !(b.players?.find(a=>a[0]===g.world?.info?.selfId)?.[1]>0)) return;
    const me=g.selfPos?.();
    if (!Array.isArray(me) || !Number.isFinite(me[0]) || !Number.isFinite(me[1])) return;
    if (typeof g.breathWalkable!=="function") return;
    const goal=breathPlan(b,me,now,breathMotion,g.breathWalkable);
    if (!goal) return;
    breathMotion.goal=goal; breathMotion.at=now;
    g.net.post({op:"move",x:goal[0],y:goal[1]});
  }
  // BREATH-CONTROL-END
  /** 本週寶盒（1.1.21，使用者 2026-12-19）：每個難度已拿／上限，只查詢不進場。got＝[撐住時間的寶盒, 組隊加成]。 */
  async function breathQuota() {
    const g = G();
    if (S.status !== "ingame" || !g?.net) return { error: "遊戲還沒準備好" };
    const q = await timed(g.net.request({ op: "breathQuota" }), 15000, "讀龍息躲避戰進度");
    if (q?.op !== "breathQuota" || !Array.isArray(q.got)) return { error: "遊戲沒有回覆本週進度" };
    const lim = g.breathLimits || {}, boxes = lim.boxes > 0 ? lim.boxes : 4, bonus = lim.bonus >= 0 ? lim.bonus : 2;
    return { boxes, bonus, diffs: breathNames.map((name, i) => ({ name, got: +q.got[i]?.[0] || 0, team: +q.got[i]?.[1] || 0, open: i === 0 || !!(q.full & (1 << (i - 1))) })) };
  }
  Object.defineProperty(window,"__rajaPetBreath",{value:Object.freeze({
    enter:async (diff,repeat)=>{
      if(towerJob)return {error:"正在準備進塔"};
      if(treasureJob)return {error:"正在自動打藏寶圖，請先停止"};
      if(breathRepeat)return {error:"已經在重複挑戰了"};
      // 使用者 2026-12-16：不在主城就先自己回主城再進場（單人）
      { const g=G(),st=g?.state?.(); if(st&&!st.party&&!inBreath()&&!st.roomMeta?.town&&!S.dead){ const own=(g.towns||[]).find(t=>t.nation===S.nation); if(own){ breathSay("先回主城再進場"); for(let i=0;i<20&&busy;i++) await sleep(500); const err=await timed(g.joinRoom(own.mapId,{town:true}),30000,"回主城"); if(err) return {error:"回不了主城（"+errText(err)+"）"}; for(let i=0;i<40&&(!g.state().roomMeta?.town||sceneBusy()||busy);i++) await sleep(500); await sleep(1500); } } }
      const error=await breathEnter(diff);
      if(error)return {error};
      if(repeat){const g=G();breathRepeat={diff,ch:g?.state?.()?.character?.id,tries:0,errors:0,entering:Date.now(),fullBefore:breathFullBefore,startedAt:Date.now(),phase:"進場中（第 1 次）"};breathLast=null;breathSay(breathNames[diff]+"：打到通關為止");}
      return {ok:true};
    },
    quota:()=>breathQuota().catch((e)=>({error:errText(e)})),
    stop:()=>{if(breathRepeat)breathRepeatEnd("已停止重複挑戰（第 "+breathRepeat.tries+" 次後）",false);return {ok:true};},
  })});
  const dodgeBusy = () => !!dodgeSession || breathJoining || inBreath();
  setInterval(() => { try { breathTick(); } catch {} }, 85);
  function dodgeServerNow(g) {
    const now = g?.net?.serverNow?.();
    return Number.isFinite(now) ? now : Date.now();
  }
  function dodgeContext(g) {
    const s = g?.state?.(), m = s?.roomMeta;
    return s?.room?.status === 'in' && m ? JSON.stringify([s.character?.id, S.mapId, m.code, g.world?.info?.roomId]) : '';
  }
  function noteDodgeTelegraph(ev) {
    if (ev[0] !== 36 || !ev.slice(1,5).every(Number.isFinite) || ev[3] < 0 || ev[4] <= 0 || ev[4] > 60000) return;
    const now = dodgeServerNow(G());
    dodgeTelegraphs.push({key: dodgeContext(G()), h: ['mob-' + (++dodgeSerial), 0, ev[1], ev[2], ev[3] + 0.5, 0, now, now + ev[4]]});
    try { const m = G()?.state?.().roomMeta; if (inTowerRoom(m)) noteTowerSeen(m, { move: (ev[4] >= 1800 ? 'blueCircle' : 'redCircle') + Math.round(ev[3]), x: ev[1], y: ev[2], until: now + ev[4] }); } catch {}
    if (dodgeTelegraphs.length > 80) dodgeTelegraphs.shift();
  }
  function finishDodge(g, resume = true) {
    const session = dodgeSession;
    dodgeSession = null;
    if (!session || g?.state?.().character?.id !== session.characterId) return;
    // 設定由玩家持有；只還原當下最新值，不把備份蓋回技能、補血或指定怪物。
    try { g.upkeepSend?.(g.upkeepGet()); } catch {}
    bossNativeSignature = ''; bossNativeAt = 0; // 下一輪重新送首領優先，不能被閃避前的快取略過。
    try {
      if (session.followOn && g.autoFollowStore && g.state().roomMeta?.worldBoss === undefined) g.autoFollowStore.setState({on: true});
      if (resume && dodgeContext(g) === session.key && !S.dead && !PAUSED && !LIFE_ONLY && g.state().auto?.mode === 'manual') g.net.post({op:'setAuto', locked:false});
    } catch {}
  }
  // 試煉之塔的招式預警放在 roomMeta.towerBoard.hazards（不是世界王的 wbStore），形狀照遊戲畫的換成閃避用的格式：
  //   毒沼（綠圈）／隕石 半徑 3.25、落石 2.25 → 圓；扇形重擊 7.2／神龍吐息 8.2 → 扇形；短衝 6／直線重擊 9／其他（火牛、弩矢、火線）52 格長 → 直線；
  //   天雷點名 3.5 格方框 → 圓（點到自己時躲不掉，不閃，免得一直跑）。（使用者 2026-12-09：塔裡一律閃，盡量不碰到）
  const TOWER_HAZARD_MS = { bow: 2000, lightning: 2200, breath: 3000, fire: 3000, meteor: 3000, venom: 3000 };
  // 每層看到哪些招式（次數、點到自己幾次），只放記憶體，給摸規則用
  const towerSeen = {}, towerSeenIds = new Set();
  function noteTowerSeen(meta, z, selfId) {
    const id = z.move + ':' + z.x + ':' + z.y + ':' + z.until;
    if (towerSeenIds.has(id)) return;
    towerSeenIds.add(id); if (towerSeenIds.size > 500) towerSeenIds.delete(towerSeenIds.values().next().value);
    const f = (towerSeen[meta?.towerBoard?.floor || 0] ||= {}), r = (f[z.move] ||= { n: 0, me: 0 });
    r.n++; if (selfId !== undefined && z.target === selfId) r.me++;
  }
  try { Object.defineProperty(window, '__rajaPetTowerSeen', { get: () => JSON.parse(JSON.stringify(towerSeen)), configurable: true }); } catch {}
  function towerHazards(g, meta, serverNow) {
    const list = meta?.towerBoard?.hazards;
    if (!Array.isArray(list) || !list.length) return [];
    const selfId = g?.world?.info?.selfId, local = Date.now(), out = [];
    for (const z of list) {
      if (!z || typeof z.move !== 'string' || ![z.x, z.y, z.until].every(Number.isFinite)) continue;
      noteTowerSeen(meta, z, selfId);
      if (z.move === 'lightning' && selfId !== undefined && z.target === selfId) continue;
      // 伺服器時間；看起來是本機時間就換算
      let end = z.until;
      if (Math.abs(end - serverNow) > 60000 && Math.abs(end - local) <= 60000) end += serverNow - local;
      const start = end - Math.max(500, Number.isFinite(z.duration) ? z.duration : (TOWER_HAZARD_MS[z.move] || 2500));
      const id = 'tower-' + z.move + '-' + z.x + '-' + z.y + '-' + z.until, dx = +z.dx || 0, dy = +z.dy || 0;
      if (z.move === 'venom' || z.move === 'meteor' || z.move === 'rock') out.push([id, 0, z.x, z.y, z.move === 'rock' ? 2.25 : 3.25, 0, start, end]);
      else if (z.move === 'lightning') out.push([id, 0, z.x, z.y, 3.5 * Math.SQRT2, 0, start, end]);
      else if (z.move === 'fan' || z.move === 'breath') out.push([id, 2, z.x, z.y, z.move === 'fan' ? 7.2 : 8.2, Math.atan2(dy, dx) * 180 / Math.PI, start, end]);
      else {
        const len = z.move === 'rush' ? 6 : z.move === 'strike' ? 9 : 52, a = Math.atan2(dy, dx);
        out.push([id, 3, z.x, z.y, z.x + Math.cos(a) * len, z.y + Math.sin(a) * len, start, end]);
      }
    }
    return out;
  }
  const inTowerRoom = meta => !!meta?.towerBoard || /^試煉之塔・/.test(meta?.name || '');
  function dodgeTick() {
    if (inBreath() || breathJoining) { if (dodgeSession) finishDodge(G(),false); return; }
    const g = G(), st = g?.state?.(), meta = st?.roomMeta, me = g?.selfPos?.(), now = Date.now(), key = dodgeContext(g);
    const tower = inTowerRoom(meta); // 塔裡不看「閃避」開關、不等其他流程，一律閃
    const eligible = (tower || (AUTO && AUTO.supply?.dodge !== false)) && !PAUSED && !LIFE_ONLY && (tower || !busy) && !walking && !reviveHolding() && !S.dead && !S.town && S.status === 'ingame' && key && !meta?.duel && !meta?.practice && !meta?.dmg && g?.net && g.upkeepSend && g.upkeepGet && Array.isArray(me) && me.every(Number.isFinite);
    if (dodgeSession && dodgeSession.key !== key) finishDodge(g, false);
    if (!eligible) { finishDodge(g, false); return; }
    const serverNow = dodgeServerNow(g);
    dodgeTelegraphs = dodgeTelegraphs.filter(t => t.key === key && t.h[7] > serverNow);
    const hs = [...(g.wbStore?.getState?.().hazards || []), ...dodgeTelegraphs.map(t => t.h), ...(tower ? towerHazards(g, meta, serverNow) : [])].filter(h => dodgeGeometry.valid(h, serverNow));
    if (!hs.length) { finishDodge(g); return; }
    // 世界王打固定百分比生命：只被一個紅圈蓋到照打，同一時段被兩個以上蓋到才移動；閃的時候盡量留在打得到王的距離（使用者 2026-12-06）。
    const inWb = meta?.worldBoss !== undefined, allow = inWb ? 1 : 0;
    let target = null, reach = Infinity;
    if (inWb) { try { const b = liveBosses(me)[0]; if (b) { target = [b[2], b[3]]; reach = dodgeReach(); } } catch {} }
    const danger = dodgeGeometry.unsafe(hs, me, allow), far = !!target && cheb(me, target) > reach;
    if (!dodgeSession && (!danger || (!tower && st.auto?.mode !== 'auto'))) return; // 玩家手動／停止時不搶走角色（塔裡一律閃，含開打前自動戰鬥還沒開的時候）。
    let session = dodgeSession;
    if (!session) {
      session = dodgeSession = {key, characterId:st.character?.id, nextAt:0, rejected:new Set(), until:0, last:me.slice(), progressAt:now, followOn:!!g.autoFollowStore?.getState?.().on};
      if (session.followOn) g.autoFollowStore.setState({on:false}); // 不呼叫autoFollowSet，避免傳送。
      g.upkeepSend({...g.upkeepGet(), hold:true, follow:''});
      log('地面預警：閃避優先，避開後接回自動攻擊與補血');
    }
    if (!danger && !far) {
      if (st.auto?.mode === 'manual') g.net.post({op:'setAuto', locked:false});
      session.moving = false;
      return; // 預警結束前暫時原地攻擊，避免自動追怪走回重疊的紅框。
    }
    if (st.auto?.mode === 'locked' && !tower) { finishDodge(g, false); return; }
    if (session.moving) {
      if (me[0] !== session.last[0] || me[1] !== session.last[1]) { session.last = me.slice(); session.progressAt = now; }
      const arrived = Math.max(Math.abs(me[0]-session.dest[0]),Math.abs(me[1]-session.dest[1])) < 0.5;
      if (!arrived && now < session.until && now - session.progressAt < 1100) return;
      if (!arrived && now - session.progressAt >= 1100) session.rejected.add(session.dest.join(','));
      session.moving = false;
      if (!arrived || now >= session.until) {
        // 最遲三秒接回自動戰鬥，卡住不能一直切換／一直發相同移動。
        if (st.auto?.mode === 'manual') g.net.post({op:'setAuto', locked:false});
        session.nextAt = now + 1000; session.until = 0;
        return;
      }
      session.nextAt = now;
    }
    if (now < session.nextAt) return;
    const occupied = new Set([...(g.world?.entities?.values?.() || [])].filter(e => Array.isArray(e) && e[0] !== g.world?.info?.selfId && e[5] > 0).map(e => e[2]+','+e[3]));
    const path = dodgeGeometry.plan(hs, me, g.world?.info?.area, occupied, session.rejected, {allow, target, reach, approach: !danger && far});
    session.nextAt = now + 1000;
    // 原地安全卻離王太遠又找不到能靠近的格子：放開原地，交回自動戰鬥／wbFight 靠近，不在攻擊距離外發呆。
    if (!path && !danger) { finishDodge(g); return; }
    if (!path) return; // 地圖資料不足／無安全落點，不送盲走命令。
    // 沿選出的路線逐格走，避免伺服器直達落點時從另一個方向穿過紅框。
    session.dest = path[0]; session.last = me.slice(); session.progressAt = now;
    if (!session.until || session.until <= now) session.until = now + 2800;
    session.moving = true;
    g.net.post({op:'move',x:session.dest[0],y:session.dest[1]});
  }
  setInterval(() => { try { dodgeTick(); } catch { try { finishDodge(G()); } catch {} } }, 150);

  // ---------- 掛 WebSocket ----------
  const toBytes = (d) => (d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null);
  function watch(ws) {
    ws.addEventListener("message", (e) => {
      try {
        const b = toBytes(e.data);
        if (b) onMessage(decode(b)?.msg);
      } catch {
        S.errors++;
      }
    });
    ws.addEventListener("close", () => {
      if (S.status === "ingame" || S.status === "connecting" || S.status === "queue") S.status = "closed";
      schedulePost();
    });
  }
  const Real = window.WebSocket;
  const Hooked = function (...args) {
    const ws = new Real(...args);
    if (String(args[0]).includes("/ws")) {
      if (S.status === "closed") S.status = "connecting";
      watch(ws);
    }
    return ws;
  };
  Hooked.prototype = Real.prototype;
  for (const k of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"]) Hooked[k] = Real[k];
  window.WebSocket = Hooked;
})();
