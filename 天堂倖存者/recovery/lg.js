// ===== 天堂舊版開始畫面（640×480 年代，繁中字）：登入 → 選角色 → 創角色 =====
// 網址加 ?ui=new 可改回新版（韓文）介面
if(/[?&]ui=new/.test(location.search)){document.write('<script src="lg_new.js"><\/script>');}
else(function(){
const A='assets/old/';
const BASE={str:8,dex:12,con:12,wis:12,cha:9,int:12},BONUS=10,MAXS=18;
const SL=[['str','力量'],['dex','敏捷'],['con','體質'],['wis','精神'],['cha','魅力'],['int','智力']];
// [職業名, 圖示, 選中圖示, 可玩, 代號, 站姿圖(男,女), 初始能力值, 可分配點數]
const B1=(a,b,c,d,e,f)=>({str:a,dex:b,con:c,wis:d,cha:e,int:f});
const CLS=[['王族',107,108,1,'royal',[139,164],B1(13,10,10,11,13,10),8],['騎士',111,112,1,'knight',[214,239],B1(16,12,14,9,12,8),4],['妖精',109,110,1,'elf',[333,189],B1(11,12,12,12,9,12),7],['法師',113,114,1,'mage',[363,622],B1(8,7,12,12,8,12),16],['黑暗妖精',804,805,0,'darkelf',[830,855],B1(12,15,8,10,9,11),10],['龍騎士','7138c','7139c',0,'dk',null,B1(13,11,14,12,8,11),6],['幻術師','7140c','7141c',0,'ill',null,B1(11,10,12,12,8,12),10],['戰士','7707c','7708c',0,'warrior',null,B1(16,12,14,9,12,8),4]];
const CBYKEY={};CLS.forEach(c=>CBYKEY[c[4]]=c);
const INTRO={
 '王族':['領導血盟的統率者。\n近戰能力出色，並能以威望號召同伴，是團隊中的指揮官。','可用武器：弓、單手弓、劍、雙手劍、匕首、單手矛、長矛、法杖、雙手法杖、單手鈍器、雙手鈍器'],
 '騎士':['身穿重甲的近戰戰士。\n擁有最高的生命與防禦，擅長正面抵擋敵人的攻擊。','可用武器：弓、單手弓、劍、雙手劍、匕首、單手矛、長矛、法杖、單手鈍器、雙手鈍器'],
 '妖精':['生活在妖精森林的種族，是天生的弓箭手。\n擅長以弓箭從遠處攻擊敵人，並能學習精靈魔法，施展屬性魔法與輔助魔法。\n體力與防禦較低，要靠距離與魔法保護自己。','可用武器：弓、單手弓、劍、雙手劍、匕首、單手矛、長矛、法杖、單手鈍器、雙手鈍器\n魔法：精靈魔法'],
 '法師':['精通魔法的智者。\n護盾與魔法傷害出眾，但生命與防禦較低。','可用武器：弓、單手弓、劍、匕首、單手矛、長矛、法杖、雙手法杖、單手鈍器'],
 '黑暗妖精':['潛伏在暗處的妖精一族。\n擅長雙刀與暗黑魔法，行動敏捷。','目前還不能玩。'],
 '龍騎士':['能借用龍之力量的戰士。\n擁有強大的攻擊技能。','目前還不能玩。'],
 '幻術師':['運用幻術與記憶魔法的職業。\n能以特殊的魔法干擾敵人。','目前還不能玩。'],
 '戰士':['以力量為主的近戰職業。\n擅長揮舞巨大的武器，攻擊力出眾。','目前還不能玩。']};
const SW=640,SH=520;
let MALE=null;try{MALE={gfx:DATA.player.gfx,shadow:DATA.player.shadow,acts:DATA.player.acts};}catch(e){}

const css=document.createElement('style');
css.textContent=`
#lg{position:fixed;inset:0;background:#000;z-index:60;overflow:hidden;user-select:none;font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif}
#lgS{position:absolute;left:50%;top:50%;width:${SW}px;height:${SH}px;margin:-${SH/2}px 0 0 -${SW/2}px;background:#000;overflow:hidden}
#lg .lgi{position:absolute;display:block;-webkit-user-drag:none}
#lg .lgb{cursor:pointer}
#lg .lgt{position:absolute;color:#f1e3b8;font-size:12px;line-height:17px;text-shadow:1px 1px 0 #000,-1px 1px 0 #000,1px -1px 0 #000,-1px -1px 0 #000;white-space:nowrap;pointer-events:none}
#lg .lgin{position:absolute;background:transparent;border:0;border-bottom:1px solid #8a7a5080;outline:0;color:#f4e9c8;font:13px "Noto Sans TC","Microsoft JhengHei",sans-serif;padding:0 3px;box-sizing:border-box}
#lg .lgdim{position:absolute;left:0;top:0;width:${SW}px;height:${SH}px;background:rgba(0,0,0,.55)}
#lg .lgml{position:absolute;color:#3a2a14;font-size:13px;line-height:21px;text-align:center;display:flex;align-items:center;justify-content:center;white-space:pre-line}
#lg canvas{position:absolute;image-rendering:pixelated;pointer-events:none}
#lg .lgst{position:absolute;color:#f1e3b8;font-size:12px;text-align:center;width:24px;line-height:16px;text-shadow:1px 1px 0 #000}
#lg .lgsl{position:absolute;width:132px;height:292px;cursor:pointer}
`;
document.head.appendChild(css);

const root=document.createElement('div');root.id='lg';root.style.display='none';
root.innerHTML='<div id="lgS"></div>';document.body.appendChild(root);
const S=root.firstChild;
// 手機直立：640×520 的舊版畫面不縮成一小條，而是放大到手指點得到，再用手指拖曳平移（電腦與手機橫向不變）
const TCH=/[?&]touch=1/.test(location.search)||('ontouchstart' in window)||navigator.maxTouchPoints>0;
const PTV=()=>TCH&&innerHeight>innerWidth;
let V={k:0,cx:SW/2,cy:SH/2,scr:''};
function fit(){
  const fk=Math.min(innerWidth/SW,innerHeight/SH);
  if(!PTV()){S.style.transform='scale('+fk+')';return;}
  const k=Math.max(V.k||fk,fk),hx=innerWidth/2/k,hy=innerHeight/2/k;
  const cx=SW<=2*hx?SW/2:Math.max(hx,Math.min(SW-hx,V.cx)),cy=SH<=2*hy?SH/2:Math.max(hy,Math.min(SH-hy,V.cy));
  V.cx=cx;V.cy=cy;S.style.transform='scale('+k+') translate('+(SW/2-cx)+'px,'+(SH/2-cy)+'px)';}
function view(scr,k,cx,cy,force){if(V.scr===scr&&!force){fit();return;}V={k,cx,cy,scr};fit();}
addEventListener('resize',fit);fit();
{let pan=null,moved=false;
 root.addEventListener('touchstart',e=>{if(!PTV()||e.touches.length!==1)return;const t=e.touches[0];pan={x:t.clientX,y:t.clientY,cx:V.cx,cy:V.cy};moved=false;},{passive:true});
 root.addEventListener('touchmove',e=>{if(!pan)return;const t=e.touches[0],dx=t.clientX-pan.x,dy=t.clientY-pan.y;if(!moved&&Math.hypot(dx,dy)<10)return;moved=true;const k=Math.max(V.k||0,Math.min(innerWidth/SW,innerHeight/SH));V.cx=pan.cx-dx/k;V.cy=pan.cy-dy/k;fit();e.preventDefault();},{passive:false});
 root.addEventListener('touchend',()=>{pan=null;setTimeout(()=>{moved=false;},60);},{passive:true});
 root.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();}},true);
 // 滑鼠也能拖（電腦上的手機版預覽用）
 let md=null;
 root.addEventListener('mousedown',e=>{if(!PTV()||e.button!==0||(e.target.closest&&e.target.closest('input')))return;md={x:e.clientX,y:e.clientY,cx:V.cx,cy:V.cy};moved=false;});
 window.addEventListener('mousemove',e=>{if(!md)return;const dx=e.clientX-md.x,dy=e.clientY-md.y;if(!moved&&Math.hypot(dx,dy)<10)return;moved=true;const k=Math.max(V.k||0,Math.min(innerWidth/SW,innerHeight/SH));V.cx=md.cx-dx/k;V.cy=md.cy-dy/k;fit();});
 window.addEventListener('mouseup',()=>{if(md){md=null;setTimeout(()=>{moved=false;},60);}});}

