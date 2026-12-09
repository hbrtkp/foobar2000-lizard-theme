# lizard for foobar2000 - track change notification
# Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
#
# Started by lizard (JScript Panel 3) through utils.RunCmdAsync. Shows a small
# always-on-top window that never takes focus. It stays hidden when:
#   - a full-screen application, game or presentation is running (optional),
#   - foobar2000 itself is the active window (optional).
# The window closes after N seconds, on click, or when a newer notification
# replaces it (the id in the data file changes).
# Requires only Windows PowerShell 5.1 and .NET Framework (part of Windows 10/11).

param([Parameter(Mandatory = $true)][string]$Data)

$ErrorActionPreference = 'Stop'

# A short log next to the data file. lizard reads it after a test notification
# to tell whether the script started, was shown, or failed (and why).
$logPath = Join-Path (Split-Path -Parent $Data) 'toast-log.txt'
function Write-Log([string]$text) {
    try { Add-Content -LiteralPath $logPath -Value ((Get-Date -Format 'HH:mm:ss') + ' ' + $text) -Encoding UTF8 } catch {}
}
trap {
    Write-Log ('ERROR: ' + ($_ | Out-String).Trim() + ' | language mode: ' + $ExecutionContext.SessionState.LanguageMode)
    exit 1
}
Write-Log ('started, PowerShell ' + $PSVersionTable.PSVersion.ToString())

try {
    $cfg = Get-Content -LiteralPath $Data -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
    Write-Log ('ERROR: cannot read the data file: ' + $_.Exception.Message)
    exit 0
}

$source = @"
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class LizardNative {
    [DllImport("shell32.dll")]
    public static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int cmd);
}

public class LizardToastForm : Form {
    protected override bool ShowWithoutActivation {
        get { return true; }
    }
    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST
            cp.ExStyle = cp.ExStyle | 0x08000000 | 0x00000080 | 0x00000008;
            return cp;
        }
    }
}
"@

# The helper types are compiled once and kept next to the data file. Later
# notifications only load that small DLL, which is much faster (and lighter on
# the CPU) than compiling the C# source every time a track changes.
$refs = @('System.Windows.Forms', 'System.Drawing')
$dll = Join-Path (Split-Path -Parent $Data) 'lizard-toast-2.dll'
$loaded = $false
try {
    if (-not (Test-Path -LiteralPath $dll)) {
        Add-Type -TypeDefinition $source -ReferencedAssemblies $refs -OutputAssembly $dll -OutputType Library
    }
    Add-Type -Path $dll
    $loaded = $true
} catch {
    $loaded = $false
}
if (-not $loaded) {
    # fallback: compile in memory (slower, but works when the DLL cannot be written)
    Add-Type -TypeDefinition $source -ReferencedAssemblies $refs
}

# ---- should the notification be shown at all?
if ($cfg.skipFullscreen) {
    $state = 0
    [void][LizardNative]::SHQueryUserNotificationState([ref]$state)
    # 2 = busy (full-screen app), 3 = Direct3D full-screen game, 4 = presentation mode
    if ($state -eq 2 -or $state -eq 3 -or $state -eq 4) { Write-Log 'skipped: full-screen application'; exit 0 }
}
if ($cfg.skipFocused) {
    $procId = [uint32]0
    $fg = [LizardNative]::GetForegroundWindow()
    [void][LizardNative]::GetWindowThreadProcessId($fg, [ref]$procId)
    try {
        if ((Get-Process -Id $procId).ProcessName -eq 'foobar2000') { Write-Log 'skipped: foobar2000 is the active window'; exit 0 }
    } catch { }
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[void][LizardNative]::SetProcessDPIAware()
[System.Windows.Forms.Application]::EnableVisualStyles()

$g = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
$scale = $g.DpiX / 96.0
$g.Dispose()
function S([double]$v) { return [int][Math]::Round($v * $scale) }
function C([string]$hex) { return [System.Drawing.ColorTranslator]::FromHtml($hex) }

$col = $cfg.colours
$W = S 380; $H = S 84; $pad = S 12; $art = S 60

$form = New-Object LizardToastForm
$form.FormBorderStyle = 'None'
$form.ShowInTaskbar = $false
$form.StartPosition = 'Manual'
$form.TopMost = $true
$form.Size = New-Object System.Drawing.Size($W, $H)
$form.BackColor = C $col.border
$form.Opacity = 0

$inner = New-Object System.Windows.Forms.Panel
$inner.BackColor = C $col.bg
$inner.Location = New-Object System.Drawing.Point(1, 1)
$inner.Size = New-Object System.Drawing.Size(($W - 2), ($H - 2))
$form.Controls.Add($inner)

# cover
$pic = New-Object System.Windows.Forms.PictureBox
$pic.Location = New-Object System.Drawing.Point(($pad - 1), ($pad - 1))
$pic.Size = New-Object System.Drawing.Size($art, $art)
$pic.SizeMode = 'Zoom'
$pic.BackColor = C $col.art
if ($cfg.cover -and (Test-Path -LiteralPath $cfg.cover)) {
    # load a copy so the file is not locked while the window is open
    $bytes = [System.IO.File]::ReadAllBytes($cfg.cover)
    $pic.Image = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream(, $bytes)))
}
$inner.Controls.Add($pic)

