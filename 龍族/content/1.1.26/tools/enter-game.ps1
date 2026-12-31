# 登入用的 Chrome 排完登入隊、出現「選擇角色」後，幫玩家按角色的「開始」；進到遊戲後回報 INGAME，讓桌寵關掉 Chrome 接手。
#
# 跟 fill-login.ps1 一樣用 Windows 無障礙介面（UI Automation）：照按鈕名稱「用 <角色> 開始遊戲」找到按鈕直接按（Invoke），
# 不搶游標、不模擬鍵盤，也不是 DevTools。帳號密碼、人機驗證、按「登入」仍是玩家自己來（使用者 2026-12-05：登入我來，排隊完讓桌寵按開始）。
#
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File enter-game.ps1 -ProcessId <Chrome 主程序> [-Character <角色名稱 UTF-8 base64>]
# 每有進度輸出一行（桌寵邊讀邊顯示）：
#   QUEUE          畫面在「登入排隊」
#   LINE <n>       排隊畫面上的分流（畫面上的數字，從 1 起算）：桌寵接手時連同一個分流，才不會被當成新登入再排一次
#   CHOOSE <數量>  有好幾個角色、又不知道要哪個：等玩家自己按
#   START <角色>   幫忙按了開始
#   INGAME         進到遊戲了（選角色、排隊、登入畫面都消失一段時間）
#   GONE           Chrome 視窗關掉了
#   TIMEOUT / ERROR <原因>
param(
  [Parameter(Mandatory = $true)][int]$ProcessId,
  [string]$Character = "",
  [int]$TimeoutMin = 40,
  [switch]$DryRun # 測試用：只回報看到什麼，不按任何按鈕
)
$ErrorActionPreference = "Stop"
# 這個檔案要存成 UTF-8 含 BOM：Windows PowerShell 5 沒有 BOM 時會把腳本當 ANSI 讀，中文會變亂碼
$U = { param($s) [regex]::Unescape($s) }
$START_PREFIX = & $U '用 '                 # 「用 」
$START_SUFFIX = & $U ' 開始遊戲' # 「 開始遊戲」
$QUEUE_TEXT = & $U '登入排隊'         # 「登入排隊」
$PICK_TEXT = & $U '選擇角色'          # 「選擇角色」
$LINE_TEXT = '分流'                       # 排隊畫面「分流 2」
function Say($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }
try {
  $want = ""
  if ($Character) { $want = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Character)) }
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $A = [System.Windows.Automation.AutomationElement]
  $T = [System.Windows.Automation.TreeScope]
  $P = [System.Windows.Automation.PropertyCondition]
  $CT = [System.Windows.Automation.ControlType]
  $winCond = New-Object $P ($A::ProcessIdProperty, $ProcessId)
  $docCond = New-Object $P ($A::ControlTypeProperty, $CT::Document)
  $btnCond = New-Object $P ($A::ControlTypeProperty, $CT::Button)
  $textCond = New-Object $P ($A::ControlTypeProperty, $CT::Text)
  $editCond = New-Object $P ($A::ControlTypeProperty, $CT::Edit)

  $deadline = (Get-Date).AddMinutes($TimeoutMin)
  $seenWin = $false; $missingSince = $null
  $started = $false; $choose = $false; $queued = $false; $lastLine = ""
  $clearSince = $null; $sawLogin = $false; $sawPick = $false; $chooseSince = $null; $hudSince = $null
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 1500
    $win = $A::RootElement.FindFirst($T::Children, $winCond)
    if (-not $win) {
      if ($seenWin) {
        if (-not $missingSince) { $missingSince = Get-Date }
        elseif (((Get-Date) - $missingSince).TotalSeconds -gt 6) { Say "GONE"; exit 0 }
      }
      continue
    }
    $seenWin = $true; $missingSince = $null
    $doc = $win.FindFirst($T::Descendants, $docCond)
    if (-not $doc) { $clearSince = $null; continue }

    $starts = @(); $hudLine = ""
    foreach ($b in $doc.FindAll($T::Descendants, $btnCond)) {
      $n = $b.Current.Name
      # 進到遊戲後右上角有「目前分流 4，換分流」按鈕：看到它就確定在遊戲裡，順便知道分流
      if ($n -match '^目前分流\s*(\d{1,2})') { $hudLine = $Matches[1]; continue }
      if ($n -and $n.StartsWith($START_PREFIX) -and $n.EndsWith($START_SUFFIX) -and $n.Length -gt ($START_PREFIX.Length + $START_SUFFIX.Length)) {
        $starts += [pscustomobject]@{ el = $b; name = $n.Substring($START_PREFIX.Length, $n.Length - $START_PREFIX.Length - $START_SUFFIX.Length) }
      }
    }
    $inQueue = $false; $picking = $false; $prevText = ""; $line = ""
    foreach ($tx in $doc.FindAll($T::Descendants, $textCond)) { # 迴圈變數不能叫 $t：PowerShell 不分大小寫，會蓋掉 $T
      $n = $tx.Current.Name
      if ($n -eq $QUEUE_TEXT) { $inQueue = $true }
      elseif ($n -eq $PICK_TEXT) { $picking = $true }
      elseif ($prevText.Trim() -eq $LINE_TEXT -and $n -match '^\s*(\d{1,2})\s*$') { $line = $Matches[1] }
      $prevText = "$n"
    }
    if ($inQueue -and $line -and $line -ne $lastLine) { $lastLine = $line; Say "LINE $line" }
    $loginForm = @($doc.FindAll($T::Descendants, $editCond) | Where-Object { $_.Current.IsPassword }).Count -gt 0
    if ($loginForm) { $sawLogin = $true }
    if ($picking -or $starts.Count -gt 0) { $sawPick = $true }

    # 選角色畫面停太久會被踢回排隊（使用者 2026-12-05）：回到排隊就當成還沒按，排到後再按一次
    if ($inQueue) { $started = $false; $chooseSince = $null }
    if ($inQueue -and -not $queued) { $queued = $true; Say "QUEUE" }
    if (-not $inQueue) { $queued = $false }

    if ($starts.Count -gt 0) {
      $clearSince = $null
      if ($started -and ((Get-Date) - $startedAt).TotalSeconds -lt 8) { continue } # 按過了、畫面還在換：等；8 秒還在就再按一次
      $pick = $null
      if ($want) { $pick = $starts | Where-Object { $_.name -eq $want } | Select-Object -First 1 }
      if (-not $pick -and $starts.Count -eq 1) { $pick = $starts[0] }
      if (-not $pick) {
        # 好幾個角色又不知道要哪個：先給玩家 15 秒自己選；選角色畫面停太久會被踢回排隊，所以時間到就按第一個
        if (-not $chooseSince) { $chooseSince = Get-Date }
        if (-not $choose) { $choose = $true; Say "CHOOSE $($starts.Count)" }
        if (((Get-Date) - $chooseSince).TotalSeconds -lt 15) { continue }
        $pick = $starts[0]
      }
      $ip = $null
      if ($DryRun) { Say "WOULD-START $($pick.name)"; exit 0 }
      if ($pick.el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$ip)) {
        $ip.Invoke()
        $started = $true; $startedAt = Get-Date
        Say "START $($pick.name)"
      }
      continue
    }

    if ($hudLine -and -not $inQueue -and -not $picking) {
      if ($hudLine -ne $lastLine) { $lastLine = $hudLine; Say "LINE $hudLine" }
      if (-not $hudSince) { $hudSince = Get-Date }
      elseif (((Get-Date) - $hudSince).TotalSeconds -ge 3) { Say "INGAME"; exit 0 }
      continue
    } else { $hudSince = $null }

    # 備用（遊戲改了按鈕名稱時）：選角色、排隊、登入表單都不見，而且之前有看過選角色（按過開始或玩家自己按了）；連續 10 秒才算
    if (($started -or $sawPick) -and -not $inQueue -and -not $picking -and -not $loginForm) {
      if (-not $clearSince) { $clearSince = Get-Date }
      elseif (((Get-Date) - $clearSince).TotalSeconds -ge 10) {
        if ($started -or $sawPick) { Say "INGAME"; exit 0 }
      }
    } else { $clearSince = $null }
  }
  Say "TIMEOUT"
} catch {
  Say "ERROR $($_.Exception.Message)"
}
