// file_crc: 0x4c6162
const { app, BrowserWindow, crashReporter, powerMonitor, shell: electronShell } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { initLogger, getLogPath, write: writeLog } = require('./logger');
const crashMonitor = require('./crashMonitor');

const isDev = (process.env.NODE_ENV === 'development' || !app.isPackaged) && process.env.LABSUITE_LOAD_DIST !== '1';
app.setName('LabSuite');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.labsuite.app');
}

// ── Logger ──────────────────────────────────────────────────────────────────
// Init first so all subsequent require()'s are covered by the patched console.
initLogger(isDev);
try {
  crashReporter.start({
    productName: 'LabSuite',
    companyName: 'LabSuite',
    uploadToServer: false,
    compress: false,
    ignoreSystemCrashHandler: false,
    rateLimit: false
  });
} catch (error) {
  console.warn('LabSuite diagnostics: Local crash dump capture could not be started:', error.message);
}

// ── Late requires (after logger is live) ────────────────────────────────────
// Lazy-load backend modules using wrappers to avoid synchronous require at startup
const db = {
  initDatabase: (...args) => require('./database').initDatabase(...args),
  getDb: (...args) => require('./database').getDb(...args),
  getFolders: (...args) => require('./database').getFolders(...args),
  getEnabledFolders: (...args) => require('./database').getEnabledFolders(...args),
  addFolder: (...args) => require('./database').addFolder(...args),
  removeFolder: (...args) => require('./database').removeFolder(...args),
  updateFolderEnabled: (...args) => require('./database').updateFolderEnabled(...args),
  updateFolderEncryption: (...args) => require('./database').updateFolderEncryption(...args),
  addFolderExclusion: (...args) => require('./database').addFolderExclusion(...args),
  removeFolderExclusion: (...args) => require('./database').removeFolderExclusion(...args),
  updateFolderSyncStatus: (...args) => require('./database').updateFolderSyncStatus(...args),
  updateFolderSyncProgress: (...args) => require('./database').updateFolderSyncProgress(...args),
  updateFolderRemoteIntegrityScan: (...args) => require('./database').updateFolderRemoteIntegrityScan(...args),
  getSyncLogs: (...args) => require('./database').getSyncLogs(...args),
  addSyncLog: (...args) => require('./database').addSyncLog(...args),
  clearSyncLogs: (...args) => require('./database').clearSyncLogs(...args),
  getManifestEntries: (...args) => require('./database').getManifestEntries(...args),
  getManifestEntry: (...args) => require('./database').getManifestEntry(...args),
  upsertManifestEntry: (...args) => require('./database').upsertManifestEntry(...args),
  markManifestDirty: (...args) => require('./database').markManifestDirty(...args),
  markManifestDeleted: (...args) => require('./database').markManifestDeleted(...args),
  removeManifestFolder: (...args) => require('./database').removeManifestFolder(...args),
  removeManifestEntry: (...args) => require('./database').removeManifestEntry(...args),
  addRestorePoint: (...args) => require('./database').addRestorePoint(...args),
  getRestorePoints: (...args) => require('./database').getRestorePoints(...args),
  getAnalyticsSummary: (...args) => require('./database').getAnalyticsSummary(...args),
  getSetting: (...args) => require('./database').getSetting(...args),
  setSetting: (...args) => require('./database').setSetting(...args),
  getAllSettings: (...args) => require('./database').getAllSettings(...args),
  setCache: (...args) => require('./database').setCache(...args),
  getCache: (...args) => require('./database').getCache(...args),
  deleteCache: (...args) => require('./database').deleteCache(...args),
  withWriteBatch: (...args) => require('./database').withWriteBatch(...args),
  flushWrites: (...args) => require('./database').flushWrites(...args),
  flushWritesAsync: (...args) => require('./database').flushWritesAsync(...args)
};
crashMonitor.configure({
  db,
  logPath: () => getLogPath(),
  crashDumpsDir: () => app.getPath('crashDumps'),
  appVersion: () => app.getVersion()
});

const watcher = {
  initWatcher: (...args) => require('./watcher').initWatcher(...args),
  stopWatcher: (...args) => require('./watcher').stopWatcher(...args)
};

const scheduler = {
  startScheduler: (...args) => require('./scheduler').startScheduler(...args),
  runFullSync: (...args) => require('./scheduler').runFullSync(...args),
  stopScheduler: (...args) => require('./scheduler').stopScheduler(...args)
};

