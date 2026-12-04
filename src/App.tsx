import { useState } from 'react';
import { Bell, CheckSquare, Settings, Users, Volume2, VolumeX } from 'lucide-react';
import {
  AdminPanel,
  BandejaConciliacion,
  ClientesPanel,
  PopupRetorno,
} from './components';
import type { IConciliacionService } from './models';
import { emulatorConciliacionService, isFirebaseEmulatorMode } from './services/emulatorConciliacionService';
import { mockConciliacionService } from './services/mockConciliacionService';
import { isSoundEnabled, playSound, setSoundEnabled } from './utils/soundEffects';
import './styles/app.css';

type Tab = 'bandeja' | 'clientes' | 'admin';

export interface AppProps {
  service?: IConciliacionService;
}

export function App({ service }: AppProps) {
  const activeService = service ?? (isFirebaseEmulatorMode ? emulatorConciliacionService : mockConciliacionService);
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
          <h1>{isFirebaseEmulatorMode ? 'Contador · Bandeja conectada' : 'Contador · UI Aislada'}</h1>
          <span className="badge-mock">{isFirebaseEmulatorMode ? 'Datos del agente' : 'Mock Local'}</span>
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
        </nav>
      </header>

      <main className="main-content">
        {tab === 'bandeja' && (
          <BandejaConciliacion
            service={activeService}
            refreshTrigger={refreshTrigger}
          />
        )}
        {tab === 'clientes' && <ClientesPanel service={activeService} />}
        {tab === 'admin' && <AdminPanel service={activeService} />}
      </main>

      <PopupRetorno
        service={activeService}
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        onResolved={() => setRefreshTrigger((n) => n + 1)}
      />
    </div>
  );
}

export default App;
