import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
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
} from '../contracts/time-tracker.types';
import type {
  BloqueTiempo,
  Cliente,
  CrearBloqueManualInput,
  DividirBloqueInput,
  EditarBloqueInput,
  EstadoBloque,
  EventoRetorno,
  IConciliacionService,
  MeetingSession,
  StartMeetingInput,
  IdleConfig,
  OrigenBloque,
  Proceso,
  ReasignarBloqueInput,
  ResolverRetornoInput,
} from '../models';
import { auth, db, functions } from '../../../firebase/config';

const USE_CLOUD_FUNCTIONS =
  !import.meta.env.PROD &&
  (import.meta.env.VITE_USE_EMULATORS === 'true' ||
    import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true');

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
    duracionSegundos: block.totalSeconds,
    clienteId: block.clientId,
    procesoId: block.processId,
    estado: mapEstado(block),
    origen: mapOrigen(block),
    tituloVentana: firstEvidence?.windowTitle ?? block.processName,
    appOrigen: block.toolsUsed?.join(', ') || undefined,
    rutaDetectada: firstEvidence?.filePath ?? firstEvidence?.browserUrl ?? undefined,
    notas: block.notes ?? undefined,
    motivoUltimoAjuste: block.adjustmentReason ?? undefined,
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
  subscribeBloques(fecha: string | undefined, onData: (bloques: BloqueTiempo[]) => void): () => void {
    const uid = auth.currentUser?.uid;
    if (!uid) return () => {};
    const q = query(collection(db, 'dailyBlocks'), where('userId', '==', uid));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as DailyBlock)
          .filter((b) => b.status !== 'merged' && b.status !== 'split')
          .filter((b) => (!fecha ? true : b.dateKey === fecha))
          .sort((a, b) => a.firstActivityAtUtc.localeCompare(b.firstActivityAtUtc))
          .map(mapDailyBlockToBloque);
        onData(list);
      },
      (err) => {
        console.warn('[dailyBlocks]', err.message);
      },
    );
  }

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
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<{ blockIds: string[] }, { confirmedBlockIds: string[] }>(
          functions,
          'confirmBlocks',
        );
        await fn({ blockIds: [id] });
      } catch {
        await updateDoc(doc(db, 'dailyBlocks', id), {
          status: 'confirmed',
          updatedAtUtc: new Date().toISOString(),
        });
      }
    } else {
      await updateDoc(doc(db, 'dailyBlocks', id), {
        status: 'confirmed',
        updatedAtUtc: new Date().toISOString(),
      });
    }
    const snap = await getDoc(doc(db, 'dailyBlocks', id));
    const block = snap.data() as DailyBlock;
    if (block) {
      const startMs = Date.parse(block.firstActivityAtUtc || block.updatedAtUtc) || Date.now();
      const endMs = startMs + Math.max(0, block.totalSeconds) * 1000;
      await setDoc(
        doc(db, 'timeEntries', id),
        {
          userId: block.userId,
          clientId: block.clientId ?? '',
          projectId: '',
          taskId: '',
          description: `${block.clientName ?? 'Sin cliente'} — ${block.processName ?? 'Sin proceso'}`,
          startTime: startMs,
          endTime: endMs,
          duration: block.totalSeconds,
          durationSec: block.totalSeconds,
          durationMinutes: Math.max(1, Math.round(block.totalSeconds / 60)),
          status: 'STOPPED',
          source: 'TIME_TRACKER',
          createdAt: Date.now(),
        },
        { merge: true },
      );
    }
    return mapDailyBlockToBloque(block);
  }

  async reasignarBloque(id: string, input: ReasignarBloqueInput): Promise<BloqueTiempo> {
    const [clientes, procesos] = await Promise.all([this.getClientes(), this.getProcesos()]);
    const cliente = clientes.find((c) => c.id === input.clienteId);
    const proceso = procesos.find((p) => p.id === input.procesoId);
    const clientName = cliente?.nombre ?? input.clienteId;
    const processName = proceso?.nombre ?? input.procesoId;

    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<Record<string, unknown>, DailyBlock>(functions, 'reassignBlock');
        const res = await fn({
          blockId: id,
          clientId: input.clienteId,
          clientName,
          processId: input.procesoId,
          processName,
        });
        return mapDailyBlockToBloque(res.data);
      } catch {
        // fallback below
      }
    }
    await updateDoc(doc(db, 'dailyBlocks', id), {
      clientId: input.clienteId,
      clientName,
      processId: input.procesoId,
      processName,
      classificationMethod: 'manual',
      classificationConfidence: 1,
      status: 'pending',
      updatedAtUtc: new Date().toISOString(),
    });
    const snap = await getDoc(doc(db, 'dailyBlocks', id));
    return mapDailyBlockToBloque(snap.data() as DailyBlock);
  }

  async fusionarBloques(ids: string[]): Promise<BloqueTiempo> {
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<{ blockIds: string[] }, DailyBlock>(functions, 'mergeBlocks');
        const res = await fn({ blockIds: ids });
        return mapDailyBlockToBloque(res.data);
      } catch {
        // fallback below
      }
    }
    if (ids.length === 0) throw new Error('Selecciona al menos un bloque para fusionar.');
    const snaps = await Promise.all(ids.map((bid) => getDoc(doc(db, 'dailyBlocks', bid))));
    const blocks = snaps.map((s) => s.data() as DailyBlock).filter(Boolean);
    const primary = blocks[0];
    const totalSeconds = blocks.reduce((acc, b) => acc + (b.totalSeconds ?? 0), 0);
    const automaticSeconds = blocks.reduce((acc, b) => acc + (b.automaticSeconds ?? 0), 0);
    const manualAdjustmentSeconds = blocks.reduce(
      (acc, b) => acc + (b.manualAdjustmentSeconds ?? 0),
      0,
    );
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'dailyBlocks', primary.id), {
      totalSeconds,
      automaticSeconds,
      manualAdjustmentSeconds,
      updatedAtUtc: nowIso,
    });
    await Promise.all(
      blocks.slice(1).map((b) =>
        updateDoc(doc(db, 'dailyBlocks', b.id), {
          status: 'discarded',
          updatedAtUtc: nowIso,
        }),
      ),
    );
    const updated = await getDoc(doc(db, 'dailyBlocks', primary.id));
    return mapDailyBlockToBloque(updated.data() as DailyBlock);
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
    const partBClientId = input.clienteIdSegundaParte ?? original.clientId;
    const partBClientName = clienteB?.nombre ?? original.clientName;
    const partBProcessId = input.procesoIdSegundaParte ?? original.processId;
    const partBProcessName = procesoB?.nombre ?? original.processName;

    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<Record<string, unknown>, { partA: DailyBlock; partB: DailyBlock }>(
          functions,
          'splitBlock',
        );
        const res = await fn({
          blockId: id,
          partASeconds,
          partBSeconds,
          partBClientId,
          partBClientName,
          partBProcessId,
          partBProcessName,
        });

        return [mapDailyBlockToBloque(res.data.partA), mapDailyBlockToBloque(res.data.partB)];
      } catch {
        // fallback below
      }
    }
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'dailyBlocks', id), {
      totalSeconds: partASeconds,
      automaticSeconds: partASeconds,
      updatedAtUtc: nowIso,
    });
    const partBId = `${id}_split_${Date.now()}`;
    const partBDoc: DailyBlock = {
      ...original,
      id: partBId,
      clientId: partBClientId,
      clientName: partBClientName,
      processId: partBProcessId,
      processName: partBProcessName,
      totalSeconds: partBSeconds,
      automaticSeconds: partBSeconds,
      manualAdjustmentSeconds: 0,
      updatedAtUtc: nowIso,
    };
    await setDoc(doc(db, 'dailyBlocks', partBId), partBDoc);
    const partASnap = await getDoc(doc(db, 'dailyBlocks', id));
    return [
      mapDailyBlockToBloque(partASnap.data() as DailyBlock),
      mapDailyBlockToBloque(partBDoc),
    ];
  }

  async editarBloqueConMotivo(id: string, input: EditarBloqueInput): Promise<BloqueTiempo> {
    if (USE_CLOUD_FUNCTIONS) {
      try {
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
      } catch {
        // fallback below
      }
    }
    const snap = await getDoc(doc(db, 'dailyBlocks', id));
    const original = snap.data() as DailyBlock;
    const newTotal = input.duracionMinutos * 60;
    await updateDoc(doc(db, 'dailyBlocks', id), {
      totalSeconds: newTotal,
      manualAdjustmentSeconds: newTotal - (original?.automaticSeconds ?? 0),
      notes: input.motivo,
      updatedAtUtc: new Date().toISOString(),
    });
    const updated = await getDoc(doc(db, 'dailyBlocks', id));
    return mapDailyBlockToBloque(updated.data() as DailyBlock);
  }

  async descartarBloque(id: string): Promise<BloqueTiempo> {
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<{ blockId: string }, DailyBlock>(functions, 'discardBlock');
        const res = await fn({ blockId: id });
        return mapDailyBlockToBloque(res.data);
      } catch {
        // fallback below
      }
    }
    await updateDoc(doc(db, 'dailyBlocks', id), {
      status: 'discarded',
      updatedAtUtc: new Date().toISOString(),
    });
    const updated = await getDoc(doc(db, 'dailyBlocks', id));
    return mapDailyBlockToBloque(updated.data() as DailyBlock);
  }

  async crearBloqueManual(input: CrearBloqueManualInput): Promise<BloqueTiempo> {
    const [clientes, procesos] = await Promise.all([this.getClientes(), this.getProcesos()]);
    const cliente = clientes.find((c) => c.id === input.clienteId);
    const proceso = procesos.find((p) => p.id === input.procesoId);
    const clientName = cliente?.nombre ?? input.clienteId;
    const processName = proceso?.nombre ?? input.procesoId;
    const notes = input.notas?.trim() || 'Registro manual';

    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<Record<string, unknown>, DailyBlock>(
          functions,
          'createManualBlock',
        );
        const res = await fn({
          clientId: input.clienteId,
          clientName,
          processId: input.procesoId,
          processName,
          dateKey: input.fecha,
          durationSeconds: input.duracionMinutos * 60,
          notes,
        });
        return mapDailyBlockToBloque(res.data);
      } catch {
        // fallback below
      }
    }
    const uid = requireUid();
    const nowIso = new Date().toISOString();
    const id = `manual_${uid}_${Date.now()}`;
    const durationSeconds = input.duracionMinutos * 60;
    const block: DailyBlock = {
      id,
      userId: uid,
      dateKey: input.fecha,
      clientId: input.clienteId,
      clientName,
      processId: input.procesoId,
      processName,
      classificationMethod: 'manual',
      classificationConfidence: 1,
      origin: 'manual',
      status: 'pending',
      totalSeconds: durationSeconds,
      automaticSeconds: 0,
      manualAdjustmentSeconds: durationSeconds,
      toolsUsed: [],
      firstActivityAtUtc: nowIso,
      lastActivityAtUtc: nowIso,
      notes,
      updatedAtUtc: nowIso,
    } as unknown as DailyBlock;
    await setDoc(doc(db, 'dailyBlocks', id), block);
    return mapDailyBlockToBloque(block);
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
      .map((d) => {
        const raw = d.data() as ProcessCatalogItem & {
          code?: string;
          codigo?: string;
          nombre?: string;
          label?: string;
          title?: string;
          category?: string;
        };
        const id = raw.id || d.id;
        return {
          ...raw,
          id,
          codigo: raw.code || raw.codigo || (id.startsWith('proc_') ? 'PROC' : id.toUpperCase()),
          name: raw.name || raw.nombre || raw.label || raw.title || raw.category || id,
        };
      })
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99))
      .map((p) => ({
        id: p.id,
        codigo: p.codigo,
        nombre: p.name,
        categoria: 'contabilidad',
        facturable: true,
        activo: p.isActive !== false,
        color: '#2563eb',
      }));
  }

  async guardarProceso(proceso: Omit<Proceso, 'id'> & { id?: string }): Promise<Proceso> {
    const id = proceso.id ?? `proc_${Date.now()}`;
    const code = proceso.codigo?.trim() || id.toUpperCase();
    await setDoc(
      doc(db, 'processCatalog', id),
      {
        id,
        code,
        name: proceso.nombre,
        category: proceso.categoria,
        isActive: proceso.activo,
      },
      { merge: true },
    );
    return { ...proceso, id, codigo: code };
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
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<Record<string, never>, MeetingSession | null>(functions, 'getActiveClientMeeting');
        const res = await fn({});
        return res.data ?? null;
      } catch {
        return null;
      }
    }
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) return null;
      const q = query(
        collection(db, 'meetingSessions'),
        where('userId', '==', uid),
        where('status', '==', 'active'),
      );
      const snap = await getDocs(q);
      if (snap.empty) return null;
      return snap.docs[0].data() as MeetingSession;
    } catch {
      return null;
    }
  }

  async startMeeting(input: StartMeetingInput): Promise<MeetingSession> {
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<StartMeetingInput, MeetingSession>(functions, 'startClientMeeting');
        const result = await fn(input);
        return result.data;
      } catch {
        // fallback below
      }
    }
    const uid = requireUid();
    const id = `meet_${uid}_${Date.now()}`;
    const session = {
      id,
      userId: uid,
      clientId: input.clientId,
      processId: input.processId ?? '',
      description: input.description,
      modality: input.modality,
      medium: input.medium,
      contact: input.contact ?? '',
      startedAtUtc: new Date().toISOString(),
      status: 'active',
    } as unknown as MeetingSession;
    await setDoc(doc(db, 'meetingSessions', id), session);
    return session;
  }

  async finishMeeting(sessionId: string): Promise<BloqueTiempo> {
    if (USE_CLOUD_FUNCTIONS) {
      try {
        const fn = httpsCallable<{ sessionId: string }, DailyBlock>(functions, 'finishClientMeeting');
        const result = await fn({ sessionId });
        return mapDailyBlockToBloque(result.data);
      } catch {
        // fallback below
      }
    }
    const snap = await getDoc(doc(db, 'meetingSessions', sessionId));
    const session = snap.data() as (MeetingSession & { startedAtUtc?: string; description?: string }) | undefined;
    const startedMs = session?.startedAtUtc ? Date.parse(session.startedAtUtc) : Date.now() - 60000;
    const durationMinutes = Math.max(1, Math.round((Date.now() - startedMs) / 60000));
    await updateDoc(doc(db, 'meetingSessions', sessionId), {
      status: 'finished',
      endedAtUtc: new Date().toISOString(),
    }).catch(() => undefined);
    return this.crearBloqueManual({
      fecha: new Date().toISOString().slice(0, 10),
      horaInicio: new Date(startedMs).toTimeString().slice(0, 5),
      duracionMinutos: durationMinutes,
      clienteId: session?.clientId ?? '',
      procesoId: session?.processId ?? '',
      notas: session?.description || 'Reunión con cliente',
    });
  }

  async getTimeEntries() {
    const uid = requireUid();
    const q = query(collection(db, 'timeEntries'), where('userId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d): Record<string, unknown> & { id: string } => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
      .sort((a, b) => String(b.startTime ?? '').localeCompare(String(a.startTime ?? ''))) as never[];
  }
}

export const emulatorConciliacionService = new EmulatorConciliacionService();
