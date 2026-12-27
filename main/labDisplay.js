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
  alwaysOnTopHotkey: '',
  colorPickerHotkey: ''
});

let initialized = false;
let mainWindowGetter = null;
let trayUpdater = null;
let helperBuildPromise = null;

let cachedInspect = null;
let lastWindowSnapshot = null;
let recentColors = [];
let pendingRevert = null; // { previousSnapshot, expiresAt, timer }

let awakeState = {
  mode: 'off', // 'off' | 'display' | 'system'
  blockerId: null,
  startedAt: null,
  expiresAt: null,
  timer: null
};

let identifyWindows = [];
let colorPickerWindows = [];
let registeredHotkeys = [];
let displayEventDebounce = null;
let gammaStates = {}; // gdiDeviceName -> { brightness, warmth, gamma }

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
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.isLabDisplayIdentify && !win.isLabDisplayPicker && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('labdisplay:stateChanged', payload);
    }
  }
}

function resolveHelperCandidates() {
  return [
    app.isPackaged && process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'LabDisplayHelper.exe') : null,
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

  // Dev fallback: compile from native/LabDisplayHelper/Program.cs if csc.exe exists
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

// ── Settings & Profile Storage ────────────────────────────────────────────────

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
      alwaysOnTopHotkey: typeof raw.alwaysOnTopHotkey === 'string' ? raw.alwaysOnTopHotkey.trim() : '',
      colorPickerHotkey: typeof raw.colorPickerHotkey === 'string' ? raw.colorPickerHotkey.trim() : ''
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
  next.alwaysOnTopHotkey = String(next.alwaysOnTopHotkey || '').trim();
  next.colorPickerHotkey = String(next.colorPickerHotkey || '').trim();

  db.setSetting('labdisplay_settings', JSON.stringify(next));
  syncGlobalShortcuts();
  return next;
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
  clearPendingRevert();
  const state = await getState({ refresh: true });
  broadcastStateChanged({ confirmed: true });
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
    cachedInspect = res;
  }
  const state = buildPublicState(cachedInspect);
  broadcastStateChanged({ reverted: true });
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
    settings: getSettings(),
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
    cachedInspect = await runHelper(['inspect']);
  }
  return buildPublicState(cachedInspect);
}

async function applyTopology({ monitors, requireConfirm = true, windowsToRestore = null } = {}) {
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

  // Capture rollback snapshot before applying
  const beforeInspect = await runHelper(['inspect']);
  const previousSnapshot = beforeInspect?.rawTopologySnapshot || null;

  clearPendingRevert();
  const applied = await runHelper(['apply-topology'], { monitors: monitors });
  cachedInspect = applied;

  if (requireConfirm && previousSnapshot) {
    const expiresAt = Date.now() + AUTO_REVERT_MS;
    const timer = setTimeout(() => {
      revertTopology().catch(err => {
        console.warn('LabDisplay: Auto-revert failed:', err.message);
      });
    }, AUTO_REVERT_MS);
    timer.unref?.();
    pendingRevert = { previousSnapshot, expiresAt, timer };
  }

  if (Array.isArray(windowsToRestore) && windowsToRestore.length > 0) {
    setTimeout(() => {
      runHelper(['restore-windows'], windowsToRestore).catch(err => {
        console.warn('LabDisplay: Window restore failed:', err.message);
      });
    }, 650);
  }

  const state = buildPublicState(cachedInspect);
  broadcastStateChanged({ topologyChanged: true });
  if (typeof trayUpdater === 'function') {
    try { trayUpdater(); } catch (_) {}
  }
  return state;
}

/**
 * Smart quick-combo switcher for enabling a specific subset of monitors (e.g. [1+2], [2+3], [1+2+3])
 * while preserving existing positions/refresh rates where possible and tiling newly enabled monitors cleanly.
 */
async function applyCombo({ keys, requireConfirm = true } = {}) {
  const keySet = new Set((Array.isArray(keys) ? keys : []).map(k => String(k || '').toLowerCase()));
  if (keySet.size === 0) {
    throw new Error('Select at least one monitor to keep active.');
  }

  const current = await runHelper(['inspect']);
  const allDisplays = Array.isArray(current.displays) ? current.displays : [];
  if (allDisplays.length === 0) {
    throw new Error('No displays detected.');
  }

  const selected = allDisplays.filter(d => keySet.has(String(d.key || '').toLowerCase()));
  if (selected.length === 0) {
    throw new Error('None of the selected monitors are currently connected.');
  }

  // Keep existing primary if included, otherwise promote the first selected monitor
  const existingPrimary = selected.find(d => d.isPrimary && d.active);
  const primaryMonitor = existingPrimary || selected[0];

  // Calculate non-overlapping horizontal placement for monitors being newly turned on
  const activeSelected = selected.filter(d => d.active);
  let nextRightX = 0;
  for (const d of activeSelected) {
    const right = (d.bounds?.x || 0) + (d.bounds?.width || 1920);
    if (right > nextRightX) nextRightX = right;
  }

  const payload = allDisplays.map(d => {
    const enabled = keySet.has(String(d.key || '').toLowerCase());
    if (!enabled) {
      return { key: d.key, enabled: false };
    }
    const width = d.bounds?.width || d.edid?.nativeWidth || 0;
    const height = d.bounds?.height || d.edid?.nativeHeight || 0;
    const sourceWidth = d.sourceWidth || ((d.rotation === 90 || d.rotation === 270) ? height : width);
    const sourceHeight = d.sourceHeight || ((d.rotation === 90 || d.rotation === 270) ? width : height);
    let x = d.bounds?.x || 0;
    let y = d.bounds?.y || 0;

    if (!d.active) {
      x = d.key === primaryMonitor.key ? 0 : nextRightX;
      y = 0;
      nextRightX += width > 0 ? width : 1920;
    }

    return {
      key: d.key,
      enabled: true,
      isPrimary: d.key === primaryMonitor.key,
      x,
      y,
      width,
      height,
      sourceWidth,
      sourceHeight,
      refreshHz: d.refreshRateHz || 0,
      refreshNumerator: d.refreshNumerator || 0,
      refreshDenominator: d.refreshDenominator || 0,
      rotation: d.rotation || 0,
      dpiPercent: d.dpiPercent || 100
    };
  });

  return applyTopology({ monitors: payload, requireConfirm });
}

