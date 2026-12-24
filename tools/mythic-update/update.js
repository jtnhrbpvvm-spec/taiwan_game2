#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════
//  逝幻飄邈版存檔修改器：檢查原作者（tokey1988tw-hub/demonbaby）更新
//
//  node tools/mythic-update/update.js            只檢查：列出新提交、改了哪些檔案、哪些會影響修改器
//  node tools/mythic-update/update.js --regen    另外重新產生 save_mythic/00-game-data.js、21-item-db.js
//  node tools/mythic-update/update.js --test     另外跑自動測試（HP/MP 公式比對、存檔來回）
//  node tools/mythic-update/update.js --regen --test --accept
//                                                 全部做完且測試通過後，把基準提交記到 save_mythic/UPSTREAM.json
//  其他參數：--dir <路徑>  原作者專案的本機副本位置（預設：本 repo 旁邊的 demonbaby-upstream）
//           --ref <提交>  檢查到指定提交（預設：原作者最新版）
//
//  只下載有用到的內容：第一次用 blobless clone（不含檔案內容），之後每次 fetch 只抓新提交，
//  比較差異時只下載有改動的檔案；--regen／--test 才會取出 js、css 與根目錄檔案（不含圖片、音效）。
//  遊戲檔案只放在 repo 外面的副本資料夾，不會進到本 repo。
// ════════════════════════════════════════════════════════════════
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const UPSTREAM_URL = 'https://github.com/tokey1988tw-hub/demonbaby.git';
const REPO = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(REPO, 'save_mythic');
const BASE_FILE = path.join(DATA_DIR, 'UPSTREAM.json');

// 會影響修改器的遊戲檔案與原因
const KEY_FILES = {
  'js/00-data.js': '物品、技能、套裝資料（需 --regen）',
  'js/13-shop-save.js': '存檔格式、簽章、匯入匯出驗證（需人工檢查修改器的讀寫）',
  'js/02-stats-recompute.js': 'HP/MP 等能力計算（需 --test 確認 HP/MP 公式）',
  'js/08-items-equip.js': '職業可裝備規則（需 --regen）',
  'js/01-drops-config.js': '體質／精神成長、職業可用技能、卡片（需 --regen --test）',
  'js/15-cards.js': '卡片收集（需 --regen）',
  'js/22-pets.js': '寵物種類與欄位（需 --regen）',
  'js/16-equip-book.js': '裝備收集冊分類（需 --regen）',
  'js/18-misc-book.js': '道具收集冊分類（需 --regen）',
  'js/10-ui-tabs.js': '武器分類、巨靈願望（需 --regen）',
  'js/11-world-map.js': '地圖清單（需 --regen）',
  'js/45-endgame-affixes.js': '遠古銘刻等終局詞綴（需 --test 確認 HP/MP 公式）',
  'js/44-relic-stones.js': '遺物石欄位、孔數、啟靈詞綴（需 --regen --test，並確認遺物石欄位沒有改名）',
  'js/33-reforge-system.js': '重鑄詞綴池、槽數（需 --regen --test）',
  'js/35-quality-upgrade.js': '品質名稱、上限（需 --regen --test）',
  'js/36-relic-breakthrough.js': '遺物突破（目前只剩箭矢與寵物裝備帶遺物標記且不影響能力；有變動要人工確認修改器是否該支援裝備突破）',
  'js/49-backup-storage.js': '全帳號完整備份格式（需 --test，並人工確認 save_mythic/06b-full-backup.js 的讀寫）',
};

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const CLONE = path.resolve(opt('--dir', path.join(REPO, '..', 'demonbaby-upstream')));
const log = s => console.log(s);

