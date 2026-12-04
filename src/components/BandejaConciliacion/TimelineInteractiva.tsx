import { useMemo, useState } from 'react';
import type { BloqueTiempo, Cliente, Proceso } from '../../models';
import { formatDuracion, hhmmToMinutes } from '../../utils/timeAndValidations';

export interface TimelineInteractivaProps {
  bloques: BloqueTiempo[];
  clientes: Cliente[];
  procesos: Proceso[];
  activeBloqueId: string | null;
  onSelectBloque: (bloque: BloqueTiempo) => void;
}

export function TimelineInteractiva({
  bloques,
  clientes,
  procesos,
  activeBloqueId,
  onSelectBloque,
}: TimelineInteractivaProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const clienteMap = useMemo(
    () => new Map(clientes.map((c) => [c.id, c])),
    [clientes],
  );
  const procesoMap = useMemo(
    () => new Map(procesos.map((p) => [p.id, p])),
    [procesos],
  );

  const activos = useMemo(
    () => bloques.filter((b) => b.estado !== 'descartado'),
    [bloques],
  );

  const { startMin, endMin } = useMemo(() => {
    const defaultStart = 8 * 60;
    const defaultEnd = 19 * 60;
    if (activos.length === 0) return { startMin: defaultStart, endMin: defaultEnd };
    const minStart = Math.min(
      defaultStart,
      ...activos.map((b) => hhmmToMinutes(b.horaInicio)),
    );
    const maxEnd = Math.max(
      defaultEnd,
      ...activos.map((b) => hhmmToMinutes(b.horaFin)),
    );
    return { startMin: minStart, endMin: Math.max(maxEnd, minStart + 60) };
  }, [activos]);

  const totalSpan = endMin - startMin;

  const { totalMin, confirmadosMin, pctConfirmado } = useMemo(() => {
    const total = activos.reduce((acc, b) => acc + b.duracionMinutos, 0);
    const conf = activos
      .filter((b) => b.estado === 'confirmado')
      .reduce((acc, b) => acc + b.duracionMinutos, 0);
    const pct = total > 0 ? Math.round((conf / total) * 100) : 0;
    return { totalMin: total, confirmadosMin: conf, pctConfirmado: pct };
  }, [activos]);

  const inspected = useMemo(() => {
    const targetId = hoveredId ?? activeBloqueId;
    return targetId ? bloques.find((b) => b.id === targetId) ?? null : null;
  }, [hoveredId, activeBloqueId, bloques]);

  const hourMarks = useMemo(() => {
    const marks: number[] = [];
    const firstHour = Math.ceil(startMin / 60);
    const lastHour = Math.floor(endMin / 60);
    for (let h = firstHour; h <= lastHour; h += 2) {
      marks.push(h);
    }
    return marks;
  }, [startMin, endMin]);

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pctConfirmado / 100) * circumference;

  return (
    <div className="timeline-panel" aria-label="Línea de tiempo interactiva del día">
      <div className="timeline-ring-box">
        <svg width="68" height="68" viewBox="0 0 68 68" className="progress-ring" aria-hidden="true">
          <defs>
            <linearGradient id="timeline-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#65a30d" />
              <stop offset="100%" stopColor="#78b848" />
            </linearGradient>
          </defs>
          <circle
            cx="34"
            cy="34"
            r={radius}
            fill="none"
            stroke="var(--surface-hover)"
            strokeWidth="7"
          />
          <circle
            cx="34"
            cy="34"
            r={radius}
            fill="none"
            stroke="url(#timeline-ring-grad)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 34 34)"
            style={{ transition: 'stroke-dashoffset 0.35s ease' }}
          />
          <text
            x="34"
            y="38"
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="var(--text)"
          >
            {pctConfirmado}%
          </text>
        </svg>
        <div>
          <div className="timeline-ring-title">Progreso del día</div>
          <div className="timeline-ring-sub">
            {formatDuracion(confirmadosMin)} de {formatDuracion(totalMin)} confirmados
          </div>
          <div className="timeline-legend" aria-hidden="true">
            <span className="timeline-legend-item">
              <span className="timeline-legend-dot" style={{ background: 'var(--success)' }} />
              Confirmado
            </span>
            <span className="timeline-legend-item">
              <span className="timeline-legend-dot" style={{ background: 'var(--primary)' }} />
              Pendiente
            </span>
            <span className="timeline-legend-item">
              <span className="timeline-legend-dot" style={{ background: 'var(--warning)' }} />
              Sin clasificar
            </span>
          </div>
        </div>
      </div>

      <div className="timeline-track-wrapper">
        <div className="timeline-hours">
          {hourMarks.map((h) => {
            const leftPct = ((h * 60 - startMin) / totalSpan) * 100;
            return (
              <span
                key={h}
                className="timeline-hour-label"
                style={{ left: `${leftPct}%` }}
              >
                {String(h).padStart(2, '0')}:00
              </span>
            );
          })}
        </div>

        <div className="timeline-track">
          {hourMarks.map((h) => {
            const leftPct = ((h * 60 - startMin) / totalSpan) * 100;
            return (
              <span
                key={`grid-${h}`}
                className="timeline-gridline"
                style={{ left: `${leftPct}%` }}
                aria-hidden="true"
              />
            );
          })}
          {activos.map((b) => {
            const bStart = hhmmToMinutes(b.horaInicio);
            const leftPct = Math.max(0, ((bStart - startMin) / totalSpan) * 100);
            const widthPct = Math.max(1.5, (b.duracionMinutos / totalSpan) * 100);
            const proceso = b.procesoId ? procesoMap.get(b.procesoId) : null;
            const color =
              b.estado === 'sin_clasificar'
                ? '#d97706'
                : b.estado === 'confirmado'
                  ? '#78b848'
                  : proceso?.color ?? '#3b82f6';
            const isSelected = activeBloqueId === b.id;

            return (
              <button
                key={b.id}
                type="button"
                className={`timeline-segment ${isSelected ? 'selected' : ''} ${
                  b.estado === 'confirmado' ? 'is-confirmed' : ''
                }`}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  backgroundColor: color,
                }}
                title={`${b.horaInicio}–${b.horaFin} (${formatDuracion(b.duracionMinutos)})`}
                aria-label={`Ir al bloque ${b.horaInicio} a ${b.horaFin}`}
                onMouseEnter={() => setHoveredId(b.id)}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(b.id)}
                onBlur={() => setHoveredId(null)}
                onClick={() => onSelectBloque(b)}
              />
            );
          })}
        </div>

        <div className="timeline-inspector">
          {inspected ? (
            <>
              <strong>
                {inspected.horaInicio} → {inspected.horaFin}
              </strong>{' '}
              ({formatDuracion(inspected.duracionMinutos)}) ·{' '}
              {inspected.clienteId
                ? clienteMap.get(inspected.clienteId)?.nombre ?? 'Cliente'
                : 'Sin cliente'}{' '}
              —{' '}
              {inspected.procesoId
                ? procesoMap.get(inspected.procesoId)?.nombre ?? 'Proceso'
                : 'Sin clasificar'}
            </>
          ) : (
            <span>Pasa el cursor o haz clic en un segmento de la línea de tiempo para inspeccionarlo.</span>
          )}
        </div>
      </div>
    </div>
  );
}
