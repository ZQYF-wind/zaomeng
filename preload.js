const { ipcRenderer } = require('electron');

// --- Configuration & State ---
let config = {
    damageMultiplier: 100,
    materialMultiplier: 999,
    enableWuShuang: false,
    enableAutoBot: false,
    autoBotInterval: 1000
};

// Logger helper
function log(msg) {
    const timestamp = new Date().toLocaleTimeString();
    const fullMsg = `[${timestamp}] ${msg}`;
    console.log(fullMsg);
    ipcRenderer.send('log-message', fullMsg);
}

// --- Game Object Detection ---
// We need to find the main game instance or Laya stage.
// Common candidates in 4399 Laya games:
// window.Laya, window.ZMGame, window.Game, window.BattleManager
let gameContext = {
    laya: null,
    player: null,
    bag: null
};

// Deep Scanner Helper
function findObjectBySignature(root, depth = 0, maxDepth = 3) {
    if (depth > maxDepth || !root) return null;

    // Safety check for circular refs or huge arrays
    if (Array.isArray(root) && root.length > 500) return null;

    const keys = Object.keys(root);
    for (let k of keys) {
        // Skip common system props
        if (k.startsWith('_') || k === 'parent' || k === 'constructor') continue;

        try {
            const val = root[k];
            if (!val || typeof val !== 'object') continue;

            // Signature: Player/Hero (Look for stats)
            if ((typeof val.atk !== 'undefined' || typeof val.attack !== 'undefined') &&
                (typeof val.hp !== 'undefined') &&
                (typeof val.x !== 'undefined' && typeof val.y !== 'undefined')) {
                // High confidence it's an entity
                return val;
            }

            // Signature: Bag (Look for items array)
            if (val.items && Array.isArray(val.items) && val.items.length > 0) {
                // Check if items look like items
                if (val.items[0] && (val.items[0].id || val.items[0].count)) return val;
            }

            // Recurse (careful)
            // const res = findObjectBySignature(val, depth + 1, maxDepth);
            // if (res) return res;
        } catch (e) { }
    }
    return null;
}

// Helper: Scan a specific window object for the game
function scanWindowContext(win, label) {
    if (!win) return false;

    try {
        const href = win.location.href;
        // Skip about:blank or empty frames if possible
        if (href === 'about:blank') return false;

        // Debug: Dump keys to see what we are dealing with
        try {
            const keys = Object.keys(win);
            // Filter out standard DOM/JS globals to avoid spam
            const ignored = ['alert', 'confirm', 'prompt', 'document', 'location', 'window', 'chrome', 'console', 'parent', 'top', 'frames', 'self'];
            const interesting = keys.filter(k => !k.startsWith('webkit') && !k.startsWith('on') && !ignored.includes(k) && k.length > 2);

            if (interesting.length > 0) {
                log(`[Frame ${label}] Globals: ${interesting.slice(0, 20).join(', ')}`);
            }
        } catch (e) { }

        // 1. Known Signatures
        if (win.Laya) {
            gameContext.frameWindow = win;
            gameContext.laya = win.Laya;
            log(`[Success] Engine (Laya) Found in Frame ${label}!`);
            return true;
        }

        // 2. Singleton Scan
        const candidates = ['ZMGame', 'BattleManager', 'Game', 'RoleManager', 'BagManager', 'Main', 'App', 'ZaoMeng', 'Client'];
        for (let c of candidates) {
            if (win[c]) {
                gameContext.frameWindow = win;
                log(`[Success] Singleton '${c}' found in Frame ${label}!`);
                return true;
            }
        }

        // 3. Brute Force Object Scan (Blind Search)
        // Look for ANY global that looks like the game container
        const keys = Object.keys(win);
        for (let k of keys) {
            try {
                // Skip huge/circular/system
                if (k.length < 2 || k === 'top' || k === 'parent') continue;

                const val = win[k];
                if (val && typeof val === 'object') {
                    // Check for Bag Signature
                    if (!gameContext.bag && val.items && Array.isArray(val.items) && val.items.length > 0) {
                        const sample = val.items[0];
                        if (sample && (sample.id || sample.templateId || sample.count)) {
                            gameContext.bag = val;
                            gameContext.frameWindow = win;
                            log(`[Blind Scan] Found BAG candidate in '${k}'!`);
                        }
                    }
                    // Check for Game/Player Signature
                    if (!gameContext.player) {
                        if (val.hero && val.hero.hpMax) {
                            gameContext.player = val.hero;
                            gameContext.frameWindow = win;
                            log(`[Blind Scan] Found GAME candidate in '${k}' (has hero)!`);
                            return true;
                        }
                        if (val.atk && val.hpMax && val.x) { // It's the player directly?
                            gameContext.player = val;
                            log(`[Blind Scan] Found PLAYER candidate directly in '${k}'!`);
                            return true;
                        }
                    }
                }
            } catch (e) { }
        }

    } catch (e) {
        log(`[Frame ${label}] Access Denied or Error: ${e.message}`);
    }
    return false;
}

