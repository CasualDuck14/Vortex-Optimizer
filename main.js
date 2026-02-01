const { autoUpdater } = require("electron-updater");
const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let pShell;
let win;
let config = {
    whitelist: ["spotify", "slack", "discord", "chrome", "firefox"], // Defaults
    games: ["valorant", "overwatch", "cs2", "cod", "fortnite"], // Defaults
    autoPilot: false
};

const configPath = path.join(app.getPath('userData'), 'vortex_config.json');

// --- CONFIG MANAGEMENT ---
function loadConfig() {
    try {
        if (fs.existsSync(configPath)) {
            config = JSON.parse(fs.readFileSync(configPath));
        } else {
            saveConfig(); // Create default
        }
    } catch (e) { console.error("Config Load Error:", e); }
}

function saveConfig() {
    try { fs.writeFileSync(configPath, JSON.stringify(config, null, 2)); } catch (e) {}
}

function createWindow() {
    loadConfig();
    win = new BrowserWindow({
        width: 1200, height: 800,
        backgroundColor: '#0f0f0f',
        frame: false,
        webPreferences: { nodeIntegration: true, contextIsolation: false }
    });
    win.loadFile('index.html');
    startPowerShell();
    // --- AUTO UPDATER LOGIC ---
    // Check for updates immediately when app launches
    autoUpdater.checkForUpdatesAndNotify();
    
    // Listen for events
    autoUpdater.on('update-available', () => {
        win.webContents.send('log-update', 'UPDATE DETECTED: Downloading new version...', '#0078d4');
    });

    autoUpdater.on('update-downloaded', () => {
        win.webContents.send('log-update', 'UPDATE READY: Restarting to install...', '#00ff9d');
        // Wait 3 seconds then quit and install
        setTimeout(() => {
            autoUpdater.quitAndInstall();
        }, 3000);
    });

    // Send config to UI when loaded
    win.webContents.once('did-finish-load', () => {
        win.webContents.send('config-loaded', config);
    });
}

app.whenReady().then(createWindow);

// --- THE ENGINE ---
function startPowerShell() {
    pShell = spawn('powershell.exe', ['-NoLogo', '-NoExit', '-Command', '-']);

    pShell.stdout.on('data', (data) => {
        const line = data.toString().trim();
        if (line && win) win.webContents.send('log-update', line);
    });

    pShell.stderr.on('data', (data) => {
        const line = data.toString().trim();
        if (line && !line.includes("Access is denied") && win) 
            win.webContents.send('log-update', `ERR: ${line}`);
    });

    // Initialize C# and Functions
    const initScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    
    # 1. COMPILE C# TOOLS
    $code = @'
    using System;
    using System.Runtime.InteropServices;
    public class WinAPI {
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr hProcess);
        [DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr hProcess, int ProcessInformationClass, IntPtr ProcessInformation, uint ProcessInformationSize);
        
        [StructLayout(LayoutKind.Sequential)]
        public struct PROCESS_POWER_THROTTLING_STATE {
            public uint Version;
            public uint ControlMask;
            public uint StateMask;
        }
    }
