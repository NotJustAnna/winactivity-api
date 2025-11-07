import ffi from 'ffi-napi';
import ref from 'ref-napi';
import StructType from 'ref-struct-napi';
import { exec } from 'child_process';
import { promisify } from 'util';
import { ActivityStatus, ActivityConfig, LastInputInfo } from './types';

const execAsync = promisify(exec);

// Define Windows API structures
const LASTINPUTINFO = StructType({
  cbSize: ref.types.uint32,
  dwTime: ref.types.uint32
});

// Load Windows User32.dll
const user32 = ffi.Library('user32', {
  'GetLastInputInfo': ['bool', [ref.refType(LASTINPUTINFO)]],
  'GetTickCount': ['uint32', []]
});

export class WindowsActivityDetector {
  private config: ActivityConfig;

  constructor(config: Partial<ActivityConfig> = {}) {
    this.config = {
      idleThresholdMs: config.idleThresholdMs || 300000, // 5 minutes default
      audioCheckEnabled: config.audioCheckEnabled ?? false, // Disabled by default
      fullscreenCheckEnabled: config.fullscreenCheckEnabled ?? true,
      processCheckEnabled: config.processCheckEnabled ?? false, // Disabled by default - not reliable
      gameProcesses: config.gameProcesses || [
        'steam.exe',
        'EpicGamesLauncher.exe',
        'RiotClientServices.exe',
        'LeagueofLegends.exe',
        'Valorant.exe',
        'cs2.exe',
        'dota2.exe',
        'overwatch.exe',
        'minecraft.exe',
        'javaw.exe'
      ],
      mediaProcesses: config.mediaProcesses || [
        'vlc.exe',
        'chrome.exe',
        'firefox.exe',
        'msedge.exe',
        'spotify.exe',
        'wmplayer.exe',
        'mpc-hc64.exe',
        'mpv.exe'
      ]
    };
  }

  /**
   * Get idle time in milliseconds using Windows API
   */
  private getIdleTime(): number {
    try {
      const lastInputInfo = new LASTINPUTINFO();
      lastInputInfo.cbSize = LASTINPUTINFO.size;

      const success = user32.GetLastInputInfo(lastInputInfo.ref());

      if (!success) {
        console.error('GetLastInputInfo failed');
        return 0;
      }

      const tickCount = user32.GetTickCount();
      const idleTime = tickCount - lastInputInfo.dwTime;

      return idleTime;
    } catch (error) {
      console.error('Error getting idle time:', error);
      return 0;
    }
  }

  /**
   * Check if audio is currently playing
   */
  private async isAudioPlaying(): Promise<boolean> {
    if (!this.config.audioCheckEnabled) return false;

    try {
      // Use PowerShell to check audio sessions
      const psCommand = `
        $audio = Get-AudioDevice -PlaybackCommunication
        $sessions = Get-AudioDevice -List | Where-Object {$_.Default -eq $true}
        if ($sessions) { 'true' } else { 'false' }
      `;

      // Alternative: Check if any audio process is running
      const { stdout } = await execAsync(
        'powershell -Command "Get-Process | Where-Object {$_.MainWindowTitle -ne \'\'} | Select-Object ProcessName"'
      );

      // Simple heuristic: if media processes are running, assume potential audio
      const runningProcesses = stdout.toLowerCase();
      return this.config.mediaProcesses.some(proc =>
        runningProcesses.includes(proc.toLowerCase().replace('.exe', ''))
      );
    } catch (error) {
      // Audio check failed, assume no audio
      return false;
    }
  }

  /**
   * Check if display/monitor is on
   */
  private async isDisplayOn(): Promise<boolean> {
    try {
      // Check monitor power state using WMI
      const psCommand = `
        Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class DisplayPower {
            [DllImport("user32.dll")]
            public static extern int SendMessage(int hWnd, int hMsg, int wParam, int lParam);
            public const int HWND_BROADCAST = 0xffff;
            public const int WM_SYSCOMMAND = 0x0112;
            public const int SC_MONITORPOWER = 0xf170;
        }
"@
        # Check if any monitors are in power save mode
        $monitors = Get-WmiObject -Namespace root\\wmi -Class WmiMonitorBrightness -ErrorAction SilentlyContinue
        if ($monitors -and $monitors.CurrentBrightness -gt 0) {
            'true'
        } else {
            # Fallback: check if screensaver is active
            $screensaver = Get-Process -Name 'ScreenSaverEngine' -ErrorAction SilentlyContinue
            if ($screensaver) { 'false' } else { 'true' }
        }
      `;

      const { stdout } = await execAsync(
        `powershell -Command "${psCommand.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`
      );
      return stdout.trim().toLowerCase() === 'true';
    } catch (error) {
      // If we can't determine, assume display is on (safer for our use case)
      return true;
    }
  }