function findGameFrame() {
    // 1. Check Top
    if (scanWindowContext(window, "TOP")) return true;

    // 2. Check Frames
    if (window.frames && window.frames.length > 0) {
        for (let i = 0; i < window.frames.length; i++) {
            if (scanWindowContext(window.frames[i], `Child_${i}`)) return true;
        }
    }

    return false;
}

// Laya Specific Scanner (Runs on the identified frame)
function scanLayaTree() {
    const win = gameContext.frameWindow;
    if (!win || !win.Laya || !win.Laya.stage) return;

    // Safety check
    if (!win.Laya.stage.numChildren && !win.Laya.stage._children) {
        return;
    }

    const queue = [win.Laya.stage];
    let count = 0;

    while (queue.length > 0 && count < 500) {
        let node = queue.shift();
        count++;

        try {
            if (node.isMainPlayer || node.isHero || (node.vars && node.vars.isHero)) {
                gameContext.player = node;
                log('Found Player via flag!');
                return;
            }

            // Heuristic: Check for Stats directly on the node or its scripts
            // Often under 'sys' or 'data' or just props
            const hp = node.hp || (node.data && node.data.hp) || (node.vars && node.vars.hp);
            const atk = node.atk || node.attack || (node.data && node.data.atk);

            if (atk > 0 && hp > 0) {
                gameContext.player = node;
                log(`Found potential Player (HP: ${hp}, Atk: ${atk})`);
                return;
            }

            // Add Children
            if (node._children) queue.push(...node._children);
            else if (node.numChildren > 0) {
                for (let i = 0; i < node.numChildren; i++) queue.push(node.getChildAt(i));
            }
        } catch (e) { }
    }
}

// Scanner Loop
const scannerInterval = setInterval(() => {
    try {
        // Step 1: Locate the Frame
        if (!gameContext.frameWindow) {
            if (findGameFrame()) {
                log('Valid Game Frame successfully hooked.');
            } else {
                // Only log sparingly
                if (Math.random() < 0.1) log(`Scanning frames... (${window.frames.length} found). Still looking...`);
            }
        }

        // Step 2: Locate Objects within that Frame
        if (gameContext.frameWindow) {
            const win = gameContext.frameWindow;

            // Player
            if (!gameContext.player) {
                scanLayaTree();

                // Fallback Globals
                if (!gameContext.player) {
                    if (win.ZMGame && win.ZMGame.hero) gameContext.player = win.ZMGame.hero;
                }
            }

            // Bag
            if (!gameContext.bag) {
                if (win.BagManager && win.BagManager.instance) gameContext.bag = win.BagManager.instance;
                else if (win.ZMGame && win.ZMGame.data && win.ZMGame.data.bag) gameContext.bag = win.ZMGame.data.bag;
                // Common 4399 pattern: global "App" or "Main"
                if (win.App && win.App.bag) gameContext.bag = win.App.bag;
            }
        }

    } catch (e) {
        // Silent
    }
}, 2000);

// --- Core Hack Logic ---

// Apply Stats Modifications
setInterval(() => {
    if (!gameContext.player) return;

    try {
        const p = gameContext.player;

        // 1. Damage & Attack
        // Look for property names like 'atk', 'attack', 'damage', 'baseAtk'
        if (config.damageMultiplier > 1) {
            // Heuristic property setting - replace with exact props if known
            if (typeof p.atk !== 'undefined') p.atk = 9999 * config.damageMultiplier;
            if (typeof p.attack !== 'undefined') p.attack = 9999 * config.damageMultiplier;
            // Sometimes it's in a 'data' sub-object
            if (p.data && p.data.atk) p.data.atk = 9999 * config.damageMultiplier;
        }

        // 2. WuShuang (Ultimate)
        if (config.enableWuShuang) {
            // Look for 'mp', 'energy', 'wushuang', 'ws'
            if (typeof p.ws !== 'undefined') { p.ws = 100; }
            if (typeof p.wushuang !== 'undefined') { p.wushuang = 100; }
            if (p.data && typeof p.data.ws !== 'undefined') { p.data.ws = 100; }

            // Extend duration
            if (typeof p.wsDuration !== 'undefined') p.wsDuration = 999999;
        }

    } catch (e) {
        log('Error in stats loop: ' + e.message);
    }
}, 500);

