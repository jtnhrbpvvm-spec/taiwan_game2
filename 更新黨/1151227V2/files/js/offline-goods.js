// 免費離線單機用的普通 NPC 商品；沒有商城、鑽石或付款流程。
//   [編號, 名字, 種類, 圖示（沒寫＝34）]
//   閃亮封號、傲慢之塔支配符原本用 49970、49950～49958，官網後來把這些編號給了別的道具（魔法書(王者之劍)、屬性轉換卷）→ 改成 59970、59950 起
export const DOMINION_BASE = 59950;
export const OFFLINE_GOODS = [
    [59970, '閃亮封號', 'title'],
    [49971, '名字光環', 'halo'],
    [49972, '更名卡', 'rename'],
    [49922, '贖罪聖書', 'lawful'],
    [49142, '回憶蠟燭', 'candle'],
    [49974, '高級魔法娃娃的盒子', 'box'],
    [49975, '高級魔法娃娃的盒子×11', 'boxes'],
    [49976, '全服喇叭（離線廣播）', 'horns'],
    [49977, '豪華喇叭（離線廣播）', 'horn'],
    [49978, '月卡（購買即永久無限背包／負重）', 'capacity'],
    // 官網商城新增、單人玩用得到的（2026-12-20）
    [49941, '武器保護卷', 'protect', 193],
    [49946, '高級武器保護卷', 'protect', 230],
    [49942, '防具保護卷', 'protect', 187],
    [49947, '淬煉保護石', 'temper', 2047],
    [49147, '火之武器強化卷軸', 'attr', 212],
    [49146, '水之武器強化卷軸', 'attr', 212],
    [49144, '風之武器強化卷軸', 'attr', 212],
    [49145, '地之武器強化卷軸', 'attr', 212],
    [49950, '屬性轉換卷', 'conv', 212],
    [49940, '祝福賦予卷軸(綁定)', 'bless', 467],
];

// ── 屬性強化：屬性 1 地、2 火、4 水、8 風（同連線版），每種 5 段 → 名字碼、額外傷害
const ATTR_NAME = { 2: '火', 4: '水', 8: '風', 1: '地' };
const ATTR_CODE = { 2: [6115, 6116, 6117, 6127, 6128], 4: [6118, 6119, 6120, 6129, 6130], 8: [6121, 6122, 6123, 6131, 6132], 1: [6124, 6125, 6126, 6133, 6134] };
export const ATTR_DMG = [0, 1, 3, 5, 7, 9];
const ATTR_SCROLL = { 49144: 8, 49145: 1, 49146: 4, 49147: 2, 41429: 8, 41430: 1, 41431: 4, 41432: 2 };
const ATTR_MAX = 5, ATTR_RATE = 0.1;
const attrText = it => it.attr ? ATTR_NAME[it.attr] + ' ' + it.attrLv + ' 段' : '沒有屬性';

// ── 保護卷：衝過安定值、失敗會消失的時候（離線版只有象牙塔卷軸）自動用掉一張，這次失敗不消失
//   武器衝到 +8 以內、高級 +9 以內；防具 +6 以內（安定值 6 的 +8、安定值 0 的 +4）
export function protectIds(tpl, en) {
    const to = en + 1, safe = tpl.safe != null ? tpl.safe : 6;
    if (tpl.k === 'w') return to <= 8 ? [49941, 49946] : to <= 9 ? [49946] : [];
    if (tpl.k === 'a') return to <= (safe === 0 ? 4 : safe >= 6 ? 8 : 6) ? [49942] : [];
    return [];
}

// ── 淬煉保護石：升級龍鱗盔甲、黑妖武器時保留強化值／祝福／屬性（成品編號）
const TEMPER_OUT = new Set([20108, 20119, 20130, 20153, 74, 157, 81, 162, 177, 84, 164, 189]);
for (let id = 21115; id <= 21130; id++) TEMPER_OUT.add(id);

