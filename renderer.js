const { ipcRenderer } = require('electron');

// UI Elements
const ui = {
    dmgRange: document.getElementById('rng-dmg'),
    dmgInput: document.getElementById('val-dmg'),
    matRange: document.getElementById('rng-mat'),
    matInput: document.getElementById('val-mat'),
    inpTargetId: document.getElementById('inp-target-id'),
    inpNewId: document.getElementById('inp-new-id'),
    inpSpawnId: document.getElementById('inp-spawn-id'),
    inpSpawnCount: document.getElementById('inp-spawn-count'),
    selPresets: document.getElementById('sel-presets'),
    chkMaxStats: document.getElementById('chk-max-stats'),
    btnScan: document.getElementById('btn-scan'),
    btnReplace: document.getElementById('btn-replace'),
    btnSpawn: document.getElementById('btn-spawn'),
    chkWuShuang: document.getElementById('chk-wushuang'),
    chkAutoBot: document.getElementById('chk-autobot'),
    btnApply: document.getElementById('btn-apply'),
    logBox: document.getElementById('log-container')
};

// Load Presets from Config (Node.js allowed)
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, 'config.json');

try {
    const savedConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (savedConfig.presets) {
        savedConfig.presets.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.innerText = `${p.label} (ID: ${p.id})`;
            ui.selPresets.appendChild(opt);
        });
    }
} catch (e) { console.error('Error loading presets', e); }

// Preset Selection Logic
ui.selPresets.addEventListener('change', () => {
    if (ui.selPresets.value) {
        ui.inpNewId.value = ui.selPresets.value;
    }
});

// Sync Range and Number inputs
function bindSync(range, input) {
    range.addEventListener('input', () => input.value = range.value);
    input.addEventListener('change', () => range.value = input.value);
}

bindSync(ui.dmgRange, ui.dmgInput);
bindSync(ui.matRange, ui.matInput);

// Send Config
function sendConfig(event) {
    const config = {
        damageMultiplier: parseInt(ui.dmgInput.value) || 100,
        materialMultiplier: parseInt(ui.matInput.value) || 999,
        enableWuShuang: ui.chkWuShuang.checked,
        enableAutoBot: ui.chkAutoBot.checked,
        autoBotInterval: 500, // fixed for now
        // Standard config won't trigger replacement, only specific events
    };

    ipcRenderer.send('update-config', config);
    // Only log if explicit click, not on every toggle
    if (event && event.type === 'click') addLog('Configuration applied.');
}

// Event Listeners
ui.btnApply.addEventListener('click', sendConfig);
// Also send on toggles immediately
ui.chkWuShuang.addEventListener('change', sendConfig);
ui.chkAutoBot.addEventListener('change', sendConfig);

// Special Actions
ui.btnScan.addEventListener('click', () => {
    ipcRenderer.send('update-config', { action: 'scan-bag' });
    addLog('Requesting bag scan...');
});

ui.btnReplace.addEventListener('click', () => {
    const targetId = parseInt(ui.inpTargetId.value);
    const newId = parseInt(ui.inpNewId.value);
    const maxStats = ui.chkMaxStats.checked;

    if (!targetId || !newId) {
        addLog('Error: Please enter both Target ID and New ID.');
        return;
    }

    ipcRenderer.send('update-config', {
        action: 'replace-item',
        targetId: targetId,
        newId: newId,
        maxStats: maxStats
    });
    addLog(`Requesting Replace: ID ${targetId} -> ID ${newId} (MaxStats: ${maxStats})`);
});

// Remove Spawn Listener

// Inventory Visualizer
const grid = document.getElementById('inventory-grid');
let selectedElement = null;

ipcRenderer.on('bag-data', (event, items) => {
    addLog(`Received ${items.length} items from game.`);
    renderGrid(items);
});

function renderGrid(items) {
    grid.innerHTML = '';

    if (items.length === 0) {
        grid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding:10px; color:#777;">背包为空</div>';
        return;
    }

    items.forEach(item => {
        const el = document.createElement('div');
        el.className = 'item-card';

        // Simple HTML structure
        el.innerHTML = `
            <div class="item-id">ID: ${item.id}</div>
            <div class="item-name">${item.name}</div>
            <div class="item-count">x${item.count}</div>
        `;

        el.addEventListener('click', () => {
            if (selectedElement) selectedElement.classList.remove('selected');
            el.classList.add('selected');
            selectedElement = el;

            // Auto fill
            ui.inpTargetId.value = item.id;
        });

        grid.appendChild(el);
    });
}

// Log Handling
function addLog(msg) {
    const div = document.createElement('div');
    div.className = 'log-entry';
    div.innerText = `> ${msg}`;
    ui.logBox.appendChild(div);
    ui.logBox.scrollTop = ui.logBox.scrollHeight;
}

ipcRenderer.on('append-log', (event, msg) => {
    addLog(msg);
});

// Init
sendConfig();
