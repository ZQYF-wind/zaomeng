const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const configPath = path.join(__dirname, 'config.json');

// Global references to prevent garbage collection
let controlWindow = null;
let gameWindow = null;
let appConfig = {};

// Load config
try {
    appConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch (e) {
    console.error('Failed to load config, using defaults');
    appConfig = { damageMultiplier: 100, enableWuShuang: false };
}

function createControlWindow() {
    controlWindow = new BrowserWindow({
        width: 400,
        height: 700,
        title: "造梦无双稳定修改器 V1.0 - 控制面板",
        icon: path.join(__dirname, 'icon.ico'),
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false, // For simple local GUI
        },
        autoHideMenuBar: true
    });

    controlWindow.loadFile('renderer.html');

    controlWindow.on('closed', () => {
        controlWindow = null;
        // Close game window if control is closed, or vice versa
        if (gameWindow) gameWindow.close();
    });
}

function createGameWindow() {
    gameWindow = new BrowserWindow({
        width: 1280,
        height: 720,
        title: "造梦无双 - 游戏窗口",
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: false, // Required for easier object access in preload for games
            webSecurity: false // Often needed for mixed content or cross-domain assets in games
        }
    });

    // Load the game
    gameWindow.loadURL('https://h.4399.com/zzy/210650.htm');

    // Open DevTools for debugging (Optional, commented out for release)
    // gameWindow.webContents.openDevTools();

    gameWindow.on('closed', () => {
        gameWindow = null;
        if (controlWindow) controlWindow.close();
    });
}

app.whenReady().then(() => {
    // Optional: Setup Proxy/MITM here if requested by user config
    // const { Proxy } = require('mitm'); // Example usage would go here

    createControlWindow();
    createGameWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createControlWindow();
            createGameWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// --- IPC IPC Handling ---

// Forward config updates from Control Window to Game Window
ipcMain.on('update-config', (event, newConfig) => {
    appConfig = { ...appConfig, ...newConfig };
    // Save to disk
    fs.writeFileSync(configPath, JSON.stringify(appConfig, null, 2));

    if (gameWindow) {
        gameWindow.webContents.send('config-changed', appConfig);
    }
});

// Forward log messages from Game Window to Control Window
ipcMain.on('log-message', (event, message) => {
    if (controlWindow) {
        controlWindow.webContents.send('append-log', message);
    }
    console.log('[Game Log]:', message);
});

// Forward Bag Data
ipcMain.on('bag-scan-result', (event, data) => {
    if (controlWindow) {
        controlWindow.webContents.send('bag-data', data);
    }
});