const autostart = {
  reconcileAutostart: (...args) => require('./autostart').reconcileAutostart(...args)
};

const initTray = (...args) => require('./tray').initTray(...args);
const updateTrayStatus = (...args) => require('./tray').updateTrayStatus(...args);
const setupIpc = (...args) => require('./ipc').setupIpc(...args);

const WINDOW_TITLEBAR_HEIGHT = 36;
const WINDOW_TITLEBAR_COLOR = '#273338';
const WINDOW_TITLEBAR_SYMBOL_COLOR = '#f1f5f3';

let mainWindow = null;
let isQuitting = false; // module-level flag, avoids mutating the Electron app object
let mainWindowShown = false;
let quitCleanupStarted = false;
let quitDatabaseFlushComplete = false;
let quitDatabaseFlushPromise = null;
const recentRendererMessages = new Map();
let autoUpdater = null;
const childWindows = new Map(); // appId -> BrowserWindow
const diagnosticWindows = new WeakSet();
const diagnosticWindowLabels = new WeakMap();
const rendererRecoveryHistory = new WeakMap();
let mainLoopWatchdog = null;
let crashSessionHeartbeat = null;
let lastMainLoopCrashReportAt = 0;
let updaterInitialized = false;
let updateCheckPromise = null;
let updateStatus = {
  supported: false,
  status: 'unavailable',
  currentVersion: app.getVersion(),
  availableVersion: null,
  progress: null,
  lastCheckedAt: null,
  message: 'Update checks are available in the installed version of LabSuite.'
};

function getUpdateStatus() {
  return { ...updateStatus };
}

function publishUpdateStatus(changes = {}) {
  updateStatus = { ...updateStatus, ...changes, currentVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updates:status', getUpdateStatus());
  }
  return getUpdateStatus();
}

function isTrustedRendererUrl(rawUrl) {
  try {
    const target = new URL(rawUrl);
    if (isDev) {
      return target.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(target.hostname);
    }
    if (target.protocol !== 'file:') return false;
    const expected = path.resolve(__dirname, '../dist/index.html');
    return path.resolve(fileURLToPath(target)) === expected;
  } catch (_) {
    return false;
  }
}

function captureRendererConsole(level, message, line, sourceId) {
  // Renderer consoles can be extremely noisy (for example one warning per
  // transfer chunk). Keep useful warnings/errors without blocking Electron's
  // main thread on a synchronous append for every message.
  if (Number(level) < 2) return;
  const text = String(message || '').slice(0, 4000);
  const key = `${level}:${text}`;
  const now = Date.now();
  const previous = recentRendererMessages.get(key) || 0;
  if (now - previous < 5000) return;
  recentRendererMessages.set(key, now);
  if (recentRendererMessages.size > 200) {
    for (const [entryKey, timestamp] of recentRendererMessages) {
      if (now - timestamp > 60000) recentRendererMessages.delete(entryKey);
    }
  }
  writeLog('RENDERER', [`[${level}] ${text}${sourceId ? ` (${sourceId}:${line || 0})` : ''}`]);
}

function getProcessDiagnostics() {
  try {
    return app.getAppMetrics().map(metric => ({
      pid: metric.pid,
      type: metric.type,
      cpuPercent: Number(metric.cpu && metric.cpu.percentCPU) || 0,
      workingSetKb: Number(metric.memory && metric.memory.workingSetSize) || 0,
      privateKb: Number(metric.memory && metric.memory.privateBytes) || 0
    }));
  } catch (_) {
    return [];
  }
}

function recoverRenderer(win, label, details = {}) {
  if (isQuitting || !win || win.isDestroyed() || details.reason === 'clean-exit') return;
  const now = Date.now();
  const recent = (rendererRecoveryHistory.get(win) || []).filter(timestamp => now - timestamp < 60000);
  if (recent.length >= 2) {
    console.error(`LabSuite diagnostics: ${label} renderer recovery suppressed after ${recent.length} failures in 60 seconds.`);
    return;
  }
  recent.push(now);
  rendererRecoveryHistory.set(win, recent);
  setTimeout(() => {
    if (isQuitting || win.isDestroyed() || win.webContents.isDestroyed()) return;
    console.warn(`LabSuite diagnostics: Reloading ${label} after renderer termination.`);
    win.reload();
  }, 750);
}

