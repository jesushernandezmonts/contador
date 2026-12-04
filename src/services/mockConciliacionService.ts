import type {
  BloqueTiempo,
  Cliente,
  CrearBloqueManualInput,
  DividirBloqueInput,
  EditarBloqueInput,
  EventoRetorno,
  IConciliacionService,
  IdleConfig,
  MeetingSession,
  Proceso,
  ReasignarBloqueInput,
  ResolverRetornoInput,
  StartMeetingInput,
} from '../models';
import {
  addMinutesToHHMM,
  hhmmToMinutes,
  validarAjusteConMotivo,
  validarBloqueManual,
  validarConfirmacionBloque,
  validarDivisionBloque,
  validarIdleConfig,
} from '../utils/timeAndValidations';

export const FECHA_DEMO = '2026-12-03';

const INITIAL_CLIENTES: Cliente[] = [
  {
    id: 'cli-1',
    nombre: 'Grupo Industrial Alfa S.A. de C.V.',
    rfc: 'GIA980412KT1',
    activo: true,
    folderPaths: [
      'C:\\Despacho\\Clientes\\GrupoAlfa\\2026',
      'Z:\\Compartido\\Alfa\\Declaraciones',
    ],
    aliases: ['Grupo Alfa', 'GIA Alfa', 'Alfa Contabilidad'],
  },
  {
    id: 'cli-2',
    nombre: 'Comercializadora del Norte S. de R.L.',
    rfc: 'CNO110923M84',
    activo: true,
    folderPaths: ['C:\\Despacho\\Clientes\\ComNorte\\Fiscal'],
    aliases: ['ComNorte', 'Del Norte', 'Norte SRL'],
  },
  {
    id: 'cli-3',
    nombre: 'Servicios Médicos Beta S.C.',
    rfc: 'SMB150210P92',
    activo: true,
    folderPaths: ['C:\\Despacho\\Clientes\\ServiciosBeta\\Nomina'],
    aliases: ['Clínica Beta', 'SMB', 'Medicos Beta'],
  },
];

const INITIAL_PROCESOS: Proceso[] = [
  {
    id: 'proc-1',
    codigo: 'CONT-GEN',
    nombre: 'Contabilidad General',
    categoria: 'contabilidad',
    facturable: true,
    activo: true,
    color: '#2563eb',
  },
  {
    id: 'proc-2',
    codigo: 'DEC-SAT',
    nombre: 'Declaración Mensual SAT',
    categoria: 'fiscal',
    facturable: true,
    activo: true,
    color: '#7c3aed',
  },
  {
    id: 'proc-3',
    codigo: 'NOM-TIM',
    nombre: 'Cálculo y Timbrado de Nómina',
    categoria: 'nomina',
    facturable: true,
    activo: true,
    color: '#059669',
  },
  {
    id: 'proc-4',
    codigo: 'AUD-INT',
    nombre: 'Revisión y Auditoría Interna',
    categoria: 'auditoria',
    facturable: true,
    activo: true,
    color: '#d97706',
  },
  {
    id: 'proc-5',
    codigo: 'ADM-INT',
    nombre: 'Gestión Administrativa Interna',
    categoria: 'administrativo',
    facturable: false,
    activo: true,
    color: '#64748b',
  },
];

const INITIAL_BLOQUES: BloqueTiempo[] = [
  {
    id: 'blk-1',
    fecha: FECHA_DEMO,
    horaInicio: '09:00',
    horaFin: '10:15',
    duracionMinutos: 75,
    clienteId: 'cli-1',
    procesoId: 'proc-2',
    estado: 'pendiente',
    origen: 'automatico',
    appOrigen: 'Excel / Portal SAT',
    tituloVentana: 'Papel_Trabajo_IVA_Alfa_Nov2026.xlsx',
    rutaDetectada: 'C:\\Despacho\\Clientes\\GrupoAlfa\\2026\\Papel_Trabajo_IVA_Alfa_Nov2026.xlsx',
    notas: 'Cruce de DIOT e IVA acreditable.',
  },
  {
    id: 'blk-2',
    fecha: FECHA_DEMO,
    horaInicio: '10:15',
    horaFin: '10:50',
    duracionMinutos: 35,
    clienteId: null,
    procesoId: null,
    estado: 'sin_clasificar',
    origen: 'automatico',
    appOrigen: 'Navegador Chrome',
    tituloVentana: 'Descarga XML CFDI — Buzón Tributario',
    notas: 'Detectado sin coincidencia automática de carpeta o alias.',
  },
  {
    id: 'blk-3',
    fecha: FECHA_DEMO,
    horaInicio: '10:50',
    horaFin: '11:30',
    duracionMinutos: 40,
    clienteId: 'cli-2',
    procesoId: 'proc-1',
    estado: 'pendiente',
    origen: 'automatico',
    appOrigen: 'CONTPAQi Contabilidad',
    tituloVentana: 'Pólizas de egresos ComNorte - Noviembre',
    rutaDetectada: 'C:\\Despacho\\Clientes\\ComNorte\\Fiscal\\Polizas.xml',
  },
  {
    id: 'blk-4',
    fecha: FECHA_DEMO,
    horaInicio: '11:30',
    horaFin: '12:30',
    duracionMinutos: 60,
    clienteId: 'cli-3',
    procesoId: 'proc-3',
    estado: 'confirmado',
    origen: 'automatico',
    appOrigen: 'CONTPAQi Nóminas',
    tituloVentana: 'Quincena 22 - Servicios Médicos Beta',
    notas: 'Timbrado completo de 18 recibos.',
  },
];

