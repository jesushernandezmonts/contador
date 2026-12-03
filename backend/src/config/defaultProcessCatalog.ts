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
 * Official 14-process accounting catalog aligned with Contability_Project.
 */
export const DEFAULT_PROCESS_CATALOG: ProcessCatalogItem[] = [
  {
    id: PROCESS_IDS.CONSTANCIAS_32D,
    name: 'CONSTANCIA DE SITUACION FISCAL Y 32-D (IMSS-SAT-INFO)',
    description: 'Descarga y validación de CSF y Opinión de Cumplimiento 32-D (SAT, IMSS, INFONAVIT).',
    processNames: [],
    urlPatterns: ['opiniones.sat.gob.mx', 'sat.gob.mx'],
    titleKeywords: ['32-d', '32d', 'situacion fiscal', 'constancia', 'csf', 'opinion de cumplimiento'],
    isActive: true,
    sortOrder: 1,
  },
  {
    id: PROCESS_IDS.DETERMINACION_IMPUESTOS,
    name: 'IMPUESTOS FEDERALES Y ESTATALES',
    description: 'Presentación de declaraciones provisionales, anuales y estatales.',
    processNames: [],
    urlPatterns: ['portalsat.sat.gob.mx', 'ptscdecprov.clouda.sat.gob.mx'],
    titleKeywords: ['impuestos federales', 'impuestos estatales', 'declaracion', 'isr', 'iva', 'provisional', 'anual'],
    isActive: true,
    sortOrder: 2,
  },
  {
    id: PROCESS_IDS.NOMINAS,
    name: 'NOMINA',
    description: 'Cálculo, prenómina, timbrado, finiquitos y aguinaldos en Aspel NOI / Excel.',
    processNames: ['NOI.exe'],
    urlPatterns: [],
    titleKeywords: ['nomina', 'prenomina', 'timbrado', 'finiquito', 'aguinaldo'],
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'facturacion_complemento',
    name: 'FACTURACION Y COMPLEMENTO',
    description: 'Emisión de CFDI, complementos de pago, cartas porte y cancelación.',
    processNames: ['SAE.exe'],
    urlPatterns: ['portalcfdi.facturaelectronica.sat.gob.mx'],
    titleKeywords: ['facturacion', 'cfdi', 'complemento de pago', 'carta porte', 'factura'],
    isActive: true,
    sortOrder: 4,
  },
  {
    id: 'diot',
    name: 'INFORMATIVA FEDERAL DIOT',
    description: 'Generación, validación y envío de Declaración Informativa de Operaciones con Terceros.',
    processNames: [],
    urlPatterns: [],
    titleKeywords: ['diot', 'informativa federal'],
    isActive: true,
    sortOrder: 5,
  },
  {
    id: 'ss_sua_sipare_idse',
    name: 'S.S. SUA-SIPARE-IDSE-CONCILIACION',
    description: 'Cálculo y conciliación de cuotas obrero-patronales en SUA, SIPARE e IDSE.',
    processNames: ['SUA.exe'],
    urlPatterns: ['idse.imss.gob.mx', 'sipare.imss.gob.mx'],
    titleKeywords: ['sua', 'sipare', 'idse', 'conciliacion ss', 'cuotas'],
    isActive: true,
    sortOrder: 6,
  },
  {
    id: 'movimientos_imss',
    name: 'MOVIMIENTOS IMSS',
    description: 'Altas, bajas y modificaciones salariales ante el IMSS e INFONAVIT.',
    processNames: [],
    urlPatterns: ['imss.gob.mx', 'infonavit.org.mx'],
    titleKeywords: ['imss', 'movimientos imss', 'alta imss', 'baja imss', 'modificacion salarial'],
    isActive: true,
    sortOrder: 7,
  },
  {
    id: 'contabilidad_electronica',
    name: 'CONTABILIDAD ELECTRONICA',
    description: 'Generación y envío de balanzas, catálogo de cuentas y pólizas XML al SAT.',
    processNames: [],
    urlPatterns: [],
    titleKeywords: ['contabilidad electronica', 'envio xml', 'buzon contabilidad'],
    isActive: true,
    sortOrder: 8,
  },
  {
    id: 'informativas_icsoe_sisub_siroc',
    name: 'INFORMATIVAS S.S. ICSOE-SISUB-SIROC',
    description: 'Declaraciones informativas cuatrimestrales ICSOE, SISUB y SIROC.',
    processNames: [],
    urlPatterns: ['icsoe.imss.gob.mx', 'sisub.infonavit.org.mx'],
    titleKeywords: ['icsoe', 'sisub', 'siroc', 'informativa ss'],
    isActive: true,
    sortOrder: 9,
  },
  {
    id: 'estados_financieros',
    name: 'ESTADOS FINANCIEROS',
    description: 'Elaboración de balance general, estado de resultados y razones financieras.',
    processNames: [],
    urlPatterns: [],
    titleKeywords: ['estados financieros', 'estado de resultados', 'balance general'],
    isActive: true,
    sortOrder: 10,
  },
  {
    id: PROCESS_IDS.CONTABILIDAD,
    name: 'CONTABILIDAD',
    description: 'Registro contable, pólizas, balanzas, conciliaciones y XML en Aspel COI / Excel.',
    processNames: ['COI.exe'],
    urlPatterns: [],
    titleKeywords: ['contabilidad', 'poliza', 'balanza', 'diario', 'conciliacion'],
    isActive: true,
    sortOrder: 11,
  },
  {
    id: 'papeles_trabajo_impuestos',
    name: 'PAPELES DE TRABAJO - DETERM. DE IMPUESTOS',
    description: 'Cálculo y papeles de trabajo previos en Excel para determinación de impuestos.',
    processNames: [],
    urlPatterns: [],
    titleKeywords: ['papeles de trabajo', 'determinacion', 'determ. de impuestos', 'papel_trabajo'],
    isActive: true,
    sortOrder: 12,
  },
  {
    id: PROCESS_IDS.DEFENSA_FISCAL,
    name: 'MEDIOS DE DEFENSA',
    description: 'Atención de requerimientos, buzón tributario, recursos de revocación y aclaraciones.',
    processNames: [],
    urlPatterns: ['buzon.sat.gob.mx', 'tribunalfiscal'],
    titleKeywords: ['defensa', 'recurso', 'requerimiento', 'buzon tributario', 'aclaracion', 'multa'],
    isActive: true,
    sortOrder: 13,
  },
  {
    id: 'atencion_cliente_reunion',
    name: 'ATENCION A CLIENTE - REUNION',
    description: 'Llamadas telefónicas, juntas presenciales/virtuales y seguimiento directo con cliente.',
    processNames: ['ms-teams.exe', 'Zoom.exe'],
    urlPatterns: ['meet.google.com', 'teams.microsoft.com'],
    titleKeywords: ['atencion a cliente', 'reunion', 'junta', 'llamada'],
    isActive: true,
    sortOrder: 14,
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
