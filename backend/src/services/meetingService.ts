import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { DailyBlock, MeetingActivityDetails } from '../../../contracts/time-tracker.types';
import { DomainError } from '../errors/DomainError';

export type MeetingModality = 'remote' | 'in_person';

export interface StartMeetingInput {
  requestId: string;
  clientId: string;
  processId: string;
  description: string;
  modality: MeetingModality;
  medium?: string;
  contact?: string;
  source?: 'web' | 'whatsapp';
  startedAtUtc?: string;
}

export interface MeetingSession {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  processId: string;
  processName: string;
  description: string;
  modality: MeetingModality;
  medium: string | null;
  contact: string | null;
  startedAtUtc: string;
  endedAtUtc: string | null;
  status: 'open' | 'closed';
  blockId: string | null;
  startedFrom?: 'web' | 'whatsapp';
  startedByUserId?: string;
  endedFrom?: 'web' | 'whatsapp';
  endedByUserId?: string;
}

function requiredText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new DomainError('invalid-argument', `${label} is required and must not exceed ${maxLength} characters.`);
  }
  return value.trim();
}

function businessDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export async function startClientMeeting(
  db: Firestore,
  uid: string,
  input: StartMeetingInput,
): Promise<MeetingSession> {
  const requestId = requiredText(input?.requestId, 'requestId', 80);
  if (!/^[a-zA-Z0-9_-]+$/.test(requestId)) throw new DomainError('invalid-argument', 'requestId has invalid characters.');
  const clientId = requiredText(input.clientId, 'clientId', 150);
  const processId = requiredText(input.processId, 'processId', 150);
  const description = requiredText(input.description, 'description', 240);
  if (input.modality !== 'remote' && input.modality !== 'in_person') {
    throw new DomainError('invalid-argument', 'modality must be remote or in_person.');
  }
  const medium = input.medium?.trim().slice(0, 100) || null;
  const contact = input.contact?.trim().slice(0, 160) || null;
  const sessionId = `meeting_${uid}_${requestId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const sessionRef = db.collection('meetingSessions').doc(sessionId);
  const intervalRef = db.collection('activityControlIntervals').doc(sessionId);
  const stateRef = db.collection('agentControl').doc(uid);
  const clientRef = db.collection('clients').doc(clientId);
  const processRef = db.collection('processCatalog').doc(processId);
  const suppliedStart = input.startedAtUtc ? new Date(input.startedAtUtc) : new Date();
  if (!Number.isFinite(suppliedStart.getTime()) || suppliedStart.getTime() > Date.now() + 60_000) {
    throw new DomainError('invalid-argument', 'Meeting start timestamp is invalid or in the future.');
  }
  const startedAtUtc = suppliedStart.toISOString();

  return db.runTransaction(async (tx: Transaction) => {
    const [sessionSnap, stateSnap, clientSnap, processSnap] = await Promise.all([
      tx.get(sessionRef), tx.get(stateRef), tx.get(clientRef), tx.get(processRef),
    ]);
    if (sessionSnap.exists) return sessionSnap.data() as MeetingSession;
    if ((stateSnap.data()?.mode ?? 'active') !== 'active') {
      throw new DomainError('failed-precondition', 'Cierra la pausa o actividad actual antes de iniciar una reunión.');
    }
    if (!clientSnap.exists || clientSnap.get('isActive') === false) {
      throw new DomainError('not-found', `Active client '${clientId}' was not found.`);
    }
    if (!processSnap.exists || processSnap.get('isActive') === false) {
      throw new DomainError('not-found', `Active process '${processId}' was not found.`);
    }

    const session: MeetingSession = {
      id: sessionId, userId: uid, clientId, clientName: String(clientSnap.get('name') ?? clientId),
      processId, processName: String(processSnap.get('name') ?? processId), description, modality: input.modality,
      medium, contact, startedAtUtc, endedAtUtc: null, status: 'open', blockId: null,
      startedFrom: input.source ?? 'web', startedByUserId: uid,
    };
    tx.create(sessionRef, session);
    tx.create(intervalRef, {
      id: sessionId, userId: uid, mode: 'meeting', reason: description,
      startedAtUtc, endedAtUtc: null, source: input.source ?? 'web', sourceSessionId: sessionId, status: 'open',
    });
    tx.set(stateRef, {
      mode: 'meeting', reason: description, startedAtUtc, sourceSessionId: sessionId,
      updatedAtUtc: startedAtUtc, source: input.source ?? 'web',
    });
    return session;
  });
}

export async function getActiveClientMeeting(db: Firestore, uid: string): Promise<MeetingSession | null> {
  const state = await db.collection('agentControl').doc(uid).get();
  if (state.get('mode') !== 'meeting' || typeof state.get('sourceSessionId') !== 'string') return null;
  const session = await db.collection('meetingSessions').doc(state.get('sourceSessionId') as string).get();
  if (!session.exists || session.get('status') !== 'open') return null;
  return session.data() as MeetingSession;
}

export async function finishClientMeeting(
  db: Firestore,
  uid: string,
  sessionIdInput: string,
  source: 'web' | 'whatsapp' = 'web',
  endedAtUtcInput?: string,
): Promise<DailyBlock> {
  const sessionId = requiredText(sessionIdInput, 'sessionId', 200);
  const sessionRef = db.collection('meetingSessions').doc(sessionId);
  const intervalRef = db.collection('activityControlIntervals').doc(sessionId);
  const stateRef = db.collection('agentControl').doc(uid);
  const blockId = `blk_${sessionId}`;
  const blockRef = db.collection('dailyBlocks').doc(blockId);
  const suppliedEnd = endedAtUtcInput ? new Date(endedAtUtcInput) : new Date();
  if (!Number.isFinite(suppliedEnd.getTime()) || suppliedEnd.getTime() > Date.now() + 60_000) {
    throw new DomainError('invalid-argument', 'Meeting end timestamp is invalid or in the future.');
  }
  const endedAtUtc = suppliedEnd.toISOString();

  return db.runTransaction(async (tx: Transaction) => {
    const [sessionSnap, intervalSnap, stateSnap, blockSnap] = await Promise.all([
      tx.get(sessionRef), tx.get(intervalRef), tx.get(stateRef), tx.get(blockRef),
    ]);
    if (!sessionSnap.exists || sessionSnap.get('userId') !== uid) {
      throw new DomainError('not-found', 'No se encontró la reunión para este usuario.');
    }
    if (sessionSnap.get('status') === 'closed' && blockSnap.exists) return blockSnap.data() as DailyBlock;
    if (sessionSnap.get('status') !== 'open') throw new DomainError('failed-precondition', 'La reunión ya está cerrada.');
    if (stateSnap.get('mode') !== 'meeting' || stateSnap.get('sourceSessionId') !== sessionId) {
      throw new DomainError('failed-precondition', 'La reunión ya no es la actividad activa.');
    }

    const session = sessionSnap.data() as MeetingSession;
    const startedAt = new Date(session.startedAtUtc);
    const endedAt = new Date(endedAtUtc);
    const durationSeconds = Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new DomainError('failed-precondition', 'La reunión debe durar al menos un segundo para registrarse.');
    }
    const activityDetails: MeetingActivityDetails = {
      kind: 'meeting', modality: session.modality, medium: session.medium,
      contact: session.contact, description: session.description,
    };
    const modalityLabel = session.modality === 'remote' ? 'Remota' : 'Presencial';
    const notes = [
      `Reunión ${modalityLabel}`,
      session.medium ? `Medio: ${session.medium}` : null,
      session.contact ? `Contacto: ${session.contact}` : null,
      `Actividad: ${session.description}`,
    ].filter(Boolean).join(' · ');
    const block: DailyBlock = {
      id: blockId, userId: uid, dateKey: businessDateKey(startedAt),
      clientId: session.clientId, clientName: session.clientName,
      processId: session.processId, processName: session.processName,
      classificationMethod: 'manual', classificationConfidence: 1,
      origin: 'manual', status: 'pending', totalSeconds: durationSeconds,
      automaticSeconds: 0, manualAdjustmentSeconds: durationSeconds,
      adjustmentReason: null, notes,
      toolsUsed: ['Reunión', ...(session.medium ? [session.medium] : [])],
      evidenceItems: [{
        processName: session.processName,
        windowTitle: `Reunión ${modalityLabel}: ${session.description}`,
        filePath: null, browserUrl: null, durationSeconds,
      }],
      sourceEventIds: [], mergedFromBlockIds: [], splitFromBlockId: null,
      firstActivityAtUtc: startedAt.toISOString(), lastActivityAtUtc: endedAt.toISOString(),
      confirmedAtUtc: null, confirmedByUserId: null, updatedAtUtc: endedAtUtc,
      activityDetails,
    };

    tx.set(sessionRef, { ...session, endedAtUtc, status: 'closed', blockId, endedFrom: source, endedByUserId: uid });
    if (intervalSnap.exists) tx.update(intervalRef, { endedAtUtc, status: 'closed' });
    tx.set(stateRef, { mode: 'active', updatedAtUtc: endedAtUtc, source });
    tx.create(blockRef, block);
    return block;
  });
}