function attachWindowDiagnostics(win, label = '') {
  if (!win || win.isDestroyed()) return;
  if (label) diagnosticWindowLabels.set(win, label);
  if (diagnosticWindows.has(win)) return;
  diagnosticWindows.add(win);
  const getLabel = () => diagnosticWindowLabels.get(win) ||
    (win.isLabShotOverlay ? 'labshot-overlay' : win.isLabShotPin ? 'labshot-pin' : `window-${win.id}`);

  win.on('unresponsive', () => {
    const windowLabel = getLabel();
    const extra = { windowId: win.id, processes: getProcessDiagnostics() };
    console.error(`LabSuite diagnostics: ${windowLabel} became unresponsive.`, extra);
    crashMonitor.report('windowUnresponsive', new Error(`${windowLabel} became unresponsive`), extra);
  });

  win.on('responsive', () => {
    console.warn(`LabSuite diagnostics: ${getLabel()} became responsive again.`);
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    const windowLabel = getLabel();
    const extra = { windowId: win.id, errorCode, errorDescription, validatedURL };
    console.error(`LabSuite diagnostics: ${windowLabel} failed to load:`, errorCode, errorDescription, validatedURL);
    crashMonitor.report('windowLoadFailed', new Error(`${windowLabel} failed to load: ${errorDescription || errorCode}`), extra);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    const windowLabel = getLabel();
    const extra = { windowId: win.id, ...(details || {}), processes: getProcessDiagnostics() };
    console.error(`LabSuite diagnostics: ${windowLabel} renderer process gone.`, extra);
    crashMonitor.report('renderProcessGone', new Error(`${windowLabel} renderer process gone`), extra);
    recoverRenderer(win, windowLabel, details || {});
  });
}

function startMainLoopWatchdog() {
  if (mainLoopWatchdog) return;
  const intervalMs = 5000;
  let expectedAt = Date.now() + intervalMs;
  mainLoopWatchdog = setInterval(() => {
    const now = Date.now();
    const lagMs = Math.max(0, now - expectedAt);
    expectedAt = now + intervalMs;
    if (lagMs < 2000) return;
    console.warn(`LabSuite diagnostics: Electron main loop was blocked for approximately ${lagMs}ms.`, {
      lagMs,
      processes: getProcessDiagnostics()
    });
    if (lagMs >= 5000 && now - lastMainLoopCrashReportAt >= 60000) {
      lastMainLoopCrashReportAt = now;
      crashMonitor.report('mainLoopBlocked', new Error(`Electron main loop was blocked for approximately ${lagMs}ms`), {
        lagMs,
        processes: getProcessDiagnostics()
      });
    }
  }, intervalMs);
  mainLoopWatchdog.unref?.();
}

app.on('browser-window-created', (_event, win) => {
  attachWindowDiagnostics(win);
});

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (['http:', 'https:'].includes(parsed.protocol) && (parsed.hostname === 'cryptpad.fr' || parsed.hostname.endsWith('.cryptpad.fr') || parsed.hostname.endsWith('.cryptpad.info'))) {
          contents.loadURL(url);
          return { action: 'deny' };
        }
      } catch (_) {}
      if (url && (url.startsWith('http:') || url.startsWith('https:'))) {
        electronShell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });
  }
});

app.on('child-process-gone', (_event, details) => {
  // Windows terminates child processes with 0x40010004 (1073807364) during OS shutdown/logoff
  if (isQuitting || details?.exitCode === 1073807364) return;
  console.error('LabSuite diagnostics: Electron child process gone.', details || {});
  crashMonitor.report('childProcessGone', new Error('Electron child process gone'), details || {});
});

// ── Single instance lock ─────────────────────────────────────────────────────
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.warn('LabSuite: Another instance already owns the application lock; exiting duplicate process immediately.');
  app.exit(0);
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    // Check for text file arguments (launched via File Association)
    const filePath = commandLine.find(arg => arg.endsWith('.txt') && fs.existsSync(arg));
    if (filePath) {
      // Auto-install notebook if needed, then open in standalone window
      try {
        const database = require('./database');
        let installed = [];
        try { installed = JSON.parse(database.getSetting('installed_apps') || '[]'); } catch (_) {}
        if (!Array.isArray(installed)) installed = [];
        if (!installed.includes('notebook')) {
          installed.push('notebook');
          database.setSetting('installed_apps', JSON.stringify(installed));
        }
      } catch (_) {}
      createAppWindow('notebook', { filePath });
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindowShown = true;
}