const INITIAL_IDLE_CONFIG: IdleConfig = {
  habilitado: true,
  umbralMinutos: 10,
  accionPorDefecto: 'preguntar',
  recordatorioCadaMinutos: 15,
  appsExcluidas: ['Zoom.exe', 'Teams.exe', 'Spotify.exe'],
  horarioLaboralInicio: '09:00',
  horarioLaboralFin: '18:30',
};

const INITIAL_EVENTO_RETORNO: EventoRetorno = {
  id: 'ret-1',
  fecha: FECHA_DEMO,
  horaInicioIdle: '12:30',
  horaFinIdle: '12:48',
  duracionMinutos: 18,
  ultimoClienteId: 'cli-1',
  ultimoProcesoId: 'proc-2',
  ultimoBloqueTitulo: 'Papel_Trabajo_IVA_Alfa_Nov2026.xlsx',
};

function clone<T>(data: T): T {
  return JSON.parse(JSON.stringify(data)) as T;
}

export class MockConciliacionService implements IConciliacionService {
  private bloques: BloqueTiempo[];
  private clientes: Cliente[];
  private procesos: Proceso[];
  private idleConfig: IdleConfig;
  private eventoRetorno: EventoRetorno;
  private activeMeeting: MeetingSession | null = null;
  private seq = 100;

