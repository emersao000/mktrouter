import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Devices from './pages/Devices';
import Scripts from './pages/Scripts';
import Users from './pages/Users';
import DeviceProxy from './pages/DeviceProxy';
import { WS_URL } from './api';
import {
  LayoutDashboard,
  Server,
  FileCode,
  Users as UsersIcon,
  LogOut,
  Wifi,
  WifiOff,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';

function AppInner() {
  const { user, loading, logout } = useAuth();
  const [page, setPage] = useState('dashboard');
  const [showReg, setShowReg] = useState(false);
  const [liveMetrics, setLiveMetrics] = useState(null);
  const [liveStatus, setLiveStatus] = useState(null);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    if (!user) return;
    const token = localStorage.getItem('mkt_token');
    const ws = new WebSocket(`${WS_URL}?token=${token || ''}`);
    ws.onopen = () => setWsStatus('connected');
    ws.onclose = () => setWsStatus('disconnected');
    ws.onerror = () => setWsStatus('error');
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'metric') setLiveMetrics(msg.data);
        if (msg.type === 'status') setLiveStatus(msg.data);
      } catch (_) {}
    };
    return () => ws.close();
  }, [user]);

  if (loading) {
    return (
      <div className="loading-overlay" style={{ minHeight: '100vh' }}>
        <div className="spinner" style={{ width: 32, height: 32 }} />
        Carregando...
      </div>
    );
  }

  if (!user) {
    if (showReg) return <Register onBack={() => setShowReg(false)} />;
    return <Login onRegister={() => setShowReg(true)} />;
  }

  const proxyRouteMatch = (() => {
    const p = window.location.pathname || '/';
    if (p === '/' || p.startsWith('/login') || p.startsWith('/register')) return null;
    const parts = p.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const [deviceName, alias] = parts;
    const restPath = '/' + parts.slice(2).join('/');
    return {
      deviceName: decodeURIComponent(deviceName),
      alias: decodeURIComponent(alias),
      restPath: restPath === '/' ? '/' : restPath,
    };
  })();

  if (proxyRouteMatch) {
    return (
      <DeviceProxy
        deviceName={proxyRouteMatch.deviceName}
        alias={proxyRouteMatch.alias}
        restPath={proxyRouteMatch.restPath}
      />
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { id: 'devices', label: 'Dispositivos', Icon: Server },
    { id: 'scripts', label: 'Scripts', Icon: FileCode },
    ...(user.role !== 'viewer' ? [{ id: 'users', label: 'Usuarios', Icon: UsersIcon }] : []),
  ];

  const pageMeta = {
    dashboard: {
      title: 'Dashboard',
      subtitle: 'Visao geral da operacao, status da frota e atividade em tempo real.',
    },
    devices: {
      title: 'Dispositivos',
      subtitle: 'Gerencie MikroTiks, acompanhe status, acessos e configuracoes por unidade.',
    },
    scripts: {
      title: 'Scripts',
      subtitle: 'Gere e distribua scripts operacionais e de provisionamento da sua operacao.',
    },
    users: {
      title: 'Usuarios',
      subtitle: 'Controle acessos, papeis e administracao dos usuarios da empresa.',
    },
  };

  const currentMeta = pageMeta[page] || pageMeta.dashboard;
  const pageProps = { liveMetrics, liveStatus };

  return (
    <div className="saas-shell">
      <aside
        className="saas-sidebar"
        style={{ width: sidebarOpen ? 220 : 72, transition: 'width 0.2s ease' }}
      >
        <div className="saas-sidebar-brand" style={{ overflow: 'hidden' }}>
          <div className="saas-sidebar-brand-mark">
            <Server size={16} style={{ color: '#0a0f1e' }} />
          </div>
          {sidebarOpen && (
            <div style={{ minWidth: 0 }}>
              <div className="saas-sidebar-brand-title">MKT Manager</div>
              <div className="saas-sidebar-brand-subtitle">{user.tenantName}</div>
            </div>
          )}
        </div>

        <nav className="saas-sidebar-nav">
          {navItems.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => setPage(id)}
              className={`saas-sidebar-item ${page === id ? 'active' : ''}`}
              style={{
                padding: sidebarOpen ? '10px 12px' : '10px 14px',
                justifyContent: sidebarOpen ? 'flex-start' : 'center',
              }}
            >
              <Icon size={16} style={{ flexShrink: 0 }} />
              {sidebarOpen && (
                <span style={{ fontSize: 13, fontWeight: page === id ? 600 : 500 }}>{label}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="saas-sidebar-footer">
          {sidebarOpen && (
            <div className="saas-user-mini">
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--text-bright)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {user.name}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                {user.role}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: 10 }}>
                {wsStatus === 'connected' ? (
                  <>
                    <Wifi size={10} style={{ color: 'var(--green)' }} />
                    <span style={{ color: 'var(--green)' }}>Live</span>
                  </>
                ) : (
                  <>
                    <WifiOff size={10} style={{ color: 'var(--text-muted)' }} />
                    <span style={{ color: 'var(--text-muted)' }}>Offline</span>
                  </>
                )}
              </div>
            </div>
          )}

          <button
            onClick={logout}
            className="saas-sidebar-logout"
            style={{
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              padding: sidebarOpen ? '10px 12px' : '10px 14px',
            }}
          >
            <LogOut size={14} style={{ flexShrink: 0 }} />
            {sidebarOpen && <span style={{ fontSize: 12 }}>Sair</span>}
          </button>
        </div>

        <button onClick={() => setSidebarOpen((s) => !s)} className="saas-sidebar-toggle-button">
          {sidebarOpen ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
        </button>
      </aside>

      <main className="saas-main">
        <section className="saas-content-shell">
          <header className="saas-topbar">
            <div>
              <div className="saas-topbar-kicker">Workspace</div>
              <h1 className="saas-topbar-title">{currentMeta.title}</h1>
              <p className="saas-topbar-subtitle">{currentMeta.subtitle}</p>
            </div>
            <div className="saas-topbar-status">
              {wsStatus === 'connected' ? (
                <>
                  <Wifi size={13} style={{ color: 'var(--green)' }} />
                  <span>Sincronizacao ativa</span>
                </>
              ) : (
                <>
                  <WifiOff size={13} style={{ color: 'var(--text-muted)' }} />
                  <span>Sem tempo real</span>
                </>
              )}
            </div>
          </header>

          <div className="saas-page-content">
            {page === 'dashboard' && <Dashboard {...pageProps} />}
            {page === 'devices' && <Devices {...pageProps} />}
            {page === 'scripts' && <Scripts />}
            {page === 'users' && user.role !== 'viewer' && <Users />}
          </div>
        </section>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}
