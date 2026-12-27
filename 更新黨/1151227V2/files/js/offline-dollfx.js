// 離線版：裝備中的魔法娃娃能力（玩家 2026-12-20 回報：裝上娃娃能力完全沒加）
//   數值直接讀 doll-info.js 的效果文字，跟娃娃視窗寫的永遠一致
import { DOLL_INFO } from './doll-info.js';

const ATTR = { 地: 1, 火: 2, 水: 4, 風: 8 };   // 技能表的屬性代號
const SPELL = { 極道落雷: 34, 地裂術: 45, 烈炎術: 46 };
const STAT = { 力量: 'str', 敏捷: 'dex', 體質: 'con', 智力: 'int', 精神: 'wis' };
const empty = () => ({
    str: 0, dex: 0, con: 0, int: 0, wis: 0, hp: 0, mp: 0, ac: 0, mr: 0, sp: 0, dr: 0, er: 0,
    hit: 0, dmg: 0, bowHit: 0, bowDmg: 0, magDmg: 0, magHit: 0, hp16: 0, mp16: 0, exp: 0, gold: 0, potion: 0,
    res: {}, stunRes: 0, ccRes: 0, noPara: false, noSlow: false,
    extra: null, guard: null, poison: 0, spell: null,
});
// [效果字, 怎麼記]；r＝比對結果。負重、冰凍耐性、免疫中毒：單機版沒有負重限制、怪物也不會冰凍或下毒，不用算
const RULES = [
    [/^(力量|敏捷|體質|智力|精神) \+(\d+)$/, (o, r) => { o[STAT[r[1]]] += +r[2]; }],
    [/^(HP|MP) 上限 \+(\d+)$/, (o, r) => { o[r[1] === 'HP' ? 'hp' : 'mp'] += +r[2]; }],
    [/^防禦 AC [−-](\d+)$/, (o, r) => { o.ac += +r[1]; }],
    [/^魔防 MR \+(\d+)$/, (o, r) => { o.mr += +r[1]; }],
    [/^魔攻 SP \+(\d+)$/, (o, r) => { o.sp += +r[1]; }],
    [/^傷害減免 \+(\d+)$/, (o, r) => { o.dr += +r[1]; }],
    [/^迴避 ER \+(\d+)$/, (o, r) => { o.er += +r[1]; }],
    [/^(近、遠|近|遠)距離(命中|傷害) \+(\d+)$/, (o, r) => {
        const hit = r[2] === '命中';
        if (r[1] !== '遠') o[hit ? 'hit' : 'dmg'] += +r[3];
        if (r[1] !== '近') o[hit ? 'bowHit' : 'bowDmg'] += +r[3];
    }],
    [/^魔法(命中|傷害) \+(\d+)$/, (o, r) => { o[r[1] === '命中' ? 'magHit' : 'magDmg'] += +r[2]; }],
    [/^每 16 秒 (?:HP \+(\d+))?、?(?:MP \+(\d+))?$/, (o, r) => { o.hp16 += +(r[1] || 0); o.mp16 += +(r[2] || 0); }],
    [/^經驗 \+(\d+)%$/, (o, r) => { o.exp += +r[1]; }],
    [/^金幣 \+(\d+)%$/, (o, r) => { o.gold += +r[1]; }],
    [/^藥水回復 \+(\d+)%$/, (o, r) => { o.potion += +r[1]; }],
    [/^(地|水|火|風)屬性抗性 \+(\d+)$/, (o, r) => { o.res[ATTR[r[1]]] = +r[2]; }],
    [/^暈眩耐性 \+(\d+)$/, (o, r) => { o.stunRes += +r[1]; }],
    [/^異常狀態耐性 \+(\d+)$/, (o, r) => { o.ccRes += +r[1]; }],
    [/^免疫麻痺$/, o => { o.noPara = true; }],
    [/^免疫緩速$/, o => { o.noSlow = true; }],
    [/^攻擊 (\d+)% 追加 (\d+) 傷害$/, (o, r) => { o.extra = [+r[1], +r[2]]; }],
    [/^受傷 (\d+)% 減免 (\d+) 傷害$/, (o, r) => { o.guard = [+r[1], +r[2]]; }],
    [/^攻擊 (\d+)% 使目標中毒$/, (o, r) => { o.poison = +r[1]; }],
    [/^打中 (\d+)% 施放(.+)$/, (o, r) => { if (SPELL[r[2]]) o.spell = [+r[1], SPELL[r[2]]]; }],
];
const NONE = empty(), FX = new Map();
for (const [id, list] of Object.entries(DOLL_INFO.fx)) {
    const o = empty();
    for (const [text] of list) for (const [re, put] of RULES) { const r = re.exec(text); if (r) { put(o, r); break; } }
    FX.set(+id, o);
}

