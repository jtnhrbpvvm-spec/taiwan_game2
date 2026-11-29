(function(root) {
  "use strict";
  const CONFLICTS = new Set([21, 32, 33]);
  function scope(pet, skill) {
    const own = pet.name || pet.character || "";
    if (!skill.ally || pet.allySupport === "self") return { names: [own], flexible: false };
    if (skill.target) return { names: [skill.target], flexible: false };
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
  const api = { overlaps, message };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RajaSupportOverlap = api;
})(globalThis);
