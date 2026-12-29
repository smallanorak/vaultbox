$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class K {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
}
'@
[void][K]::SetProcessDPIAware()

$root = Split-Path $PSScriptRoot -Parent
$pkg = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$exe = Join-Path $root "dist\密匣-$($pkg.version)-win-x64\密匣.exe"
$sw = [K]::GetSystemMetrics(0); $sh = [K]::GetSystemMetrics(1)

for ($i = 0; $i -lt 20; $i++) {
  Get-Process 密匣, electron -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  if (-not (Get-Process 密匣, electron -ErrorAction SilentlyContinue)) { break }
  Start-Sleep 1
}
Start-Sleep 2
$t = "$env:TEMP\vb_pkg"; Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue
$log = "$env:TEMP\vb_pkg.log"; Remove-Item $log -ErrorAction SilentlyContinue
$js = Join-Path $root 'scripts\smoke\hit-probe.js'
for ($try = 1; $try -le 3; $try++) {
  Start-Process -FilePath $exe -ArgumentList "--data-dir=$t", "--shot=$env:TEMP\vb_pkg.png", "--js=$js", '--keep' -RedirectStandardOutput $log | Out-Null
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep 1
    if ((Test-Path $log) -and ((Get-Content $log -Raw) -match 'DEV_KEEP')) { break }
    if (-not (Get-Process 密匣 -ErrorAction SilentlyContinue) -and (Test-Path $log)) { break }
  }
  if ((Test-Path $log) -and ((Get-Content $log -Raw) -match 'DEV_KEEP')) { break }
  "第 $try 次启动无输出，重试"
  Get-Process 密匣 -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep 3
}
(Get-Content $log -Raw) -replace '(?m)^\s*$', ''
$m = [regex]::Match([string](Get-Content $log -Raw), 'DEV_JS_RESULT (\{.+\})')
$dpr = if ($m.Success) { (($m.Groups[1].Value | ConvertFrom-Json).dpr) } else { 1.25 }

$script:best = $null
$cb = [K+EnumProc]{
  param($h, $l)
  if ([K]::IsWindowVisible($h)) {
    $pid2 = 0; [void][K]::GetWindowThreadProcessId($h, [ref]$pid2)
    $pn = try { (Get-Process -Id $pid2 -ErrorAction Stop).ProcessName } catch { '' }
    if ($pn -eq '密匣' -or $pn -eq 'electron') {
      $r = New-Object K+RECT
      [void][K]::GetWindowRect($h, [ref]$r)
      if (($r.R - $r.L) -gt 600 -and (-not $script:best -or ($r.R - $r.L) -gt $script:best.W)) {
        $script:best = [pscustomobject]@{ H = $h; L = $r.L; T = $r.T; W = $r.R - $r.L; Hh = $r.B - $r.T }
      }
    }
  }
  return $true
}
[void][K]::EnumWindows($cb, [IntPtr]::Zero)
$w = $script:best
if (-not $w) { "!! 没有窗口"; exit 1 }
"窗口 L=$($w.L) T=$($w.T) $($w.W)x$($w.Hh)  dpr=$dpr"

$names = @{ 1 = 'HTCLIENT 可点'; 2 = 'HTCAPTION 拖拽区(会被吞掉)' }
$probes = @(
  @{ n = '弹窗标题'; x = 380; y = 127 },
  @{ n = '名称输入框'; x = 500; y = 232 },
  @{ n = '读取浏览器'; x = 820; y = 279 },
  @{ n = '＋ 添加账号'; x = 819; y = 327 },
  @{ n = '生成'; x = 807; y = 365 },
  @{ n = '删除账号 ×'; x = 848; y = 365 },
  @{ n = '加入收藏'; x = 286; y = 559 },
  @{ n = '取消'; x = 773; y = 613 },
  @{ n = '保存'; x = 835; y = 613 },
  @{ n = '弹窗关闭 ×'; x = 848; y = 127 }
)
foreach ($p in $probes) {
  $px = $w.L + [int][math]::Round($p.x * $dpr)
  $py = $w.T + [int][math]::Round($p.y * $dpr)
  $lp = [IntPtr](($py -shl 16) -bor ($px -band 0xFFFF))
  $res = [int]([K]::SendMessage($w.H, 0x0084, [IntPtr]::Zero, $lp))
  "{0,-12} → {1}" -f $p.n, ($(if ($names.ContainsKey($res)) { $names[$res] } else { "其它($res)" }))
}

$before = (Get-ChildItem $t -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name)=$($_.Length)" }) -join ';'
"点击前: $before"
$px = $w.L + [int][math]::Round(835 * $dpr)
$py = $w.T + [int][math]::Round(613 * $dpr)
$nx = [int]([math]::Round($px * 65535 / $sw)); $ny = [int]([math]::Round($py * 65535 / $sh))
[K]::mouse_event(0x8001, $nx, $ny, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 350
[K]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 80
[K]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 900
[K]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 80
[K]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Seconds 2
$after = (Get-ChildItem $t -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name)=$($_.Length)" }) -join ';'
"点击后: $after"
if ($after -ne $before) { "==> 打包版真实点击『保存』成功落库" } else { "==> 打包版点击未生效" }
