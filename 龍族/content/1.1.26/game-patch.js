// 在桌寵自己的遊戲視窗載入遊戲主程式（app/boot-*.js）時，在檔案最後加一行，把遊戲自己的幾個函式接到 window.__rajaGame，
// 讓自動補給、自動合成用「遊戲按鈕本來用的同一套」做事（傳送、買東西、合成），不自己拼封包。
// 只影響桌寵的遊戲視窗，官方網頁照舊。
//
// 遊戲程式壓縮過，名字每版會換，所以每個都用「程式長相」找（下面 FINDERS），找不到的就不接，
// 用到它的功能會自動停用並提醒（見 game-hook.js 的 autoReady）。改版後找不到時，對照 README 的說明更新這裡的樣式。
"use strict";

const N = "[\\w$]+"; // 一個名字
const FINDERS = [
  // 龍息躲避戰每週寶盒上限 {boxes, bonus}（1.1.21，session-*.js）
  { keys: ["breathLimits"], optional: true, re: /[,; ]([\w$]+)=\{boxes:([\w$]+)\.boxes\[\2\.boxes\.length-1\],bonus:\2\.team\.max\}/ },
  { keys: ["breathWalkable"], optional: true, re: /\],([\w$]+)=\(e,t\)=>Number\.isInteger\(e\)&&Number\.isInteger\(t\)&&[\w$]+\(e,t\)>=0;function [\w$]+\(e,t,n\)\{if\(!e\)return!1;let r=t-[\w$]+\.dragon\.x,i=n-[\w$]+\.dragon\.y/ },
  // 藏寶圖（v1.3.5307 起，session-*.js）：格內容→{rarity,place,odd}、是不是已鑑定的藏寶圖、出發地圖表；未鑑定的物品號表
  { keys: ["treasureInfo", "treasureIsMap", "treasurePlaces"], optional: true, re: /function ([\w$]+)\(e\)\{if\(!e\|\|!([\w$]+)\(e\[0\]\)\|\|![\w$]+\(e\)\)return;let t=e\[1\],n=Math\.floor\(t\/100\),r=([\w$]+)\[t%100-1\]/ },
  { keys: ["treasureUnid"], optional: true, re: /([\w$]+)=\[\d+,\d+,\d+,\d+\],[\w$]+=e=>\{let t=\1\.indexOf\(e\?\?0\);return t<0\?void 0:t\}/ },
  { keys: ["weeklyPriceTiers"], optional: true, re: /([\w$]+)=\{\[[\w$]+\]:\[\{upTo:4,price:5e5/ },
  // 原生連技：存檔與技能組都用遊戲按鈕相同的函式。
  { keys: ["comboSet"], optional: true, re: /async function ([\w$]+)\(e\)\{let t=await [\w$]+\(\{op:\x60setFreeCombo\x60,pairs:e,/ },
  { keys: ["comboApplySet"], optional: true, re: /async function ([\w$]+)\(e\)\{let t=[\w$]+\(\)\.character\?\.id;if\(e\.combos!==void 0&&!/ },
  { keys: ["comboWho"], optional: true, re: /function ([\w$]+)\(e,t,n,r,i(?:,a)?\)\{return\{classId:e\.classId,dualStep:e\.ds,magic:t,combat:n\?\?/ },
  { keys: ["comboDecode"], optional: true, re: /function ([\w$]+)\(e\)\{if\(!Array\.isArray\(e\)\|\|e\.length<2\|\|!e\.every\(Number\.isInteger\)\)return/ },
  { keys: ["comboMainReason"], optional: true, re: /function ([\w$]+)\(e,t\)\{let n=[\w$]+\.get\(e\);return n\?n\.block\?n\.block:n\.mainBlock&&/ },
  { keys: ["comboSubReason"], optional: true, re: /function ([\w$]+)\(e,t\)\{let n=[\w$]+\.get\(e\);if\(!n\)return\x60unknown\x60;if\(n\.block\)return n\.block;if\(n\.bindBlock\)/ },
  { keys: ["comboCompatible"], optional: true, re: /function ([\w$]+)\(e,t\)\{let n=[\w$]+\.get\(e\),r=[\w$]+\.get\(t\);return n\?\.mainBlock!==\x60support\x60/ },
  { keys: ["comboAll"], optional: true, re: /([\w$]+)=\(\)=>\[\.\.\.[\w$]+\.values\(\)\];function [\w$]+\(e,t\)\{let n=/ },
  { keys: ["comboDescribe"], optional: true, re: /function ([\w$]+)\(e\)\{let t=[\w$]+\.get\(e\);if\(!t\)return;let n=[\w$]+,r=\x60魔力照主技能的比例扣。\x60/ },
  { keys: ["comboReasonText"], optional: true, re: /([\w$]+)=\{unknown:\x60沒有這招\x60,removed:/ },

  // 遊戲私人房難度的完整資料表。
  { keys: ["roomTiers"], optional: true, re: new RegExp(`(${N})=\\[\\{name:\x60普通\x60,hp:100,attack:100,density:100,elite:5,bossRespawn:100,reward:100(?:,expReward:100)?\\}`) },
  // 採集頁缺工具時的「買用具」使用的道具表。
  { keys: ["gatherToolItems"], optional: true, re: /([\w$]+)=\{50:5004,52:5005,69:5007,53:5008,56:5011,55:5010,58:5019\}/ },
  // 「立即下線」使用的遊戲原生函式；背景省電時也可正常下線並保留工作。
  { keys: ["logoutCharacter", "logoutOp"], optional: true, res: [
    /async function ([\w$]+)\(e=!1,t\)\{let n=[\w$]+\(\)\.character,r=[\w$]+\(\)\.account,i=await [\w$]+\.request\(e\?\{op:([\w$]+\[\d+\]),afk:!0,/,
    /async function ([\w$]+)\(\)\{let e=[\w$]+\(\)\.character,t=[\w$]+\(\)\.account;await [\w$]+\.request\(\{op:([^}]+)\}\)\.catch\(\(\)=>void 0\),[\s\S]{0,500}?\.setCharacter\(null\)/,
  ] },
  // 公會倉庫：舊版沒有此功能時略過；沿用遊戲原生的數量和權限檢查。
  { keys: ["guildBoxPutLimit"], optional: true, re: /function ([\w$]+)\(e,t,n\)\{let r=t\.bag\[n\];return!r\?\.length\|\|/ },
  { keys: ["guildBoxPutReason"], optional: true, re: /function ([\w$]+)\(e,t,n\)\{let r=t\.bag\[n\];if\(!r\?\.length\)return\x60空格\x60;/ },
  { keys: ["guildBoxTakeLimit"], optional: true, re: /function ([\w$]+)\(e,t,n\)\{let r=e\.slots\[n\];return r\?\.length\?/ },
  { keys: ["guildBoxTakeReason"], optional: true, re: /function ([\w$]+)\(e,t,n,r,i\)\{return [\w$]+\(e,r,i\)\|\|\(/ },
  // 遊戲的連線物件：request({op,…}) 會自己編號、等回應
  { keys: ["net"], re: new RegExp(`(${N})=new ${N}\\(\\{onState:`) },
  // 點怪物鎖定實體，以及實體第10欄的首領種類（只選 boss，不把菁英當首領）。
  { keys: ["targetEntity"], res: [
    /function ([\w$]+)\(e\)\{if\(![\w$]+\(\)\)return!1;(?:if\((?:[\w$]+\(\),)?[\w$]+\(\)\.roomMeta\?\.duel\)return [\w$]+(?:\.post)?\(\{op:\x60target\x60,id:e\}\),!0;)?let t=[\w$]+\.entities\.get\(e\);return t&&/,
    /function ([\w$]+)\(e\)\{return [\w$]+\(\)\?\([\w$]+\(\),[\w$]+\(\)\.roomMeta\?\.duel\?\([\w$]+\.post\(\{op:\x60target\x60,id:e\}\),!0\):\([\w$]+\.entities\.get\(e\)\?\.\[1\]===/,
  ] },
  { keys: ["monsterKinds"], re: /([\w$]+)=\{normal:0,boss:1,guard:2,healer:3,elite:4[,}]/ }, // v1.3.5307 起多 hoard:9（寶藏怪）
  // 狀態倉庫的取值函式 $()（角色、背包…）、追蹤詞綴清單
  { keys: ["tracked", "state"], re: new RegExp(`tracked:(${N})\\((${N})\\(\\)\\.character\\?\\.id\\)`) },
  // 背包「合成」：狀態倉庫、背包格式轉換、從候選裝備抽 5 件、亂數
  // 狀態與背包轉換各自定位，不依賴合成視窗的區域變數名稱。
  { keys: ["store"], re: /([\w$]+)=([\w$]+)\(\)\(\(e,t\)=>\(\{player:[\w$]+,connection:\{status:\x60connecting\x60\}/ },
  { keys: ["invView"], re: /function ([\w$]+)\(e\)\{let t=[\w$]+\(\);if\(!e\|\|typeof e!=\x60object\x60\)return t;let n=/ },
  { keys: ["fusePick"], re: /function ([\w$]+)\(e,t,n,r\)\{let i=\[\.\.\.n\]\.filter\(n=>\{let r=e\[n\];return!!r&&r\[4\]!==1/ },
  { keys: ["rng"], re: /(?:var |,)([\w$]+)=e=>Math\.floor\(Math\.random\(\)\*e\);function [\w$]+\(e\)\{let t=e>>>0/ },
  // 道具完整名稱（含前綴：新詞綴「強力・短劍」、舊制稀有「★ 強力 短劍 G1」）
  { keys: ["stackName"], re: new RegExp(`function (${N})\\(e,t\\)\\{if\\(${N}\\(e\\?\\.\\[0\\]\\)\\)return t;let n=${N}\\(e\\);return ${N}\\(t,n\\?\\.kind`) },
  // 合成一次（主件、4 件材料）
  { keys: ["fuse"], re: /async function ([\w$]+)\(e,t,n\)\{try\{let r=await [\w$]+\.request\(\{op:\x60fuseRare\x60,from:e,use:t,/ },
  // 預設不勾的裝備（追蹤詞綴、裝備組、壞掉、強化或升階過）、保留清單、某稀有度可合的裝備
  // v1.3.5446 起多一個參數「追蹤的裝備」：(背包, 追蹤詞綴, 追蹤裝備, 稀有度)；舊版沒有。呼叫一律走 game-hook 的 fuseSkipOf。
  { keys: ["fuseExclude", "keepList", "fuseCandidates"], res: [
    /function ([\w$]+)\(e,t,n,r\)\{let i=new Set\(([\w$]+)\(\)\);return new Set\(([\w$]+)\(e,r\)/,
    /function ([\w$]+)\(e,t,n\)\{let r=new Set\(([\w$]+)\(\)\);return new Set\(([\w$]+)\(e,n\)/,
  ] },
  // 快速補給：紅水／藍水要買哪一種、幾份、在哪間店；目前有幾瓶
  { keys: ["quickPotion", "potionKinds", "countHp", "countMp"], re: new RegExp(`function (${N})\\(e,t,n,r,i\\)\\{let a=r===(${N})\\[2\\]\\?${N}:${N},o=e=>[^,]*?,s=r===${N}\\[2\\]\\?(${N})\\(e\\):(${N})\\(e\\)`) },
  // 商店商品清單及每次可購上限，指定藥水時沿用遊戲的販售與單價資料。
  { keys: ["shopList", "shopItems"], re: new RegExp(`${N}=(${N})\\.flatMap\\(\\(e,t\\)=>(${N})\\(t\\)\\.filter\\(e=>${N}\\(e\\)&&!${N}\\(e\\)\\)\\.map\\(e=>\\[t,e\\]\\)\\)`) },
  { keys: ["buyLimit"], re: new RegExp(`Math\\.ceil\\(\\(n-s\\)/d\\.count\\),Math\\.floor\\(t/d\\.price\\),(${N})\\(u\\)`) },
  // 箭：要買哪一種（箭不會消耗，沒有才買）；目前有幾支
  { keys: ["quickArrow", "countArrow"], re: new RegExp(`function (${N})\\(e,t,n,r\\)\\{if\\(!n\\|\\|(${N})\\(e,r\\)>=1\\)return;`) },
  // 投擲武器：目前有幾個、要買哪一種
  { keys: ["countThrown"], re: new RegExp(`function (${N})\\(e\\)\\{let t=e\\.equip\\[${N}\\.weapon\\];return!t\\|\\|`) },
  { keys: ["quickThrown"], re: new RegExp(`function (${N})\\(e,t\\)\\{let n=e\\.equip\\[${N}\\.weapon\\];if\\(!n\\|\\|!${N}\\(${N}\\(n\\[0\\]\\)\\)\\)return;`) },
  // 商品的單價、一份幾個
  { keys: ["unitOf"], re: new RegExp(`function (${N})\\(e,t\\)\\{let n=${N}\\(e\\);if\\(!n\\|\\|n\\.price<=0\\)return;`) },
  // 遊戲自己的「進房間」（傳送用的就是它，會順便更新遊戲記住的目前地圖）
  // （遊戲 2026-11-21 改版多了第 4 個參數 r=`orig`、區域變數也換名字，所以參數和變數名都放寬）
  // （遊戲 2026-11-22 beta-v1.2.2318 起外面多包一層：同樣的進房間請求同時只送一次，真正做事的函式沒有預設參數了；先找外層，找不到再找舊樣式）
  // （遊戲 2026-11-24 改版外層開頭多一段 `let i=n?void 0:檢查(e,t);if(i)return i;`（送出前先擋不能去的情況），所以開頭到 JSON.stringify 之間放寬）
  // （遊戲 2026-11-24 傍晚 beta-v1.2.2753 起最外層又多一層 SN(e,t={},n=!1,r)：會先判斷要不要換分流／跟隨別人，
  //   有預設參數的變成它；去重那層 EN(e,t,n,r) 沒有預設參數了。桌寵接 EN（不換分流，跟遊戲不需分流時一樣送 EN(e,t,!1,`orig`)），
  //   所以接出時包一層補預設參數，見下面 wrap）
  { keys: ["joinRoom"], wrap: (v) => `(e,t={},n=!1,r=\`orig\`)=>${v}(e,t,n,r)`, res: [
    new RegExp(`function (${N})\\(e,t,n,r\\)\\{let ${N}=JSON\\.stringify\\(\\[e,t,n,r,`),
    new RegExp(`function (${N})\\(e,t=\\{\\},n=!1(?:,${N}=[^)]*)?\\)\\{(?:[^{}]{0,120}?;)?let ${N}=JSON\\.stringify\\(\\[e,t,n`),
    new RegExp(`async function (${N})\\(e,t=\\{\\},n=!1(?:,${N}=[^)]*)?\\)\\{let ${N}=\\+\\+${N},${N}=${N}\\(\\)\\.room`),
  ] },
  // ── 分流（遊戲 2026-11-24 beta-v1.2.2753 起有好幾個分流：/ws/N；隊伍、房間都在某個分流上） ──
  // 遊戲的「組隊」動作 party{act,…}：接受邀請／加入時隊伍在別的分流，會先切過去再做（直接送封包會回 PARTY_NONE）
  { keys: ["partyAct"], re: /async function ([\w$]+)\(e(?:,t=!0(?:,n)?)?\)\{let [\w$]+=\(\)=>\{let\{self:[\w$]+,count:[\w$]+\}=[\w$]+\.view;if\(e\.act===\x60accept\x60\)/ },
  // 分流管理（view.self＝現在在第幾個分流、view.count＝共幾個）、公開房號在哪個分流
  { keys: ["lines"], re: new RegExp(`let\\{self:n,count:r\\}=(${N})\\.view,i=t\\.rooms\\.filter`) },
  { keys: ["roomLine"], re: new RegExp(`function (${N})\\(e,t\\)\\{if\\(!Number\\.isInteger\\(e\\)\\|\\|e<${N}\\.min\\|\\|e>${N}\\.max\\)return;if\\(t<=1\\)return 0;`) },
  // 隊伍頁「自動跟隨隊長」：開關函式（打開時隊伍在練功就馬上跟上）、狀態（getState().on）
  { keys: ["autoFollowSet", "autoFollowStore"], optional: true, re: new RegExp(`function (${N})\\(e\\)\\{try\\{localStorage\\.setItem\\(${N},e\\?\`1\`:\`0\`\\)\\}catch\\{\\}if\\((${N})\\.setState\\(\\{on:e\\}\\),!e\\)return;`) },
  // 自動戰鬥開關（遊戲 2026-11-24 beta-v1.2.2753 在 toggleAutoLock 前多呼叫一個函式，放寬成可有可無）
  { keys: ["toggleAuto"], re: new RegExp(`function (${N})\\(\\)\\{${N}=!1,${N}=0,(?:${N}\\(\\),)?${N}\\(\\)\\.toggleAutoLock\\(\\);`) },
  // 各國主城清單（mapId、name、nation、npcs）
  { keys: ["towns"], re: new RegExp(`(${N})\\.find\\(e=>e\\.nation===${N}\\(\\)\\.account\\?\\.nation\\)`) },
  // 點主城 NPC：走到 NPC 旁邊，到了才打開他的視窗（跟玩家點 NPC 一樣）；現在所在的主城區域（含 npcs、座標）
  // v1.3.4230 起多檢查時裝商人（!r||r.roles.includes(`costume`)…），條件後面不再直接接 return。
  { keys: ["talkNpc", "currentTown"], re: new RegExp(`function (${N})\\(e,t\\)\\{let n=(${N})\\(\\),r=n\\?\\.npcs\\[e\\];if\\(!n\\|\\|!r(?:\\)|\\|\\|)`) },
  // NPC 視窗（open＝現在開著哪個 NPC；close()）、NPC 有哪些功能（[{kind:"shop",shop}…]）
  { keys: ["npcSheet", "npcFunctions"], re: new RegExp(`function ${N}\\(e,t\\)\\{${N}=void 0,${N}&&=\\(clearTimeout\\(${N}\\),void 0\\),[^{}]{0,120}?${N}\\(\\)\\.closeSheet\\(\\),(${N})\\.getState\\(\\)\\.show\\(\\{npc:e,functions:(${N})\\(e\\)`) },
  // 小地圖下方「NPC」按鈕的清單：[{label, npcIndex, fn}]；按下去遊戲做的就是 talkNpc(npcIndex, fn)（自動導航）
  { keys: ["npcList"], re: new RegExp(`function (${N})\\(\\)\\{let e=${N}\\(\\);return e\\?\\[\\.\\.\\.${N}\\.flatMap\\(\\(e,t\\)=>${N}\\(t\\)\\.length\\?\\[\\{kind:\`shop\`,shop:t\\}\\]`) },
  // 自己現在站的格子 [x, y]；房間裡的人物（world.entities：id → [..., x, y]，交易要走到對方 5 格內）
  { keys: ["selfPos", "world"], re: new RegExp(`function (${N})\\(\\)\\{let e=(${N})\\.self;return e\\?\\[e\\[2\\],e\\[3\\]\\]:void 0\\}`) },
  // 道具資料（遊戲調整過的，名稱、類型）、道具標籤（稀有度、+強化、G 階級…，物品欄顯示用）
  { keys: ["item"], res: [
    new RegExp(`(${N})=e=>${N}\\.get\\(e\\),${N}=e=>!!e&&\\(e\\.itemKind===16`),
    // 新版在物品查詢與箭矢判定中間插入材料清單；限制在同段宣告，不靠相鄰位置。
    new RegExp(`(${N})=e=>${N}\\.get\\(e\\),[^;]{0,500}?,${N}=e=>(?:!!e|e!==void 0)&&\\(e\\.itemKind===16`),
  ] },
  { keys: ["itemTags"], res: [
    /function ([\w$]+)\(e,t=\[\],n=\[\]\)\{let r=[\w$]+\(e\[0\]\);if\(r&&![\w$]+\(r\)\)\{let e=[\w$]+\(r\);return e\?\[e\]:\[\]\}/, // v1.3.5446 起多第三個參數：追蹤的裝備
    /function ([\w$]+)\(e,t=\[\]\)\{let n=[\w$]+\(e\[0\]\);if\(n&&![\w$]+\(n\)\)\{let e=[\w$]+\(n\);return e\?\[e\]:\[\]\}/,
  ] },
  // ── 遊戲「設置」頁（桌寵的「掛機設置」視窗用遊戲自己的這些函式讀寫，跟在遊戲裡按一樣） ──
  // 音效（enabled、volume、setEnabled、setVolume）、背景音樂（musicEnabled、musicVolume、setMusicEnabled、setMusicVolume）
  { keys: ["sound", "music"], re: new RegExp(`let\\[e,t\\]=\\(0,${N}\\.useState\\)\\((${N})\\.enabled\\),\\[n,r\\]=\\(0,${N}\\.useState\\)\\((${N})\\.musicEnabled\\)`) },
  // 打擊震動：讀、寫
  { keys: ["shakeGet", "shakeSet"], re: new RegExp(`useState\\)\\((${N})\\);return\\(0,${N}\\.jsx\\)\\(${N},\\{label:\`打擊震動\`[\\s\\S]{0,200}?onChange:e=>\\{t\\(e\\),(${N})\\(e\\)\\}`) },
  // 畫面品質、特效（狀態倉庫：choice、setChoice）
  { keys: ["graphicsStore"], re: new RegExp(`"aria-label":\`畫面品質\`[\\s\\S]{0,300}?onClick:\\(\\)=>(${N})\\.getState\\(\\)\\.setChoice\\(t\\)`) },
  { keys: ["effectsStore"], re: new RegExp(`"aria-label":\`特效\`[\\s\\S]{0,300}?onClick:\\(\\)=>(${N})\\.getState\\(\\)\\.setChoice\\(n\\)`) },
  // 商店的道具分類（自動販售的下拉選單用）：大類 weapon/armor/potion/material/tool/other、武器小類（弓、法杖與令牌、單手劍術…）
  // v1.3.4230 起最前面多了背飾（back）分類。
  { keys: ["itemCat"], re: new RegExp(`function (${N})\\(e\\)\\{return (?:${N}\\(e\\.itemNo\\)\\?\`back\`:)?e\\.type===6\\|\\|${N}\\(e\\)\\|\\|${N}\\(e\\)\\?\`weapon\``) },
  { keys: ["itemSub"], re: new RegExp(`function (${N})\\(e\\)\\{return ${N}\\(e\\)\\?\`箭矢\``) },
  // 商店「賣」能不能賣、價錢、貴重標籤（{sell, price, precious:[稀有、+強化、追蹤詞綴…]}；鎖定的不能賣）
  { keys: ["sellCheck"], res: [
    /function ([\w$]+)\(e,t=\[\],n=\[\]\)\{return [\w$]+\(e\)\?\{sell:!1,reason:\x60已鎖定\x60\}/, // v1.3.5446 起多第三個參數：追蹤的裝備
    /function ([\w$]+)\(e,t=\[\]\)\{return [\w$]+\(e\)\?\{sell:!1,reason:\x60已鎖定\x60\}/,
  ] },
  // 自動喝藥門檻：讀、優先藥水倉庫、寫門檻
  { keys: ["potionAtGet", "potionPriority", "potionAtSet"], res: [
    /let\[e,t\]=\(0,[\w$]+\.useState\)\(([\w$]+)\),\[n,r\]=\(0,[\w$]+\.useState\)\([\w$]+\),i=([\w$]+)\(\),a=e=>\{t\(e\),([\w$]+)\(e\),r\([\w$]+\(\)\)\},o=e=>\{r\(e\),[\w$]+\(e\)\}/,
    new RegExp(`let\\[e,t\\]=\\(0,${N}\\.useState\\)\\((${N})\\),n=(${N})\\(\\),r=e=>\\{t\\(e\\),(${N})\\(e\\)\\};return[\\s\\S]{0,300}?自動喝藥`),
  ] },
  { keys: ["mpPotionAtGet", "mpPotionAtSet"], optional: true, re: /\[n,r\]=\(0,[\w$]+\.useState\)\(([\w$]+)\),i=[\w$]+\(\),a=e=>\{t\(e\),[\w$]+\(e\),r\(\1\(\)\)\},o=e=>\{r\(e\),([\w$]+)\(e\)\}/ },
  // 優先紅水／藍水：可選的藥水清單 {hp:[…], mp:[…]}、設定（種類, 物品編號）
  { keys: ["potionPrioritySet", "potionChoices"], re: new RegExp(`onChange:t=>(${N})\\(e,Number\\(t\\.target\\.value\\)\\)[\\s\\S]{0,200}?children:\`自動選擇\`\\}\\),(${N})\\[e\\]\\.map`) },
  // 掛機自動化（idle:upkeep）：讀、寫（寫的時候遊戲會存起來並送給伺服器）
  // 正式版 v1.3.3058 在讀取設定與更新回呼之間加入賣裝預覽狀態。
  // 用設定倉庫及正規化寫入函式找讀寫介面，避免 UI 新增欄位造成失效。
  // 暫時只送伺服器的選怪設定，不寫入玩家永久勾選清單（首領優先）。
  { keys: ["upkeepSend"], optional: true, res: [
    /function ([\w$]+)\(e\)\{let\{targetMonstersByMap:t,gearMode:n,\.\.\.r\}=e,i=/, // v1.3.5446 起多了 gearMode（賣店／分解）
    /function ([\w$]+)\(e\)\{let\{targetMonstersByMap:t,\.\.\.n\}=e,r=/,
  ] },
  // 追蹤的裝備（v1.3.5446 起，圖鑑裡「追蹤」某種裝備）：角色 id → [道具號]，最多 20 種
  { keys: ["trackedItems"], optional: true, re: /function ([\w$]+)\(e\)\{if\(!e\)return\[\];try\{let t=JSON\.parse\(localStorage\.getItem\([\w$]+\(e\)\)\?\?\x60\[\]\x60\);if\(!Array\.isArray\(t\)\)return\[\];let n=\[\];for\(let e of t\)\{if\(typeof e!=\x60number\x60\|\|n\.includes\(e\)\)continue;/ },
  // 混沌熔爐（v1.3.5446 起，session-*.js）：是不是養成過／★／滿值、可放的背包格、自動放入 3 件；名稱、費用、結果名稱、機率表
  { keys: ["chaosPrecious", "chaosCandidates", "chaosAuto"], optional: true, re: /function ([\w$]+)\(e\)\{if\(![\w$]+\(e\)\)return!1;let t=[\w$]+\(e\);return t&&\(t\.enhance>0\|\|t\.grade>1\)\?!0:[\w$]+\(e\)\|\|[\w$]+\(e\)\}function ([\w$]+)\(e,t,n=new Set\)\{return e\.flatMap\(\(r,i\)=>!n\.has\(i\)&&[\w$]+\(e,t,i\)===void 0\?\[i\]:\[\]\)\}function ([\w$]+)\(e,t,n=new Set,r=new Set\)\{/ },
  { keys: ["chaosNames", "chaosGold"], optional: true, re: /([\w$]+)=\[\x60史詩重鑄爐\x60,\x60獨特獻祭爐\x60\],([\w$]+)=\[[\de,]+\]/ },
  { keys: ["chaosTiers"], optional: true, re: /([\w$]+)=\[\x60淬鍊史詩裝\x60,/ },
  { keys: ["chaosRates"], optional: true, re: /([\w$]+)=\[\[\{tier:[\w$]+\.epic,weight:/ },
  { keys: ["upkeepGet"], re: /\{on:([\w$]+)\(\)\.expLock\}/ },
  { keys: ["upkeepSet"], re: /function ([\w$]+)\(e\)\{e=\{\.\.\.e,lootFilter:[\w$]+\(e\.lootFilter\)\},[\w$]+\(e\),[\w$]+\(\)&&[\w$]+\(e\)\}/ },
  // 自動施放：遊戲功能開關（quickAutoOff）、技能名稱、技能圖示、能不能指定隊友
  { keys: ["feature"], re: /(?:var |,)([\w$]+)=e=>[\w$]+\.supports\(e\);async function/ },
  { keys: ["skillName"], re: new RegExp(`(${N})=e=>${N}\\(e\\)\\?\\.name\\?\\?${N}\\(e\\)\\?\\.name\\?\\?\`\``) },
  { keys: ["skillIcon"], re: new RegExp(`(${N})=e=>\\{if\\(!e\\)return;let t=${N}\\(e\\);return t\\?${N}\\(t\\):${N}\\(e\\)\\?\`/assets/combat-skill/icon/`) },
  { keys: ["skillAlly"], re: new RegExp(`(${N})=e=>\\(${N}\\(e\\)\\|\\|${N}\\(e\\)\\)&&e!==178&&`) },
  // 補血類魔法（可選「我方低於 80%／有人受傷就放／有魔力就放」）、補助類（「HP 低於 50%」會變成看我方）
  { keys: ["skillHeal"], re: new RegExp(`(${N})=e=>${N}\\[e\\]!==void 0;function ${N}\\(e\\)\\{return e===179\\?`) },
  { keys: ["skillSupport"], re: new RegExp(`(${N})=e=>${N}\\(e\\)\\|\\|${N}\\(e\\)\\|\\|${N}\\(e\\)\\|\\|e===164,`) },
  // 世界王：狀態倉庫（state：phase 0 沒有／1 預告／2 進行中／3 結束、bossId、startsAt、endsAt、prog）、王的資料（bossId → name、arena）
  { keys: ["wbStore"], re: new RegExp(`(${N})=${N}(?:\\(\\))?\\(e=>\\(\\{state:null,hazards:\\[\\],mech:null`) },
  { keys: ["wbBoss"], re: new RegExp(`(${N})=e=>(${N})\\[e\\]\\?\\?\\2\\[0\\],${N}=\\{idle:0,warn:1,active:2,ended:3\\}`) },
  // 戰技資料（weaponMask 可用武器、weapon 說明）、武器熟練 → 武器種類（戰技「武器不合」用同一套）
  { keys: ["combatDef"], re: new RegExp(`function ${N}\\(e,t,n\\)\\{let r=(${N})\\(n\\),i=${N}\\(e,n\\);if\\(${N}\\(n\\)\\)return\`UNSUPPORTED\``) },
  { keys: ["weaponKindOf", "weaponKinds"], res: [new RegExp(`t=(${N})\\(e\\?${N}\\(e\\)\\?\\.skillAbility\\?\\?0:0\\)\\?\\?(${N})\\.grapple`), /t=e\?[\w$]+\(e\)\?\.skillAbility\?\?0:0,n=([\w$]+)\(t\)\?\?([\w$]+)\.grapple/] },
  // 傳送介面的練功地圖（含怪物等級），只列遊戲提供的可選地區。
  { keys: ["huntMaps"], re: new RegExp(`(${N})=${N}\\.filter\\(e=>${N}\\.some\\(t=>t\\.mapId===e\\.id\\)\\)`) },
  // 小地圖下方「怪物」選單的清單：地圖 → { monsters:[{no,name,levelMin,levelMax,boss}] …}（同名怪合併、首領排後面）
  { keys: ["mapMonsters"], res: [
    /function ([\w$]+)\(e,t=!0\)\{let n=t\?e\.id:e\.id\+\x60:noSaddle\x60,r=[\w$]+\.get\(n\);if\(r\)return r;let i=\[\.\.\.e\.monsters\.map\(e=>\(\{m:e,boss:!1\}\)\)/,
    new RegExp(`function (${N})\\(e\\)\\{let t=${N}\\.get\\(e\\.id\\);if\\(t\\)return t;let n=\\[\\.\\.\\.e\\.monsters\\.map\\(e=>\\(\\{m:e,boss:!1\\}\\)\\)`),
  ] },
  // 遊戲「省電掛機」（設置→掛機自動化，黑屏繼續掛機）的開關倉庫：getState().active／setActive(on)。打開時遊戲停掉畫面、特效、音效，連線和伺服器掛機照常
  { keys: ["powerSave"], re: new RegExp(`(${N})=${N}\\(e=>\\(\\{active:!1,setActive:t=>e\\(\\{active:t\\}\\)\\}\\)\\)`) },
  // 經驗條：(等級, 總經驗) → { current:這一級已拿到, needed:這一級總共要 }（遊戲角色頁的經驗 % 用同一個；遊戲視窗標題顯示用）
  // 背包「分解」能不能分解這件（遊戲 beta-v1.2.2989：普通裝、不在保留清單、沒有追蹤詞綴、不是商店買的…）：(道具格, {tracked, keep})
  { keys: ["canDismantle"], re: new RegExp(`(${N})=\\(e,t\\)=>!!e&&${N}\\(e,t\\)&&${N}\\(e\\)===0`) },
  // 同上但不限稀有度（遊戲分解視窗可以勾稀有、高級、史詩）
  { keys: ["dismantleOk"], re: new RegExp(`function (${N})\\(e,t\\)\\{return!e\\|\\|!${N}\\(e\\)\\|\\|t\\.keep\\.includes\\(e\\[0\\]\\)\\?!1:`) },
  // ── 聊天（遊戲 beta-v1.2.2989：聊天框的表情選擇器、快捷語、貼道具） ──
  // 訊息表情 [[字, 名稱]…]（插進文字裡）；快捷語 [文字…]（送 say{phrase:第幾句}）；角色表情 [{cmd,name}…]（送 emote{no}，圖在 /ui/emote/編號.webp）
  { keys: ["chatEmoji"], wrap: v => "(" + v + "[0]?.items?" + v + ".flatMap(e=>e.items):" + v + ")", res: [
    /([\w$]+)=\[\[\x60😀\x60,\x60開心\x60\]/,
    /([\w$]+)=\[\{id:\x60face\x60,icon:\x60😀\x60,label:\x60臉部\x60,items:\[\[\x60😀\x60,\x60開心\x60\]/,
  ] },
  { keys: ["chatPhrases", "chatEmotes"], re: new RegExp(`(${N})=\\[\`大家好！\`[^\\]]*\\],(${N})=\\[\\{cmd:`) },
  // 「XX 貼的道具」視窗（點聊天裡的道具打開的那個）：getState().showItem(道具格, 誰貼的)／close()
  { keys: ["itemSheet"], re: new RegExp(`(${N})=${N}\\(\\)\\(e=>\\(\\{stack:null,owner:\`\`,peek:null,showItem:`) },
  // 那個視窗裡的道具內容元件（{stack}）、React 的 jsx 與 createRoot：桌寵對話視窗把同一張卡片另外畫出來（省電掛機、沒登入時遊戲視窗不會出現）
  // 先以道具卡片本身定位；新版聊天視窗先渲染試穿，不能把第一個 {stack} 元件當道具卡。
  { keys: ["itemCard"], res: [
    new RegExp(`function (${N})\\(\\{stack:e,worn:t,classId:n\\}\\)\\{let r=\\(${N}\\(e=>e\\.inventory\\)`),
    new RegExp(`\\$\\{t\\} 貼的道具[\\s\\S]{0,300}?\\.jsx\\)\\((${N}),\\{stack:e\\}\\)`),
  ] },
  { keys: ["reactDom", "reactJsx"], re: new RegExp(`\\(0,(${N})\\.createRoot\\)\\(${N}\\)\\.render\\(\\(0,(${N})\\.jsx\\)\\(`) },
  // 背包格子、滑鼠移上去的裝備卡片、角色立繪（物品欄視窗畫成跟遊戲一樣；找不到就退回文字）
  { keys: ["itemSlot"], optional: true, re: new RegExp(`function (${N})\\(\\{where:e,index:t,stack:n,label:r,active:i,upgrade:${N},picked:${N}`) }, // v1.3.5519 起後面的變數名會換
  { keys: ["gearCard"], optional: true, re: new RegExp(`function (${N})\\(\\{stack:e,label:t,compare:n,worn:${N},dense:${N}=!1`) },
  { keys: ["gearSlotsOf"], optional: true, re: new RegExp(`function ${N}\\(\\{target:e,equip:t\\}\\)\\{if\\(!e[^}]{0,60}?return null;let n=${N}\\(e\\.stack\\[0\\]\\);if\\(!n\\)return null;let r=(${N})\\(n\\.wearAble\\)\\[0\\]`) },
  // v1.3.4230 起改成直接傳道具資料（不是 wearAble）。
  { keys: ["gearSlotsOfItem"], optional: true, re: new RegExp(`function ${N}\\(\\{target:e,equip:t\\}\\)\\{if\\(!e[^}]{0,60}?return null;let n=${N}\\(e\\.stack\\[0\\]\\);if\\(!n\\)return null;let r=(${N})\\(n\\)\\[0\\]`) },
  { keys: ["heroFigure"], optional: true, re: new RegExp(`\\.jsx\\)\\((${N}),\\{height:\\d+,(?:direction:${N},fight:${N},)?equipKey:`) },
  // 聊天裡道具的字：稀有度（0 普通 1 稀有 2 高級 3 傳說 4 史詩）、是不是獨特、稀有度名稱、G 階
  { keys: ["wearSlots", "rarityOf", "uniqueOf", "rarityNames", "gradeOf"], optional: true, // 變數名每版會換（v1.3.5307、v1.3.5519），一律不寫死
    re: new RegExp(`&&(${N})\\(${N}\\.wearAble\\)>0,${N}=(${N})\\(n\\),${N}=(${N})\\(n\\[0\\]\\),${N}=${N}\\?\`獨特\`:${N}===3\\?\`傳說\`:${N}===4\\?\`史詩\`:(${N})\\[${N}\\],[\\s\\S]{0,240}?,${N}=(${N})\\(n\\),${N}=${N}>0&&`) },
  // ── 自動點裝備（使用者 2026-12-06；都在 session-*.js）：遊戲裝備頁自己用的檢查函式，桌寵照同一套算能不能做、要多少材料 ──
  // 道具格旗標 → {enhance, grade, rarity, rerolls, damaged…}、詞綴清單 [{kind,q,greater}]
  { keys: ["forgeGear"], optional: true, re: new RegExp(`function (${N})\\(e\\)\\{if\\(!e\\|\\|!${N}\\(e\\)\\)return;let t=e\\[5\\];return\\{\\.\\.\\.t&`) },
  { keys: ["forgeAffixes"], optional: true, re: new RegExp(`function (${N})\\(e\\)\\{if\\(!e\\|\\|!${N}\\(e\\)\\)return\\[\\];let t=\\[\\];for\\(let n=0;n<4;n\\+\\+\\)\\{let r=e\\[6\\+n\\]\\?\\?0;r&255&&t\\.push`) },
  // 詞綴實際數值（跟遊戲裝備卡片、洗鍊頁一樣，含強化加成）：道具格 → [{def, roll, value, min, max, text, q}]；q 是「品質」（範圍裡的位置），value 才是 +幾
  { keys: ["forgeAffixValues"], optional: true, re: new RegExp(`${N}=\\(e,t=\\[\\],n\\)=>${N}\\(e\\.equip,t,${N},n\\),(${N})=e=>e\\?${N}\\(e,${N}\\(e\\)\\):\\[\\]`) },
  // 部位詞綴池（部位 → 詞綴資料）、全部詞綴資料 [{id,name,min,max,cap,parts…}]
  { keys: ["forgeAffixPool", "forgeAffixDefs"], optional: true, re: new RegExp(`(${N})=e=>(${N})\\.filter\\(t=>\\(t\\.parts\\[e\\]\\?\\?0\\)>0\\)`) },
  // 道具格 → 部位（1 武器 2 盾 3 頭盔 4 鎧甲 5 鞋 6 飾品…）
  { keys: ["forgeGearPart"], optional: true, res: [
    /([\w$]+)=e=>[\w$]+\(e\?\.\[0\]\?\?-1\),[\w$]+=e=>\{let t=[\w$]+\(e\.kind\);return!t\|\|![\w$]+\(t\)\};function [\w$]+\(e,t=!1,n\)\{/,
    new RegExp(`(${N})=e=>${N}\\(e\\?\\.\\[0\\]\\?\\?-1\\);function ${N}\\(e,t=!1,n\\)\\{`),
  ] },
  // 強化：(背包, 格, 金幣, 道具格, 用守護捲軸) → {ok, error, plan:{next, rate, seal, cost, have, risky, breakChance, fee, guardOk, guards}}
  { keys: ["forgeEnhancePlan"], optional: true, re: new RegExp(`function (${N})\\(e,t,n,r=e\\[t\\],i=!1\\)\\{let a=${N}\\(r\\);if\\(!r\\|\\|!a\\)return\\{ok:!1,error:\`NOT_GEAR\`\\};if\\(a\\.damaged\\)return\\{ok:!1,error:\`DAMAGED\`\\};let o=a\\.enhance\\+1`) },
  // 升階：(背包, 格, 道具格) → {ok, error, plan:{rate, cost, have, nextGrade, dropChance, guardOk, guards}}
  { keys: ["forgeUpgradePlan"], optional: true, re: new RegExp(`function (${N})\\(e,t,n=e\\[t\\]\\)\\{let r=${N}\\(n\\);if\\(!r\\)return\\{ok:!1,error:\`NOT_RARE\`\\};if\\(r\\.damaged\\)return\\{ok:!1,error:\`DAMAGED\`\\};let i=r\\.grade\\+1`) },
  // 提升稀有度：可當材料的背包格 (背包, 主件格, 主件) → [格…]、設定 {copies, rate, rateHigh, rateEpic}
  { keys: ["forgeFuseMaterials"], optional: true, re: new RegExp(`var (${N})=\\(e,t,n=e\\[t\\]\\)=>e\\.flatMap\\(\\(r,i\\)=>r&&i!==t&&${N}\\(e,t,i,n\\)===void 0\\?\\[i\\]:\\[\\]\\)`) },
  { keys: ["forgeFuseConf"], optional: true, re: new RegExp(`(${N})=\\{copies:\\d+,rate:\\d+,rateHigh:\\d+,rateEpic:\\d+\\}`) },
  // 洗鍊：這次要幾顆封印之石的破片、多少金幣（照這件洗過幾次）
  { keys: ["forgeRerollStones", "forgeRerollGold"], optional: true, re: new RegExp(`(${N})=e=>Math\\.min\\(5,1\\+Math\\.max\\(0,e\\)\\),${N}=\\[[\\de,]+\\],(${N})=e=>`) },
  // 錯誤代碼 → 遊戲的中文訊息（ENHANCE_NO_SEAL → 印記不夠…）
  { keys: ["forgeErr"], optional: true, re: new RegExp(`return\\{error:(${N})\\(e instanceof ${N}\\?e\\.code:\`UNKNOWN\`\\)\\}`) },
  // 信箱領附件：遊戲自己的流程（先 leaveRoom{mailbox} 離房、做完 callback 再回原本那張圖）；遊戲在房間裡領附件一定要走這個
  { keys: ["mailLeave"], optional: true, re: new RegExp(`async function (${N})\\(e\\)\\{let t=${N}\\(\\)\\.roomMeta;if\\(!t\\)throw Error\\(\`請先進入遊戲。\`\\);let n=await ${N}\\.request\\(\\{op:\`leaveRoom\`,mailbox:!0\\}\\)`) },
  // 世界王：按「立即參戰」前遊戲先記下原本的地圖（wbMark），結算後「返回原本位置」按鈕（wbReturn）照這個記錄 joinRoom 回去
  { keys: ["wbMark"], optional: true, re: new RegExp(`function (${N})\\(\\)\\{let e=${N}\\.getState\\(\\);e\\.room\\?\\.status===\`in\`&&!e\\.roomMeta\\?\\.duel&&!e\\.roomMeta\\?\\.practice&&e\\.roomMeta\\?\\.worldBoss===void 0&&\\(${N}=\\{mapId:e\\.room\\.mapId`) },
  { keys: ["wbReturn"], optional: true, re: new RegExp(`async function (${N})\\(\\)\\{${N}\\.getState\\(\\)\\.clearRoomState\\(\\);let e=${N}\\.getState\\(\\);if\\(${N}\\)\\{let e=${N};return ${N}=null,${N}\\(e\\.mapId,e\\.town\\?\\{town:!0\\}:\\{quick:!0\\}\\)\\}`) },
  { keys: ["expProgress"], re: new RegExp(`function (${N})\\(e,t\\)\\{let n=${N}\\(e\\);return\\{current:Math\\.max\\(0,t-n\\.expMin\\),needed:n\\.expMax-n\\.expMin\\+1\\}\\}`) },
];

/** 回傳 { code, found:{key:name}, missing:[key] }；code 是加了接出程式的主程式。 */
function patchBoot(code) {
  const found = {}, missing = [], wraps = {};
  for (const f of FINDERS) {
    let m = null;
    for (const re of f.res || [f.re]) if ((m = code.match(re))) break; // 有好幾種樣式的：依序試，第一個找到的算
    f.keys.forEach((k, i) => (m ? (found[k] = m[i + 1]) : !f.optional && missing.push(k)));
    if (m && f.wrap) wraps[f.keys[0]] = f.wrap;
  }
  // 每個各自 try：萬一某個名字不在最外層（拿不到），不會連累其他的
  const lines = Object.entries(found).map(([k, v]) => `try{g.${k}=${wraps[k] ? wraps[k](v) : v}}catch(e){}`).join("");
  // New releases split shared helpers into session-*.js. Each module contributes
  // bindings from its own scope; derive missing keys after every contribution.
  const required = FINDERS.filter(f => !f.optional).flatMap(f => f.keys);
  const tail = `\n;(()=>{const g=window.__rajaGame||(window.__rajaGame={});${lines}g.missing=${JSON.stringify(required)}.filter(k=>g[k]===undefined);})();\n`;
  return { code: code + tail, found, missing };
}

module.exports = { patchBoot, FINDERS };
