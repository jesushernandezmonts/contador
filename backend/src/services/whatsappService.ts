import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { DailyBlock } from '../../../contracts/time-tracker.types';
import { finishClientMeeting, getActiveClientMeeting, startClientMeeting } from './meetingService';

export type WhatsAppCommand =
  | { kind: 'pause'; reason: string }
  | { kind: 'outside'; clientId: string; processId: string; description: string }
  | { kind: 'return' }
  | { kind: 'finish_meeting' }
  | { kind: 'start_meeting'; clientId: string; processId: string; modality: 'remote' | 'in_person'; description: string; medium: string | null; contact: string | null }
  | { kind: 'status' }
  | { kind: 'unknown' };

export function normalizeWhatsAppPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function phoneLinkId(phone: string): string {
  return createHash('sha256').update(normalizeWhatsAppPhone(phone)).digest('hex');
}

export function parseWhatsAppCommand(text: string): WhatsAppCommand {
  const trimmed = text.trim();
  if (/^FIN\s+REUNI[ÓO]N$/i.test(trimmed)) return { kind: 'finish_meeting' };
  const meeting = trimmed.match(/^REUNI[ÓO]N\s+([\w-]+)\s+([\w-]+)\s+(remota|presencial)\s*\|\s*(.{3,240}?)(?:\s*\|\s*([^|]{1,100}))?(?:\s*\|\s*([^|]{1,160}))?$/i);
  if (meeting) {
    return {
      kind: 'start_meeting', clientId: meeting[1], processId: meeting[2],
      modality: meeting[3].toLocaleLowerCase('es-MX') === 'remota' ? 'remote' : 'in_person',
      description: meeting[4].trim(), medium: meeting[5]?.trim() || null, contact: meeting[6]?.trim() || null,
    };
  }
  const command = trimmed.match(/^(PAUSA|FUERA|REGRESO|ESTADO)\b\s*(.*)$/i);
  if (!command) return { kind: 'unknown' };
  const kind = command[1].toLocaleUpperCase('es-MX');
  const rest = command[2].trim();
  if (kind === 'PAUSA') return { kind: 'pause', reason: rest || 'Interrupción externa' };
  if (kind === 'REGRESO') return { kind: 'return' };
  if (kind === 'ESTADO') return { kind: 'status' };
  // Format: FUERA <clientId> <processId> | <activity description>
  const outside = rest.match(/^([\w-]+)\s+([\w-]+)\s*\|\s*(.{3,200})$/);
  if (!outside) return { kind: 'unknown' };
  return { kind: 'outside', clientId: outside[1], processId: outside[2], description: outside[3].trim() };
}

export interface WhatsAppMessage {
  id: string;
  from: string;
  timestamp?: string;
  text: string;
}

function isoFromMetaTimestamp(timestamp?: string): string {
  const numeric = Number(timestamp);
  return Number.isFinite(numeric) && numeric > 0 ? new Date(numeric * 1000).toISOString() : new Date().toISOString();
}

function businessDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export async function findWhatsAppUid(db: Firestore, from: string): Promise<string | null> {
  const link = await db.collection('whatsappPhoneLinks').doc(phoneLinkId(from)).get();
  return link.exists && typeof link.get('uid') === 'string' ? link.get('uid') as string : null;
}

export async function getRemoteAgentControl(db: Firestore, uid: string) {
  const snapshot = await db.collection('agentControl').doc(uid).get();
  const data = snapshot.data();
  return {
    paused: data?.mode === 'paused' || data?.mode === 'outside' || data?.mode === 'meeting',
    mode: data?.mode ?? 'active',
    reason: data?.reason ?? null,
    updatedAtUtc: data?.updatedAtUtc ?? null,
  };
}

