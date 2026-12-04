import { useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import type { HistorialTimeEntry, IConciliacionService } from '../../models';

export interface HistorialPanelProps {
  service: IConciliacionService;
}

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function HistorialPanel({ service }: HistorialPanelProps) {
  const [entries, setEntries] = useState<HistorialTimeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = service.getTimeEntries ? await service.getTimeEntries() : [];
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar historial.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [service]);

  return (
    <section className="card" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <History size={20} />
            Historial de Tiempos Confirmados
          </h2>
          <p style={{ margin: '0.25rem 0 0', opacity: 0.75, fontSize: '0.9rem' }}>
            Registros definitivos en <code>timeEntries</code> (Contability_Project).
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} />
          Actualizar
        </button>
      </div>

      {error && (
        <p role="alert" style={{ color: '#dc2626' }}>
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">Cargando historial…</p>
      ) : entries.length === 0 ? (
        <p style={{ opacity: 0.75 }}>Aún no tienes registros confirmados en tu historial.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {entries.map((entry) => (
            <div
              key={entry.id}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '0.85rem 1rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '1rem',
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>{entry.description}</div>
                <div style={{ fontSize: '0.85rem', opacity: 0.75, marginTop: '0.2rem' }}>
                  Cliente: <strong>{entry.clientId}</strong> · Proceso: <strong>{entry.projectId}</strong> · Fecha:{' '}
                  {entry.startTime?.slice(0, 10)}
                </div>
              </div>
              <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                <div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '1rem' }}>
                  {formatDuration(entry.duration)}
                </div>
                <span className="badge-mock" style={{ fontSize: '0.75rem' }}>
                  {entry.type} · {entry.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
