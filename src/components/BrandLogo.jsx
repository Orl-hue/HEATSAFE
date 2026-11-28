import React from 'react';
import './BrandLogo.css';

export default function BrandLogo({ compact = false, decorative = false }) {
  return (
    <svg
      className={`brand-logo${compact ? ' brand-logo-compact' : ' brand-logo-full'}`}
      viewBox={compact ? '0 0 64 64' : '0 0 360 72'}
      width={compact ? 64 : 360}
      height={compact ? 64 : 72}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'HEATSAFE'}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <image href="/heatsafe-icon.svg" width="64" height="64" />
      {!compact && (
        <text x="78" y="49" fill="currentColor" fontFamily="Arial, sans-serif" fontSize="37" fontWeight="700" letterSpacing="-1.5">
          HEAT<tspan fill="#F4C542">SAFE</tspan>
        </text>
      )}
    </svg>
  );
}
