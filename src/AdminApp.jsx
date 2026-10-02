import React, { useEffect, useRef, useState } from 'react';
import './operations-ui.css';
import Sidebar, { NAV } from './components/Sidebar.jsx';
import OperationalStatus from './components/OperationalStatus.jsx';
import Navbar from './components/Navbar.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Live from './pages/Live.jsx';
import HeatMap from './pages/HeatMap.jsx';
import AIPrediction from './pages/AIPrediction.jsx';
import Analytics from './pages/Analytics.jsx';
import Nodes from './pages/Nodes.jsx';
import Alerts from './pages/Alerts.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import Administration from './pages/Administration.jsx';
import Login from './pages/Login.jsx';

import { HeatsafeProvider, useHeatsafe } from './hooks/useHeatsafeState.jsx';
import { ToastProvider } from './hooks/useToast.jsx';
import { useTheme } from './hooks/useTheme.js';
import { AuthProvider, useAuth } from './hooks/useAuth.jsx';
import { ConfirmProvider } from './hooks/useConfirm.jsx';
import LoadingScreen from './components/LoadingScreen.jsx';
import { MobileAppProvider } from './hooks/useMobileApp.jsx';
import { MobileNavigation, MobileRefresh } from './components/MobileFeatures.jsx';
import './mobile.css';
import './workspace-theme.css';

function WorkspaceGate() {
  const { initialLoading } = useHeatsafe();
  const [minimumElapsed, setMinimumElapsed] = useState(false);
  useEffect(() => {
    // Briefly retain the transition on fast local requests to avoid a flash.
    const timer = setTimeout(() => setMinimumElapsed(true), 600);
    return () => clearTimeout(timer);
  }, []);
  return initialLoading || !minimumElapsed ? <LoadingScreen /> : <Shell />;
}

function PageSwitch({ page, params }) {
  switch (page) {
    case 'dashboard': return <Dashboard />;
    case 'live': return <Live />;
    case 'map': return <HeatMap />;
    case 'ai': return <AIPrediction />;
    case 'analytics': return <Analytics />;
    case 'nodes': return <Nodes initialSearch={params?.nodeSearch} />;
    case 'alerts': return <Alerts />;
    case 'reports': return <Reports />;
    case 'settings': return <Settings />;
    case 'administration': return <Administration />;
    default: return <Dashboard />;
  }
}

function Shell() {
  const { startupError } = useHeatsafe();
  const [page, setPage] = useState('dashboard');
  const [pageParams, setPageParams] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [allPagesOpen, setAllPagesOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const contentRef = useRef(null);
  const firstPage = useRef(true);
  useEffect(() => {
    document.title = `${NAV.find(item => item.id === page)?.label || 'Dashboard'} | HEATSAFE`;
    if (firstPage.current) firstPage.current = false;
    else { contentRef.current?.focus(); window.scrollTo({ top: 0 }); }
  }, [page]);

  function navigate(id, params = null) {
    setAllPagesOpen(false);
    setPage(id);
    setPageParams(params);
  }

  function closeAllPages() {
    setAllPagesOpen(false);
    document.getElementById('all-pages-toggle')?.focus();
  }

  useEffect(() => {
    if (!allPagesOpen) return;
    const nav = document.getElementById('primary-navigation');
    nav?.scrollIntoView({ block: 'start' });
    nav?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  }, [allPagesOpen]);

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Sidebar currentPage={page} onNavigate={navigate} collapsed={collapsed} onToggleCollapse={() => setCollapsed(c => !c)} allPagesOpen={allPagesOpen} onCloseAllPages={closeAllPages} />
      <div className="main">
        <Navbar onNavigate={navigate} theme={theme} onToggleTheme={toggleTheme} />
        <main className="content" id="main-content" ref={contentRef} tabIndex={-1}>
          {startupError && <p className="feedback error" role="alert">Monitoring data could not be loaded. The connection will retry automatically; displayed defaults are not sensor readings.</p>}
          <OperationalStatus onNavigate={navigate} />
          <MobileRefresh />
          <PageSwitch page={page} params={pageParams} />
        </main>
      </div>
      <MobileNavigation page={page} onNavigate={navigate} allPagesOpen={allPagesOpen} onToggleAllPages={() => setAllPagesOpen(open => !open)} />
    </div>
  );
}

// Requires an authenticated session before rendering the dashboard shell.

// /api/state, /api/settings, and /api/test-email all 401 without a valid
// session cookie now (see routes/apiRouter.js), so this gate is enforced
// server-side too — this component just gives an honest logged-out UI
// instead of a dashboard full of failed requests.
function AuthGate() {
  const { isAuthenticated, role, checking } = useAuth();

  if (checking) {
    return <LoadingScreen checkingSession />;
  }

  if (!isAuthenticated || role !== 'administrator') {
    return <Login />;
  }

  return (
    <MobileAppProvider><HeatsafeProvider>
      <ConfirmProvider><WorkspaceGate /></ConfirmProvider>
    </HeatsafeProvider></MobileAppProvider>
  );
}

export default function AdminApp() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </ToastProvider>
  );
}