// 選武器的小視窗（屬性卷、屬性轉換卷）：點一把就用一張，沒過可以直接再點
function openAttrPicker(server, scrollId, conv) {
    document.getElementById('attr-picker')?.remove();
    const box = document.createElement('div');
    box.id = 'attr-picker';
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font:15px/1.5 sans-serif;color:#e8dcc0';
    for (const ev of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'keydown']) box.addEventListener(ev, e => e.stopPropagation());
    let el = 2, msg = '';
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const btn = 'font:inherit;color:inherit;background:#2b241a;border:1px solid #7a6238;border-radius:4px;cursor:pointer;';
    const draw = () => {
        const ch = server.curChar, sc = ch && ch.inv.find(i => i.id === scrollId);
        if (!ch) { box.remove(); return; }
        const wpn = ch.inv.filter(i => server.attrWeapon(i) && (!conv || i.attr));
        const sc0 = box.querySelector('.ap-list'), top = sc0 ? sc0.scrollTop : 0;
        box.innerHTML = '<div style="width:min(420px,92vw);max-height:80vh;display:flex;flex-direction:column;gap:8px;background:#17120c;border:1px solid #a5854a;border-radius:8px;padding:14px">'
            + '<div style="display:flex;justify-content:space-between;align-items:center"><b>' + esc(conv ? '屬性轉換卷' : server.itemName(sc ? sc.itemId : 0)) + '（剩 ' + (sc ? sc.count : 0) + ' 張）</b><button data-x style="' + btn + 'padding:2px 10px">關閉</button></div>'
            + '<div style="font-size:13px;opacity:.85">' + (conv ? '先選屬性，再點武器：段數不變、一定成功' : '點武器使用一張：成功率 10%，失敗只消耗卷軸；最多 5 段，換別的屬性會從 1 段開始') + '</div>'
            + (conv ? '<div style="display:flex;gap:6px">' + [2, 4, 8, 1].map(e => '<button data-e="' + e + '" style="' + btn + 'flex:1;padding:6px;' + (e === el ? 'background:#7a6238' : '') + '">' + ATTR_NAME[e] + '</button>').join('') + '</div>' : '')
            + '<div style="min-height:22px;color:#ffd876">' + esc(msg) + '</div>'
            + '<div class="ap-list" style="overflow:auto;display:flex;flex-direction:column;gap:5px">' + (wpn.length ? wpn.map(i =>
                '<button data-id="' + i.id + '" style="' + btn + 'display:flex;align-items:center;gap:10px;padding:6px 10px;text-align:left"><img src="/icon/' + i.gfx + '.png" alt="" width="32" height="32" style="object-fit:contain"><span style="flex:1">'
                + (i.bless === 0 ? '祝福的 ' : '') + (i.ench >= 0 ? '+' : '') + i.ench + ' ' + esc(server.itemName(i.itemId)) + (i.equipped ? '（裝備中）' : '') + '</span><span style="font-size:13px;opacity:.85">' + attrText(i) + '</span></button>').join('')
                : '<div style="opacity:.8">' + (conv ? '沒有帶屬性的武器' : '背包沒有可以用的武器') + '</div>') + '</div></div>';
        box.querySelector('.ap-list').scrollTop = top;
    };
    box.addEventListener('click', e => {
        e.stopPropagation();
        const b = e.target.closest('button');
        if (e.target === box || (b && b.hasAttribute('data-x'))) { box.remove(); return; }
        if (!b) return;
        if (b.dataset.e) el = +b.dataset.e;
        else if (b.dataset.id) msg = server.useAttrScroll(scrollId, +b.dataset.id, conv ? el : 0);
        draw();
    });
    draw();
    document.body.appendChild(box);
}

