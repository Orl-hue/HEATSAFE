import React from 'react';
import logo from '../../assets/branding/heatsafe-logo-concept-v2.png';
import './BrandLogo.css';

// Display the approved artwork directly. The viewBox only trims its empty
// margins (or frames its shield); it does not modify the source image.
export default function BrandLogo({ compact = false, decorative = false }) {
  return (
    <svg
      className={`brand-logo${compact ? ' brand-logo-compact' : ' brand-logo-full'}`}
      viewBox={compact ? '64 128 476 532' : '64 128 1858 532'}
      width={compact ? 476 : 1858}
      height="532"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'HEATSAFE'}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <image href={logo} width="1983" height="793" />
    </svg>
  );
}
