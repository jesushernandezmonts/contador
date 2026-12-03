import {
  PROCESS_IDS,
  ProcessCatalogItem,
  TRACKER_LIMITS,
} from '../../../contracts/time-tracker.types';

export const DEFAULT_IDLE_THRESHOLD_MINUTES =
  TRACKER_LIMITS.DEFAULT_IDLE_THRESHOLD_SECONDS / 60;
export const MIN_IDLE_THRESHOLD_MINUTES =
  TRACKER_LIMITS.MIN_IDLE_THRESHOLD_SECONDS / 60;
export const MAX_IDLE_THRESHOLD_MINUTES =
  TRACKER_LIMITS.MAX_IDLE_THRESHOLD_SECONDS / 60;

/**
 * Default catalog covering the five real accounting workflows.
 */
export const DEFAULT_PROCESS_CATALOG: ProcessCatalogItem[] = [
  {
    id: PROCESS_IDS.NOMINAS,
    name: 'Nóminas',
    description: 'Cálculo, timbrado y cuotas obrero-patronales (IMSS / INFONAVIT / NOI).',
    processNames: ['NOI.exe'],
    urlPatterns: ['idse.imss.gob.mx', 'imss.gob.mx', 'infonavit.org.mx'],
    titleKeywords: ['nomina', 'prenomina', 'timbrado', 'finiquito', 'aguinaldo', 'sua'],
    isActive: true,
    sortOrder: 1,
  },
  {
    id: PROCESS_IDS.CONSTANCIAS_32D,
    name: 'Constancias Sit. Fis / 32-D',
    description: 'Descarga y validación de Constancia de Situación Fiscal y Opinión 32-D.',
    processNames: [],
    urlPatterns: ['sat.gob.mx', 'opiniones.sat.gob.mx'],
    titleKeywords: ['constancia', 'situacion fiscal', 'csf', '32-d', '32d', 'opinion de cumplimiento'],
    isActive: true,
    sortOrder: 2,
  },
  {
    id: PROCESS_IDS.CONTABILIDAD,
    name: 'Contabilidad',
    description: 'Registro contable, pólizas, conciliaciones y XML en Aspel COI / Excel.',
    processNames: ['COI.exe'],
    urlPatterns: [],
    titleKeywords: ['poliza', 'balanza', 'diario', 'conciliacion', 'contabilidad', 'xml'],
    isActive: true,
    sortOrder: 3,
  },
  {
    id: PROCESS_IDS.DETERMINACION_IMPUESTOS,
    name: 'Determinación Imptos.',
    description: 'Papeles de trabajo fiscales, DIOT y declaraciones provisionales/anuales.',
    processNames: [],
    urlPatterns: ['portalsat.sat.gob.mx', 'ptscdecprov.clouda.sat.gob.mx'],
    titleKeywords: ['impuestos', 'declaracion', 'isr', 'iva', 'diot', 'provisional', 'anual'],
    isActive: true,
    sortOrder: 4,
  },
  {
    id: PROCESS_IDS.DEFENSA_FISCAL,
    name: 'Defensa fiscal',
    description: 'Atención de requerimientos, buzón tributario, recursos y aclaraciones.',
    processNames: [],
    urlPatterns: ['buzon.sat.gob.mx', 'tribunalfiscal'],
    titleKeywords: ['defensa', 'requerimiento', 'buzon tributario', 'recurso', 'multa', 'aclaracion'],
    isActive: true,
    sortOrder: 5,
  },
];

export function clampIdleThresholdMinutes(rawMinutes: number): number {
  if (!Number.isFinite(rawMinutes)) {
    return DEFAULT_IDLE_THRESHOLD_MINUTES;
  }
  const rounded = Math.round(rawMinutes);
  return Math.min(
    MAX_IDLE_THRESHOLD_MINUTES,
    Math.max(MIN_IDLE_THRESHOLD_MINUTES, rounded),
  );
}
