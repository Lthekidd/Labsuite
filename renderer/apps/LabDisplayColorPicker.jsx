import React, { useEffect, useRef, useState } from 'react';

const ipcRenderer = window.electron?.ipcRenderer;

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4; break;
    }
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

function toHex(r, g, b) {
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export default function LabDisplayColorPicker() {
  const bgCanvasRef = useRef(null);
  const loupeCanvasRef = useRef(null);
  const imgDimsRef = useRef({ width: 0, height: 0, ready: false });
  const [cursor, setCursor] = useState({ x: 200, y: 200, visible: false });
  const [sample, setSample] = useState({ r: 0, g: 0, b: 0, hex: '#000000', hsl: 'hsl(0, 0%, 0%)' });

  useEffect(() => {
    let mounted = true;
    ipcRenderer?.invoke('labdisplay:getColorPickerScreen').then(screenData => {
      if (!mounted || !screenData?.dataUrl) return;
      const img = new Image();
      img.onload = () => {
        const canvas = bgCanvasRef.current;
        if (!canvas) return;
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        imgDimsRef.current = { width: img.naturalWidth, height: img.naturalHeight, ready: true };
      };
      img.src = screenData.dataUrl;
    }).catch(() => {});

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        ipcRenderer?.invoke('labdisplay:cancelColorPicker');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mounted = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const sampleAt = (clientX, clientY) => {
    const bg = bgCanvasRef.current;
    const loupe = loupeCanvasRef.current;
    if (!bg || !imgDimsRef.current.ready) return;

    const scaleX = bg.width / Math.max(1, window.innerWidth);
    const scaleY = bg.height / Math.max(1, window.innerHeight);
    const px = Math.max(0, Math.min(bg.width - 1, Math.floor(clientX * scaleX)));
    const py = Math.max(0, Math.min(bg.height - 1, Math.floor(clientY * scaleY)));

    const ctx = bg.getContext('2d', { willReadFrequently: true });
    const pixel = ctx.getImageData(px, py, 1, 1).data;
    const r = pixel[0];
    const g = pixel[1];
    const b = pixel[2];
    const hex = toHex(r, g, b);
    const hsl = rgbToHsl(r, g, b);
    setSample({ r, g, b, hex, hsl });

    if (loupe) {
      const lctx = loupe.getContext('2d');
      lctx.imageSmoothingEnabled = false;
      lctx.clearRect(0, 0, loupe.width, loupe.height);
      const grid = 9;
      const half = Math.floor(grid / 2);
      const cell = loupe.width / grid;
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const sx = Math.max(0, Math.min(bg.width - 1, px + dx));
          const sy = Math.max(0, Math.min(bg.height - 1, py + dy));
          const p = ctx.getImageData(sx, sy, 1, 1).data;
          lctx.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`;
          lctx.fillRect((dx + half) * cell, (dy + half) * cell, cell, cell);
        }
      }
      lctx.strokeStyle = 'rgba(255,255,255,0.22)';
      lctx.lineWidth = 1;
      for (let i = 1; i < grid; i++) {
        lctx.beginPath();
        lctx.moveTo(i * cell, 0);
        lctx.lineTo(i * cell, loupe.height);
        lctx.stroke();
        lctx.beginPath();
        lctx.moveTo(0, i * cell);
        lctx.lineTo(loupe.width, i * cell);
        lctx.stroke();
      }
      lctx.strokeStyle = '#ffffff';
      lctx.lineWidth = 2;
      lctx.strokeRect(half * cell, half * cell, cell, cell);
    }
  };

  const handleMouseMove = (e) => {
    setCursor({ x: e.clientX, y: e.clientY, visible: true });
    sampleAt(e.clientX, e.clientY);
  };

  const handleClick = (e) => {
    e.preventDefault();
    sampleAt(e.clientX, e.clientY);
    ipcRenderer?.invoke('labdisplay:completeColorPicker', sample);
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    ipcRenderer?.invoke('labdisplay:cancelColorPicker');
  };

  const hudLeft = cursor.x + 210 > window.innerWidth ? cursor.x - 195 : cursor.x + 22;
  const hudTop = cursor.y + 170 > window.innerHeight ? cursor.y - 160 : cursor.y + 22;

  return (
    <div
      onMouseMove={handleMouseMove}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      style={{
        position: 'fixed',
        inset: 0,
        cursor: 'crosshair',
        userSelect: 'none',
        overflow: 'hidden'
      }}
    >
      <canvas
        ref={bgCanvasRef}
        style={{ width: '100vw', height: '100vh', display: 'block' }}
      />
      {cursor.visible && (
        <div
          style={{
            position: 'fixed',
            left: hudLeft,
            top: hudTop,
            width: '176px',
            background: 'rgba(11, 18, 17, 0.94)',
            border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: '12px',
            padding: '10px',
            boxShadow: '0 14px 34px rgba(0,0,0,0.65)',
            pointerEvents: 'none',
            color: '#f8fafc',
            fontFamily: 'Inter, Segoe UI, sans-serif'
          }}
        >
          <canvas
            ref={loupeCanvasRef}
            width={153}
            height={108}
            style={{ width: '100%', height: '108px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)', display: 'block' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
            <span style={{ width: '24px', height: '24px', borderRadius: '6px', background: sample.hex, border: '1px solid rgba(255,255,255,0.25)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.4px' }}>{sample.hex}</div>
              <div style={{ fontSize: '10px', color: '#94a3b8' }}>rgb({sample.r}, {sample.g}, {sample.b})</div>
            </div>
          </div>
          <div style={{ marginTop: '6px', fontSize: '10px', color: '#71717a' }}>
            Click to copy • Esc / Right-click to cancel
          </div>
        </div>
      )}
    </div>
  );
}
