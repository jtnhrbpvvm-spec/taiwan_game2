"use strict";
// 只接受目前使用中桌寵的同名、同公會邀請；陌生人的邀請仍手動確認。
module.exports=function guildAuto({pets,isQuitting=()=>false}){
  let busy=false;const attempted=new WeakMap();
  async function read(){return Promise.all([...pets.values()].map(async pet=>{
    try{return {pet,...await pet.guildCall("get"),...pet.info()};}catch{return {pet,ready:false,...pet.info()};}
  }));}
  async function tick(){
    if(busy||isQuitting()||!pets.size)return;busy=true;
    try{
      const rows=await read();
      for(const row of rows){
        if(isQuitting())return;
        const {pet,invite}=row;
        if(pets.get(row.accountId)!==pet||row.status!=="ingame"||!row.ready||row.info||!invite)continue;
        const inviter=rows.find(p=>p.pet!==pet&&p.status==="ingame"&&p.ready&&p.character===invite.from&&p.info?.name===invite.guild&&pets.get(p.accountId)===p.pet);
        if(!inviter)continue;
        const token=JSON.stringify([row.character,invite.from,invite.guild,invite.at]);
        if(attempted.get(pet)===token)continue;
        attempted.set(pet,token);
        const result=await pet.guildCall("answer",{invite,accept:true});
        if(result?.ready===false||/操作進行中/.test(result?.error||"")){attempted.delete(pet);continue;}
        if(result?.accepted)pet.log?.("公會：已自動接受「"+invite.from+"」的邀請，加入「"+invite.guild+"」");
        else pet.log?.("公會：自動接受尚未完成（"+(result?.error||"伺服器未確認")+"），可在公會頁手動重試");
      }
    }finally{busy=false;}
  }
  return {tick};
};
