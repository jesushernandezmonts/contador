import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Save } from 'lucide-react';
import type { Cliente, Proceso } from '../../models';
import { playSound } from '../../utils/soundEffects';

export interface CronometroEnVivoProps {
  clientes: Cliente[];
  procesos: Proceso[];
  autoStart?: boolean;
  onRegistrarTiempo: (params: {
    clienteId: string;
    procesoId: string;
    duracionMinutos: number;
    horaInicio: string;
  }) => Promise<void>;
}

function formatClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CronometroEnVivo({
  clientes,
  procesos,
  autoStart = false,
  onRegistrarTiempo,
}: CronometroEnVivoProps) {
  const [running, setRunning] = useState(autoStart);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [startedAt, setStartedAt] = useState<string | null>(() => {
    if (!autoStart) return null;
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [clienteId, setClienteId] = useState('');
  const [procesoId, setProcesoId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!clienteId && clientes.length > 0) setClienteId(clientes[0].id);
  }, [clientes, clienteId]);

  useEffect(() => {
    if (!procesoId && procesos.length > 0) {
      const activo = procesos.find((p) => p.activo);
      if (activo) setProcesoId(activo.id);
    }
  }, [procesos, procesoId]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const handleToggle = () => {
    playSound('tick');
    if (!running && !startedAt) {
      const now = new Date();
      setStartedAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      );
    }
    setRunning((prev) => !prev);
  };

  const handleReset = () => {
    playSound('action');
    setRunning(false);
    setElapsedSec(0);
    setStartedAt(null);
  };

  const handleRegistrar = async () => {
    if (!clienteId || !procesoId) return;
    setSaving(true);
    try {
      const minutos = Math.max(1, Math.round(elapsedSec / 60));
      const now = new Date();
      const fallbackHora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      await onRegistrarTiempo({
        clienteId,
        procesoId,
        duracionMinutos: minutos,
        horaInicio: startedAt ?? fallbackHora,
      });
      setElapsedSec(0);
      if (autoStart) {
        setRunning(true);
        setStartedAt(fallbackHora);
      } else {
        setRunning(false);
        setStartedAt(null);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`timer-bar ${running ? 'is-running' : ''}`} aria-label="Cronómetro en vivo">
      <div className="timer-status">
        <span className={`timer-dot ${running ? 'pulse' : ''}`} aria-hidden="true" />
        <span className="timer-digits">{formatClock(elapsedSec)}</span>
        {startedAt && <span className="timer-started-tag">Inicio {startedAt}</span>}
      </div>

      <div className="timer-selectors">
        <select
          aria-label="Cliente del cronómetro"
          className="form-control form-control-sm"
          value={clienteId}
          onChange={(e) => setClienteId(e.target.value)}
        >
          {clientes.length === 0 && (
            <option value="">Sin clientes (crea uno en Clientes)</option>
          )}
          {clientes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>

        <select
          aria-label="Proceso del cronómetro"
          className="form-control form-control-sm"
          value={procesoId}
          onChange={(e) => setProcesoId(e.target.value)}
        >
          {procesos.filter((p) => p.activo).length === 0 && (
            <option value="">Sin procesos activos</option>
          )}
          {procesos
            .filter((p) => p.activo)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo} — {p.nombre}
              </option>
            ))}
        </select>
      </div>

      <div className="timer-actions">
        <button
          type="button"
          className={`btn btn-sm ${running ? 'btn-warning' : 'btn-primary'}`}
          onClick={handleToggle}
        >
          {running ? <Pause size={14} /> : <Play size={14} />}
          {running ? 'Pausar' : 'Iniciar'}
        </button>

        <button
          type="button"
          className="btn btn-sm"
          disabled={elapsedSec === 0}
          onClick={handleReset}
          title="Reiniciar cronómetro"
        >
          <RotateCcw size={14} />
        </button>

        <button
          type="button"
          className="btn btn-success btn-sm"
          disabled={elapsedSec === 0 || saving || !clienteId || !procesoId}
          onClick={handleRegistrar}
        >
          <Save size={14} />
          Registrar
        </button>
      </div>
    </div>
  );
}