// Material/Inventory Hack
// Triggered less frequently or on demand
setInterval(() => {
    if (!gameContext.bag || config.materialMultiplier <= 1) return;

    try {
        // Suppose bag items are in `items` or `grid`
        const items = gameContext.bag.items || gameContext.bag.grid || [];

        // Loop through items
        // In real reverse engineering, checked by item ID
        // e.g., Gold, Soul Stones
        for (let i = 0; i < items.length; i++) {
            let item = items[i];
            if (item && item.count) {
                // Determine if it's a "good" item to hack via ID or Type
                // For safety, we just floor at a high number if it's low
                if (item.count < 100 && item.count > 0) {
                    // Using Proxy trap might be better, but direct set often works in JS games
                    item.count = config.materialMultiplier;
                }
            }
        }
    } catch (e) {
        // Silent
    }
}, 2000);


// --- IPC Listeners ---
ipcRenderer.on('config-changed', (event, newConfig) => {
    // Handle specific actions first
    if (newConfig.action === 'scan-bag') {
        scanBag();
        return;
    }

    if (newConfig.action === 'replace-item') {
        replaceItem(newConfig.targetId, newConfig.newId, newConfig.maxStats);
        return;
    }

    if (newConfig.action === 'spawn-item') {
        spawnItem(newConfig.spawnId, newConfig.count);
        return;
    }

    config = { ...config, ...newConfig };
    log('Configuration updated.');
    if (config.enableAutoBot) {
        startAutoBot();
    } else {
        stopAutoBot();
    }
});

function scanBag() {
    if (!gameContext.bag) {
        log('Error: Bag Manager not found (Game not loaded?)');
        return;
    }

    try {
        const items = gameContext.bag.items || gameContext.bag.grid || [];
        log(`--- Bag Scan (${items.length} slots) ---`);

        let visualList = [];

        for (let i = 0; i < items.length; i++) {
            let item = items[i];
            // Check for valid item structure (usually has id, count, or templateId)
            if (item && (item.id || item.templateId || item.itemId)) {
                const id = item.id || item.templateId || item.itemId;
                const name = item.name || "Unknown";
                const count = item.count || 1;
                // Try to find an icon property. Laya games often have 'icon', 'skin', 'url'
                const icon = item.icon || item.skin || item.img || "";

                visualList.push({
                    slot: i,
                    id: id,
                    name: name,
                    count: count,
                    icon: icon
                });
            }
        }

        if (visualList.length > 0) {
            log(`Found ${visualList.length} items. Sending to GUI...`);
            // We need to send this to the renderer. 
            // In our main.js, we don't strictly have a 'forwarder', so we use the log-message channel
            // OR we define a new channel. For simplicity, let's wrap it.
            // But since main.js might not forward unknown channels, we should add a channel to main.js FIRST or abuse 'log-message'.
            // Better: use a dedicated channel and hope the user re-ran main.js or we update main.js.
            // Let's rely on 'bag-scan-result' channel and update main.js next.
            ipcRenderer.send('bag-scan-result', visualList);
        } else {
            log('Bag seems empty or structure mismatch.');
        }

    } catch (e) {
        log('Scan failed: ' + e.message);
    }
}

