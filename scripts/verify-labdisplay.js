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
    'labdisplay:saveProfile',
    'labdisplay:deleteProfile',
    'labdisplay:applyProfile',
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
  console.log('[PASS] IPC contract & UI integration verified');

  // Verify safety guard in labDisplay.js without requiring Electron runtime
  const labDisplaySrc = fs.readFileSync(path.join(root, 'main', 'labDisplay.js'), 'utf8');
  assert.ok(labDisplaySrc.includes('At least one monitor must remain enabled.'), 'Safety guard must prevent disabling all monitors');
  assert.ok(labDisplaySrc.includes('AUTO_REVERT_MS = 15000'), '15-second auto-revert safety timeout must be configured');
  assert.ok(labDisplaySrc.includes('powerSaveBlocker'), 'Awake feature must use Electron powerSaveBlocker');
  console.log('[PASS] Safety & zero-overhead invariants verified');

  console.log('LabDisplay verification suite passed!');
}

main().catch(err => {
  console.error('LabDisplay verification failed:', err);
  process.exit(1);
});
