const { contextBridge, ipcRenderer } = require("electron");

// 組隊練功視窗（ui/team.html）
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