function replaceItem(targetId, newId, maxStats) {
    if (!gameContext.bag) return;

    try {
        const items = gameContext.bag.items || gameContext.bag.grid || [];
        let count = 0;

        for (let i = 0; i < items.length; i++) {
            let item = items[i];
            if (item) {
                const currentId = item.id || item.templateId || item.itemId;
                if (currentId == targetId) {
                    log(`Replacing Item at Slot ${i}: ${targetId} -> ${newId}`);

                    // 1. ID Replacement
                    if (item.id) item.id = newId;
                    if (item.templateId) item.templateId = newId;
                    if (item.itemId) item.itemId = newId;

                    // 2. Max Stats Hacking
                    if (maxStats) {
                        // Level
                        if (typeof item.level !== 'undefined') item.level = 90; // Lv.90 cap safe bet
                        if (typeof item.lv !== 'undefined') item.lv = 90;

                        // Quality / Rarity (usually 1-5 or 1-6)
                        if (typeof item.quality !== 'undefined') item.quality = 6;
                        if (typeof item.color !== 'undefined') item.color = 6;

                        // Strengthen / Enhancement
                        if (typeof item.strengthenLevel !== 'undefined') item.strengthenLevel = 20;
                        if (typeof item.strLv !== 'undefined') item.strLv = 20;

                        log('  -> Applied Max Level & Quality!');
                    }

                    count++;
                }
            }
        }
        log(`Replacement Complete. Modified ${count} items.`);

    } catch (e) {
        log('Replace failed: ' + e.message);
    }
}

function spawnItem(id, count) {
    log(`Attempting to spawn ID ${id} x${count}...`);

    // Strategy 1: Look for Native Add functions
    // e.g. bag.addItem(id, count)
    if (gameContext.bag && typeof gameContext.bag.addItem === 'function') {
        try {
            gameContext.bag.addItem(id, count);
            log('Success: Called bag.addItem() natively.');
            return;
        } catch (e) { log('Native addItem failed: ' + e.message); }
    }

    // Strategy 2: Manual Array Injection
    if (gameContext.bag) {
        try {
            const items = gameContext.bag.items || gameContext.bag.grid;
            if (Array.isArray(items)) {
                // Construct a fake item. We scan existing items to guess the structure.
                let prototypeItem = items.find(i => i && (i.id || i.templateId));
                let newItem = {};

                if (prototypeItem) {
                    // Clone structure
                    newItem = JSON.parse(JSON.stringify(prototypeItem));
                    // Update fields
                    if (newItem.id) newItem.id = id;
                    if (newItem.templateId) newItem.templateId = id;
                    if (newItem.itemId) newItem.itemId = id;
                    newItem.count = count;
                    // Reset unique fields to avoid collision (hopefully)
                    if (newItem.uid) newItem.uid = Date.now();
                } else {
                    // Blind guess structure
                    newItem = { id: id, templateId: id, count: count, type: 1 };
                }

                items.push(newItem);
                log('Injected item into bag array. Switch tabs to refresh UI.');

                // Try to force update
                if (typeof gameContext.bag.update === 'function') gameContext.bag.update();
                if (typeof gameContext.bag.refresh === 'function') gameContext.bag.refresh();

            } else {
                log('Failed: Bag items is not an array.');
            }
        } catch (e) {
            log('Injection failed: ' + e.message);
        }
    } else {
        log('Failed: Bag Manager not found.');
    }
}


// --- Optional: RobotJS / Automation Stub ---
let botIntervalId = null;
function startAutoBot() {
    if (botIntervalId) return;
    log('Auto-Bot Started: Simulating keys...');

    botIntervalId = setInterval(() => {
        // Note: RobotJS usually runs in Main process, sending IPC to perform keypress is safer.
        // But if the user wanted purely renderer logic, they'd use simulated DOM events.
        // Since we are in an isolated context (game view), `document.dispatchEvent` works best for web games.

        // Simulate 'J' (Attack)
        simulateKey('J');
        simulateKey('J');
        simulateKey('J');

        // Basic Move Right 'D'
        setTimeout(() => simulateKey('D'), 100);

    }, config.autoBotInterval);
}

function stopAutoBot() {
    if (botIntervalId) {
        clearInterval(botIntervalId);
        botIntervalId = null;
        log('Auto-Bot Stopped.');
    }
}

function simulateKey(keyChar) {
    // Basic DOM event simulation for Laya/HTML5 Canvas
    const k = keyChar.toUpperCase().charCodeAt(0);
    const evDown = new KeyboardEvent('keydown', { keyCode: k, key: keyChar, code: 'Key' + keyChar, bubbles: true });
    const evUp = new KeyboardEvent('keyup', { keyCode: k, key: keyChar, code: 'Key' + keyChar, bubbles: true });

    document.body.dispatchEvent(evDown);
    setTimeout(() => document.body.dispatchEvent(evUp), 50);
}

// Initial Log
log('Preload script injected successfully. Scanning for game engine...');
