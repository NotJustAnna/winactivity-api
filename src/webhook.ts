import { WebhookConfig, WebhookPayload, ActivityStatus } from './types';

export class WebhookManager {
  private config: WebhookConfig;
  private lastState: boolean | null = null;

  constructor(config: WebhookConfig) {
    this.config = {
      enabled: config.enabled ?? false,
      method: config.method || 'POST',
      headers: config.headers || { 'Content-Type': 'application/json' },
      retryAttempts: config.retryAttempts ?? 3,
      retryDelayMs: config.retryDelayMs ?? 1000,
      ...config
    };
  }

  /**
   * Check if state has changed and trigger webhooks if needed
   */
  async checkStateChange(status: ActivityStatus): Promise<void> {
    if (!this.config.enabled) return;

    const currentState = status.isActive;

    // First run - initialize state
    if (this.lastState === null) {
      this.lastState = currentState;
      console.log(`[Webhook] Initial state: ${currentState ? 'active' : 'idle'}`);
      return;
    }

    // Check if state changed
    if (this.lastState === currentState) {
      return; // No change
    }

    // State changed!
    const event: 'idle' | 'active' = currentState ? 'active' : 'idle';
    const webhookUrl = event === 'idle' ? this.config.onIdle : this.config.onActive;

    if (!webhookUrl) {
      console.log(`[Webhook] State changed to ${event}, but no webhook URL configured`);
      this.lastState = currentState;
      return;
    }

    console.log(`[Webhook] State changed: ${this.lastState ? 'active' : 'idle'} -> ${event}`);

    const payload: WebhookPayload = {
      event,
      previousState: this.lastState,
      currentState,
      idleTimeMs: status.idleTimeMs,
      reasons: status.reasons,
      timestamp: status.timestamp
    };

    // Update state before sending (in case webhook takes time)
    this.lastState = currentState;

    // Send webhook
    await this.sendWebhook(webhookUrl, payload);
  }

  /**
   * Send webhook with retry logic
   */
  private async sendWebhook(url: string, payload: WebhookPayload): Promise<void> {
    const maxAttempts = this.config.retryAttempts || 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        console.log(`[Webhook] Sending ${payload.event} event to ${url} (attempt ${attempt}/${maxAttempts})`);

        const response = await fetch(url, {
          method: this.config.method,
          headers: this.config.headers,
          body: this.config.method === 'POST' ? JSON.stringify(payload) : undefined
        });

        if (response.ok) {
          console.log(`[Webhook] Successfully sent ${payload.event} event (status: ${response.status})`);
          return;
        } else {
          console.warn(`[Webhook] Failed with status ${response.status}: ${await response.text()}`);
        }
      } catch (error) {
        console.error(`[Webhook] Error sending webhook (attempt ${attempt}/${maxAttempts}):`, error);
      }

      // Retry logic
      if (attempt < maxAttempts) {
        const delay = (this.config.retryDelayMs || 1000) * attempt;
        console.log(`[Webhook] Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    console.error(`[Webhook] Failed to send ${payload.event} event after ${maxAttempts} attempts`);
  }

  /**
   * Update webhook configuration
   */
  updateConfig(config: Partial<WebhookConfig>): void {
    this.config = { ...this.config, ...config };
    console.log('[Webhook] Configuration updated:', this.config);
  }

  /**
   * Get current configuration
   */
  getConfig(): WebhookConfig {
    return { ...this.config };
  }

  /**
   * Reset state (useful for testing)
   */
  resetState(): void {
    this.lastState = null;
    console.log('[Webhook] State reset');
  }

  /**
   * Manually trigger a test webhook
   */
  async testWebhook(event: 'idle' | 'active'): Promise<void> {
    const url = event === 'idle' ? this.config.onIdle : this.config.onActive;

    if (!url) {
      throw new Error(`No webhook URL configured for ${event} event`);
    }

    const payload: WebhookPayload = {
      event,
      previousState: !this.lastState!,
      currentState: event === 'active',
      idleTimeMs: 0,
      reasons: ['Test webhook'],
      timestamp: Date.now()
    };

    await this.sendWebhook(url, payload);
  }
}
