import React from 'react';
import BrandLogo from './BrandLogo.jsx';
import './LoadingScreen.css';

export default function LoadingScreen({ checkingSession = false }) {
  return <main className="loading-screen" aria-busy="true" aria-labelledby="loading-title">
    <div className="loading-panel">
      <div className="brand-artwork"><BrandLogo /></div>
      <div className="loading-spinner" aria-hidden="true" />
      <div role="status" aria-live="polite">
        <h1 id="loading-title">{checkingSession ? 'Checking your session…' : 'Opening your dashboard…'}</h1>
        <p>{checkingSession ? 'Please wait while we check your sign-in.' : 'Loading saved settings and monitoring data.'}</p>
      </div>
      <p className="loading-note">HEATSAFE · Heat monitoring and early warning</p>
    </div>
  </main>;
}
