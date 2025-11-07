import { ActivityConfig, WebhookConfig } from './types';
import * as fs from 'fs';
import * as path from 'path';

export interface ServerConfig {
  port: number;
  host: string;
  pollIntervalMs: number;
  activityConfig: ActivityConfig;
  webhookConfig: WebhookConfig;
}

const DEFAULT_CONFIG: ServerConfig = {
  port: 3000,
  host: '0.0.0.0',
  pollIntervalMs: 10000, // Check for state changes every 10 seconds
  activityConfig: {
    idleThresholdMs: 300000, // 5 minutes (300,000ms)
    audioCheckEnabled: false, // Disabled by default - not reliable
    fullscreenCheckEnabled: true, // Enabled - good indicator
    processCheckEnabled: false, // Disabled by default - processes often run in background
    gameProcesses: [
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
    mediaProcesses: [
      'vlc.exe',
      'chrome.exe',
      'firefox.exe',
      'msedge.exe',
      'spotify.exe',
      'wmplayer.exe',
      'mpc-hc64.exe',
      'mpv.exe'
    ]
  },
  webhookConfig: {
    enabled: false,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    retryAttempts: 3,
    retryDelayMs: 1000
  }
};

export class ConfigManager {
  private config: ServerConfig;
  private configPath: string;

  constructor(configPath: string = './config.json') {
    this.configPath = path.resolve(configPath);
    this.config = this.loadConfig();
  }

  private loadConfig(): ServerConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const fileContent = fs.readFileSync(this.configPath, 'utf-8');
        const loadedConfig = JSON.parse(fileContent);
        return { ...DEFAULT_CONFIG, ...loadedConfig };
      }
    } catch (error) {
      console.warn('Failed to load config file, using defaults:', error);
    }
    return DEFAULT_CONFIG;
  }

  public saveConfig(): void {
    try {
      fs.writeFileSync(
        this.configPath,
        JSON.stringify(this.config, null, 2),
        'utf-8'
      );
      console.log('Configuration saved to', this.configPath);
    } catch (error) {
      console.error('Failed to save config:', error);
    }
  }

  public getConfig(): ServerConfig {
    return { ...this.config };
  }

  public updateConfig(updates: Partial<ServerConfig>): void {
    this.config = { ...this.config, ...updates };
    if (updates.activityConfig) {
      this.config.activityConfig = {
        ...this.config.activityConfig,
        ...updates.activityConfig
      };
    }
  }

  public getActivityConfig(): ActivityConfig {
    return { ...this.config.activityConfig };
  }

  public updateActivityConfig(updates: Partial<ActivityConfig>): void {
    this.config.activityConfig = {
      ...this.config.activityConfig,
      ...updates
    };
  }

  public getWebhookConfig(): WebhookConfig {
    return { ...this.config.webhookConfig };
  }

  public updateWebhookConfig(updates: Partial<WebhookConfig>): void {
    this.config.webhookConfig = {
      ...this.config.webhookConfig,
      ...updates
    };
  }
}