function E(tag,cls,x,y,par){const e=document.createElement(tag);if(cls)e.className=cls;e.style.position='absolute';e.style.left=x+'px';e.style.top=y+'px';(par||S).appendChild(e);return e;}
function I(id,x,y,par){const e=E('img','lgi',x,y,par);e.src=A+id+'.png';e.draggable=false;return e;}
function T(txt,x,y,par,css){const e=E('div','lgt',x,y,par);e.textContent=txt;if(css)e.style.cssText+=css;return e;}
function B(ids,x,y,fn,par){
  const e=I(ids[0],x,y,par);e.classList.add('lgb');
  e.style.filter='drop-shadow(1px 1px 0 #000) drop-shadow(0 0 2px #000)';
  const base='drop-shadow(1px 1px 0 #000) drop-shadow(0 0 2px #000)';
  const s=k=>{e.style.filter=k?base+' brightness(1.35) saturate(1.2)':base;};   // 滑過去只變亮，不換圖（原版 h 圖的字不一樣）
  e.onmouseenter=()=>s(1);e.onmouseleave=()=>s(0);e.onmousedown=()=>s(1);e.onmouseup=()=>s(1);
  e.onclick=ev=>{ev.stopPropagation();fn&&fn(ev);};return e;
}
const OK=(x,y,fn,p)=>B([820,'820h','820h'].map((v,i)=>i?v:'820c'),x,y,fn,p);
const NO=(x,y,fn,p)=>B(['822c','822h','822h'],x,y,fn,p);
function bg(id,rest){const b=E('div','',0,0);b.style.cssText+=`width:${SW}px;height:480px;background:#000`;I(id,0,0);}
let anims=[];let animT=0;
let figT=0,figs=[];
function stopAnim(){if(animT)clearInterval(animT);animT=0;anims=[];if(figT)clearInterval(figT);figT=0;figs=[];}
const SPIMG={};
function spImg(g,n){const k=g+'-'+n;if(!SPIMG[k]){const im=new Image();im.src='assets/'+g+'/'+k+'.png';SPIMG[k]=im;}return SPIMG[k];}
// 沒有原版選角站姿圖的職業（龍騎士、幻術師）：用遊戲內的角色待機動作放大顯示
function spriteFig(x,y,key,sex,sel){
  const d=(typeof CLSDATA!=='undefined')&&CLSDATA[key]&&CLSDATA[key][sex?'F':'M'];
  const c=E('canvas','',x-64,y);c.width=260;c.height=277;c.style.width='260px';c.style.height='277px';c.style.pointerEvents='none';
  if(!d)return c;
  const g=d.gfx,m=CLSMETA[g],items=d.acts.idle.seq.filter(q=>q[2]>0);
  sel.sp=t=>{
    const q=items[t%items.length],file=q[0]+4,mm=m[file];if(!mm)return;
    const im=spImg(g,file);if(!im.complete||!im.naturalWidth)return;
    const cx=c.getContext('2d');cx.clearRect(0,0,260,277);cx.imageSmoothingEnabled=true;
    const f=Math.min(q[1],mm.frames-1),sx=(f%mm.cols)*mm.cellW,sy=Math.floor(f/mm.cols)*mm.cellH,k=2.2;
    cx.drawImage(im,sx,sy,mm.cellW,mm.cellH,Math.round(130-mm.cellW*k/2),Math.round(240-mm.cellH*k),mm.cellW*k,mm.cellH*k);
  };
  figs.push([c,sel]);startFigT();return c;
}
function startFigT(){if(!figT){let t=0;figT=setInterval(()=>{t++;for(const [im,sl] of figs){if(sl.nr)im.src=A+'n'+(sl.nr[0]+t%(sl.nr[1]-sl.nr[0]+1))+'.png';else if(sl.sp)sl.sp(t);else im.src=A+'f'+((sl.v?sl.b1:sl.b0)+t%12)+'.png';}},130);}}
const NEWFIG={dk:[[881,905],[938,965]],ill:[[996,1036],[1099,1125]]};   // 新版選角用的人物圖（160×270，龍騎士、幻術師）
function fig(x,y,sel,sex,key){
  if(NEWFIG[key]){const r=NEWFIG[key][sex?1:0];const e=I('n'+r[0],x-14,y);e.style.pointerEvents='none';e.style.mixBlendMode='screen';sel.nr=r;figs.push([e,sel]);startFigT();return e;}
  const k=CBYKEY[key||'elf'];
  if(!k[5])return spriteFig(x,y,key,sex,sel);
  const b0=k[5][sex?1:0],b1=b0+12;const e=I('f'+b0,x,y);e.style.pointerEvents='none';e.style.mixBlendMode='screen';sel.b0=b0;sel.b1=b1;figs.push([e,sel]);startFigT();return e;}
function clear(){S.innerHTML='';stopAnim();const q=document.getElementById('lgP');if(q)q.remove();}
function showChar(x,y,sc){
  const c=E('canvas','',x,y);c.width=100;c.height=100;c.style.width=(100*sc)+'px';c.style.height=(100*sc)+'px';
  anims.push(c.getContext('2d'));
  if(!animT)animT=setInterval(()=>{if(window.__lgChar)for(const g of anims)window.__lgChar(g,4);},70);
  return c;
}

// ---------- 帳號資料（存在這台電腦的瀏覽器裡） ----------
const DB={get(){try{return JSON.parse(localStorage.getItem('l1s_accts')||'{}')||{};}catch(e){return{};}},set(o){try{localStorage.setItem('l1s_accts',JSON.stringify(o));}catch(e){}}};
let acct='',selIdx=0;
const hash=s=>{let h=5381;for(const c of s)h=((h<<5)+h+c.charCodeAt(0))|0;return String(h);};
const srv=()=>!!(window.CLOUD&&CLOUD.mode==='server');
function chars(){if(srv())return CLOUD.chars;const d=DB.get();return (d[acct]&&d[acct].chars)||[];}
function wipeChar(name){try{const suf='@'+acct+'@'+name;for(const k of Object.keys(localStorage))if(k.endsWith(suf))localStorage.removeItem(k);}catch(e){}}   // 清掉這個名字留下的所有存檔（避免新角色撿到同名舊角色的東西）
function saveChars(c){const d=DB.get();d[acct]=d[acct]||{};d[acct].chars=c;DB.set(d);}

