import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type {
  Client,
  DailyBlock,
  ProcessCatalogItem,
  TrackerSettings,
} from '../../contracts/time-tracker.types';
import type {
  BloqueTiempo,
  Cliente,
  CrearBloqueManualInput,
  DividirBloqueInput,
  EditarBloqueInput,
  EstadoBloque,
  EventoRetorno,
  HistorialTimeEntry,
  IConciliacionService,
  IdleConfig,
  MeetingSession,
  OrigenBloque,
  Proceso,
  ReasignarBloqueInput,
  ResolverRetornoInput,
  StartMeetingInput,
} from '../models';
import { auth, db, functions } from './firebase';

export const isFirebaseEmulatorMode =
  import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true';

function formatHHmm(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '00:00';
  return date.toTimeString().slice(0, 5);
}

function mapEstado(block: DailyBlock): EstadoBloque {
  if (block.status === 'confirmed') return 'confirmado';
  if (block.status === 'discarded') return 'descartado';
  if (!block.clientId || !block.processId || block.clientName === 'Sin clasificar') {
    return 'sin_clasificar';
  }
  return 'pendiente';
}

function mapOrigen(block: DailyBlock): OrigenBloque {
  if (block.origin === 'manual') return 'manual';
  return 'automatico';
}

function mapDailyBlockToBloque(block: DailyBlock): BloqueTiempo {
  const firstEvidence = block.evidenceItems?.[0];
  return {
    id: block.id,
    fecha: block.dateKey,
    horaInicio: formatHHmm(block.firstActivityAtUtc),
    horaFin: formatHHmm(block.lastActivityAtUtc),
    duracionMinutos: Math.max(1, Math.round(block.totalSeconds / 60)),
    clienteId: block.clientId,
    procesoId: block.processId,
    estado: mapEstado(block),
    origen: mapOrigen(block),
    tituloVentana: firstEvidence?.windowTitle ?? block.processName,
    appOrigen: block.toolsUsed?.join(', ') || undefined,
    rutaDetectada: firstEvidence?.filePath ?? firstEvidence?.browserUrl ?? undefined,
    notas: block.notes ?? undefined,
    motivoUltimoAjuste: block.adjustmentReason ?? undefined,
    activityDetails: block.activityDetails,
  };
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Debes iniciar sesión para operar con Firebase Emulators.');
  }
  return uid;
}

class EmulatorConciliacionService implements IConciliacionService {
  async getBloques(fecha?: string): Promise<BloqueTiempo[]> {
    const uid = requireUid();
    const q = query(collection(db, 'dailyBlocks'), where('userId', '==', uid));
    const snap = await getDocs(q);

    return snap.docs
      .map((d) => d.data() as DailyBlock)
      .filter((b) => b.status !== 'merged' && b.status !== 'split')
      .filter((b) => (!fecha ? true : b.dateKey === fecha))
      .sort((a, b) => a.firstActivityAtUtc.localeCompare(b.firstActivityAtUtc))
      .map(mapDailyBlockToBloque);
  }

  async confirmarBloque(id: string): Promise<BloqueTiempo> {
    const fn = httpsCallable<{ blockIds: string[] }, { confirmedBlockIds: string[] }>(
      functions,
      'confirmBlocks',
    );
    await fn({ blockIds: [id] });
    const snap = await getDoc(doc(db, 'dailyBlocks', id));
    return mapDailyBlockToBloque(snap.data() as DailyBlock);
  }

  async reasignarBloque(id: string, input: ReasignarBloqueInput): Promise<BloqueTiempo> {
    const [clientes, procesos] = await Promise.all([this.getClientes(), this.getProcesos()]);
    const cliente = clientes.find((c) => c.id === input.clienteId);
    const proceso = procesos.find((p) => p.id === input.procesoId);

    const fn = httpsCallable<Record<string, unknown>, DailyBlock>(functions, 'reassignBlock');
    const res = await fn({
      blockId: id,
      clientId: input.clienteId,
      clientName: cliente?.nombre ?? input.clienteId,
      processId: input.procesoId,
      processName: proceso?.nombre ?? input.procesoId,
    });
    return mapDailyBlockToBloque(res.data);
  }

  async fusionarBloques(ids: string[]): Promise<BloqueTiempo> {
    const fn = httpsCallable<{ blockIds: string[] }, DailyBlock>(functions, 'mergeBlocks');
    const res = await fn({ blockIds: ids });
    return mapDailyBlockToBloque(res.data);
  }

