import { useState } from 'react'
import { useAuth } from '../../hooks/useAuth'
import {
  AdminPanel,
  BandejaConciliacion,
  ClientesPanel,
  PopupRetorno,
} from './components'
import { HistorialPanel } from './components/Historial/HistorialPanel'
import { emulatorConciliacionService } from './services/emulatorConciliacionService'
import './timeTrackerV2.css'

type Section = 'bandeja' | 'historial' | 'clientes' | 'admin'

export default function TimeTrackerV2Page() {
  const { profile } = useAuth()
  const [section, setSection] = useState<Section>('bandeja')
  const [popupOpen, setPopupOpen] = useState(false)
  const [refreshTrigger, setRefreshTrigger] = useState(0)

  if (!profile) return null

  const canManageTracker =
    profile.role === 'SUPERVISOR' ||
    profile.role === 'ADMIN' ||
    profile.role === 'SUPERUSER'

  return (
    <div className="module-page">
      <h1>Time Tracker</h1>
      <p className="page-subtitle">
        Conciliación diaria, clasificación y confirmación de bloques
      </p>

      <div className="toolbar">
        <button
          type="button"
          className={section === 'bandeja' ? 'btn btn-primary' : 'btn'}
          onClick={() => setSection('bandeja')}
        >
          Bandeja diaria
        </button>
        <button
          type="button"
          className={section === 'historial' ? 'btn btn-primary' : 'btn'}
          onClick={() => setSection('historial')}
        >
          Historial
        </button>
        {canManageTracker && (
          <button
            type="button"
            className={section === 'clientes' ? 'btn btn-primary' : 'btn'}
            onClick={() => setSection('clientes')}
          >
            Clientes
          </button>
        )}
        {profile.role === 'ADMIN' || profile.role === 'SUPERUSER' ? (
          <button
            type="button"
            className={section === 'admin' ? 'btn btn-primary' : 'btn'}
            onClick={() => setSection('admin')}
          >
            Administración
          </button>
        ) : null}
        <button
          type="button"
          className="btn"
          onClick={() => setPopupOpen(true)}
        >
          Retorno desde idle
        </button>
      </div>

      {section === 'bandeja' && (
        <BandejaConciliacion
          service={emulatorConciliacionService}
          refreshTrigger={refreshTrigger}
          autoStartTimer
        />
      )}
      {section === 'historial' && (
        <HistorialPanel service={emulatorConciliacionService} />
      )}
      {section === 'clientes' && canManageTracker && (
        <ClientesPanel service={emulatorConciliacionService} />
      )}
      {section === 'admin' &&
        (profile.role === 'ADMIN' || profile.role === 'SUPERUSER') && (
          <AdminPanel service={emulatorConciliacionService} />
        )}

      <PopupRetorno
        service={emulatorConciliacionService}
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        onResolved={() => setRefreshTrigger((value) => value + 1)}
      />
    </div>
  )
}