  constructor() {
    this.bloques = clone(INITIAL_BLOQUES);
    this.clientes = clone(INITIAL_CLIENTES);
    this.procesos = clone(INITIAL_PROCESOS);
    this.idleConfig = clone(INITIAL_IDLE_CONFIG);
    this.eventoRetorno = clone(INITIAL_EVENTO_RETORNO);
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  async getBloques(fecha?: string): Promise<BloqueTiempo[]> {
    const list = fecha
      ? this.bloques.filter((b) => b.fecha === fecha)
      : this.bloques;
    return clone(list).sort((a, b) => hhmmToMinutes(a.horaInicio) - hhmmToMinutes(b.horaInicio));
  }

  async confirmarBloque(id: string): Promise<BloqueTiempo> {
    const idx = this.bloques.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bloque no encontrado.');
    const bloque = this.bloques[idx];
    const check = validarConfirmacionBloque(bloque);
    if (!check.valid) throw new Error(check.error);
    const updated: BloqueTiempo = { ...bloque, estado: 'confirmado' };
    this.bloques[idx] = updated;
    return clone(updated);
  }

  async reasignarBloque(id: string, input: ReasignarBloqueInput): Promise<BloqueTiempo> {
    const idx = this.bloques.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bloque no encontrado.');
    if (!input.clienteId || !input.procesoId) {
      throw new Error('Debes seleccionar cliente y proceso para reasignar.');
    }
    const current = this.bloques[idx];
    const nextEstado =
      current.estado === 'sin_clasificar' || current.estado === 'descartado'
        ? 'pendiente'
        : current.estado;
    const updated: BloqueTiempo = {
      ...current,
      clienteId: input.clienteId,
      procesoId: input.procesoId,
      estado: nextEstado,
    };
    this.bloques[idx] = updated;
    return clone(updated);
  }

  async fusionarBloques(ids: string[]): Promise<BloqueTiempo> {
    if (ids.length < 2) {
      throw new Error('Selecciona al menos 2 bloques para fusionar.');
    }
    const selected = this.bloques
      .filter((b) => ids.includes(b.id))
      .sort((a, b) => hhmmToMinutes(a.horaInicio) - hhmmToMinutes(b.horaInicio));
    if (selected.length < 2) {
      throw new Error('No se encontraron los bloques seleccionados.');
    }
    const base = selected.find((b) => b.clienteId && b.procesoId) ?? selected[0];
    const totalMin = selected.reduce((acc, b) => acc + b.duracionMinutos, 0);
    const horaInicio = selected[0].horaInicio;
    const horaFin = addMinutesToHHMM(horaInicio, totalMin);
    const merged: BloqueTiempo = {
      id: this.nextId('blk'),
      fecha: base.fecha,
      horaInicio,
      horaFin,
      duracionMinutos: totalMin,
      clienteId: base.clienteId,
      procesoId: base.procesoId,
      estado: base.clienteId && base.procesoId ? 'pendiente' : 'sin_clasificar',
      origen: base.origen,
      appOrigen: selected.map((b) => b.appOrigen).filter(Boolean).join(' + ') || undefined,
      tituloVentana: selected.map((b) => b.tituloVentana).filter(Boolean).join(' / ') || undefined,
      notas: `Fusión de ${selected.length} bloques.`,
    };
    this.bloques = this.bloques.filter((b) => !ids.includes(b.id));
    this.bloques.push(merged);
    return clone(merged);
  }

  async dividirBloque(
    id: string,
    input: DividirBloqueInput,
  ): Promise<[BloqueTiempo, BloqueTiempo]> {
    const idx = this.bloques.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bloque no encontrado.');
    const original = this.bloques[idx];
    const check = validarDivisionBloque(original.duracionMinutos, input.minutosPrimeraParte);
    if (!check.valid) throw new Error(check.error);

    const min1 = input.minutosPrimeraParte;
    const min2 = original.duracionMinutos - min1;
    const corte = addMinutesToHHMM(original.horaInicio, min1);

    const parte1: BloqueTiempo = {
      ...original,
      id: this.nextId('blk'),
      horaFin: corte,
      duracionMinutos: min1,
      estado: original.estado === 'confirmado' ? 'pendiente' : original.estado,
    };

    const cliente2 =
      input.clienteIdSegundaParte !== undefined
        ? input.clienteIdSegundaParte
        : original.clienteId;
    const proceso2 =
      input.procesoIdSegundaParte !== undefined
        ? input.procesoIdSegundaParte
        : original.procesoId;

    const parte2: BloqueTiempo = {
      ...original,
      id: this.nextId('blk'),
      horaInicio: corte,
      horaFin: addMinutesToHHMM(corte, min2),
      duracionMinutos: min2,
      clienteId: cliente2,
      procesoId: proceso2,
      estado: cliente2 && proceso2 ? 'pendiente' : 'sin_clasificar',
    };

    this.bloques.splice(idx, 1, parte1, parte2);
    return [clone(parte1), clone(parte2)];
  }

  async editarBloqueConMotivo(id: string, input: EditarBloqueInput): Promise<BloqueTiempo> {
    const idx = this.bloques.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bloque no encontrado.');
    const check = validarAjusteConMotivo(input.duracionMinutos, input.motivo);
    if (!check.valid) throw new Error(check.error);

    const current = this.bloques[idx];
    const nuevoFin = addMinutesToHHMM(current.horaInicio, input.duracionMinutos);
    const historial = current.historialAjustes ? [...current.historialAjustes] : [];
    historial.push({
      fechaIso: new Date().toISOString(),
      duracionAnteriorMin: current.duracionMinutos,
      duracionNuevaMin: input.duracionMinutos,
      motivo: input.motivo.trim(),
    });

    const updated: BloqueTiempo = {
      ...current,
      duracionMinutos: input.duracionMinutos,
      horaFin: nuevoFin,
      notas: input.notas !== undefined ? input.notas : current.notas,
      motivoUltimoAjuste: input.motivo.trim(),
      historialAjustes: historial,
      estado: current.estado === 'confirmado' ? 'pendiente' : current.estado,
    };
    this.bloques[idx] = updated;
    return clone(updated);
  }

  async descartarBloque(id: string, motivo?: string): Promise<BloqueTiempo> {
    const idx = this.bloques.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bloque no encontrado.');
    const current = this.bloques[idx];
    const updated: BloqueTiempo = {
      ...current,
      estado: 'descartado',
      motivoUltimoAjuste: motivo?.trim() || current.motivoUltimoAjuste || 'Descartado por el usuario',
    };
    this.bloques[idx] = updated;
    return clone(updated);
  }

  async crearBloqueManual(input: CrearBloqueManualInput): Promise<BloqueTiempo> {
    const check = validarBloqueManual(input);
    if (!check.valid) throw new Error(check.error);

    const nuevo: BloqueTiempo = {
      id: this.nextId('blk'),
      fecha: input.fecha,
      horaInicio: input.horaInicio,
      horaFin: addMinutesToHHMM(input.horaInicio, input.duracionMinutos),
      duracionMinutos: input.duracionMinutos,
      clienteId: input.clienteId,
      procesoId: input.procesoId,
      estado: 'pendiente',
      origen: 'manual',
      appOrigen: 'Registro Manual',
      notas: input.notas?.trim() || undefined,
    };
    this.bloques.push(nuevo);
    return clone(nuevo);
  }

  async getActiveMeeting(): Promise<MeetingSession | null> {
    return this.activeMeeting ? clone(this.activeMeeting) : null;
  }

  async startMeeting(input: StartMeetingInput): Promise<MeetingSession> {
    if (this.activeMeeting) throw new Error('Ya hay una reunión activa.');
    const client = this.clientes.find((item) => item.id === input.clientId);
    const process = this.procesos.find((item) => item.id === input.processId);
    if (!client || !process) throw new Error('Selecciona un cliente y proceso válidos.');
    if (!input.description.trim()) throw new Error('Describe el motivo de la reunión.');
    const session: MeetingSession = {
      id: `meeting-${input.requestId}`,
      clientId: client.id,
      clientName: client.nombre,
      processId: process.id,
      processName: process.nombre,
      description: input.description.trim(),
      modality: input.modality,
      medium: input.medium?.trim() || null,
      contact: input.contact?.trim() || null,
      startedAtUtc: new Date().toISOString(),
      status: 'open',
    };
    this.activeMeeting = session;
    return clone(session);
  }

  async finishMeeting(sessionId: string): Promise<BloqueTiempo> {
    const session = this.activeMeeting;
    if (!session || session.id !== sessionId) throw new Error('No hay una reunión activa para cerrar.');
    const startedAt = new Date(session.startedAtUtc);
    const endedAt = new Date();
    const durationSeconds = Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000);
    if (durationSeconds <= 0) throw new Error('La reunión debe durar al menos un segundo.');
    const localParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(startedAt);
    const value = (type: string) => localParts.find((part) => part.type === type)?.value ?? '00';
    const date = `${value('year')}-${value('month')}-${value('day')}`;
    const startTime = `${value('hour')}:${value('minute')}`;
    const endParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(endedAt);
    const endTime = `${endParts.find((part) => part.type === 'hour')?.value ?? '00'}:${endParts.find((part) => part.type === 'minute')?.value ?? '00'}`;
    const block: BloqueTiempo = {
      id: `blk-${this.nextId('meeting')}`,
      fecha: date,
      horaInicio: startTime,
      horaFin: endTime,
      duracionMinutos: Math.max(1, Math.round(durationSeconds / 60)),
      clienteId: session.clientId,
      procesoId: session.processId,
      estado: 'pendiente',
      origen: 'manual',
      appOrigen: session.medium ? `Reunión · ${session.medium}` : `Reunión · ${session.modality === 'remote' ? 'Remota' : 'Presencial'}`,
      tituloVentana: session.description,
      notas: [session.modality === 'remote' ? 'Modalidad: Remota' : 'Modalidad: Presencial', session.contact ? `Contacto: ${session.contact}` : null]
        .filter(Boolean).join(' · '),
      activityDetails: {
        kind: 'meeting', modality: session.modality, medium: session.medium,
        contact: session.contact, description: session.description,
      },
    };
    this.bloques.push(block);
    this.activeMeeting = null;
    return clone(block);
  }