function canCheckForUpdates() {
  if (isDev) return false;

  const updateConfigPath = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(updateConfigPath)) {
    console.warn('LabSuite: Auto-updater disabled for this build.');
    return false;
  }

  return true;
}

function initializeAutoUpdater() {
  if (updaterInitialized) return getUpdateStatus();
  updaterInitialized = true;

  if (!canCheckForUpdates()) {
    return publishUpdateStatus({
      supported: false,
      status: 'unavailable',
      message: 'Update checks are available in the installed version of LabSuite.'
    });
  }

  try {
    ({ autoUpdater } = require('electron-updater'));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      publishUpdateStatus({
        supported: true,
        status: 'checking',
        progress: null,
        message: 'Checking GitHub for a newer LabSuite release...'
      });
    });
    autoUpdater.on('update-not-available', () => {
      publishUpdateStatus({
        supported: true,
        status: 'up-to-date',
        availableVersion: null,
        progress: null,
        lastCheckedAt: new Date().toISOString(),
        message: `LabSuite v${app.getVersion()} is up to date.`
      });
    });
    autoUpdater.on('update-available', (info) => {
      console.log(`LabSuite: Update ${info.version} is available and will download in the background.`);
      publishUpdateStatus({
        supported: true,
        status: 'available',
        availableVersion: info.version,
        progress: 0,
        lastCheckedAt: new Date().toISOString(),
        message: `LabSuite v${info.version} is available. Starting the download...`
      });
    });
    autoUpdater.on('download-progress', (progress) => {
      const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0));
      const versionLabel = updateStatus.availableVersion ? ` v${updateStatus.availableVersion}` : '';
      publishUpdateStatus({
        supported: true,
        status: 'downloading',
        progress: percent,
        message: `Downloading LabSuite${versionLabel} (${Math.round(percent)}%)...`
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      console.log(`LabSuite: Update ${info.version} downloaded; it will install when LabSuite exits.`);
      publishUpdateStatus({
        supported: true,
        status: 'downloaded',
        availableVersion: info.version,
        progress: 100,
        lastCheckedAt: new Date().toISOString(),
        message: `LabSuite v${info.version} is ready. Restart LabSuite to install it automatically.`
      });
    });
    autoUpdater.on('error', (err) => {
      console.warn('LabSuite: Auto-updater check skipped:', err.message);
      publishUpdateStatus({
        supported: true,
        status: 'error',
        progress: null,
        lastCheckedAt: new Date().toISOString(),
        message: `Update check failed: ${err.message}`
      });
    });

    publishUpdateStatus({
      supported: true,
      status: 'idle',
      message: 'LabSuite checks for updates automatically. You can also check now.'
    });
    console.log('LabSuite: Auto-updater is ready.');
  } catch (err) {
    console.error('LabSuite: Failed to initialize auto-updater:', err.message);
    publishUpdateStatus({
      supported: false,
      status: 'error',
      message: `The updater could not start: ${err.message}`
    });
  }

  return getUpdateStatus();
}

async function checkForLabSuiteUpdates({ notify = false } = {}) {
  initializeAutoUpdater();
  if (!autoUpdater || !updateStatus.supported) return getUpdateStatus();
  if (updateStatus.status === 'downloaded') return getUpdateStatus();
  if (updateCheckPromise) {
    await updateCheckPromise;
    return getUpdateStatus();
  }

  publishUpdateStatus({
    status: 'checking',
    progress: null,
    message: 'Checking GitHub for a newer LabSuite release...'
  });

  updateCheckPromise = (notify
    ? autoUpdater.checkForUpdatesAndNotify()
    : autoUpdater.checkForUpdates()
  ).catch((err) => {
    console.warn('LabSuite: Update check failed:', err.message);
    publishUpdateStatus({
      supported: true,
      status: 'error',
      progress: null,
      lastCheckedAt: new Date().toISOString(),
      message: `Update check failed: ${err.message}`
    });
  }).finally(() => {
    updateCheckPromise = null;
  });

  await updateCheckPromise;
  return getUpdateStatus();
}

