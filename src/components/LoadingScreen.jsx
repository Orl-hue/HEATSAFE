import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import BrandLogo from './BrandLogo.jsx';
import './LoadingScreen.css';

const stages = {
  public: { title: 'Opening the public dashboard…', description: 'Loading the latest monitoring data.' },
  workspace: { title: 'Opening your workspace…', description: 'Preparing the administrator workspace.' },
  session: { title: 'Checking your session…', description: 'Please wait while we check your sign-in.' },
  dashboard: { title: 'Opening your dashboard…', description: 'Loading saved settings and monitoring data.' },
};

export default function LoadingScreen({ checkingSession = false, stage = checkingSession ? 'session' : 'dashboard' }) {
  const [waitingStage, setWaitingStage] = useState(null);
  const reducedMotion = useReducedMotion();
  const { title, description } = stages[stage] || stages.dashboard;
  const slow = waitingStage === stage;
  const hint = slow ? 'This is taking longer than usual. Please keep this page open.' : 'Please wait a moment.';

  useEffect(() => {
    setWaitingStage(null);
    const timer = setTimeout(() => setWaitingStage(stage), 5000);
    return () => clearTimeout(timer);
  }, [stage]);

  return <div className={`loading-screen ${stage === 'public' ? 'loading-screen-public' : 'loading-screen-admin'}`}>
    <motion.main
      className="loading-content"
      aria-busy="true"
      aria-labelledby="loading-title"
      aria-describedby="loading-description"
      initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: reducedMotion ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="loading-lockup">
        <span className="loading-orbit" aria-hidden="true" />
        <div className="loading-brand" aria-hidden="true">
          <span className="loading-mark"><BrandLogo compact decorative /></span>
          <span className="loading-wordmark">HEATSAFE</span>
        </div>
      </div>
      <h1 className="loading-sr-only" id="loading-title">{title}</h1>
      <p className="loading-sr-only" id="loading-description">{description}</p>
    </motion.main>
    {/* Keep live announcements outside the busy region so they can be read while loading. */}
    <div className="loading-announcement" role="status" aria-live="polite" aria-atomic="true">{title} {slow ? hint : description}</div>
  </div>;
}