  async dividirBloque(
    id: string,
    input: DividirBloqueInput,
  ): Promise<[BloqueTiempo, BloqueTiempo]> {
    const snap = await getDoc(doc(db, 'dailyBlocks', id));
    const original = snap.data() as DailyBlock;
    const partASeconds = input.minutosPrimeraParte * 60;
    const partBSeconds = original.totalSeconds - partASeconds;

    const [clientes, procesos] = await Promise.all([this.getClientes(), this.getProcesos()]);
    const clienteB = input.clienteIdSegundaParte
      ? clientes.find((c) => c.id === input.clienteIdSegundaParte)
      : undefined;
    const procesoB = input.procesoIdSegundaParte
      ? procesos.find((p) => p.id === input.procesoIdSegundaParte)
      : undefined;

    const fn = httpsCallable<Record<string, unknown>, { partA: DailyBlock; partB: DailyBlock }>(
      functions,
      'splitBlock',
    );
    const res = await fn({
      blockId: id,
      partASeconds,
      partBSeconds,
      partBClientId: input.clienteIdSegundaParte ?? original.clientId,
      partBClientName: clienteB?.nombre ?? original.clientName,
      partBProcessId: input.procesoIdSegundaParte ?? original.processId,
      partBProcessName: procesoB?.nombre ?? original.processName,
    });

    return [mapDailyBlockToBloque(res.data.partA), mapDailyBlockToBloque(res.data.partB)];
  }

  async editarBloqueConMotivo(id: string, input: EditarBloqueInput): Promise<BloqueTiempo> {
    const fn = httpsCallable<Record<string, unknown>, DailyBlock>(
      functions,
      'adjustBlockTime',
    );
    const res = await fn({
      blockId: id,
      newTotalSeconds: input.duracionMinutos * 60,
      adjustmentReason: input.motivo,
    });
    return mapDailyBlockToBloque(res.data);
  }

  async descartarBloque(id: string): Promise<BloqueTiempo> {
    const fn = httpsCallable<{ blockId: string }, DailyBlock>(functions, 'discardBlock');
    const res = await fn({ blockId: id });
    return mapDailyBlockToBloque(res.data);
  }

  async crearBloqueManual(input: CrearBloqueManualInput): Promise<BloqueTiempo> {
    const [clientes, procesos] = await Promise.all([this.getClientes(), this.getProcesos()]);
    const cliente = clientes.find((c) => c.id === input.clienteId);
    const proceso = procesos.find((p) => p.id === input.procesoId);

    const fn = httpsCallable<Record<string, unknown>, DailyBlock>(
      functions,
      'createManualBlock',
    );
    const res = await fn({
      clientId: input.clienteId,
      clientName: cliente?.nombre ?? input.clienteId,
      processId: input.procesoId,
      processName: proceso?.nombre ?? input.procesoId,
      dateKey: input.fecha,
      durationSeconds: input.duracionMinutos * 60,
      notes: input.notas?.trim() || 'Registro manual',
    });
    return mapDailyBlockToBloque(res.data);
  }

  async getClientes(): Promise<Cliente[]> {
    const snap = await getDocs(collection(db, 'clients'));
    return snap.docs.map((d) => {
      const c = d.data() as Partial<Client>;
      return {
        id: d.id,
        nombre: c.name ?? d.id,
        rfc: c.rfc ?? '',
        activo: c.isActive !== false,
        folderPaths: Array.isArray(c.folderPaths) ? c.folderPaths : [],
        aliases: Array.isArray(c.aliases) ? c.aliases : [],
      };
    });
  }

  async guardarCliente(cliente: Omit<Cliente, 'id'> & { id?: string }): Promise<Cliente> {
    const id = cliente.id ?? `cli_${Date.now()}`;
    const nowIso = new Date().toISOString();
    await setDoc(
      doc(db, 'clients', id),
      {
        id,
        name: cliente.nombre,
        legalName: cliente.nombre,
        rfc: cliente.rfc || null,
        isActive: cliente.activo,
        folderPaths: cliente.folderPaths,
        aliases: cliente.aliases,
        aspelCompanyCodes: [],
        portalIdentifiers: [],
        updatedAtUtc: nowIso,
      },
      { merge: true },
    );
    return { ...cliente, id };
  }

  async actualizarRutasYAliasesCliente(
    clienteId: string,
    folderPaths: string[],
    aliases: string[],
  ): Promise<Cliente> {
    await updateDoc(doc(db, 'clients', clienteId), {
      folderPaths,
      aliases,
      updatedAtUtc: new Date().toISOString(),
    });
    const snap = await getDoc(doc(db, 'clients', clienteId));
    const c = snap.data() as Partial<Client>;
    return {
      id: clienteId,
      nombre: c.name ?? clienteId,
      rfc: c.rfc ?? '',
      activo: c.isActive !== false,
      folderPaths: c.folderPaths ?? [],
      aliases: c.aliases ?? [],
    };
  }

