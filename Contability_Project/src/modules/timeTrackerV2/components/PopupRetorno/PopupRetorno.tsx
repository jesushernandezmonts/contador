import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import type {
  BloqueTiempo,
  Cliente,
  EventoRetorno,
  IConciliacionService,
  Proceso,
  ResolucionRetorno,
} from '../../models';
import { formatDuracion } from '../../utils/timeAndValidations';
import { playSound } from '../../utils/soundEffects';

export interface PopupRetornoProps {
  service: IConciliacionService;
  open: boolean;
  onClose: () => void;
  onResolved?: (bloque: BloqueTiempo | null) => void;
}

export function PopupRetorno({
  service,
  open,
  onClose,
  onResolved,
}: PopupRetornoProps) {
  const [evento, setEvento] = useState<EventoRetorno | null>(null);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [procesos, setProcesos] = useState<Proceso[]>([]);
  const [resolucion, setResolucion] = useState<ResolucionRetorno>('continuar_ultimo');
  const [clienteId, setClienteId] = useState('');
  const [procesoId, setProcesoId] = useState('');
  const [notas, setNotas] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    void Promise.all([
      service.getEventoRetornoMock(),
      service.getClientes(),
      service.getProcesos(),
    ]).then(([ev, c, p]) => {
      setEvento(ev);
      setClientes(c);
      setProcesos(p);
      setClienteId(ev.ultimoClienteId ?? c[0]?.id ?? '');
      setProcesoId(ev.ultimoProcesoId ?? p.find((x) => x.activo)?.id ?? '');
      setResolucion(ev.ultimoClienteId && ev.ultimoProcesoId ? 'continuar_ultimo' : 'asignar_nuevo');
      setNotas('');
    });
  }, [open, service]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !evento) return null;

  const ultimoCliente = clientes.find((c) => c.id === evento.ultimoClienteId);
  const ultimoProceso = procesos.find((p) => p.id === evento.ultimoProcesoId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (resolucion === 'asignar_nuevo' && (!clienteId || !procesoId)) {
      playSound('error');
      setErrorMsg('Selecciona un cliente y un proceso para asignar el tiempo.');
      return;
    }
    try {
      const bloque = await service.resolverRetorno({
        eventoId: evento.id,
        resolucion,
        clienteId: resolucion === 'asignar_nuevo' ? clienteId : undefined,
        procesoId: resolucion === 'asignar_nuevo' ? procesoId : undefined,
        notas,
      });
      playSound(resolucion === 'descartar_descanso' ? 'action' : 'confirm');
      onResolved?.(bloque);
      onClose();
    } catch (err) {
      playSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Error al resolver retorno.');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Popup de Retorno">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="idle-visual-banner">
          <svg width="56" height="56" viewBox="0 0 56 56" className="idle-ring-svg" aria-hidden="true">
            <circle cx="28" cy="28" r="22" fill="none" stroke="#e5dccf" strokeWidth="5" />
            <circle
              cx="28"
              cy="28"
              r="22"
              fill="none"
              stroke="#6e7f49"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray="138"
              strokeDashoffset="34"
              transform="rotate(-90 28 28)"
            />
            <text x="28" y="32" textAnchor="middle" fontSize="11" fontWeight="700" fill="#3c4a3e">
              {evento.duracionMinutos}m
            </text>
          </svg>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Clock size={18} color="#3c4a3e" />
              <h3 style={{ margin: 0 }}>¡Bienvenido de vuelta!</h3>
            </div>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              Estuviste inactivo <strong>{formatDuracion(evento.duracionMinutos)}</strong> (
              {evento.horaInicioIdle} – {evento.horaFinIdle}). ¿Cómo deseas registrar este tiempo?
            </p>
          </div>
        </div>

        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        <div className="form-group">
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontWeight: 500 }}>
            <input
              type="radio"
              name="resolucion-retorno"
              value="continuar_ultimo"
              checked={resolucion === 'continuar_ultimo'}
              disabled={!evento.ultimoClienteId || !evento.ultimoProcesoId}
              onChange={() => setResolucion('continuar_ultimo')}
            />
            <span>
              <strong>Continuar último trabajo:</strong>{' '}
              {ultimoCliente?.nombre ?? 'Sin cliente'} — {ultimoProceso?.nombre ?? 'Sin proceso'}
              {evento.ultimoBloqueTitulo && (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {evento.ultimoBloqueTitulo}
                </div>
              )}
            </span>
          </label>
        </div>

        <div className="form-group">
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: 500 }}>
            <input
              type="radio"
              name="resolucion-retorno"
              value="asignar_nuevo"
              checked={resolucion === 'asignar_nuevo'}
              onChange={() => setResolucion('asignar_nuevo')}
            />
            <span>
              <strong>Asignar a otro cliente / proceso</strong> (ej. llamada o junta presencial)
            </span>
          </label>
        </div>

        {resolucion === 'asignar_nuevo' && (
          <div style={{ paddingLeft: '1.35rem', marginBottom: '0.75rem' }}>
            <div className="form-group">
              <label htmlFor="retorno-cliente">Cliente</label>
              <select
                id="retorno-cliente"
                className="form-control"
                value={clienteId}
                onChange={(e) => setClienteId(e.target.value)}
              >
                <option value="">-- Seleccionar cliente --</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="retorno-proceso">Proceso</label>
              <select
                id="retorno-proceso"
                className="form-control"
                value={procesoId}
                onChange={(e) => setProcesoId(e.target.value)}
              >
                <option value="">-- Seleccionar proceso --</option>
                {procesos
                  .filter((p) => p.activo)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        )}

        <div className="form-group">
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: 500 }}>
            <input
              type="radio"
              name="resolucion-retorno"
              value="descartar_descanso"
              checked={resolucion === 'descartar_descanso'}
              onChange={() => setResolucion('descartar_descanso')}
            />
            <span>
              <strong>Descartar</strong> (descanso / tiempo personal)
            </span>
          </label>
        </div>

        {resolucion !== 'descartar_descanso' && (
          <div className="form-group">
            <label htmlFor="retorno-notas">Nota (opcional)</label>
            <input
              id="retorno-notas"
              className="form-control"
              placeholder="Ej. Llamada de seguimiento fiscal"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Posponer
          </button>
          <button type="submit" className="btn btn-primary">
            Aplicar decisión
          </button>
        </div>
      </form>
    </div>
  );
}
