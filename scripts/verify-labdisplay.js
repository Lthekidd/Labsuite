const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');

function runHelper(args) {
  const exe = path.join(root, 'bin', 'LabDisplayHelper.exe');
  assert.ok(fs.existsSync(exe), 'bin/LabDisplayHelper.exe must exist');
  const out = execFileSync(exe, args, { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  return JSON.parse(out.trim());
}

async function main() {
  console.log('Running LabDisplay verification suite...');

  if (process.platform === 'win32') {
    const inspect = runHelper(['inspect']);
    assert.strictEqual(inspect.ok, true, 'LabDisplayHelper inspect must return ok: true');
    assert.ok(Array.isArray(inspect.displays) && inspect.displays.length >= 1, 'At least one display must be detected');
    const primary = inspect.displays.find(d => d.active);
    assert.ok(primary, 'At least one active display must exist');
    assert.ok(primary.bounds && primary.bounds.width > 0 && primary.bounds.height > 0, 'Active display must report physical bounds');
    assert.ok(primary.sourceWidth > 0 && primary.sourceHeight > 0, 'Active display must report unrotated source dimensions');
    assert.ok(Array.isArray(primary.supportedModes) && primary.supportedModes.length > 0, 'Active display must enumerate supported modes');
    assert.ok(inspect.rawTopologySnapshot && Array.isArray(inspect.rawTopologySnapshot.paths), 'Raw CCD snapshot must be included for safe revert');
    console.log(`[PASS] Native CCD inspect (${inspect.displays.length} display(s), primary=${primary.bounds.width}x${primary.bounds.height}@${primary.refreshRateHz}Hz)`);

    const winSnap = runHelper(['snapshot-windows']);
    assert.strictEqual(winSnap.ok, true, 'snapshot-windows must succeed');
    assert.ok(Array.isArray(winSnap.windows), 'snapshot-windows must return windows array');
    console.log(`[PASS] Window snapshot (${winSnap.windows.length} app windows)`);

    const px = runHelper(['cursor-pixel']);
    assert.strictEqual(px.ok, true, 'cursor-pixel must succeed');
    assert.ok(/^#[0-9A-F]{6}$/.test(px.hex), 'cursor-pixel must return valid #RRGGBB hex');
    console.log(`[PASS] Cursor pixel read (${px.hex} at ${px.x},${px.y})`);
  }

  // Verify IPC & UI wiring
  const preload = fs.readFileSync(path.join(root, 'main', 'preload.js'), 'utf8');
  const ipc = fs.readFileSync(path.join(root, 'main', 'ipc.js'), 'utf8');
  const appHub = fs.readFileSync(path.join(root, 'renderer', 'apps', 'AppHub.jsx'), 'utf8');
  const appJsx = fs.readFileSync(path.join(root, 'renderer', 'App.jsx'), 'utf8');
  const standalone = fs.readFileSync(path.join(root, 'renderer', 'StandaloneApp.jsx'), 'utf8');
  const tray = fs.readFileSync(path.join(root, 'main', 'tray.js'), 'utf8');

  const expectedChannels = [
    'labdisplay:getState',
    'labdisplay:applyTopology',
    'labdisplay:confirmTopology',
    'labdisplay:revertTopology',
    'labdisplay:applyCombo',
    'labdisplay:saveHomeLayout',
    'labdisplay:restoreHomeLayout',
    'labdisplay:renumberMonitors',
    'labdisplay:setMonitorLabel',
    'labdisplay:saveZoneLayout',
    'labdisplay:getWindows',
    'labdisplay:snapZones',
    'labdisplay:saveProfile',
    'labdisplay:deleteProfile',
    'labdisplay:applyProfile',
    'labdisplay:toggleFavoriteCombo',
    'labdisplay:toggleFavoriteProfile',
    'labdisplay:updateSettings',
    'labdisplay:setBrightness',
    'labdisplay:setContrast',
    'labdisplay:setInputSource',
    'labdisplay:setGamma',
    'labdisplay:setAwake',
    'labdisplay:identify',
    'labdisplay:gatherWindows',
    'labdisplay:snapshotWindows',
    'labdisplay:restoreWindows',
    'labdisplay:toggleTopmost',
    'labdisplay:startColorPicker',
    'labdisplay:getColorPickerScreen',
    'labdisplay:completeColorPicker',
    'labdisplay:cancelColorPicker'
  ];

  for (const ch of expectedChannels) {
    assert.ok(preload.includes(`'${ch}'`), `preload.js missing channel ${ch}`);
    assert.ok(ipc.includes(`'${ch}'`), `ipc.js missing handler ${ch}`);
  }

  assert.ok(appHub.includes("id: 'labdisplay'"), 'AppHub must register labdisplay');
  assert.ok(appJsx.includes("labdisplay: createModuleLoader"), 'App.jsx must register labdisplay workspace loader');
  assert.ok(standalone.includes('labdisplay-picker'), 'StandaloneApp must handle labdisplay-picker overlay');
  assert.ok(tray.includes("label: 'LabDisplay'"), 'tray.js must integrate LabDisplay submenu');
  const labDisplayUi = fs.readFileSync(path.join(root, 'renderer', 'apps', 'LabDisplay.jsx'), 'utf8');
  assert.ok(labDisplayUi.includes('const savedLayout ='), 'LabDisplay.jsx Zone Layouts tab must define savedLayout before rendering');
  console.log('[PASS] IPC contract & UI integration verified');

  // Verify safety guard & pure combo/zone helpers
  const labDisplaySrc = fs.readFileSync(path.join(root, 'main', 'labDisplay.js'), 'utf8');
  assert.ok(labDisplaySrc.includes('At least one monitor must remain enabled.'), 'Safety guard must prevent disabling all monitors');
  assert.ok(labDisplaySrc.includes('AUTO_REVERT_MS = 15000'), '15-second auto-revert safety timeout must be configured');
  assert.ok(labDisplaySrc.includes('powerSaveBlocker'), 'Awake feature must use Electron powerSaveBlocker');

  // Test 3-monitor combo ordering, gap collapsing & 240Hz / 90deg memory preservation
  const labDisplay = require('../main/labDisplay');
  const mon1 = { key: 'dp-left', displayNumber: 1, active: false, bounds: { x: 0, y: 0, width: 1440, height: 2560 }, refreshRateHz: 60 };
  const mon2 = { key: 'dp-mid', displayNumber: 2, active: false, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, refreshRateHz: 60 };
  const mon3 = { key: 'hdmi-right', displayNumber: 3, active: true, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, refreshRateHz: 60 };
  const home = {
    'dp-left': { key: 'dp-left', x: -1440, y: -1319, width: 1440, height: 2560, sourceWidth: 2560, sourceHeight: 1440, refreshHz: 60, refreshNumerator: 60000, refreshDenominator: 1000, rotation: 90, dpiPercent: 100, isPrimary: false },
    'dp-mid': { key: 'dp-mid', x: 0, y: 0, width: 1920, height: 1080, sourceWidth: 1920, sourceHeight: 1080, refreshHz: 240, refreshNumerator: 240000, refreshDenominator: 1000, rotation: 0, dpiPercent: 100, isPrimary: true },
    'hdmi-right': { key: 'hdmi-right', x: 1920, y: -360, width: 2560, height: 1440, sourceWidth: 2560, sourceHeight: 1440, refreshHz: 60, refreshNumerator: 60000, refreshDenominator: 1000, rotation: 0, dpiPercent: 100, isPrimary: false }
  };

  // Case A: Turn off middle 240Hz monitor -> Left + Right must touch with zero gap and preserve Left < Right order
  const pair13 = labDisplay._internal.buildOrderedComboPayload([mon1, mon2, mon3], new Set(['dp-left', 'hdmi-right']), home, {});
  const pLeft = pair13.find(m => m.key === 'dp-left');
  const pMid = pair13.find(m => m.key === 'dp-mid');
  const pRight = pair13.find(m => m.key === 'hdmi-right');
  assert.strictEqual(pMid.enabled, false, 'Middle monitor must be disabled');
  assert.strictEqual(pLeft.rotation, 90, 'Left vertical monitor must preserve 90deg rotation');
  assert.strictEqual(pLeft.x + pLeft.width, pRight.x, 'Left and Right monitors must touch edge-to-edge with zero gap');
  assert.ok(pLeft.x < pRight.x, 'Left monitor must stay to the left of Right monitor');

  // Case B: Turn All 3 back on -> Middle monitor must restore at (0,0), Primary, 240Hz!
  const all3 = labDisplay._internal.buildOrderedComboPayload([mon1, mon2, mon3], new Set(['dp-left', 'dp-mid', 'hdmi-right']), home, {});
  const aLeft = all3.find(m => m.key === 'dp-left');
  const aMid = all3.find(m => m.key === 'dp-mid');
  const aRight = all3.find(m => m.key === 'hdmi-right');
  assert.strictEqual(aMid.isPrimary, true, 'Middle monitor must restore Primary status');
  assert.strictEqual(aMid.refreshHz, 240, 'Middle monitor must restore 240Hz refresh rate');
  assert.strictEqual(aMid.x, 0, 'Middle monitor must restore at x=0');
  assert.strictEqual(aLeft.x, -1440, 'Left vertical monitor must restore at x=-1440');
  assert.strictEqual(aRight.x, 1920, 'Right monitor must restore at x=1920');

  // Test FancyZones-style zone rect calculation on vertical monitor
  const vZones = labDisplay._internal.computeZonePixelRects({ x: -1440, y: -1319, width: 1440, height: 2560 }, 'rows-3', 8);
  assert.strictEqual(vZones.length, 3, 'rows-3 template must generate 3 vertical stacked zones');
  assert.ok(vZones[0].y < vZones[1].y && vZones[1].y < vZones[2].y, 'Vertical zones must stack top-to-bottom');

  // Test Shift+Drag FancyZones payload builder (auto-default portrait/landscape + custom labels)
  const watcherPayload = labDisplay._internal.buildZoneWatcherPayload([
    {
      key: 'dp-left',
      displayNumber: 1,
      friendlyName: 'HP 27xq',
      customLabel: 'Vertical',
      active: true,
      bounds: { x: -1440, y: -1319, width: 1440, height: 2560 },
      workArea: { x: -1440, y: -1319, width: 1440, height: 2512 }
    },
    {
      key: 'dp-mid',
      displayNumber: 2,
      friendlyName: 'LC27RG50',
      active: true,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 }
    }
  ]);
  assert.strictEqual(watcherPayload.monitors.length, 2, 'Active monitors must be included in zone-watcher config');
  assert.strictEqual(watcherPayload.monitors[0].displayLabel, 'Vertical', 'Zone overlay must show monitor custom label');
  assert.strictEqual(watcherPayload.monitors[0].templateId, 'rows-2', 'Portrait monitor without saved layout must default to rows-2');
  assert.strictEqual(watcherPayload.monitors[1].templateId, 'cols-2', 'Landscape monitor without saved layout must default to cols-2');

  const programCsSrc = fs.readFileSync(path.join(root, 'native', 'LabDisplayHelper', 'Program.cs'), 'utf8');
  assert.ok(programCsSrc.includes('case "zone-watcher":'), 'Native helper must expose zone-watcher command');
  assert.ok(programCsSrc.includes('SetWinEventHook('), 'Native helper must use OS SetWinEventHook for zero-idle Shift+Drag zones');
  assert.ok(programCsSrc.includes('IsResizeHitTestAtCursor'), 'Native helper must distinguish caption moves from border resizes via WM_NCHITTEST');
  assert.ok(programCsSrc.includes('_shiftLocked'), 'Native helper must support both Hold-Shift and Tap-Shift during drag');

  // Test tray favorite combos + favorite profiles formatting
  const db = require('../main/database');
  const traySrc = fs.readFileSync(path.join(root, 'main', 'tray.js'), 'utf8');
  assert.ok(traySrc.includes('getFavoriteCombos') && traySrc.includes('favoriteProfiles'), 'tray.js must surface starred combos and profiles directly in tray menu');

  const prevFavs = db.getSetting('labdisplay_favorite_combos');
  const prevMem = db.getSetting('labdisplay_monitor_memory');
  const prevHome = db.getSetting('labdisplay_home_layout');
  try {
    db.setSetting('labdisplay_favorite_combos', '[]');
    labDisplay._internal.syncMemoryAndEnrichDisplays([
      { ...mon1, friendlyName: 'HP 27xq', active: true },
      { ...mon2, friendlyName: 'LC27RG50', active: true },
      { ...mon3, friendlyName: 'Q27G42ZE', active: true }
    ]);
    await labDisplay.setMonitorLabel({ key: 'dp-left', label: 'Vertical' });
    await labDisplay.setMonitorLabel({ key: 'dp-mid', label: 'Gaming' });
    const added = await labDisplay.toggleFavoriteCombo({ keys: ['dp-mid', 'dp-left'], label: '1 + 2' });
    assert.strictEqual(added.starred, true, 'toggleFavoriteCombo must star new combo');
    assert.strictEqual(added.favoriteCombos.length, 1, 'Favorite combo must persist');
    const trayLabel = labDisplay.formatFavoriteComboLabel(added.favoriteCombos[0]);
    assert.strictEqual(trayLabel, '1·Vertical + 2·Gaming', 'Tray favorite label must include slot order and custom labels');
    const removed = await labDisplay.toggleFavoriteCombo({ keys: ['dp-left', 'dp-mid'] });
    assert.strictEqual(removed.starred, false, 'toggleFavoriteCombo must unstar canonical key set regardless of key order');
    assert.strictEqual(removed.favoriteCombos.length, 0, 'Unstarred combo must be removed');
  } finally {
    db.setSetting('labdisplay_favorite_combos', prevFavs || '[]');
    db.setSetting('labdisplay_monitor_memory', prevMem || '{}');
    db.setSetting('labdisplay_home_layout', prevHome || '{}');
  }

  // Test custom monitor label persistence across OFF/ON & enrichment
  const prevMem2 = db.getSetting('labdisplay_monitor_memory');
  const prevHome2 = db.getSetting('labdisplay_home_layout');
  try {
    await labDisplay.setMonitorLabel({ key: 'dp-left', label: '  Left Vertical\n ' });
    await labDisplay.setMonitorLabel({ key: 'dp-mid', label: 'Main 240Hz' });
    const enriched = labDisplay._internal.syncMemoryAndEnrichDisplays([
      { ...mon1, friendlyName: 'HP 27xq', active: false },
      { ...mon2, friendlyName: 'LC27RG50', active: true },
      { ...mon3, friendlyName: 'Q27G42ZE', active: true }
    ]);
    const eLeft = enriched.find(d => d.key === 'dp-left');
    const eMid = enriched.find(d => d.key === 'dp-mid');
    assert.strictEqual(eLeft.customLabel, 'Left Vertical', 'Custom label must attach to inactive monitor');
    assert.strictEqual(eLeft.displayLabel, 'Left Vertical', 'displayLabel must prefer custom label');
    assert.strictEqual(eLeft.friendlyName, 'HP 27xq', 'Hardware friendlyName must stay intact');
    assert.strictEqual(eMid.customLabel, 'Main 240Hz', 'Custom label must attach to active monitor');

    await labDisplay.setMonitorLabel({ key: 'dp-left', label: '' });
    const cleared = labDisplay._internal.syncMemoryAndEnrichDisplays([{ ...mon1, friendlyName: 'HP 27xq', active: false }]);
    assert.strictEqual(cleared[0].customLabel, '', 'Blank label must clear customLabel');
    assert.strictEqual(cleared[0].displayLabel, 'HP 27xq', 'displayLabel must fall back to hardware friendlyName');
  } finally {
    db.setSetting('labdisplay_monitor_memory', prevMem2 || '{}');
    db.setSetting('labdisplay_home_layout', prevHome2 || '{}');
  }
  console.log('[PASS] Safety, 3-monitor combo memory (240Hz/90deg/order), custom monitor labels, and FancyZones layout math verified');

  console.log('LabDisplay verification suite passed!');
}

main().catch(err => {
  console.error('LabDisplay verification failed:', err);
  process.exit(1);
});
