import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const VK_MAP: Record<string, { vk: number; extended?: boolean }> = {
  F1: { vk: 0x70 }, F2: { vk: 0x71 }, F3: { vk: 0x72 }, F4: { vk: 0x73 },
  F5: { vk: 0x74 }, F6: { vk: 0x75 }, F7: { vk: 0x76 }, F8: { vk: 0x77 },
  F9: { vk: 0x78 }, F10: { vk: 0x79 }, F11: { vk: 0x7a }, F12: { vk: 0x7b },
  ESC: { vk: 0x1b }, ESCAPE: { vk: 0x1b },
  ENTER: { vk: 0x0d }, RETURN: { vk: 0x0d },
  TAB: { vk: 0x09 }, SPACE: { vk: 0x20 }, BACKSPACE: { vk: 0x08 },
  UP: { vk: 0x26, extended: true }, DOWN: { vk: 0x28, extended: true },
  LEFT: { vk: 0x25, extended: true }, RIGHT: { vk: 0x27, extended: true },
  PAGEUP: { vk: 0x21, extended: true }, PAGEDOWN: { vk: 0x22, extended: true },
  HOME: { vk: 0x24, extended: true }, END: { vk: 0x23, extended: true },
  INSERT: { vk: 0x2d, extended: true }, DELETE: { vk: 0x2e, extended: true },
  LSHIFT: { vk: 0xa0 }, SHIFT: { vk: 0x10 },
  LCTRL: { vk: 0xa2 }, CTRL: { vk: 0x11 },
  LALT: { vk: 0xa4 }, ALT: { vk: 0x12 },
};

function resolveVk(key: string): { vk: number; extended: boolean } {
  const clean = key.trim().toUpperCase();
  if (VK_MAP[clean]) return { vk: VK_MAP[clean].vk, extended: Boolean(VK_MAP[clean].extended) };
  if (/^[A-Z0-9]$/.test(clean)) return { vk: clean.charCodeAt(0), extended: false };
  throw new Error(`Unsupported OS virtual key '${key}'. Use A-Z, 0-9, F1-F12, ESC, ENTER, TAB, SPACE, or arrow keys.`);
}

export interface OsKeyStep {
  keys: string[];
  holdMs?: number;
  waitAfterMs?: number;
}

/**
 * Inspects or controls the local Windows FiveM GTA V process & window (`FiveM*GTAProcess` / `grcWindow`).
 * - `status`: reports PID, process name, window handle accessibility, minimized state, and foreground state.
 * - `restore_no_focus`: un-minimizes a minimized FiveM window (`SW_SHOWNOACTIVATE = 4`) WITHOUT stealing focus from the user's IDE.
 * - `focus`: brings FiveM to the foreground (`SetForegroundWindow`).
 * - `send_os_key`: focuses FiveM and injects hardware scan-code `SendInput` (single key or multi-step chord sequence `steps`, e.g. holding `W` + `D` to drive at the OS level).
 */
