import { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderPlus, Lock, Plus, Save, Tag, X } from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import type { Cliente, IConciliacionService } from '../../models';
import { formatFirebaseError } from '../../utils/formatFirebaseError';

export interface ClientesPanelProps {
  service: IConciliacionService;
}

export function ClientesPanel({ service }: ClientesPanelProps) {
  const { profile } = useAuth();
  const canManageClients = profile?.role === 'ADMIN' || profile?.role === 'SUPERUSER';
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [busqueda, setBusqueda] = useState('');
  const [nuevoPath, setNuevoPath] = useState('');
  const [nuevoAlias, setNuevoAlias] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Nuevo cliente modal/inline
  const [creando, setCreando] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [rfcNuevo, setRfcNuevo] = useState('');

  const loadClientes = useCallback(async () => {
    const list = await service.getClientes();
    setClientes(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
    }
  }, [service, selectedId]);

  useEffect(() => {
    void loadClientes();
  }, [loadClientes]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(
      (c) =>
        c.nombre.toLowerCase().includes(q) ||
        c.rfc.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.toLowerCase().includes(q)),
    );
  }, [clientes, busqueda]);

  const seleccionado = useMemo(
    () => clientes.find((c) => c.id === selectedId) ?? null,
    [clientes, selectedId],
  );

  const handleAddPath = async () => {
    if (!seleccionado) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmed = nuevoPath.trim();
    if (!trimmed) {
      setErrorMsg('Ingresa una ruta de carpeta válida.');
      return;
    }
    if (seleccionado.folderPaths.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg('Esa ruta ya está registrada para este cliente.');
      return;
    }
    const updated = await service.actualizarRutasYAliasesCliente(
      seleccionado.id,
      [...seleccionado.folderPaths, trimmed],
      seleccionado.aliases,
    );
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setNuevoPath('');
    setInfoMsg('Ruta agregada.');
  };

  const handleRemovePath = async (pathToRemove: string) => {
    if (!seleccionado) return;
    const updated = await service.actualizarRutasYAliasesCliente(
      seleccionado.id,
      seleccionado.folderPaths.filter((p) => p !== pathToRemove),
      seleccionado.aliases,
    );
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleAddAlias = async () => {
    if (!seleccionado) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmed = nuevoAlias.trim();
    if (!trimmed) {
      setErrorMsg('Ingresa un alias válido.');
      return;
    }
    if (seleccionado.aliases.some((a) => a.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg('Ese alias ya existe para este cliente.');
      return;
    }
    const updated = await service.actualizarRutasYAliasesCliente(
      seleccionado.id,
      seleccionado.folderPaths,
      [...seleccionado.aliases, trimmed],
    );
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setNuevoAlias('');
    setInfoMsg('Alias agregado.');
  };

  const handleRemoveAlias = async (aliasToRemove: string) => {
    if (!seleccionado) return;
    const updated = await service.actualizarRutasYAliasesCliente(
      seleccionado.id,
      seleccionado.folderPaths,
      seleccionado.aliases.filter((a) => a !== aliasToRemove),
    );
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleCrearCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const created = await service.guardarCliente({
        nombre: nombreNuevo,
        rfc: rfcNuevo,
        activo: true,
        folderPaths: [],
        aliases: [],
      });
      setClientes((prev) => [...prev, created]);
      setSelectedId(created.id);
      setNombreNuevo('');
      setRfcNuevo('');
      setCreando(false);
      setInfoMsg(`Cliente "${created.nombre}" creado.`);
    } catch (err) {
      const formatted = formatFirebaseError(err, 'Error al crear cliente.');
      setPermissionDenied(formatted.isPermissionDenied);
      setErrorMsg(formatted.message);
    }
  };

  return (
    <section aria-label="Clientes: Rutas y Aliases">
      <div className="panel-header">
        <div>
          <h2>Clientes — Carpetas y palabras clave</h2>
          <p className="panel-subtitle">
            Indica en qué carpetas guardas los archivos de cada cliente y cómo aparecen en tus programas para asignarlos en automático.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canManageClients}
          title={
            canManageClients
              ? 'Registrar un nuevo cliente'
              : 'Solo un Administrador puede crear o editar clientes'
          }
          onClick={() => setCreando((v) => !v)}
        >
          <Plus size={16} />
          Nuevo cliente
        </button>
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
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#92400e',
              padding: '2px',
            }}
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

      {creando && (
        <form className="card" style={{ marginBottom: '1rem' }} onSubmit={handleCrearCliente}>
          <h3 style={{ marginTop: 0 }}>Registrar cliente</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="form-group">
              <label htmlFor="nuevo-cliente-nombre">Razón social / Nombre</label>
              <input
                id="nuevo-cliente-nombre"
                className="form-control"
                value={nombreNuevo}
                onChange={(e) => setNombreNuevo(e.target.value)}
                placeholder="Ej. Constructora Delta S.A."
              />
            </div>
            <div className="form-group">
              <label htmlFor="nuevo-cliente-rfc">RFC</label>
              <input
                id="nuevo-cliente-rfc"
                className="form-control"
                value={rfcNuevo}
                onChange={(e) => setRfcNuevo(e.target.value)}
                placeholder="CDE200101ABC"
              />
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setCreando(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              <Save size={15} />
              Guardar cliente
            </button>
          </div>
        </form>
      )}

      <div className="split-layout">
        <div className="card">
          <div className="form-group">
            <label htmlFor="buscar-cliente">Buscar cliente</label>
            <input
              id="buscar-cliente"
              className="form-control"
              placeholder="Nombre, RFC o alias..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          {filtrados.map((c) => {
            const initials = c.nombre
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() ?? '')
              .join('');
            return (
              <button
                key={c.id}
                type="button"
                className={`list-item client-list-item ${c.id === selectedId ? 'active' : ''}`}
                onClick={() => setSelectedId(c.id)}
              >
                <span className="client-avatar" aria-hidden="true">
                  {initials || 'CL'}
                </span>
                <span className="client-list-info">
                  <strong>{c.nombre}</strong>
                  <small>
                    RFC: {c.rfc} · {c.folderPaths.length} rutas · {c.aliases.length} aliases
                  </small>
                </span>
              </button>
            );
          })}
        </div>

        <div className="card">
          {!seleccionado ? (
            <p className="summary-empty">Selecciona un cliente para editar sus rutas y aliases.</p>
          ) : (
            <div>
              <div className="client-detail-head">
                <span className="client-avatar client-avatar-lg" aria-hidden="true">
                  {seleccionado.nombre
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() ?? '')
                    .join('') || 'CL'}
                </span>
                <div>
                  <h3 style={{ margin: 0 }}>{seleccionado.nombre}</h3>
                  <p className="panel-subtitle" style={{ marginTop: '0.2rem' }}>
                    RFC: <code>{seleccionado.rfc}</code> · {seleccionado.folderPaths.length} carpetas ·{' '}
                    {seleccionado.aliases.length} aliases
                  </p>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="input-folder-path">
                  <FolderPlus size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Carpetas del cliente (folderPaths)
                </label>
                <span className="field-help">
                  Si trabajas dentro de estas carpetas, el sistema asociará tu tiempo a este cliente.
                </span>
                <div className="inline-add">
                  <input
                    id="input-folder-path"
                    className="form-control"
                    placeholder="Ej. C:\Despacho\Clientes\GrupoAlfa\2026"
                    value={nuevoPath}
                    onChange={(e) => setNuevoPath(e.target.value)}
                  />
                  <button type="button" className="btn btn-primary" onClick={handleAddPath}>
                    Agregar ruta
                  </button>
                </div>
                <div className="chip-list">
                  {seleccionado.folderPaths.length === 0 ? (
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Sin rutas registradas.
                    </span>
                  ) : (
                    seleccionado.folderPaths.map((path) => (
                      <span key={path} className="chip">
                        <code>{path}</code>
                        <button
                          type="button"
                          aria-label={`Eliminar ruta ${path}`}
                          onClick={() => handleRemovePath(path)}
                        >
                          ×
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }} />

              <div className="form-group">
                <label htmlFor="input-alias">
                  <Tag size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  aliases (palabras clave en ventanas / archivos)
                </label>
                <span className="field-help">
                  Nombres abreviados o textos que suelen aparecer en el título de Excel, PDF o sistema contable.
                </span>
                <div className="inline-add">
                  <input
                    id="input-alias"
                    className="form-control"
                    placeholder="Ej. Grupo Alfa, GIA Alfa"
                    value={nuevoAlias}
                    onChange={(e) => setNuevoAlias(e.target.value)}
                  />
                  <button type="button" className="btn btn-primary" onClick={handleAddAlias}>
                    Agregar alias
                  </button>
                </div>
                <div className="chip-list">
                  {seleccionado.aliases.length === 0 ? (
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Sin aliases registrados.
                    </span>
                  ) : (
                    seleccionado.aliases.map((alias) => (
                      <span key={alias} className="chip">
                        {alias}
                        <button
                          type="button"
                          aria-label={`Eliminar alias ${alias}`}
                          onClick={() => handleRemoveAlias(alias)}
                        >
                          ×
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