// ---------- 訊息視窗（原版羊皮紙 811） ----------
function msg(text,ok,cancel,inputs){
  const dim=E('div','lgdim',0,0);
  const w=E('div','',170,150,dim);w.style.cssText+='width:300px;height:190px';
  const fr=I(50,0,0,w);fr.style.width='300px';fr.style.height='190px';
  const l=E('div','lgml',24,20,w);l.style.cssText+='width:252px;height:'+(inputs?'50px':'100px')+';color:#f1e3b8;text-shadow:1px 1px 0 #000';l.textContent=text;
  const ins=[];
  if(inputs)inputs.forEach((p,i)=>{const f=E('input','lgin',75,76+i*26,w);f.style.cssText+='width:150px;height:20px;background:transparent';f.type=p.pw?'password':'text';f.placeholder=p.ph||'';f.maxLength=p.max||16;ins.push(f);});
  const pv=Object.assign({},V);if(PTV())view('msg',1.3,320,250,true);
  const pp=document.getElementById('lgP');if(pp)pp.style.display='none';
  const close=()=>{dim.remove();if(pp)pp.style.display='';if(PTV()){V=pv;fit();}};
  const go=()=>{const v=ins.map(f=>f.value);close();ok&&ok(v);};
  const by=146;
  if(cancel){OK(52,by,go,w);NO(178,by,()=>{close();},w);}else OK(115,by,go,w);
  if(ins[0])setTimeout(()=>ins[0].focus(),30);
  dim.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go();}else if(e.key==='Escape'&&cancel)close();};
  dim.tabIndex=-1;if(!ins[0])dim.focus();
  return {set:t=>{l.textContent=t;},alive:()=>dim.isConnected,close};
}

