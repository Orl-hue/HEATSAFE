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
import './navigation.css';
import { NavigationGuardProvider, useNavigationGuard } from './hooks/useNavigationGuard.jsx';
import { heatSceneBand } from '../shared/heatRisk.mjs';
import { isFreshNode, latestObservation } from './lib/operationsUi.mjs';

const readPage = () => {
  const id = window.location.pathname.split('/')[2] || 'dashboard';
  return NAV.some(item => item.id === id) ? id : 'dashboard';
};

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
  const { startupError, live, connection, nodes, settings } = useHeatsafe();
  const sourceFresh = connection.status === 'online' && isFreshNode(latestObservation(nodes), settings);
  const heatBand = heatSceneBand(live.heatIndex, sourceFresh);
  const [page, setPage] = useState(readPage);
  const { allowLeave } = useNavigationGuard();
  const historyPosition = useRef(0);
  const restoringHistory = useRef(false);
  const navigationVersion = useRef(0);
  const guardRef = useRef(allowLeave);
  guardRef.current = allowLeave;
  const [pageParams, setPageParams] = useState(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const [collapsed, setCollapsed] = useState(false);
  const [allPagesOpen, setAllPagesOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const contentRef = useRef(null);
  const firstPage = useRef(true);
  useEffect(() => {
    document.title = `${NAV.find(item => item.id === page)?.label || 'Dashboard'} | HEATSAFE · St. Mary's College of Tagum Inc.`;
    if (firstPage.current) firstPage.current = false;
    else { contentRef.current?.focus(); window.scrollTo({ top: 0 }); }
  }, [page]);

  async function navigate(id, params = null) {
    const version = ++navigationVersion.current;
    if (id !== page && !await allowLeave()) return;
    if (version !== navigationVersion.current) return;
    if (id !== page) {
      historyPosition.current++;
      window.history.pushState({ heatsafePosition: historyPosition.current }, '', `/admin/${id}`);
    }
    setAllPagesOpen(false);
    setPage(id);
    setPageParams(params);
    if (id === page) { contentRef.current?.focus(); window.scrollTo({ top: 0 }); }
  }

  useEffect(() => {
    window.history.replaceState({ heatsafePosition: 0 }, '', `/admin/${readPage()}${window.location.search}`);
    const pop = async event => {
      if (restoringHistory.current) { restoringHistory.current = false; return; }
      const next = event.state?.heatsafePosition;
      const destination = readPage();
      const version = ++navigationVersion.current;
      const approved = await guardRef.current();
      if (version !== navigationVersion.current) return;
      if (!approved) {
        if (Number.isInteger(next)) {
          restoringHistory.current = true;
          window.history.go(historyPosition.current - next);
        } else window.history.replaceState({ heatsafePosition: historyPosition.current }, '', `/admin/${pageRef.current}`);
        return;
      }
      historyPosition.current = Number.isInteger(next) ? next : 0;
      setPage(destination); setPageParams(null); setAllPagesOpen(false);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  function closeAllPages() {
    setAllPagesOpen(false);
    document.getElementById('all-pages-toggle')?.focus();
  }

  useEffect(() => {
    if (!allPagesOpen) return;
    const nav = document.getElementById('primary-navigation');
    nav?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  }, [allPagesOpen]);
  useEffect(() => {
    if (!allPagesOpen) return undefined;
    const closeOnOutsidePointer = event => {
      const nav = document.getElementById('primary-navigation');
      const toggle = document.getElementById('all-pages-toggle');
      if (!nav?.contains(event.target) && !toggle?.contains(event.target)) setAllPagesOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [allPagesOpen]);

  return (
    <div className="app" data-heat-band={heatBand}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Sidebar currentPage={page} onNavigate={navigate} collapsed={collapsed} onToggleCollapse={() => setCollapsed(c => !c)} allPagesOpen={allPagesOpen} onCloseAllPages={closeAllPages} />
      <div className="main">
        <Navbar currentPage={page} onNavigate={navigate} theme={theme} onToggleTheme={toggleTheme} />
        <main className="content" id="main-content" ref={contentRef} tabIndex={-1}>
          {startupError && <p className="feedback error" role="alert">Monitoring data could not be loaded. The connection will retry automatically; displayed defaults are not sensor readings.</p>}
          <OperationalStatus onNavigate={navigate}>
            <MobileRefresh />
          </OperationalStatus>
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
      <ConfirmProvider><NavigationGuardProvider><WorkspaceGate /></NavigationGuardProvider></ConfirmProvider>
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
