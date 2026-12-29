# 密匣 VaultBox —— 读取前台浏览器地址栏
# 输出 UTF-8 JSON：{ ok, process, browser, title, url }
# 可选参数 -Handle <窗口句柄>，用于指定窗口（默认取前台窗口）
param([long]$Handle = 0)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

if (-not ('VaultBoxNative' -as [type])) {
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class VaultBoxNative {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
}
'@
}

function Write-Out($obj) {
    $obj | ConvertTo-Json -Compress
    exit 0
}

$hwnd = if ($Handle -ne 0) { [IntPtr]$Handle } else { [VaultBoxNative]::GetForegroundWindow() }
if ($hwnd -eq [IntPtr]::Zero) { Write-Out @{ ok = $false; reason = 'foreground-unavailable' } }

$procId = 0
[VaultBoxNative]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
$proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
if (-not $proc) { Write-Out @{ ok = $false; reason = 'process-unavailable' } }

$sb = New-Object System.Text.StringBuilder 1024
[VaultBoxNative]::GetWindowTextW($hwnd, $sb, 1024) | Out-Null
$windowTitle = $sb.ToString()

$map = @{
    'chrome'         = 'Google Chrome'
    'msedge'         = 'Microsoft Edge'
    'firefox'        = 'Firefox'
    'brave'          = 'Brave'
    'opera'          = 'Opera'
    'vivaldi'        = 'Vivaldi'
    '360se'          = '360 Safe Browser'
    '360chrome'      = '360 Chrome'
    'qqbrowser'      = 'QQ Browser'
    'sogouexplorer'  = 'Sogou Browser'
    'maxthon'        = 'Maxthon'
    'iexplore'       = 'Internet Explorer'
}

$name = $proc.ProcessName.ToLower()
if (-not $map.ContainsKey($name)) {
    Write-Out @{ ok = $false; reason = 'not-browser'; process = $name; title = $windowTitle }
}

$url = $null
try {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
    $cond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit)
    $edits = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)

    $candidates = @()
    foreach ($e in $edits) {
        try {
            $vp = $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            $val = $vp.Current.Value
            if ([string]::IsNullOrWhiteSpace($val)) { continue }
            $cls = ''
            try { $cls = $e.Current.ClassName } catch {}
            $candidates += [pscustomobject]@{ value = $val.Trim(); cls = $cls }
        } catch {}
    }

    # 优先：只接受普通网页地址；浏览器内部页/本地文件页明确提示不支持
    $unsupported = $false
    foreach ($c in $candidates) {
        if ($c.value -match '^(https?://)' ) { $url = $c.value; break }
        if ($c.value -match '^(chrome|edge|file|ftp|about|view-source):' ) { $unsupported = $true }
        if (-not $url -and $c.cls -match 'Omnibox|UrlBar|AddressBar|urlbar' -and $c.value -match '\.' -and $c.value -notmatch '^(chrome|edge|file|ftp|about|view-source):') { $url = $c.value; break }
    }
    if (-not $url -and -not $unsupported) {
        foreach ($c in $candidates) {
            if ($c.value -match '^[\w.-]+\.[a-z]{2,}(/|$|:)' ) { $url = $c.value; break }
        }
    }
    if (-not $url -and $unsupported) {
        Write-Out @{ ok = $false; reason = 'unsupported-url'; process = $name; browser = $map[$name]; title = $windowTitle }
    }
} catch {}

if (-not $url) {
    Write-Out @{ ok = $false; reason = 'address-bar-unreadable'; process = $name; browser = $map[$name]; title = $windowTitle }
}

Write-Out @{ ok = $true; process = $name; browser = $map[$name]; title = $windowTitle; url = $url }
