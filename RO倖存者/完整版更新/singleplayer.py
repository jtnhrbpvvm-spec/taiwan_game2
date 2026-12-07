"""RO Survivors local single-player host. Only the launcher update check uses the internet."""
import argparse, hashlib, http.server, json, mimetypes, os, re, shutil, socket, subprocess, sys, threading, time, urllib.request, webbrowser
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

HERE = Path(__file__).resolve().parent
GAME = HERE / 'game'
SAVES = HERE / 'saves'
LOCK = threading.Lock()
PATCHES = {}
MAX_SAVE = 20 * 1024 * 1024
PORT = 8395

# Launcher updates: only these files of our own may be replaced; saves are never touched.
UPDATE_URL = os.environ.get('RO_SP_UPDATE_URL') or 'https://jtnhrbpvvm-spec.github.io/taiwan_game2/' + quote('RO倖存者/完整版更新') + '/'
UPDATE_FILES = {'singleplayer.py', 'offline.js', 'offline.css', 'promotion.js', '說明.txt'}
# Old files players no longer need; moved into dev-tools\previous on startup, never deleted outright.
OBSOLETE_FILES = ('capture.py', 'capture-report.json')
# Applied to the game bundle when it is served, so a stock bundle gets the same changes.
BUNDLE_EDITS = [
    ('extended jobs unlocked', 'return Pt7().unlocks.includes(a);', 'return true;'),
    ('no idle disconnect', 'e.dev || (Iv2 = window.setInterval(', 'true || (Iv2 = window.setInterval('),
    ('chat input enabled', 'this.input.disabled = !ws2()', 'this.input.disabled = false'),
    ('plaza chat offline', 'fe7.setPet(Zn2(e) && oo2(Zn2(e)));', 'fe7.setPet(Zn2(e) && oo2(Zn2(e))), fe7.chat || (fe7.chat = new mG2({ send: () => false, whisper: () => false, emote: () => true, command: () => false, onFocus: () => fe7.keys.clear(), pick: () => {}, setLang: () => {} }));'),
    ('chat commands','const x11 = DM2(g10);', 'if (window.__roChatCommand && window.__roChatCommand(g10, this)) return;\n          const x11 = DM2(g10);'),
    ('gm invincible', 'if (this.player.dead || this.god ||', 'if (this.player.dead || this.god || window.__roGM?.god ||'),
    ('gm attack multiplier', 'let i10 = o ? 1 : this.damageMultiplier() * (0.9 + Ha() * 0.2);', 'let i10 = (o ? 1 : this.damageMultiplier() * (0.9 + Ha() * 0.2)) * (window.__roGM?.atk || 1);'),
    ('gm stats kept', 'tU(e.level, e.stats) < 0 && (e.stats = cJ())', '!e.gmStats && tU(e.level, e.stats) < 0 && (e.stats = cJ())'),
]
# Gives the single-player menu and GM panel access to the game's own data and item rules.
BUNDLE_APPEND = '''
window.__roGameApi = {
  items: () => Lo, qualities: () => Ff, stages: () => We3, manifest: () => Ma.manifest,
  itemName: Rg, itemIcon: IY, cardName: qg, cardIcon: NY,
  newItem: Eh2, cardSlots: jX, affixes: BJ, tierOf: En, stageLevel: Mh2,
  characters: Tn2, character: it4, saveCharacter: io2, account: Pt7, saveAccount: Yo2, addKafra: Lw2, jobMax: Wi2,
  run: () => X14, current: () => Ht4, statMax: () => QV, levelMax: () => wQ,
};
'''

def version_tuple(text):
    return tuple(int(x) for x in re.findall(r'\d+', str(text))) or (0,)

def local_version():
    try: return str(json.loads((HERE/'version.json').read_text(encoding='utf8')).get('version', '0'))
    except (OSError, ValueError): return '0'

