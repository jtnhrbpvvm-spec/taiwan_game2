// 裝備的「取得方式」（商店、獨特裝備掉落、採集、製作、打怪掉落），用遊戲自己「如何取得」視窗的同一套函式算。
//
//   npx electron tools/build-sources.cjs <爬蟲輸出資料夾> <輸出 json> <道具編號 json>
//
// 由 tools/build-codex.mjs 呼叫。做法：在看不見的 Electron 視窗裡用爬蟲抓下來的檔案開遊戲（https://play.17raja.com/ 換成本機檔案，
// 不連伺服器、WebSocket 全擋），主程式 boot-*.js 最後加一行把「如何取得」用到的函式接出來，對每件裝備算一次。
// 遊戲的掉落表、商店實際販售清單、配方都在主程式裡算，靜態抓資料表會不準，所以直接借遊戲的函式。
"use strict";
const { app, BrowserWindow, session } = require("electron");
const fs = require("fs");
const path = require("path");

const [dir, outFile, itemsFile] = process.argv.slice(-3);
const N = "[\\w$]+";
// 遊戲「如何取得」視窗的寫法（v1.3.4238 起主程式拆成 boot-*.js＋session-*.js，各自用自己的變數名，接出程式要加在找到的那個檔尾端）：
//   let n=Ig(e),r=IE(e),i=n.recipe?wn(n.recipe.no):void 0,a=Uc(e)?.map,o=Xp(e),s=o?[]:zE(e),c=BE(e)
//   舊版沒有 a=…?.map（野外掉落）那段，兩種都認。
const MAIN = [
  /let n=([\w$]+)\(e\),r=[\w$]+\?([\w$]+)\(e\):-1,i=n\.recipe\?([\w$]+)\(n\.recipe\.no\):void 0,a=([\w$]+)\(e\)\?\.map,([\w$]+)=([\w$]+)\(e\),[\w$]+=\5\?\[\]:([\w$]+)\(e\),[\w$]+=([\w$]+)\(e\)/, // v1.3.5672 區域變數改名，不寫死 o／s
  /let n=([\w$]+)\(e\),r=([\w$]+)\(e\),i=n\.recipe\?([\w$]+)\(n\.recipe\.no\):void 0,()[\w$]+=([\w$]+)\(e\),[\w$]+=[\w$]+\?\[\]:([\w$]+)\(e\),[\w$]+=([\w$]+)\(e\)/,
];
const SRC_FINDERS = {
  shops: new RegExp(`title:\`商店買：\\$\\{(${N})\\[r\\]\\?\\.name`),
  skill: new RegExp(`title:\`製作：\\$\\{(${N})\\(i\\.skill\\)\\?\\.name`),
  item: new RegExp(`i\\.materials\\.map\\(e=>\`\\$\\{(${N})\\(e\\.itemNo\\)\\?\\.name`),
};
const ITEM_MAPS = [/\.\.\.Array\.from\(([\w$]+)\.values\(\)\)\.filter\([\w$]+=>![\w$]+\([\w$]+\.itemNo\)/, /=e=>([\w$]+)\.get\(e\),[\w$]+=e=>!!e&&\(e\.itemKind===16/, /=\[\.\.\.[\w$]+\.map\(e=>([\w$]+)\.get\(e\.no\)\),\.\.\.Array\.from\(\1\.values\(\)\)/];

/** files: { name: code }；回傳 { name: 要加在尾端的程式 }。 */
function tailsFor(files) {
  const out = {};
  const add = (f, s) => { out[f] = (out[f] || "") + s; };
  const where = (re) => { for (const [f, c] of Object.entries(files)) { const m = c.match(re); if (m) return [f, m]; } return []; };
  let mf, mm;
  for (const re of MAIN) { [mf, mm] = where(re); if (mm) break; }
  if (!mm) throw new Error("遊戲主程式裡找不到「如何取得」的 main，遊戲可能改版了（對照 tools/build-sources.cjs）");
  const code = files[mf], m = {};
  for (const [k, re] of Object.entries(SRC_FINDERS)) { const hit = code.match(re); if (!hit) throw new Error(`「如何取得」的 ${k} 找不到`); m[k] = hit[1]; }
  const [info, shopIdx, recipe, wild, unique, drops, pelts] = mm.length === 9 ? [...mm.slice(1, 5), ...mm.slice(6)] : mm.slice(1); // 新寫法多抓一個區域變數名
  const wildMaps = wild ? (code.match(/title:`野外掉落`,children:\[([\w$]+)\.find\(e=>e\.id===a\)\?\.name/) || [])[1] : undefined;
  add(mf, `
;(()=>{window.__rajaSrc=(e)=>{let n=${info}(e),r=${shopIdx}(e),i=n.recipe?${recipe}(n.recipe.no):void 0,a=${wild ? `${wild}(e)?.map` : "void 0"},s=${unique}(e),c=s?[]:${drops}(e),l=${pelts}(e);
const o={};if(r>=0)o.shop=${m.shops}[r]?.name||"商店";if(s)o.unique=String(s);if(n.gather)o.gather={name:n.gather.name,level:n.gather.level};
if(a)o.wild=${wildMaps ? `${wildMaps}.find(t=>t.id===a)?.name||String(a)` : "String(a)"};
if(i)o.craft={skill:${m.skill}(i.skill)?.name||"製作",min:i.min,materials:i.materials.map(t=>[${m.item}(t.itemNo)?.name??String(t.itemNo),t.amount])};
if(l.length)o.pelts=l;if(c.length)o.drops=c.map(t=>[t.map,t.monsters.map(m=>typeof m==="string"?m:m.name)]);return o;};})();
`);
  let [imf, im] = [];
  for (const re of ITEM_MAPS) { [imf, im] = where(re); if (im) break; }
  if (!im) throw new Error("找不到執行時道具表");
  add(imf, `\n;window.__rajaItems=()=>Array.from(${im[1]}.values());\n`);
  const [tf, titles] = where(/(?:var |,)([\w$]+)=\[\{id:1,name:\x60[^\x60]+\x60,rule:/);
  const [bf, bosses] = where(/(?:var |,)([\w$]+)=\[\{id:0,key:\x60orcMage\x60/);
  const [uf, uniques] = where(/(?:var |,)([\w$]+)=\[\{no:\d+,name:\x60[^\x60]+\x60,level:\d+,base:\d+,power:/);
  add(tf || imf, `\n;window.__rajaExtraTitles=()=>${titles ? titles[1] : "[]"};\n`);
  add(bf || imf, `\n;window.__rajaExtraBosses=()=>${bosses ? bosses[1] : "[]"};\n`);
  add(uf || imf, `\n;window.__rajaExtraUniques=()=>${uniques ? uniques[1] : "[]"};\n`);
  return out;
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wasm": "application/wasm" };

app.commandLine.appendSwitch("mute-audio");
app.whenReady().then(async () => {
  const fail = (e) => { console.error(e.message || e); app.exit(1); };
  try {
    const root = path.resolve(dir);
    const codeFiles = Object.fromEntries(fs.readdirSync(path.join(root, "app")).filter(n=>/^(boot|session)-.*\.js$/.test(n)).map(n=>[n, fs.readFileSync(path.join(root, "app", n), "utf8")]));
    const tails = tailsFor(codeFiles);
    const ses = session.fromPartition("raja-sources-build");
    // 不連伺服器：WebSocket、其他網站全擋
    ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^wss?:/.test(d.url) || !/^https:\/\/play\.17raja\.com\//.test(d.url) && !/^(devtools|data|blob):/.test(d.url) }));
    ses.protocol.handle("https", async (req) => {
      const u = new URL(req.url);
      let p = decodeURIComponent(u.pathname);
      if (p === "/") p = "/index.html";
      const f = path.join(root, p);
      if (u.host !== "play.17raja.com" || !f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response("", { status: 404 });
      let body = fs.readFileSync(f);
      const tail = tails[path.basename(p)];
      if (p.startsWith("/app/") && tail) body = Buffer.from(body.toString("utf8") + tail);
      if (process.env.SRC_DEBUG && /^\/app\/index-/.test(p)) body = Buffer.from("window.addEventListener(\"error\",e=>console.log(\"ERR\",e.message));window.addEventListener(\"unhandledrejection\",e=>console.log(\"REJ\",e.reason&&(e.reason.stack||e.reason)));\n" + body.toString("utf8"));
      if (p === "/sw.js") return new Response("", { status: 404 }); // 不要裝 Service Worker
      return new Response(body, { headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } });
    });
    const win = new BrowserWindow({ show: false, webPreferences: { session: ses } });
    win.webContents.setAudioMuted(true);
    if (process.env.SRC_DEBUG) { win.webContents.on("console-message", (e, l, msg) => console.log("[page]", String(msg).slice(0, 300))); ses.webRequest.onCompleted((d) => d.statusCode >= 400 && console.log("[404]", d.url)); }
    await win.loadURL("https://play.17raja.com/");
    const end = Date.now() + 60000;
    while (!(await win.webContents.executeJavaScript("typeof window.__rajaSrc === 'function' && typeof window.__rajaItems === 'function'"))) {
      if (Date.now() > end) throw new Error("遊戲主程式 60 秒內沒有載入完（或接出函式失敗）" + JSON.stringify(await win.webContents.executeJavaScript("[typeof window.__rajaSrc,typeof window.__rajaItems,typeof window.__rajaExtraTitles,document.body.innerText.slice(0,200)]")));
      await new Promise((r) => setTimeout(r, 500));
    }
    const runtimeItems = await win.webContents.executeJavaScript("window.__rajaItems()");
    const extras = await win.webContents.executeJavaScript("({uniques:window.__rajaExtraUniques(),titles:window.__rajaExtraTitles(),worldBosses:window.__rajaExtraBosses()})");
    const nos = [...new Set([...JSON.parse(fs.readFileSync(itemsFile, "utf8")), ...runtimeItems.map(i=>i.itemNo)])];
    const out = await win.webContents.executeJavaScript(`(() => { const r = {}; for (const no of ${JSON.stringify(nos)}) { try { const o = window.__rajaSrc(no); if (Object.keys(o).length) r[no] = o; } catch (e) { r[no] = { error: String(e && e.message || e) }; } } return r; })()`);
    fs.writeFileSync(outFile + ".items.json", JSON.stringify(runtimeItems));
    fs.writeFileSync(outFile + ".extras.json", JSON.stringify(extras));
    fs.writeFileSync(outFile, JSON.stringify(out));
    app.exit(0);
  } catch (e) { fail(e); }
});