// ---------- 1. 登入畫面 ----------
let AGREED=false;
const DISC_TXT=['《天堂倖存者v1.1》是一項以人工智慧（AI）輔助開發的遊戲研究與技術實驗專案。','本專案以經典遊戲《天堂》為研究與致敬對象，透過 AI 技術進行遊戲機制分析、資料研究、程式開發及玩法設計，嘗試探索人工智慧在遊戲開發領域的應用。','一、原作智慧財產權聲明：本專案所涉及之《天堂》原作名稱、角色設定、怪物形象、遊戲素材、圖像、音樂、音效及其他相關智慧財產權，均歸屬於原著作權人及合法權利人所有。本專案不主張擁有上述原作內容之著作權或其他智慧財產權，亦不代表原廠官方立場。','二、專案性質聲明：《天堂倖存者v1.1》為獨立研究與實驗性開發專案，並非《天堂》原廠官方推出、營運或授權之產品。本專案之遊戲程式、系統架構、玩法設計及 AI 輔助開發成果，應依各自實際創作及權利歸屬認定。','三、使用與發布聲明：本專案以技術研究、學習及遊戲設計實驗為目的發布，不代表取得原作素材之使用、重製、散布或公開傳輸授權。如涉及原作素材之使用，仍應遵守相關著作權法令及權利人之授權規範。','四、權利尊重聲明：我們尊重原作開發團隊及所有智慧財產權人的創作成果，並感謝經典《天堂》帶給玩家的回憶。《天堂倖存者v1.1》是一場由 AI 輔助、由玩家創意出發的遊戲開發實驗。本專案與《天堂》原廠及其權利人並無官方隸屬或合作關係。'];
// 聲明書：進入帳號密碼畫面前先顯示，同意才能繼續（每次開啟遊戲顯示一次）
function disclaimer(){
  clear();I(310,0,0);
  if(PTV())view('disc',Math.min(innerWidth/450,innerHeight/490*1.0)*0.98,320,260,true);
  const dim=E('div','lgdim',0,0);dim.style.background='rgba(0,0,0,.7)';
  const w=E('div','',95,18,dim);w.style.cssText+='width:450px;height:484px';
  const fr=I(50,0,0,w);fr.style.width='450px';fr.style.height='484px';
  const t=E('div','',0,26,w);t.style.cssText+='width:450px;text-align:center;color:#ffd96a;text-shadow:1px 1px 0 #000;font-size:16px;font-weight:bold;line-height:22px';t.textContent='《天堂倖存者v1.1》專案聲明暨智慧財產權公告';
  const b=E('div','',34,62,w);b.style.cssText+='width:382px;height:340px;overflow-y:auto;color:#f1e3b8;text-shadow:1px 1px 0 #000;font-size:12.5px;line-height:19px;text-align:left;touch-action:pan-y;-webkit-overflow-scrolling:touch;padding-right:6px;box-sizing:border-box';
  b.innerHTML=DISC_TXT.map(x=>'<p style="margin:0 0 9px">'+x+'</p>').join('');
  for(const ev of ['touchstart','touchmove','mousedown'])b.addEventListener(ev,e=>e.stopPropagation(),{passive:true});
  const h=T('請閱讀以上聲明，並選擇是否同意。',0,410,w,'width:450px;text-align:center;color:#c9b985');
  const bt=(x,txt,fn)=>{const d=E('div','lgb',x,430,w);d.style.cssText+='width:110px;height:30px;line-height:28px;text-align:center;font-size:15px;font-weight:bold;color:#f3d98b;text-shadow:1px 1px 0 #000;border:1px solid #b79a55;border-radius:3px;background:rgba(0,0,0,.45);box-sizing:border-box';d.textContent=txt;d.onmouseenter=()=>d.style.background='rgba(120,90,30,.55)';d.onmouseleave=()=>d.style.background='rgba(0,0,0,.45)';d.onclick=e=>{e.stopPropagation();fn();};};
  bt(90,'同意',()=>{AGREED=true;login();});
  bt(250,'不同意',()=>{try{window.close();}catch(e){}location.href='about:blank';});
}
function login(){
  if(!AGREED){disclaimer();return;}
  clear();{const lk=Math.min(Math.max(innerHeight/476,1.6),innerWidth/200),hy=innerHeight/2/lk;view('login',lk,495,Math.max(hy,Math.min(346,478-hy)));}
  I(310,0,0);I('accn',398,282);
  if(PTV()){   // 手機版：把原版左邊的布告欄搬到登入框上方
    const k=206/216,bd=E('div','',392,10);bd.style.cssText+=`width:206px;height:${Math.round(270*k)}px;background:url(${A}310.png) -${Math.round(12*k)}px -${Math.round(34*k)}px/${Math.round(640*k)}px auto no-repeat;pointer-events:none`;
    const tx=E('div','',22,24,bd);tx.style.cssText+='width:162px;height:200px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#f3e3b0;text-shadow:1px 1px 0 #000,-1px 1px 0 #000;background:rgba(0,0,0,.35)';
    tx.innerHTML='<div style="font-size:12px;line-height:16px">歡迎來到</div><div style="font-size:16px;font-weight:bold;line-height:22px;color:#ffd96a">天堂倖存者v1.1</div><div style="font-size:10.5px;line-height:15px;margin-top:5px;color:#8fd0ff">第一次玩：<br>請先按下方「申請帳號」，<br>設定帳號與密碼後再登入。</div><div style="font-size:10.5px;line-height:15px;margin-top:6px;color:#ffd9a0">遊戲持續更新中，平衡、<br>強化與弱化會隨時調整，<br>不合理的狀態會即時修正。</div>';
  }
  else{   // 電腦版：在原版左邊的布告欄上寫提醒
    const tx=E('div','',34,80);tx.style.cssText+='width:162px;height:200px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#8fd0ff;text-shadow:1px 1px 0 #000,-1px 1px 0 #000;pointer-events:none';
    tx.innerHTML='<div style="font-size:12px;line-height:16px">歡迎來到</div><div style="font-size:17px;font-weight:bold;line-height:23px;color:#5fb4ff">天堂倖存者v1.1</div><div style="font-size:11.5px;line-height:17px;margin-top:6px;color:#9fd8ff">第一次玩：<br>請先按右下「申請帳號」，<br>設定帳號與密碼後再登入。</div><div style="font-size:11.5px;line-height:17px;margin-top:8px;color:#ffd9a0">遊戲持續更新中，平衡、<br>強化與弱化會隨時調整，<br>不合理的狀態會即時修正。</div>';
  }
  let last='';try{last=localStorage.getItem('l1s_lastacct')||'';}catch(e){}
  const idI=E('input','lgin',476,291);idI.style.width='92px';idI.style.height='18px';idI.maxLength=14;idI.value=last;idI.autocomplete='off';
  const pwI=E('input','lgin',476,316);pwI.style.width='92px';pwI.style.height='18px';pwI.type='password';pwI.maxLength=16;
  // 人數已滿：停在「排隊中」視窗，每 5 秒用排隊號碼牌回報一次，輪到就直接進去（不用自己再按登入、不用重新輸入密碼）
  const queueWait=(id,pw,first,after,qt0,pos0,on0,cap0)=>{
    const pos=t=>{const m=/第\s*(\d+)\s*位/.exec(t||'');return m?m[1]:'?';};
    const t0=Date.now();
    const txt=(p,on,cap)=>{const s=Math.round((Date.now()-t0)/1000),mm=Math.floor(s/60),ss=s%60;
      return '人數過多，排隊中…\n您目前排在第 '+p+' 位'+(on!=null&&cap?'（線上 '+on+'／'+cap+' 人）':'')+'\n已等待 '+(mm?mm+' 分 ':'')+ss+' 秒，輪到會自動進入遊戲。\n請不要關閉畫面；要放棄請按「取消」。';};
    let qt=qt0||'',p=pos0||pos(first),on=on0,cap=cap0;
    const m=msg(txt(p,on,cap),null,true);
    const tick=setInterval(()=>{if(!m.alive()){clearInterval(tick);return;}m.set(txt(p,on,cap));},1000);
    const loop=async()=>{
      for(;;){
        await new Promise(r=>setTimeout(r,5000));
        if(!m.alive()){clearInterval(tick);return;}
        try{
          if(qt){const r=await CLOUD.queue(qt);if(r.done){clearInterval(tick);m.close();await after();return;}if(r.pos)p=r.pos;on=r.online;cap=r.cap;qt=r.qt||qt;continue;}
          await CLOUD.login(id,pw);clearInterval(tick);m.close();await after();return;   // 沒有號碼牌（舊伺服器）：照舊重新登入
        }catch(e){
          if(!m.alive()){clearInterval(tick);return;}
          if(e.code==='q_expired'){qt='';try{await CLOUD.login(id,pw);clearInterval(tick);m.close();await after();return;}catch(e2){if(e2.code==='server_full'){qt=e2.qt||'';p=e2.pos||pos(e2.message);on=e2.online;cap=e2.cap;continue;}e=e2;}}   // 號碼牌過期（例如電腦睡著）：重新排
          if(e.code==='server_full'){qt=e.qt||qt;p=e.pos||pos(e.message);on=e.online;cap=e.cap;continue;}
          if(e.code==='network'||e.status>=500&&e.code!=='maintenance'){continue;}   // 連線不穩：繼續等，名次保留 30 秒
          clearInterval(tick);m.close();msg(e.message||'登入失敗');return;
        }
      }
    };
    loop();
  };
  const doLogin=async()=>{
    const id=idI.value.trim(),pw=pwI.value;
    if(!/^[A-Za-z0-9_]{2,14}$/.test(id)){msg('帳號請輸入 2～14 個\n英文字母或數字。');return;}
    if(!pw){msg('請輸入密碼。');return;}
    if(window.CLOUD){try{await CLOUD.ready;}catch(e){}}
    if(window.CLOUD&&CLOUD.online&&!srv()){let ok=false;try{ok=await CLOUD.recheck();}catch(e){}if(!ok){msg('目前連不上伺服器\n（伺服器忙碌或正在更新）\n請稍等幾秒再按一次登入。\n你的角色都在伺服器上，不會不見。');return;}}   // 連線版絕不切成單機（以前會顯示空的角色欄）
    if(srv()){
      const after=async()=>{acct=CLOUD.user;try{localStorage.setItem('l1s_lastacct',acct);}catch(e){}try{await CLOUD.refreshChars();}catch(e){msg(e.message);return;}selIdx=0;select();};
      try{await CLOUD.login(id,pw);await after();}
      catch(e){
        if(e.code==='no_account'){msg('帳號「'+id+'」不存在。\n第一次玩請先按「申請帳號」，\n設定帳號與密碼後再登入。');pwI.value='';return;}   // 【V009_r7c】不再自動建立帳號：要先申請
        if(e.code==='server_full'){queueWait(id,pw,e.message,after,e.qt,e.pos,e.online,e.cap);return;}
        msg(e.message||'登入失敗');pwI.value='';return;}
      return;
    }
    const d=DB.get();
    if(!d[id]){msg('帳號「'+id+'」不存在。\n第一次玩請先按「申請帳號」，\n設定帳號與密碼後再登入。');pwI.value='';return;}   // 單機版也一樣：先申請帳號
    if(d[id].pw!==hash(pw)){msg('密碼錯誤，\n請重新輸入。');pwI.value='';return;}
    acct=id;try{localStorage.setItem('l1s_lastacct',id);}catch(e){}
    selIdx=0;select();
  };
  B(['53c','53h','53h'],398,358,doLogin);
  B(['57c','57h','57h'],498,358,()=>msg('要結束遊戲嗎？',()=>{try{window.close();}catch(e){}location.href='about:blank';},true));
  B(['65c','65h','65h'],398,384,()=>msg('變更密碼',async v=>{
    if(srv()){const id=idI.value.trim();if(!/^[A-Za-z0-9_]{2,14}$/.test(id)){msg('請先在上面輸入帳號。');return;}if(!v[1]){msg('新密碼不可空白。');return;}try{await CLOUD.changePassword(id,v[0],v[1]);msg('密碼已變更。');}catch(e){msg(e.message||'變更失敗');}return;}
    const d=DB.get(),id=idI.value.trim();
    if(!d[id]){msg('找不到這個帳號。');return;}
    if(d[id].pw!==hash(v[0])){msg('舊密碼錯誤。');return;}
    if(!v[1]){msg('新密碼不可空白。');return;}
    d[id].pw=hash(v[1]);DB.set(d);msg('密碼已變更。');
  },true,[{pw:1,ph:'舊密碼'},{pw:1,ph:'新密碼'}]));
  // 【V009_r7c】申請帳號：輸入帳號、密碼、再輸入一次密碼；申請成功直接登入
  {const ab=E('div','lgb',498,384);ab.textContent='申請帳號';
    ab.style.cssText+='width:96px;height:26px;line-height:26px;text-align:center;font:bold 15px "DFKai-SB","BiauKai","標楷體","Microsoft JhengHei",serif;letter-spacing:3px;color:#e9d39a;text-shadow:1px 1px 0 #000,0 0 3px #000,0 0 6px rgba(0,0,0,.8);cursor:pointer';
    ab.onmouseenter=()=>ab.style.filter='brightness(1.35)';ab.onmouseleave=()=>ab.style.filter='';
    ab.onclick=ev=>{ev.stopPropagation();applyDlg(idI.value.trim());};}
  const applyDlg=pre=>{
    const dim=E('div','lgdim',0,0);
    const w=E('div','',170,120,dim);w.style.cssText+='width:300px;height:250px';
    const fr=I(50,0,0,w);fr.style.width='300px';fr.style.height='250px';
    const tt=E('div','lgml',24,18,w);tt.style.cssText+='width:252px;height:44px;color:#f1e3b8;text-shadow:1px 1px 0 #000;text-align:center';tt.textContent='申請新帳號\n帳號：2～14 個英文字母或數字';tt.style.whiteSpace='pre-line';
    const mk=(y,ph,pw,max)=>{const lb=E('div','lgt',30,y+2,w);lb.style.cssText+='width:70px;color:#e9d39a;text-shadow:1px 1px 0 #000;font-size:13px';lb.textContent=ph;const f=E('input','lgin',100,y,w);f.style.cssText+='width:160px;height:20px;background:rgba(0,0,0,.35)';f.type=pw?'password':'text';f.maxLength=max;f.autocomplete='off';return f;};
    const uI=mk(74,'遊戲帳號',0,14),p1=mk(102,'密碼',1,16),p2=mk(130,'確認密碼',1,16);uI.value=pre&&/^[A-Za-z0-9_]{2,14}$/.test(pre)?pre:'';
    const er=E('div','lgt',24,158,w);er.style.cssText+='width:252px;text-align:center;color:#ff9a7a;text-shadow:1px 1px 0 #000;font-size:12px';
    const pv=Object.assign({},V);if(PTV())view('apply',1.3,320,250,true);
    const pp=document.getElementById('lgP');if(pp)pp.style.display='none';
    const close=()=>{dim.remove();if(pp)pp.style.display='';if(PTV()){V=pv;fit();}};
    let busy=false;
    const go=async()=>{if(busy)return;const id=uI.value.trim(),a=p1.value,b=p2.value;er.textContent='';
      if(!/^[A-Za-z0-9_]{2,14}$/.test(id)){er.textContent='帳號請輸入 2～14 個英文字母或數字';return;}
      if(a.length<4){er.textContent='密碼至少 4 個字';return;}
      if(a!==b){er.textContent='兩次輸入的密碼不一樣';p2.value='';return;}
      idI.value=id;
      if(window.CLOUD){try{await CLOUD.ready;}catch(e){}}
      if(window.CLOUD&&CLOUD.online&&!srv()){let ok=false;try{ok=await CLOUD.recheck();}catch(e){}if(!ok){er.textContent='目前連不上伺服器，請稍等幾秒再試';return;}}
      if(srv()){busy=true;er.textContent='申請中…';
        const after=async()=>{acct=CLOUD.user;try{localStorage.setItem('l1s_lastacct',acct);}catch(e){}try{await CLOUD.refreshChars();}catch(e){msg(e.message);return;}selIdx=0;select();};
        try{await CLOUD.register(id,a);close();msg('帳號「'+id+'」申請完成！',()=>{after();});}
        catch(e){busy=false;if(e.code==='server_full'){close();msg('帳號「'+id+'」申請完成！\n目前人數已滿，接下來會排隊。',()=>queueWait(id,a,e.message,after,e.qt,e.pos,e.online,e.cap));return;}er.textContent=e.message||'申請失敗';}
        return;}
      const d=DB.get();if(d[id]){er.textContent='這個帳號已經有人用了';return;}
      d[id]={pw:hash(a),chars:[]};DB.set(d);close();
      msg('帳號「'+id+'」申請完成！',()=>{acct=id;try{localStorage.setItem('l1s_lastacct',id);}catch(e){}selIdx=0;select();});};
    OK(52,196,go,w);NO(178,196,close,w);
    uI.onkeydown=e=>{if(e.key==='Enter')p1.focus();};p1.onkeydown=e=>{if(e.key==='Enter')p2.focus();};p2.onkeydown=e=>{if(e.key==='Enter')go();};
    setTimeout(()=>(uI.value?p1:uI).focus(),50);
  };
  idI.onkeydown=e=>{if(e.key==='Enter')pwI.focus();};
  pwI.onkeydown=e=>{if(e.key==='Enter')doLogin();};
  setTimeout(()=>(last?pwI:idI).focus(),50);
  try{const rq=sessionStorage.getItem('l1s_requeue');if(rq){sessionStorage.removeItem('l1s_requeue');setTimeout(()=>msg(rq),300);}}catch(e){}   // 【V008_r12】
   try{if(sessionStorage.getItem('l1s_idlekick')){sessionStorage.removeItem('l1s_idlekick');setTimeout(()=>msg('您在村莊閒置超過 5 分鐘，\n已自動登出（進度已存檔）。\n要繼續玩請重新登入。'),300);}}catch(e){}
  if(window.CLOUD&&!CLOUD._shown){CLOUD._shown=true;CLOUD.ready.then(async()=>{if(CLOUD.resumeMsg){const t=CLOUD.resumeMsg;CLOUD.resumeMsg='';setTimeout(()=>msg(t),300);}if(CLOUD.mode==='server'&&CLOUD.resumed&&CLOUD.user){try{await CLOUD.refreshChars();acct=CLOUD.user;selIdx=0;select();}catch(e){}}});}   // 已登入過：直接進選角
}

