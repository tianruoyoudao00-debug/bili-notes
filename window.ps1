param([switch]$Focus, [switch]$Count, [switch]$Details, [switch]$Close, [string]$Title = 'NoteScribe')
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class BiliNotesWindows {
  public delegate bool Callback(IntPtr window, IntPtr state);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Callback callback, IntPtr state);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
}
'@
$script:found = [IntPtr]::Zero
$script:matches = 0
$script:titlePrefix = $Title
$script:windowDetails = [System.Collections.Generic.List[string]]::new()
[BiliNotesWindows]::EnumWindows({
    param($handle, $state)
    if ([BiliNotesWindows]::IsWindowVisible($handle)) {
        $caption = New-Object System.Text.StringBuilder 1024
        [void][BiliNotesWindows]::GetWindowText($handle, $caption, $caption.Capacity)
        if ($caption.ToString().StartsWith($script:titlePrefix)) {
            [uint32]$windowProcessId = 0
            [void][BiliNotesWindows]::GetWindowThreadProcessId($handle, [ref]$windowProcessId)
            $windowProcess = Get-Process -Id $windowProcessId -ErrorAction SilentlyContinue
            if ($windowProcess.ProcessName -notin @('msedge','chrome','firefox','brave','opera')) { return $true }
            if ($Details) {
                $script:windowDetails.Add("WINDOW: " + $handle + ' / ' + $windowProcess.ProcessName + ' / ' + $caption.ToString())
            }
            $script:found = $handle
            $script:matches++
            if (-not $Count -and -not $Details) { return $false }
        }
    }
    return $true
}, [IntPtr]::Zero) | Out-Null
if ($Details) { $script:windowDetails }
elseif ($Count) { $script:matches }
elseif ($script:found -ne [IntPtr]::Zero) {
    if ($Close) {
        [void][BiliNotesWindows]::PostMessage($script:found, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
        'CLOSED'
        exit
    }
    if ($Focus) {
        if ([BiliNotesWindows]::IsIconic($script:found)) { [void][BiliNotesWindows]::ShowWindow($script:found, 9) }
        [void][BiliNotesWindows]::SetForegroundWindow($script:found)
    }
    'EXISTS'
} else { 'MISSING' }