export async function controlFiveMWindow(opts: {
  action: "status" | "restore_no_focus" | "focus" | "send_os_key";
  key?: string;
  holdMs?: number;
  steps?: OsKeyStep[];
}): Promise<Record<string, unknown>> {
  if (process.platform !== "win32") {
    throw new Error("OS window control is only supported on Windows.");
  }

  const normalizedSteps: Array<{ vks: Array<{ vk: number; extended: boolean }>; holdMs: number; waitAfterMs: number }> = [];
  if (opts.action === "send_os_key") {
    const rawSteps = opts.steps && opts.steps.length > 0 ? opts.steps : opts.key ? [{ keys: [opts.key], holdMs: opts.holdMs }] : [];
    if (rawSteps.length === 0) {
      throw new Error("Provide `key` (e.g. 'W' or 'F8') or `steps` when action is 'send_os_key'.");
    }
    for (const st of rawSteps) {
      normalizedSteps.push({
        vks: st.keys.map(resolveVk),
        holdMs: Math.min(Math.max(st.holdMs ?? 80, 20), 15000),
        waitAfterMs: Math.min(Math.max(st.waitAfterMs ?? 30, 0), 5000),
      });
    }
  }
  const stepsJsonLiteral = JSON.stringify(normalizedSteps).replace(/'/g, "''");

  const psScript = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class FiveMWin32 {
    [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
    [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint uCode, uint uMapType);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public MOUSEINPUT mi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    public static void KeyToggle(ushort vk, bool extended, bool up) {
        ushort scan = (ushort)MapVirtualKey(vk, 0);
        uint flags = 0x0008u | (extended ? 0x0001u : 0u) | (up ? 0x0002u : 0u);
        INPUT[] inp = new INPUT[1];
        inp[0].type = 1;
        inp[0].U.ki.wVk = vk;
        inp[0].U.ki.wScan = scan;
        inp[0].U.ki.dwFlags = flags;
        SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

$proc = Get-Process | Where-Object { $_.ProcessName -match '^FiveM.*GTAProcess$' } | Select-Object -First 1
if (-not $proc) {
    $proc = Get-Process | Where-Object { $_.ProcessName -eq 'FiveM' } | Select-Object -First 1
}
if (-not $proc) {
    @{ found = $false; processRunning = $false; error = "FiveM process not running" } | ConvertTo-Json -Compress
    exit 0
}

$hwnd = [FiveMWin32]::FindWindow("grcWindow", $null)
if ($hwnd -eq [IntPtr]::Zero -and $proc.MainWindowHandle -ne 0) {
    $hwnd = $proc.MainWindowHandle
}

$action = "${opts.action}"
if ($hwnd -eq [IntPtr]::Zero) {
    @{
        found = $true
        processRunning = $true
        windowAccessible = $false
        pid = $proc.Id
        processName = $proc.ProcessName
        note = "FiveM process is running, but HWND is not visible in the current Win32 desktop station (e.g. sandboxed subshell). In-game Lua/NUI tools still work normally."
    } | ConvertTo-Json -Compress
    exit 0
}

$sb = New-Object System.Text.StringBuilder 256
[void][FiveMWin32]::GetWindowText($hwnd, $sb, 256)
$title = $sb.ToString()
$wasMin = [FiveMWin32]::IsIconic($hwnd)

if ($action -eq "restore_no_focus") {
    if ($wasMin) { [void][FiveMWin32]::ShowWindowAsync($hwnd, 4) }
    Start-Sleep -Milliseconds 120
} elseif ($action -eq "focus") {
    if ($wasMin) { [void][FiveMWin32]::ShowWindowAsync($hwnd, 9); Start-Sleep -Milliseconds 150 }
    [void][FiveMWin32]::SetForegroundWindow($hwnd)
    Start-Sleep -Milliseconds 80
} elseif ($action -eq "send_os_key") {
    if ($wasMin) { [void][FiveMWin32]::ShowWindowAsync($hwnd, 9); Start-Sleep -Milliseconds 180 }
    [void][FiveMWin32]::SetForegroundWindow($hwnd)
    Start-Sleep -Milliseconds 100
    $fg = [FiveMWin32]::GetForegroundWindow()
    if ($fg -ne $hwnd) {
        @{ found = $true; processRunning = $true; windowAccessible = $true; sent = $false; error = "Could not bring FiveM window to foreground; aborted SendInput." } | ConvertTo-Json -Compress
        exit 0
    }
    $steps = '${stepsJsonLiteral}' | ConvertFrom-Json
    foreach ($st in $steps) {
        foreach ($k in $st.vks) { [FiveMWin32]::KeyToggle([uint16]$k.vk, [bool]$k.extended, $false) }
        Start-Sleep -Milliseconds ([int]$st.holdMs)
        foreach ($k in $st.vks) { [FiveMWin32]::KeyToggle([uint16]$k.vk, [bool]$k.extended, $true) }
        if ([int]$st.waitAfterMs -gt 0) { Start-Sleep -Milliseconds ([int]$st.waitAfterMs) }
    }
}

@{
    found = $true
    processRunning = $true
    windowAccessible = $true
    action = $action
    pid = $proc.Id
    processName = $proc.ProcessName
    windowTitle = $title
    wasMinimized = $wasMin
    isMinimized = [FiveMWin32]::IsIconic($hwnd)
    isForeground = ([FiveMWin32]::GetForegroundWindow() -eq $hwnd)
    sentKey = if ($action -eq "send_os_key") { "${opts.key ?? "steps"}" } else { $null }
} | ConvertTo-Json -Compress
`;

  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
    timeout: 12000,
    windowsHide: true,
  });
  return JSON.parse(stdout.trim());
}