  /**
   * Check if a fullscreen application is running
   */
  private async isFullscreenApp(): Promise<boolean> {
    if (!this.config.fullscreenCheckEnabled) return false;

    try {
      const psCommand = `
        Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class Win32 {
            [DllImport("user32.dll")]
            public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")]
            public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
            [DllImport("user32.dll")]
            public static extern int GetSystemMetrics(int nIndex);
        }
        public struct RECT {
            public int Left, Top, Right, Bottom;
        }
"@
        $hwnd = [Win32]::GetForegroundWindow()
        $rect = New-Object RECT
        [Win32]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
        $width = $rect.Right - $rect.Left
        $height = $rect.Bottom - $rect.Top
        $screenWidth = [Win32]::GetSystemMetrics(0)
        $screenHeight = [Win32]::GetSystemMetrics(1)
        if ($width -ge $screenWidth -and $height -ge $screenHeight) { 'true' } else { 'false' }
      `;

      const { stdout } = await execAsync(`powershell -Command "${psCommand.replace(/"/g, '\\"')}"`);
      return stdout.trim().toLowerCase() === 'true';
    } catch (error) {
      return false;
    }
  }

  /**
   * Check if known game or media processes are running
   */
  private async hasActiveProcesses(): Promise<{ hasGames: boolean; hasMedia: boolean }> {
    if (!this.config.processCheckEnabled) {
      return { hasGames: false, hasMedia: false };
    }

    try {
      const { stdout } = await execAsync('tasklist');
      const runningProcesses = stdout.toLowerCase();

      const hasGames = this.config.gameProcesses.some(proc =>
        runningProcesses.includes(proc.toLowerCase())
      );

      const hasMedia = this.config.mediaProcesses.some(proc =>
        runningProcesses.includes(proc.toLowerCase())
      );

      return { hasGames, hasMedia };
    } catch (error) {
      console.error('Error checking processes:', error);
      return { hasGames: false, hasMedia: false };
    }
  }

  /**
   * Get comprehensive activity status
   */
  async getActivityStatus(): Promise<ActivityStatus> {
    const idleTimeMs = this.getIdleTime();
    const reasons: string[] = [];
    let isActive = false;

    // Check 0: Display state (most important - if screen is off, system is definitely idle)
    const displayOn = await this.isDisplayOn();
    if (!displayOn) {
      reasons.push('Display/monitor is off');
      return {
        isActive: false,
        lastInputTime: Date.now() - idleTimeMs,
        idleTimeMs,
        reasons,
        timestamp: Date.now()
      };
    }

    // Check 1: Recent input activity (mouse/keyboard)
    const hasRecentInput = idleTimeMs < this.config.idleThresholdMs;
    if (hasRecentInput) {
      reasons.push(`Recent input detected (idle: ${Math.floor(idleTimeMs / 1000)}s)`);
      isActive = true;
    }

    // Check 2: Fullscreen application (strong indicator of active use)
    const fullscreen = await this.isFullscreenApp();
    if (fullscreen) {
      reasons.push('Fullscreen application detected');
      isActive = true;
    }

    // Optional Check 3: Active processes (disabled by default - not reliable)
    if (this.config.processCheckEnabled) {
      const { hasGames, hasMedia } = await this.hasActiveProcesses();
      if (hasGames) {
        reasons.push('Game process detected (may not be active)');
        // Don't set isActive based on this alone
      }
      if (hasMedia) {
        reasons.push('Media process detected (may not be active)');
        // Don't set isActive based on this alone
      }
    }

    // Optional Check 4: Audio playback (disabled by default)
    if (this.config.audioCheckEnabled) {
      const audioPlaying = await this.isAudioPlaying();
      if (audioPlaying) {
        reasons.push('Audio playback detected');
        // Audio + recent input or fullscreen = likely active
        if (hasRecentInput || fullscreen) {
          isActive = true;
        }
      }
    }

    // If no activity detected, mark as idle
    if (reasons.length === 0) {
      reasons.push('System idle - no activity detected');
    }

    return {
      isActive,
      lastInputTime: Date.now() - idleTimeMs,
      idleTimeMs,
      reasons,
      timestamp: Date.now()
    };
  }

  /**
   * Simple check - just returns if system is active
   */
  async isActive(): Promise<boolean> {
    const status = await this.getActivityStatus();
    return status.isActive;
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<ActivityConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Get current configuration
   */
  getConfig(): ActivityConfig {
    return { ...this.config };
  }
}
