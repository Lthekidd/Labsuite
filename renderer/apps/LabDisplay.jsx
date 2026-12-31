import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react/ArrowsClockwise';
import { Check } from '@phosphor-icons/react/Check';
import { CheckCircle } from '@phosphor-icons/react/CheckCircle';
import { Coffee } from '@phosphor-icons/react/Coffee';
import { Copy } from '@phosphor-icons/react/Copy';
import { Crown } from '@phosphor-icons/react/Crown';
import { Desktop } from '@phosphor-icons/react/Desktop';
import { Eyedropper } from '@phosphor-icons/react/Eyedropper';
import { Eye } from '@phosphor-icons/react/Eye';
import { FloppyDisk } from '@phosphor-icons/react/FloppyDisk';
import { Gauge } from '@phosphor-icons/react/Gauge';
import { Keyboard } from '@phosphor-icons/react/Keyboard';
import { Layout } from '@phosphor-icons/react/Layout';
import { Lightning } from '@phosphor-icons/react/Lightning';
import { Monitor } from '@phosphor-icons/react/Monitor';
import { Moon } from '@phosphor-icons/react/Moon';
import { Mouse } from '@phosphor-icons/react/Mouse';
import { PencilSimple } from '@phosphor-icons/react/PencilSimple';
import { Plus } from '@phosphor-icons/react/Plus';
import { Power } from '@phosphor-icons/react/Power';
import { PushPin } from '@phosphor-icons/react/PushPin';
import { Sliders } from '@phosphor-icons/react/Sliders';
import { Sparkle } from '@phosphor-icons/react/Sparkle';
import { Star } from '@phosphor-icons/react/Star';
import { Sun } from '@phosphor-icons/react/Sun';
import { Trash } from '@phosphor-icons/react/Trash';
import { Warning } from '@phosphor-icons/react/Warning';
import { X } from '@phosphor-icons/react/X';
import AppIcon from '../AppIcon';

const ipcRenderer = window.electron?.ipcRenderer;

const PNP_BRANDS = {
  ACI: 'ASUS',
  ACR: 'Acer',
  AOC: 'AOC',
  AUS: 'ASUS',
  BNQ: 'BenQ',
  DEL: 'Dell',
  ENC: 'EIZO',
  GIG: 'Gigabyte',
  GSM: 'LG Electronics',
  HPN: 'HP',
  HWP: 'HP',
  IVM: 'Iiyama',
  LEN: 'Lenovo',
  LGD: 'LG Display',
  MSI: 'MSI',
  NEC: 'NEC',
  PHL: 'Philips',
  SAM: 'Samsung',
  SEC: 'Samsung',
  SPT: 'Sceptre',
  SNY: 'Sony',
  VSC: 'ViewSonic'
};

const INPUT_SOURCES = [
  { vcp: 15, label: 'DisplayPort 1' },
  { vcp: 16, label: 'DisplayPort 2' },
  { vcp: 17, label: 'HDMI 1' },
  { vcp: 18, label: 'HDMI 2' },
  { vcp: 27, label: 'USB-C / DP Alt' },
  { vcp: 3, label: 'DVI' },
  { vcp: 1, label: 'VGA' }
];

const HOTKEY_PRESETS = ['Ctrl+Alt+1', 'Ctrl+Alt+2', 'Ctrl+Alt+3', 'Ctrl+Alt+4', 'Ctrl+Shift+1', 'Ctrl+Shift+2'];

const cardStyle = {
  background: 'var(--bg-panel)',
  border: '1px solid var(--border-color)',
  borderRadius: '14px',
  padding: '18px'
};

const subCardStyle = {
  background: 'rgba(0, 0, 0, 0.22)',
  border: '1px solid var(--border-color)',
  borderRadius: '10px',
  padding: '12px'
};

const pillBtnStyle = (active) => ({
  height: '32px',
  padding: '0 12px',
  borderRadius: '999px',
  border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
  background: active ? 'var(--accent-primary-alpha)' : 'rgba(0, 0, 0, 0.22)',
  color: active ? 'var(--text-secondary)' : 'var(--text-muted)',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 700,
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  transition: 'all 0.14s ease'
});

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatAspect(w, h) {
  if (!w || !h) return '—';
  const d = gcd(w, h);
  let aw = Math.round(w / d);
  let ah = Math.round(h / d);
  if (aw === 8 && ah === 5) { aw = 16; ah = 10; }
  if (aw === 64 && ah === 27) { aw = 21; ah = 9; }
  return `${aw}:${ah}`;
}

