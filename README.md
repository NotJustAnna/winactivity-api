# Windows Activity Monitor API

A lightweight HTTP API for detecting Windows desktop activity. Perfect for managing GPU resource sharing with local LLMs by determining when your PC is truly idle vs actively in use.

## Features

**Reliable Activity Detection:**
- ✅ **Display State** - Detects if monitor/screen is off (strongest idle indicator)
- ✅ **Input Activity** - Tracks mouse and keyboard usage via Windows API
- ✅ **Fullscreen Detection** - Identifies fullscreen applications (games, videos)
- ⚙️ **Process Monitoring** - Optional monitoring of game/media processes (disabled by default)
- ⚙️ **Audio Detection** - Optional audio playback detection (disabled by default)

**Simple HTTP API:**
- RESTful endpoints for easy integration
- JSON responses
- Configurable thresholds
- Real-time activity status

## Why This API?

Share GPU resources with local LLMs intelligently! This API helps you determine when your Windows PC is truly idle:
- Screen off = definitely idle
- No mouse/keyboard input for N minutes = probably idle
- Fullscreen app running = actively in use

Process-based detection (Chrome, Steam, etc.) is **disabled by default** because these apps often run in the background when you're not using them.

## Installation

### Prerequisites
- Windows 10/11
- Node.js 18+
- npm or yarn

### Setup

```bash
# Clone the repository
git clone <repository-url>
cd winactivity-api

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server
npm start
```

For development with auto-reload:
```bash
npm run dev
```

## API Endpoints

### `GET /api/activity/status`
Get detailed activity status with all detection reasons.

**Response:**
```json
{
  "isActive": false,
  "lastInputTime": 1699564320000,
  "idleTimeMs": 450000,
  "reasons": [
    "System idle - no activity detected"
  ],
  "timestamp": 1699564770000
}
```

### `GET /api/activity/active`
Simple boolean check if system is active.

**Response:**
```json
{
  "isActive": false,
  "timestamp": 1699564770000
}
```

### `GET /api/config`
Get current configuration.

**Response:**
```json
{
  "port": 3000,
  "host": "0.0.0.0",
  "activityConfig": {
    "idleThresholdMs": 300000,
    "audioCheckEnabled": false,
    "fullscreenCheckEnabled": true,
    "processCheckEnabled": false,
    "gameProcesses": ["steam.exe", "..."],
    "mediaProcesses": ["chrome.exe", "..."]
  }
}
```

### `PUT /api/config`
Update configuration (runtime only, not saved to disk).

**Request Body:**
```json
{
  "activityConfig": {
    "idleThresholdMs": 600000
  }
}
```

### `PUT /api/config/activity`
Update only activity detection settings.

**Request Body:**
```json
{
  "idleThresholdMs": 600000,
  "fullscreenCheckEnabled": true,
  "processCheckEnabled": false
}
```

### `POST /api/config/save`
Save current configuration to `config.json` file.

**Response:**
```json
{
  "success": true,
  "message": "Configuration saved successfully"
}
```

### `GET /health`
Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "timestamp": 1699564770000
}
```

## Configuration

Create a `config.json` file in the project root to customize settings:

```json
{
  "port": 3000,
  "host": "0.0.0.0",
  "activityConfig": {
    "idleThresholdMs": 300000,
    "audioCheckEnabled": false,
    "fullscreenCheckEnabled": true,
    "processCheckEnabled": false
  }
}
```

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `port` | number | 3000 | HTTP server port |
| `host` | string | "0.0.0.0" | HTTP server host |
| `idleThresholdMs` | number | 300000 | Milliseconds before system is considered idle (5 min) |
| `audioCheckEnabled` | boolean | false | Enable audio playback detection |
| `fullscreenCheckEnabled` | boolean | true | Enable fullscreen app detection |
| `processCheckEnabled` | boolean | false | Enable process-based detection (not recommended) |

## Activity Detection Logic

The API checks multiple indicators in order:

1. **Display State** (Priority 1)
   - If monitor is off → System is IDLE
   - Uses WMI to check monitor brightness/power state

2. **Input Activity** (Priority 2)
   - Tracks time since last mouse/keyboard input via `GetLastInputInfo`
   - If input within threshold → System is ACTIVE

3. **Fullscreen Application** (Priority 3)
   - Detects fullscreen windows (games, video players)
   - If fullscreen app present → System is ACTIVE

4. **Process & Audio** (Optional, disabled by default)
   - Can check for specific processes or audio playback
   - Not reliable as sole indicators

## Webhook Support

The API can automatically notify external services when the system state changes between active and idle.

### Webhook Configuration

Configure webhooks to trigger actions when state changes occur:

```json
{
  "webhookConfig": {
    "enabled": true,
    "onIdle": "http://localhost:8080/start-llm",
    "onActive": "http://localhost:8080/stop-llm",
    "method": "POST",
    "headers": {
      "Content-Type": "application/json",
      "Authorization": "Bearer your-token-here"
    },
    "retryAttempts": 3,
    "retryDelayMs": 1000
  }
}
```

### Webhook Endpoints

#### `GET /api/webhook/config`
Get current webhook configuration.

#### `PUT /api/webhook/config`
Update webhook settings.

**Example:**
```bash
curl -X PUT http://localhost:3000/api/webhook/config \
  -H "Content-Type: application/json" \
  -d '{
    "enabled": true,
    "onIdle": "http://localhost:8080/gpu-available",
    "onActive": "http://localhost:8080/gpu-busy"
  }'