async function restartAndInstallUpdate() {
  initializeAutoUpdater();
  if (!autoUpdater || !updateStatus.supported) {
    throw new Error('Automatic updates are not available in this LabSuite build.');
  }
  if (updateStatus.status !== 'downloaded') {
    throw new Error('The update has not finished downloading yet.');
  }

  const backupWorker = require('./backupWorker');
  if (backupWorker.isRunning) {
    throw new Error('Wait for the current backup to finish, then choose Restart & Install again.');
  }

  isQuitting = true;
  beginQuitCleanup();
  await Promise.race([
    db.flushWritesAsync().catch(error => {
      console.error('LabSuite: Failed to flush database before update install:', error.message);
    }),
    new Promise(resolve => setTimeout(resolve, 5000))
  ]);
  quitDatabaseFlushComplete = true;

  publishUpdateStatus({
    status: 'installing',
    progress: 100,
    message: 'Restarting LabSuite to install the update...'
  });

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.destroy();
  }

  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall(true, true);
    } catch (error) {
      isQuitting = false;
      console.error('LabSuite: Could not restart for update installation:', error.message);
      publishUpdateStatus({
        status: 'error',
        message: `Could not restart for update installation: ${error.message}`
      });
    }
  });

  return { started: true };
}

// ── Window factory ───────────────────────────────────────────────────────────
function resolveAppIconPath(appId = '') {
  const preferredIcon = appId === 'labshot' ? 'labshot-icon.png' : 'icon.ico';
  const candidates = [
    app.isPackaged && process.resourcesPath ? path.join(process.resourcesPath, 'assets', preferredIcon) : null,
    path.join(__dirname, '../assets', preferredIcon),
    path.join(process.cwd(), 'assets', preferredIcon),
    app.isPackaged && process.resourcesPath ? path.join(process.resourcesPath, 'assets', 'icon.ico') : null,
    path.join(__dirname, '../assets/icon.ico'),
    path.join(__dirname, '../assets/icon.png'),
    path.join(process.cwd(), 'assets/icon.ico'),
    path.join(process.cwd(), 'assets/icon.png')
  ].filter(Boolean);

  return candidates.find(candidate => fs.existsSync(candidate)) || candidates[0];
}

function createAppWindow(appId, extraParams = {}) {
  // If a window for this app already exists, focus it
  const existing = childWindows.get(appId);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.show();
    existing.focus();
    return existing;
  }

  const isCryptPad = appId === 'cryptpad';
  const appIconPath = resolveAppIconPath(appId);
  const win = new BrowserWindow({
    width: isCryptPad ? 1280 : 1100,
    height: isCryptPad ? 820 : 700,
    minWidth: 800,
    minHeight: 500,
    icon: appIconPath,
    backgroundColor: '#1b2326',
    autoHideMenuBar: true,
    frame: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: isCryptPad,
      preload: path.join(__dirname, 'preload.js'),
    }
  });
  attachWindowDiagnostics(win, `app:${appId}`);

  win.removeMenu();
  win.setMenuBarVisibility(false);

  // Build URL with app query parameter
  const queryStr = `?app=${encodeURIComponent(appId)}${extraParams.filePath ? '&file=' + encodeURIComponent(extraParams.filePath) : ''}`;
  if (isDev) {
    const port = process.env.VITE_PORT || 5173;
    win.loadURL(`http://127.0.0.1:${port}${queryStr}`).catch((err) => {
      win.loadURL(`http://127.0.0.1:5174${queryStr}`).catch(() => {});
    });
  } else {
    // For file:// protocol, use hash instead of query to avoid issues
    win.loadFile(path.join(__dirname, '../dist/index.html'), { search: queryStr }).catch((err) => {
      console.error(`LabSuite: Failed to load standalone app ${appId}:`, err.message);
    });
  }

  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    captureRendererConsole(level, message, line, sourceId);
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.on('closed', () => {
    childWindows.delete(appId);
  });

  childWindows.set(appId, win);
  return win;
}