  async getProcesos(): Promise<Proceso[]> {
    const snap = await getDocs(collection(db, 'processCatalog'));
    return snap.docs
      .map((d) => d.data() as ProcessCatalogItem)
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99))
      .map((p) => ({
        id: p.id,
        codigo: p.id.toUpperCase(),
        nombre: p.name,
        categoria: 'contabilidad',
        facturable: true,
        activo: p.isActive !== false,
        color: '#2563eb',
      }));
  }

  async guardarProceso(proceso: Omit<Proceso, 'id'> & { id?: string }): Promise<Proceso> {
    const id = proceso.id ?? `proc_${Date.now()}`;
    await setDoc(
      doc(db, 'processCatalog', id),
      {
        id,
        name: proceso.nombre,
        isActive: proceso.activo,
      },
      { merge: true },
    );
    return { ...proceso, id };
  }

  async toggleProcesoActivo(id: string): Promise<Proceso> {
    const ref = doc(db, 'processCatalog', id);
    const snap = await getDoc(ref);
    const current = snap.data() as ProcessCatalogItem;
    const nextActive = !(current.isActive !== false);
    await updateDoc(ref, { isActive: nextActive });
    return {
      id,
      codigo: id.toUpperCase(),
      nombre: current.name,
      categoria: 'contabilidad',
      facturable: true,
      activo: nextActive,
      color: '#2563eb',
    };
  }

  async getIdleConfig(): Promise<IdleConfig> {
    const snap = await getDoc(doc(db, 'trackerSettings', 'default'));
    const data = snap.exists() ? (snap.data() as Partial<TrackerSettings>) : {};
    const umbralMinutos = Math.round((data.idleThresholdSeconds ?? 300) / 60);
    return {
      habilitado: true,
      umbralMinutos,
      accionPorDefecto: 'preguntar',
      recordatorioCadaMinutos: 5,
      appsExcluidas: [],
      horarioLaboralInicio: '09:00',
      horarioLaboralFin: '18:00',
    };
  }

  async guardarIdleConfig(config: IdleConfig): Promise<IdleConfig> {
    await setDoc(
      doc(db, 'trackerSettings', 'default'),
      {
        idleThresholdSeconds: config.umbralMinutos * 60,
        updatedAtUtc: new Date().toISOString(),
      },
      { merge: true },
    );
    return config;
  }

  async getEventoRetornoMock(): Promise<EventoRetorno> {
    const now = new Date();
    return {
      id: `idle_${Date.now()}`,
      fecha: now.toISOString().slice(0, 10),
      horaInicioIdle: '12:00',
      horaFinIdle: '12:10',
      duracionMinutos: 10,
      ultimoClienteId: null,
      ultimoProcesoId: null,
      ultimoBloqueTitulo: 'Inactividad detectada',
    };
  }

  async resolverRetorno(input: ResolverRetornoInput): Promise<BloqueTiempo | null> {
    if (input.resolucion === 'descartar_descanso') {
      return null;
    }
    if (input.clienteId && input.procesoId) {
      return this.crearBloqueManual({
        fecha: new Date().toISOString().slice(0, 10),
        horaInicio: '12:00',
        duracionMinutos: 10,
        clienteId: input.clienteId,
        procesoId: input.procesoId,
        notas: input.notas || 'Retorno de inactividad',
      });
    }
    return null;
  }

  async getActiveMeeting(): Promise<MeetingSession | null> {
    const fn = httpsCallable<Record<string, never>, MeetingSession | null>(
      functions,
      'getActiveClientMeeting',
    );
    const result = await fn({});
    return result.data;
  }

  async startMeeting(input: StartMeetingInput): Promise<MeetingSession> {
    const fn = httpsCallable<StartMeetingInput, MeetingSession>(
      functions,
      'startClientMeeting',
    );
    const result = await fn(input);
    return result.data;
  }

  async finishMeeting(sessionId: string): Promise<BloqueTiempo> {
    const fn = httpsCallable<{ sessionId: string }, DailyBlock>(
      functions,
      'finishClientMeeting',
    );
    const result = await fn({ sessionId });
    return mapDailyBlockToBloque(result.data);
  }

  async getTimeEntries(): Promise<HistorialTimeEntry[]> {
    const uid = requireUid();
    const q = query(collection(db, 'timeEntries'), where('userId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<HistorialTimeEntry, 'id'>) }))
      .sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? ''));
  }
}

export const emulatorConciliacionService = new EmulatorConciliacionService();