```

#### `POST /api/webhook/test`
Test webhook by manually triggering an event.

**Request Body:**
```json
{
  "event": "idle"
}
```

**Example:**
```bash
curl -X POST http://localhost:3000/api/webhook/test \
  -H "Content-Type: application/json" \
  -d '{"event": "idle"}'
```

#### `POST /api/webhook/reset`
Reset webhook state tracking (useful after configuration changes).

### Webhook Payload

When a state change occurs, the API sends this payload:

```json
{
  "event": "idle",
  "previousState": true,
  "currentState": false,
  "idleTimeMs": 320000,
  "reasons": [
    "System idle - no activity detected"
  ],
  "timestamp": 1699564770000
}
```

### How It Works

1. The API polls activity status every 10 seconds (configurable via `pollIntervalMs`)
2. When state changes from active → idle, calls the `onIdle` webhook
3. When state changes from idle → active, calls the `onActive` webhook
4. Includes automatic retry with exponential backoff
5. Logs all webhook attempts and failures

### Use Case: Auto-start LLM on Idle

**Webhook receiver (Python Flask example):**
```python
from flask import Flask, request
import subprocess

app = Flask(__name__)

@app.route('/start-llm', methods=['POST'])
def start_llm():
    data = request.json
    print(f"System is now {data['event']}")

    if data['event'] == 'idle':
        # Start LLM inference
        subprocess.Popen(['python', 'run_llm.py'])
        return {'status': 'LLM started'}

    return {'status': 'ok'}

@app.route('/stop-llm', methods=['POST'])
def stop_llm():
    data = request.json
    print(f"System is now {data['event']}")

    if data['event'] == 'active':
        # Stop LLM to free GPU
        subprocess.call(['pkill', '-f', 'run_llm.py'])
        return {'status': 'LLM stopped'}

    return {'status': 'ok'}

app.run(port=8080)
```

## Use Cases

### GPU Sharing with Local LLMs

```bash
# Check if GPU is available for LLM inference
curl http://localhost:3000/api/activity/active

# Response: {"isActive": false, "timestamp": 1699564770000}
# -> GPU is free, start LLM inference!
```

### Automation Scripts

```python
import requests
import time

def can_use_gpu():
    response = requests.get('http://localhost:3000/api/activity/active')
    return not response.json()['isActive']

while True:
    if can_use_gpu():
        print("GPU available - starting heavy task...")
        # Start GPU-intensive task
    else:
        print("User is active - waiting...")
    time.sleep(60)  # Check every minute
```

### PowerShell Integration

```powershell
# Check system activity status
$response = Invoke-RestMethod -Uri "http://localhost:3000/api/activity/status"

if (-not $response.isActive) {
    Write-Host "System is idle for $($response.idleTimeMs / 1000) seconds"
    Write-Host "Reasons: $($response.reasons -join ', ')"
    # Start GPU task
}
```

## Development

### Project Structure

```
winactivity-api/
├── src/
│   ├── index.ts              # Entry point
│   ├── server.ts             # Express HTTP server
│   ├── windowsActivity.ts    # Activity detection logic
│   ├── config.ts             # Configuration management
│   └── types.ts              # TypeScript interfaces
├── dist/                     # Compiled JavaScript (generated)
├── package.json
├── tsconfig.json
└── README.md
```

### Building

```bash
npm run build    # Compile TypeScript
npm run watch    # Watch mode for development
```

### Testing

Start the server and test endpoints:

```bash
# Start server
npm start

# In another terminal
curl http://localhost:3000/api/activity/status
curl http://localhost:3000/api/activity/active
```

## Technical Details

### Windows APIs Used

- **user32.dll**
  - `GetLastInputInfo` - Mouse/keyboard activity
  - `GetForegroundWindow` - Active window detection
  - `GetWindowRect` - Window dimensions for fullscreen check

- **WMI (PowerShell)**
  - `WmiMonitorBrightness` - Display power state
  - Process enumeration for optional process checks

### Performance

- Minimal CPU overhead (~0.1% on idle systems)
- No background polling - checks only on API request
- Async operations with proper error handling

## Limitations

- **Windows Only** - Uses Windows-specific APIs
- **PowerShell Required** - Some checks use PowerShell scripts
- **Display Detection** - May not work perfectly on all monitor types
- **Process Names** - Process checking is unreliable (disabled by default)

## Troubleshooting

### API Returns "Display is off" but screen is on
- Try disabling display check temporarily
- Some monitors may not report brightness correctly
- Check WMI monitor support: `Get-WmiObject -Namespace root\wmi -Class WmiMonitorBrightness`

### Fullscreen detection not working
- May not work with borderless windowed applications
- Requires accurate window size reporting from applications

### Process detection unreliable
- **This is expected** - process checks are disabled by default
- Many apps run in background when not in use
- Rely on input activity and display state instead

## License

MIT

## Contributing

Contributions welcome! Please ensure:
- Code follows existing style
- TypeScript types are properly defined
- Changes are tested on Windows 10/11

## Roadmap

- [x] Webhook notifications for state changes
- [ ] Multi-monitor support detection
- [ ] GPU usage monitoring integration
- [ ] Historical activity logging
- [ ] Web dashboard UI
- [ ] Docker container support (for Windows containers)

## Credits

Built for efficient GPU resource sharing between desktop use and local LLM inference.
