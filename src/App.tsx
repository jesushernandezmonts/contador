import { useState } from 'react';
import { Bell, CheckSquare, LogOut, Settings, Users, Volume2, VolumeX } from 'lucide-react';
import {
  AdminPanel,
  BandejaConciliacion,
  ClientesPanel,
  PopupRetorno,
} from './components';
import Login from './components/Login/Login';
import type { IConciliacionService } from './models';
import { emulatorConciliacionService, isFirebaseEmulatorMode } from './services/emulatorConciliacionService';
import { logout } from './services/authService';
import { isSoundEnabled, playSound, setSoundEnabled } from './utils/soundEffects';
import { useAuthRole } from './utils/useAuthRole';
import './styles/app.css';

type Tab = 'bandeja' | 'clientes' | 'admin';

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
  const [audioOn, setAudioOn] = useState<boolean>(() => isSoundEnabled());

  const toggleAudio = () => {
    const next = !audioOn;
    setAudioOn(next);
    setSoundEnabled(next);
    if (next) playSound('tick');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <h1>Contador · Time Tracker</h1>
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
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              playSound('alert');
              setPopupOpen(true);
            }}
          >
            <Bell size={15} />
            Simular Popup Retorno
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={audioOn ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido'}
            title={audioOn ? 'Sonido activado' : 'Sonido silenciado'}
            onClick={toggleAudio}
          >
            {audioOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          {onLogout && (
            <button type="button" className="btn btn-sm" onClick={onLogout}>
              <LogOut size={15} />
              Salir
            </button>
          )}
        </nav>
      </header>

      <main className="main-content">
        {tab === 'bandeja' && (
          <BandejaConciliacion
            service={service}
            refreshTrigger={refreshTrigger}
          />
        )}
        {tab === 'clientes' && <ClientesPanel service={service} />}
        {tab === 'admin' && <AdminPanel service={service} />}
      </main>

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

  if (loading) return <p role="status">Cargando…</p>;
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