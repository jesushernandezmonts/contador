import type {
  BloqueTiempo,
  CrearBloqueManualInput,
  IdleConfig,
} from '../models';

export function hhmmToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesToHHMM(hhmm: string, deltaMinutes: number): string {
  return minutesToHHMM(hhmmToMinutes(hhmm) + deltaMinutes);
}

export function formatDuracion(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Regla UI 1: No confirmar bloques "Sin clasificar" (ni bloques sin cliente o proceso asignado).
 */
export function validarConfirmacionBloque(bloque: BloqueTiempo): ValidationResult {
  if (bloque.estado === 'sin_clasificar') {
    return {
      valid: false,
      error: 'No se puede confirmar un bloque "Sin clasificar". Reasigna cliente y proceso primero.',
    };
  }
  if (!bloque.clienteId || !bloque.procesoId) {
    return {
      valid: false,
      error: 'El bloque debe tener un cliente y un proceso asignados antes de confirmarse.',
    };
  }
  if (bloque.estado === 'descartado') {
    return {
      valid: false,
      error: 'No se puede confirmar un bloque descartado.',
    };
  }
  return { valid: true };
}

/**
 * Regla UI 2: Motivo obligatorio al ajustar tiempo.
 */
export function validarAjusteConMotivo(
  duracionMinutos: number,
  motivo: string,
): ValidationResult {
  if (!Number.isInteger(duracionMinutos) || duracionMinutos <= 0) {
    return {
      valid: false,
      error: 'La duración debe ser un número entero mayor a 0 minutos.',
    };
  }
  if (duracionMinutos > 1440) {
    return {
      valid: false,
      error: 'La duración no puede exceder 24 horas (1440 minutos).',
    };
  }
  if (!motivo || motivo.trim().length < 3) {
    return {
      valid: false,
      error: 'El motivo es obligatorio (mínimo 3 caracteres) al ajustar el tiempo.',
    };
  }
  return { valid: true };
}

/**
 * Regla UI 3: Duración válida al dividir (estrictamente mayor a 0 y menor a la duración original).
 */
export function validarDivisionBloque(
  duracionOriginal: number,
  minutosPrimeraParte: number,
): ValidationResult {
  if (!Number.isInteger(minutosPrimeraParte) || minutosPrimeraParte <= 0) {
    return {
      valid: false,
      error: 'La duración de la primera parte debe ser mayor a 0 minutos.',
    };
  }
  if (minutosPrimeraParte >= duracionOriginal) {
    return {
      valid: false,
      error: `La duración debe ser menor a ${duracionOriginal} min para dejar tiempo en la segunda parte.`,
    };
  }
  return { valid: true };
}

export function validarBloqueManual(input: CrearBloqueManualInput): ValidationResult {
  if (!input.clienteId) {
    return { valid: false, error: 'Selecciona un cliente.' };
  }
  if (!input.procesoId) {
    return { valid: false, error: 'Selecciona un proceso.' };
  }
  if (!Number.isInteger(input.duracionMinutos) || input.duracionMinutos <= 0) {
    return { valid: false, error: 'La duración debe ser mayor a 0 minutos.' };
  }
  if (!input.horaInicio || !/^\d{2}:\d{2}$/.test(input.horaInicio)) {
    return { valid: false, error: 'Ingresa una hora de inicio válida (HH:mm).' };
  }
  return { valid: true };
}

export function validarIdleConfig(config: IdleConfig): ValidationResult {
  if (!Number.isInteger(config.umbralMinutos) || config.umbralMinutos < 1 || config.umbralMinutos > 240) {
    return {
      valid: false,
      error: 'El umbral de inactividad debe estar entre 1 y 240 minutos.',
    };
  }
  if (
    !Number.isInteger(config.recordatorioCadaMinutos) ||
    config.recordatorioCadaMinutos < 1 ||
    config.recordatorioCadaMinutos > 120
  ) {
    return {
      valid: false,
      error: 'El intervalo de recordatorio debe estar entre 1 y 120 minutos.',
    };
  }
  return { valid: true };
}
