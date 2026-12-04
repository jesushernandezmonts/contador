import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  GitMerge,
  Plus,
  RefreshCw,
  Scissors,
  Video,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  BloqueTiempo,
  Cliente,
  EstadoBloque,
  IConciliacionService,
  MeetingSession,
  Proceso,
} from '../../models';
import {
  addMinutesToHHMM,
  formatDuracion,
  validarAjusteConMotivo,
  validarBloqueManual,
  validarConfirmacionBloque,
  validarDivisionBloque,
} from '../../utils/timeAndValidations';
import { playSound } from '../../utils/soundEffects';
import { FECHA_DEMO } from '../../services/mockConciliacionService';
import { TimelineInteractiva } from './TimelineInteractiva';
import { CronometroEnVivo } from './CronometroEnVivo';

function fechaLocalDeNegocio(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export interface BandejaConciliacionProps {
  service: IConciliacionService;
  fecha?: string;
  refreshTrigger?: number;
}

type ModalState =
  | { type: 'none' }
  | { type: 'reasignar'; bloque: BloqueTiempo }
  | { type: 'dividir'; bloque: BloqueTiempo }
  | { type: 'editar'; bloque: BloqueTiempo }
  | { type: 'meeting' }
  | { type: 'manual' };

const ESTADO_LABELS: Record<EstadoBloque, string> = {
  sin_clasificar: 'Sin clasificar',
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  descartado: 'Descartado',
};

export function BandejaConciliacion({
  service,
  fecha = import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true' ? fechaLocalDeNegocio() : FECHA_DEMO,
  refreshTrigger = 0,
}: BandejaConciliacionProps) {
  const [bloques, setBloques] = useState<BloqueTiempo[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [procesos, setProcesos] = useState<Proceso[]>([]);
  const [activeMeeting, setActiveMeeting] = useState<MeetingSession | null>(null);
  const [meetingModality, setMeetingModality] = useState<'remote' | 'in_person'>('remote');
  const [meetingMedium, setMeetingMedium] = useState('');
  const [meetingContact, setMeetingContact] = useState('');
  const [meetingDescription, setMeetingDescription] = useState('');
  const [meetingBusy, setMeetingBusy] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState<EstadoBloque | 'todos'>('todos');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeBloqueId, setActiveBloqueId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>({ type: 'none' });

  // Form states for modals
  const [formClienteId, setFormClienteId] = useState('');
  const [formProcesoId, setFormProcesoId] = useState('');
  const [formDuracion, setFormDuracion] = useState('');
  const [formMotivo, setFormMotivo] = useState('');
  const [formNotas, setFormNotas] = useState('');
  const [formHoraInicio, setFormHoraInicio] = useState('13:00');
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [b, c, p, meeting] = await Promise.all([
        service.getBloques(fecha),
        service.getClientes(),
        service.getProcesos(),
        service.getActiveMeeting(),
      ]);
      setBloques(b);
      setClientes(c);
      setProcesos(p);
      setActiveMeeting(meeting);
      setErrorMsg(null);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'No se pudieron cargar los bloques.');
    }
  }, [service, fecha]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshTrigger]);

  useEffect(() => {
    if (import.meta.env.VITE_USE_FIREBASE_EMULATOR !== 'true') return;
    const pollId = window.setInterval(() => void loadData(), 5_000);
    return () => window.clearInterval(pollId);
  }, [loadData]);

  useEffect(() => {
    if (modal.type === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModal({ type: 'none' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal.type]);

  const clienteMap = useMemo(
    () => new Map(clientes.map((c) => [c.id, c])),
    [clientes],
  );
  const procesoMap = useMemo(
    () => new Map(procesos.map((p) => [p.id, p])),
    [procesos],
  );

  const stats = useMemo(() => {
    const activos = bloques.filter((b) => b.estado !== 'descartado');
    return {
      totalMin: activos.reduce((acc, b) => acc + b.duracionMinutos, 0),
      confirmadosMin: bloques
        .filter((b) => b.estado === 'confirmado')
        .reduce((acc, b) => acc + b.duracionMinutos, 0),
      pendientesCount: bloques.filter((b) => b.estado === 'pendiente').length,
      sinClasificarCount: bloques.filter((b) => b.estado === 'sin_clasificar').length,
    };
  }, [bloques]);

  const bloquesFiltrados = useMemo(() => {
    if (filtroEstado === 'todos') return bloques;
    return bloques.filter((b) => b.estado === filtroEstado);
  }, [bloques, filtroEstado]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleConfirmar = async (bloque: BloqueTiempo) => {
    setErrorMsg(null);
    setInfoMsg(null);
    const check = validarConfirmacionBloque(bloque);
    if (!check.valid) {
      playSound('error');
      setErrorMsg(check.error ?? 'No se pudo confirmar el bloque.');
      return;
    }
    try {
      await service.confirmarBloque(bloque.id);
      playSound('confirm');
      setInfoMsg(`Bloque ${bloque.horaInicio}–${bloque.horaFin} confirmado.`);
      await loadData();
    } catch (err) {
      playSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Error al confirmar bloque.');
    }
  };

  const handleDescartar = async (bloque: BloqueTiempo) => {
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await service.descartarBloque(bloque.id);
      playSound('action');
      setSelectedIds((prev) => prev.filter((id) => id !== bloque.id));
      setInfoMsg(`Bloque ${bloque.horaInicio}–${bloque.horaFin} descartado.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al descartar.');
    }
  };

  const handleFusionar = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const merged = await service.fusionarBloques(selectedIds);
      playSound('action');
      setSelectedIds([]);
      setInfoMsg(
        `Bloques fusionados en ${merged.horaInicio}–${merged.horaFin} (${formatDuracion(merged.duracionMinutos)}).`,
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al fusionar bloques.');
    }
  };

  const openReasignar = (bloque: BloqueTiempo) => {
    setFormError(null);
    setFormClienteId(bloque.clienteId ?? clientes[0]?.id ?? '');
    setFormProcesoId(bloque.procesoId ?? procesos.find((p) => p.activo)?.id ?? '');
    setModal({ type: 'reasignar', bloque });
  };

  const openDividir = (bloque: BloqueTiempo) => {
    setFormError(null);
    setFormDuracion(String(Math.floor(bloque.duracionMinutos / 2) || 1));
    setFormClienteId(bloque.clienteId ?? '');
    setFormProcesoId(bloque.procesoId ?? '');
    setModal({ type: 'dividir', bloque });
  };

  const openEditar = (bloque: BloqueTiempo) => {
    setFormError(null);
    setFormDuracion(String(bloque.duracionMinutos));
    setFormMotivo('');
    setFormNotas(bloque.notas ?? '');
    setModal({ type: 'editar', bloque });
  };

  const openManual = () => {
    setFormError(null);
    setFormClienteId(clientes[0]?.id ?? '');
    setFormProcesoId(procesos.find((p) => p.activo)?.id ?? '');
    setFormHoraInicio('13:00');
    setFormDuracion('30');
    setFormNotas('');
    setModal({ type: 'manual' });
  };

  const openMeeting = () => {
    setFormError(null);
    setFormClienteId(clientes[0]?.id ?? '');
    setFormProcesoId(procesos.find((p) => p.activo)?.id ?? '');
    setMeetingModality('remote');
    setMeetingMedium('');
    setMeetingContact('');
    setMeetingDescription('');
    setModal({ type: 'meeting' });
  };

  const submitStartMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formClienteId || !formProcesoId || !meetingDescription.trim()) {
      setFormError('Selecciona cliente y proceso, y describe la reunión.');
      return;
    }
    setMeetingBusy(true);
    setFormError(null);
    try {
      const meeting = await service.startMeeting({
        requestId: crypto.randomUUID(),
        clientId: formClienteId,
        processId: formProcesoId,
        description: meetingDescription.trim(),
        modality: meetingModality,
        medium: meetingMedium.trim() || undefined,
        contact: meetingContact.trim() || undefined,
      });
      setActiveMeeting(meeting);
      setModal({ type: 'none' });
      setInfoMsg('Reunión iniciada y vinculada al cliente. La captura automática se pausará para evitar duplicar tiempo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo iniciar la reunión.');
    } finally {
      setMeetingBusy(false);
    }
  };

  const handleFinishMeeting = async () => {
    if (!activeMeeting || meetingBusy) return;
    setMeetingBusy(true);
    setErrorMsg(null);
    try {
      await service.finishMeeting(activeMeeting.id);
      setActiveMeeting(null);
      setInfoMsg('Reunión cerrada. Se creó un bloque pendiente con el cliente, horario y modalidad.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cerrar la reunión.');
    } finally {
      setMeetingBusy(false);
    }
  };

  const submitReasignar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal.type !== 'reasignar') return;
    if (!formClienteId || !formProcesoId) {
      setFormError('Selecciona cliente y proceso.');
      return;
    }
    try {
      await service.reasignarBloque(modal.bloque.id, {
        clienteId: formClienteId,
        procesoId: formProcesoId,
      });
      playSound('action');
      setModal({ type: 'none' });
      setInfoMsg('Bloque reasignado correctamente.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al reasignar.');
    }
  };

  const submitDividir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal.type !== 'dividir') return;
    const min1 = Number(formDuracion);
    const check = validarDivisionBloque(modal.bloque.duracionMinutos, min1);
    if (!check.valid) {
      playSound('error');
      setFormError(check.error ?? 'Duración inválida.');
      return;
    }
    try {
      await service.dividirBloque(modal.bloque.id, {
        minutosPrimeraParte: min1,
        clienteIdSegundaParte: formClienteId || null,
        procesoIdSegundaParte: formProcesoId || null,
      });
      playSound('action');
      setModal({ type: 'none' });
      setInfoMsg('Bloque dividido en 2 partes.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al dividir.');
    }
  };

  const submitEditar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal.type !== 'editar') return;
    const duracion = Number(formDuracion);
    const check = validarAjusteConMotivo(duracion, formMotivo);
    if (!check.valid) {
      playSound('error');
      setFormError(check.error ?? 'Datos inválidos.');
      return;
    }
    try {
      await service.editarBloqueConMotivo(modal.bloque.id, {
        duracionMinutos: duracion,
        motivo: formMotivo,
        notas: formNotas,
      });
      playSound('action');
      setModal({ type: 'none' });
      setInfoMsg('Bloque actualizado con motivo registrado.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al editar.');
    }
  };

  const submitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modal.type !== 'manual') return;
    const input = {
      fecha,
      horaInicio: formHoraInicio,
      duracionMinutos: Number(formDuracion),
      clienteId: formClienteId,
      procesoId: formProcesoId,
      notas: formNotas,
    };
    const check = validarBloqueManual(input);
    if (!check.valid) {
      playSound('error');
      setFormError(check.error ?? 'Datos inválidos.');
      return;
    }
    try {
      await service.crearBloqueManual(input);
      playSound('confirm');
      setModal({ type: 'none' });
      setInfoMsg('Bloque manual agregado.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al crear bloque.');
    }
  };

  return (
    <section aria-label="Bandeja de Conciliación Diaria">
      <div className="panel-header">
        <div>
          <h2>Bandeja de Conciliación Diaria</h2>
          <p className="panel-subtitle">
            Fecha: <strong>{fecha}</strong> · Revisa, clasifica y confirma los bloques de tiempo.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            disabled={selectedIds.length < 2}
            onClick={handleFusionar}
          >
            <GitMerge size={16} />
            Fusionar ({selectedIds.length})
          </button>
          <button type="button" className="btn btn-primary" onClick={openManual}>
            <Plus size={16} />+ Manual
          </button>
          <button type="button" className="btn btn-primary" onClick={openMeeting} disabled={Boolean(activeMeeting)}>
            <Video size={16} /> Iniciar reunión
          </button>
        </div>
      </div>

      {activeMeeting && (
        <div className="alert-info" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <span>
            <strong>Reunión en curso:</strong> {activeMeeting.clientName} · {activeMeeting.description} ·{' '}
            {activeMeeting.modality === 'remote' ? 'Remota' : 'Presencial'} · iniciada{' '}
            {new Date(activeMeeting.startedAtUtc).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button type="button" className="btn btn-primary" onClick={() => void handleFinishMeeting()} disabled={meetingBusy}>
            <Square size={14} /> Terminar reunión
          </button>
        </div>
      )}

      <CronometroEnVivo
        clientes={clientes}
        procesos={procesos}
        onRegistrarTiempo={async ({ clienteId, procesoId, duracionMinutos, horaInicio }) => {
          setErrorMsg(null);
          await service.crearBloqueManual({
            fecha,
            horaInicio,
            duracionMinutos,
            clienteId,
            procesoId,
            notas: 'Registrado desde cronómetro en vivo',
          });
          playSound('confirm');
          setInfoMsg(`Tiempo registrado desde cronómetro (${formatDuracion(duracionMinutos)}).`);
          await loadData();
        }}
      />

      <TimelineInteractiva
        bloques={bloques}
        clientes={clientes}
        procesos={procesos}
        activeBloqueId={activeBloqueId}
        onSelectBloque={(bloque) => {
          playSound('tick');
          setActiveBloqueId(bloque.id);
          if (filtroEstado !== 'todos' && filtroEstado !== bloque.estado) {
            setFiltroEstado('todos');
          }
        }}
      />

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total del día</div>
          <div className="stat-value">{formatDuracion(stats.totalMin)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Confirmado</div>
          <div className="stat-value">{formatDuracion(stats.confirmadosMin)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pendientes</div>
          <div className="stat-value">{stats.pendientesCount}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Sin clasificar</div>
          <div className="stat-value">{stats.sinClasificarCount}</div>
        </div>
      </div>

      {errorMsg && (
        <div className="alert-error" role="alert">
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="alert-info" role="status">
          {infoMsg}
        </div>
      )}

      <div className="toolbar">
        <div className="filter-pills" role="tablist" aria-label="Filtrar bloques por estado">
          {(['todos', 'sin_clasificar', 'pendiente', 'confirmado', 'descartado'] as const).map(
            (estado) => (
              <button
                key={estado}
                type="button"
                role="tab"
                aria-selected={filtroEstado === estado}
                className={`pill ${filtroEstado === estado ? 'active' : ''}`}
                onClick={() => setFiltroEstado(estado)}
              >
                {estado === 'todos' ? 'Todos' : ESTADO_LABELS[estado]}
              </button>
            ),
          )}
        </div>
      </div>

      <div className="bloque-list">
        {bloquesFiltrados.length === 0 ? (
          <div className="card">No hay bloques para el filtro seleccionado.</div>
        ) : (
          bloquesFiltrados.map((bloque) => {
            const cliente = bloque.clienteId ? clienteMap.get(bloque.clienteId) : null;
            const proceso = bloque.procesoId ? procesoMap.get(bloque.procesoId) : null;
            const confirmCheck = validarConfirmacionBloque(bloque);

            return (
              <article
                key={bloque.id}
                className={`bloque-card ${
                  bloque.estado === 'sin_clasificar'
                    ? 'sin-clasificar'
                    : bloque.estado === 'confirmado'
                      ? 'confirmado'
                      : bloque.estado === 'descartado'
                        ? 'descartado'
                        : ''
                } ${activeBloqueId === bloque.id ? 'is-highlighted' : ''}`}
                onClick={() => setActiveBloqueId(bloque.id)}
              >
                <div className="bloque-top">
                  <div className="bloque-title-row">
                    <input
                      type="checkbox"
                      aria-label={`Seleccionar bloque ${bloque.horaInicio}`}
                      checked={selectedIds.includes(bloque.id)}
                      disabled={bloque.estado === 'descartado'}
                      onChange={() => toggleSelect(bloque.id)}
                    />
                    <span className="bloque-time">
                      {bloque.horaInicio} – {bloque.horaFin}
                    </span>
                    <span className="bloque-duration">
                      {formatDuracion(bloque.duracionMinutos)}
                    </span>
                    <span className={`status-badge status-${bloque.estado}`}>
                      {ESTADO_LABELS[bloque.estado]}
                    </span>
                    {bloque.origen !== 'automatico' && (
                      <span className="status-badge status-descartado">
                        {bloque.activityDetails?.kind === 'meeting' ? 'Reunión' : bloque.origen === 'manual' ? 'Manual' : 'Retorno idle'}
                      </span>
                    )}
                  </div>

                  <div className="bloque-actions">
                    {bloque.estado !== 'confirmado' && bloque.estado !== 'descartado' && (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        title={
                          confirmCheck.valid
                            ? 'Confirmar bloque'
                            : confirmCheck.error
                        }
                        onClick={() => handleConfirmar(bloque)}
                      >
                        <Check size={14} />
                        Confirmar
                      </button>
                    )}
                    {bloque.estado !== 'descartado' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openReasignar(bloque)}
                        >
                          <RefreshCw size={14} />
                          Reasignar
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={bloque.duracionMinutos < 2}
                          onClick={() => openDividir(bloque)}
                        >
                          <Scissors size={14} />
                          Dividir
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEditar(bloque)}
                        >
                          <Edit3 size={14} />
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDescartar(bloque)}
                        >
                          <Trash2 size={14} />
                          Descartar
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="bloque-meta">
                  <span>
                    <strong>Cliente:</strong> {cliente ? cliente.nombre : 'Sin asignar'}
                  </span>
                  <span>
                    <strong>Proceso:</strong> {proceso ? proceso.nombre : 'Sin asignar'}
                  </span>
                  {bloque.appOrigen && (
                    <span>
                      <strong>App:</strong> {bloque.appOrigen}
                    </span>
                  )}
                </div>

                {bloque.activityDetails?.kind === 'meeting' && (
                  <div className="alert-info" style={{ marginTop: '0.6rem' }}>
                    <strong>Reunión {bloque.activityDetails.modality === 'remote' ? 'remota' : 'presencial'}:</strong>{' '}
                    {bloque.activityDetails.description}
                    {bloque.activityDetails.medium && <> · Medio: {bloque.activityDetails.medium}</>}
                    {bloque.activityDetails.contact && <> · Contacto: {bloque.activityDetails.contact}</>}
                  </div>
                )}

                {bloque.tituloVentana && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    Ventana: <code>{bloque.tituloVentana}</code>
                  </div>
                )}

                {bloque.rutaDetectada && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    <strong>Ruta:</strong> <code>{bloque.rutaDetectada}</code>
                    {bloque.metodoClasificacion === 'folder_path' && (
                      <span> · Nivel 1 (ruta de carpeta)</span>
                    )}
                  </div>
                )}

                {bloque.notas && (
                  <div style={{ fontSize: '0.85rem' }}>
                    <strong>Notas:</strong> {bloque.notas}
                  </div>
                )}

                {bloque.motivoUltimoAjuste && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    <strong>Último motivo:</strong> {bloque.motivoUltimoAjuste}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Modal Reasignar */}
      {modal.type === 'reasignar' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Reasignar bloque">
          <form className="modal-card" onSubmit={submitReasignar}>
            <h3>Reasignar bloque ({modal.bloque.horaInicio}–{modal.bloque.horaFin})</h3>
            {formError && <div className="alert-error">{formError}</div>}
            <div className="form-group">
              <label htmlFor="reasignar-cliente">Cliente</label>
              <select
                id="reasignar-cliente"
                className="form-control"
                value={formClienteId}
                onChange={(e) => setFormClienteId(e.target.value)}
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
              <label htmlFor="reasignar-proceso">Proceso</label>
              <select
                id="reasignar-proceso"
                className="form-control"
                value={formProcesoId}
                onChange={(e) => setFormProcesoId(e.target.value)}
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
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setModal({ type: 'none' })}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                Guardar reasignación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Dividir */}
      {modal.type === 'dividir' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Dividir bloque">
          <form className="modal-card" onSubmit={submitDividir}>
            <h3>
              Dividir bloque ({formatDuracion(modal.bloque.duracionMinutos)})
            </h3>
            {formError && <div className="alert-error">{formError}</div>}
            <div className="form-group">
              <label htmlFor="dividir-minutos">Duración primera parte (minutos)</label>
              <input
                id="dividir-minutos"
                type="number"
                className="form-control"
                value={formDuracion}
                onChange={(e) => setFormDuracion(e.target.value)}
              />
              {modal.bloque.duracionMinutos >= 2 && (
                <div className="split-interactive">
                  <input
                    type="range"
                    aria-label="Deslizador de división"
                    min={1}
                    max={modal.bloque.duracionMinutos - 1}
                    value={
                      Number(formDuracion) > 0 && Number(formDuracion) < modal.bloque.duracionMinutos
                        ? Number(formDuracion)
                        : Math.floor(modal.bloque.duracionMinutos / 2)
                    }
                    onChange={(e) => setFormDuracion(e.target.value)}
                    className="split-slider"
                  />
                  {Number(formDuracion) > 0 && Number(formDuracion) < modal.bloque.duracionMinutos && (
                    <div className="split-visual-bar" aria-hidden="true">
                      <div
                        className="split-part-1"
                        style={{
                          width: `${(Number(formDuracion) / modal.bloque.duracionMinutos) * 100}%`,
                        }}
                      >
                        {modal.bloque.horaInicio}–
                        {addMinutesToHHMM(modal.bloque.horaInicio, Number(formDuracion))}
                      </div>
                      <div
                        className="split-part-2"
                        style={{
                          width: `${
                            ((modal.bloque.duracionMinutos - Number(formDuracion)) /
                              modal.bloque.duracionMinutos) *
                            100
                          }%`,
                        }}
                      >
                        {addMinutesToHHMM(modal.bloque.horaInicio, Number(formDuracion))}–
                        {modal.bloque.horaFin}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <small style={{ color: 'var(--text-muted)' }}>
                Segunda parte:{' '}
                {Number(formDuracion) > 0 && Number(formDuracion) < modal.bloque.duracionMinutos
                  ? `${modal.bloque.duracionMinutos - Number(formDuracion)} min`
                  : 'Duración inválida'}
              </small>
            </div>
            <div className="form-group">
              <label htmlFor="dividir-cliente">Cliente segunda parte (opcional)</label>
              <select
                id="dividir-cliente"
                className="form-control"
                value={formClienteId}
                onChange={(e) => setFormClienteId(e.target.value)}
              >
                <option value="">Sin asignar</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="dividir-proceso">Proceso segunda parte (opcional)</label>
              <select
                id="dividir-proceso"
                className="form-control"
                value={formProcesoId}
                onChange={(e) => setFormProcesoId(e.target.value)}
              >
                <option value="">Sin asignar</option>
                {procesos
                  .filter((p) => p.activo)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
              </select>
            </div>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setModal({ type: 'none' })}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                Dividir bloque
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Editar con motivo */}
      {modal.type === 'editar' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Editar bloque con motivo">
          <form className="modal-card" onSubmit={submitEditar}>
            <h3>Editar tiempo ({modal.bloque.horaInicio}–{modal.bloque.horaFin})</h3>
            {formError && <div className="alert-error">{formError}</div>}
            <div className="form-group">
              <label htmlFor="editar-duracion">Nueva duración (minutos)</label>
              <input
                id="editar-duracion"
                type="number"
                className="form-control"
                value={formDuracion}
                onChange={(e) => setFormDuracion(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="editar-motivo">Motivo del ajuste (obligatorio)</label>
              <input
                id="editar-motivo"
                type="text"
                className="form-control"
                placeholder="Ej. Llamada con cliente no registrada"
                value={formMotivo}
                onChange={(e) => setFormMotivo(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="editar-notas">Notas</label>
              <textarea
                id="editar-notas"
                className="form-control"
                rows={2}
                value={formNotas}
                onChange={(e) => setFormNotas(e.target.value)}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setModal({ type: 'none' })}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                Guardar ajuste
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal + Manual */}
      {modal.type === 'manual' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Nuevo bloque manual">
          <form className="modal-card" onSubmit={submitManual}>
            <h3>Agregar bloque manual</h3>
            {formError && <div className="alert-error">{formError}</div>}
            <div className="form-group">
              <label htmlFor="manual-cliente">Cliente</label>
              <select
                id="manual-cliente"
                className="form-control"
                value={formClienteId}
                onChange={(e) => setFormClienteId(e.target.value)}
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
              <label htmlFor="manual-proceso">Proceso</label>
              <select
                id="manual-proceso"
                className="form-control"
                value={formProcesoId}
                onChange={(e) => setFormProcesoId(e.target.value)}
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
            <div className="form-group">
              <label htmlFor="manual-inicio">Hora de inicio</label>
              <input
                id="manual-inicio"
                type="time"
                className="form-control"
                value={formHoraInicio}
                onChange={(e) => setFormHoraInicio(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="manual-duracion">Duración (minutos)</label>
              <input
                id="manual-duracion"
                type="number"
                className="form-control"
                value={formDuracion}
                onChange={(e) => setFormDuracion(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="manual-notas">Notas</label>
              <textarea
                id="manual-notas"
                className="form-control"
                rows={2}
                value={formNotas}
                onChange={(e) => setFormNotas(e.target.value)}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setModal({ type: 'none' })}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                Crear bloque
              </button>
            </div>
          </form>
        </div>
      )}

      {modal.type === 'meeting' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Iniciar reunión con cliente">
          <form className="modal-card" onSubmit={submitStartMeeting}>
            <h3>Iniciar reunión con cliente</h3>
            <p className="panel-subtitle">El inicio y el cierre se registran con hora del servidor. La captura automática se pausa durante la reunión.</p>
            {formError && <div className="alert-error" role="alert">{formError}</div>}
            <div className="form-group">
              <label htmlFor="meeting-client">Cliente</label>
              <select id="meeting-client" className="form-control" value={formClienteId} onChange={(e) => setFormClienteId(e.target.value)}>
                <option value="">-- Seleccionar cliente --</option>
                {clientes.filter((client) => client.activo).map((client) => <option key={client.id} value={client.id}>{client.nombre}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="meeting-process">Proceso</label>
              <select id="meeting-process" className="form-control" value={formProcesoId} onChange={(e) => setFormProcesoId(e.target.value)}>
                <option value="">-- Seleccionar proceso --</option>
                {procesos.filter((process) => process.activo).map((process) => <option key={process.id} value={process.id}>{process.codigo} — {process.nombre}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="meeting-modality">Modalidad</label>
              <select id="meeting-modality" className="form-control" value={meetingModality} onChange={(e) => setMeetingModality(e.target.value as 'remote' | 'in_person')}>
                <option value="remote">Remota</option>
                <option value="in_person">Presencial</option>
              </select>
            </div>
            {meetingModality === 'remote' && (
              <div className="form-group">
                <label htmlFor="meeting-medium">Medio remoto</label>
                <input id="meeting-medium" className="form-control" value={meetingMedium} onChange={(e) => setMeetingMedium(e.target.value)} placeholder="Google Meet, Zoom, Teams..." />
              </div>
            )}
            <div className="form-group">
              <label htmlFor="meeting-contact">Contacto (opcional)</label>
              <input id="meeting-contact" className="form-control" value={meetingContact} onChange={(e) => setMeetingContact(e.target.value)} placeholder="Nombre del contacto del cliente" />
            </div>
            <div className="form-group">
              <label htmlFor="meeting-description">Motivo o actividad</label>
              <textarea id="meeting-description" className="form-control" rows={2} maxLength={240} value={meetingDescription} onChange={(e) => setMeetingDescription(e.target.value)} placeholder="Ej. Revisión de nómina de noviembre" />
            </div>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setModal({ type: 'none' })} disabled={meetingBusy}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={meetingBusy}><Video size={14} /> Iniciar cronómetro</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
