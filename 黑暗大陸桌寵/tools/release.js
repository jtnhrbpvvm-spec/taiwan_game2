// 發佈新版桌寵：npm run release（先打包，再跑這支）。
// 安裝檔和 blockmap 用 gh 上傳到 GitHub Releases 的 downloads（不放進倉庫，網站才不會太大），
// latest.yml 改成指向 Releases 的完整網址後複製到「黑暗大陸桌寵」資料夾最上層，資料夾裡的舊安裝檔刪掉，
// 再把教學網頁 index.html 的下載按鈕（DOWNLOAD:START～END）改成這一版。需要先用 gh auth login 登入。
// 之後 commit、推到 taiwan_game2 的 main，已安裝的桌寵最慢 30 分鐘內（或下次打開時）就會自動下載新版。
// 記得每次發佈前先把 package.json 的 version 加一（例如 1.0.0 → 1.0.1），版本號沒變桌寵不會更新。
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const REPO = "jtnhrbpvvm-spec/taiwan_game2";
const REL = `https://github.com/${REPO}/releases/download/downloads/`;

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const { version } = require(path.join(root, "package.json"));
const setup = `dark-continent-pet-setup-${version}.exe`;
const files = ["latest.yml", setup, `${setup}.blockmap`];

for (const f of files) {
  if (!fs.existsSync(path.join(dist, f))) throw new Error(`dist/ 裡找不到 ${f}，先跑 npm run dist`);
}
for (const f of fs.readdirSync(root)) {
  if (/^dark-continent-pet-setup-.*\.exe(\.blockmap)?$/.test(f)) fs.rmSync(path.join(root, f));
}
// 先上傳安裝檔，再放 latest.yml，避免已安裝的桌寵看到新版卻下載不到
execFileSync("gh", ["release", "upload", "downloads", "-R", REPO, "--clobber",
  path.join(dist, setup), path.join(dist, `${setup}.blockmap`)], { stdio: "inherit" });
const yml = fs.readFileSync(path.join(dist, "latest.yml"), "utf8")
  .replace(new RegExp(`^(\\s*-?\\s*(?:url|path): )${setup.replace(/\./g, "\\.")}\\s*$`, "gm"), `$1${REL}${setup}`);
if (!yml.includes(REL + setup)) throw new Error("latest.yml 改不到安裝檔網址，先不要推");
fs.writeFileSync(path.join(root, "latest.yml"), yml);

const page = path.join(root, "index.html");
const mb = Math.round(fs.statSync(path.join(dist, setup)).size / 1024 / 1024);
const block = `<!-- DOWNLOAD:START 這一段由 tools/release.js 在每次發佈時自動改寫，不要手動改 -->
          <a class="button" href="${REL}${setup}" download>下載安裝檔</a>
          <p class="meta">版本 ${version}・約 ${mb} MB・Windows 10／11（64 位元）</p>
          <!-- DOWNLOAD:END -->`;
const html = fs.readFileSync(page, "utf8");
if (!/<!-- DOWNLOAD:START[\s\S]*?<!-- DOWNLOAD:END -->/.test(html)) throw new Error("index.html 找不到 DOWNLOAD:START～END");
fs.writeFileSync(page, html.replace(/<!-- DOWNLOAD:START[\s\S]*?<!-- DOWNLOAD:END -->/, block));
console.log(`已上傳 ${setup} 到 Releases，latest.yml 和下載頁已改好。commit 後推到 main 就會發佈。`);