$tx = $pad + $art + (S 12) - 1
$tw = $W - $tx - $pad

# green dot + label
$dot = New-Object System.Windows.Forms.Panel
$dot.BackColor = C $col.accent
$dot.Size = New-Object System.Drawing.Size((S 7), (S 7))
$dot.Location = New-Object System.Drawing.Point($tx, (S 16))
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddEllipse(0, 0, (S 7), (S 7))
$dot.Region = New-Object System.Drawing.Region($path)
$inner.Controls.Add($dot)

function New-Label($text, $font, $colour, $x, $y, $w, $h) {
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $text
    $l.Font = $font
    $l.ForeColor = C $colour
    $l.BackColor = [System.Drawing.Color]::Transparent
    $l.AutoSize = $false
    $l.AutoEllipsis = $true
    $l.UseMnemonic = $false
    $l.Location = New-Object System.Drawing.Point($x, $y)
    $l.Size = New-Object System.Drawing.Size($w, $h)
    return $l
}

$fLabel = New-Object System.Drawing.Font('Segoe UI', 7.5, [System.Drawing.FontStyle]::Regular)
$fTitle = New-Object System.Drawing.Font('Segoe UI Semibold', 11)
$fSub = New-Object System.Drawing.Font('Segoe UI', 9)
$labelText = ([string]$cfg.label).ToUpper()
$inner.Controls.Add((New-Label $labelText $fLabel $col.muted ($tx + (S 12)) (S 10) ($tw - (S 12)) (S 18)))
$inner.Controls.Add((New-Label $cfg.title $fTitle $col.text ($tx - (S 2)) (S 27) ($tw + (S 2)) (S 24)))
$inner.Controls.Add((New-Label $cfg.sub $fSub $col.muted ($tx - (S 1)) (S 51) ($tw + (S 1)) (S 20)))

# ---- position
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$m = S 16
switch ($cfg.position) {
    'top-left' { $x = $area.Left + $m; $y = $area.Top + $m }
    'bottom-left' { $x = $area.Left + $m; $y = $area.Bottom - $H - $m }
    'bottom-right' { $x = $area.Right - $W - $m; $y = $area.Bottom - $H - $m }
    default { $x = $area.Right - $W - $m; $y = $area.Top + $m }
}
$form.Location = New-Object System.Drawing.Point($x, $y)

# ---- life cycle: fade in, wait, fade out
$script:phase = 'in'
$script:ticks = 0
$hold = [Math]::Max(1, [int]$cfg.seconds) * 1000 / 30
$myId = [string]$cfg.id

$close = { $script:phase = 'out' }
foreach ($ctl in @($form, $inner, $pic) + @($inner.Controls)) { $ctl.Add_Click($close) }

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 30
$timer.Add_Tick({
    $script:ticks++
    if ($script:phase -eq 'in') {
        $form.Opacity = [Math]::Min(0.97, $form.Opacity + 0.12)
        if ($form.Opacity -ge 0.97) { $script:phase = 'hold'; $script:ticks = 0 }
    } elseif ($script:phase -eq 'hold') {
        if ($script:ticks -ge $hold) { $script:phase = 'out' }
        elseif ($script:ticks % 10 -eq 0) {
            # a newer notification replaces this one
            try {
                $now = Get-Content -LiteralPath $Data -Raw -Encoding UTF8 | ConvertFrom-Json
                if ([string]$now.id -ne $myId) { $script:phase = 'out' }
            } catch { }
        }
    } else {
        $form.Opacity = $form.Opacity - 0.1
        if ($form.Opacity -le 0.05) { $timer.Stop(); $form.Close() }
    }
})

$form.Add_Shown({
    Write-Log 'shown'
    $round = 2   # DWMWCP_ROUND - rounded corners on Windows 11, ignored on Windows 10
    [void][LizardNative]::DwmSetWindowAttribute($form.Handle, 33, [ref]$round, 4)
    # The script is started hidden. Windows applies that to the first window a
    # program shows, so the notification is shown once more, without taking focus.
    [void][LizardNative]::ShowWindow($form.Handle, 4)   # SW_SHOWNOACTIVATE
    $timer.Start()
})

[System.Windows.Forms.Application]::Run($form)
