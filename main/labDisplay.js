const {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  powerSaveBlocker,
  screen
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const db = require('./database');

const AUTO_REVERT_MS = 15000;
const IDENTIFY_DURATION_MS = 2600;
const HELPER_TIMEOUT_MS = 12000;

const DEFAULT_SETTINGS = Object.freeze({
  confirmSavedProfiles: false,
  autoRestoreWindows: true,
  autoSnapZonesOnSwitch: false,
  shiftDragZones: true,
  alwaysOnTopHotkey: '',
  colorPickerHotkey: '',
  zoneLayoutHotkey: ''
});

const ZONE_TEMPLATES = [
  { id: 'none', name: 'Freeform (No Zones)', orientation: 'any', rects: [] },
  {
    id: 'cols-2',
    name: '2 Columns',
    orientation: 'landscape',
    rects: [
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 }
    ]
  },
  {
    id: 'cols-3',
    name: '3 Columns',
    orientation: 'landscape',
    rects: [
      { x: 0, y: 0, w: 0.3333, h: 1 },
      { x: 0.3333, y: 0, w: 0.3334, h: 1 },
      { x: 0.6667, y: 0, w: 0.3333, h: 1 }
    ]
  },
  {
    id: 'priority-grid',
    name: 'Priority Grid (25/50/25)',
    orientation: 'landscape',
    rects: [
      { x: 0, y: 0, w: 0.25, h: 1 },
      { x: 0.25, y: 0, w: 0.5, h: 1 },
      { x: 0.75, y: 0, w: 0.25, h: 1 }
    ]
  },
  {
    id: 'focus-stack',
    name: 'Focus + Right Stack',
    orientation: 'landscape',
    rects: [
      { x: 0, y: 0, w: 0.65, h: 1 },
      { x: 0.65, y: 0, w: 0.35, h: 0.5 },
      { x: 0.65, y: 0.5, w: 0.35, h: 0.5 }
    ]
  },
  {
    id: 'rows-2',
    name: '2 Rows (Top / Bottom)',
    orientation: 'portrait',
    rects: [
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 1, h: 0.5 }
    ]
  },
  {
    id: 'rows-3',
    name: '3 Rows (Vertical Stack)',
    orientation: 'portrait',
    rects: [
      { x: 0, y: 0, w: 1, h: 0.3333 },
      { x: 0, y: 0.3333, w: 1, h: 0.3334 },
      { x: 0, y: 0.6667, w: 1, h: 0.3333 }
    ]
  },
  {
    id: 'top-main-2bottom',
    name: 'Top Main + 2 Bottom',
    orientation: 'portrait',
    rects: [
      { x: 0, y: 0, w: 1, h: 0.6 },
      { x: 0, y: 0.6, w: 0.5, h: 0.4 },
      { x: 0.5, y: 0.6, w: 0.5, h: 0.4 }
    ]
  },
  {
    id: '2top-bottom-main',
    name: '2 Top + Bottom Main',
    orientation: 'portrait',
    rects: [
      { x: 0, y: 0, w: 0.5, h: 0.4 },
      { x: 0.5, y: 0, w: 0.5, h: 0.4 },
      { x: 0, y: 0.4, w: 1, h: 0.6 }
    ]
  },
  {
    id: 'rows-4',
    name: '4 Rows (Vertical)',
    orientation: 'portrait',
    rects: [
      { x: 0, y: 0, w: 1, h: 0.25 },
      { x: 0, y: 0.25, w: 1, h: 0.25 },
      { x: 0, y: 0.5, w: 1, h: 0.25 },
      { x: 0, y: 0.75, w: 1, h: 0.25 }
    ]
  },
  {
    id: 'grid-2x2',
    name: '2×2 Grid',
    orientation: 'any',
    rects: [
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    ]
  },
  {
    id: 'full',
    name: 'Full Work Area',
    orientation: 'any',
    rects: [{ x: 0, y: 0, w: 1, h: 1 }]
  }
];

let initialized = false;
let mainWindowGetter = null;
let trayUpdater = null;
let helperBuildPromise = null;

let cachedInspect = null;
let lastWindowSnapshot = null;
let recentColors = [];
let pendingRevert = null;

let awakeState = {
  mode: 'off',
  blockerId: null,
  startedAt: null,
  expiresAt: null,
  timer: null
};

let identifyWindows = [];
let colorPickerWindows = [];
let registeredHotkeys = [];
let displayEventDebounce = null;
let gammaStates = {};
let zoneWatcherProcess = null;
let zoneWatcherSyncPromise = null;

function isSupported() {
  return process.platform === 'win32';
}

function getMainWindow() {
  const configured = typeof mainWindowGetter === 'function' ? mainWindowGetter() : null;
  if (configured && !configured.isDestroyed()) return configured;
  return BrowserWindow.getAllWindows().find(
    w => !w.isDestroyed() && !w.isLabDisplayIdentify && !w.isLabDisplayPicker && !w.isLabShotOverlay && !w.isLabShotPin
  ) || null;
}

function broadcastStateChanged(extra = {}) {
  const payload = {
    timestamp: Date.now(),
    awake: getPublicAwakeState(),
    pendingRevert: getPublicPendingRevert(),
    recentColors: [...recentColors],
    ...extra
  };
  const wins = typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : [];
  for (const win of wins) {
    if (!win.isDestroyed() && !win.isLabDisplayIdentify && !win.isLabDisplayPicker && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('labdisplay:stateChanged', payload);
    }
  }
}

function resolveHelperCandidates() {
  return [
    app?.isPackaged && process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'LabDisplayHelper.exe') : null,
    path.join(__dirname, '../bin/LabDisplayHelper.exe'),
    path.join(process.cwd(), 'bin', 'LabDisplayHelper.exe')
  ].filter(Boolean);
}

async function ensureHelperExecutable() {
  if (!isSupported()) {
    throw new Error('LabDisplay native controls require Windows 10 or Windows 11.');
  }
  const existing = resolveHelperCandidates().find(p => fs.existsSync(p));
  if (existing) return existing;

  if (helperBuildPromise) return helperBuildPromise;
  const scriptPath = path.join(__dirname, '../scripts/build-labdisplay-helper.ps1');
  if (!fs.existsSync(scriptPath)) {
    throw new Error('LabDisplayHelper.exe was not found.');
  }

  helperBuildPromise = new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true, timeout: 30000 },
      (err, _stdout, stderr) => {
        if (err) {
          return reject(new Error(stderr || err.message || 'Failed to build LabDisplayHelper.exe'));
        }
        const built = resolveHelperCandidates().find(p => fs.existsSync(p));
        if (!built) return reject(new Error('LabDisplayHelper.exe could not be located after build.'));
        resolve(built);
      }
    );
  }).finally(() => {
    helperBuildPromise = null;
  });

  return helperBuildPromise;
}

async function runHelper(args = [], stdinData = null, timeoutMs = HELPER_TIMEOUT_MS) {
  const exePath = await ensureHelperExecutable();
  return new Promise((resolve, reject) => {
    const child = spawn(exePath, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (_) {}
      reject(new Error(`LabDisplayHelper timed out (${args[0] || 'inspect'}).`));
    }, timeoutMs);
    timer.unref?.();

    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });

    child.on('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const trimmed = stdout.trim();
      if (!trimmed) {
        return reject(new Error(stderr.trim() || `LabDisplayHelper exited with code ${code}.`));
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && parsed.ok === false && parsed.error) {
          return reject(new Error(parsed.error));
        }
        resolve(parsed);
      } catch (parseErr) {
        reject(new Error(`Invalid JSON from LabDisplayHelper: ${parseErr.message}`));
      }
    });

    if (stdinData !== null && stdinData !== undefined) {
      child.stdin.write(typeof stdinData === 'string' ? stdinData : JSON.stringify(stdinData), 'utf8');
    }
    child.stdin.end();
  });
}

// ── Settings, Monitor Memory, Home Layout & Zone Storage ──────────────────────