export function installOfflineGoods(Server) {
    const p = Server.prototype;
    const add = p.addMissingItems;
    p.addMissingItems = function () {
        add.call(this);
        for (const [id, name, kind, ig] of OFFLINE_GOODS) {
            // 屬性卷、屬性轉換卷一律用這裡的（道具表的 use 會被當成一般的武器強化卷軸）
            if (this.data.itemsById.has(id) && kind !== 'attr' && kind !== 'conv') continue;
            this.data.itemsById.set(id, { nid: name, name,
                tpl: { id, k: 'e', type: 'other', use: 'normal', w: 0, ig: ig || 34 } });
        }
    };
    // 舊存檔：閃亮封號、支配符換成新編號（名字對得上才換，官網的新道具不動）；背包、倉庫、其他角色都看一遍
    const repair = p.repairBlessedItems;
    p.repairBlessedItems = function (ch) {
        const fix = it => {
            if (!it) return;
            const name = String(it.nid || it.name || '');
            if (it.itemId === 49970 && name.startsWith('閃亮封號')) it.itemId = 59970;
            else if (it.itemId >= 49950 && it.itemId <= 49958 && name.startsWith('傲慢之塔支配符')) it.itemId += DOMINION_BASE - 49950;
            else if (ATTR_SCROLL[it.itemId] && it.gfx === 34) it.gfx = 212;
        };
        for (const c of this.state.chars || []) (c.inv || []).forEach(fix);
        if (ch) (ch.inv || []).forEach(fix);
        (this.state.warehouse || []).forEach(fix);
        return repair.call(this, ch);
    };

    // ── 屬性強化 ──
    const fmt = p.formatItemName;
    p.formatItemName = function (it) {
        const s = fmt.call(this, it), code = it.attr && ATTR_CODE[it.attr] && ATTR_CODE[it.attr][it.attrLv - 1];
        return code ? '$' + code + ' ' + s : s;
    };
    const dmg = p.calcPlayerDamage;
    p.calcPlayerDamage = function (mob, isBow) {
        const w = (this.curChar.inv || []).find(i => i.equipped && i.attr && i.useType === 1);
        return dmg.call(this, mob, isBow) + (w ? ATTR_DMG[w.attrLv] || 0 : 0);
    };
    p.attrWeapon = function (it) {
        const e = this.data.itemsById.get(it.itemId);
        return !!e && e.tpl.k === 'w' && e.tpl.type !== 'arrow' && !it.locked && it.count === 1;
    };
    // 用一張屬性卷（el＝0）或屬性轉換卷（el＝要換成的屬性）；回一句結果
    p.useAttrScroll = function (scrollId, targetId, el) {
        const inv = this.curChar ? this.curChar.inv : [], sc = inv.find(i => i.id === scrollId), it = inv.find(i => i.id === targetId);
        if (!sc) return '卷軸用完了';
        if (!it || !this.attrWeapon(it)) return '這件不能用';
        const name = this.itemName(it.itemId);
        let msg;
        if (el) {
            if (!it.attr) return '這把武器沒有屬性，不能轉換';
            if (it.attr === el) return '已經是' + ATTR_NAME[el] + '屬性了';
            it.attr = el;
            msg = name + ' 換成' + attrText(it) + '了';
        } else {
            const to = ATTR_SCROLL[sc.itemId];
            if (!to) return '這張卷軸不能用';
            if (it.attr === to && it.attrLv >= ATTR_MAX) return '已經是最高 ' + ATTR_MAX + ' 段了';
            if (this.gmRates.godMode || Math.random() < ATTR_RATE) {
                it.attrLv = it.attr === to ? it.attrLv + 1 : 1;
                it.attr = to;
                msg = '成功！' + name + ' 變成' + attrText(it) + '（傷害 +' + ATTR_DMG[it.attrLv] + '）';
            } else msg = '失敗了，' + name + ' 沒有變化';
        }
        this.consumeItem(sc.id, 1);
        it.name = this.formatItemName(it);
        this.emit('invUpdate', Object.assign({}, it));
        this.emit('itemStatus', Object.assign({}, it));
        this.sysMsg(msg);
        this.save();
        return msg;
    };

    // ── 保護卷 ──：有能用的就扣一張、回傳名字；沒有回 ''
    p.takeProtect = function (tpl, en) {
        for (const id of protectIds(tpl, en)) {
            const it = this.curChar.inv.find(i => i.itemId === id && !i.locked);
            if (it) { this.consumeItem(it.id, 1); return this.itemName(id); }
        }
        return '';
    };

    // ── 淬煉保護石 ──：這次製作要保留能力的裝備（強化高的先），沒有或玩家說不要＝空的
    p.temperPick = function (recipe, count) {
        const ch = this.curChar, out = (recipe.o || [])[0];
        const stone = ch.inv.find(i => i.itemId === 49947 && !i.locked);
        if (!stone || !out || (recipe.o || []).length !== 1 || !TEMPER_OUT.has(+out[0])) return [];
        const mat = (recipe.m || []).find(([id]) => { const e = this.data.itemsById.get(+id); return e && (e.tpl.k === 'w' || e.tpl.k === 'a'); });
        if (!mat || +mat[1] !== 1) return [];
        const score = i => (i.ench | 0) * 10 + (i.attr ? i.attrLv : 0) + (i.bless === 0 ? 5 : 0);
        const list = ch.inv.filter(i => this.matMatch(i, +mat[0]) && !i.locked && i.count === 1 && score(i) > 0).sort((a, b) => score(b) - score(a)).slice(0, Math.min(count, stone.count));
        if (!list.length) return [];
        const text = list.map(i => (i.bless === 0 ? '祝福的 ' : '') + '+' + (i.ench | 0) + ' ' + this.itemName(i.itemId) + (i.attr ? '（' + attrText(i) + '）' : '')).join('\n');
        return window.confirm('要用淬煉保護石，把這' + (list.length > 1 ? list.length + ' 件' : '件') + '的強化值、祝福、屬性留到成品上嗎？\n\n' + text + '\n\n確定＝用掉 ' + list.length + ' 個保護石；取消＝不用保護石，照一般製作') ? list : [];
    };
    p.temperMake = function (list, outId) {
        for (const old of list) {
            const keep = { ench: old.ench | 0, bless: old.bless, attr: old.attr, attrLv: old.attrLv };
            this.consumeItem(this.curChar.inv.find(i => i.itemId === 49947 && !i.locked).id, 1);
            this.consumeItem(old.id, 1);
            this.giveAttrItem(outId, 1, keep);
        }
    };
    // 給一件帶屬性的裝備（倉庫領回、淬煉保護石）
    p.giveAttrItem = function (id, count, o) {
        if (!o.attr) return this.giveItem(id, count, o.ench, o.bless);
        const it = this.makeItemInstance(id, count, o.ench, o.bless, false);
        it.attr = o.attr; it.attrLv = o.attrLv;
        it.name = this.formatItemName(it);
        this.addInvInstance(it);
        return it;
    };
    const list = p.getShopBuyList;
    p.getShopBuyList = function (objId) {
        const rows = list.call(this, objId);
        const npc = this.objs.get(objId) || this.mapNpcs.find(n => n.id === objId);
        if (!npc || !/^萬物(?:百貨|販售)商(?:\||$)/.test(npc.key || npc.name || '')) return rows;
        const ids = new Set(OFFLINE_GOODS.map(g => g[0]));
        const out = rows.filter(r => !ids.has(r.itemId));
        for (const [itemId, name, kind] of OFFLINE_GOODS) out.push({ itemId, name: name + (kind === 'horns' ? ' ×10' : ''), price: 10000, packCount: kind === 'horns' ? 10 : 1,
            gfx: this.data.itemsById.get(itemId)?.tpl.ig || 34, st: null });
        return out.map((r, order) => ({ ...r, order }));
    };
    const give = p.giveItem;
    p.giveItem = function (id, count = 1, ...args) {
        if (id !== 49978 || !this.curChar) return give.call(this, id, count, ...args);
        this.curChar.unlimitedInventory = true;
        this.sendMonthCard();
        this.sendOwnStatus();
        this.sysMsg('此角色已永久開啟背包格數無上限及無限負重。');
        this.save();
        return null;
    };
    const use = p.useItem;
    p.useItem = function (objId, extraFn) {
        const ch = this.curChar, it = ch?.inv.find(i => i.id === objId);
        const row = it && OFFLINE_GOODS.find(g => g[0] === it.itemId);
        if (!row) {
            if (it && ATTR_SCROLL[it.itemId]) { openAttrPicker(this, it.id, false); return; }
            return use.call(this, objId, extraFn);
        }
        if (row[2] === 'candle' || row[2] === 'bless') return use.call(this, objId, extraFn);
        const kind = row[2];
        if (kind === 'attr' || kind === 'conv') { openAttrPicker(this, it.id, kind === 'conv'); return; }
        if (kind === 'protect') { this.sysMsg('放在背包就有效：用象牙塔卷軸衝過安定值時自動用掉一張，失敗裝備不會消失。不想用就把它上鎖。'); return; }
        if (kind === 'temper') { this.sysMsg('放在背包，到製作工匠升級龍鱗盔甲、黑妖武器時會問要不要用，保留強化值、祝福、屬性。'); return; }
        if (kind === 'capacity' && ch.unlimitedInventory) {
            this.sysMsg('此角色已永久開啟無限背包與無限負重，不會消耗月卡。'); return;
        }
        if (kind === 'rename') {
            const name = window.prompt('新的角色名字（2～10 個字）', ch.name);
            if (name == null) return;
            const clean = name.trim();
            if (!/^[\p{L}\p{N}_]{2,10}$/u.test(clean) || this.state.chars.some(c => c !== ch && c.name === clean)) {
                this.sysMsg('名字需為 2～10 個中英文字、數字或底線，且不能與其他角色重複。'); return;
            }
            ch.name = clean;
            this.sendMapAndSelf();
            this.emit('offlineRename', { name: clean });
        } else if (kind === 'horn' || kind === 'horns') {
            const text = window.prompt('離線廣播（僅本機顯示，最多 120 字）', '');
            if (!text?.trim()) return;
            this.sysMsg('【' + (kind === 'horn' ? '豪華廣播' : '離線廣播') + '】' + ch.name + '：' + text.trim().slice(0, 120));
            if (kind === 'horn') this.emit('effect', { id: ch.id, gfx: 750 });
        } else if (kind === 'title' || kind === 'halo') {
            ch.offlineLooks ||= {};
            ch.offlineLooks[kind] = Math.max(Date.now(), ch.offlineLooks[kind] || 0) + 30 * 86400000;
            if (kind === 'title' && !ch.title) { ch.title = '閃亮封號'; this.sendMapAndSelf(); }
        } else if (kind === 'lawful') {
            if ((ch.lawful || 0) >= 32767) { this.sysMsg('正義值已滿，不會消耗贖罪聖書。'); return; }
            ch.lawful = Math.min(32767, (ch.lawful || 0) + 3000);
        } else if (kind === 'box' || kind === 'boxes') {
            ch.dolls ||= { bag: 0, box: 0, bag2: 0, worn: 0, own: {}, seen: [] };
            ch.dolls.box = (ch.dolls.box || 0) + (kind === 'boxes' ? 11 : 1);
            this.sendDolls();
            this.sysMsg('盒子放好了：打開背包，按左下角的「魔法娃娃」，在那裡按「打開」就會得到娃娃。');
        } else if (kind === 'capacity') {
            ch.unlimitedInventory = true;
            this.sendMonthCard();
            this.sysMsg('此角色已永久開啟背包格數無上限及無限負重。');
        }
        this.consumeItem(it.id, 1);
        this.sendOwnStatus();
        this.save();
    };
    const status = p.sendOwnStatus;
    p.sendOwnStatus = function () {
        status.call(this);
        if (!this.curChar) return;
        const ch = this.curChar, looks = ch.offlineLooks || {}, now = Date.now();
        this.emit('offlineAppearance', new Map([[ch.id, (looks.title > now ? 1 : 0) | (looks.halo > now ? 2 : 0)]]));
    };
}
