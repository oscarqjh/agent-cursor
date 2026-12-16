$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class AgentCursorNative
{
    [StructLayout(LayoutKind.Sequential)]
    public struct Point
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int X;
        public int Y;
        public int Data;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public MouseInput Mouse;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetPhysicalCursorPos(out Point point);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int index);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);

    public static Point Position()
    {
        Point point;
        if (!GetPhysicalCursorPos(out point))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return point;
    }

    public static void Move(int x, int y)
    {
        if (!SetCursorPos(x, y))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not move the cursor.");
    }

    public static void SendMouseEvent(uint flags, int data)
    {
        var input = new Input { Mouse = new MouseInput { Flags = flags, Data = data } };
        if (SendInput(1, new[] { input }, Marshal.SizeOf(typeof(Input))) != 1)
            throw new Win32Exception(Marshal.GetLastWin32Error());
    }
}
'@

# Use per-monitor DPI awareness so mixed-scale monitors share physical coordinates.
[void][AgentCursorNative]::SetThreadDpiAwarenessContext([IntPtr](-4))

$downFlags = @{ left = 0x0002; right = 0x0008; middle = 0x0020 }
$upFlags = @{ left = 0x0004; right = 0x0010; middle = 0x0040 }

while ($null -ne ($line = [Console]::ReadLine())) {
    try {
        $request = ConvertFrom-Json -InputObject $line
        $value = $null
        switch ($request.action) {
            position {
                $point = [AgentCursorNative]::Position()
                $value = @($point.X, $point.Y)
            }
            size {
                $value = @([AgentCursorNative]::GetSystemMetrics(0), [AgentCursorNative]::GetSystemMetrics(1))
            }
            move { [AgentCursorNative]::Move($request.args[0], $request.args[1]) }
            down { [AgentCursorNative]::SendMouseEvent($downFlags[$request.args[0]], 0) }
            up { [AgentCursorNative]::SendMouseEvent($upFlags[$request.args[0]], 0) }
            scroll {
                if ($request.args[0]) { [AgentCursorNative]::SendMouseEvent(0x1000, $request.args[0]) }
                if ($request.args[1]) { [AgentCursorNative]::SendMouseEvent(0x0800, $request.args[1]) }
            }
            default { throw 'Unknown pointer action' }
        }
        $reply = @{ value = $value }
    } catch {
        $reply = @{ error = $_.Exception.Message }
    }
    [Console]::WriteLine((ConvertTo-Json -InputObject $reply -Compress))
}