function createWindow() {
  mainWindowShown = false;
  const startHidden = process.argv.includes('--hidden');
  const appIconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: !startHidden,
    icon: appIconPath,
    backgroundColor: '#1b2326',
    autoHideMenuBar: true,
    frame: false,
    webPreferences: {
      nodeIntegration: false,       // ✅ Secure
      contextIsolation: true,        // ✅ Secure
      sandbox: false,                // Needed: preload uses require()
      webviewTag: true,              // Needed for embedded CryptPad <webview>
      preload: path.join(__dirname, 'preload.js'),
    }
  });
  attachWindowDiagnostics(mainWindow, 'main-window');

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    captureRendererConsole(level, message, line, sourceId);
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isTrustedRendererUrl(url)) return;
    event.preventDefault();
    try {
      const target = new URL(url);
      if (['http:', 'https:'].includes(target.protocol)) {
        electronShell.openExternal(target.toString()).catch(error => {
          console.warn('LabSuite: Failed to open external navigation:', error.message);
        });
      }
    } catch (_) {}
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (['http:', 'https:'].includes(target.protocol)) {
        electronShell.openExternal(target.toString()).catch(error => {
          console.warn('LabSuite: Failed to open external window target:', error.message);
        });
      }
    } catch (_) {}
    return { action: 'deny' };
  });
  mainWindowShown = !startHidden;

  mainWindow.removeMenu();
  mainWindow.setMenuBarVisibility(false);

  // Load dev server URL or built index.html
  if (isDev) {
    // Vite picks a free port — read it from the env or fall back to 5173
    const port = process.env.VITE_PORT || 5173;
    const win = mainWindow;
    win.loadURL(`http://127.0.0.1:${port}`).catch((primaryError) => {
      if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.loadURL('http://127.0.0.1:5174').catch((fallbackError) => {
          if (win && !win.isDestroyed()) {
            console.error('LabSuite: Failed to load dev server URLs:', primaryError.message, fallbackError.message);
          }
        });
      }
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html')).catch((error) => {
      console.error('LabSuite: Failed to load packaged UI:', error.message);
      showMainWindow();
    });
  }

  mainWindow.on('ready-to-show', () => {
    if (!startHidden) {
      showMainWindow();
    } else {
      console.log('LabSuite: Started hidden in system tray.');
    }

    // Check for text file arguments on initial launch
    const filePath = process.argv.find(arg => arg.endsWith('.txt') && fs.existsSync(arg));
    if (filePath) {
      setTimeout(() => {
        // Auto-install notebook if needed, then open in standalone window
        try {
          const database = require('./database');
          let installed = [];
          try { installed = JSON.parse(database.getSetting('installed_apps') || '[]'); } catch (_) {}
          if (!Array.isArray(installed)) installed = [];
          if (!installed.includes('notebook')) {
            installed.push('notebook');
            database.setSetting('installed_apps', JSON.stringify(installed));
          }
        } catch (_) {}
        createAppWindow('notebook', { filePath });
      }, 800);
    }
  });

  setTimeout(() => {
    if (!startHidden && mainWindow && !mainWindow.isDestroyed() && !mainWindowShown) {
      console.warn('LabSuite: Main window ready-to-show timed out; showing fallback window.');
      showMainWindow();
    }
  }, 3000);

  // Close hides to tray; only actually quits when isQuitting is set
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // ── IPC layer needs mainWindow reference ──────────────────────────────────
  setupIpc(mainWindow, () => mainWindow, createAppWindow); // pass getter so IPC always has fresh ref
  initTray(mainWindow, () => mainWindow);
  try { require('./mediaWidget').initMediaWidget(() => mainWindow); } catch (err) { console.error('Failed to init mediaWidget:', err.message); }

  // ── Expose log file path to renderer ─────────────────────────────────────
  const { ipcMain, shell, clipboard } = require('electron');
  ipcMain.handle('app:getLogPath', () => getLogPath());
  ipcMain.handle('app:getVersion', () => app.getVersion());
  ipcMain.handle('diagnostics:getCrashReportSummary', () => crashMonitor.getSummary());
  ipcMain.handle('diagnostics:copyCrashReports', () => {
    const summary = crashMonitor.getSummary();
    clipboard.writeText(crashMonitor.formatReportsForClipboard());
    return { success: true, ...summary };
  });
  ipcMain.handle('diagnostics:openCrashReportsFolder', async () => {
    const reportDir = crashMonitor.getReportDir();
    fs.mkdirSync(reportDir, { recursive: true });
    const error = await shell.openPath(reportDir);
    if (error) throw new Error(error);
    return { success: true, reportDir };
  });
  ipcMain.handle('updates:getStatus', () => getUpdateStatus());
  ipcMain.handle('updates:check', () => checkForLabSuiteUpdates({ notify: false }));
  ipcMain.handle('updates:install', () => restartAndInstallUpdate());
  ipcMain.handle('app:openExternal', async (_event, { url } = {}) => {
    const target = new URL(String(url || '').trim());
    if (!['http:', 'https:'].includes(target.protocol)) {
      throw new Error('Only http and https links can be opened externally.');
    }
    await shell.openExternal(target.toString());
    return true;
  });

  // ── Window Controls ──────────────────────────────────────────────────────────
  ipcMain.on('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.minimize();
  });
  ipcMain.on('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.close();
  });
}

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.on('ready', () => {
  if (!gotTheLock) {
    app.exit(0);
    return;
  }
  try {
    db.initDatabase();
  } catch (err) {
    console.error('LabSuite: Fatal — database init failed:', err);
    app.quit();
    return;
  }

  const previousSessionWasUnclean = crashMonitor.beginSession();
  if (previousSessionWasUnclean) {
    console.warn('LabSuite diagnostics: The previous session ended without completing a clean shutdown. A local crash report was saved.');
  }
  crashSessionHeartbeat = setInterval(() => crashMonitor.heartbeat(), 15000);
  crashSessionHeartbeat.unref?.();

  if (app.isPackaged) {
    try {
      const desiredAutostart = db.getSetting('start_on_login') === '1';
      const actualAutostart = autostart.reconcileAutostart(desiredAutostart);
      db.setSetting('start_on_login', actualAutostart ? '1' : '0');
    } catch (err) {
      console.warn('LabSuite: Failed to reconcile launch-on-login setting:', err.message);
    }
  }

  createWindow();

  try {
    require('./labShot').init();
  } catch (err) {
    console.warn('LabSuite: Failed to initialize LabShot:', err.message);
  }
  startMainLoopWatchdog();
  try {
    console.log(`LabSuite diagnostics: Local crash dumps directory: ${app.getPath('crashDumps')}`);
  } catch (_) {}

  try {
    require('./labHwMonitor').init();
  } catch (err) {
    console.warn('LabSuite: Failed to initialize LabHWMonitor:', err.message);
  }

  try {
    require('./labDisplay').init(() => mainWindow, () => require('./tray').updateTrayMenu());
  } catch (err) {
    console.warn('LabSuite: Failed to initialize LabDisplay:', err.message);
  }

  try {
    powerMonitor.on('shutdown', () => {
      isQuitting = true;
      beginQuitCleanup();
      try { db.flushWrites(); } catch (_) {}
      try { crashMonitor.endSession(); } catch (_) {}
      app.quit();
    });
  } catch (err) {
    console.warn('LabSuite: Failed to attach OS shutdown listener:', err.message);
  }

  let hasVmProtectGuests = false;
  try {
    const storedGuests = JSON.parse(db.getSetting('vm_protect_guests') || '[]');
    hasVmProtectGuests = Array.isArray(storedGuests) && storedGuests.length > 0;
  } catch (_) {}
  if (db.getSetting('vm_protect_enabled') === '1' || hasVmProtectGuests) {
    setTimeout(() => {
      require('./vmProtect').start().then((status) => {
        db.setSetting('vm_protect_enabled', '1');
        return require('./windowsFirewall').ensureVmProtectFirewallRuleAsync(status.port || status.defaultPort);
      }).then((firewall) => {
        if (firewall && !firewall.ok) console.warn(`LabSuite: ${firewall.message}`);
      }).catch((error) => {
        console.warn('LabSuite: VM Protect receiver could not start:', error.message);
      });
    }, 1200);
  }

  if (db.getSetting('lan_auto_start') === '1') {
    setTimeout(() => {
      require('./lanRuntime').startNetworkDrive().then((status) => {
        console.log(`LabSuite: Network Drive auto-started on port ${status.port}.`);
      }).catch((err) => {
        console.warn('LabSuite: Network Drive auto-start failed:', err.message);
      });
    }, 1000);
  }

  // Initialize auto-updates in production.
  const updaterState = initializeAutoUpdater();
  if (updaterState.supported) {
    try {
      const checkForUpdates = () => checkForLabSuiteUpdates({ notify: true });
      const firstUpdateCheck = setTimeout(checkForUpdates, 30 * 1000);
      const periodicUpdateCheck = setInterval(checkForUpdates, 6 * 60 * 60 * 1000);
      firstUpdateCheck.unref?.();
      periodicUpdateCheck.unref?.();
      console.log('LabSuite: Initialized startup and six-hour auto-update checks.');
    } catch (err) {
      console.error('LabSuite: Failed to initialize auto-updater:', err.message);
    }
  }

  const setupComplete = db.getSetting('setup_complete') === '1';
  // A drain pause cannot survive a process or PC restart because its active
  // uploads no longer exist. Preserve the user's intent by reopening fully
  // paused instead of silently starting new backup work.
  if (db.getSetting('sync_pause_after_current') === '1') {
    db.setSetting('sync_pause_after_current', '0');
    db.setSetting('sync_paused', '1');
  }
  const isPaused = db.getSetting('sync_paused') === '1';

  if (setupComplete) {
    updateTrayStatus(isPaused ? 'paused' : 'idle', isPaused ? '' : 'Organizing Google Drive storage...', mainWindow);
    (async () => {
      try {
        const layout = await require('./rclone').ensureUnifiedCloudLayout();
        if (layout.migrated) {
          console.log(`LabSuite: Google Drive data consolidated under "${layout.root}".`, layout);
        } else if (layout.deferred) {
          console.warn('LabSuite: Google Drive folder consolidation was deferred and will retry next launch.');
        }
      } catch (error) {
        console.warn('LabSuite: Google Drive folder consolidation failed; existing layout remains usable and migration will retry:', error.message);
      }

      if (isPaused) {
        updateTrayStatus('paused', '', mainWindow);
        return;
      }
      watcher.initWatcher();
      scheduler.startScheduler();
      try {
        require('./telegramBackup').startTelegramScheduler();
      } catch (err) {
        console.error('Failed to start Telegram backup scheduler:', err);
      }
      try {
        require('./telegramArchive').startScheduler();
      } catch (err) {
        console.error('Failed to start Telegram chat archive scheduler:', err);
      }
      updateTrayStatus('idle', '', mainWindow);

      // Trigger immediate sync on startup if any folder has never synced.
      const folders = db.getEnabledFolders();
      const hasUnsynced = folders.some(f => !f.last_success_at);
      if (hasUnsynced) {
        console.log('LabSuite: Unsynced folders found on startup. Triggering initial backup...');
        scheduler.runFullSync().catch(err => {
          console.error('LabSuite: Startup backup failed:', err.message);
        });
      }
    })().catch(error => {
      console.error('LabSuite: Backup services could not start:', error.message);
      updateTrayStatus('error', error.message, mainWindow);
    });
  } else {
    updateTrayStatus('idle', 'Onboarding required', mainWindow);
  }
});