  async getClientes(): Promise<Cliente[]> {
    return clone(this.clientes);
  }

  async guardarCliente(
    cliente: Omit<Cliente, 'id'> & { id?: string },
  ): Promise<Cliente> {
    if (!cliente.nombre.trim()) throw new Error('El nombre del cliente es obligatorio.');
    if (!cliente.rfc.trim()) throw new Error('El RFC es obligatorio.');

    if (cliente.id) {
      const idx = this.clientes.findIndex((c) => c.id === cliente.id);
      if (idx === -1) throw new Error('Cliente no encontrado.');
      const updated: Cliente = {
        ...cliente,
        id: cliente.id,
        nombre: cliente.nombre.trim(),
        rfc: cliente.rfc.trim().toUpperCase(),
      };
      this.clientes[idx] = updated;
      return clone(updated);
    }

    const created: Cliente = {
      ...cliente,
      id: this.nextId('cli'),
      nombre: cliente.nombre.trim(),
      rfc: cliente.rfc.trim().toUpperCase(),
    };
    this.clientes.push(created);
    return clone(created);
  }

  async actualizarRutasYAliasesCliente(
    clienteId: string,
    folderPaths: string[],
    aliases: string[],
  ): Promise<Cliente> {
    const idx = this.clientes.findIndex((c) => c.id === clienteId);
    if (idx === -1) throw new Error('Cliente no encontrado.');
    const updated: Cliente = {
      ...this.clientes[idx],
      folderPaths: Array.from(new Set(folderPaths.map((p) => p.trim()).filter(Boolean))),
      aliases: Array.from(new Set(aliases.map((a) => a.trim()).filter(Boolean))),
    };
    this.clientes[idx] = updated;
    return clone(updated);
  }

