# 台股即時看盤 - Windows 本機小程式
# 作用：在你自己的電腦上開一個只有本機能連的小伺服器 (http://localhost:8787)，
# 替網頁去證交所、期交所的公開行情網站拿報價，再交給網頁顯示。
# 只用 Windows 內建的 PowerShell，不需要安裝任何東西。關掉這個視窗就會停止。

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$TwseBase = 'https://mis.twse.com.tw'
$TaifexBase = 'https://mis.taifex.com.tw'
$Cookies = New-Object System.Net.CookieContainer
$script:TwseWarmed = $false

function Invoke-Upstream {
    param([string]$Url, [byte[]]$Body, [string]$Referer)
    $req = [System.Net.HttpWebRequest]::Create($Url)
    $req.CookieContainer = $Cookies
    $req.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    $req.Accept = 'application/json, text/plain, */*'
    if ($Referer) { $req.Referer = $Referer }
    $req.Timeout = 8000
    $req.ReadWriteTimeout = 8000
    $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
    if ($Body) {
        $req.Method = 'POST'
        $req.ContentType = 'application/json'
        $req.ContentLength = $Body.Length
        $rs = $req.GetRequestStream()
        $rs.Write($Body, 0, $Body.Length)
        $rs.Close()
    } else {
        $req.Method = 'GET'
    }
    $resp = $req.GetResponse()
    try {
        $ms = New-Object System.IO.MemoryStream
        $resp.GetResponseStream().CopyTo($ms)
        return ,$ms.ToArray()
    } finally {
        $resp.Close()
    }
}

function Get-Twse([string]$ExCh) {
    if (-not $script:TwseWarmed) {
        try { [void](Invoke-Upstream -Url "$TwseBase/stock/index.jsp") } catch {}
        $script:TwseWarmed = $true
    }
    $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $q = 'ex_ch=' + [Uri]::EscapeDataString($ExCh) + "&json=1&delay=0&_=$ts"
    return ,(Invoke-Upstream -Url "$TwseBase/stock/api/getStockInfo.jsp?$q" -Referer "$TwseBase/stock/index.jsp")
}

function Get-Top20 {
    return ,(Invoke-Upstream -Url 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX20?response=json' -Referer 'https://www.twse.com.tw/')
}

function Get-Taifex([string]$Market, [string]$Cid) {
    $json = '{"MarketType":"' + $Market + '","SymbolType":"F","KindID":"1","CID":"' + $Cid + '"}'
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    return ,(Invoke-Upstream -Url "$TaifexBase/futures/api/getQuoteList" -Body $bytes -Referer "$TaifexBase/futures/")
}

function Get-FutChart([string]$Sym) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes('{"SymbolID":"' + $Sym + '"}')
    return ,(Invoke-Upstream -Url "$TaifexBase/futures/api/getChartData1M" -Body $bytes -Referer "$TaifexBase/futures/")
}

function Send-Bytes($Ctx, [int]$Code, [byte[]]$Bytes, [string]$Type) {
    $r = $Ctx.Response
    $r.StatusCode = $Code
    $r.ContentType = $Type
    $r.AddHeader('Cache-Control', 'no-store')
    $r.AddHeader('Access-Control-Allow-Origin', '*')
    $r.AddHeader('Access-Control-Allow-Private-Network', 'true')
    $r.ContentLength64 = $Bytes.Length
    $r.OutputStream.Write($Bytes, 0, $Bytes.Length)
}

function Send-Error($Ctx, [int]$Code, [string]$Msg) {
    $obj = @{ error = $Msg } | ConvertTo-Json -Compress
    Send-Bytes $Ctx $Code ([System.Text.Encoding]::UTF8.GetBytes($obj)) 'application/json; charset=utf-8'
}

# ---- 啟動（8787 被占用就往後找） ----
$listener = $null
$port = 8787
for ($p = 8787; $p -lt 8807; $p++) {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    try { $l.Start(); $listener = $l; $port = $p; break } catch { $l.Close() }
}
if (-not $listener) {
    Write-Host '找不到可用的連接埠，請關掉其他程式後再試。' -ForegroundColor Red
    exit 1
}

$url = "http://localhost:$port/"
Write-Host ''
Write-Host "  台股即時看盤已啟動：$url" -ForegroundColor Green
Write-Host '  看盤時請保持這個視窗開著；要結束就直接關掉這個視窗。'
Write-Host ''
Start-Process $url

while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.Wait(250)) { }
    $ctx = $task.Result
    try {
        $path = $ctx.Request.Url.AbsolutePath
        $qs = $ctx.Request.QueryString
        if ($ctx.Request.HttpMethod -eq 'OPTIONS') {
            # 書籤工具在別的網站執行時，瀏覽器會先來問可不可以連
            $o = $ctx.Response
            $o.StatusCode = 204
            $o.AddHeader('Access-Control-Allow-Origin', '*')
            $o.AddHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
            $o.AddHeader('Access-Control-Allow-Headers', '*')
            $o.AddHeader('Access-Control-Allow-Private-Network', 'true')
        }
        elseif ($path -eq '/' -or $path -eq '/index.html') {
            $html = [System.IO.File]::ReadAllBytes((Join-Path $Root 'index.html'))
            Send-Bytes $ctx 200 $html 'text/html; charset=utf-8'
        }
        elseif ($path -eq '/api/twse') {
            $exch = [string]$qs['ex_ch']
            if ($exch -cnotmatch '^[A-Za-z0-9_.|]{1,800}$') { Send-Error $ctx 400 'bad ex_ch' }
            else { Send-Bytes $ctx 200 (Get-Twse $exch) 'application/json; charset=utf-8' }
        }
        elseif ($path -eq '/api/top20') {
            Send-Bytes $ctx 200 (Get-Top20) 'application/json; charset=utf-8'
        }
        elseif ($path -eq '/api/taifex') {
            $market = [string]$qs['market']; if (-not $market) { $market = '0' }
            $cid = [string]$qs['cid']; if (-not $cid) { $cid = 'TXF' }
            if ($market -cnotmatch '^[01]$' -or $cid -cnotmatch '^[A-Z]{2,4}$') { Send-Error $ctx 400 'bad params' }
            else { Send-Bytes $ctx 200 (Get-Taifex $market $cid) 'application/json; charset=utf-8' }
        }
        elseif ($path -eq '/api/futchart') {
            $sym = [string]$qs['sym']
            if ($sym -cnotmatch '^[A-Z]{3}[A-L][0-9]-[FM]\z') { Send-Error $ctx 400 'bad sym' }
            else { Send-Bytes $ctx 200 (Get-FutChart $sym) 'application/json; charset=utf-8' }
        }
        else { Send-Error $ctx 404 'not found' }
    }
    catch {
        try { Send-Error $ctx 502 ("上游連線失敗：" + $_.Exception.Message) } catch {}
    }
    finally {
        try { $ctx.Response.Close() } catch {}
    }
}
