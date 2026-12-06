"use strict";

// 只有真正的設定視窗能切換目標；每次讀寫都綁定帳號與修訂號。
module.exports = function settingsRouter({ pets, owner }) {
  const views = new WeakMap(), supportCache = new WeakMap();
  const methods = { auto: ["get", "set"], idle: ["get", "set", "share"], life: ["get", "set", "save", "buyTool"], dismantle: ["get", "set", "run"], forge: ["get", "run", "stop", "items", "fuseSet"] };
  function view(sender) {
    const source = owner({ sender });
    const kind = source?.settingsKind(sender);
    if (!kind) return null;
    let v = views.get(sender);
    if (!v || v.kind !== kind) { v = { kind, targetId: source.accountId, revision: (v?.revision ?? -1) + 1 }; views.set(sender, v); }
    return v;
  }
  function context(v) {
    return { kind: v.kind, targetId: v.targetId, revision: v.revision,
      available: pets.has(v.targetId), pets: [...pets.values()].map(p => p.info()) };
  }
  function matches(v, request) {
    return v && request && v.kind === request.kind && v.targetId === request.targetId && v.revision === request.revision;
  }
  async function support(p) {
    let cached = supportCache.get(p);
    if (!cached || Date.now() - cached.at > 1500) {
      cached = { at: Date.now(), promise: Promise.resolve().then(() => p.supportInfo()).catch(() => ({ ready: false })) };
      supportCache.set(p, cached);
    }
    let timer;
    try {
      const s = await Promise.race([cached.promise, new Promise(resolve => { timer = setTimeout(() => resolve({ ready: false }), 2000); })]);
      return { ...s, ...p.info() };
    } finally { clearTimeout(timer); }
  }
  return {
    context(sender) { const v = view(sender); return v ? context(v) : null; },
    select(sender, targetId) {
      const v = view(sender);
      if (!v || !pets.has(targetId)) return { error: "這隻桌寵已關閉，請重新選擇" };
      v.targetId = targetId; v.revision++;
      return context(v);
    },
    async call(sender, request) {
      const v = view(sender);
      if (!matches(v, request) || !methods[v.kind]?.includes(request.method)) return { error: "設定頁已切換，請重新讀取", stale: true };
      const pet = pets.get(v.targetId);
      if (!pet) return { error: "這隻桌寵已關閉，請重新選擇", ready: false };
      const token = { ...v };
      let data = await pet.settingsCall(v.kind, request.method, ...(Array.isArray(request.args) ? request.args : []));
      if (v.kind === "idle" && data?.ready && request.method !== "share") {
        const peers = await Promise.all([...pets.values()].filter(p => p !== pet).map(support));
        data = { ...data, caster: pet.info(), peers };
      }
      if (view(sender) !== v || !matches(v, token) || pets.get(token.targetId) !== pet) return { stale: true };
      return { targetId: token.targetId, revision: token.revision, data };
    },
  };
};
