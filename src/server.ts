import express, { Request, Response } from 'express';
import { WindowsActivityDetector } from './windowsActivity';
import { ConfigManager } from './config';
import { WebhookManager } from './webhook';
import { ActivityConfig, WebhookConfig } from './types';

export class ActivityServer {
  private app: express.Application;
  private detector: WindowsActivityDetector;
  private configManager: ConfigManager;
  private webhookManager: WebhookManager;
  private pollInterval: NodeJS.Timeout | null = null;

  constructor(configManager: ConfigManager) {
    this.app = express();
    this.configManager = configManager;
    this.detector = new WindowsActivityDetector(
      this.configManager.getActivityConfig()
    );
    this.webhookManager = new WebhookManager(
      this.configManager.getWebhookConfig()
    );

    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(express.json());

    // CORS middleware for API access
    this.app.use((req, res, next) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
      res.header('Access-Control-Allow-Headers', 'Content-Type');
      next();
    });

    // Logging middleware
    this.app.use((req, res, next) => {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
      next();
    });
  }

  private setupRoutes(): void {
    // Health check
    this.app.get('/health', (req: Request, res: Response) => {
      res.json({
        status: 'ok',
        timestamp: Date.now()
      });
    });

    // Get full activity status
    this.app.get('/api/activity/status', async (req: Request, res: Response) => {
      try {
        const status = await this.detector.getActivityStatus();
        res.json(status);
      } catch (error) {
        console.error('Error getting activity status:', error);
        res.status(500).json({
          error: 'Failed to get activity status',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Simple active check
    this.app.get('/api/activity/active', async (req: Request, res: Response) => {
      try {
        const isActive = await this.detector.isActive();
        res.json({
          isActive,
          timestamp: Date.now()
        });
      } catch (error) {
        console.error('Error checking activity:', error);
        res.status(500).json({
          error: 'Failed to check activity',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Get configuration
    this.app.get('/api/config', (req: Request, res: Response) => {
      const config = this.configManager.getConfig();
      res.json(config);
    });

    // Update configuration
    this.app.put('/api/config', (req: Request, res: Response) => {
      try {
        const updates = req.body;
        this.configManager.updateConfig(updates);

        // Update detector with new activity config
        if (updates.activityConfig) {
          this.detector.updateConfig(updates.activityConfig);
        }

        res.json({
          success: true,
          config: this.configManager.getConfig()
        });
      } catch (error) {
        console.error('Error updating config:', error);
        res.status(400).json({
          error: 'Failed to update configuration',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Update activity configuration only
    this.app.put('/api/config/activity', (req: Request, res: Response) => {
      try {
        const updates: Partial<ActivityConfig> = req.body;
        this.configManager.updateActivityConfig(updates);
        this.detector.updateConfig(updates);

        res.json({
          success: true,
          activityConfig: this.configManager.getActivityConfig()
        });
      } catch (error) {
        console.error('Error updating activity config:', error);
        res.status(400).json({
          error: 'Failed to update activity configuration',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Save configuration to disk
    this.app.post('/api/config/save', (req: Request, res: Response) => {
      try {
        this.configManager.saveConfig();
        res.json({
          success: true,
          message: 'Configuration saved successfully'
        });
      } catch (error) {
        console.error('Error saving config:', error);
        res.status(500).json({
          error: 'Failed to save configuration',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Get webhook configuration
    this.app.get('/api/webhook/config', (req: Request, res: Response) => {
      const config = this.webhookManager.getConfig();
      res.json(config);
    });

    // Update webhook configuration
    this.app.put('/api/webhook/config', (req: Request, res: Response) => {
      try {
        const updates: Partial<WebhookConfig> = req.body;
        this.webhookManager.updateConfig(updates);
        this.configManager.updateWebhookConfig(updates);

        res.json({
          success: true,
          webhookConfig: this.webhookManager.getConfig()
        });
      } catch (error) {
        console.error('Error updating webhook config:', error);
        res.status(400).json({
          error: 'Failed to update webhook configuration',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Test webhook
    this.app.post('/api/webhook/test', async (req: Request, res: Response) => {
      try {
        const { event } = req.body;

        if (!event || (event !== 'idle' && event !== 'active')) {
          return res.status(400).json({
            error: 'Invalid event type',
            message: 'Event must be either "idle" or "active"'
          });
        }

        await this.webhookManager.testWebhook(event);

        res.json({
          success: true,
          message: `Test ${event} webhook sent`
        });
      } catch (error) {
        console.error('Error testing webhook:', error);
        res.status(500).json({
          error: 'Failed to test webhook',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Reset webhook state
    this.app.post('/api/webhook/reset', (req: Request, res: Response) => {
      try {
        this.webhookManager.resetState();
        res.json({
          success: true,
          message: 'Webhook state reset'
        });
      } catch (error) {
        console.error('Error resetting webhook state:', error);
        res.status(500).json({
          error: 'Failed to reset webhook state',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    });

    // Root endpoint with API info
    this.app.get('/', (req: Request, res: Response) => {
      res.json({
        name: 'Windows Activity API',
        version: '1.0.0',
        description: 'Monitor Windows desktop activity for GPU resource sharing',
        endpoints: {
          health: 'GET /health',
          activityStatus: 'GET /api/activity/status',
          isActive: 'GET /api/activity/active',
          getConfig: 'GET /api/config',
          updateConfig: 'PUT /api/config',
          updateActivityConfig: 'PUT /api/config/activity',
          saveConfig: 'POST /api/config/save',
          getWebhookConfig: 'GET /api/webhook/config',
          updateWebhookConfig: 'PUT /api/webhook/config',
          testWebhook: 'POST /api/webhook/test',
          resetWebhook: 'POST /api/webhook/reset'
        }
      });
    });
  }

  /**
   * Start background polling for webhook state changes
   */
  private startPolling(): void {
    const config = this.configManager.getConfig();

    if (this.pollInterval) {
      clearInterval(this.pollInterval);
    }

    this.pollInterval = setInterval(async () => {
      try {
        const status = await this.detector.getActivityStatus();
        await this.webhookManager.checkStateChange(status);
      } catch (error) {
        console.error('[Polling] Error checking activity status:', error);
      }
    }, config.pollIntervalMs);

    console.log(`[Polling] Started polling every ${config.pollIntervalMs}ms`);
  }

  /**
   * Stop background polling
   */
  private stopPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
      console.log('[Polling] Stopped');
    }
  }

  public start(): void {
    const config = this.configManager.getConfig();
    this.app.listen(config.port, config.host, () => {
      console.log(`
╔════════════════════════════════════════════════════════╗
║        Windows Activity Monitor API                    ║
║                                                        ║
║  Server running at: http://${config.host}:${config.port.toString().padEnd(19)} ║
║                                                        ║
║  Endpoints:                                            ║
║  • GET  /api/activity/status   - Full activity status ║
║  • GET  /api/activity/active   - Simple active check  ║
║  • GET  /api/config            - Get configuration    ║
║  • PUT  /api/config            - Update configuration ║
║  • GET  /api/webhook/config    - Webhook settings     ║
║  • POST /api/webhook/test      - Test webhook         ║
║                                                        ║
║  Idle threshold: ${Math.floor(config.activityConfig.idleThresholdMs / 1000)}s${' '.repeat(32)} ║
║  Webhooks: ${config.webhookConfig.enabled ? 'Enabled' : 'Disabled'}${' '.repeat(37)} ║
╚════════════════════════════════════════════════════════╝
      `);

      // Start polling for webhook state changes
      this.startPolling();
    });
  }

  public stop(): void {
    this.stopPolling();
    console.log('Server stopped');
  }

  public getApp(): express.Application {
    return this.app;
  }
}