  async getProcesos(): Promise<Proceso[]> {
    return clone(this.procesos);
  }

  async guardarProceso(
    proceso: Omit<Proceso, 'id'> & { id?: string },
  ): Promise<Proceso> {
    if (!proceso.codigo.trim() || !proceso.nombre.trim()) {
      throw new Error('Código y nombre del proceso son obligatorios.');
    }
    if (proceso.id) {
      const idx = this.procesos.findIndex((p) => p.id === proceso.id);
      if (idx === -1) throw new Error('Proceso no encontrado.');
      const updated: Proceso = {
        ...proceso,
        id: proceso.id,
        codigo: proceso.codigo.trim().toUpperCase(),
        nombre: proceso.nombre.trim(),
      };
      this.procesos[idx] = updated;
      return clone(updated);
    }
    const created: Proceso = {
      ...proceso,
      id: this.nextId('proc'),
      codigo: proceso.codigo.trim().toUpperCase(),
      nombre: proceso.nombre.trim(),
    };
    this.procesos.push(created);
    return clone(created);
  }

  async toggleProcesoActivo(id: string): Promise<Proceso> {
    const idx = this.procesos.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Proceso no encontrado.');
    const updated = { ...this.procesos[idx], activo: !this.procesos[idx].activo };
    this.procesos[idx] = updated;
    return clone(updated);
  }

  async getIdleConfig(): Promise<IdleConfig> {
    return clone(this.idleConfig);
  }

  async guardarIdleConfig(config: IdleConfig): Promise<IdleConfig> {
    const check = validarIdleConfig(config);
    if (!check.valid) throw new Error(check.error);
    this.idleConfig = clone({
      ...config,
      appsExcluidas: Array.from(new Set(config.appsExcluidas.map((a) => a.trim()).filter(Boolean))),
    });
    return clone(this.idleConfig);
  }

  async getEventoRetornoMock(): Promise<EventoRetorno> {
    return clone(this.eventoRetorno);
  }

  async resolverRetorno(input: ResolverRetornoInput): Promise<BloqueTiempo | null> {
    if (input.resolucion === 'descartar_descanso') {
      return null;
    }

    const clienteId =
      input.resolucion === 'continuar_ultimo'
        ? this.eventoRetorno.ultimoClienteId
        : (input.clienteId ?? null);
    const procesoId =
      input.resolucion === 'continuar_ultimo'
        ? this.eventoRetorno.ultimoProcesoId
        : (input.procesoId ?? null);

    if (!clienteId || !procesoId) {
      throw new Error('Selecciona un cliente y un proceso para registrar el tiempo de retorno.');
    }

    const nuevo: BloqueTiempo = {
      id: this.nextId('blk'),
      fecha: this.eventoRetorno.fecha,
      horaInicio: this.eventoRetorno.horaInicioIdle,
      horaFin: this.eventoRetorno.horaFinIdle,
      duracionMinutos: this.eventoRetorno.duracionMinutos,
      clienteId,
      procesoId,
      estado: 'pendiente',
      origen: 'retorno_idle',
      appOrigen: 'Popup de Retorno',
      tituloVentana:
        input.resolucion === 'continuar_ultimo'
          ? `Continuación: ${this.eventoRetorno.ultimoBloqueTitulo ?? 'Última actividad'}`
          : 'Tiempo recuperado tras inactividad',
      notas: input.notas?.trim() || undefined,
    };
    this.bloques.push(nuevo);
    return clone(nuevo);
  }
}

export const mockConciliacionService = new MockConciliacionService();
