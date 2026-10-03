import React, { lazy, Suspense } from 'react';
import PublicDashboard from './pages/PublicDashboard.jsx';
import { useSystemMotion } from './hooks/useSystemMotion.js';
import LoadingScreen from './components/LoadingScreen.jsx';

const AdminApp = lazy(() => import('./AdminApp.jsx'));
export default function App() {
  useSystemMotion();
  if (!/^\/admin(?:\/|$)/.test(window.location.pathname)) return <PublicDashboard />;
  return <Suspense fallback={<LoadingScreen stage="workspace" />}><AdminApp /></Suspense>;
}
