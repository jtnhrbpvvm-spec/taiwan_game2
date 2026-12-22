const { contextBridge, ipcRenderer } = require("electron");
const kind = window.location.pathname.match(/\/(auto|idle|team|solo|guild)\.html$/)?.[1];
let current, initial;
function accept(next) {
  if (next && !next.error && (!current || next.revision >= current.revision)) current = next;
  return next?.error ? next : current;
}
async function context() { return accept(await ipcRenderer.invoke("settings:context")); }
async function ensure() {
  if (!current) { initial ||= context().finally(() => { initial = null; }); await initial; }
  return current;
}
async function call(method, ...args) {
  const c = await ensure();
  if (!c) return { ready: false, error: "設定視窗尚未就緒" };
  const request = { kind, targetId: c.targetId, revision: c.revision, method, args };
  const result = await ipcRenderer.invoke("settings:call", request);
  if (current?.targetId !== request.targetId || current?.revision !== request.revision || result?.stale) return { stale: true };
  return result?.data ?? result;
}
contextBridge.exposeInMainWorld("petSettingsApi", {
  context,
  select: async id => accept(await ipcRenderer.invoke("settings:select", id)),
});
const api = { get: () => call("get"), set: (...args) => call("set", ...args) };
if (kind === "idle") api.share = on => call("share", on);
if (kind === "dismantle") api.run = cfg => call("run", cfg);
if (kind === "auto") api.onStatus = cb => {
  let running = false;
  const refresh = async () => {
    if (running) return;
    running = true;
    try { const s = await call("get"); if (s?.settings && !s.stale) cb(s); } finally { running = false; }
  };
  const timer = setInterval(refresh, 2000);
  window.addEventListener("unload", () => clearInterval(timer), { once: true });
};
if(["auto","idle"].includes(kind))contextBridge.exposeInMainWorld(`${kind}Api`, api);

let teamGroup=1;
const acceptTeamState=st=>{if(st&&[1,2].includes(st.groupId))teamGroup=st.groupId;return st;};
const teamRequest=req=>({...req,groupId:req?.groupId??teamGroup});
contextBridge.exposeInMainWorld("teamApi",{
  get:async()=>acceptTeamState(await ipcRenderer.invoke("team:get")),
  select:async group=>acceptTeamState(await ipcRenderer.invoke("team:select",group)),
  draft:req=>ipcRenderer.invoke("team:draft",teamRequest(req)),
  start:req=>ipcRenderer.invoke("team:start",teamRequest(req)),
  save:req=>ipcRenderer.invoke("team:save",teamRequest(req)),
  stop:()=>ipcRenderer.invoke("team:stop",{groupId:teamGroup}),
  solo:req=>ipcRenderer.invoke("team:solo",teamRequest(req)),
  room:req=>ipcRenderer.invoke("team:room",teamRequest(req)),
  transfer:memberId=>ipcRenderer.invoke("team:transfer",{groupId:teamGroup,memberId}),
  priority:on=>ipcRenderer.invoke("team:priority",{groupId:teamGroup,on}),
  rooms:req=>ipcRenderer.invoke("team:rooms",teamRequest(req)),
  onPreset:cb=>ipcRenderer.on("team:preset",(_e,p)=>cb(p)),
  onStatus:cb=>ipcRenderer.on("team:status",(_e,st)=>cb(acceptTeamState(st))),
});


contextBridge.exposeInMainWorld("trainingApi",{
  context:()=>ipcRenderer.invoke("training:context"),
  open:tab=>ipcRenderer.invoke("training:open",tab),
  onTarget:cb=>ipcRenderer.on("training:target",(_e,id)=>cb(id)),
});
contextBridge.exposeInMainWorld("guildApi",{
  get:()=>ipcRenderer.invoke("guild:get"),
  invite:(fromId,toId)=>ipcRenderer.invoke("guild:invite",{fromId,toId}),
  answer:(petId,invite,accept)=>ipcRenderer.invoke("guild:answer",{petId,invite,accept}),
});

contextBridge.exposeInMainWorld("towerApi",{breath:(id,diff,repeat)=>ipcRenderer.invoke("tower:breath",id,diff,!!repeat),breathQuota:id=>ipcRenderer.invoke("tower:breathQuota",id),breathStop:id=>ipcRenderer.invoke("tower:breathStop",id),treasure:(id,req)=>ipcRenderer.invoke("tower:treasure",id,req), treasureReset: () => ipcRenderer.invoke("tower:treasureReset"), treasureParty: (id, members) => ipcRenderer.invoke("tower:treasureParty", id, members),get:()=>ipcRenderer.invoke("tower:get"),quota:id=>ipcRenderer.invoke("tower:quota",id),start:req=>ipcRenderer.invoke("tower:start",req),stop:ids=>ipcRenderer.invoke("tower:stop",ids)});

contextBridge.exposeInMainWorld("soloApi",{get:()=>ipcRenderer.invoke("solo:get"),select:id=>ipcRenderer.invoke("solo:select",id),start:req=>ipcRenderer.invoke("solo:start",req),onStatus:cb=>ipcRenderer.on("team:status",(_e,state)=>cb(state))});

contextBridge.exposeInMainWorld("nativeTargetsApi",{get:petId=>ipcRenderer.invoke("training:targets",{method:"get",petId,groupId:teamGroup}),set:(petId,mapId,monsters)=>ipcRenderer.invoke("training:targets",{method:"set",petId,mapId,monsters,groupId:teamGroup})});