// ── Profiles ──────────────────────────────────────────────────────────────────

async function saveProfile({ id, name, hotkey = '', restoreWindows = false, captureWindows = true, monitors = null } = {}) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName) throw new Error('Profile name is required.');
  if (trimmedName.length > 60) throw new Error('Profile name must be 60 characters or fewer.');

  let monitorConfigs = Array.isArray(monitors) ? monitors : null;
  if (!monitorConfigs) {
    const current = await runHelper(['inspect']);
    monitorConfigs = (current.displays || []).map(d => ({
      key: d.key,
      monitorDevicePath: d.monitorDevicePath,
      friendlyName: d.friendlyName,
      displayNumber: d.displayNumber,
      enabled: Boolean(d.active),
      isPrimary: Boolean(d.isPrimary),
      x: d.bounds?.x || 0,
      y: d.bounds?.y || 0,
      width: d.bounds?.width || d.edid?.nativeWidth || 0,
      height: d.bounds?.height || d.edid?.nativeHeight || 0,
      sourceWidth: d.sourceWidth || 0,
      sourceHeight: d.sourceHeight || 0,
      refreshHz: d.refreshRateHz || 0,
      refreshNumerator: d.refreshNumerator || 0,
      refreshDenominator: d.refreshDenominator || 0,
      rotation: d.rotation || 0,
      dpiPercent: d.dpiPercent || 100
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
    windowsToRestore
  });
}

// ── Hardware Brightness, Contrast, Input, Gamma ───────────────────────────────

async function setBrightness({ key, value } = {}) {
  const res = await runHelper(['set-brightness', '--key', String(key || ''), '--value', String(Math.round(Number(value) || 0))]);
  cachedInspect = null;
  return res;
}

async function setContrast({ key, value } = {}) {
  const res = await runHelper(['set-contrast', '--key', String(key || ''), '--value', String(Math.round(Number(value) || 0))]);
  cachedInspect = null;
  return res;
}

async function setInputSource({ key, vcp } = {}) {
  const res = await runHelper(['set-input', '--key', String(key || ''), '--vcp', String(Math.round(Number(vcp) || 15))]);
  cachedInspect = null;
  return res;
}

async function setGamma({ gdiDeviceName, brightness = 1, warmth = 0, gamma = 1, reset = false } = {}) {
  if (!gdiDeviceName) throw new Error('Display GDI device name is required.');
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
  const infoDisplays = Array.isArray(inspected?.displays) ? inspected.displays.filter(d => d.active) : [];

  displays.forEach((disp, index) => {
    const matched = infoDisplays.find(d =>
      d.bounds &&
      Math.abs(d.bounds.x - disp.bounds.x * (disp.scaleFactor || 1)) <= 4 &&
      Math.abs(d.bounds.y - disp.bounds.y * (disp.scaleFactor || 1)) <= 4
    ) || infoDisplays[index];

    const num = matched?.displayNumber || (index + 1);
    const label = matched?.friendlyName || `Display ${num}`;
    const resLabel = matched?.bounds ? `${matched.bounds.width}×${matched.bounds.height} @ ${Math.round(matched.refreshRateHz || 60)}Hz` : `${disp.size.width}×${disp.size.height}`;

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
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

function handleInstalledAppsChanged() {
  syncGlobalShortcuts();
  if (!isLabDisplayInstalled()) {
    setAwake({ mode: 'off' });
    clearPendingRevert();
    closeIdentifyOverlays();
    closeColorPickerOverlays();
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
  console.log('LabDisplay initialized (Zero Idle Overhead).');
}

function cleanup() {
  unregisterHotkeys();
  clearPendingRevert();
  setAwake({ mode: 'off' });
  closeIdentifyOverlays();
  closeColorPickerOverlays();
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
  getSettings,
  saveSettings,
  getPublicAwakeState,
  applyTopology,
  confirmTopology,
  revertTopology,
  applyCombo,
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
  closeColorPickerOverlays
};
