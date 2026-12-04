import { useState } from 'react';
import { Bell, CheckSquare, History, Loader2, LogOut, Search, Settings, Users, Volume2, VolumeX } from 'lucide-react';
import {
  AdminPanel,
  BandejaConciliacion,
  ClientesPanel,
  PopupRetorno,
} from './components';
import { HistorialPanel } from './components/Historial/HistorialPanel';
import Login from './components/Login/Login';
import type { IConciliacionService } from './models';
import { emulatorConciliacionService, isFirebaseEmulatorMode } from './services/emulatorConciliacionService';
import { logout } from './services/authService';
import { isSoundEnabled, playSound, setSoundEnabled } from './utils/soundEffects';
import { useAuthRole } from './utils/useAuthRole';
import './styles/app.css';

type Tab = 'bandeja' | 'historial' | 'clientes' | 'admin';

export interface AppProps {
  service?: IConciliacionService;
  requireAuth?: boolean;
}

interface AppShellProps {
  service: IConciliacionService;
  userEmail?: string | null;
  role?: string | null;
  onLogout?: () => void;
}

function AppShell({ service, userEmail, role, onLogout }: AppShellProps) {
  const [tab, setTab] = useState<Tab>('bandeja');
  const [popupOpen, setPopupOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [audioOn, setAudioOn] = useState<boolean>(() => isSoundEnabled());

  const toggleAudio = () => {
    const next = !audioOn;
    setAudioOn(next);
    setSoundEnabled(next);
    if (next) playSound('tick');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="topbar-brand">
            <span className="brand-mark-svg" aria-hidden="true">
              <svg width="38" height="34" viewBox="0 0 38 34" fill="none">
                <rect x="4" y="19" width="5" height="10" rx="1.5" fill="#cbd5e1" />
                <rect x="12" y="14" width="5" height="15" rx="1.5" fill="#e2e8f0" />
                <rect x="20" y="9" width="5" height="20" rx="1.5" fill="#ffffff" />
                <path
                  d="M4 16C11 14 18 10 27 4M27 4H21M27 4V10"
                  stroke="#95c956"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div>
              <h1>Despacho Contable</h1>
              <span className="brand-sub">Precisión · Confianza · Resultados</span>
            </div>
          </div>
          {!userEmail && <span className="badge-mock">Modo local</span>}
          <span className="badge-mock">
            {isFirebaseEmulatorMode ? 'Firebase Emulators' : 'Firebase'}
          </span>
          {userEmail && (
            <span className="badge-mock" aria-live="polite">
              {userEmail} · rol: {role ?? 'sin rol'}
            </span>
          )}
        </div>

        <nav className="nav-tabs" aria-label="Navegación principal">
          <div className="nav-tabs-group">
            <button
              type="button"
              className={`nav-tab ${tab === 'bandeja' ? 'active' : ''}`}
              onClick={() => setTab('bandeja')}
            >
              <CheckSquare size={16} />
              Bandeja Diaria
            </button>
            <button
              type="button"
              className={`nav-tab ${tab === 'historial' ? 'active' : ''}`}
              onClick={() => setTab('historial')}
            >
              <History size={16} />
              Historial
            </button>
            {(!role || role.toUpperCase() === 'ADMIN' || role.toUpperCase() === 'SUPERVISOR') && (
              <>
                <button
                  type="button"
                  className={`nav-tab ${tab === 'clientes' ? 'active' : ''}`}
                  onClick={() => setTab('clientes')}
                >
                  <Users size={16} />
                  Clientes
                </button>
                <button
                  type="button"
                  className={`nav-tab ${tab === 'admin' ? 'active' : ''}`}
                  onClick={() => setTab('admin')}
                >
                  <Settings size={16} />
                  Admin (Procesos / Idle)
                </button>
              </>
            )}
          </div>

          <div className="sidebar-footer">
            <div className="nav-section-label">Herramientas</div>
            <div className="topbar-actions">
              <button
                type="button"
                className="btn btn-sm sidebar-action-btn"
                onClick={() => {
                  playSound('alert');
                  setPopupOpen(true);
                }}
              >
                <Bell size={15} />
                Simular Popup Retorno
              </button>
              <div className="sidebar-utility-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={audioOn ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido'}
                  title={audioOn ? 'Sonido activado' : 'Sonido silenciado'}
                  onClick={toggleAudio}
                >
                  {audioOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                  <span>{audioOn ? 'Sonido' : 'Silencio'}</span>
                </button>
                {onLogout && (
                  <button type="button" className="btn btn-sm" onClick={onLogout}>
                    <LogOut size={15} />
                    Salir
                  </button>
                )}
              </div>
            </div>
          </div>
        </nav>

        <svg className="sidebar-wave" viewBox="0 0 240 120" fill="none" aria-hidden="true">
          <path d="M0 120C45 55 110 35 190 120H0Z" fill="rgba(255,255,255,0.04)" />
          <path d="M0 95C65 45 125 55 165 120" stroke="rgba(149, 201, 86, 0.4)" strokeWidth="6" strokeLinecap="round" />
        </svg>
      </aside>

      <div className="workspace-column">
        <header className="workspace-topbar">
          <div className="workspace-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar clientes, procesos o folios"
              placeholder="Buscar clientes, procesos o folios..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="workspace-user-area">
            <button
              type="button"
              className="topbar-bell-btn"
              title="Abrir aviso de retorno"
              aria-label="Notificaciones de retorno"
              onClick={() => {
                playSound('alert');
                setPopupOpen(true);
              }}
            >
              <Bell size={17} />
              <span className="topbar-bell-dot" aria-hidden="true" />
            </button>
            <div className="user-pill">
              <span className="user-pill-avatar" aria-hidden="true">
                {(userEmail?.[0] ?? 'D').toUpperCase()}
              </span>
              <span className="user-pill-name">
                {userEmail ? userEmail.split('@')[0] : 'Hola, Despacho'}
              </span>
            </div>
          </div>
        </header>

        <main className="main-content">
          {tab === 'bandeja' && (
            <BandejaConciliacion
              service={service}
              refreshTrigger={refreshTrigger}
              searchQuery={searchQuery}
              autoStartTimer={Boolean(userEmail)}
            />
          )}
          {tab === 'historial' && <HistorialPanel service={service} />}
          {tab === 'clientes' && <ClientesPanel service={service} />}
          {tab === 'admin' && <AdminPanel service={service} />}
        </main>
      </div>

      <PopupRetorno
        service={service}
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        onResolved={() => setRefreshTrigger((n) => n + 1)}
      />
    </div>
  );
}

function AuthenticatedApp({ service }: { service: IConciliacionService }) {
  const { user, role, loading } = useAuthRole();

  if (loading) {
    return (
      <div className="auth-loading">
        <div className="auth-loading-card" role="status">
          <Loader2 size={18} className="spin-icon" aria-hidden="true" />
          <span>Cargando…</span>
        </div>
      </div>
    );
  }
  if (!user) return <Login />;

  return (
    <AppShell
      service={service}
      userEmail={user.email}
      role={role}
      onLogout={() => void logout()}
    />
  );
}

export function App({ service = emulatorConciliacionService, requireAuth = false }: AppProps) {
  if (requireAuth) return <AuthenticatedApp service={service} />;
  return <AppShell service={service} />;
}

export default App;