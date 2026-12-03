(function(root) {
  "use strict";
  const CONFLICTS = new Set([21, 32, 33]);
  const AREA = new Set([158, 166]); // 範圍技：指定隊友也會放到旁邊的人
  const GROUP_NAME = { 21: "保護", 32: "物理加攻", 33: "魔法增幅" };
  const PASSIVE = new Set([219, 225, 236, 243, 249]); // 遊戲狀態 pas 只有一格
  const RECOVER = new Set([231, 237]); // 作用中不能用其他戰技、魔法
  const COMBAT_OTHER = 224; // 磐石之甲：另有自己的格子，不是攻擊戰技
  const ELEMENT = ["", "電", "地", "火", "暗", "冰", "風"];
  const isCombat = (id) => id >= 215 && id <= 250;
  const isAttackCombat = (id) => isCombat(id) && id !== COMBAT_OTHER && !PASSIVE.has(id) && !RECOVER.has(id);
  const element = (id) => Math.floor((id - 215) / 6) + 1;
  // 同一角色快捷欄裡，這招跟其他「已開自動施放」的招會不會互衝。回傳提醒文字。
  function selfNotes(self, skill, others) {
    const out = [], id = Number(skill.id), lead = skill.enabled ? "自身互衝：" : "開自動施放後會互衝：";
    const at = (o) => `第 ${o.slot + 1} 格「${o.name}」`;
    const list = (a) => a.map(at).join("、");
    const on = (others || []).filter((o) => o.enabled && o.id !== id && o.slot !== skill.slot);
    if (CONFLICTS.has(Number(skill.groupId))) {
      const mine = scope(self, skill);
      const hit = on.filter((o) => Number(o.groupId) === Number(skill.groupId)).filter((o) => {
        const t = scope(self, o);
        return mine.flexible || t.flexible || mine.names.some((n) => t.names.includes(n));
      });
      if (hit.length) out.push(`${lead}與${list(hit)}同屬${GROUP_NAME[skill.groupId]}類，同一人身上只能有一個；後放的會蓋掉前一個，身上已有更強的則放不出來。`);
    }
    if (PASSIVE.has(id)) {
      const hit = on.filter((o) => PASSIVE.has(o.id));
      if (hit.length) out.push(`${lead}與${list(hit)}都是持續型戰技，身上只能有一個，後放的會蓋掉前一個。`);
    }
    if (isAttackCombat(id)) {
      const hit = on.filter((o) => isAttackCombat(o.id) && element(o.id) !== element(id));
      if (hit.length) out.push(`${lead}與${list(hit)}系列不同（這招是${ELEMENT[element(id)]}系）；攻擊戰技同時只能用一個系列，另一系作用中就放不出來。`);
    }
    if (isAttackCombat(id)) {
      const same = on.filter((o) => isAttackCombat(o.id) && element(o.id) === element(id));
      if (same.length) out.push(`${lead}與${list(same)}同是${ELEMENT[element(id)]}系，可以輪流用，但同時只有一招在作用，換招會取代剩下的次數。`);
    }
    if (isCombat(id)) {
      if (skill.badWeapon) out.push(`目前的武器不能用這招（需要：${skill.weapon || "其他武器"}）。`);
      if (skill.mask) {
        const hit = on.filter((o) => isCombat(o.id) && o.mask && !(o.mask & skill.mask));
        if (hit.length) out.push(`${lead}與${list(hit)}需要的武器不同，沒有一種武器能兩招都用。`);
      }
    }
    if (RECOVER.has(id)) {
      if (on.length) out.push(`${lead}這招作用中不能用其他戰技和魔法，會擋到${list(on)}。`);
    } else {
      const hit = on.filter((o) => RECOVER.has(o.id));
      if (hit.length) out.push(`${lead}${list(hit)}作用中時，這招放不出來。`);
    }
    return out;
  }
  function combatTag(id) {
    id = Number(id);
    if (!isCombat(id)) return "";
    if (RECOVER.has(id)) return "回復類戰技：作用中不能用其他戰技和魔法";
    if (PASSIVE.has(id)) return "持續型戰技：身上同時只能有一個";
    if (id === COMBAT_OTHER) return "防禦戰技：不佔持續型戰技的位置";
    return `${ELEMENT[element(id)]}系攻擊戰技：同時只能用一個系列`;
  }
  function scope(pet, skill) {
    const own = pet.name || pet.character || "";
    if (!skill.ally || pet.allySupport === "self") return { names: [own], flexible: false };
    if (skill.target && !AREA.has(skill.id)) return { names: [skill.target], flexible: false };
    return { names: [...new Set([own, ...(pet.party || [])])], flexible: true };
  }
  function overlaps(self, skill, peers) {
    if (!CONFLICTS.has(Number(skill.groupId))) return [];
    const current = scope(self, skill), result = [];
    for (const peer of peers || []) {
      if (!peer.ready || !peer.connected) continue;
      for (const other of peer.skills || []) {
        if (!other.enabled || Number(other.groupId) !== Number(skill.groupId)) continue;
        const theirs = scope(peer, other);
        const names = current.names.filter(n => n && theirs.names.includes(n));
        // 各自只補自己、或明確指定不同人，不會蓋到。
        if (!names.length && !(current.flexible || theirs.flexible)) continue;
        const sameRoom = !!self.roomCode && self.roomCode === peer.roomCode && self.line != null && self.line === peer.line;
        result.push({ petId: peer.accountId, petName: peer.name || peer.character || peer.label,
          skillId: other.id, skillName: other.name, names, sameRoom,
          paused: !!peer.paused || peer.trainMode === "life", conditional: !names.length || !sameRoom });
      }
    }
    return result;
  }
  function message(hit) {
    const condition = hit.paused ? "對方目前未打怪；恢復後若支援同一目標，" : hit.conditional ? "若在同一房間支援同一目標，" : hit.names.length ? `支援${hit.names.join("、")}時，` : "";
    return `${condition}此技能會覆蓋 ${hit.petName} 的「${hit.skillName}」；後施放的同類技能會蓋掉先前的效果。`;
  }
  const api = { overlaps, selfNotes, combatTag, message };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RajaSupportOverlap = api;
})(globalThis);