export async function processWhatsAppMessage(
  db: Firestore,
  uid: string,
  message: WhatsAppMessage,
): Promise<string> {
  const messageRef = db.collection('whatsappMessages').doc(message.id);
  const stateRef = db.collection('agentControl').doc(uid);
  const command = parseWhatsAppCommand(message.text);
  const occurredAtUtc = isoFromMetaTimestamp(message.timestamp);
  const nowIso = new Date().toISOString();

  if (command.kind === 'start_meeting' || command.kind === 'finish_meeting') {
    const alreadyReceived = await messageRef.get();
    if (alreadyReceived.exists) return String(alreadyReceived.get('reply') ?? 'Mensaje ya procesado.');
    let reply: string;
    if (command.kind === 'start_meeting') {
      const requestId = message.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(-80);
      const session = await startClientMeeting(db, uid, {
        requestId, clientId: command.clientId, processId: command.processId,
        description: command.description, modality: command.modality, medium: command.medium ?? undefined,
        contact: command.contact ?? undefined, source: 'whatsapp', startedAtUtc: occurredAtUtc,
      });
      reply = `Reunión ${command.modality === 'remote' ? 'remota' : 'presencial'} iniciada para ${session.clientName}. El agente pausó el conteo automático; envía FIN REUNION al terminar.`;
    } else {
      const session = await getActiveClientMeeting(db, uid);
      if (!session) reply = 'No hay una reunión activa para cerrar.';
      else {
        const block = await finishClientMeeting(db, uid, session.id, 'whatsapp', occurredAtUtc);
        reply = `Reunión cerrada. ${Math.round(block.totalSeconds / 60)} min para ${block.clientName}; quedó pendiente en la Bandeja.`;
      }
    }
    return db.runTransaction(async (tx: Transaction) => {
      const existing = await tx.get(messageRef);
      if (existing.exists) return String(existing.get('reply') ?? reply);
      tx.create(messageRef, { id: message.id, userId: uid, receivedAtUtc: nowIso, text: message.text, reply });
      return reply;
    });
  }

  return db.runTransaction(async (tx: Transaction) => {
    const [seen, stateSnap] = await Promise.all([tx.get(messageRef), tx.get(stateRef)]);
    if (seen.exists) return String(seen.get('reply') ?? 'Mensaje ya procesado.');
    const state = stateSnap.data() ?? { mode: 'active' };
    let reply: string;

    if (command.kind === 'status') {
      reply = state.mode === 'active' ? 'El agente está activo.' : `El agente está en pausa (${state.reason ?? state.mode}). Envía REGRESO para reanudar.`;
    } else if (command.kind === 'pause') {
      if (state.mode !== 'active') reply = state.mode === 'meeting' ? 'Hay una reunión activa. Envía FIN REUNION al terminarla.' : `Ya existe un intervalo abierto (${state.mode}). Envía REGRESO antes de iniciar otro.`;
      else {
        tx.set(stateRef, { mode: 'paused', reason: command.reason, startedAtUtc: occurredAtUtc, sourceMessageId: message.id, updatedAtUtc: nowIso, source: 'whatsapp' });
        tx.set(db.collection('activityControlIntervals').doc(message.id), {
          id: message.id, userId: uid, mode: 'paused', reason: command.reason,
          startedAtUtc: occurredAtUtc, endedAtUtc: null, sourceMessageId: message.id, status: 'open',
        });
        reply = 'Pausa registrada. El agente dejará de contar actividad al recibir el comando. Envía REGRESO para continuar.';
      }
    } else if (command.kind === 'outside') {
      if (state.mode !== 'active') reply = state.mode === 'meeting' ? 'Hay una reunión activa. Envía FIN REUNION al terminarla.' : `Ya existe un intervalo abierto (${state.mode}). Envía REGRESO antes de iniciar otro.`;
      else {
        tx.set(stateRef, {
          mode: 'outside', reason: command.description, startedAtUtc: occurredAtUtc,
          clientId: command.clientId, processId: command.processId, sourceMessageId: message.id,
          updatedAtUtc: nowIso, source: 'whatsapp',
        });
        tx.set(db.collection('activityControlIntervals').doc(message.id), {
          id: message.id, userId: uid, mode: 'outside', reason: command.description,
          clientId: command.clientId, processId: command.processId,
          startedAtUtc: occurredAtUtc, endedAtUtc: null, sourceMessageId: message.id, status: 'open',
        });
        reply = 'Salida registrada y cronómetro pausado. Envía REGRESO al volver; se creará un bloque pendiente para revisar en la Bandeja.';
      }
    } else if (command.kind === 'return') {
      if (state.mode === 'meeting') reply = 'Hay una reunión activa. Envía FIN REUNION para cerrarla y crear el bloque.';
      else if (state.mode === 'active' || typeof state.startedAtUtc !== 'string') reply = 'No hay una pausa o salida abierta.';
      else {
        const start = new Date(state.startedAtUtc);
        const end = new Date(occurredAtUtc);
        const durationSeconds = Math.floor((end.getTime() - start.getTime()) / 1000);
        if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
          reply = 'La hora de regreso no es posterior al inicio; no se creó ningún bloque.';
        } else {
          const intervalId = String(state.sourceMessageId ?? '');
          const intervalRef = intervalId ? db.collection('activityControlIntervals').doc(intervalId) : null;
          const intervalSnap = intervalRef ? await tx.get(intervalRef) : null;
          const [clientSnap, processSnap] = state.mode === 'outside' &&
            typeof state.clientId === 'string' && typeof state.processId === 'string'
            ? await Promise.all([
                tx.get(db.collection('clients').doc(state.clientId)),
                tx.get(db.collection('processCatalog').doc(state.processId)),
              ])
            : [null, null];
          tx.set(stateRef, { mode: 'active', updatedAtUtc: nowIso, source: 'whatsapp' });
          if (intervalRef && intervalSnap?.exists) tx.update(intervalRef, { endedAtUtc: occurredAtUtc, status: 'closed' });
          if (state.mode === 'outside' && typeof state.clientId === 'string' && typeof state.processId === 'string') {
            const blockId = `blk_wa_${message.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
            const block: DailyBlock = {
              id: blockId, userId: uid, dateKey: businessDateKey(start),
              clientId: clientSnap?.exists ? state.clientId : null,
              clientName: clientSnap?.exists ? String(clientSnap.get('name') ?? state.clientId) : 'Sin clasificar',
              processId: processSnap?.exists ? state.processId : null,
              processName: processSnap?.exists ? String(processSnap.get('name') ?? state.processId) : 'Sin clasificar',
              classificationMethod: 'manual', classificationConfidence: 1, origin: 'manual', status: 'pending',
              totalSeconds: durationSeconds, automaticSeconds: 0, manualAdjustmentSeconds: durationSeconds,
              adjustmentReason: null, notes: String(state.reason ?? 'Actividad fuera de oficina'),
              toolsUsed: ['WhatsApp'], evidenceItems: [], sourceEventIds: [], mergedFromBlockIds: [],
              splitFromBlockId: null, firstActivityAtUtc: start.toISOString(), lastActivityAtUtc: end.toISOString(),
              confirmedAtUtc: null, confirmedByUserId: null, updatedAtUtc: nowIso,
            };
            tx.create(db.collection('dailyBlocks').doc(blockId), block);
            reply = `Regreso registrado (${Math.floor(durationSeconds / 60)} min). Se creó un bloque pendiente en la Bandeja; verifica cliente y proceso.`;
          } else {
            reply = `Pausa cerrada (${Math.floor(durationSeconds / 60)} min). El cronómetro está activo de nuevo.`;
          }
        }
      }
    } else {
      reply = 'Comandos: PAUSA [motivo], FUERA <idCliente> <idProceso> | <actividad>, REGRESO, ESTADO. Reunión: REUNION <idCliente> <idProceso> remota|presencial | <actividad> [| <medio> | <contacto>], FIN REUNION.';
    }

    tx.create(messageRef, { id: message.id, userId: uid, receivedAtUtc: nowIso, text: message.text, reply });
    return reply;
  });
}

