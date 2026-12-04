import { useCallback, useEffect, useState } from 'react';
import { Lock, Plus, Save, Settings, Sparkles, X } from 'lucide-react';
import type {
  AccionIdlePorDefecto,
  CategoriaProceso,
  IConciliacionService,
  IdleConfig,
  Proceso,
} from '../../models';
import { formatFirebaseError } from '../../utils/formatFirebaseError';
import { validarIdleConfig } from '../../utils/timeAndValidations';

const OFFICIAL_PROCESSES: Array<{
  id: string;
  codigo: string;
  nombre: string;
  categoria: CategoriaProceso;
}> = [
  { id: 'official_01', codigo: 'PROC-01', nombre: 'CONSTANCIA DE SITUACION FISCAL Y 32-D (IMSS-SAT-INFO)', categoria: 'fiscal' },
  { id: 'official_02', codigo: 'PROC-02', nombre: 'IMPUESTOS FEDERALES Y ESTATALES', categoria: 'fiscal' },
  { id: 'official_03', codigo: 'PROC-03', nombre: 'NOMINA', categoria: 'nomina' },
  { id: 'official_04', codigo: 'PROC-04', nombre: 'FACTURACION Y COMPLEMENTO', categoria: 'administrativo' },
  { id: 'official_05', codigo: 'PROC-05', nombre: 'INFORMATIVA FEDERAL DIOT', categoria: 'fiscal' },
  { id: 'official_06', codigo: 'PROC-06', nombre: 'S.S. SUA-SIPARE-IDSE-CONCILIACION', categoria: 'nomina' },
  { id: 'official_07', codigo: 'PROC-07', nombre: 'MOVIMIENTOS IMSS', categoria: 'nomina' },
  { id: 'official_08', codigo: 'PROC-08', nombre: 'CONTABILIDAD ELECTRONICA', categoria: 'contabilidad' },
  { id: 'official_09', codigo: 'PROC-09', nombre: 'INFORMATIVAS S.S. ICSOE-SISUB-SIROC', categoria: 'nomina' },
  { id: 'official_10', codigo: 'PROC-10', nombre: 'ESTADOS FINANCIEROS', categoria: 'contabilidad' },
  { id: 'official_11', codigo: 'PROC-11', nombre: 'CONTABILIDAD', categoria: 'contabilidad' },
  { id: 'official_12', codigo: 'PROC-12', nombre: 'PAPELES DE TRABAJO - DETERM. DE IMPUESTOS', categoria: 'fiscal' },
  { id: 'official_13', codigo: 'PROC-13', nombre: 'MEDIOS DE DEFENSA', categoria: 'fiscal' },
  { id: 'official_14', codigo: 'PROC-14', nombre: 'ATENCION A CLIENTE - REUNION', categoria: 'administrativo' },
];

export interface AdminPanelProps {
  service: IConciliacionService;
}