'@
    Add-Type -TypeDefinition $code -Language CSharp
    
    # Global State
    $Global:IsNuked = $false
    
    # Defaults (Will be overwritten by UI)
    $Global:UserWhitelist = @()

    function Start-Nuke {
        param([string[]]$SafeList)
        
        if ($Global:IsNuked) { return } # Don't double nuke
        
        # System Criticals (Never Touch)
        $Sys = @("explorer", "dwm", "csrss", "lsass", "svchost", "MsMpEng", "System", "SearchHost", "Vortex Optimizer", "electron", "powershell", "cmd", "conhost", "taskhostw", "RuntimeBroker", "sihost", "ctfmon", "TextInputHost", "smartscreen", "SystemSettings")
        
        # Merge User Whitelist
        $Skiplist = $Sys + $SafeList
        
        $hwnd = [WinAPI]::GetForegroundWindow()
        $pidObj = 0
        [WinAPI]::GetWindowThreadProcessId($hwnd, [ref]$pidObj)
        $activeId = $pidObj

        $allProcs = Get-Process
        
        foreach ($p in $allProcs) {
            $name = $p.ProcessName
            if ($p.Id -eq $activeId -or $Skiplist -contains $name) { continue }

            # NUKE LOGIC
            if ($p.MainWindowHandle -ne 0) { [WinAPI]::ShowWindow($p.MainWindowHandle, 6) | Out-Null }
            
            $size = [System.Runtime.InteropServices.Marshal]::SizeOf([Type][WinAPI+PROCESS_POWER_THROTTLING_STATE])
            $state = New-Object WinAPI+PROCESS_POWER_THROTTLING_STATE
            $state.Version = 1; $state.ControlMask = 1; $state.StateMask = 1
            $ptr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($size)
            [System.Runtime.InteropServices.Marshal]::StructureToPtr($state, $ptr, $false)
            [WinAPI]::SetProcessInformation($p.Handle, 4, $ptr, $size) | Out-Null
            [System.Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)

            $p.PriorityClass = 'Idle'
            [WinAPI]::EmptyWorkingSet($p.Handle) | Out-Null
            
            Write-Host "• HIBERNATED: $name"
        }
        $Global:IsNuked = $true
        Write-Host "--- OPTIMIZATION ENGAGED ---"
    }

    function Start-Restore {
        if (-not $Global:IsNuked) { return }
        
        $Sys = @("explorer", "dwm", "csrss", "lsass", "svchost", "System")
        
        Get-Process | ForEach-Object {
            if ($Sys -notcontains $_.ProcessName) {
                try {
                    $_.PriorityClass = 'Normal'
                    # Reset EcoQoS
                    $size = [System.Runtime.InteropServices.Marshal]::SizeOf([Type][WinAPI+PROCESS_POWER_THROTTLING_STATE])
                    $state = New-Object WinAPI+PROCESS_POWER_THROTTLING_STATE
                    $state.Version = 1; $state.ControlMask = 1; $state.StateMask = 0
                    $ptr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($size)
                    [System.Runtime.InteropServices.Marshal]::StructureToPtr($state, $ptr, $false)
                    [WinAPI]::SetProcessInformation($_.Handle, 4, $ptr, $size) | Out-Null
                    [System.Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
                    
                    if ($_.MainWindowHandle -ne 0) { [WinAPI]::ShowWindow($_.MainWindowHandle, 9) | Out-Null }
                } catch {}
            }
        }
        $Global:IsNuked = $false
        Write-Host "--- SYSTEM RESTORED ---"
    }

    function Check-Game {
        param([string[]]$Games)
        $running = Get-Process | Where-Object { $Games -contains $_.ProcessName }
        if ($running) { 
            if (-not $Global:IsNuked) { 
                Write-Host "DETECTED GAME: $($running[0].ProcessName)"
                return "ENGAGE" 
            }
        } else {
            if ($Global:IsNuked) { 
                Write-Host "GAME CLOSED."
                return "RESTORE" 
            }
        }
        return "NO_CHANGE"
    }
    
    function Get-Mem {
        $os = Get-CimInstance Win32_OperatingSystem
        $pct = ($os.TotalVisibleMemorySize - $os.FreePhysicalMemory)/$os.TotalVisibleMemorySize * 100
        Write-Host "MEM:$([math]::Round($pct))"
    }
    `;
    pShell.stdin.write(initScript + "\n");
}

// --- IPC HANDLERS ---
ipcMain.on('run-optimization', () => {
    // Pass the whitelist as a string array to PowerShell
    const whitelistStr = "@('" + config.whitelist.join("','") + "')";
    if(pShell) pShell.stdin.write(`Start-Nuke -SafeList ${whitelistStr}\n`);
});

ipcMain.on('stop-optimization', () => { 
    if(pShell) pShell.stdin.write("Start-Restore\n"); 
});

ipcMain.on('get-stats', () => { if(pShell) pShell.stdin.write("Get-Mem\n"); });

ipcMain.on('save-config', (event, newConfig) => {
    config = newConfig;
    saveConfig();
});

ipcMain.on('app-close', () => {
    if(pShell) {
        pShell.stdin.write("Start-Restore\n"); // Always clean up
        setTimeout(() => { pShell.kill(); app.quit(); }, 500);
    } else { app.quit(); }
});
ipcMain.on('app-minimize', () => win.minimize());

// --- AUTO-PILOT LOOP ---
// Checks every 5 seconds if a Game is running
setInterval(() => {
    if (config.autoPilot && pShell) {
        // Send games list to PS to check
        const gamesStr = "@('" + config.games.join("','") + "')";
        // We write a small check command
        // Note: We handle the logic in JS response to avoid complex PS loops
        pShell.stdin.write(`Check-Game -Games ${gamesStr}\n`);
    }
}, 5000);