// ---------- 2. 選擇角色（四個拱門） ----------
const SLX=[14,174,334,496],SLN=['100','101','102','103'];
const SLC=['100c','101c','102c','103c'],SLH=['100h','101h','102h','103h'];
function select(){
  if(PTV()){selectPT();return;}
  clear();view('select',0.95,SLX[Math.min(3,selIdx)]+66,260);
  I('105n',0,0);
  const cs=chars();
  if(selIdx>=cs.length)selIdx=Math.max(0,cs.length-1);
  for(let i=0;i<4;i++){
    const c=cs[i];
    if(c){
      const h=E('div','lgsl',SLX[i],0);
      h.onclick=()=>{const t=Date.now();if(i===selIdx&&t-(window.__lastSelClick||0)<600){window.__lastSelClick=0;enter();return;}window.__lastSelClick=t;selIdx=i;select();};   // 點一下選角；0.6 秒內再點同一個＝進入（畫面每次選取都會重畫，瀏覽器的雙擊事件會失效，所以自己算）
      fig(SLX[i],0,{v:i===selIdx},c.sex,c.cls||'elf');
      if(i===selIdx){const r=E('div','',SLX[i]-2,6,S);r.style.cssText+='width:136px;height:266px;border:1px solid #d9b45a;border-radius:70px 70px 6px 6px;pointer-events:none;box-shadow:0 0 10px #d9b45a88 inset';}
    }else{
      const im=I(SLC[i],SLX[i],0);im.classList.add('lgb');
      im.onmouseenter=()=>im.src=A+SLH[i]+'.png';im.onmouseleave=()=>im.src=A+SLC[i]+'.png';
      im.onclick=()=>create();
    }
  }
  const cur=cs[selIdx];
  if(cur){
    const st=cur.stats||BASE;
    const L=(v,x,y)=>T(String(v),x,y,S,'font-size:12px;line-height:16px;color:#f1e3b8');
    L(cur.name,170,296);L('無',170,314);L((CBYKEY[cur.cls||'elf']||CLS[2])[0],170,340);L('中立',170,359);
    L(100,170,396);L(40,170,415);L(10,170,439);
    L(cur.lv||1,405,314);
    ['str','dex','con','wis','cha','int'].forEach((k,i)=>L(st[k],405,349+i*18));
  }
  OK(110,490,()=>enter());
  NO(210,490,()=>login());
  B(['308h','308h','308h'],330,490,()=>{
    if(!cur){msg('請先選擇要刪除的角色。');return;}
    delChar(cur);
  });
  T('點選角色後按「確認」進入遊戲',430,493,S,'color:#a89c78;font-size:12px');
  if(PTV())T('◀ 左右拖曳畫面，可以看其他角色與資料 ▶',60,8,S,'color:#e8c872;font-size:13px');
}
function delChar(cur){
  msg('確定要刪除角色\n「'+cur.name+'」嗎？\n刪除後無法復原。',async()=>{if(srv()){try{await CLOUD.deleteChar(cur.name);wipeChar(cur.name);await CLOUD.refreshChars();}catch(e){msg(e.message||'刪除失敗');return;}selIdx=0;select();return;}const a=chars();const dn=(a[selIdx]||{}).name;a.splice(selIdx,1);saveChars(a);if(dn)wipeChar(dn);selIdx=0;select();},true);
}