export function AdminPanel({ service }: AdminPanelProps) {
  const [procesos, setProcesos] = useState<Proceso[]>([]);
  const [idleConfig, setIdleConfig] = useState<IdleConfig | null>(null);
  const [nuevaAppExcluida, setNuevaAppExcluida] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [seedingOfficial, setSeedingOfficial] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Nuevo proceso
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState<CategoriaProceso>('contabilidad');
  const [facturable, setFacturable] = useState(true);

  const loadAdmin = useCallback(async () => {
    const [p, cfg] = await Promise.all([
      service.getProcesos(),
      service.getIdleConfig(),
    ]);
    const existingNames = new Set(p.map((x) => x.nombre.trim().toUpperCase()));
    const missing = OFFICIAL_PROCESSES.filter(
      (proc) => !existingNames.has(proc.nombre.toUpperCase()),
    );
    if (missing.length > 0) {
      try {
        for (const proc of missing) {
          await service.guardarProceso({
            id: proc.id,
            codigo: proc.codigo,
            nombre: proc.nombre,
            categoria: proc.categoria,
            facturable: true,
            activo: true,
            color: '#2563eb',
          });
        }
        const refreshed = await service.getProcesos();
        setProcesos(refreshed);
        setIdleConfig(cfg);
        return;
      } catch (err) {
        const formatted = formatFirebaseError(err, 'No se pudieron cargar los procesos oficiales.');
        setPermissionDenied(formatted.isPermissionDenied);
        setErrorMsg(formatted.message);
      }
    }
    setProcesos(p);
    setIdleConfig(cfg);
  }, [service]);

  useEffect(() => {
    void loadAdmin();
  }, [loadAdmin]);

  const handleCrearProceso = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const created = await service.guardarProceso({
        codigo,
        nombre,
        categoria,
        facturable,
        activo: true,
        color: '#2563eb',
      });
      setProcesos((prev) => [...prev, created]);
      setCodigo('');
      setNombre('');
      setInfoMsg(`Proceso "${created.nombre}" agregado al catálogo.`);
    } catch (err) {
      const formatted = formatFirebaseError(err, 'Error al guardar proceso.');
      setPermissionDenied(formatted.isPermissionDenied);
      setErrorMsg(formatted.message);
    }
  };

  const handleCargarOficiales = async () => {
    setErrorMsg(null);
    setPermissionDenied(false);
    setInfoMsg(null);
    setSeedingOfficial(true);
    try {
      const existingNames = new Set(procesos.map((p) => p.nombre.trim().toUpperCase()));
      let added = 0;
      for (const proc of OFFICIAL_PROCESSES) {
        if (existingNames.has(proc.nombre.toUpperCase())) continue;
        await service.guardarProceso({
          id: proc.id,
          codigo: proc.codigo,
          nombre: proc.nombre,
          categoria: proc.categoria,
          facturable: true,
          activo: true,
          color: '#2563eb',
        });
        added += 1;
      }
      await loadAdmin();
      setInfoMsg(
        added > 0
          ? `Se cargaron ${added} procesos oficiales en el catálogo.`
          : 'Los 14 procesos oficiales ya están cargados.',
      );
    } catch (err) {
      const formatted = formatFirebaseError(err, 'Error al cargar procesos oficiales.');
      setPermissionDenied(formatted.isPermissionDenied);
      setErrorMsg(formatted.message);
    } finally {
      setSeedingOfficial(false);
    }
  };

  const handleToggleProceso = async (id: string) => {
    try {
      const updated = await service.toggleProcesoActivo(id);
      setProcesos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      const formatted = formatFirebaseError(err, 'Error al actualizar el proceso.');
      setPermissionDenied(formatted.isPermissionDenied);
      setErrorMsg(formatted.message);
    }
  };

  const handleGuardarIdle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idleConfig) return;
    setErrorMsg(null);
    setPermissionDenied(false);
    setInfoMsg(null);
    const check = validarIdleConfig(idleConfig);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Configuración de idle inválida.');
      return;
    }
    try {
      const saved = await service.guardarIdleConfig(idleConfig);
      setIdleConfig(saved);
      setInfoMsg('Configuración de idle guardada.');
    } catch (err) {
      const formatted = formatFirebaseError(err, 'Error al guardar config de idle.');
      setPermissionDenied(formatted.isPermissionDenied);
      setErrorMsg(formatted.message);
    }
  };

  const handleAddAppExcluida = () => {
    if (!idleConfig) return;
    const trimmed = nuevaAppExcluida.trim();
    if (!trimmed) return;
    if (!idleConfig.appsExcluidas.includes(trimmed)) {
      setIdleConfig({
        ...idleConfig,
        appsExcluidas: [...idleConfig.appsExcluidas, trimmed],
      });
    }
    setNuevaAppExcluida('');
  };

  const handleRemoveAppExcluida = (app: string) => {
    if (!idleConfig) return;
    setIdleConfig({
      ...idleConfig,
      appsExcluidas: idleConfig.appsExcluidas.filter((a) => a !== app),
    });
  };

  return (
    <section aria-label="Administración: Catálogo de Procesos y Configuración de Idle">
      <div className="panel-header">
        <div>
          <h2>Admin — Catálogo de procesos y reglas de pausa</h2>
          <p className="panel-subtitle">
            Administra los tipos de trabajo contable disponibles y qué hace el sistema cuando detecta una pausa.
          </p>
        </div>
      </div>

      {errorMsg && permissionDenied && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.75rem',
            padding: '0.875rem 1rem',
            marginBottom: '1rem',
            borderRadius: '0.5rem',
            border: '1px solid #f59e0b',
            backgroundColor: '#fffbeb',
            color: '#92400e',
          }}
        >
          <Lock size={18} style={{ flexShrink: 0, marginTop: '2px', color: '#d97706' }} />
          <div style={{ flex: 1 }}>
            <strong style={{ display: 'block', marginBottom: '0.2rem' }}>
              Permisos insuficientes
            </strong>
            <span style={{ fontSize: '0.9rem' }}>{errorMsg}</span>
          </div>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => {
              setErrorMsg(null);
              setPermissionDenied(false);
            }}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#92400e' }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {errorMsg && !permissionDenied && (
        <div className="alert-error" role="alert">
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="alert-info" role="status">
          {infoMsg}
        </div>
      )}

      <div className="split-layout" style={{ gridTemplateColumns: '1.2fr 1fr' }}>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Catálogo de procesos</h3>
            <button
              type="button"
              className="btn btn-sm"
              disabled={seedingOfficial}
              onClick={handleCargarOficiales}
            >
              <Sparkles size={14} />
              {seedingOfficial ? 'Cargando...' : 'Cargar 14 procesos oficiales'}
            </button>
          </div>
          <form onSubmit={handleCrearProceso} style={{ marginBottom: '1rem' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '110px 1fr 140px',
                gap: '0.5rem',
                marginBottom: '0.5rem',
              }}
            >
              <input
                aria-label="Código del proceso"
                className="form-control"
                placeholder="Código"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
              />
              <input
                aria-label="Nombre del proceso"
                className="form-control"
                placeholder="Nombre del proceso"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
              />
              <select
                aria-label="Categoría del proceso"
                className="form-control"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value as CategoriaProceso)}
              >
                <option value="contabilidad">Contabilidad</option>
                <option value="fiscal">Fiscal</option>
                <option value="nomina">Nómina</option>
                <option value="auditoria">Auditoría</option>
                <option value="administrativo">Administrativo</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '0.86rem', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={facturable}
                  onChange={(e) => setFacturable(e.target.checked)}
                />
                Facturable
              </label>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} />
                Agregar proceso
              </button>
            </div>
          </form>

          <table className="table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th>Categoría</th>
                <th>Facturable</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {procesos.map((p) => (
                <tr key={p.id}>
                  <td>
                    <code>{p.codigo}</code>
                  </td>
                  <td>
                    <span className="process-name-cell">
                      <span
                        className="process-color-dot"
                        style={{ backgroundColor: p.color }}
                        aria-hidden="true"
                      />
                      {p.nombre}
                    </span>
                  </td>
                  <td>
                    <span className="cat-badge">{p.categoria}</span>
                  </td>
                  <td>
                    <span className={`bill-badge ${p.facturable ? 'is-billable' : ''}`}>
                      {p.facturable ? 'Sí' : 'No'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`btn btn-sm ${p.activo ? 'btn-status-active' : 'btn-status-inactive'}`}
                      onClick={() => handleToggleProceso(p.id)}
                    >
                      {p.activo ? 'Activo' : 'Inactivo'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Settings size={18} />
            Configuración de Idle
          </h3>
          {idleConfig && (
            <form onSubmit={handleGuardarIdle}>
              <div className="form-group">
                <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={idleConfig.habilitado}
                    onChange={(e) =>
                      setIdleConfig({ ...idleConfig, habilitado: e.target.checked })
                    }
                  />
                  Detección de inactividad habilitada
                </label>
              </div>

              <div className="form-group">
                <label htmlFor="idle-umbral">Umbral de inactividad (minutos)</label>
                <span className="field-help">
                  Minutos sin mover el ratón o teclado antes de registrar una pausa.
                </span>
                <input
                  id="idle-umbral"
                  type="number"
                  className="form-control"
                  value={idleConfig.umbralMinutos}
                  onChange={(e) =>
                    setIdleConfig({
                      ...idleConfig,
                      umbralMinutos: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="form-group">
                <label htmlFor="idle-accion">Acción por defecto al retornar</label>
                <select
                  id="idle-accion"
                  className="form-control"
                  value={idleConfig.accionPorDefecto}
                  onChange={(e) =>
                    setIdleConfig({
                      ...idleConfig,
                      accionPorDefecto: e.target.value as AccionIdlePorDefecto,
                    })
                  }
                >
                  <option value="preguntar">Mostrar popup de retorno</option>
                  <option value="asignar_ultimo">Asignar al último bloque</option>
                  <option value="descartar">Descartar automáticamente</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="idle-recordatorio">Recordatorio cada (minutos)</label>
                <input
                  id="idle-recordatorio"
                  type="number"
                  className="form-control"
                  value={idleConfig.recordatorioCadaMinutos}
                  onChange={(e) =>
                    setIdleConfig({
                      ...idleConfig,
                      recordatorioCadaMinutos: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                <div className="form-group">
                  <label htmlFor="idle-inicio">Inicio horario laboral</label>
                  <input
                    id="idle-inicio"
                    type="time"
                    className="form-control"
                    value={idleConfig.horarioLaboralInicio}
                    onChange={(e) =>
                      setIdleConfig({
                        ...idleConfig,
                        horarioLaboralInicio: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="idle-fin">Fin horario laboral</label>
                  <input
                    id="idle-fin"
                    type="time"
                    className="form-control"
                    value={idleConfig.horarioLaboralFin}
                    onChange={(e) =>
                      setIdleConfig({
                        ...idleConfig,
                        horarioLaboralFin: e.target.value,
                      })
                    }
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="idle-app-excluida">Apps excluidas de idle</label>
                <span className="field-help">
                  Programas donde no usas teclado/ratón pero sigues trabajando (ej. videollamadas).
                </span>
                <div className="inline-add">
                  <input
                    id="idle-app-excluida"
                    className="form-control"
                    placeholder="Ej. Meet.exe"
                    value={nuevaAppExcluida}
                    onChange={(e) => setNuevaAppExcluida(e.target.value)}
                  />
                  <button type="button" className="btn" onClick={handleAddAppExcluida}>
                    Añadir
                  </button>
                </div>
                <div className="chip-list">
                  {idleConfig.appsExcluidas.map((app) => (
                    <span key={app} className="chip">
                      {app}
                      <button
                        type="button"
                        aria-label={`Quitar app ${app}`}
                        onClick={() => handleRemoveAppExcluida(app)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  <Save size={15} />
                  Guardar config de idle
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
