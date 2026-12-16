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
    private struct Rectangle
    {
        public int Left, Top, Right, Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public uint Size;
        public Rectangle Monitor;
        public Rectangle WorkArea;
        public uint Flags;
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

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(Point point, uint flags);

    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW", SetLastError = true)]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);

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
        if (SetCursorPos(x, y)) return;
        int error = Marshal.GetLastWin32Error();
        Point current = Position();
        if (current.X == x && current.Y == y) return;

        var point = new Point { X = x, Y = y };
        // A curve can cross the gap between displays in an irregular layout.
        if (MonitorFromPoint(point, 0) == IntPtr.Zero)
        {
            IntPtr monitor = MonitorFromPoint(point, 2);
            var info = new MonitorInfo { Size = (uint)Marshal.SizeOf(typeof(MonitorInfo)) };
            if (monitor != IntPtr.Zero && GetMonitorInfo(monitor, ref info))
            {
                Rectangle bounds = info.Monitor;
                x = Math.Max(bounds.Left, Math.Min(x, bounds.Right - 1));
                y = Math.Max(bounds.Top, Math.Min(y, bounds.Bottom - 1));
                if (SetCursorPos(x, y)) return;
            }
        }

        // Send an absolute event when the desktop rejects a direct reposition.
        int left = GetSystemMetrics(76);
        int top = GetSystemMetrics(77);
        int width = GetSystemMetrics(78);
        int height = GetSystemMetrics(79);
        if (x >= left && x < left + width && y >= top && y < top + height)
        {
            int normalizedX = Math.Min(65535, (int)Math.Ceiling((x - left) * 65536.0 / width));
            int normalizedY = Math.Min(65535, (int)Math.Ceiling((y - top) * 65536.0 / height));
            const uint absoluteVirtualMove = 0x8000 | 0x4000 | 0x0001;
            if (TryMouseInput(new MouseInput { X = normalizedX, Y = normalizedY, Flags = absoluteVirtualMove }))
                return;
        }
        throw new Win32Exception(error, String.Format("Windows could not move the cursor to ({0}, {1}).", x, y));
    }

    public static void SendMouseEvent(uint flags, int data)
    {
        if (!TryMouseInput(new MouseInput { Flags = flags, Data = data }))
            throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    private static bool TryMouseInput(MouseInput mouse)
    {
        var input = new Input { Mouse = mouse };
        return SendInput(1, new[] { input }, Marshal.SizeOf(typeof(Input))) == 1;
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
            atPrimaryCorner {
                $point = [AgentCursorNative]::Position()
                $value = ($point.X -in 0, ([AgentCursorNative]::GetSystemMetrics(0) - 1)) -and
                         ($point.Y -in 0, ([AgentCursorNative]::GetSystemMetrics(1) - 1))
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