const chance = p => Math.random() * 100 < p;

export const dollFxMixin = {
    // 裝備中那隻的能力；沒裝、已經沒有那隻了＝全部 0
    dollFx() {
        const d = this.curChar && this.curChar.dolls;
        return (d && d.worn && d.own && d.own[d.worn] > 0 && FX.get(d.worn)) || NONE;
    },
    // 換娃娃後：重算能力、更新畫面
    dollChanged() {
        this._dollRegenAt = Date.now();
        this.recalcStats();
        this.sendOwnStatus();
        this.sendSpMr();
    },
    // 打中怪物時追加的傷害
    dollExtraDmg() {
        const e = this.dollFx().extra;
        return e && chance(e[0]) ? e[1] : 0;
    },
    // 扣怪物血、顯示傷害、死了就結算
    dollHurt(mob, dmg, act) {
        const ch = this.curChar;
        mob.hp = Math.max(0, mob.hp - dmg);
        mob.aggro = true;
        if (act) this.emit('attack', { act, atk: ch.id, tgt: mob.id, dmg, heading: ch.heading, gfx: 0, use: 0, x: ch.x, y: ch.y, tx: mob.x, ty: mob.y });
        this.emit('hpMeter', { id: mob.id, ratio: Math.max(0, Math.min(100, Math.round(mob.hp * 100 / mob.maxHp))) });
        if (mob.hp <= 0) this.onMobKilled(mob);
    },
    // 打中之後：中毒（每 3 秒 5 點、30 秒）、機率放魔法（不用魔力）
    dollProc(mob) {
        const f = this.dollFx();
        if (mob.dead) return;
        if (f.poison && !(mob._poisonN > 0) && chance(f.poison)) { mob._poisonN = 10; mob._poisonAt = Date.now() + 3000; }
        if (f.spell && chance(f.spell[0])) {
            const ch = this.curChar, sk = this.data.skills.find(s => s.sid === f.spell[1]);
            if (!sk) return;
            this.emit('rangeSkill', { act: 1, atk: ch.id, x: ch.x, y: ch.y, heading: ch.heading, gfx: sk.gfx, type: 8, targets: [mob.id] });
            this.dollHurt(mob, this.playerMagicDmg(sk, mob), 1);
        }
    },
    // 每次 tick：16 秒回復、怪物中毒
    dollTick(now) {
        const ch = this.curChar, f = this.dollFx();
        if (!this._dollRegenAt) this._dollRegenAt = now;
        if (now - this._dollRegenAt >= 16000) {
            this._dollRegenAt = now;
            if (ch.hp > 0 && ((f.hp16 && ch.hp < ch.maxHp) || (f.mp16 && ch.mp < ch.maxMp))) {
                ch.hp = Math.min(ch.maxHp, ch.hp + f.hp16);
                ch.mp = Math.min(ch.maxMp, ch.mp + f.mp16);
                this.sendOwnStatus();
            }
        }
        for (const m of this.mapMobs) {
            if (!(m._poisonN > 0) || m._poisonAt > now) continue;
            if (m.dead) { m._poisonN = 0; continue; }
            m._poisonN--; m._poisonAt = now + 3000;
            this.dollHurt(m, 5, 0);
        }
    },
    // 受傷時的機率減免
    dollGuard(dmg) {
        const g = this.dollFx().guard;
        return g && dmg > 0 && chance(g[0]) ? Math.max(1, dmg - g[1]) : dmg;
    },
    // 擋不擋得掉這次的異常狀態
    dollResist(kind) {
        const f = this.dollFx();
        if (kind === 'para' && f.noPara) return true;
        if (kind === 'slow' && f.noSlow) return true;
        if (kind === 'stun' && chance(f.stunRes)) return true;
        return chance(f.ccRes);
    },
    // 屬性抗性（L1Magic.calcAttrResistance）：回傳魔法傷害倍率要扣掉的量
    dollAttrCut(attr) {
        const r = this.dollFx().res[attr] || 0;
        return Math.floor(0.32 * r) / 32;
    },
};