function git(...a) { return execFileSync('git', ['-C', CLONE, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trim(); }

function readBase() {
  try { return JSON.parse(fs.readFileSync(BASE_FILE, 'utf8')); } catch (e) { return null; }
}

function ensureClone() {
  if (CLONE === REPO || CLONE.startsWith(REPO + path.sep)) throw new Error('原作者副本不能放在本 repo 裡面（會把遊戲檔案提交進來）：' + CLONE);
  if (!fs.existsSync(path.join(CLONE, '.git'))) {
    log(`第一次使用：下載原作者專案的提交紀錄到 ${CLONE}（不含檔案內容）`);
    execFileSync('git', ['clone', '--filter=blob:none', '--no-checkout', UPSTREAM_URL, CLONE], { stdio: 'inherit' });
    git('sparse-checkout', 'set', '--no-cone', '/*.*', '/js/', '/css/');
  }
  git('fetch', '--quiet', '--filter=blob:none', 'origin');
}

function gameVersionAt(ref) {
  try { const m = /GAME_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(git('show', ref + ':js/00-data.js')); return m ? m[1] : '?'; } catch (e) { return '?'; }
}

async function main() {
  ensureClone();
  const base = readBase();
  const target = git('rev-parse', opt('--ref', 'origin/HEAD'));
  const baseCommit = base && base.commit;
  log(`原作者專案：${UPSTREAM_URL}`);
  log(`修改器目前基準：${baseCommit ? baseCommit.slice(0, 7) + '（' + (base.gameVersion || '?') + '）' : '（未記錄）'}`);
  log(`原作者最新：    ${target.slice(0, 7)}（${gameVersionAt(target)}）`);

  let keyHits = [];
  if (baseCommit === target) {
    log('\n✓ 沒有新的更新。');
  } else if (baseCommit) {
    try { git('cat-file', '-e', baseCommit + '^{commit}'); } catch (e) { throw new Error('找不到基準提交 ' + baseCommit + '（原作者可能改寫了歷史），請用 --regen --test 重新產生並驗證'); }
    const commits = git('log', '--reverse', '--format=%h %ad %s', '--date=short', `${baseCommit}..${target}`).split('\n').filter(Boolean);
    log(`\n新提交 ${commits.length} 個：`);
    commits.forEach(c => log('  ' + c));
    const changed = git('diff', '--name-status', baseCommit, target).split('\n').filter(Boolean).map(l => { const [st, ...f] = l.split('\t'); return { st, f: f[f.length - 1] }; });
    const stat = git('diff', '--stat=120', baseCommit, target).split('\n');
    log(`\n改動的檔案（${changed.length} 個）：`);
    stat.forEach(l => log('  ' + l.trim()));
    keyHits = changed.filter(c => KEY_FILES[c.f]);
    if (keyHits.length) {
      log('\n⚠️ 以下改動可能影響修改器：');
      keyHits.forEach(c => log(`  ${c.f}：${KEY_FILES[c.f]}`));
      const saveDiff = keyHits.some(c => c.f === 'js/13-shop-save.js') ? git('diff', '-U0', baseCommit, target, '--', 'js/13-shop-save.js') : '';
      const watch = saveDiff.split('\n').filter(l => /^[+-][^+-]/.test(l) && /SAVE_VERSION|_validatePortableSave|SIG[12]|_signSave|importSave|exportSave|lineage_idle_save|LZ1|compressToUTF16/.test(l));
      if (watch.length) { log('\n  存檔格式相關的改動行：'); watch.slice(0, 30).forEach(l => log('    ' + l.slice(0, 200))); }
      if (!flag('--regen') && !flag('--test')) log('\n建議執行：node tools/mythic-update/update.js --regen --test');
    } else {
      log('\n✓ 沒有動到修改器用到的檔案，修改器不需要更新。');
      if (!flag('--regen') && !flag('--test') && !flag('--accept')) log('（要把基準移到最新版，可執行：node tools/mythic-update/update.js --accept）');
    }
  } else {
    log('\n沒有基準記錄：請執行 --regen --test --accept 產生資料並記錄基準。');
  }

  let testsOk = null;
  if (flag('--regen') || flag('--test')) {
    let chromium;
    try { ({ chromium } = require('playwright')); } catch (e) { throw new Error('--regen／--test 需要 Playwright：請先在本資料夾執行 npm install playwright，再執行 npx playwright install chromium'); }
    log(`\n取出原作者 ${target.slice(0, 7)} 的 js、css 與根目錄檔案…`);
    git('checkout', '--quiet', '--detach', target);
    const { serve } = require('./lib/serve');
    const gameSrv = await serve(CLONE), edSrv = await serve(REPO);
    const exe = process.env.PW_CHROMIUM || undefined;   // 需要時可指定 Chromium 執行檔
    const browser = await chromium.launch({ args: ['--mute-audio'], executablePath: exe });
    try {
      if (flag('--regen')) {
        log('▶ 重新產生修改器資料');
        const pg = await (await browser.newContext()).newPage();
        await pg.goto(gameSrv.url + 'index.html', { waitUntil: 'load' });
        await pg.waitForTimeout(3000);
        const r = await require('./lib/gen').gen(pg, DATA_DIR, target);
        log(`  ✓ ${r.ver}：物品 ${r.items} 筆（${r.summary}）`);
      }
      if (flag('--test')) {
        const fails = await require('./lib/tests').runAll(browser, gameSrv.url, edSrv.url, log, { hpCases: +opt('--hp-cases', 400), only: opt('--only', ''), saveChars: flag('--save-chars') });
        testsOk = !fails.length;
        log(testsOk ? '\n✓ 全部測試通過' : `\n✗ ${fails.length} 項失敗：`);
        fails.forEach(f => log('  - ' + f));
      }
    } finally {
      await browser.close();
      await gameSrv.close(); await edSrv.close();
    }
  }

  if (flag('--accept')) {
    if (opt('--only', '')) { log('\n--only 只跑部分測試，不更新基準。'); process.exitCode = 1; return; }
    if (flag('--test') && !testsOk) { log('\n測試沒有全部通過，不更新基準。'); process.exitCode = 1; return; }
    if (keyHits.length && !flag('--regen')) { log('\n有影響修改器的改動，請先 --regen --test，不更新基準。'); process.exitCode = 1; return; }
    fs.writeFileSync(BASE_FILE, JSON.stringify({ repo: UPSTREAM_URL, commit: target, gameVersion: gameVersionAt(target), checked: new Date().toISOString().slice(0, 10) }, null, 2) + '\n');
    log(`\n✓ 基準已更新為 ${target.slice(0, 7)}（記錄在 save_mythic/UPSTREAM.json）`);
  }
  if (testsOk === false) process.exitCode = 1;
}

main().catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; });