def fetch_update(rel, timeout=8):
    req = urllib.request.Request(UPDATE_URL + quote(rel) + '?t=%d' % time.time(), headers={'User-Agent': 'RO-Survivors-Singleplayer-Updater', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read(MAX_SAVE + 1)

def self_update():
    """Install a newer launcher release from GitHub. Returns True when singleplayer.py changed."""
    current = local_version()
    try:
        info = json.loads(fetch_update('version.json').decode('utf8'))
        remote, files = str(info['version']), info['files']
        if version_tuple(remote) <= version_tuple(current):
            print(f'已是最新版本（{current}）。', flush=True)
            return False
        if not isinstance(files, dict) or not files or not set(files) <= UPDATE_FILES:
            raise ValueError('更新清單包含不允許的檔案')
        print(f'發現新版本 {remote}（目前 {current}），正在下載…', flush=True)
        new = {}
        for name, digest in files.items():
            target = HERE/name
            if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest: continue
            data = fetch_update(name, 30)
            if hashlib.sha256(data).hexdigest() != digest: raise ValueError(f'{name} 檢查碼不符')
            new[name] = data
        backup = HERE/'dev-tools'/'previous'/('update-' + time.strftime('%Y%m%d-%H%M%S'))
        if new: backup.mkdir(parents=True, exist_ok=True)
        for name, data in new.items():
            target = HERE/name
            if target.is_file(): shutil.copy2(target, backup/name)
            temp = target.with_name(target.name + '.download')
            temp.write_bytes(data)
            os.replace(temp, target)
        (HERE/'version.json').write_text(json.dumps({'version': remote}, ensure_ascii=False), encoding='utf8')
        print(f'已更新到 {remote}。' + (f'舊檔備份：{backup}' if new else ''), flush=True)
        return 'singleplayer.py' in new
    except Exception as exc:
        print(f'無法檢查更新，直接啟動目前版本（{current}）：{exc}', flush=True)
        return False

def remove_obsolete():
    found = [name for name in OBSOLETE_FILES if (HERE/name).is_file()]
    if not found: return
    backup = HERE/'dev-tools'/'previous'/('removed-' + time.strftime('%Y%m%d-%H%M%S'))
    try:
        backup.mkdir(parents=True, exist_ok=True)
        for name in found: shutil.move(str(HERE/name), str(backup/name))
        print(f'已移除不再需要的檔案：{"、".join(found)}（移到 {backup}）', flush=True)
    except OSError as exc:
        print(f'無法移除舊檔案：{exc}', flush=True)

def patched_bundle(data):
    text = data.decode('utf8')
    for name, before, after in BUNDLE_EDITS:
        if text.count(before) == 1: text = text.replace(before, after)
        elif after not in text: print(f'注意：遊戲版本不同，未套用「{name}」', flush=True)
    if 'window.__roGameApi' not in text: text += BUNDLE_APPEND
    return text.encode('utf8')

def patched_main(data):
    text = data.decode('utf8')
    edits = [
        ('host', 'function Yc(){return ly===null&&(ly=o_.includes(i_(location.hostname))),ly}', 'function Yc(){return true}'),
        ('local entry', 'tt.enabled=!0,tt.login=', 'tt.enabled=!1,tt.login='),
        ('account notice', 'function AV(){if(Tt()||ws())return;', 'function AV(){return;'),
        ('entry gate', 'function Bv(a){if(Tt())return a();', 'function Bv(a){return a();'),
        ('plaza online', 'e.dev||r.then(()=>fe===i&&i.goOnline(e.name,Uf(e),HA(e)))', 'void 0'),
    ]
    edits.extend([('promotion prompt', 'async function os(a){if(Ib())return S3();X&&ll();const e=it(a);', 'async function os(a){if(Ib())return S3();X&&ll();await offlineMaybePromote(a);const e=it(a);'), ('second job tower', 'function Au(a){return!!a.promotion}', 'function Au(a){return!!a.promotion||Ie(a.job).rank===2}'), ('job exp runtime setup', 'this.jobMax=e.job?Wi(e.job):50,', 'this.jobNeed=level=>offlineJobNeed(e.job,level),this.jobMax=e.job?Wi(e.job):50,'), ('job exp runtime', 'Xu(this.jobLevel,this.jobExp,e,vh,this.jobMax)', 'Xu(this.jobLevel,this.jobExp,e,this.jobNeed,this.jobMax)'), ('job exp settlement', 'Xu(a.jobLevel,a.jobExp,i,vh,Wi(a.job))', 'Xu(a.jobLevel,a.jobExp,i,level=>offlineJobNeed(a.job,level),Wi(a.job))'), ('job exp result display', 'c(s.jobExp,vh(s.jobLevel),s.jobLevel>=Wi(s.job),!0)', 'c(s.jobExp,offlineJobNeed(s.job,s.jobLevel),s.jobLevel>=Wi(s.job),!0)'), ('job exp character display', 'ae=vh(t.jobLevel);', 'ae=offlineJobNeed(t.job,t.jobLevel);'), ('castle promotion confirmation', 'function fA(a,e){const t=sr(a.id);return new Promise(s=>pl({title:d("¡Ascenso de job!"),subtitle:d("Elige tu 2nd job"),hint:"",cards:t.map(n=>({color:"#7fb2ff",icon:re.icons.get(`job_${n.id==="bard"&&e==="f"?"dancer":n.id}`)??"",badge:d("2nd job"),name:Ta(n,e),sub:d("Desde {job}",{job:Ta(a,e)}),lines:[n.desc]})),onPick:n=>s(t[n])}))}', 'function fA(a,e){return offlineChoosePromotion(a,e,false)}')])
    edits.extend([('second job keeps castle access', 'c=!s.jobLvMin||a.jobLevel>=s.jobLvMin,', 'c=!s.jobLvMin||a.jobLevel>=s.jobLvMin||Ie(a.job).rank===2,'), ('promotion achievements', 'a.flatMap(s=>s.promotion?[s.promotion]:[])', 'a.flatMap(s=>s.promotion?[s.promotion]:Ie(s.job).rank===2?[s.job]:[])'), ('castle recognizes second jobs', 'alreadyPromoted(){const t=this.g.look;return t!=null&&t.promotion?Ta(Ie(t.promotion),t.look.gender):null}', 'alreadyPromoted(){const t=this.g.look;return t!=null&&t.promotion?Ta(Ie(t.promotion),t.look.gender):t&&this.g.classDef.rank===2?Ta(this.g.classDef,t.look.gender):null}')])
    edits.append(('extended jobs unlocked', 'function oC(a){return Pt().unlocks.includes(a)}', 'function oC(a){return true}'))
    for name, before, after in edits:
        count = text.count(before)
        if count != 1:
            raise ValueError(f'Game version mismatch: {name}: expected 1, got {count}')
        text = text.replace(before, after)
    # Locally hosted guest saves retain the original client-side progression paths.
    return (text+'\n'+(HERE/'promotion.js').read_text(encoding='utf8')).encode('utf8')

def entry_html(data):
    text = data.decode('utf8')
    matches = re.findall(r'<script\b[^>]*type="module"[^>]*src="([^"]+)"[^>]*>\s*</script>', text)
    matches = [src for src in matches if re.search(r'(?:^|/)build/main-[\w-]+\.js$', src)]
    if len(matches) != 1:
        raise ValueError('Expected one game module entry')
    entry = matches[0]
    text = re.sub(r'<link\b[^>]*rel="modulepreload"[^>]*>', '', text)
    text = re.sub(r'<script\b[^>]*type="module"[^>]*src="[^"]+"[^>]*>\s*</script>', '', text)
    text = text.replace('<head>', '<head><link rel="stylesheet" href="/__offline/style.css">', 1)
    boot = '<script>window.__RS_ENTRY__=' + json.dumps(entry) + ';</script><script src="/__offline/client.js"></script>'
    return text.replace('</body>', boot + '</body>').encode('utf8')

def account_name(value):
    name = str(value or '').strip()
    if not 1 <= len(name) <= 32 or any(ord(c) < 32 for c in name):
        raise ValueError('帳號名稱需為 1～32 個字，不可包含控制字元')
    return name

def save_path(name):
    return SAVES / (hashlib.sha256(name.encode('utf8')).hexdigest()[:24] + '.json')

def read_save(name):
    path = save_path(name)
    if path.is_file():
        data = json.loads(path.read_text(encoding='utf8'))
        if data.get('account') != name:
            raise ValueError('存檔名稱不符')
        return data
    return {'account':name, 'data':{}, 'revision':0, 'updatedAt':0}

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def send_bytes(self, data, mime, status=200):
        if self.command == 'POST' and status >= 400: self.close_connection = True
        self.send_response(status)
        if self.close_connection: self.send_header('Connection', 'close')
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store' if mime.startswith('text/html') or self.path.startswith('/__offline') else 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'")
        self.end_headers()
        if self.command != 'HEAD':
            try: self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError): pass

    def reply(self, obj, status=200):
        return self.send_bytes(json.dumps(obj, ensure_ascii=False).encode('utf8'), 'application/json; charset=utf-8', status)

    def allowed(self):
        hosts = {f'127.0.0.1:{PORT}', f'localhost:{PORT}'}
        if self.headers.get('Host') not in hosts: return False
        origin = self.headers.get('Origin')
        return not origin or origin in {'http://' + h for h in hosts}

    def do_GET(self):
        if not self.allowed(): return self.reply({'error':'Local requests only'},403)
        url = urlsplit(self.path)
        path = unquote(url.path)
        try:
            if path == '/__offline/profile':
                name = account_name(parse_qs(url.query).get('name',[''])[0])
                with LOCK: data = read_save(name)
                return self.reply(data)
            if path == '/__offline/profiles':
                profiles = []
                for p in SAVES.glob('*.json'):
                    if p.name.endswith('.previous.json'): continue
                    try:
                        doc=json.loads(p.read_text(encoding='utf8'))
                        profiles.append({'name':doc['account'],'updatedAt':doc['updatedAt']})
                    except (OSError, ValueError, KeyError): pass
                return self.reply(sorted(profiles,key=lambda x:x['updatedAt'],reverse=True))
            if path == '/__offline/health':
                return self.reply({'mode':'singleplayer','version':'20261130_9742f92f6','launcher':local_version(),'pid':os.getpid(),'internet':False})
            if path == '/status.json': return self.reply({'state':'ok'})
            if path.startswith('/api/') or path == '/ws':
                return self.reply({'error':'offline','message':'單人版不使用官方伺服器'},503)
            if path == '/sw.js':
                return self.send_bytes(b"self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));",'text/javascript')
            if path.startswith('/__offline/'):
                files={'/__offline/client.js':'offline.js','/__offline/style.css':'offline.css'}
                if path not in files: return self.reply({'error':'not found'},404)
                full=HERE/files[path]
            else:
                full=(GAME/('index.html' if path=='/' else path.lstrip('/'))).resolve()
                if not full.is_relative_to(GAME.resolve()): return self.reply({'error':'bad path'},400)
            if not full.is_file():
                with open(HERE/'missing-assets.txt','a',encoding='utf8') as log: log.write(path+'\n')
                return self.reply({'error':'missing local file','path':path},404)
            data=full.read_bytes()
            if full == GAME/'index.html': data=entry_html(data)
            elif full.parent == GAME/'build' and full.name.startswith('main-') and full.suffix=='.js':
                bundle=HERE/'singleplayer-bundle.js'
                key='bundle' if bundle.is_file() else full.name
                if key not in PATCHES: PATCHES[key]=patched_bundle(bundle.read_bytes()) if bundle.is_file() else patched_main(data)
                data=PATCHES[key]
            mime={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.json':'application/json'}.get(full.suffix) or mimetypes.guess_type(full)[0] or 'application/octet-stream'
            return self.send_bytes(data,mime)
        except (ValueError, OSError) as exc:
            return self.reply({'error':str(exc)},500)

    def do_POST(self):
        if not self.allowed(): return self.reply({'error':'Local requests only'},403)
        if urlsplit(self.path).path == '/__offline/shutdown':
            # A newer launcher asks this one to step aside so it can serve the updated files.
            self.close_connection = True
            self.reply({'ok':True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if urlsplit(self.path).path != '/__offline/profile':
            # Legacy online POST bodies must not become the next HTTP/1.1 request.
            self.close_connection = True
            return self.reply({'error':'offline'},503)
        try:
            length=int(self.headers.get('Content-Length',0))
            if not 0 < length <= MAX_SAVE: return self.reply({'error':'Invalid save size'},413)
            doc=json.loads(self.rfile.read(length))
            name=account_name(doc.get('account'))
            state=doc.get('data')
            if not isinstance(state,dict) or not all(isinstance(k,str) and isinstance(v,str) for k,v in state.items()):
                raise ValueError('Invalid save data')
            with LOCK:
                old=read_save(name)
                if doc.get('revision') != old['revision']: return self.reply({'error':'conflict','message':'其他視窗已有較新存檔，請先匯出備份再重新登入'},409)
                result={'account':name,'data':state,'revision':old['revision']+1,'updatedAt':int(time.time()*1000)}
                SAVES.mkdir(exist_ok=True)
                target=save_path(name)
                if target.exists(): target.with_suffix('.previous.json').write_bytes(target.read_bytes())
                temp=target.with_suffix('.tmp')
                temp.write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
                os.replace(temp,target)
            return self.reply({'revision':result['revision'],'updatedAt':result['updatedAt']})
        except (ValueError, OSError) as exc:
            return self.reply({'error':str(exc)},400)

    do_HEAD=do_GET
    def log_message(self, *args): pass

def running_instance(port):
    """Health info of a single-player server already listening on the port, else None."""
    try:
        req = urllib.request.Request(f'http://127.0.0.1:{port}/__offline/health', headers={'Host': f'127.0.0.1:{port}'})
        with urllib.request.urlopen(req, timeout=2) as response:
            info = json.loads(response.read())
        return info if info.get('mode') == 'singleplayer' else None
    except Exception:
        return None

def listening_pids(port):
    try:
        # netstat prints in the system code page; only the ASCII columns are needed.
        out = subprocess.run(['netstat', '-ano', '-p', 'TCP'], capture_output=True, timeout=10).stdout.decode('ascii', 'ignore')
    except (OSError, subprocess.SubprocessError):
        return set()
    pids = set()
    for line in out.splitlines():
        parts = line.split()
        # A listening socket has no remote end (0.0.0.0:0); the state word itself is translated on some systems.
        if len(parts) >= 5 and parts[1] == f'127.0.0.1:{port}' and parts[2] == '0.0.0.0:0' and parts[-1].isdigit():
            pids.add(int(parts[-1]))
    pids.discard(os.getpid())
    return pids

def stop_old_instances(port):
    """An older launcher window left open would keep serving the old game files, so close it first."""
    if not running_instance(port): return
    print('偵測到之前開啟的遊戲伺服器還在執行，正在關閉舊的…', flush=True)
    try:
        req = urllib.request.Request(f'http://127.0.0.1:{port}/__offline/shutdown', data=b'{}', method='POST', headers={'Host': f'127.0.0.1:{port}', 'Content-Type': 'application/json'})
        urllib.request.urlopen(req, timeout=3).read()
    except Exception:
        pass
    for _ in range(20):
        if not running_instance(port): break
        time.sleep(.25)
    else:
        # Launchers before 1.2 have no shutdown request: end the process that answered as our server.
        for pid in listening_pids(port):
            try: os.kill(pid, 9)
            except OSError: pass
        time.sleep(1)

def main():
    global PORT
    parser=argparse.ArgumentParser()
    parser.add_argument('--no-browser',action='store_true')
    parser.add_argument('--port',type=int,default=8395)
    parser.add_argument('--no-update',action='store_true')
    args=parser.parse_args()
    PORT=args.port
    if not args.no_update and self_update():
        print('啟動程式已更新，重新啟動中…',flush=True)
        raise SystemExit(subprocess.call([sys.executable,'-X','utf8','-u',str(Path(__file__).resolve()),*sys.argv[1:],'--no-update']))
    remove_obsolete()
    entry=next((GAME/'build').glob('main-*.js'))
    patched_main(entry.read_bytes())
    bundle=HERE/'singleplayer-bundle.js'
    if bundle.is_file(): PATCHES['bundle']=patched_bundle(bundle.read_bytes())
    else: print('注意：找不到 singleplayer-bundle.js，聊天室、GM 模式等功能無法使用。請確認遊戲資料夾完整。', flush=True)
    stop_old_instances(PORT)
    class LocalServer(http.server.ThreadingHTTPServer):
        request_queue_size = 256
        daemon_threads = True
        # Windows lets a second server share the port silently; refuse that instead.
        allow_reuse_address = False
        def server_bind(self):
            if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'): self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            super().server_bind()
    try:
        server=LocalServer(('127.0.0.1',PORT),Handler)
    except OSError:
        print(f'連接埠 {PORT} 被其他程式占用，無法啟動。請關閉所有「開始遊戲」的黑色視窗後再試一次。', flush=True)
        raise SystemExit(1)
    print(f'RO 倖存者單人版：http://127.0.0.1:{PORT}/\n僅輸入本機帳號名稱，不需要密碼。\n存檔位置：{SAVES}\n關閉此視窗即可停止。',flush=True)
    if not args.no_browser: threading.Timer(.5,lambda:webbrowser.open(f'http://127.0.0.1:{PORT}/')).start()
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()

if __name__=='__main__': main()
