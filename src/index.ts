import { ActivityServer } from './server';
import { ConfigManager } from './config';

// Check if running on Windows
if (process.platform !== 'win32') {
  console.error('ERROR: This application only runs on Windows!');
  console.error(`Current platform: ${process.platform}`);
  process.exit(1);
}

// Initialize configuration
const configManager = new ConfigManager();

// Create and start server
const server = new ActivityServer(configManager);
server.start();

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down gracefully...');
  configManager.saveConfig();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\nShutting down gracefully...');
  configManager.saveConfig();
  process.exit(0);
});