function getSettings() {
  try {
    const raw = JSON.parse(db.getSetting('labdisplay_settings') || '{}');
    return {
      confirmSavedProfiles: typeof raw.confirmSavedProfiles === 'boolean'
        ? raw.confirmSavedProfiles
        : DEFAULT_SETTINGS.confirmSavedProfiles,
      autoRestoreWindows: typeof raw.autoRestoreWindows === 'boolean'
        ? raw.autoRestoreWindows
        : DEFAULT_SETTINGS.autoRestoreWindows,
      autoSnapZonesOnSwitch: typeof raw.autoSnapZonesOnSwitch === 'boolean'
        ? raw.autoSnapZonesOnSwitch
        : DEFAULT_SETTINGS.autoSnapZonesOnSwitch,
      shiftDragZones: typeof raw.shiftDragZones === 'boolean'
        ? raw.shiftDragZones
        : DEFAULT_SETTINGS.shiftDragZones,
      alwaysOnTopHotkey: typeof raw.alwaysOnTopHotkey === 'string' ? raw.alwaysOnTopHotkey.trim() : '',
      colorPickerHotkey: typeof raw.colorPickerHotkey === 'string' ? raw.colorPickerHotkey.trim() : '',
      zoneLayoutHotkey: typeof raw.zoneLayoutHotkey === 'string' ? raw.zoneLayoutHotkey.trim() : ''
    };
  } catch (_) {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(updates = {}) {
  const next = {
    ...getSettings(),
    ...(updates || {})
  };
  next.confirmSavedProfiles = Boolean(next.confirmSavedProfiles);
  next.autoRestoreWindows = Boolean(next.autoRestoreWindows);
  next.autoSnapZonesOnSwitch = Boolean(next.autoSnapZonesOnSwitch);
  next.shiftDragZones = Boolean(next.shiftDragZones);
  next.alwaysOnTopHotkey = String(next.alwaysOnTopHotkey || '').trim();
  next.colorPickerHotkey = String(next.colorPickerHotkey || '').trim();
  next.zoneLayoutHotkey = String(next.zoneLayoutHotkey || '').trim();

  db.setSetting('labdisplay_settings', JSON.stringify(next));
  syncGlobalShortcuts();
  syncZoneWatcher().catch(() => {});
  return next;
}

function getMonitorMemory() {
  try {
    const parsed = JSON.parse(db.getSetting('labdisplay_monitor_memory') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveMonitorMemory(memory) {
  db.setSetting('labdisplay_monitor_memory', JSON.stringify(memory || {}));
}

function getHomeLayout() {
  try {
    const parsed = JSON.parse(db.getSetting('labdisplay_home_layout') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveHomeLayoutMap(home) {
  db.setSetting('labdisplay_home_layout', JSON.stringify(home || {}));
}

function getZoneLayouts() {
  try {
    const parsed = JSON.parse(db.getSetting('labdisplay_zone_layouts') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveZoneLayoutsMap(layouts) {
  db.setSetting('labdisplay_zone_layouts', JSON.stringify(layouts || {}));
}

function extractMonitorConfigFromDisplay(d) {
  return {
    key: d.key,
    monitorDevicePath: d.monitorDevicePath || '',
    friendlyName: d.friendlyName || 'Display',
    x: d.bounds?.x || 0,
    y: d.bounds?.y || 0,
    width: d.bounds?.width || d.edid?.nativeWidth || 1920,
    height: d.bounds?.height || d.edid?.nativeHeight || 1080,
    sourceWidth: d.sourceWidth || d.bounds?.width || d.edid?.nativeWidth || 1920,
    sourceHeight: d.sourceHeight || d.bounds?.height || d.edid?.nativeHeight || 1080,
    refreshHz: d.refreshRateHz || 60,
    refreshNumerator: d.refreshNumerator || 0,
    refreshDenominator: d.refreshDenominator || 0,
    rotation: d.rotation || 0,
    dpiPercent: d.dpiPercent || 100,
    isPrimary: Boolean(d.isPrimary)
  };
}

function normalizeMonitorLabel(label) {
  return String(label || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 48);
}

/**
 * Keeps stable monitor slot numbers (1, 2, 3...) across ON/OFF switches,
 * persists each monitor's high-refresh/rotation/geometry memory,
 * preserves per-monitor custom user labels,
 * and seeds the All-Monitors Home Layout when all connected monitors are active.
 */
function syncMemoryAndEnrichDisplays(rawDisplays, { updateHomeIfAllActive = false } = {}) {
  const list = Array.isArray(rawDisplays) ? rawDisplays.map(d => ({ ...d })) : [];
  if (list.length === 0) return list;

  const memory = getMonitorMemory();
  const home = getHomeLayout();
  const allActive = list.every(d => d.active);
  let memoryChanged = false;

  // Determine used slotNumbers already assigned in memory
  const usedSlots = new Set();
  for (const d of list) {
    const slot = Number(memory[d.key]?.slotNumber);
    if (Number.isInteger(slot) && slot > 0 && !usedSlots.has(slot)) {
      usedSlots.add(slot);
    }
  }

  // Assign stable slot numbers to newly discovered displays sorted left-to-right
  const unassigned = list
    .filter(d => {
      const slot = Number(memory[d.key]?.slotNumber);
      return !Number.isInteger(slot) || slot <= 0;
    })
    .sort((a, b) => {
      const ax = a.bounds?.x ?? 0;
      const bx = b.bounds?.x ?? 0;
      if (ax !== bx) return ax - bx;
      return (a.bounds?.y ?? 0) - (b.bounds?.y ?? 0);
    });

  let nextSlot = 1;
  for (const d of unassigned) {
    while (usedSlots.has(nextSlot)) nextSlot++;
    usedSlots.add(nextSlot);
    memory[d.key] = {
      ...(memory[d.key] || {}),
      ...extractMonitorConfigFromDisplay(d),
      slotNumber: nextSlot
    };
    memoryChanged = true;
  }

  // Update memory for active monitors and enrich inactive monitors with remembered specs
  for (const d of list) {
    const slot = memory[d.key]?.slotNumber || d.displayNumber || 1;
    d.windowsDisplayNumber = d.displayNumber;
    d.displayNumber = slot;
    const savedLabel = normalizeMonitorLabel(memory[d.key]?.customLabel || home[d.key]?.customLabel || '');
    d.customLabel = savedLabel;
    d.displayLabel = savedLabel || d.friendlyName || 'Display';

    if (d.active) {
      const prev = memory[d.key] || {};
      const liveCfg = extractMonitorConfigFromDisplay(d);
      memory[d.key] = {
        ...prev,
        ...liveCfg,
        slotNumber: slot,
        // Keep previous x/y/isPrimary in memory if we are in a subset mode unless all monitors are active
        x: allActive ? liveCfg.x : (prev.x !== undefined ? prev.x : liveCfg.x),
        y: allActive ? liveCfg.y : (prev.y !== undefined ? prev.y : liveCfg.y),
        isPrimary: allActive ? liveCfg.isPrimary : (prev.isPrimary !== undefined ? prev.isPrimary : liveCfg.isPrimary)
      };
      if (home[d.key] && liveCfg.refreshHz > (home[d.key].refreshHz || 0)) {
        home[d.key].refreshHz = liveCfg.refreshHz;
        home[d.key].refreshNumerator = liveCfg.refreshNumerator;
        home[d.key].refreshDenominator = liveCfg.refreshDenominator;
        saveHomeLayoutMap(home);
      }
      memoryChanged = true;
    } else {
      const remembered = home[d.key] || memory[d.key];
      if (remembered) {
        d.bounds = {
          x: remembered.x ?? d.bounds?.x ?? 0,
          y: remembered.y ?? d.bounds?.y ?? 0,
          width: remembered.width || d.bounds?.width || 1920,
          height: remembered.height || d.bounds?.height || 1080
        };
        d.sourceWidth = remembered.sourceWidth || d.sourceWidth || d.bounds.width;
        d.sourceHeight = remembered.sourceHeight || d.sourceHeight || d.bounds.height;
        d.refreshRateHz = remembered.refreshHz || d.refreshRateHz || 60;
        d.refreshNumerator = remembered.refreshNumerator || 0;
        d.refreshDenominator = remembered.refreshDenominator || 0;
        d.rotation = remembered.rotation ?? d.rotation ?? 0;
        d.dpiPercent = remembered.dpiPercent || d.dpiPercent || 100;
        d.remembered = true;
      }
    }
  }

  if (memoryChanged) {
    saveMonitorMemory(memory);
  }

  // Seed home layout automatically if empty and all monitors are active, or when explicitly updating home
  const hasHome = Object.keys(home).length >= list.length;
  if (allActive && (!hasHome || updateHomeIfAllActive)) {
    const nextHome = {};
    for (const d of list) {
      nextHome[d.key] = {
        ...extractMonitorConfigFromDisplay(d),
        slotNumber: d.displayNumber
      };
    }
    saveHomeLayoutMap(nextHome);
  }

  // Always keep consistent slot order (1, 2, 3...) across UI cards & quick-combo labels
  list.sort((a, b) => (a.displayNumber || 99) - (b.displayNumber || 99));
  return list;
}

function getProfiles() {
  try {
    const parsed = JSON.parse(db.getSetting('labdisplay_profiles') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function persistProfiles(profiles) {
  db.setSetting('labdisplay_profiles', JSON.stringify(profiles));
  syncGlobalShortcuts();
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
}

function canonicalComboId(keys) {
  return (Array.isArray(keys) ? keys : [])
    .map(k => String(k || '').trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('|');
}

function getFavoriteCombos() {
  try {
    const parsed = JSON.parse(db.getSetting('labdisplay_favorite_combos') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function persistFavoriteCombos(favorites) {
  db.setSetting('labdisplay_favorite_combos', JSON.stringify(favorites || []));
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
}

function formatFavoriteComboLabel(fav) {
  const keys = Array.isArray(fav?.keys) ? fav.keys : [];
  if (keys.length === 0) return String(fav?.label || 'Display Combo');

  const memory = getMonitorMemory();
  const home = getHomeLayout();
  const resolved = keys.map(k => {
    const mem = memory[k] || {};
    const hm = home[k] || {};
    return {
      key: k,
      slot: mem.slotNumber || hm.slotNumber || null,
      label: normalizeMonitorLabel(mem.customLabel || hm.customLabel || '') || mem.friendlyName || hm.friendlyName || ''
    };
  });

  if (resolved.every(r => r.slot || r.label)) {
    resolved.sort((a, b) => (a.slot || 99) - (b.slot || 99));
    const totalKnown = Math.max(Object.keys(memory).length, resolved.length);
    if (resolved.length === 1) {
      const item = resolved[0];
      return item.label ? `#${item.slot || '?'} ${item.label} Only` : `Display ${item.slot || '?'} Only`;
    }
    if (resolved.length === totalKnown && totalKnown >= 2 && resolved.every(r => r.slot)) {
      return `All ${totalKnown} (${resolved.map(r => r.slot).join(' + ')})`;
    }
    return resolved.map(r => (r.slot && r.label ? `${r.slot}·${r.label}` : (r.label || `Display ${r.slot}`))).join(' + ');
  }

  return String(fav?.label || `Displays (${keys.length})`);
}

async function toggleFavoriteCombo({ keys = [], label = '' } = {}) {
  const cleanKeys = (Array.isArray(keys) ? keys : []).map(k => String(k || '').trim()).filter(Boolean);
  if (cleanKeys.length === 0) {
    throw new Error('Select at least one monitor combination to favorite.');
  }
  const id = canonicalComboId(cleanKeys);
  const favorites = getFavoriteCombos();
  const idx = favorites.findIndex(f => canonicalComboId(f.keys) === id);
  let starred = false;
  if (idx >= 0) {
    favorites.splice(idx, 1);
  } else {
    favorites.push({
      id,
      keys: cleanKeys,
      label: String(label || '').trim() || `Combo (${cleanKeys.length})`
    });
    starred = true;
  }
  persistFavoriteCombos(favorites);
  broadcastStateChanged({ favoritesChanged: true });
  return { ok: true, starred, favoriteCombos: favorites };
}

async function toggleFavoriteProfile({ id } = {}) {
  const targetId = String(id || '').trim();
  if (!targetId) throw new Error('Profile id is required.');
  const profiles = getProfiles();
  const target = profiles.find(p => p.id === targetId);
  if (!target) throw new Error('Profile not found.');
  target.favorite = !Boolean(target.favorite);
  persistProfiles(profiles);
  broadcastStateChanged({ favoritesChanged: true });
  return { ok: true, favorite: target.favorite, profiles };
}

function isLabDisplayInstalled() {
  try {
    const installed = JSON.parse(db.getSetting('installed_apps') || '[]');
    return Array.isArray(installed) && installed.includes('labdisplay');
  } catch (_) {
    return false;
  }
}

// ── Awake (Electron powerSaveBlocker — 0% CPU) ────────────────────────────────

function getPublicAwakeState() {
  return {
    mode: awakeState.mode,
    startedAt: awakeState.startedAt,
    expiresAt: awakeState.expiresAt
  };
}

function setAwake({ mode = 'off', durationMinutes = 0 } = {}) {
  if (awakeState.timer) {
    clearTimeout(awakeState.timer);
    awakeState.timer = null;
  }
  if (awakeState.blockerId !== null && powerSaveBlocker.isStarted(awakeState.blockerId)) {
    try { powerSaveBlocker.stop(awakeState.blockerId); } catch (_) {}
  }
  awakeState = { mode: 'off', blockerId: null, startedAt: null, expiresAt: null, timer: null };

  const normalized = ['display', 'system'].includes(mode) ? mode : 'off';
  if (normalized !== 'off') {
    const blockerType = normalized === 'display' ? 'prevent-display-sleep' : 'prevent-app-suspension';
    const id = powerSaveBlocker.start(blockerType);
    const mins = Math.max(0, Number(durationMinutes) || 0);
    const now = Date.now();
    const expiresAt = mins > 0 ? now + mins * 60 * 1000 : null;
    let timer = null;
    if (mins > 0) {
      timer = setTimeout(() => {
        setAwake({ mode: 'off' });
      }, mins * 60 * 1000);
      timer.unref?.();
    }
    awakeState = {
      mode: normalized,
      blockerId: id,
      startedAt: now,
      expiresAt,
      timer
    };
  }

  broadcastStateChanged();
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  return getPublicAwakeState();
}

// ── Auto-Revert Safety Guard ──────────────────────────────────────────────────

function getPublicPendingRevert() {
  if (!pendingRevert) return null;
  return {
    expiresAt: pendingRevert.expiresAt,
    remainingMs: Math.max(0, pendingRevert.expiresAt - Date.now())
  };
}

function clearPendingRevert() {
  if (pendingRevert?.timer) {
    clearTimeout(pendingRevert.timer);
  }
  pendingRevert = null;
}

async function confirmTopology() {
  const shouldUpdateHome = Boolean(pendingRevert?.shouldUpdateHome);
  clearPendingRevert();
  const res = await runHelper(['inspect']);
  res.displays = syncMemoryAndEnrichDisplays(res.displays, { updateHomeIfAllActive: shouldUpdateHome });
  cachedInspect = res;
  const state = buildPublicState(cachedInspect);
  broadcastStateChanged({ confirmed: true });
  syncZoneWatcher({ inspectResult: cachedInspect }).catch(() => {});
  return state;
}

async function revertTopology() {
  if (!pendingRevert?.previousSnapshot) {
    clearPendingRevert();
    return getState({ refresh: true });
  }
  const snapshot = pendingRevert.previousSnapshot;
  clearPendingRevert();

  if (isSupported()) {
    const res = await runHelper(['restore-snapshot'], snapshot);
    res.displays = syncMemoryAndEnrichDisplays(res.displays, { updateHomeIfAllActive: false });
    cachedInspect = res;
  }
  const state = buildPublicState(cachedInspect);
  broadcastStateChanged({ reverted: true });
  syncZoneWatcher({ inspectResult: cachedInspect }).catch(() => {});
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  return state;
}

// ── Core Inspect & Topology Application ───────────────────────────────────────

function buildPublicState(inspectResult) {
  const safeInspect = inspectResult || {
    ok: true,
    displays: [],
    virtualDesktop: { x: 0, y: 0, width: 0, height: 0, activeCount: 0, totalAvailableCount: 0 }
  };
  return {
    supported: isSupported(),
    displays: Array.isArray(safeInspect.displays) ? safeInspect.displays : [],
    virtualDesktop: safeInspect.virtualDesktop || { x: 0, y: 0, width: 0, height: 0, activeCount: 0, totalAvailableCount: 0 },
    profiles: getProfiles(),
    favoriteCombos: getFavoriteCombos(),
    settings: getSettings(),
    homeLayout: getHomeLayout(),
    zoneLayouts: getZoneLayouts(),
    zoneTemplates: ZONE_TEMPLATES,
    awake: getPublicAwakeState(),
    pendingRevert: getPublicPendingRevert(),
    recentColors: [...recentColors],
    gammaStates: { ...gammaStates },
    hasWindowSnapshot: Array.isArray(lastWindowSnapshot) && lastWindowSnapshot.length > 0
  };
}

async function getState({ refresh = true } = {}) {
  if (!isSupported()) {
    return buildPublicState(null);
  }
  if (refresh || !cachedInspect) {
    const res = await runHelper(['inspect']);
    res.displays = syncMemoryAndEnrichDisplays(res.displays, { updateHomeIfAllActive: false });
    cachedInspect = res;
    syncZoneWatcher({ inspectResult: cachedInspect }).catch(err => {
      console.warn('LabDisplay: zone-watcher sync failed:', err.message);
    });
  }
  return buildPublicState(cachedInspect);
}

async function applyTopology({ monitors, requireConfirm = true, windowsToRestore = null, updateHomeIfAllActive = false, shouldUpdateHome = false } = {}) {
  if (!isSupported()) {
    throw new Error('Display topology control is only supported on Windows.');
  }
  if (!Array.isArray(monitors) || monitors.length === 0) {
    throw new Error('Monitor configuration list is required.');
  }
  const enabledList = monitors.filter(m => m && m.enabled);
  if (enabledList.length === 0) {
    throw new Error('At least one monitor must remain enabled.');
  }

  const beforeInspect = await runHelper(['inspect']);
  const previousSnapshot = beforeInspect?.rawTopologySnapshot || null;

  clearPendingRevert();
  const applied = await runHelper(['apply-topology'], { monitors: monitors });
  applied.displays = syncMemoryAndEnrichDisplays(applied.displays, { updateHomeIfAllActive });
  cachedInspect = applied;

  if (requireConfirm && previousSnapshot) {
    const expiresAt = Date.now() + AUTO_REVERT_MS;
    const timer = setTimeout(() => {
      revertTopology().catch(err => {
        console.warn('LabDisplay: Auto-revert failed:', err.message);
      });
    }, AUTO_REVERT_MS);
    timer.unref?.();
    pendingRevert = { previousSnapshot, expiresAt, timer, shouldUpdateHome: Boolean(shouldUpdateHome) };
  }

  const settings = getSettings();
  if (Array.isArray(windowsToRestore) && windowsToRestore.length > 0) {
    setTimeout(() => {
      runHelper(['restore-windows'], windowsToRestore).catch(err => {
        console.warn('LabDisplay: Window restore failed:', err.message);
      });
    }, 650);
  } else if (settings.autoSnapZonesOnSwitch) {
    setTimeout(() => {
      snapZones().catch(err => {
        console.warn('LabDisplay: Auto-snap zones failed:', err.message);
      });
    }, 700);
  }

  const state = buildPublicState(cachedInspect);
  broadcastStateChanged({ topologyChanged: true });
  syncZoneWatcher({ inspectResult: cachedInspect }).catch(() => {});
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  return state;
}

/**
 * Collapses horizontal gaps when a middle monitor is disabled so remaining monitors
 * stay strictly edge-to-edge in their exact left-to-right physical order,
 * while restoring exact Home Layout positions, 240Hz refresh rates, and 90° rotations when re-enabled.
 */
function buildOrderedComboPayload(allDisplays, keySet, home, memory) {
  const selectedRaw = allDisplays
    .filter(d => keySet.has(String(d.key || '').toLowerCase()))
    .map(d => {
      const saved = home[d.key] || memory[d.key] || {};
      const width = saved.width || d.bounds?.width || d.edid?.nativeWidth || 1920;
      const height = saved.height || d.bounds?.height || d.edid?.nativeHeight || 1080;
      const rotation = saved.rotation !== undefined ? saved.rotation : (d.rotation || 0);
      const isPortrait = rotation === 90 || rotation === 270;
      const sourceWidth = saved.sourceWidth || d.sourceWidth || (isPortrait ? height : width);
      const sourceHeight = saved.sourceHeight || d.sourceHeight || (isPortrait ? width : height);
      // Prefer live refresh rate when active & higher (or saved when monitor was off) so 240Hz is never downgraded
      const liveHz = d.active ? (d.refreshRateHz || 0) : 0;
      const savedHz = saved.refreshHz || 0;
      const useLiveTiming = liveHz > savedHz;
      const refreshHz = useLiveTiming ? liveHz : (savedHz || liveHz || 60);
      const refreshNumerator = useLiveTiming ? (d.refreshNumerator || 0) : (saved.refreshNumerator || (d.active ? d.refreshNumerator : 0) || 0);
      const refreshDenominator = useLiveTiming ? (d.refreshDenominator || 0) : (saved.refreshDenominator || (d.active ? d.refreshDenominator : 0) || 0);

      return {
        key: d.key,
        x: saved.x !== undefined ? saved.x : (d.bounds?.x || 0),
        y: saved.y !== undefined ? saved.y : (d.bounds?.y || 0),
        width,
        height,
        sourceWidth,
        sourceHeight,
        refreshHz,
        refreshNumerator,
        refreshDenominator,
        rotation,
        dpiPercent: saved.dpiPercent || d.dpiPercent || 100,
        wasHomePrimary: Boolean(saved.isPrimary || (d.active && d.isPrimary))
      };
    });

  // Sort strictly left-to-right by remembered X (then Y) so mouse movement order never scrambles!
  selectedRaw.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  // If this is NOT the full set, collapse any horizontal gap caused by omitting a middle monitor
  const isFullSet = selectedRaw.length === allDisplays.length;
  if (!isFullSet && selectedRaw.length > 1) {
    let shiftX = 0;
    let prevRight = selectedRaw[0].x + selectedRaw[0].width;
    for (let i = 1; i < selectedRaw.length; i++) {
      const cur = selectedRaw[i];
      const curShiftedX = cur.x - shiftX;
      if (curShiftedX > prevRight) {
        shiftX += (curShiftedX - prevRight);
      } else if (curShiftedX < prevRight && (cur.x + cur.width - shiftX) > selectedRaw[i - 1].x) {
        // Prevent accidental overlap when adjacent sizes differ
        shiftX -= (prevRight - curShiftedX);
      }
      cur.x -= shiftX;
      prevRight = cur.x + cur.width;
    }
  }

  const primaryItem = selectedRaw.find(m => m.wasHomePrimary) || selectedRaw[0];
  const enabledByKey = new Map(selectedRaw.map(m => [m.key.toLowerCase(), m]));

  return allDisplays.map(d => {
    const item = enabledByKey.get(String(d.key || '').toLowerCase());
    if (!item) return { key: d.key, enabled: false };
    return {
      key: item.key,
      enabled: true,
      isPrimary: item.key === primaryItem.key,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      sourceWidth: item.sourceWidth,
      sourceHeight: item.sourceHeight,
      refreshHz: item.refreshHz,
      refreshNumerator: item.refreshNumerator,
      refreshDenominator: item.refreshDenominator,
      rotation: item.rotation,
      dpiPercent: item.dpiPercent
    };
  });
}

async function applyCombo({ keys, requireConfirm = true } = {}) {
  const keySet = new Set((Array.isArray(keys) ? keys : []).map(k => String(k || '').toLowerCase()));
  if (keySet.size === 0) {
    throw new Error('Select at least one monitor to keep active.');
  }

  const current = await runHelper(['inspect']);
  current.displays = syncMemoryAndEnrichDisplays(current.displays, { updateHomeIfAllActive: false });
  const allDisplays = current.displays;
  if (allDisplays.length === 0) {
    throw new Error('No displays detected.');
  }

  const home = getHomeLayout();
  const memory = getMonitorMemory();
  const payload = buildOrderedComboPayload(allDisplays, keySet, home, memory);
  if (!payload.some(p => p.enabled)) {
    throw new Error('None of the selected monitors are currently connected.');
  }

  return applyTopology({ monitors: payload, requireConfirm, updateHomeIfAllActive: false });
}

// ── Home Layout & Re-Numbering ────────────────────────────────────────────────

async function saveHomeLayout({ monitors = null } = {}) {
  const current = await runHelper(['inspect']);
  const displays = syncMemoryAndEnrichDisplays(current.displays, { updateHomeIfAllActive: false });
  const memory = getMonitorMemory();
  const prevHome = getHomeLayout();
  const nextHome = { ...prevHome };

  if (Array.isArray(monitors) && monitors.length > 0) {
    for (const m of monitors) {
      if (!m?.key || !m.enabled) continue;
      nextHome[m.key] = {
        ...(nextHome[m.key] || {}),
        key: m.key,
        friendlyName: m.friendlyName || nextHome[m.key]?.friendlyName || 'Display',
        slotNumber: m.displayNumber || memory[m.key]?.slotNumber || 1,
        x: m.x ?? 0,
        y: m.y ?? 0,
        width: m.width || 1920,
        height: m.height || 1080,
        sourceWidth: m.sourceWidth || m.width || 1920,
        sourceHeight: m.sourceHeight || m.height || 1080,
        refreshHz: m.refreshHz || 60,
        refreshNumerator: m.refreshNumerator || 0,
        refreshDenominator: m.refreshDenominator || 0,
        rotation: m.rotation || 0,
        dpiPercent: m.dpiPercent || 100,
        isPrimary: Boolean(m.isPrimary)
      };
    }
  } else {
    for (const d of displays) {
      if (d.active) {
        nextHome[d.key] = {
          ...extractMonitorConfigFromDisplay(d),
          slotNumber: d.displayNumber
        };
      }
    }
  }

  saveHomeLayoutMap(nextHome);
  const state = await getState({ refresh: false });
  broadcastStateChanged();
  return state;
}

async function restoreHomeLayout() {
  const current = await runHelper(['inspect']);
  const displays = syncMemoryAndEnrichDisplays(current.displays, { updateHomeIfAllActive: false });
  const home = getHomeLayout();
  const memory = getMonitorMemory();
  const allKeys = new Set(displays.map(d => String(d.key || '').toLowerCase()));
  const payload = buildOrderedComboPayload(displays, allKeys, home, memory);
  return applyTopology({ monitors: payload, requireConfirm: true, updateHomeIfAllActive: false });
}

async function renumberMonitorsLeftToRight() {
  const current = await runHelper(['inspect']);
  const raw = Array.isArray(current.displays) ? current.displays : [];
  const home = getHomeLayout();
  const memory = getMonitorMemory();

  const sorted = [...raw].sort((a, b) => {
    const ax = home[a.key]?.x ?? memory[a.key]?.x ?? a.bounds?.x ?? 0;
    const bx = home[b.key]?.x ?? memory[b.key]?.x ?? b.bounds?.x ?? 0;
    if (ax !== bx) return ax - bx;
    const ay = home[a.key]?.y ?? memory[a.key]?.y ?? a.bounds?.y ?? 0;
    const by = home[b.key]?.y ?? memory[b.key]?.y ?? b.bounds?.y ?? 0;
    return ay - by;
  });

  sorted.forEach((d, idx) => {
    const slot = idx + 1;
    memory[d.key] = {
      ...(memory[d.key] || extractMonitorConfigFromDisplay(d)),
      slotNumber: slot
    };
    if (home[d.key]) {
      home[d.key].slotNumber = slot;
    }
  });

  saveMonitorMemory(memory);
  saveHomeLayoutMap(home);
  const state = await getState({ refresh: true });
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  return state;
}

async function setMonitorLabel({ key, label = '' } = {}) {
  const monitorKey = String(key || '').trim();
  if (!monitorKey) {
    throw new Error('Monitor key is required.');
  }

  const cleanLabel = normalizeMonitorLabel(label);
  const memory = getMonitorMemory();
  const prev = memory[monitorKey] || {};
  if (cleanLabel) {
    memory[monitorKey] = { ...prev, key: monitorKey, customLabel: cleanLabel };
  } else {
    const nextEntry = { ...prev };
    delete nextEntry.customLabel;
    memory[monitorKey] = nextEntry;
  }
  saveMonitorMemory(memory);

  if (cachedInspect && Array.isArray(cachedInspect.displays)) {
    cachedInspect.displays = syncMemoryAndEnrichDisplays(cachedInspect.displays, { updateHomeIfAllActive: false });
    const state = buildPublicState(cachedInspect);
    broadcastStateChanged({ labelChanged: true });
    if (typeof trayUpdater === 'function') {
      try { trayUpdater(); } catch (_) {}
    }
    syncZoneWatcher({ inspectResult: cachedInspect }).catch(err => {
      console.warn('LabDisplay: zone-watcher sync failed:', err.message);
    });
    return state;
  }

  const state = await getState({ refresh: true });
  broadcastStateChanged({ labelChanged: true });
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  syncZoneWatcher({ inspectResult: cachedInspect }).catch(err => {
    console.warn('LabDisplay: zone-watcher sync failed:', err.message);
  });
  return state;
}

// ── Profiles ──────────────────────────────────────────────────────────────────

async function saveProfile({ id, name, hotkey = '', restoreWindows = false, captureWindows = true, monitors = null } = {}) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName) throw new Error('Profile name is required.');
  if (trimmedName.length > 60) throw new Error('Profile name must be 60 characters or fewer.');

  let monitorConfigs = Array.isArray(monitors) ? monitors : null;
  if (!monitorConfigs) {
    const current = await runHelper(['inspect']);
    const enriched = syncMemoryAndEnrichDisplays(current.displays, { updateHomeIfAllActive: false });
    monitorConfigs = enriched.map(d => ({
      ...extractMonitorConfigFromDisplay(d),
      displayNumber: d.displayNumber,
      enabled: Boolean(d.active)
    }));
  }

  let windowsSnapshot = null;
  if (restoreWindows && captureWindows && isSupported()) {
    try {
      const snapRes = await runHelper(['snapshot-windows']);
      windowsSnapshot = snapRes?.windows || null;
    } catch (_) {}
  }

  const profiles = getProfiles();
  const normalizedHotkey = String(hotkey || '').trim();
  const now = new Date().toISOString();
  const existingIdx = id ? profiles.findIndex(p => p.id === id) : -1;

  if (existingIdx >= 0) {
    const prev = profiles[existingIdx];
    profiles[existingIdx] = {
      ...prev,
      name: trimmedName,
      hotkey: normalizedHotkey,
      restoreWindows: Boolean(restoreWindows),
      favorite: Boolean(prev.favorite),
      monitors: monitorConfigs,
      windowsSnapshot: windowsSnapshot !== null ? windowsSnapshot : (restoreWindows ? prev.windowsSnapshot : null),
      updatedAt: now
    };
  } else {
    profiles.push({
      id: `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      hotkey: normalizedHotkey,
      restoreWindows: Boolean(restoreWindows),
      favorite: false,
      monitors: monitorConfigs,
      windowsSnapshot,
      createdAt: now,
      updatedAt: now
    });
  }

  persistProfiles(profiles);
  const state = await getState({ refresh: false });
  broadcastStateChanged();
  return state;
}

async function deleteProfile({ id } = {}) {
  const profiles = getProfiles().filter(p => p.id !== id);
  persistProfiles(profiles);
  const state = await getState({ refresh: false });
  broadcastStateChanged();
  return state;
}

async function applyProfile({ id } = {}) {
  const profiles = getProfiles();
  const profile = profiles.find(p => p.id === id);
  if (!profile) throw new Error('Display profile not found.');

  const settings = getSettings();
  const windowsToRestore = (settings.autoRestoreWindows && profile.restoreWindows && Array.isArray(profile.windowsSnapshot))
    ? profile.windowsSnapshot
    : null;

  return applyTopology({
    monitors: profile.monitors,
    requireConfirm: Boolean(settings.confirmSavedProfiles),
    windowsToRestore,
    updateHomeIfAllActive: false
  });
}

// ── PowerToys FancyZones-Style Monitor Zone Layouts ───────────────────────────

function computeZonePixelRects(workArea, templateId, gapPx = 8) {
  const template = ZONE_TEMPLATES.find(t => t.id === templateId);
  if (!template || !Array.isArray(template.rects) || template.rects.length === 0) return [];

  const gap = Math.max(0, Math.min(32, Number(gapPx) || 0));
  const waX = Number(workArea?.x) || 0;
  const waY = Number(workArea?.y) || 0;
  const waW = Math.max(320, Number(workArea?.width) || 1920);
  const waH = Math.max(240, Number(workArea?.height) || 1080);

  return template.rects.map((r, idx) => {
    const rawX = waX + Math.round(r.x * waW);
    const rawY = waY + Math.round(r.y * waH);
    const rawW = Math.round(r.w * waW);
    const rawH = Math.round(r.h * waH);
    const halfGap = Math.floor(gap / 2);
    const leftPad = r.x === 0 ? gap : halfGap;
    const rightPad = (r.x + r.w >= 0.99) ? gap : halfGap;
    const topPad = r.y === 0 ? gap : halfGap;
    const bottomPad = (r.y + r.h >= 0.99) ? gap : halfGap;

    return {
      zoneIndex: idx,
      x: rawX + leftPad,
      y: rawY + topPad,
      width: Math.max(160, rawW - leftPad - rightPad),
      height: Math.max(120, rawH - topPad - bottomPad)
    };
  });
}

async function saveZoneLayout({ monitorKey, templateId, gapPx = 8, assignments = [] } = {}) {
  if (!monitorKey) throw new Error('Monitor key is required.');
  const layouts = getZoneLayouts();
  layouts[monitorKey] = {
    templateId: ZONE_TEMPLATES.some(t => t.id === templateId) ? templateId : 'none',
    gapPx: Math.max(0, Math.min(32, Number(gapPx) || 0)),
    assignments: Array.isArray(assignments) ? assignments : [],
    updatedAt: new Date().toISOString()
  };
  saveZoneLayoutsMap(layouts);
  const state = await getState({ refresh: false });
  broadcastStateChanged();
  syncZoneWatcher({ inspectResult: cachedInspect }).catch(() => {});
  return state;
}

async function getWindowsList() {
  if (!isSupported()) return { ok: true, windows: [] };
  return runHelper(['snapshot-windows']);
}

async function snapZones({ monitorKey = null, autoTileUnassigned = false } = {}) {
  if (!isSupported()) throw new Error('Zone layouts require Windows.');
  const inspect = await runHelper(['inspect']);
  const displays = syncMemoryAndEnrichDisplays(inspect.displays, { updateHomeIfAllActive: false });
  const winRes = await runHelper(['snapshot-windows']);
  const openWindows = Array.isArray(winRes?.windows) ? winRes.windows : [];
  const layouts = getZoneLayouts();

  const targetDisplays = monitorKey
    ? displays.filter(d => d.active && d.key === monitorKey)
    : displays.filter(d => d.active);

  const snapRequests = [];
  const usedHwnds = new Set();

  for (const disp of targetDisplays) {
    const cfg = layouts[disp.key];
    if (!cfg || !cfg.templateId || cfg.templateId === 'none') continue;
    const zoneRects = computeZonePixelRects(disp.workArea || disp.bounds, cfg.templateId, cfg.gapPx ?? 8);
    if (zoneRects.length === 0) continue;

    const assignments = Array.isArray(cfg.assignments) ? cfg.assignments : [];
    for (const assign of assignments) {
      const zRect = zoneRects[assign.zoneIndex];
      if (!zRect) continue;
      const procLower = String(assign.processName || '').toLowerCase();
      const titleLower = String(assign.title || '').toLowerCase();
      if (!procLower) continue;

      const match = openWindows.find(w =>
        !usedHwnds.has(w.hwnd) &&
        String(w.processName || '').toLowerCase() === procLower &&
        (!titleLower || String(w.title || '').toLowerCase().includes(titleLower))
      );
      if (match) {
        usedHwnds.add(match.hwnd);
        snapRequests.push({
          hwnd: match.hwnd,
          processName: match.processName,
          title: match.title,
          ...zRect
        });
      }
    }

    if (autoTileUnassigned) {
      const b = disp.bounds;
      const monWindows = openWindows.filter(w => {
        if (usedHwnds.has(w.hwnd) || w.showCmd === 2) return false;
        const cx = (w.x || 0) + (w.width || 0) / 2;
        const cy = (w.y || 0) + (w.height || 0) / 2;
        return cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height;
      });
      const freeZones = zoneRects.filter(zr =>
        !snapRequests.some(sr => sr.x === zr.x && sr.y === zr.y && sr.width === zr.width)
      );
      monWindows.slice(0, freeZones.length).forEach((w, idx) => {
        usedHwnds.add(w.hwnd);
        snapRequests.push({
          hwnd: w.hwnd,
          processName: w.processName,
          title: w.title,
          ...freeZones[idx]
        });
      });
    }
  }

  if (snapRequests.length === 0) {
    return { ok: true, snappedCount: 0 };
  }
  return runHelper(['snap-windows'], snapRequests);
}

// ── Hardware Brightness, Contrast, Input, Gamma ───────────────────────────────

// Coalescing queue for rapid DDC/CI / gamma slider updates (prevents process storms)
const coalescedSliderJobs = new Map();

function runCoalescedSlider(jobKey, fn) {
  let entry = coalescedSliderJobs.get(jobKey);
  if (!entry) {
    entry = { running: false, pendingFn: null, waiters: [] };
    coalescedSliderJobs.set(jobKey, entry);
  }
  entry.pendingFn = fn;

  return new Promise((resolve, reject) => {
    entry.waiters.push({ resolve, reject });
    if (entry.running) return;

    const drain = async () => {
      entry.running = true;
      let lastRes = null;
      let lastErr = null;
      try {
        while (entry.pendingFn) {
          const nextFn = entry.pendingFn;
          entry.pendingFn = null;
          try {
            lastRes = await nextFn();
            lastErr = null;
          } catch (err) {
            lastErr = err;
          }
        }
      } finally {
        entry.running = false;
        const waiters = entry.waiters.splice(0);
        coalescedSliderJobs.delete(jobKey);
        for (const w of waiters) {
          if (lastErr) w.reject(lastErr);
          else w.resolve(lastRes);
        }
      }
    };
    drain();
  });
}

async function setBrightness({ key, value } = {}) {
  const targetVal = Math.round(Number(value) || 0);
  return runCoalescedSlider(`brightness:${key}`, async () => {
    const res = await runHelper(['set-brightness', '--key', String(key || ''), '--value', String(targetVal)]);
    cachedInspect = null;
    return res;
  });
}

async function setContrast({ key, value } = {}) {
  const targetVal = Math.round(Number(value) || 0);
  return runCoalescedSlider(`contrast:${key}`, async () => {
    const res = await runHelper(['set-contrast', '--key', String(key || ''), '--value', String(targetVal)]);
    cachedInspect = null;
    return res;
  });
}

async function setInputSource({ key, vcp } = {}) {
  const res = await runHelper(['set-input', '--key', String(key || ''), '--vcp', String(Math.round(Number(vcp) || 15))]);
  cachedInspect = null;
  return res;
}

async function setGamma({ gdiDeviceName, brightness = 1, warmth = 0, gamma = 1, reset = false } = {}) {
  if (!gdiDeviceName) throw new Error('Display GDI device name is required.');
  return runCoalescedSlider(`gamma:${gdiDeviceName}`, async () => {
    const args = ['set-gamma', '--gdi', String(gdiDeviceName)];
    if (reset) {
      args.push('--reset');
      delete gammaStates[gdiDeviceName];
    } else {
      args.push('--brightness', String(brightness), '--warmth', String(warmth), '--gamma', String(gamma));
      gammaStates[gdiDeviceName] = { brightness, warmth, gamma };
    }
    const res = await runHelper(args);
    broadcastStateChanged({ gammaStates: { ...gammaStates } });
    return res;
  });
}

// ── Windows & Always-On-Top ───────────────────────────────────────────────────

async function gatherWindows() {
  return runHelper(['gather-windows']);
}

async function snapshotWindows() {
  const res = await runHelper(['snapshot-windows']);
  lastWindowSnapshot = res?.windows || [];
  broadcastStateChanged({ hasWindowSnapshot: lastWindowSnapshot.length > 0 });
  return res;
}

async function restoreWindows() {
  if (!Array.isArray(lastWindowSnapshot) || lastWindowSnapshot.length === 0) {
    throw new Error('No window position snapshot captured yet.');
  }
  return runHelper(['restore-windows'], lastWindowSnapshot);
}

async function toggleTopmost() {
  return runHelper(['toggle-topmost']);
}

// ── Identify Monitors Overlay (Auto-Destroying, 0 Idle Overhead) ──────────────

function closeIdentifyOverlays() {
  for (const win of identifyWindows) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) {}
  }
  identifyWindows = [];
}

async function identifyMonitors() {
  closeIdentifyOverlays();
  const displays = screen.getAllDisplays();
  const inspected = isSupported() ? await runHelper(['inspect']).catch(() => null) : null;
  const infoDisplays = inspected?.displays
    ? syncMemoryAndEnrichDisplays(inspected.displays, { updateHomeIfAllActive: false }).filter(d => d.active)
    : [];

  displays.forEach((disp, index) => {
    const matched = infoDisplays.find(d =>
      d.bounds &&
      Math.abs(d.bounds.x - disp.bounds.x * (disp.scaleFactor || 1)) <= 8 &&
      Math.abs(d.bounds.y - disp.bounds.y * (disp.scaleFactor || 1)) <= 8
    ) || infoDisplays[index];

    const num = matched?.displayNumber || (index + 1);
    const label = matched?.customLabel || matched?.friendlyName || `Display ${num}`;
    const hwHint = (matched?.customLabel && matched?.friendlyName && matched.customLabel !== matched.friendlyName)
      ? `${matched.friendlyName} · `
      : '';
    const resLabel = matched?.bounds ? `${hwHint}${matched.bounds.width}×${matched.bounds.height} @ ${Math.round(matched.refreshRateHz || 60)}Hz` : `${disp.size.width}×${disp.size.height}`;

    const badgeWin = new BrowserWindow({
      x: Math.round(disp.bounds.x + disp.bounds.width / 2 - 115),
      y: Math.round(disp.bounds.y + disp.bounds.height / 2 - 64),
      width: 230,
      height: 128,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    badgeWin.isLabDisplayIdentify = true;
    badgeWin.setIgnoreMouseEvents(true);
    badgeWin.setAlwaysOnTop(true, 'screen-saver');

    const safeLabel = String(label).replace(/[<>&"']/g, '');
    const safeRes = String(resLabel).replace(/[<>&"']/g, '');
    const html = `<!doctype html><html><body style="margin:0;background:transparent;display:flex;align-items:center;justify-content:center;height:100vh;font-family:Segoe UI,Inter,sans-serif;overflow:hidden;">
      <div style="width:214px;height:112px;border-radius:16px;background:rgba(12,22,20,0.92);border:2px solid #408A71;box-shadow:0 12px 32px rgba(0,0,0,0.55);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fafafa;text-align:center;">
        <div style="font-size:44px;font-weight:900;line-height:1;color:#B0E4CC;">${num}</div>
        <div style="font-size:12px;font-weight:700;margin-top:4px;max-width:190px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeLabel}</div>
        <div style="font-size:10.5px;color:#86efac;opacity:0.85;margin-top:2px;">${safeRes}</div>
      </div>
    </body></html>`;

    badgeWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
    identifyWindows.push(badgeWin);
  });

  const closeTimer = setTimeout(closeIdentifyOverlays, IDENTIFY_DURATION_MS);
  closeTimer.unref?.();
  return { ok: true, count: identifyWindows.length };
}

// ── Pixel Color Picker Overlay (On-Demand Only) ───────────────────────────────

function closeColorPickerOverlays() {
  for (const win of colorPickerWindows) {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (_) {}
  }
  colorPickerWindows = [];
}

function getVirtualDesktopBounds(displays) {
  const left = Math.min(...displays.map(d => d.bounds.x));
  const top = Math.min(...displays.map(d => d.bounds.y));
  const right = Math.max(...displays.map(d => d.bounds.x + d.bounds.width));
  const bottom = Math.max(...displays.map(d => d.bounds.y + d.bounds.height));
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top)
  };
}

function findSourceForDisplay(display, sources, primaryDisplay) {
  const idStr = String(display.id);
  let match = sources.find(s => s.display_id && String(s.display_id) === idStr);
  if (match) return match;
  match = sources.find(s => s.id && String(s.id).includes(idStr));
  if (match) return match;
  if (primaryDisplay && display.id === primaryDisplay.id) {
    match = sources.find(s => s.name && (s.name.includes('1') || s.name.toLowerCase().includes('primary')));
    if (match) return match;
  }
  return sources[0] || null;
}

async function startColorPicker() {
  closeColorPickerOverlays();
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();
  const virtualBounds = getVirtualDesktopBounds(displays);
  const maxScale = Math.max(1, ...displays.map(d => d.scaleFactor || 1));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.ceil(virtualBounds.width * maxScale),
      height: Math.ceil(virtualBounds.height * maxScale)
    },
    fetchWindowIcons: false
  });

  const isDev = (process.env.NODE_ENV === 'development' || !app.isPackaged) && process.env.LABSUITE_LOAD_DIST !== '1';
  const devBaseUrl = process.env.VITE_DEV_SERVER_URL || `http://127.0.0.1:${process.env.VITE_PORT || 5173}`;

  for (const display of displays) {
    const source = findSourceForDisplay(display, sources, primaryDisplay);
    const dataUrl = source && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : null;

    const pickerWin = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      enableLargerThanScreen: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    pickerWin.isLabDisplayPicker = true;
    pickerWin.pickerScreenData = {
      dataUrl,
      displayId: String(display.id),
      width: display.bounds.width,
      height: display.bounds.height,
      scaleFactor: display.scaleFactor || 1
    };
    pickerWin.setAlwaysOnTop(true, 'screen-saver');
    pickerWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    if (isDev) {
      pickerWin.loadURL(`${devBaseUrl}?app=labdisplay-picker`).catch(() => {});
    } else {
      pickerWin.loadFile(path.join(__dirname, '../dist/index.html'), { query: { app: 'labdisplay-picker' } }).catch(() => {});
    }

    colorPickerWindows.push(pickerWin);
  }

  return { ok: true };
}

function getColorPickerScreen(webContents) {
  const win = BrowserWindow.fromWebContents(webContents);
  return win?.pickerScreenData || null;
}

function completeColorPicker({ hex, r, g, b, hsl } = {}) {
  closeColorPickerOverlays();
  if (hex) {
    clipboard.writeText(String(hex));
    const entry = {
      hex: String(hex),
      r: Number(r) || 0,
      g: Number(g) || 0,
      b: Number(b) || 0,
      hsl: String(hsl || ''),
      pickedAt: Date.now()
    };
    recentColors = [entry, ...recentColors.filter(c => c.hex !== entry.hex)].slice(0, 12);
    broadcastStateChanged({ colorPicked: entry });
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.isLabDisplayPicker && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('labdisplay:colorPicked', entry);
      }
    }
    return entry;
  }
  return null;
}

// ── Global Hotkeys (OS Interrupt-Driven, 0% Polling) ──────────────────────────

function unregisterHotkeys() {
  for (const accel of registeredHotkeys) {
    try { globalShortcut.unregister(accel); } catch (_) {}
  }
  registeredHotkeys = [];
}

function syncGlobalShortcuts() {
  unregisterHotkeys();
  if (!app.isReady() || !isLabDisplayInstalled()) return;

  const tryRegister = (accelerator, handler) => {
    const accel = String(accelerator || '').trim();
    if (!accel) return;
    try {
      if (globalShortcut.register(accel, handler)) {
        registeredHotkeys.push(accel);
      }
    } catch (err) {
      console.warn(`LabDisplay: Could not register shortcut "${accel}":`, err.message);
    }
  };

  for (const profile of getProfiles()) {
    if (profile.hotkey) {
      tryRegister(profile.hotkey, () => {
        applyProfile({ id: profile.id }).catch(err => {
          console.warn(`LabDisplay: Hotkey profile "${profile.name}" failed:`, err.message);
        });
      });
    }
  }

  const settings = getSettings();
  if (settings.alwaysOnTopHotkey) {
    tryRegister(settings.alwaysOnTopHotkey, () => {
      toggleTopmost().catch(err => {
        console.warn('LabDisplay: Always-on-Top hotkey failed:', err.message);
      });
    });
  }
  if (settings.colorPickerHotkey) {
    tryRegister(settings.colorPickerHotkey, () => {
      startColorPicker().catch(err => {
        console.warn('LabDisplay: Color Picker hotkey failed:', err.message);
      });
    });
  }
  if (settings.zoneLayoutHotkey) {
    tryRegister(settings.zoneLayoutHotkey, () => {
      snapZones({ autoTileUnassigned: true }).catch(err => {
        console.warn('LabDisplay: Zone Layout hotkey failed:', err.message);
      });
    });
  }
}

// ── Shift + Drag FancyZones Background Watcher (WinEventHook, 0% Idle CPU) ──

function buildZoneWatcherPayload(displays) {
  const zoneLayouts = getZoneLayouts();
  const monitors = [];
  for (const disp of (displays || [])) {
    if (!disp || !disp.active || !disp.bounds) continue;
    const cfg = zoneLayouts[disp.key];
    if (cfg && cfg.templateId === 'none') continue;
    const isPortrait = (disp.bounds.height || 0) > (disp.bounds.width || 0);
    const templateId = (cfg && cfg.templateId) ? cfg.templateId : (isPortrait ? 'rows-2' : 'cols-2');
    const tpl = ZONE_TEMPLATES.find(t => t.id === templateId);
    const gapPx = cfg?.gapPx ?? 8;
    const zones = computeZonePixelRects(disp.workArea || disp.bounds, templateId, gapPx);
    if (!zones || zones.length === 0) continue;

    monitors.push({
      key: disp.key,
      displayNumber: disp.displayNumber || 1,
      displayLabel: disp.customLabel || disp.friendlyName || 'Display',
      templateId,
      templateName: tpl?.name || templateId,
      bounds: disp.bounds,
      zones
    });
  }
  return { monitors };
}

function stopZoneWatcher() {
  const proc = zoneWatcherProcess;
  zoneWatcherProcess = null;
  if (!proc) return;
  try { proc.stdin?.end(); } catch (_) {}
  try { proc.kill(); } catch (_) {}
}

async function syncZoneWatcher({ inspectResult = null } = {}) {
  const runSync = async () => {
    const canRun = isSupported() &&
      typeof app?.isReady === 'function' &&
      app.isReady() &&
      isLabDisplayInstalled() &&
      Boolean(getSettings().shiftDragZones);

    if (!canRun) {
      stopZoneWatcher();
      return;
    }

    let targetInspect = inspectResult || cachedInspect;
    if (!targetInspect || !Array.isArray(targetInspect.displays)) {
      const res = await runHelper(['inspect']);
      res.displays = syncMemoryAndEnrichDisplays(res.displays, { updateHomeIfAllActive: false });
      cachedInspect = res;
      targetInspect = res;
    }

    const payload = buildZoneWatcherPayload(targetInspect.displays);
    const line = `${JSON.stringify(payload)}\n`;

    if (zoneWatcherProcess && !zoneWatcherProcess.killed && zoneWatcherProcess.stdin && !zoneWatcherProcess.stdin.destroyed) {
      zoneWatcherProcess.stdin.write(line, 'utf8');
      return;
    }

    const exePath = await ensureHelperExecutable();
    const child = spawn(exePath, ['zone-watcher'], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe']
    });
    zoneWatcherProcess = child;

    child.on('exit', () => {
      if (zoneWatcherProcess === child) {
        zoneWatcherProcess = null;
      }
    });
    child.on('error', () => {
      if (zoneWatcherProcess === child) {
        zoneWatcherProcess = null;
      }
    });
    child.stderr?.on('data', () => {});
    child.stdin.write(line, 'utf8');
  };

  if (zoneWatcherSyncPromise) {
    zoneWatcherSyncPromise = zoneWatcherSyncPromise.then(runSync, runSync);
    return zoneWatcherSyncPromise;
  }
  zoneWatcherSyncPromise = runSync().finally(() => {
    zoneWatcherSyncPromise = null;
  });
  return zoneWatcherSyncPromise;
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

function handleInstalledAppsChanged() {
  syncGlobalShortcuts();
  if (!isLabDisplayInstalled()) {
    setAwake({ mode: 'off' });
    clearPendingRevert();
    closeIdentifyOverlays();
    closeColorPickerOverlays();
    stopZoneWatcher();
  } else {
    syncZoneWatcher().catch(() => {});
  }
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
}

function init(getMainWin, updateTrayFn) {
  if (typeof getMainWin === 'function') mainWindowGetter = getMainWin;
  if (typeof updateTrayFn === 'function') trayUpdater = updateTrayFn;
  if (initialized) return;
  initialized = true;

  const handleDisplayEvent = () => {
    cachedInspect = null;
    if (displayEventDebounce) clearTimeout(displayEventDebounce);
    displayEventDebounce = setTimeout(() => {
      displayEventDebounce = null;
      broadcastStateChanged({ hardwareDisplayEvent: true });
      syncZoneWatcher().catch(() => {});
      if (typeof trayUpdater === 'function') {
        try { trayUpdater(); } catch (_) {}
      }
    }, 300);
    displayEventDebounce.unref?.();
  };

  screen.on('display-added', handleDisplayEvent);
  screen.on('display-removed', handleDisplayEvent);
  screen.on('display-metrics-changed', handleDisplayEvent);

  syncGlobalShortcuts();
  const bootTimer = setTimeout(() => {
    syncZoneWatcher().catch(err => {
      console.warn('LabDisplay: initial zone-watcher sync failed:', err.message);
    });
  }, 1200);
  bootTimer.unref?.();
  console.log('LabDisplay initialized (Zero Idle Overhead).');
}

function cleanup() {
  unregisterHotkeys();
  clearPendingRevert();
  setAwake({ mode: 'off' });
  closeIdentifyOverlays();
  closeColorPickerOverlays();
  stopZoneWatcher();
  if (displayEventDebounce) {
    clearTimeout(displayEventDebounce);
    displayEventDebounce = null;
  }
}

module.exports = {
  init,
  cleanup,
  isSupported,
  isLabDisplayInstalled,
  handleInstalledAppsChanged,
  getState,
  getProfiles,
  getFavoriteCombos,
  formatFavoriteComboLabel,
  toggleFavoriteCombo,
  toggleFavoriteProfile,
  getSettings,
  saveSettings,
  getPublicAwakeState,
  applyTopology,
  confirmTopology,
  revertTopology,
  applyCombo,
  saveHomeLayout,
  restoreHomeLayout,
  renumberMonitorsLeftToRight,
  setMonitorLabel,
  saveZoneLayout,
  getWindowsList,
  snapZones,
  saveProfile,
  deleteProfile,
  applyProfile,
  setBrightness,
  setContrast,
  setInputSource,
  setGamma,
  setAwake,
  identifyMonitors,
  gatherWindows,
  snapshotWindows,
  restoreWindows,
  toggleTopmost,
  startColorPicker,
  getColorPickerScreen,
  completeColorPicker,
  closeColorPickerOverlays,
  _internal: {
    buildOrderedComboPayload,
    computeZonePixelRects,
    syncMemoryAndEnrichDisplays,
    buildZoneWatcherPayload,
    canonicalComboId
  }
};