function formatDurationMs(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

function getMonitorDisplayName(mon) {
  const custom = String(mon?.customLabel || '').trim();
  return custom || mon?.friendlyName || 'Display';
}

function buildQuickCombos(displays) {
  if (!Array.isArray(displays) || displays.length < 2 || displays.length > 4) return [];
  const combos = [];
  const n = displays.length;
  // Generate non-empty subsets ordered by size descending (All first, then N-1 subsets, then singles)
  for (let mask = (1 << n) - 1; mask >= 1; mask--) {
    const picked = [];
    for (let i = 0; i < n; i++) {
      if ((mask & (1 << i)) !== 0) picked.push(displays[i]);
    }
    combos.push(picked);
  }
  combos.sort((a, b) => b.length - a.length);
  return combos.map(items => {
    const nums = items.map(d => d.displayNumber).join(' + ');
    const anyLabeled = items.some(d => Boolean(String(d.customLabel || '').trim()));
    const label = items.length === n
      ? `All ${n} (${nums})`
      : items.length === 1
        ? (items[0].customLabel ? `#${items[0].displayNumber} ${items[0].customLabel} Only` : `Display ${items[0].displayNumber} Only`)
        : anyLabeled
          ? items.map(d => (d.customLabel ? `${d.displayNumber}·${d.customLabel}` : `${d.displayNumber}`)).join(' + ')
          : `Displays ${nums}`;
    const tooltip = items.map(d => `#${d.displayNumber} ${getMonitorDisplayName(d)}`).join(' + ');
    return {
      id: items.map(d => d.key).join('|'),
      label,
      tooltip,
      keys: items.map(d => d.key),
      count: items.length
    };
  });
}

function buildDraftFromDisplays(displays) {
  return (displays || []).map(d => {
    const w = d.bounds?.width || d.edid?.nativeWidth || 1920;
    const h = d.bounds?.height || d.edid?.nativeHeight || 1080;
    const isPortraitRot = d.rotation === 90 || d.rotation === 270;
    return {
      key: d.key,
      displayNumber: d.displayNumber,
      friendlyName: d.friendlyName,
      customLabel: d.customLabel || '',
      displayLabel: d.displayLabel || d.customLabel || d.friendlyName,
      outputTechnology: d.outputTechnology,
      enabled: Boolean(d.active),
      isPrimary: Boolean(d.isPrimary),
      x: d.bounds?.x || 0,
      y: d.bounds?.y || 0,
      width: w,
      height: h,
      sourceWidth: d.sourceWidth || (isPortraitRot ? h : w),
      sourceHeight: d.sourceHeight || (isPortraitRot ? w : h),
      refreshHz: d.refreshRateHz || 60,
      refreshNumerator: d.refreshNumerator || 0,
      refreshDenominator: d.refreshDenominator || 0,
      rotation: d.rotation || 0,
      dpiPercent: d.dpiPercent || 100
    };
  });
}

function recordShortcutString(e) {
  e.preventDefault();
  e.stopPropagation();
  const key = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (parts.length === 0) return null;
  const normalizedKey = key.length === 1 ? key.toUpperCase() : key;
  parts.push(normalizedKey);
  return parts.join('+');
}

export default function LabDisplay({ active = true }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [subTab, setSubTab] = useState('topology');
  const [selectedKey, setSelectedKey] = useState('');

  // Draft layout editing
  const [draft, setDraft] = useState([]);
  const [draftDirty, setDraftDirty] = useState(false);
  const dragRef = useRef(null);
  const canvasRef = useRef(null);

  // Profile creation modal/panel
  const [profileFormOpen, setProfileFormOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileHotkey, setProfileHotkey] = useState('');
  const [profileRestoreWindows, setProfileRestoreWindows] = useState(true);

  // Inspector mode editor state
  const [editWidth, setEditWidth] = useState(1920);
  const [editHeight, setEditHeight] = useState(1080);
  const [editHz, setEditHz] = useState(60);
  const [editDpi, setEditDpi] = useState(100);
  const [editRotation, setEditRotation] = useState(0);

  // Live countdown tickers for Revert & Awake
  const [nowTs, setNowTs] = useState(Date.now());
  const [copiedHex, setCopiedHex] = useState('');

  // Local slider states for smooth dragging before commit
  const [ddcValues, setDdcValues] = useState({});
  const [syncBrightness, setSyncBrightness] = useState(75);
  const [gammaDrafts, setGammaDrafts] = useState({});
  const [openWindows, setOpenWindows] = useState([]);
  const [activeZoneIdx, setActiveZoneIdx] = useState(0);
  const [editingLabelKey, setEditingLabelKey] = useState('');
  const [editingLabelValue, setEditingLabelValue] = useState('');
  const sliderTimersRef = useRef({});

  const showNotice = useCallback((msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(prev => (prev === msg ? '' : prev)), 3500);
  }, []);

  const syncLocalFromState = useCallback((nextState, resetDraft = true) => {
    if (!nextState) return;
    setState(nextState);
    const displays = nextState.displays || [];
    if (resetDraft) {
      setDraft(buildDraftFromDisplays(displays));
      setDraftDirty(false);
    }
    setSelectedKey(prev => {
      if (prev && displays.some(d => d.key === prev)) return prev;
      return displays[0]?.key || '';
    });

    const nextDdc = {};
    for (const d of displays) {
      nextDdc[d.key] = {
        brightness: d.ddc?.brightness ?? 75,
        contrast: d.ddc?.contrast ?? 50
      };
    }
    setDdcValues(nextDdc);
    if (nextState.gammaStates) {
      setGammaDrafts(nextState.gammaStates);
    }
  }, []);

  const refreshOpenWindows = useCallback(async () => {
    try {
      const res = await ipcRenderer?.invoke('labdisplay:getWindows');
      if (Array.isArray(res?.windows)) setOpenWindows(res.windows);
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (active && subTab === 'zones') {
      refreshOpenWindows();
    }
  }, [active, subTab, refreshOpenWindows]);

  const refreshState = useCallback(async ({ force = true } = {}) => {
    try {
      setError('');
      const res = await ipcRenderer?.invoke('labdisplay:getState', { refresh: force });
      syncLocalFromState(res, true);
    } catch (err) {
      setError(err.message || 'Failed to inspect displays.');
    } finally {
      setLoading(false);
    }
  }, [syncLocalFromState]);

  useEffect(() => {
    if (!active) return undefined;
    setLoading(prev => (!state ? true : prev));
    refreshState({ force: true });

    const handleStateChanged = (_event, payload) => {
      if (payload?.colorPicked) {
        showNotice(`Copied ${payload.colorPicked.hex} to clipboard`);
      }
      if (payload?.hardwareDisplayEvent || payload?.topologyChanged || payload?.reverted || payload?.confirmed) {
        refreshState({ force: true });
      } else if (payload?.labelChanged || payload?.favoritesChanged) {
        ipcRenderer?.invoke('labdisplay:getState', { refresh: false }).then(next => {
          if (next) syncLocalFromState(next, false);
        }).catch(() => {});
      } else {
        setState(prev => prev ? {
          ...prev,
          awake: payload?.awake ?? prev.awake,
          pendingRevert: payload?.pendingRevert !== undefined ? payload.pendingRevert : prev.pendingRevert,
          recentColors: payload?.recentColors ?? prev.recentColors,
          gammaStates: payload?.gammaStates ?? prev.gammaStates,
          hasWindowSnapshot: payload?.hasWindowSnapshot ?? prev.hasWindowSnapshot
        } : prev);
      }
    };

    ipcRenderer?.on('labdisplay:stateChanged', handleStateChanged);
    return () => {
      ipcRenderer?.removeListener('labdisplay:stateChanged', handleStateChanged);
    };
  }, [active, refreshState, showNotice]);

  // Countdown tick ONLY when a timer is actually running (0% idle overhead otherwise)
  const hasActiveCountdown = Boolean(state?.pendingRevert || state?.awake?.expiresAt);
  useEffect(() => {
    if (!active || !hasActiveCountdown) return undefined;
    const id = setInterval(() => setNowTs(Date.now()), 250);
    return () => clearInterval(id);
  }, [active, hasActiveCountdown]);

  const displays = state?.displays || [];
  const selectedDisplay = useMemo(
    () => displays.find(d => d.key === selectedKey) || displays[0] || null,
    [displays, selectedKey]
  );

  // Sync Inspector mode form when selected display changes
  useEffect(() => {
    if (!selectedDisplay) return;
    const isPortraitRot = selectedDisplay.rotation === 90 || selectedDisplay.rotation === 270;
    const fallbackW = selectedDisplay.bounds?.width || selectedDisplay.edid?.nativeWidth || 1920;
    const fallbackH = selectedDisplay.bounds?.height || selectedDisplay.edid?.nativeHeight || 1080;
    setEditWidth(selectedDisplay.sourceWidth || (isPortraitRot ? fallbackH : fallbackW));
    setEditHeight(selectedDisplay.sourceHeight || (isPortraitRot ? fallbackW : fallbackH));
    setEditHz(Math.round(selectedDisplay.refreshRateHz || 60));
    setEditDpi(selectedDisplay.dpiPercent || 100);
    setEditRotation(selectedDisplay.rotation || 0);
  }, [selectedDisplay]);

  const quickCombos = useMemo(() => buildQuickCombos(displays), [displays]);

  const currentComboId = useMemo(() => {
    return displays.filter(d => d.active).map(d => d.key).join('|');
  }, [displays]);

  const favoriteComboIdSet = useMemo(() => {
    return new Set(
      (state?.favoriteCombos || []).map(f =>
        (Array.isArray(f?.keys) ? f.keys : [])
          .map(k => String(k || '').trim().toLowerCase())
          .filter(Boolean)
          .sort()
          .join('|')
      )
    );
  }, [state?.favoriteCombos]);

  // ── Draft Manipulation ──────────────────────────────────────────────────────

  const toggleDraftMonitor = (key) => {
    setDraft(prev => {
      const target = prev.find(m => m.key === key);
      if (!target) return prev;
      const activeOthers = prev.filter(m => m.enabled && m.key !== key);
      if (target.enabled && activeOthers.length === 0) {
        setError('At least one monitor must stay enabled.');
        return prev;
      }
      setError('');
      let maxRight = 0;
      for (const m of activeOthers) {
        maxRight = Math.max(maxRight, m.x + m.width);
      }

      const turningOn = !target.enabled;
      return prev.map(m => {
        if (m.key !== key) {
          if (!turningOn && target.isPrimary && m.key === activeOthers[0]?.key) {
            return { ...m, isPrimary: true };
          }
          return m;
        }
        if (turningOn) {
          return {
            ...m,
            enabled: true,
            x: maxRight,
            y: 0,
            isPrimary: activeOthers.length === 0
          };
        }
        return { ...m, enabled: false, isPrimary: false };
      });
    });
    setDraftDirty(true);
  };

  const setDraftPrimary = (key) => {
    setDraft(prev => {
      const chosen = prev.find(m => m.key === key && m.enabled);
      if (!chosen) return prev;
      return prev.map(m => ({ ...m, isPrimary: m.key === key }));
    });
    setDraftDirty(true);
  };

  const rotateDraftMonitor = (key) => {
    setDraft(prev => prev.map(m => {
      if (m.key !== key) return m;
      const nextRot = (m.rotation + 90) % 360;
      const swap = (m.rotation % 180) !== (nextRot % 180);
      return {
        ...m,
        rotation: nextRot,
        width: swap ? m.height : m.width,
        height: swap ? m.width : m.height
      };
    }));
    setDraftDirty(true);
  };

  // ── Canvas Layout Geometry & Dragging ───────────────────────────────────────

  const activeDraftMonitors = useMemo(() => draft.filter(m => m.enabled), [draft]);
  const disabledDraftMonitors = useMemo(() => draft.filter(m => !m.enabled), [draft]);

  const canvasTransform = useMemo(() => {
    if (activeDraftMonitors.length === 0) {
      return { centerX: 0, centerY: 0, scale: 0.1 };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const m of activeDraftMonitors) {
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + m.width);
      maxY = Math.max(maxY, m.y + m.height);
    }
    const spanW = Math.max(1200, maxX - minX);
    const spanH = Math.max(800, maxY - minY);
    const viewW = 720;
    const viewH = 260;
    const scale = Math.min(viewW / spanW, viewH / spanH, 0.14);
    return {
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      scale
    };
  }, [activeDraftMonitors]);

  const handleCanvasPointerDown = (e, mon) => {
    e.stopPropagation();
    setSelectedKey(mon.key);
    dragRef.current = {
      key: mon.key,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: mon.x,
      origY: mon.y,
      scale: canvasTransform.scale
    };
  };

  useEffect(() => {
    const onMove = (e) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = Math.round((e.clientX - drag.startClientX) / drag.scale);
      const dy = Math.round((e.clientY - drag.startClientY) / drag.scale);
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;

      setDraft(prev => {
        const self = prev.find(m => m.key === drag.key);
        if (!self) return prev;
        let nx = drag.origX + dx;
        let ny = drag.origY + dy;

        // Magnetic snapping against other enabled monitors
        const SNAP = 90;
        for (const other of prev) {
          if (!other.enabled || other.key === drag.key) continue;
          if (Math.abs(nx - (other.x + other.width)) < SNAP) nx = other.x + other.width;
          else if (Math.abs((nx + self.width) - other.x) < SNAP) nx = other.x - self.width;
          else if (Math.abs(nx - other.x) < SNAP) nx = other.x;

          if (Math.abs(ny - (other.y + other.height)) < SNAP) ny = other.y + other.height;
          else if (Math.abs((ny + self.height) - other.y) < SNAP) ny = other.y - self.height;
          else if (Math.abs(ny - other.y) < SNAP) ny = other.y;
        }

        return prev.map(m => (m.key === drag.key ? { ...m, x: nx, y: ny } : m));
      });
      setDraftDirty(true);
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  // ── Actions ─────────────────────────────────────────────────────────────────

  const handleApplyDraft = async () => {
    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke('labdisplay:applyTopology', {
        monitors: draft,
        requireConfirm: true,
        shouldUpdateHome: draft.every(m => m.enabled)
      });
      syncLocalFromState(next, true);
      showNotice('Display topology updated. Confirm within 15 seconds to keep changes.');
    } catch (err) {
      setError(err.message || 'Failed to apply display topology.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMonitorPower = async (key) => {
    const target = displays.find(d => d.key === key);
    if (!target) return;
    const activeKeys = displays.filter(d => d.active).map(d => d.key);
    const nextKeys = target.active
      ? activeKeys.filter(k => k !== key)
      : [...activeKeys, key];

    if (nextKeys.length === 0) {
      setError('At least one monitor must stay enabled.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke('labdisplay:applyCombo', {
        keys: nextKeys,
        requireConfirm: true
      });
      syncLocalFromState(next, true);
      showNotice(`${target.active ? 'Turned off' : 'Turned on'} #${target.displayNumber} (${target.friendlyName}). Confirm within 15s to keep.`);
    } catch (err) {
      setError(err.message || 'Failed to toggle monitor power.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCombo = async (combo) => {
    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke('labdisplay:applyCombo', {
        keys: combo.keys,
        requireConfirm: true
      });
      syncLocalFromState(next, true);
      showNotice(`Switched to "${combo.label}". Confirm within 15s to keep.`);
    } catch (err) {
      setError(err.message || 'Failed to switch monitor combination.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevert = async (confirm) => {
    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke(confirm ? 'labdisplay:confirmTopology' : 'labdisplay:revertTopology');
      syncLocalFromState(next, true);
      showNotice(confirm ? 'Display configuration confirmed.' : 'Reverted to previous display layout.');
    } catch (err) {
      setError(err.message || 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!profileName.trim()) {
      setError('Enter a profile name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke('labdisplay:saveProfile', {
        name: profileName.trim(),
        hotkey: profileHotkey.trim(),
        restoreWindows: profileRestoreWindows,
        captureWindows: true,
        monitors: draftDirty ? draft : null
      });
      syncLocalFromState(next, false);
      setProfileFormOpen(false);
      setProfileName('');
      setProfileHotkey('');
      showNotice('Display profile saved.');
    } catch (err) {
      setError(err.message || 'Failed to save profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyProfile = async (profile) => {
    setBusy(true);
    setError('');
    try {
      const next = await ipcRenderer?.invoke('labdisplay:applyProfile', { id: profile.id });
      syncLocalFromState(next, true);
      showNotice(`Applied profile "${profile.name}".`);
    } catch (err) {
      setError(err.message || 'Failed to apply profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProfile = async (profile) => {
    if (!window.confirm(`Delete display profile "${profile.name}"?`)) return;
    setBusy(true);
    try {
      const next = await ipcRenderer?.invoke('labdisplay:deleteProfile', { id: profile.id });
      syncLocalFromState(next, false);
    } catch (err) {
      setError(err.message || 'Failed to delete profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplySelectedMode = async (override = {}) => {
    if (!selectedDisplay) return;
    setBusy(true);
    setError('');
    try {
      const w = override.width ?? editWidth;
      const h = override.height ?? editHeight;
      const hz = override.hz ?? editHz;
      const dpi = override.dpi ?? editDpi;
      const rot = override.rotation ?? editRotation;
      const isPortraitRot = Number(rot) === 90 || Number(rot) === 270;
      const desktopW = isPortraitRot ? Math.min(Number(w), Number(h)) : Number(w);
      const desktopH = isPortraitRot ? Math.max(Number(w), Number(h)) : Number(h);

      const updatedMonitors = draft.map(m => {
        if (m.key !== selectedDisplay.key) return m;
        return {
          ...m,
          enabled: true,
          width: desktopW,
          height: desktopH,
          sourceWidth: Number(w),
          sourceHeight: Number(h),
          refreshHz: Number(hz),
          refreshNumerator: 0,
          refreshDenominator: 0,
          dpiPercent: Number(dpi),
          rotation: Number(rot)
        };
      });

      const next = await ipcRenderer?.invoke('labdisplay:applyTopology', {
        monitors: updatedMonitors,
        requireConfirm: true
      });
      syncLocalFromState(next, true);
      showNotice(`Updated Display ${selectedDisplay.displayNumber} (${w}×${h} @ ${hz}Hz).`);
    } catch (err) {
      setError(err.message || 'Failed to apply monitor settings.');
    } finally {
      setBusy(false);
    }
  };

  const scheduleSliderCommit = useCallback((timerKey, fn, delayMs = 110) => {
    if (sliderTimersRef.current[timerKey]) {
      clearTimeout(sliderTimersRef.current[timerKey]);
    }
    sliderTimersRef.current[timerKey] = setTimeout(() => {
      delete sliderTimersRef.current[timerKey];
      fn();
    }, delayMs);
  }, []);

  const handleSetBrightness = (key, value) => {
    setDdcValues(prev => ({ ...prev, [key]: { ...(prev[key] || {}), brightness: value } }));
    scheduleSliderCommit(`b:${key}`, async () => {
      try {
        await ipcRenderer?.invoke('labdisplay:setBrightness', { key, value });
      } catch (err) {
        setError(err.message || 'Failed to adjust monitor brightness.');
      }
    });
  };

  const handleSyncAllBrightness = (value, immediate = false) => {
    setSyncBrightness(value);
    const activeDdc = displays.filter(d => d.active && d.ddc?.supported);
    for (const d of activeDdc) {
      setDdcValues(prev => ({ ...prev, [d.key]: { ...(prev[d.key] || {}), brightness: value } }));
    }
    scheduleSliderCommit('b:syncAll', async () => {
      await Promise.all(
        activeDdc.map(d => ipcRenderer?.invoke('labdisplay:setBrightness', { key: d.key, value }).catch(() => {}))
      );
    }, immediate ? 0 : 120);
  };

  const handleSetContrast = (key, value) => {
    setDdcValues(prev => ({ ...prev, [key]: { ...(prev[key] || {}), contrast: value } }));
    scheduleSliderCommit(`c:${key}`, async () => {
      try {
        await ipcRenderer?.invoke('labdisplay:setContrast', { key, value });
      } catch (err) {
        setError(err.message || 'Failed to adjust monitor contrast.');
      }
    });
  };

  const handleSetInput = async (key, vcp) => {
    try {
      await ipcRenderer?.invoke('labdisplay:setInputSource', { key, vcp });
      showNotice('Input source switch command sent.');
    } catch (err) {
      setError(err.message || 'Failed to switch input source.');
    }
  };

  const handleSetGamma = (gdiDeviceName, changes, reset = false) => {
    if (!gdiDeviceName) return;
    const prev = gammaDrafts[gdiDeviceName] || { brightness: 1, warmth: 0, gamma: 1 };
    const next = reset ? { brightness: 1, warmth: 0, gamma: 1 } : { ...prev, ...changes };
    setGammaDrafts(g => ({ ...g, [gdiDeviceName]: next }));
    scheduleSliderCommit(`g:${gdiDeviceName}`, async () => {
      try {
        await ipcRenderer?.invoke('labdisplay:setGamma', {
          gdiDeviceName,
          brightness: next.brightness,
          warmth: next.warmth,
          gamma: next.gamma,
          reset
        });
        if (reset) showNotice(`Reset color ramp on ${gdiDeviceName}.`);
      } catch (err) {
        setError(err.message || 'Failed to set color ramp.');
      }
    }, reset ? 0 : 80);
  };

  const handleAwake = async (mode, durationMinutes = 0) => {
    try {
      const awake = await ipcRenderer?.invoke('labdisplay:setAwake', { mode, durationMinutes });
      setState(prev => prev ? { ...prev, awake } : prev);
      showNotice(mode === 'off' ? 'Awake disabled.' : `Awake active (${mode === 'display' ? 'Keep Screen On' : 'System Awake'}).`);
    } catch (err) {
      setError(err.message || 'Failed to update Awake mode.');
    }
  };

  const handleUpdateSetting = async (updates) => {
    try {
      const settings = await ipcRenderer?.invoke('labdisplay:updateSettings', { updates });
      setState(prev => prev ? { ...prev, settings } : prev);
      showNotice('Preferences saved.');
    } catch (err) {
      setError(err.message || 'Failed to save settings.');
    }
  };

  const startEditingLabel = (mon) => {
    if (!mon?.key) return;
    setEditingLabelKey(mon.key);
    setEditingLabelValue(mon.customLabel || '');
  };

  const handleSaveMonitorLabel = async (key, nextLabel) => {
    try {
      setError('');
      const clean = String(nextLabel || '').trim();
      const nextState = await ipcRenderer?.invoke('labdisplay:setMonitorLabel', { key, label: clean });
      if (nextState) {
        syncLocalFromState(nextState, false);
        const byKey = new Map((nextState.displays || []).map(d => [d.key, d]));
        setDraft(prev => prev.map(m => {
          const updated = byKey.get(m.key);
          return updated ? { ...m, customLabel: updated.customLabel || '', displayLabel: getMonitorDisplayName(updated) } : m;
        }));
      }
      setEditingLabelKey('');
      setEditingLabelValue('');
      showNotice(clean ? `Labeled monitor as "${clean}".` : 'Cleared custom monitor label.');
    } catch (err) {
      setError(err.message || 'Failed to save monitor label.');
    }
  };

  const handleToggleFavoriteCombo = async (combo) => {
    try {
      setError('');
      const res = await ipcRenderer?.invoke('labdisplay:toggleFavoriteCombo', { keys: combo.keys, label: combo.label });
      setState(prev => prev ? { ...prev, favoriteCombos: res?.favoriteCombos || [] } : prev);
      showNotice(res?.starred ? `Pinned "${combo.label}" to taskbar tray menu.` : `Removed "${combo.label}" from taskbar tray.`);
    } catch (err) {
      setError(err.message || 'Failed to update tray favorites.');
    }
  };

  const handleToggleFavoriteProfile = async (profile) => {
    try {
      setError('');
      const res = await ipcRenderer?.invoke('labdisplay:toggleFavoriteProfile', { id: profile.id });
      setState(prev => prev ? { ...prev, profiles: res?.profiles || prev.profiles } : prev);
      showNotice(res?.favorite ? `Pinned "${profile.name}" to taskbar tray menu.` : `Removed "${profile.name}" from taskbar tray.`);
    } catch (err) {
      setError(err.message || 'Failed to update profile favorite.');
    }
  };

  if (loading && !state) {
    return (
      <div style={{ padding: '40px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div className="loading-spinner" />
        <span>Inspecting display topology, EDID panels, and DDC/CI capabilities…</span>
      </div>
    );
  }

  if (state && !state.supported) {
    return (
      <div style={{ padding: '40px', maxWidth: '720px', margin: '0 auto', color: 'var(--text-primary)' }}>
        <div style={cardStyle}>
          <h2 style={{ marginBottom: '8px' }}>LabDisplay requires Windows</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>
            Hardware monitor topology switching (CCD), DDC/CI brightness, EDID inspection, and window placement tools use Windows-native APIs.
          </p>
        </div>
      </div>
    );
  }

  const revertRemainingMs = state?.pendingRevert ? Math.max(0, state.pendingRevert.expiresAt - nowTs) : 0;
  const awakeRemainingMs = state?.awake?.expiresAt ? Math.max(0, state.awake.expiresAt - nowTs) : 0;
  const activeCount = displays.filter(d => d.active).length;

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: 'var(--text-primary)' }}>
      <div style={{ padding: '20px 28px 12px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-main)', flexShrink: 0 }}>
        <div style={{ maxWidth: '1260px', margin: '0 auto' }}>
          {/* ── Header ── */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '14px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              display: 'grid',
              placeItems: 'center'
            }}>
              <AppIcon appId="labdisplay" size={26} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '21px', fontWeight: 800, margin: 0 }}>LabDisplay</h1>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: '#34d399',
                  border: '1px solid rgba(16, 185, 129, 0.28)'
                }}>
                  0% Idle / Game-Safe
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: 'rgba(56, 189, 248, 0.12)',
                  color: '#38bdf8',
                  border: '1px solid rgba(56, 189, 248, 0.26)'
                }}>
                  {activeCount} / {displays.length} Active
                </span>
                {state?.awake?.mode && state.awake.mode !== 'off' && (
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: 'rgba(245, 158, 11, 0.15)',
                    color: '#fbbf24',
                    border: '1px solid rgba(245, 158, 11, 0.3)'
                  }}>
                    Awake {state.awake.expiresAt ? `(${formatDurationMs(awakeRemainingMs)})` : 'On'}
                  </span>
                )}
              </div>
              <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: '3px 0 0 0' }}>
                Multi-monitor topology switcher, EDID & signal telemetry, DDC/CI brightness, and PowerToys display utilities.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => ipcRenderer?.invoke('labdisplay:identify')}
              style={{ height: '34px', padding: '0 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Eye size={15} /> Identify
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={async () => {
                const res = await ipcRenderer?.invoke('labdisplay:gatherWindows');
                showNotice(`Moved ${res?.movedCount || 0} window(s) to primary monitor.`);
              }}
              style={{ height: '34px', padding: '0 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Layout size={15} /> Gather Windows
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => ipcRenderer?.invoke('labdisplay:startColorPicker')}
              style={{ height: '34px', padding: '0 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Eyedropper size={15} /> Pick Color
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => refreshState({ force: true })}
              style={{ height: '34px', padding: '0 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <ArrowsClockwise size={15} /> Refresh
            </button>
          </div>
        </div>

        {/* ── 15-Second Auto-Revert Safety Banner ── */}
        {state?.pendingRevert && (
          <div style={{
            marginBottom: '16px',
            padding: '14px 18px',
            borderRadius: '12px',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Warning size={22} color="#fbbf24" weight="fill" />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#fef3c7' }}>
                  Keep these display settings? Reverting in {Math.max(1, Math.ceil(revertRemainingMs / 1000))}s
                </div>
                <div style={{ fontSize: '12px', color: '#fde68a' }}>
                  If your screen looks wrong or unreachable, LabDisplay will automatically restore your previous layout.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => handleConfirmRevert(true)}
                style={{ height: '34px', padding: '0 16px', fontSize: '12.5px', fontWeight: 700 }}
              >
                <Check size={15} weight="bold" /> Keep Changes
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => handleConfirmRevert(false)}
                style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
              >
                Revert Now
              </button>
            </div>
          </div>
        )}

        {/* ── Alerts ── */}
        {error && (
          <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#fca5a5', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer' }}><X size={15} /></button>
          </div>
        )}
        {notice && (
          <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.32)', color: '#86efac', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle size={16} weight="fill" />
            <span>{notice}</span>
          </div>
        )}

        {/* ── Sub-Navigation ── */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" onClick={() => setSubTab('topology')} style={pillBtnStyle(subTab === 'topology')}>
            <Monitor size={15} /> Topology & Profiles
          </button>
          <button type="button" onClick={() => setSubTab('zones')} style={pillBtnStyle(subTab === 'zones')}>
            <Layout size={15} /> Zone Layouts
          </button>
          <button type="button" onClick={() => setSubTab('inspector')} style={pillBtnStyle(subTab === 'inspector')}>
            <Gauge size={15} /> Inspector & Modes
          </button>
          <button type="button" onClick={() => setSubTab('color')} style={pillBtnStyle(subTab === 'color')}>
            <Sun size={15} /> Brightness & Color
          </button>
          <button type="button" onClick={() => setSubTab('utilities')} style={pillBtnStyle(subTab === 'utilities')}>
            <Sparkle size={15} /> PowerToys & Utilities
          </button>
        </div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '18px 28px 28px' }}>
        <div style={{ maxWidth: '1260px', margin: '0 auto' }}>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 1: TOPOLOGY & PROFILES                                           */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {subTab === 'topology' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Visual Interactive Monitor Canvas */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Monitor Arrangement & Power</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Drag active monitors to align edges, toggle monitors ON/OFF individually, or lock your All-Monitors Home Layout.
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  {!draftDirty && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const next = await ipcRenderer?.invoke('labdisplay:saveHomeLayout', {});
                            syncLocalFromState(next, false);
                            showNotice('Locked current active layout (positions, 240Hz/Hz, rotation) as Home Layout.');
                          } catch (err) {
                            setError(err.message);
                          } finally { setBusy(false); }
                        }}
                        title="Save your current monitor order, coordinates, refresh rates, and rotation as the Home baseline"
                        style={{ height: '32px', padding: '0 11px', fontSize: '11.5px' }}
                      >
                        <FloppyDisk size={13} /> Lock Home Layout
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const next = await ipcRenderer?.invoke('labdisplay:restoreHomeLayout');
                            syncLocalFromState(next, true);
                            showNotice('Restored All-Monitors Home Layout.');
                          } catch (err) {
                            setError(err.message);
                          } finally { setBusy(false); }
                        }}
                        title="Re-enable all monitors in their exact saved Home Layout order & refresh rates"
                        style={{ height: '32px', padding: '0 11px', fontSize: '11.5px' }}
                      >
                        Restore All Home
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const next = await ipcRenderer?.invoke('labdisplay:renumberMonitors');
                            syncLocalFromState(next, true);
                            showNotice('Re-numbered displays 1 → N left-to-right.');
                          } catch (err) {
                            setError(err.message);
                          } finally { setBusy(false); }
                        }}
                        title="Assign stable display numbers 1, 2, 3 from left to right"
                        style={{ height: '32px', padding: '0 11px', fontSize: '11.5px' }}
                      >
                        # Left → Right
                      </button>
                    </>
                  )}
                  {draftDirty && (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={() => {
                          setDraft(buildDraftFromDisplays(displays));
                          setDraftDirty(false);
                        }}
                        style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={handleApplyDraft}
                        style={{ height: '34px', padding: '0 16px', fontSize: '12.5px', fontWeight: 700 }}
                      >
                        Apply Layout
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 2D Canvas */}
              <div
                ref={canvasRef}
                style={{
                  position: 'relative',
                  height: '290px',
                  width: '100%',
                  overflow: 'hidden',
                  borderRadius: '12px',
                  border: '1px solid var(--border-color)',
                  background: 'radial-gradient(circle at center, rgba(56, 189, 248, 0.05), rgba(0, 0, 0, 0.35))',
                  backgroundImage: 'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
                  backgroundSize: '28px 28px'
                }}
              >
                {activeDraftMonitors.map(mon => {
                  const leftExpr = `calc(50% + ${(mon.x - canvasTransform.centerX) * canvasTransform.scale}px)`;
                  const topExpr = `calc(50% + ${(mon.y - canvasTransform.centerY) * canvasTransform.scale}px)`;
                  const w = Math.max(52, mon.width * canvasTransform.scale);
                  const h = Math.max(52, mon.height * canvasTransform.scale);
                  const isSelected = mon.key === selectedKey;

                  return (
                    <div
                      key={mon.key}
                      onPointerDown={(e) => handleCanvasPointerDown(e, mon)}
                      style={{
                        position: 'absolute',
                        left: leftExpr,
                        top: topExpr,
                        width: `${w}px`,
                        height: `${h}px`,
                        borderRadius: '10px',
                        border: isSelected ? '2px solid #38bdf8' : mon.isPrimary ? '2px solid var(--accent-primary)' : '1px solid rgba(255,255,255,0.22)',
                        background: isSelected ? 'rgba(56, 189, 248, 0.16)' : 'rgba(15, 28, 25, 0.88)',
                        boxShadow: isSelected ? '0 0 0 3px rgba(56,189,248,0.18), 0 10px 24px rgba(0,0,0,0.4)' : '0 8px 20px rgba(0,0,0,0.35)',
                        cursor: 'grab',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '6px',
                        textAlign: 'center',
                        userSelect: 'none'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ fontSize: '18px', fontWeight: 900, color: '#f8fafc' }}>{mon.displayNumber}</span>
                        {mon.isPrimary && <Crown size={14} weight="fill" color="#fbbf24" title="Primary Monitor" />}
                      </div>
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-secondary)', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {getMonitorDisplayName(mon)}
                      </div>
                      <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {mon.customLabel ? `${mon.friendlyName} · ` : ''}{mon.width}×{mon.height} · {Math.round(mon.refreshHz || 60)}Hz
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Disabled Monitors Dock */}
              {disabledDraftMonitors.length > 0 && (
                <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '10px', border: '1px dashed var(--border-color)', background: 'rgba(0,0,0,0.16)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Disconnected / Off ({disabledDraftMonitors.length}):
                  </span>
                  {disabledDraftMonitors.map(mon => (
                    <button
                      key={mon.key}
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleMonitorPower(mon.key)}
                      style={{
                        padding: '5px 11px',
                        borderRadius: '8px',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                        background: 'rgba(56, 189, 248, 0.08)',
                        color: '#bae6fd',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <Power size={13} /> Turn On #{mon.displayNumber} ({getMonitorDisplayName(mon)})
                    </button>
                  ))}
                </div>
              )}

              {/* Per-Monitor Quick Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginTop: '14px' }}>
                {draft.map(mon => {
                  const full = displays.find(d => d.key === mon.key);
                  const isSelected = mon.key === selectedKey;
                  return (
                    <div
                      key={mon.key}
                      onClick={() => setSelectedKey(mon.key)}
                      style={{
                        ...subCardStyle,
                        borderColor: isSelected ? 'rgba(56, 189, 248, 0.5)' : 'var(--border-color)',
                        opacity: mon.enabled ? 1 : 0.72,
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            background: mon.enabled ? 'var(--accent-primary-alpha)' : 'rgba(255,255,255,0.06)',
                            color: mon.enabled ? 'var(--text-secondary)' : 'var(--text-muted)',
                            fontSize: '12px',
                            fontWeight: 800,
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0
                          }}>
                            {mon.displayNumber}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            {editingLabelKey === mon.key ? (
                              <form
                                onClick={e => e.stopPropagation()}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleSaveMonitorLabel(mon.key, editingLabelValue);
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  maxLength={48}
                                  value={editingLabelValue}
                                  onChange={e => setEditingLabelValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      e.stopPropagation();
                                      setEditingLabelKey('');
                                      setEditingLabelValue('');
                                    }
                                  }}
                                  placeholder={`Label (e.g. Vertical) or blank for ${mon.friendlyName}`}
                                  style={{
                                    width: '100%',
                                    minWidth: 0,
                                    height: '24px',
                                    padding: '0 7px',
                                    borderRadius: '6px',
                                    border: '1px solid var(--accent-primary)',
                                    background: 'rgba(0,0,0,0.4)',
                                    color: 'var(--text-primary)',
                                    fontSize: '12px',
                                    fontWeight: 600
                                  }}
                                />
                                <button
                                  type="submit"
                                  title="Save label (leave empty to reset)"
                                  style={{
                                    height: '24px',
                                    width: '24px',
                                    flexShrink: 0,
                                    borderRadius: '6px',
                                    border: '1px solid rgba(16,185,129,0.45)',
                                    background: 'rgba(16,185,129,0.16)',
                                    color: '#34d399',
                                    cursor: 'pointer',
                                    display: 'grid',
                                    placeItems: 'center'
                                  }}
                                >
                                  <Check size={12} weight="bold" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setEditingLabelKey(''); setEditingLabelValue(''); }}
                                  title="Cancel"
                                  style={{
                                    height: '24px',
                                    width: '24px',
                                    flexShrink: 0,
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-color)',
                                    background: 'rgba(255,255,255,0.05)',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    display: 'grid',
                                    placeItems: 'center'
                                  }}
                                >
                                  <X size={12} />
                                </button>
                              </form>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                <div style={{ fontSize: '13px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {getMonitorDisplayName(mon)}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); startEditingLabel(mon); }}
                                  title={mon.customLabel ? `Rename "${mon.customLabel}" (${mon.friendlyName})` : `Give "${mon.friendlyName}" a custom label`}
                                  style={{
                                    width: '20px',
                                    height: '20px',
                                    flexShrink: 0,
                                    borderRadius: '5px',
                                    border: '1px solid transparent',
                                    background: 'transparent',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    display: 'grid',
                                    placeItems: 'center'
                                  }}
                                >
                                  <PencilSimple size={12} />
                                </button>
                              </div>
                            )}
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {mon.customLabel ? `${mon.friendlyName} · ` : ''}{mon.outputTechnology} · {mon.width}×{mon.height} @ {Math.round(mon.refreshHz || 60)}Hz
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => { e.stopPropagation(); handleToggleMonitorPower(mon.key); }}
                          title={mon.enabled ? 'Turn off / disconnect this display' : 'Turn on this display'}
                          style={{
                            height: '28px',
                            padding: '0 10px',
                            borderRadius: '999px',
                            border: mon.enabled ? '1px solid rgba(16,185,129,0.4)' : '1px solid var(--border-color)',
                            background: mon.enabled ? 'rgba(16,185,129,0.18)' : 'rgba(255,255,255,0.05)',
                            color: mon.enabled ? '#34d399' : 'var(--text-muted)',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Power size={12} weight="bold" /> {mon.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                        {mon.enabled && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDraftPrimary(mon.key); }}
                            style={{
                              fontSize: '11px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: mon.isPrimary ? '1px solid rgba(251,191,36,0.45)' : '1px solid var(--border-color)',
                              background: mon.isPrimary ? 'rgba(251,191,36,0.14)' : 'transparent',
                              color: mon.isPrimary ? '#fbbf24' : 'var(--text-secondary)',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontWeight: 600
                            }}
                          >
                            <Crown size={11} weight={mon.isPrimary ? 'fill' : 'regular'} /> {mon.isPrimary ? 'Primary' : 'Make Primary'}
                          </button>
                        )}
                        {mon.enabled && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); rotateDraftMonitor(mon.key); }}
                            style={{
                              fontSize: '11px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: '1px solid var(--border-color)',
                              background: 'transparent',
                              color: 'var(--text-secondary)',
                              cursor: 'pointer',
                              fontWeight: 600
                            }}
                          >
                            {mon.rotation}° Rotate
                          </button>
                        )}
                        {full?.hdr?.enabled && (
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd' }}>HDR</span>
                        )}
                        {(mon.rotation === 90 || mon.rotation === 270 || mon.height > mon.width) && (
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc' }}>Portrait</span>
                        )}
                        {mon.enabled && (
                          <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                            ({mon.x}, {mon.y}) · {mon.dpiPercent}%
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Instant Monitor Combinations (All 3 / Only 2 / Other 2 / Single) */}
            {quickCombos.length > 0 && (
              <div style={cardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 800 }}>Instant Monitor Combinations</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      One-click toggle between all monitors, any pair, or solo — click ★ to pin any combination to the taskbar tray icon.
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {quickCombos.map(combo => {
                    const isCurrent = combo.id === currentComboId;
                    const canonId = [...combo.keys].map(k => String(k || '').trim().toLowerCase()).sort().join('|');
                    const isStarred = favoriteComboIdSet.has(canonId);
                    return (
                      <div
                        key={combo.id}
                        style={{
                          height: '36px',
                          borderRadius: '10px',
                          border: isCurrent ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                          background: isCurrent ? 'var(--accent-primary-alpha)' : 'rgba(0,0,0,0.22)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          overflow: 'hidden'
                        }}
                      >
                        <button
                          type="button"
                          disabled={busy || isCurrent}
                          onClick={() => handleApplyCombo(combo)}
                          title={combo.tooltip}
                          style={{
                            height: '100%',
                            padding: '0 10px 0 13px',
                            border: 'none',
                            background: 'transparent',
                            color: isCurrent ? 'var(--text-secondary)' : 'var(--text-primary)',
                            cursor: isCurrent ? 'default' : 'pointer',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '7px'
                          }}
                        >
                          <Desktop size={14} weight={isCurrent ? 'fill' : 'regular'} />
                          {combo.label}
                          {isCurrent && <span style={{ fontSize: '10px', opacity: 0.8 }}>(Active)</span>}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleFavoriteCombo(combo)}
                          title={isStarred ? 'Unstar from taskbar tray menu' : 'Star (favorite) to taskbar tray menu'}
                          style={{
                            height: '100%',
                            padding: '0 9px 0 6px',
                            border: 'none',
                            borderLeft: '1px solid rgba(255,255,255,0.07)',
                            background: isStarred ? 'rgba(251, 191, 36, 0.12)' : 'transparent',
                            color: isStarred ? '#fbbf24' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <Star size={14} weight={isStarred ? 'fill' : 'regular'} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Saved Display Profiles */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Saved Display Profiles & Hotkeys</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Save exact monitor subsets, refresh rates, DPI scaling, positions, and optional window layouts for instant hotkey or tray switching.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setProfileFormOpen(v => !v)}
                  style={{ height: '34px', padding: '0 14px', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={14} weight="bold" /> Save Current Setup
                </button>
              </div>

              {profileFormOpen && (
                <form onSubmit={handleSaveProfile} style={{ ...subCardStyle, marginBottom: '14px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
                  <div style={{ flex: '2 1 200px' }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '5px' }}>Profile Name</label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={e => setProfileName(e.target.value)}
                      placeholder="e.g. Gaming (Left + Center) or All 3 Work"
                      style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div style={{ flex: '1 1 180px' }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '5px' }}>Global Hotkey (Optional)</label>
                    <input
                      type="text"
                      value={profileHotkey}
                      onKeyDown={(e) => {
                        if (e.key === 'Backspace' || e.key === 'Delete') { setProfileHotkey(''); return; }
                        const combo = recordShortcutString(e);
                        if (combo) setProfileHotkey(combo);
                      }}
                      onChange={e => setProfileHotkey(e.target.value)}
                      placeholder="Press keys e.g. Ctrl+Alt+1"
                      style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '36px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={profileRestoreWindows} onChange={e => setProfileRestoreWindows(e.target.checked)} />
                    Remember window positions
                  </label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="submit" className="btn btn-primary" disabled={busy} style={{ height: '36px', padding: '0 14px', fontSize: '12.5px', fontWeight: 700 }}>
                      <FloppyDisk size={14} /> Save
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => setProfileFormOpen(false)} style={{ height: '36px', padding: '0 12px', fontSize: '12.5px' }}>
                      Cancel
                    </button>
                  </div>
                  <div style={{ width: '100%', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Quick hotkeys:</span>
                    {HOTKEY_PRESETS.map(hk => (
                      <button
                        key={hk}
                        type="button"
                        onClick={() => setProfileHotkey(hk)}
                        style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer' }}
                      >
                        {hk}
                      </button>
                    ))}
                  </div>
                </form>
              )}

              {(state?.profiles || []).length === 0 ? (
                <div style={{ padding: '22px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', border: '1px dashed var(--border-color)', borderRadius: '10px' }}>
                  No saved profiles yet. Arrange your monitors above (or toggle one off) and click <strong>Save Current Setup</strong>.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '10px' }}>
                  {(state?.profiles || []).map(profile => {
                    const enabledMons = (profile.monitors || []).filter(m => m.enabled);
                    return (
                      <div key={profile.id} style={subCardStyle}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '8px' }}>
                          <div>
                            <div style={{ fontSize: '14px', fontWeight: 700 }}>{profile.name}</div>
                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {enabledMons.length} active: {enabledMons.map(m => `#${m.displayNumber || '?'}`).join(', ')}
                              {profile.restoreWindows ? ' · Window memory' : ''}
                            </div>
                          </div>
                          {profile.hotkey && (
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: 'rgba(56, 189, 248, 0.14)', color: '#7dd3fc', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                              {profile.hotkey}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => handleApplyProfile(profile)}
                            style={{ flex: 1, height: '32px', fontSize: '12px', fontWeight: 700 }}
                          >
                            Switch to Profile
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={busy}
                            onClick={() => handleToggleFavoriteProfile(profile)}
                            title={profile.favorite ? 'Unstar from taskbar tray menu' : 'Star (favorite) to taskbar tray menu'}
                            style={{
                              height: '32px',
                              padding: '0 9px',
                              borderColor: profile.favorite ? 'rgba(251, 191, 36, 0.45)' : undefined,
                              background: profile.favorite ? 'rgba(251, 191, 36, 0.14)' : undefined,
                              color: profile.favorite ? '#fbbf24' : 'var(--text-muted)'
                            }}
                          >
                            <Star size={14} weight={profile.favorite ? 'fill' : 'regular'} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={busy}
                            title="Overwrite this profile with current live layout"
                            onClick={() => ipcRenderer?.invoke('labdisplay:saveProfile', {
                              id: profile.id,
                              name: profile.name,
                              hotkey: profile.hotkey,
                              restoreWindows: profile.restoreWindows,
                              captureWindows: true
                            }).then(next => { syncLocalFromState(next, false); showNotice(`Updated "${profile.name}".`); })}
                            style={{ height: '32px', padding: '0 10px', fontSize: '11.5px' }}
                          >
                            Update
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={busy}
                            onClick={() => handleDeleteProfile(profile)}
                            style={{ height: '32px', padding: '0 10px', color: '#fca5a5' }}
                            title="Delete profile"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 1B: ZONE LAYOUTS (POWERTOYS FANCYZONES-STYLE PER MONITOR)        */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {subTab === 'zones' && (() => {
          const templates = state?.zoneTemplates || [];
          const zoneLayouts = state?.zoneLayouts || {};
          const mon = selectedDisplay || displays[0];
          const savedLayout = (mon && zoneLayouts[mon.key]) || null;
          const monCfg = savedLayout || { templateId: 'none', gapPx: 8, assignments: [] };
          const currentTemplate = templates.find(t => t.id === monCfg.templateId) || templates[0] || { id: 'none', name: 'Freeform', rects: [] };
          const isPortraitMon = mon && (mon.rotation === 90 || mon.rotation === 270 || (mon.bounds?.height > mon.bounds?.width));
          const previewW = isPortraitMon ? 190 : 340;
          const previewH = isPortraitMon ? 320 : 195;

          const updateMonZoneCfg = async (updates) => {
            if (!mon) return;
            const nextCfg = { ...monCfg, ...updates };
            try {
              const nextState = await ipcRenderer?.invoke('labdisplay:saveZoneLayout', {
                monitorKey: mon.key,
                templateId: nextCfg.templateId,
                gapPx: nextCfg.gapPx,
                assignments: nextCfg.assignments
              });
              syncLocalFromState(nextState, false);
            } catch (err) {
              setError(err.message);
            }
          };

          const setZoneAssignment = (zoneIndex, processName, title = '') => {
            const others = (monCfg.assignments || []).filter(a => a.zoneIndex !== zoneIndex);
            const nextAssignments = processName
              ? [...others, { zoneIndex, processName, title }]
              : others;
            updateMonZoneCfg({ assignments: nextAssignments });
          };

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {displays.map(d => {
                    const hasLayout = zoneLayouts[d.key]?.templateId && zoneLayouts[d.key].templateId !== 'none';
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => { setSelectedKey(d.key); setActiveZoneIdx(0); }}
                        style={pillBtnStyle(mon?.key === d.key)}
                      >
                        <Monitor size={14} />
                        #{d.displayNumber} {getMonitorDisplayName(d)}
                        {hasLayout && <span style={{ fontSize: '10px', color: '#34d399' }}>●</span>}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <label
                    title="Hold or tap Shift while dragging any window to show this monitor's zones and snap on drop (0% idle/game FPS impact via OS WinEventHook)"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '32px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      border: state?.settings?.shiftDragZones ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: state?.settings?.shiftDragZones ? 'var(--accent-primary-alpha)' : 'rgba(0,0,0,0.22)',
                      color: state?.settings?.shiftDragZones ? 'var(--text-secondary)' : 'var(--text-muted)',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(state?.settings?.shiftDragZones ?? true)}
                      onChange={e => handleUpdateSetting({ shiftDragZones: e.target.checked })}
                    />
                    Shift + Drag Zones
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={refreshOpenWindows}
                    style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                  >
                    <ArrowsClockwise size={14} /> Refresh Windows
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={async () => {
                      const res = await ipcRenderer?.invoke('labdisplay:snapZones', { autoTileUnassigned: true });
                      showNotice(`Snapped ${res?.snappedCount || 0} window(s) across configured monitor layouts.`);
                    }}
                    style={{ height: '32px', padding: '0 14px', fontSize: '12px', fontWeight: 700 }}
                  >
                    Snap All Monitors
                  </button>
                </div>
              </div>

              {mon && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
                  {/* Template Selector */}
                  <div style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 800 }}>Monitor #{mon.displayNumber}{mon.customLabel ? ` (${mon.customLabel})` : ''} Zone Template</div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          Remembered per monitor ({mon.bounds?.width}×{mon.bounds?.height}{isPortraitMon ? ' Portrait' : ''}) · {savedLayout?.templateId === 'none'
                            ? 'Shift+Drag paused on this monitor (pick a template to show zones)'
                            : `Shift+Drag shows ${savedLayout?.templateId ? currentTemplate.name : (isPortraitMon ? '2 Rows (Auto Default)' : '2 Columns (Auto Default)')}`}.
                        </div>
                      </div>
                      <select
                        value={monCfg.gapPx ?? 8}
                        onChange={e => updateMonZoneCfg({ gapPx: Number(e.target.value) })}
                        style={{ height: '30px', padding: '0 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)', fontSize: '12px' }}
                        title="Zone padding gap"
                      >
                        {[0, 4, 8, 12, 16].map(g => (
                          <option key={g} value={g}>{g}px gap</option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(125px, 1fr))', gap: '10px' }}>
                      {[...templates]
                        .sort((a, b) => {
                          if (!isPortraitMon) return 0;
                          const ap = a.orientation === 'portrait' ? 0 : (a.orientation === 'any' ? 1 : 2);
                          const bp = b.orientation === 'portrait' ? 0 : (b.orientation === 'any' ? 1 : 2);
                          return ap - bp;
                        })
                        .map(tpl => {
                        const selected = monCfg.templateId === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => { updateMonZoneCfg({ templateId: tpl.id }); setActiveZoneIdx(0); }}
                            style={{
                              padding: '10px',
                              borderRadius: '10px',
                              border: selected ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                              background: selected ? 'var(--accent-primary-alpha)' : 'rgba(0,0,0,0.22)',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              textAlign: 'left',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                          >
                            <div style={{
                              position: 'relative',
                              width: isPortraitMon ? '40px' : '100%',
                              height: isPortraitMon ? '62px' : '46px',
                              borderRadius: '6px',
                              background: 'rgba(0,0,0,0.35)',
                              border: '1px solid rgba(255,255,255,0.08)',
                              overflow: 'hidden'
                            }}>
                              {tpl.rects.length === 0 ? (
                                <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: '9px', color: 'var(--text-muted)' }}>None</div>
                              ) : tpl.rects.map((r, i) => (
                                <div
                                  key={i}
                                  style={{
                                    position: 'absolute',
                                    left: `calc(${r.x * 100}% + 1.5px)`,
                                    top: `calc(${r.y * 100}% + 1.5px)`,
                                    width: `calc(${r.w * 100}% - 3px)`,
                                    height: `calc(${r.h * 100}% - 3px)`,
                                    borderRadius: '2px',
                                    background: selected ? 'rgba(56, 189, 248, 0.3)' : 'rgba(255,255,255,0.1)',
                                    border: '1px solid rgba(255,255,255,0.22)',
                                    display: 'grid',
                                    placeItems: 'center',
                                    fontSize: '8.5px',
                                    fontWeight: 800
                                  }}
                                >
                                  {i + 1}
                                </div>
                              ))}
                            </div>
                            <div style={{ fontSize: '11px', fontWeight: 700, textAlign: 'center', width: '100%' }}>
                              {tpl.name}
                              {isPortraitMon && tpl.orientation === 'portrait' && (
                                <div style={{ fontSize: '9.5px', color: '#7dd3fc', fontWeight: 600, marginTop: '2px' }}>Vertical Fit</div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Interactive Preview & Remembered Window Assignments */}
                  <div style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 800 }}>Remembered Window-to-Zone Layout</div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          Assign apps to zones on #{mon.displayNumber}, or auto-tile open windows on this screen.
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={busy || !mon.active || currentTemplate.rects.length === 0}
                          onClick={async () => {
                            const res = await ipcRenderer?.invoke('labdisplay:snapZones', { monitorKey: mon.key, autoTileUnassigned: false });
                            showNotice(`Snapped ${res?.snappedCount || 0} assigned window(s) on #${mon.displayNumber}.`);
                          }}
                          style={{ height: '30px', padding: '0 10px', fontSize: '11.5px' }}
                        >
                          Snap Assigned
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy || !mon.active || currentTemplate.rects.length === 0}
                          onClick={async () => {
                            const res = await ipcRenderer?.invoke('labdisplay:snapZones', { monitorKey: mon.key, autoTileUnassigned: true });
                            showNotice(`Tiled ${res?.snappedCount || 0} window(s) into zones on #${mon.displayNumber}.`);
                          }}
                          style={{ height: '30px', padding: '0 12px', fontSize: '11.5px', fontWeight: 700 }}
                        >
                          Tile Monitor
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
                      <div style={{
                        position: 'relative',
                        width: `${previewW}px`,
                        height: `${previewH}px`,
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        background: 'rgba(0,0,0,0.35)',
                        flexShrink: 0
                      }}>
                        {currentTemplate.rects.length === 0 ? (
                          <div style={{ height: '100%', display: 'grid', placeItems: 'center', fontSize: '12px', color: 'var(--text-muted)', padding: '16px', textAlign: 'center' }}>
                            Choose a zone template on the left to enable remembered layouts for #{mon.displayNumber}.
                          </div>
                        ) : currentTemplate.rects.map((r, idx) => {
                          const assigned = (monCfg.assignments || []).find(a => a.zoneIndex === idx);
                          const isSel = activeZoneIdx === idx;
                          return (
                            <div
                              key={idx}
                              onClick={() => setActiveZoneIdx(idx)}
                              style={{
                                position: 'absolute',
                                left: `calc(${r.x * 100}% + 4px)`,
                                top: `calc(${r.y * 100}% + 4px)`,
                                width: `calc(${r.w * 100}% - 8px)`,
                                height: `calc(${r.h * 100}% - 8px)`,
                                borderRadius: '8px',
                                border: isSel ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.2)',
                                background: isSel ? 'rgba(56, 189, 248, 0.18)' : 'rgba(16, 185, 129, 0.1)',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '6px',
                                textAlign: 'center'
                              }}
                            >
                              <div style={{ fontSize: '14px', fontWeight: 900 }}>Zone {idx + 1}</div>
                              <div style={{ fontSize: '10.5px', color: assigned ? '#86efac' : 'var(--text-muted)', marginTop: '2px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {assigned ? assigned.processName : 'Unassigned'}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {currentTemplate.rects.length > 0 && (
                        <div style={{ flex: '1 1 200px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {currentTemplate.rects.map((_r, idx) => {
                            const assigned = (monCfg.assignments || []).find(a => a.zoneIndex === idx);
                            const uniqueApps = [...new Set(openWindows.map(w => w.processName).filter(Boolean))].sort();
                            if (assigned?.processName && !uniqueApps.includes(assigned.processName)) {
                              uniqueApps.unshift(assigned.processName);
                            }
                            return (
                              <div key={idx} style={{ ...subCardStyle, padding: '8px 10px', borderColor: activeZoneIdx === idx ? 'rgba(56,189,248,0.45)' : 'var(--border-color)' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 700, marginBottom: '4px' }}>Zone {idx + 1} App</div>
                                <select
                                  value={assigned?.processName || ''}
                                  onChange={e => setZoneAssignment(idx, e.target.value)}
                                  style={{ width: '100%', height: '30px', padding: '0 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)', fontSize: '12px' }}
                                >
                                  <option value="">— Auto-tile any window —</option>
                                  {uniqueApps.map(proc => (
                                    <option key={proc} value={proc}>{proc}</option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Zone Hotkey & Auto-Snap Preference */}
                    <div style={{ ...subCardStyle, marginTop: '14px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(state?.settings?.autoSnapZonesOnSwitch)}
                          onChange={e => handleUpdateSetting({ autoSnapZonesOnSwitch: e.target.checked })}
                        />
                        <span>Auto-snap zone layouts when switching monitor profiles/combos</span>
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>Snap All Hotkey:</span>
                        <input
                          type="text"
                          readOnly
                          value={state?.settings?.zoneLayoutHotkey || ''}
                          onKeyDown={(e) => {
                            if (e.key === 'Backspace' || e.key === 'Delete') { handleUpdateSetting({ zoneLayoutHotkey: '' }); return; }
                            const combo = recordShortcutString(e);
                            if (combo) handleUpdateSetting({ zoneLayoutHotkey: combo });
                          }}
                          placeholder="e.g. Ctrl+Alt+Z"
                          style={{ width: '140px', height: '30px', padding: '0 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)', fontSize: '11.5px' }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 2: INSPECTOR & MODES                                             */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {subTab === 'inspector' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {displays.map(d => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelectedKey(d.key)}
                  style={pillBtnStyle(selectedDisplay?.key === d.key)}
                >
                  <Monitor size={14} />
                  #{d.displayNumber} {getMonitorDisplayName(d)}
                  {!d.active && <span style={{ opacity: 0.65 }}>(Off)</span>}
                </button>
              ))}
            </div>

            {selectedDisplay && (
              <>
                {/* Deep Diagnostic Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
                  <div style={cardStyle}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '10px' }}>
                      Panel & EDID Identity
                    </div>
                    <InfoRow label="Custom Label" value={selectedDisplay.customLabel || '— (Not set)'} />
                    <InfoRow label="Hardware Name" value={selectedDisplay.friendlyName} />
                    <InfoRow label="Manufacturer" value={PNP_BRANDS[selectedDisplay.edid?.manufacturerId] ? `${PNP_BRANDS[selectedDisplay.edid.manufacturerId]} (${selectedDisplay.edid.manufacturerId})` : (selectedDisplay.edid?.manufacturerId || '—')} />
                    <InfoRow label="Model / Code" value={selectedDisplay.edid?.monitorName || selectedDisplay.edid?.productCode || '—'} />
                    <InfoRow label="Serial Number" value={selectedDisplay.edid?.serialNumber || '—'} />
                    <InfoRow label="Manufactured" value={selectedDisplay.edid?.manufactureYear ? `Week ${selectedDisplay.edid.manufactureWeek}, ${selectedDisplay.edid.manufactureYear}` : '—'} />
                    <InfoRow
                      label="Physical Size"
                      value={selectedDisplay.edid?.diagonalInches ? `${selectedDisplay.edid.diagonalInches}" (${selectedDisplay.edid.physicalWidthCm} × ${selectedDisplay.edid.physicalHeightCm} cm)` : '—'}
                    />
                    <InfoRow label="Pixel Density" value={selectedDisplay.edid?.ppi ? `${selectedDisplay.edid.ppi} PPI` : '—'} />
                    <InfoRow label="Native Panel" value={selectedDisplay.edid?.nativeWidth ? `${selectedDisplay.edid.nativeWidth} × ${selectedDisplay.edid.nativeHeight}` : '—'} />
                  </div>

                  <div style={cardStyle}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '10px' }}>
                      Signal, Color & HDR
                    </div>
                    <InfoRow label="GPU Adapter" value={selectedDisplay.adapterName || '—'} />
                    <InfoRow label="Connector" value={selectedDisplay.outputTechnology} />
                    <InfoRow label="Active Mode" value={selectedDisplay.active ? `${selectedDisplay.bounds.width} × ${selectedDisplay.bounds.height} @ ${selectedDisplay.refreshRateHz} Hz` : 'Disconnected / Off'} />
                    <InfoRow label="Aspect Ratio" value={formatAspect(selectedDisplay.bounds?.width, selectedDisplay.bounds?.height)} />
                    <InfoRow label="Color Depth" value={`${selectedDisplay.hdr?.bitsPerColorChannel || 8}-bit ${selectedDisplay.hdr?.colorEncoding || 'RGB'}`} />
                    <InfoRow label="HDR Support" value={selectedDisplay.hdr?.supported ? (selectedDisplay.hdr.enabled ? 'Supported & Active' : 'Supported (SDR Active)') : 'Not Supported'} />
                    <InfoRow label="SDR White Level" value={`${selectedDisplay.hdr?.sdrWhiteNits || 80} nits`} />
                    <InfoRow label="DPI Scale" value={`${selectedDisplay.dpiPercent}% (Rec: ${selectedDisplay.recommendedDpiPercent}%)`} />
                  </div>

                  <div style={cardStyle}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '10px' }}>
                      Desktop Geometry & Controls
                    </div>
                    <InfoRow label="GDI Device" value={selectedDisplay.gdiDeviceName || 'Inactive'} />
                    <InfoRow label="Bounds" value={`${selectedDisplay.bounds.x}, ${selectedDisplay.bounds.y} (${selectedDisplay.bounds.width} × ${selectedDisplay.bounds.height})`} />
                    <InfoRow label="Work Area" value={`${selectedDisplay.workArea.x}, ${selectedDisplay.workArea.y} (${selectedDisplay.workArea.width} × ${selectedDisplay.workArea.height})`} />
                    <InfoRow label="Taskbar Delta" value={`${Math.max(0, selectedDisplay.bounds.height - selectedDisplay.workArea.height)} px H / ${Math.max(0, selectedDisplay.bounds.width - selectedDisplay.workArea.width)} px W`} />
                    <InfoRow label="Scaling Mode" value={selectedDisplay.scalingMode} />
                    <InfoRow label="Orientation" value={`${selectedDisplay.rotation}°`} />
                    <InfoRow label="Primary" value={selectedDisplay.isPrimary ? 'Yes' : 'No'} />
                  </div>
                </div>

                {/* Quick Mode / DPI / Rotation Editor */}
                {selectedDisplay.active && (
                  <div style={cardStyle}>
                    <div style={{ fontSize: '15px', fontWeight: 800, marginBottom: '12px' }}>Resolution, Refresh Rate, DPI & Orientation</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
                      <div style={{ flex: '1 1 180px' }}>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700, marginBottom: '5px' }}>Resolution</label>
                        <select
                          value={`${editWidth}x${editHeight}`}
                          onChange={e => {
                            const [w, h] = e.target.value.split('x').map(Number);
                            setEditWidth(w);
                            setEditHeight(h);
                            const mode = (selectedDisplay.supportedModes || []).find(m => m.width === w && m.height === h);
                            if (mode && !mode.refreshRates.includes(editHz)) {
                              setEditHz(mode.refreshRates[0] || 60);
                            }
                          }}
                          style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                        >
                          {(selectedDisplay.supportedModes || []).map(m => (
                            <option key={`${m.width}x${m.height}`} value={`${m.width}x${m.height}`}>
                              {m.width} × {m.height} ({formatAspect(m.width, m.height)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div style={{ flex: '1 1 130px' }}>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700, marginBottom: '5px' }}>Refresh Rate</label>
                        <select
                          value={editHz}
                          onChange={e => setEditHz(Number(e.target.value))}
                          style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                        >
                          {((selectedDisplay.supportedModes || []).find(m => m.width === editWidth && m.height === editHeight)?.refreshRates || [editHz]).map(hz => (
                            <option key={hz} value={hz}>{hz} Hz</option>
                          ))}
                        </select>
                      </div>

                      <div style={{ flex: '1 1 130px' }}>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700, marginBottom: '5px' }}>DPI Scaling</label>
                        <select
                          value={editDpi}
                          onChange={e => setEditDpi(Number(e.target.value))}
                          style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                        >
                          {[100, 125, 150, 175, 200, 225, 250].filter(v => v >= (selectedDisplay.minDpiPercent || 100) && v <= (selectedDisplay.maxDpiPercent || 250)).map(v => (
                            <option key={v} value={v}>{v}%{v === selectedDisplay.recommendedDpiPercent ? ' (Rec)' : ''}</option>
                          ))}
                        </select>
                      </div>

                      <div style={{ flex: '1 1 140px' }}>
                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700, marginBottom: '5px' }}>Orientation</label>
                        <select
                          value={editRotation}
                          onChange={e => setEditRotation(Number(e.target.value))}
                          style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)' }}
                        >
                          <option value={0}>Landscape (0°)</option>
                          <option value={90}>Portrait (90°)</option>
                          <option value={180}>Landscape Flipped (180°)</option>
                          <option value={270}>Portrait Flipped (270°)</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => handleApplySelectedMode()}
                        style={{ height: '36px', padding: '0 18px', fontSize: '12.5px', fontWeight: 700 }}
                      >
                        Apply Mode
                      </button>
                    </div>
                  </div>
                )}

                {/* Full Supported Modes Matrix */}
                {selectedDisplay.active && (selectedDisplay.supportedModes || []).length > 0 && (
                  <div style={cardStyle}>
                    <div style={{ fontSize: '15px', fontWeight: 800, marginBottom: '10px' }}>
                      Supported Driver Modes ({selectedDisplay.supportedModes.length} Resolutions)
                    </div>
                    <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {selectedDisplay.supportedModes.map(mode => (
                        <div key={`${mode.width}x${mode.height}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(0,0,0,0.2)' }}>
                          <div style={{ fontSize: '12.5px', fontWeight: 700 }}>
                            {mode.width} × {mode.height} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({formatAspect(mode.width, mode.height)})</span>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {mode.refreshRates.map(hz => {
                              const srcW = selectedDisplay.sourceWidth || selectedDisplay.bounds.width;
                              const srcH = selectedDisplay.sourceHeight || selectedDisplay.bounds.height;
                              const isCurrent = srcW === mode.width && srcH === mode.height && Math.round(selectedDisplay.refreshRateHz) === hz;
                              return (
                                <button
                                  key={hz}
                                  type="button"
                                  disabled={busy || isCurrent}
                                  onClick={() => handleApplySelectedMode({ width: mode.width, height: mode.height, hz })}
                                  style={{
                                    padding: '3px 9px',
                                    borderRadius: '6px',
                                    border: isCurrent ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                                    background: isCurrent ? 'var(--accent-primary-alpha)' : 'rgba(255,255,255,0.04)',
                                    color: isCurrent ? 'var(--text-secondary)' : 'var(--text-primary)',
                                    fontSize: '11.5px',
                                    fontWeight: 700,
                                    cursor: isCurrent ? 'default' : 'pointer'
                                  }}
                                >
                                  {hz} Hz
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 3: BRIGHTNESS, DDC/CI & COLOR                                    */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {subTab === 'color' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Sync All DDC Brightness */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Sync Hardware Brightness (All DDC/CI Displays)</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Adjusts physical monitor backlight simultaneously without software color banding.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'Night 25%', val: 25 },
                    { label: 'Dim 50%', val: 50 },
                    { label: 'Work 75%', val: 75 },
                    { label: 'Max 100%', val: 100 }
                  ].map(p => (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() => handleSyncAllBrightness(p.val, true)}
                      style={pillBtnStyle(syncBrightness === p.val)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' }}>
                <Moon size={16} color="var(--text-muted)" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={syncBrightness}
                  onChange={e => handleSyncAllBrightness(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <Sun size={16} color="#fbbf24" />
                <span style={{ minWidth: '42px', textAlign: 'right', fontWeight: 800, fontSize: '13px' }}>{syncBrightness}%</span>
              </div>
            </div>

            {/* Per-Monitor Hardware & Software Color Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' }}>
              {displays.filter(d => d.active).map(d => {
                const ddcVal = ddcValues[d.key] || { brightness: d.ddc?.brightness ?? 75, contrast: d.ddc?.contrast ?? 50 };
                const gDraft = gammaDrafts[d.gdiDeviceName] || { brightness: 1, warmth: 0, gamma: 1 };
                return (
                  <div key={d.key} style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 800 }}>#{d.displayNumber} {getMonitorDisplayName(d)}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {d.customLabel ? `${d.friendlyName} · ` : ''}{d.ddc?.supported ? `Hardware ${d.ddc.sourceType.toUpperCase()} supported` : 'Software Gamma/Warmth available'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleSetGamma(d.gdiDeviceName, {}, true)}
                        style={{ height: '28px', padding: '0 10px', fontSize: '11px' }}
                      >
                        Reset Color
                      </button>
                    </div>

                    {d.ddc?.supported ? (
                      <div style={{ ...subCardStyle, marginBottom: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                            <span>Hardware Brightness</span>
                            <strong>{ddcVal.brightness}%</strong>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={ddcVal.brightness}
                            onChange={e => handleSetBrightness(d.key, Number(e.target.value))}
                            style={{ width: '100%' }}
                          />
                        </div>

                        {d.ddc?.contrastSupported && (
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                              <span>Hardware Contrast</span>
                              <strong>{ddcVal.contrast}%</strong>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={ddcVal.contrast}
                              onChange={e => handleSetContrast(d.key, Number(e.target.value))}
                              style={{ width: '100%' }}
                            />
                          </div>
                        )}

                        {d.ddc?.inputSupported && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <span style={{ fontSize: '12px' }}>Input Source ({d.ddc.inputSourceName})</span>
                            <select
                              value={d.ddc.inputSource || 15}
                              onChange={e => handleSetInput(d.key, Number(e.target.value))}
                              style={{ height: '30px', padding: '0 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.3)', color: 'var(--text-primary)', fontSize: '12px' }}
                            >
                              {INPUT_SOURCES.map(src => (
                                <option key={src.vcp} value={src.vcp}>{src.label}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ ...subCardStyle, marginBottom: '12px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        Monitor did not expose DDC/CI (enable DDC/CI in monitor OSD if external). Use Software Dimming & Warmth below.
                      </div>
                    )}

                    {/* Software Gamma / Warmth */}
                    <div style={{ ...subCardStyle, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                        Software Dimming & Night Warmth
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
                          <span>Software Luminance</span>
                          <strong>{Math.round(gDraft.brightness * 100)}%</strong>
                        </div>
                        <input
                          type="range"
                          min={30}
                          max={100}
                          value={Math.round(gDraft.brightness * 100)}
                          onChange={e => handleSetGamma(d.gdiDeviceName, { brightness: Number(e.target.value) / 100 })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
                          <span>Blue-Light Warmth</span>
                          <strong>{Math.round(gDraft.warmth)}%</strong>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(gDraft.warmth)}
                          onChange={e => handleSetGamma(d.gdiDeviceName, { warmth: Number(e.target.value) })}
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
                          <span>Gamma Curve</span>
                          <strong>{Number(gDraft.gamma).toFixed(2)}</strong>
                        </div>
                        <input
                          type="range"
                          min={60}
                          max={160}
                          value={Math.round(gDraft.gamma * 100)}
                          onChange={e => handleSetGamma(d.gdiDeviceName, { gamma: Number(e.target.value) / 100 })}
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 4: POWERTOYS & UTILITIES                                         */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {subTab === 'utilities' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
            {/* PowerToys Awake */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                <Coffee size={20} color="#fbbf24" weight="duotone" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Awake (Keep Screen & PC On)</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Native Electron PowerSaveBlocker · 0% CPU</div>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
                <button type="button" onClick={() => handleAwake('off')} style={pillBtnStyle(state?.awake?.mode === 'off')}>Off</button>
                <button type="button" onClick={() => handleAwake('display', 0)} style={pillBtnStyle(state?.awake?.mode === 'display' && !state?.awake?.expiresAt)}>Keep Screen On</button>
                <button type="button" onClick={() => handleAwake('system', 0)} style={pillBtnStyle(state?.awake?.mode === 'system' && !state?.awake?.expiresAt)}>System Only</button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Timed Screen On:</span>
                {[15, 30, 60, 120, 240].map(mins => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleAwake('display', mins)}
                    style={{ fontSize: '11px', padding: '4px 9px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.2)', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600 }}
                  >
                    {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                  </button>
                ))}
              </div>
              {state?.awake?.mode && state.awake.mode !== 'off' && (
                <div style={{ marginTop: '12px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.12)', fontSize: '12px', color: '#fde68a' }}>
                  Active: <strong>{state.awake.mode === 'display' ? 'Preventing Display & System Sleep' : 'Preventing System Sleep'}</strong>
                  {state.awake.expiresAt ? ` · ${formatDurationMs(awakeRemainingMs)} remaining` : ' · Indefinite'}
                </div>
              )}
            </div>

            {/* Pixel Color Picker */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Eyedropper size={20} color="#38bdf8" weight="duotone" />
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 800 }}>Pixel Color Picker</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>On-demand 9×9 zoomed loupe · No background hooks</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => ipcRenderer?.invoke('labdisplay:startColorPicker')}
                  style={{ height: '32px', padding: '0 14px', fontSize: '12px', fontWeight: 700 }}
                >
                  Pick Color
                </button>
              </div>

              <div style={{ marginTop: '10px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Color Picker Global Hotkey
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    readOnly
                    value={state?.settings?.colorPickerHotkey || ''}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' || e.key === 'Delete') { handleUpdateSetting({ colorPickerHotkey: '' }); return; }
                      const combo = recordShortcutString(e);
                      if (combo) handleUpdateSetting({ colorPickerHotkey: combo });
                    }}
                    placeholder="Click & press e.g. Ctrl+Alt+C"
                    style={{ flex: 1, height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)', fontSize: '12px' }}
                  />
                  {state?.settings?.colorPickerHotkey && (
                    <button type="button" className="btn btn-secondary" onClick={() => handleUpdateSetting({ colorPickerHotkey: '' })} style={{ height: '34px', padding: '0 10px', fontSize: '11.5px' }}>Clear</button>
                  )}
                </div>
              </div>

              {(state?.recentColors || []).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '12px' }}>
                  {state.recentColors.map(c => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(c.hex);
                        setCopiedHex(c.hex);
                        setTimeout(() => setCopiedHex(''), 1400);
                      }}
                      title={`${c.hex} · rgb(${c.r}, ${c.g}, ${c.b}) · Click to copy`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'rgba(0,0,0,0.22)',
                        color: 'var(--text-primary)',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      <span style={{ width: '14px', height: '14px', borderRadius: '4px', background: c.hex, border: '1px solid rgba(255,255,255,0.25)' }} />
                      {copiedHex === c.hex ? 'Copied!' : c.hex}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Always-On-Top & Window Rescue */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                <PushPin size={20} color="#a78bfa" weight="duotone" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Always-on-Top & Window Rescue</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Pin any active window above others or rescue stray multi-monitor windows.</div>
                </div>
              </div>

              <div style={{ marginTop: '10px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Always-on-Top Toggle Hotkey
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    readOnly
                    value={state?.settings?.alwaysOnTopHotkey || ''}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' || e.key === 'Delete') { handleUpdateSetting({ alwaysOnTopHotkey: '' }); return; }
                      const combo = recordShortcutString(e);
                      if (combo) handleUpdateSetting({ alwaysOnTopHotkey: combo });
                    }}
                    placeholder="Click & press e.g. Ctrl+Alt+T"
                    style={{ flex: 1, height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.28)', color: 'var(--text-primary)', fontSize: '12px' }}
                  />
                  {state?.settings?.alwaysOnTopHotkey && (
                    <button type="button" className="btn btn-secondary" onClick={() => handleUpdateSetting({ alwaysOnTopHotkey: '' })} style={{ height: '34px', padding: '0 10px', fontSize: '11.5px' }}>Clear</button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    const res = await ipcRenderer?.invoke('labdisplay:gatherWindows');
                    showNotice(`Moved ${res?.movedCount || 0} window(s) onto primary display.`);
                  }}
                  style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
                >
                  Gather Windows to Primary
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    const res = await ipcRenderer?.invoke('labdisplay:snapshotWindows');
                    showNotice(`Captured ${res?.windows?.length || 0} open window positions.`);
                  }}
                  style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
                >
                  Snapshot Positions
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!state?.hasWindowSnapshot}
                  onClick={async () => {
                    const res = await ipcRenderer?.invoke('labdisplay:restoreWindows');
                    showNotice(`Restored ${res?.restoredCount || 0} window positions.`);
                  }}
                  style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
                >
                  Restore Positions
                </button>
              </div>
            </div>

            {/* Preferences & Zero-FPS Impact Architecture */}
            <div style={cardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                <Lightning size={20} color="#10b981" weight="duotone" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Safety & Zero-FPS-Impact Design</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Built for gaming rigs with zero background polling.</div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(state?.settings?.shiftDragZones ?? true)}
                    onChange={e => handleUpdateSetting({ shiftDragZones: e.target.checked })}
                  />
                  <span>Hold Shift while dragging windows to show &amp; snap FancyZones layouts (0% idle CPU via OS WinEventHook)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(state?.settings?.confirmSavedProfiles)}
                    onChange={e => handleUpdateSetting({ confirmSavedProfiles: e.target.checked })}
                  />
                  <span>Require 15-second confirmation when switching saved profiles (off = instant in-game hotkey switch)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(state?.settings?.autoRestoreWindows)}
                    onChange={e => handleUpdateSetting({ autoRestoreWindows: e.target.checked })}
                  />
                  <span>Restore saved window positions when applying profiles</span>
                </label>
              </div>

              <div style={{ ...subCardStyle, fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                <strong>Why FPS stays untouched:</strong> LabDisplay installs no low-level mouse/keyboard hooks and runs zero polling loops. Native CCD/DDC commands exit immediately, and Shift + Drag Zones uses an OS <code>SetWinEventHook</code> interrupt that sleeps at 0% CPU until you drag a window titlebar.
              </div>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '5px 0', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: '12.5px' }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', fontWeight: 600, textAlign: 'right', wordBreak: 'break-word' }}>{value}</span>
    </div>
  );
}
