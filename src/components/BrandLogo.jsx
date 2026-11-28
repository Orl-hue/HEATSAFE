import React from 'react';
import './BrandLogo.css';

export default function BrandLogo({ compact = false, decorative = false }) {
  return (
    <img
      className={`brand-logo${compact ? ' brand-logo-compact' : ' brand-logo-full'}`}
      src="/app-icon-512.png"
      alt={decorative ? '' : 'HEATSAFE shield logo'}
      aria-hidden={decorative ? true : undefined}
      draggable="false"
    />
  );
}