app.on('window-all-closed', () => {
  // Don't quit — main window hides to tray, not actually closed
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

function beginQuitCleanup() {
  if (!quitCleanupStarted) {
    quitCleanupStarted = true;
    // Close all standalone app windows
    for (const [appId, win] of childWindows) {
      if (win && !win.isDestroyed()) win.destroy();
    }
    childWindows.clear();
    watcher.stopWatcher();
    scheduler.stopScheduler();
    try {
      require('./telegramBackup').stopTelegramScheduler();
    } catch (_) {}
    try {
      require('./telegramArchive').stopScheduler();
    } catch (_) {}
    try {
      require('./backupWorker').cancelScheduledBackup();
    } catch (err) {
      console.error('LabSuite: Failed to cancel scheduled backup before quit:', err.message);
    }
    try {
      require('./lanRuntime').stopNetworkDrive();
    } catch (err) {
      console.error('LabSuite: Failed to stop Network Drive before quit:', err.message);
    }
    try {
      require('./vmProtect').stop().catch(err => {
        console.error('LabSuite: Failed to stop VM Protect before quit:', err.message);
      });
    } catch (err) {
      console.error('LabSuite: Failed to stop VM Protect before quit:', err.message);
    }
    try {
      require('./labDisplay').cleanup();
    } catch (err) {
      console.error('LabSuite: Failed to clean up LabDisplay before quit:', err.message);
    }
  }
}

app.on('before-quit', (event) => {
  isQuitting = true;
  beginQuitCleanup();

  if (!quitDatabaseFlushComplete) {
    event.preventDefault();
    if (!quitDatabaseFlushPromise) {
      const timeout = new Promise(resolve => setTimeout(() => resolve('timeout'), 5000));
      quitDatabaseFlushPromise = Promise.race([
        db.flushWritesAsync().then(() => 'flushed').catch(err => {
          console.error('LabSuite: Failed to flush database before quit:', err.message);
          return 'failed';
        }),
        timeout
      ]).finally(() => {
        quitDatabaseFlushComplete = true;
        app.quit();
      });
    }
  }
});

app.on('will-quit', () => {
  if (crashSessionHeartbeat) {
    clearInterval(crashSessionHeartbeat);
    crashSessionHeartbeat = null;
  }
  crashMonitor.endSession();
});
