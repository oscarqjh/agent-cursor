$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AgentCursorRecorderNative {
    [DllImport("user32.dll")]
    public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")]
    public static extern short GetKeyState(int key);
}
'@
[void][AgentCursorRecorderNative]::SetThreadDpiAwarenessContext([IntPtr](-4))
[System.Windows.Forms.Application]::SetUnhandledExceptionMode('ThrowException')

$window = New-Object System.Windows.Forms.Form
$window.Text = 'Agent Cursor Recorder'
$window.ClientSize = New-Object System.Drawing.Size(340, 320)
$window.TopMost = $true
$window.KeyPreview = $true
$window.FormBorderStyle = 'FixedDialog'
$window.MaximizeBox = $false
$window.StartPosition = 'CenterScreen'

function Add-Control($kind, $text, $x, $y, $width, $height) {
    $control = New-Object "System.Windows.Forms.$kind"
    $control.Text = $text
    $control.SetBounds($x, $y, $width, $height)
    $window.Controls.Add($control)
    return $control
}

[void](Add-Control Label 'Cursor position' 24 20 290 20)
$coordinates = Add-Control Label '' 24 45 290 24
[void](Add-Control Label 'File name (optional)' 24 83 290 20)
$fileName = Add-Control TextBox '' 24 105 292 24
[void](Add-Control Label 'File destination' 24 145 290 20)
$destination = Add-Control TextBox '' 24 166 212 24
$browse = Add-Control Button 'Browse' 242 163 74 28
$indicator = Add-Control Panel '' 24 258 22 22
$toggle = Add-Control Button 'ON/OFF' 54 254 92 30
$finish = Add-Control Button 'Finish' 224 254 92 30
[void](Add-Control Label 'Z records a move. Ctrl records a click or drag.' 24 211 292 34)

$state = @{
    actions = (New-Object System.Collections.Generic.List[object])
    recording = $false
    start = $null
    result = $null
}

function Get-CursorPoint {
    $point = [System.Windows.Forms.Cursor]::Position
    $point.X
    $point.Y
}

function Draw-Indicator {
    if ($state.recording) {
        $indicator.BackColor = [System.Drawing.Color]::Green
    } else {
        $indicator.BackColor = [System.Drawing.Color]::Red
    }
}

function Test-FileLocation($path) {
    [IO.Directory]::Exists($path)
}

Draw-Indicator
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 10
$timer.Add_Tick({
    $x, $y = Get-CursorPoint
    $coordinates.Text = "x: $x, y: $y"
})
$browse.Add_Click({
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    try {
        $null = $dialog.ShowDialog($window)
        $destination.Text = $dialog.SelectedPath
    } finally {
        $dialog.Dispose()
    }
})
$toggle.Add_Click({
    $state.recording = -not $state.recording
    $state.start = $null
    Draw-Indicator
})
$window.Add_Click({ $toggle.Focus() })
$window.Add_KeyPress({
    param($sender, $eventArgs)
    if (-not $state.recording -or $window.ActiveControl -in @($fileName, $destination)) { return }
    if ($eventArgs.KeyChar -ceq 'z') {
        $state.actions.Add(@{ type = 'move'; from = @(Get-CursorPoint) })
        $eventArgs.Handled = $true
    }
})
$window.Add_KeyDown({
    param($sender, $eventArgs)
    if (-not $state.recording -or $window.ActiveControl -in @($fileName, $destination)) { return }
    if ($eventArgs.KeyCode -eq 'ControlKey' -and $null -eq $state.start -and
        [AgentCursorRecorderNative]::GetKeyState(0xA2) -lt 0) {
        $state.start = @{
            point = @(Get-CursorPoint)
            time = [Diagnostics.Stopwatch]::StartNew()
            index = $state.actions.Count
        }
        $state.actions.Add(@{ type = 'click'; from = $state.start.point })
    }
})
$window.Add_KeyUp({
    param($sender, $eventArgs)
    if ($eventArgs.KeyCode -ne 'ControlKey' -or $null -eq $state.start -or
        [AgentCursorRecorderNative]::GetKeyState(0xA2) -lt 0) { return }
    $start = $state.start
    $state.start = $null
    if ($start.time.Elapsed.TotalSeconds -gt 0.5) {
        $state.actions[$start.index] = @{ type = 'drag'; from = $start.point; to = @(Get-CursorPoint) }
    } else {
        $state.actions[$start.index].from = @(Get-CursorPoint)
    }
})
$finish.Add_Click({
    if (-not (Test-FileLocation $destination.Text)) {
        $destination.BackColor = [System.Drawing.Color]::MistyRose
        return
    }
    $name = $fileName.Text.Trim()
    if ($name.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) {
        $fileName.BackColor = [System.Drawing.Color]::MistyRose
        return
    }
    if (-not $name) { $name = "agent_cursor_$(Get-Random -Minimum 1 -Maximum 10001)" }
    $state.result = @{ file = $name; destination = $destination.Text; actions = @($state.actions.ToArray()) }
    $window.Close()
})
$timer.Start()
[System.Windows.Forms.Application]::Run($window)
$timer.Dispose()
if ($state.result) { [Console]::WriteLine((ConvertTo-Json $state.result -Depth 6 -Compress)) }
