import React from 'react';

export default function LabDisplayMark({ size = 20, className = '', style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      style={{ display: 'block', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="labDisplayGrad" x1="2" y1="3" x2="22" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      {/* Left/back monitor */}
      <rect x="2" y="5" width="9" height="7" rx="1.5" stroke="url(#labDisplayGrad)" strokeWidth="1.7" opacity="0.7" />
      {/* Right/front primary monitor */}
      <rect x="7" y="7" width="15" height="10" rx="2" fill="rgba(16, 185, 129, 0.14)" stroke="url(#labDisplayGrad)" strokeWidth="1.9" />
      {/* Stand */}
      <path d="M12.5 17V20M9.5 20H19.5" stroke="url(#labDisplayGrad)" strokeWidth="1.8" strokeLinecap="round" />
      {/* Active dot */}
      <circle cx="19" cy="10" r="1.3" fill="#38bdf8" />
    </svg>
  );
}