// ---------- 手機直立專用選角：一次一個角色，左右滑換人／建立角色 ----------
let ptPg=0;
function selectPT(){
  clear();view('selectpt',0.5,320,260,true);
  const cs=chars();if(selIdx>=cs.length)selIdx=Math.max(0,cs.length-1);
  const canNew=cs.length<4,np=cs.length+(canNew?1:0);
  let pg=Math.min(Math.max(0,selIdx),np-1);
  const H=innerHeight,W=innerWidth;
  const pz=Math.min(1,(W-12)/360),pnH=230*pz,btH=21*1.5+26,hdH=40;
  const archH=Math.max(200,Math.min(420,H-hdH-pnH-btH-40)),k=archH/266,archW=162*k;
  const R=document.createElement('div');R.id='lgP';
  R.style.cssText='position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;background:#000;color:#f1e3b8;font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;touch-action:pan-y;overflow:hidden';
  root.appendChild(R);
  const hd=document.createElement('div');hd.style.cssText=`height:${hdH}px;line-height:${hdH}px;font-size:16px;font-weight:bold;color:#ffd96a;text-shadow:1px 1px 0 #000;flex:none`;R.appendChild(hd);
  const vp=document.createElement('div');vp.style.cssText=`position:relative;width:100%;height:${archH}px;overflow:hidden;flex:none`;R.appendChild(vp);
  const tr=document.createElement('div');tr.style.cssText=`position:absolute;left:0;top:0;height:100%;width:${np*100}%;display:flex;transition:transform .25s ease`;vp.appendChild(tr);
  for(let i=0;i<np;i++){
    const pgd=document.createElement('div');pgd.style.cssText=`width:${100/np}%;height:100%;display:flex;justify-content:center;align-items:flex-start`;tr.appendChild(pgd);
    // 原版拱門：直接取選角背景（105n）的第二個拱門
    const arch=document.createElement('div');arch.style.cssText=`position:relative;flex:none;width:162px;height:266px;zoom:${k};background:url(${A}105n.png) -160px 0 no-repeat;overflow:hidden`;pgd.appendChild(arch);
    const c=cs[i];
    if(c){
      const w=document.createElement('div');w.style.cssText='position:absolute;left:14px;top:0;width:132px;height:292px;pointer-events:none';arch.appendChild(w);
      const f=fig(0,0,{v:i===pg},c.sex,c.cls||'elf');w.appendChild(f);
    }else{
      const im=document.createElement('img');im.src=A+SLC[1]+'.png';im.style.cssText='position:absolute;left:14px;top:0;cursor:pointer';im.draggable=false;arch.appendChild(im);
      im.onmouseenter=()=>im.src=A+SLH[1]+'.png';im.onmouseleave=()=>im.src=A+SLC[1]+'.png';
      arch.style.cursor='pointer';arch.onclick=()=>create();
    }
  }
  // 原版資料框（取自選角畫面的金色花邊），標籤用文字
  const pw=document.createElement('div');pw.style.cssText=`width:${360*pz}px;height:${pnH}px;margin-top:6px;flex:none`;R.appendChild(pw);
  const pn=document.createElement('div');pn.style.cssText=`position:relative;width:360px;height:230px;zoom:${pz};background:url(${A}ptp.png) 0 0/100% 100%`;pw.appendChild(pn);
  const fr=document.createElement('img');fr.src=A+'ptf.png';fr.draggable=false;fr.style.cssText='position:absolute;left:0;top:0;width:360px;height:230px;pointer-events:none';pn.appendChild(fr);
  const tx=document.createElement('div');tx.style.cssText='position:absolute;left:26px;right:26px;top:22px;bottom:22px;display:grid;grid-template-columns:1fr 1fr;column-gap:22px;align-content:space-between;font-size:14px;line-height:20px;text-shadow:1px 1px 0 #000';pn.appendChild(tx);
  const bt=document.createElement('div');bt.style.cssText='display:flex;gap:14px;margin-top:auto;margin-bottom:12px;flex:none;align-items:center';R.appendChild(bt);
  const mk=(ids,fn)=>{const b=B(ids,0,0,fn,bt);b.style.position='static';b.style.zoom='1.5';return b;};
  const bEnter=mk([820,'820h','820h'].map((v,i)=>i?v:'820c'),()=>enter());mk(['822c','822h','822h'],()=>login());const bDel=mk(['308h','308h','308h'],()=>{const c=cs[pg];if(c)delChar(c);});
  const row=(a,b,col)=>`<div style="display:flex;justify-content:space-between"><span style="color:${col||'#e8c872'}">${a}</span><span style="color:#f4ecd0">${b}</span></div>`;
  const upd=()=>{
    const c=cs[pg];tr.style.transform=`translateX(${-pg*100/np}%)`;
    hd.innerHTML=(c?c.name:'建立新角色')+'　<span style="font-size:12px;color:#a89c78;font-weight:normal">'+(pg+1)+' / '+np+'　◀ 左右滑動 ▶</span>';
    if(c){selIdx=pg;const st=c.stats||BASE;
      pw.style.visibility='visible';bEnter.style.display='';bDel.style.display='';
      tx.innerHTML=row('角色名稱',c.name)+row('等級',c.lv||1)+row('血盟','無')+row('種族職業',(CBYKEY[c.cls||'elf']||CLS[2])[0])+row('相性','中立')+row('力量',st.str)+row('體力',100,'#e89a9a')+row('敏捷',st.dex)+row('魔力',40,'#8fb0f0')+row('體質',st.con)+row('防禦',10)+row('精神',st.wis)+row('魅力',st.cha)+row('智力',st.int);
    }else{pw.style.visibility='hidden';bEnter.style.display='none';bDel.style.display='none';}
  };
  const go=n=>{pg=Math.max(0,Math.min(np-1,n));upd();};
  let sx=0,sy=0,dx=0,on=false,lock=0;
  const st0=e=>{const t=e.touches?e.touches[0]:e;sx=t.clientX;sy=t.clientY;dx=0;on=true;lock=0;tr.style.transition='none';};
  const mv=e=>{if(!on)return;const t=e.touches?e.touches[0]:e;dx=t.clientX-sx;const dy=t.clientY-sy;if(!lock&&Math.hypot(dx,dy)>8)lock=Math.abs(dx)>Math.abs(dy)?1:2;if(lock===1){tr.style.transform=`translateX(${-pg*W+dx}px)`;}};
  const en=()=>{if(!on)return;on=false;tr.style.transition='transform .25s ease';if(lock===1&&Math.abs(dx)>Math.min(60,W*0.15))go(pg+(dx<0?1:-1));else upd();};
  for(const el of [vp,pw,hd]){
    el.addEventListener('touchstart',e=>{e.stopPropagation();st0(e);},{passive:true});
    el.addEventListener('touchmove',e=>{e.stopPropagation();mv(e);},{passive:true});
    el.addEventListener('touchend',en);el.addEventListener('touchcancel',en);
    el.addEventListener('mousedown',e=>{e.stopPropagation();st0(e);});
  }
  window.addEventListener('mousemove',e=>{if(on)mv(e);});window.addEventListener('mouseup',en);
  vp.addEventListener('click',e=>{if(lock===1)e.stopPropagation();},true);
  upd();
}
function enter(){
  const c=chars()[selIdx];
  if(!c){msg('請先選擇角色，\n或建立新角色。');return;}
  {const cc=CBYKEY[c.cls||'elf'];if(cc&&!cc[3]){msg('這個職業\n等待更新\n暫無開放');return;}}   // 未開放職業的既有角色也先鎖住
  if(window.__entering)return;window.__entering=1;
  {const w=document.createElement('div');w.id='enterLoad';w.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:100000;background:rgba(0,0,0,.78);border:1px solid #b79a55;color:#ffd96a;font:bold 18px "Microsoft JhengHei",sans-serif;padding:16px 28px;border-radius:6px;text-shadow:1px 1px 0 #000;pointer-events:none';w.textContent='進入遊戲中，載入資料請稍候…';document.body.appendChild(w);setTimeout(()=>{try{w.remove();}catch(e){}window.__entering=0;},45000);}
  if(srv()){CLOUD.attach(acct,c.name);CLOUD.loadChar(c.name).then(()=>enter2(c)).catch(e=>{enterDone();msg(e.message||'讀取角色失敗');});return;}
  enter2(c);
}
function enterDone(){window.__entering=0;const w=document.getElementById('enterLoad');if(w)w.remove();}
function enter2(c){
  try{localStorage.setItem('l1s_name',c.name);localStorage.setItem('l1s_acct',acct);if(c.fresh||srv())localStorage.setItem('l1s_fresh@'+acct+'@'+c.name,'1');}catch(e){}
  {const cs0=Object.freeze(Object.assign({},c.stats||BASE));try{Object.defineProperty(window,'__cs',{value:cs0,writable:false,configurable:true,enumerable:true});}catch(e){window.__cs=cs0;}}   // 【V008_r14】素質唯讀：在主控台輸入 __cs.str=99 或 __cs={…} 都不會生效（真正的防線是伺服器的擊殺上限）
  const key=c.cls||'elf';let pre=Promise.resolve();window.__ck=key;window.__sex=c.sex?'F':'M';try{SND.preDeath();}catch(e){}
  try{
    if(key==='elf'||typeof CLSDATA==='undefined'||!CLSDATA[key]){delete DATA.player.wmap;Object.assign(DATA.player,c.sex&&typeof FEMALE!=='undefined'?FEMALE:MALE);}
    else{const d=CLSDATA[key][c.sex?'F':'M'];META[d.gfx]=CLSMETA[d.gfx];if(d.shadow)META[d.shadow]=CLSMETA[d.shadow];Object.assign(DATA.player,{gfx:d.gfx,shadow:d.shadow,acts:d.acts,wmap:d.wmap});pre=window.__loadGfx?Promise.all([window.__loadGfx(d.gfx),d.shadow?window.__loadGfx(d.shadow):null]):pre;}
  }catch(e){}
  pre.then(()=>{const b=document.getElementById('btnStart');if(b)b.click();root.style.display='none';stopAnim();setTimeout(enterDone,2500);});   // 進村莊之後才收起登入畫面，不會先閃出野外
}

// ---------- 3. 創角色（職業＋能力值＋名字，同一個畫面） ----------
const CATYPE={0:[[18,10,12,10,12,13],[13,10,18,10,11,13],[16,10,10,10,11,18]],1:[[20,12,14,8,9,12],[16,12,18,8,9,12],[18,13,15,8,9,12]],2:[[11,18,13,12,12,9],[11,15,13,12,15,9],[18,12,12,12,12,9]],3:[[8,7,16,18,18,8],[8,7,18,18,16,8],[18,7,18,12,12,8]],4:[[18,15,12,11,10,9],[12,15,18,11,10,9],[18,17,8,11,12,9]],5:[[18,11,15,11,12,8],[15,11,18,11,12,8],[15,11,17,11,13,8]],6:[[11,10,12,18,16,8],[16,10,16,12,13,8],[18,10,15,12,12,8]]};
let draft;
function create(){
  if(chars().length>=4){msg('角色數量已達上限。');return;}
  draft={cls:2,sex:0,stats:Object.assign({},CLS[2][6])};createScene();
}
function createScene(){
  clear();view('create',1.0,445,260);
  try{const CK={'王族':'royal','騎士':'knight','妖精':'elf','法師':'mage','黑暗妖精':'darkelf','龍騎士':'dk','幻術師':'ill'}[CLS[draft.cls][0]];if(CK&&AUDIO_MUSIC.create[CK])SND.music([AUDIO_MUSIC.create[CK]]);}catch(e){}
  // 版面座標＝原版 13081901 創角畫面截圖量測（640×480），背景＝原版圖 2196c
  I('2196c',0,0);
  const k=CLS[draft.cls];
  if(k[3]||k[5]){const f=fig(402,-27,{v:0},draft.sex,k[4]);f.style.mixBlendMode='screen';f.style.transformOrigin='50% 100%';f.style.transform='scale(.78)';}
  {const it=INTRO[k[0]];
   T(k[0],70,48,S,'font-size:18px;line-height:24px;color:#f3d98b;letter-spacing:4px');
   T(it[0],70,76,S,'font-size:11px;line-height:15px;width:185px;white-space:pre-wrap;color:#efe3c0');
   T(it[1],70,178,S,'font-size:10px;line-height:14px;width:185px;white-space:pre-wrap;color:#e8c872');}
  // 基本點數加成表（標題與格線在背景圖內；這裡只放項目名稱）
  const LB1=['遠距離命中','遠距離攻擊力','近距離命中','近距離攻擊力','升級體力成長量','升級護盾成長量','體力回復量','護盾回復量'];
  const LB2=['魔法命中','魔法攻擊力','魔法暴擊率','護盾消耗','額外迴避率','額外魔法防禦','負重能力','額外防禦'];
  LB1.forEach((t,i)=>T(t,25,313+i*16,S,'font-size:12px;line-height:16px;color:#e9dcb6'));
  LB2.forEach((t,i)=>T(t,165,313+i*16,S,'font-size:12px;line-height:16px;color:#e9dcb6'));
  CLS.forEach((c,i)=>{
    if(i>6)return;const sel=i===draft.cls,SLOT=[[0,0],[0,1],[1,0],[1,1],[0,2],[0,3],[1,2]][i],x=SLOT[0]?572:330,r=SLOT[1],hh=String(c[1]).endsWith('c')?38:48,y=40+r*52+(48-hh)/2;   // 職業圖示：左 4 個、右 3 個，直排在人物兩側
    const w=E('div','lgb',x,y);w.style.cssText+='width:44px;height:'+(String(c[1]).endsWith('c')?'38':'48')+'px;overflow:hidden';w.title=c[0];
    const e=I(sel?c[2]:c[1],0,0,w);e.style.width=(String(c[1]).endsWith('c')?'44px':'46px');e.style.mixBlendMode='screen';
    w.onclick=()=>{if(!c[3]){msg('等待更新\n暫無開放');return;}draft.cls=i;draft.stats=Object.assign({},CLS[i][6]);createScene();};
  });
  const st=draft.stats,BASE=k[6],BONUS=k[7],rem=()=>BONUS-SL.reduce((a,[q])=>a+st[q]-BASE[q],0);
  const nums={},rm=E('div','lgst',468,332,S);rm.style.fontSize='13px';
  const pos={str:[397,314,422,18],dex:[397,329,422,18],con:[397,344,422,18],wis:[534,314,507,17],cha:[534,329,507,17],int:[534,344,507,17]};
  // 基本點數加成：右側數值（全部由目前的能力值即時算出，公式在 stats.js）
  const ORDC={'王族':0,'騎士':1,'妖精':2,'法師':3,'黑暗妖精':4,'龍騎士':5,'幻術師':6}[k[0]]||0;
  const O=()=>STAT.orig(ORDC,st),sg=n=>n>0?'+'+n:String(n),rg=a=>a[0]===a[1]?String(a[0]):a[0]+'~'+a[1];
  const VAL=[
    ()=>sg(O().bowHit),()=>sg(O().bowDmg),()=>sg(O().hit),()=>sg(O().dmg),
    ()=>sg(O().hpUp),()=>sg(O().mpUp),()=>sg(O().hpr),()=>sg(O().mpr),
    ()=>sg(O().magicHit),()=>sg(O().magicDmg),()=>O().magicCrit+'%',()=>sg(-O().consume),
    ()=>sg(O().er),()=>sg(O().mr),()=>'+'+O().weight+'%',()=>sg(-O().ac)];
  const TIPS=['遠距離命中','遠距離攻擊力','近距離命中','近距離攻擊力','升級體力成長（每級）','升級護盾成長（每級）','體力回復量','護盾回復量','魔法命中（遊戲內沒有效果）','魔法攻擊力','魔法暴擊率','施法護盾消耗','額外迴避率','額外魔法防禦','負重能力（遊戲內沒有效果）','額外防禦（AC）'];
  const vEls=VAL.map((f,i)=>{if(!f)return null;const x=i<8?119:262,y=313+(i%8)*16;
    const e=E('div','lgst',x,y,S);e.style.cssText+='width:38px;text-align:center;font-size:12px;line-height:16px;color:#f3d98b;white-space:nowrap';e.title=TIPS[i];return e;});
  function refresh(){for(const [q] of SL)nums[q].textContent=st[q];rm.textContent=rem();VAL.forEach((f,i)=>{if(f&&vEls[i])vEls[i].textContent=f();});}
  for(const [q] of SL){
    const [nx,ny,ax,off]=pos[q];
    nums[q]=E('div','lgst',nx,ny,S);nums[q].style.fontSize='12px';
    B([322,323,323],ax,ny+2,()=>{if(st[q]>BASE[q]){st[q]--;refresh();}});
    B([320,321,321],ax+off,ny+2,()=>{if(rem()>0&&st[q]<Math.min(BASE[q]+BONUS,Math.max(MAXS,...((typeof CATYPE!=='undefined'&&CATYPE[ORDC])||[]).map(t=>t[{str:0,dex:1,con:2,int:3,wis:4,cha:5}[q]])))){st[q]++;refresh();}});
  }
  refresh();
  // 自動配點 Type1/2/3（資料＝客戶端 CharAttrType.tbl）與 Reset
  {const ORD={'王族':0,'騎士':1,'妖精':2,'法師':3,'黑暗妖精':4,'龍騎士':5,'幻術師':6}[k[0]];
   const TY=(typeof CATYPE!=='undefined'&&CATYPE[ORD])||[];
   const btn=(txt,x,w,fn)=>{const d=E('div','lgb',x,383,S);d.style.cssText+=`width:${w}px;height:19px;line-height:19px;text-align:center;font:italic 13px Georgia,serif;color:#9d8a5a;text-shadow:1px 1px 0 #000`;d.textContent=txt;
     d.onmouseenter=()=>d.style.color='#f3d98b';d.onmouseleave=()=>d.style.color='#9d8a5a';d.onclick=e=>{e.stopPropagation();fn();};};
   [0,1,2].forEach(i=>btn('Type '+(i+1),409+i*50,40,()=>{const t=TY[i];if(!t)return;
     const n={str:t[0],dex:t[1],con:t[2],int:t[3],wis:t[4],cha:t[5]};
     if(SL.some(([q])=>n[q]<BASE[q]||n[q]>BASE[q]+BONUS)||SL.reduce((a,[q])=>a+n[q]-BASE[q],0)!==BONUS)return;
     Object.assign(st,n);refresh();}));
   btn('Reset',570,42,()=>{Object.assign(st,BASE);refresh();});}
  [[306,307,0],[304,305,1]].forEach(([d,b,sx],i)=>{
    const w=E('div','lgb',429+i*50,252);w.style.cssText+='width:40px;height:42px;overflow:hidden';
    const e=I(draft.sex===sx?b:d,0,0,w);e.style.mixBlendMode='screen';e.style.width='40px';
    w.onclick=()=>{draft.sex=sx;createScene();};
  });
  const nm=E('input','lgin',428,427);nm.style.width='108px';nm.style.height='18px';nm.maxLength=12;nm.autocomplete='off';
  const ok=async()=>{
    const n=nm.value.trim();
    if(!k[3]){msg('這個職業目前還不能玩，\n請選擇其他職業。');return;}
    if(!n){msg('請輸入角色名字。');return;}
    if(chars().some(c=>c.name===n)){msg('這個名字已經有人用了。');return;}
    if(rem()>0){msg('還有 '+rem()+' 點能力值\n沒有分配完。');return;}
    if(srv()){try{wipeChar(n);await CLOUD.createChar({name:n,cls:k[4],sex:draft.sex,stats:Object.assign({},st)});await CLOUD.refreshChars();}catch(e){msg(e.message||'建立失敗');return;}selIdx=Math.max(0,chars().findIndex(c=>c.name===n));msg('角色「'+n+'」建立完成！',()=>select());return;}
    const a=chars(),dt=new Date();
    wipeChar(n);
    a.push({name:n,cls:k[4],sex:draft.sex,lv:1,fresh:1,stats:Object.assign({},st),born:dt.getFullYear()+'/'+(dt.getMonth()+1)+'/'+dt.getDate()});
    saveChars(a);selIdx=a.length-1;
    msg('角色「'+n+'」建立完成！',()=>select());
  };
  nm.onkeydown=e=>{if(e.key==='Enter')ok();};
  OK(544,423,ok);NO(544,448,()=>select());
  setTimeout(()=>nm.focus(),50);
}

window.__lgShow=function(){root.style.display='block';fit();login();};
})();
try{SND.music(AUDIO_MUSIC.login);}catch(e){}

