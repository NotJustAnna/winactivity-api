export interface ActivityStatus {
  isActive: boolean;
  lastInputTime: number;
  idleTimeMs: number;
  reasons: string[];
  timestamp: number;
}

export interface ActivityConfig {
  idleThresholdMs: number;
  audioCheckEnabled: boolean;
  fullscreenCheckEnabled: boolean;
  processCheckEnabled: boolean;
  gameProcesses: string[];
  mediaProcesses: string[];
}

export interface LastInputInfo {
  cbSize: number;
  dwTime: number;
}

export interface WebhookConfig {
  enabled: boolean;
  onIdle?: string;      // URL to call when system becomes idle
  onActive?: string;    // URL to call when system becomes active
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  retryAttempts?: number;
  retryDelayMs?: number;
}

export interface WebhookPayload {
  event: 'idle' | 'active';
  previousState: boolean;
  currentState: boolean;
  idleTimeMs: number;
  reasons: string[];
  timestamp: number;
}
