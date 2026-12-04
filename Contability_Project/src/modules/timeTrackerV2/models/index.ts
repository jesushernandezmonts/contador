export type EstadoBloque =
  | 'sin_clasificar'
  | 'pendiente'
  | 'confirmado'
  | 'descartado';

export type OrigenBloque = 'automatico' | 'manual' | 'retorno_idle';

export interface AjusteTiempo {
  fechaIso: string;
  duracionAnteriorMin: number;
  duracionNuevaMin: number;
  motivo: string;
}

export interface BloqueTiempo {
  id: string;
  fecha: string; // YYYY-MM-DD
  horaInicio: string; // HH:mm
  horaFin: string; // HH:mm
  duracionMinutos: number;
  duracionSegundos?: number;
  clienteId: string | null;
  procesoId: string | null;
  estado: EstadoBloque;
  origen: OrigenBloque;
  tituloVentana?: string;
  appOrigen?: string;
  rutaDetectada?: string;
  metodoClasificacion?: string;
  notas?: string;
  motivoUltimoAjuste?: string;
  historialAjustes?: AjusteTiempo[];
  activityDetails?: {
    kind: 'meeting';
    modality: 'remote' | 'in_person';
    medium: string | null;
    contact: string | null;
    description: string;
  };
}

export interface MeetingSession {
  id: string;
  clientId: string;
  clientName: string;
  processId: string;
  processName: string;
  description: string;
  modality: 'remote' | 'in_person';
  medium: string | null;
  contact: string | null;
  startedAtUtc: string;
  status: 'open' | 'closed';
}

export interface StartMeetingInput {
  requestId: string;
  clientId: string;
  processId: string;
  description: string;
  modality: 'remote' | 'in_person';
  medium?: string;
  contact?: string;
}

export interface Cliente {
  id: string;
  nombre: string;
  rfc: string;
  activo: boolean;
  folderPaths: string[];
  aliases: string[];
}

export type CategoriaProceso =
  | 'contabilidad'
  | 'fiscal'
  | 'nomina'
  | 'auditoria'
  | 'administrativo';

export interface Proceso {
  id: string;
  codigo: string;
  nombre: string;
  categoria: CategoriaProceso;
  facturable: boolean;
  activo: boolean;
  color: string;
}

export type AccionIdlePorDefecto =
  | 'preguntar'
  | 'asignar_ultimo'
  | 'descartar';

export interface IdleConfig {
  habilitado: boolean;
  umbralMinutos: number;
  accionPorDefecto: AccionIdlePorDefecto;
  recordatorioCadaMinutos: number;
  appsExcluidas: string[];
  horarioLaboralInicio: string;
  horarioLaboralFin: string;
}

export interface EventoRetorno {
  id: string;
  fecha: string;
  horaInicioIdle: string;
  horaFinIdle: string;
  duracionMinutos: number;
  duracionSegundos?: number;
  ultimoClienteId: string | null;
  ultimoProcesoId: string | null;
  ultimoBloqueTitulo?: string;
}

export type ResolucionRetorno =
  | 'asignar_nuevo'
  | 'continuar_ultimo'
  | 'descartar_descanso';

export interface CrearBloqueManualInput {
  fecha: string;
  horaInicio: string;
  duracionMinutos: number;
  duracionSegundos?: number;
  clienteId: string;
  procesoId: string;
  notas?: string;
}

export interface EditarBloqueInput {
  duracionMinutos: number;
  duracionSegundos?: number;
  motivo: string;
  notas?: string;
}

export interface ReasignarBloqueInput {
  clienteId: string;
  procesoId: string;
}

export interface DividirBloqueInput {
  minutosPrimeraParte: number;
  clienteIdSegundaParte?: string | null;
  procesoIdSegundaParte?: string | null;
}

export interface ResolverRetornoInput {
  eventoId: string;
  resolucion: ResolucionRetorno;
  clienteId?: string | null;
  procesoId?: string | null;
  notas?: string;
}

export interface IConciliacionService {
  getBloques(fecha?: string): Promise<BloqueTiempo[]>;
  confirmarBloque(id: string): Promise<BloqueTiempo>;
  reasignarBloque(id: string, input: ReasignarBloqueInput): Promise<BloqueTiempo>;
  fusionarBloques(ids: string[]): Promise<BloqueTiempo>;
  dividirBloque(id: string, input: DividirBloqueInput): Promise<[BloqueTiempo, BloqueTiempo]>;
  editarBloqueConMotivo(id: string, input: EditarBloqueInput): Promise<BloqueTiempo>;
  descartarBloque(id: string, motivo?: string): Promise<BloqueTiempo>;
  crearBloqueManual(input: CrearBloqueManualInput): Promise<BloqueTiempo>;
  getActiveMeeting(): Promise<MeetingSession | null>;
  startMeeting(input: StartMeetingInput): Promise<MeetingSession>;
  finishMeeting(sessionId: string): Promise<BloqueTiempo>;

  getClientes(): Promise<Cliente[]>;
  guardarCliente(cliente: Omit<Cliente, 'id'> & { id?: string }): Promise<Cliente>;
  actualizarRutasYAliasesCliente(
    clienteId: string,
    folderPaths: string[],
    aliases: string[],
  ): Promise<Cliente>;

  getProcesos(): Promise<Proceso[]>;
  guardarProceso(proceso: Omit<Proceso, 'id'> & { id?: string }): Promise<Proceso>;
  toggleProcesoActivo(id: string): Promise<Proceso>;

  getIdleConfig(): Promise<IdleConfig>;
  guardarIdleConfig(config: IdleConfig): Promise<IdleConfig>;

  getEventoRetornoMock(): Promise<EventoRetorno>;
  resolverRetorno(input: ResolverRetornoInput): Promise<BloqueTiempo | null>;
  getTimeEntries?(): Promise<HistorialTimeEntry[]>;
}

export interface HistorialTimeEntry {
  id: string;
  userId: string;
  clientId: string;
  projectId: string;
  taskId: string;
  startTime: string;
  endTime: string;
  duration: number;
  description: string;
  type: 'LEA_MEMORY' | 'MANUAL';
  status: 'STOPPED';
}