// ---- 開場儀式：瀏覽器規定要先點一下才能出聲，所以一開始放一個「點擊進入」畫面，點下去就響起登入音樂 ----
(function(){try{
  const g=document.createElement('div');
  g.style.cssText='position:fixed;inset:0;z-index:200;background:radial-gradient(ellipse at center,rgba(0,0,0,.25),rgba(0,0,0,.88)),url(assets/title/bg.webp) 0% 50%/auto 115% no-repeat #000;animation:tpan 60s ease-in-out infinite alternate;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;user-select:none;font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;transition:opacity .9s';
  g.innerHTML='<div style="color:#e9d9a4;font-size:46px;letter-spacing:14px;text-shadow:0 0 18px #b8892a,2px 2px 0 #000">天堂倖存者<span style="font-size:22px;letter-spacing:2px;margin-left:6px">v1.1</span></div><div id="gateT" style="margin-top:34px;color:#b9a878;font-size:17px;letter-spacing:6px;animation:gb 1.6s infinite">— 點擊畫面進入 —</div><style>@keyframes gb{0%,100%{opacity:.25}50%{opacity:1}}@keyframes tpan{from{background-position:0% 50%,0% 50%}to{background-position:0% 50%,100% 50%}}</style>';
  document.body.appendChild(g);
  let done=false;
  const go=()=>{if(done)return;done=true;try{SND.init();if(SND.ctx&&SND.ctx.state==='suspended')SND.ctx.resume();SND.music(AUDIO_MUSIC.login);}catch(e){}
    g.style.opacity='0';g.style.pointerEvents='none';setTimeout(()=>g.remove(),950);};
  g.addEventListener('click',go);
  window.addEventListener('keydown',go,{once:true});
}catch(e){}})();
