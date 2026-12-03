import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type {
  ActivityEvent,
  BlockEvidenceItem,
  DailyBlock,
  EventBatchIngestRequest,
  EventBatchIngestResponse,
} from '../../../contracts/time-tracker.types';
import { DomainError } from '../errors/DomainError';

const MAX_BATCH_EVENTS = 250;

function sanitizeDocKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function buildDeterministicBatchId(uid: string, payload: EventBatchIngestRequest): string {
  if (payload.batchId && payload.batchId.trim().length > 0) {
    return sanitizeDocKey(payload.batchId.trim());
  }

  const eventKey = payload.events
    .map((event) => `${event.eventId}:${event.capturedAtUtc}`)
    .sort()
    .join('|');
  return createHash('sha256')
    .update(`${uid}|${payload.rdpSessionId}|${eventKey}`)
    .digest('hex')
    .slice(0, 32);
}

function extractDateKey(capturedAtUtc: string): string {
  const isoDate = capturedAtUtc.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate;
  }
  const parsed = new Date(capturedAtUtc);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainError('invalid-argument', `Invalid capturedAtUtc timestamp: '${capturedAtUtc}'.`);
  }
  return parsed.toISOString().slice(0, 10);
}

function isCountableActiveSample(event: ActivityEvent): boolean {
  return (
    event.eventType === 'activity_sample' &&
    event.rdpSessionState === 'active' &&
    !event.isIdle &&
    Number.isFinite(event.durationSeconds) &&
    event.durationSeconds > 0
  );
}

function mergeEvidenceItem(
  existing: BlockEvidenceItem[],
  event: ActivityEvent,
): BlockEvidenceItem[] {
  const processName = event.processName ?? 'unknown';
  const index = existing.findIndex(
    (item) =>
      item.processName === processName &&
      item.windowTitle === event.windowTitle &&
      item.filePath === event.filePath &&
      item.browserUrl === event.browserUrl,
  );

  if (index === -1) {
    return [
      ...existing,
      {
        processName,
        windowTitle: event.windowTitle,
        filePath: event.filePath,
        browserUrl: event.browserUrl,
        durationSeconds: event.durationSeconds,
      },
    ];
  }

  return existing.map((item, idx) =>
    idx === index
      ? { ...item, durationSeconds: item.durationSeconds + event.durationSeconds }
      : item,
  );
}

function buildUpdatedDailyBlock(
  existing: DailyBlock | undefined,
  blockId: string,
  uid: string,
  dateKey: string,
  events: ActivityEvent[],
  nowIso: string,
): DailyBlock {
  const base: DailyBlock = existing ?? {
    id: blockId,
    userId: uid,
    dateKey,
    clientId: null,
    clientName: 'Sin clasificar',
    processId: null,
    processName: 'Sin clasificar',
    classificationMethod: 'unclassified',
    classificationConfidence: 0,
    origin: 'automatic',
    status: 'pending',
    totalSeconds: 0,
    automaticSeconds: 0,
    manualAdjustmentSeconds: 0,
    adjustmentReason: null,
    notes: null,
    toolsUsed: [],
    evidenceItems: [],
    sourceEventIds: [],
    mergedFromBlockIds: [],
    splitFromBlockId: null,
    firstActivityAtUtc: events[0].capturedAtUtc,
    lastActivityAtUtc: events[0].capturedAtUtc,
    confirmedAtUtc: null,
    confirmedByUserId: null,
    updatedAtUtc: nowIso,
  };

  let addedSeconds = 0;
  let tools = [...base.toolsUsed];
  let evidence = [...base.evidenceItems];
  const sourceIds = new Set(base.sourceEventIds);
  let firstAt = base.firstActivityAtUtc;
  let lastAt = base.lastActivityAtUtc;

  for (const event of events) {
    if (sourceIds.has(event.eventId)) {
      continue;
    }
    sourceIds.add(event.eventId);
    addedSeconds += event.durationSeconds;

    if (event.processName && !tools.includes(event.processName)) {
      tools = [...tools, event.processName];
    }
    evidence = mergeEvidenceItem(evidence, event);

    if (event.capturedAtUtc < firstAt) {
      firstAt = event.capturedAtUtc;
    }
    if (event.capturedAtUtc > lastAt) {
      lastAt = event.capturedAtUtc;
    }
  }

  return {
    ...base,
    automaticSeconds: base.automaticSeconds + addedSeconds,
    totalSeconds: base.totalSeconds + addedSeconds,
    toolsUsed: tools,
    evidenceItems: evidence,
    sourceEventIds: [...sourceIds],
    firstActivityAtUtc: firstAt,
    lastActivityAtUtc: lastAt,
    updatedAtUtc: nowIso,
  };
}

/**
 * Ingests an activity batch idempotently using `ingestBatches/{uid}_{batchId}`
 * inside a Firestore transaction and consolidates active samples into DailyBlocks.
 */
export async function ingestActivityBatch(
  db: Firestore,
  authenticatedUid: string,
  payload: EventBatchIngestRequest,
): Promise<EventBatchIngestResponse> {
  if (!payload || typeof payload !== 'object') {
    throw new DomainError('invalid-argument', 'Request payload is required.');
  }

  if (payload.userId && payload.userId !== authenticatedUid) {
    throw new DomainError(
      'permission-denied',
      'Payload userId does not match authenticated token uid.',
    );
  }

  if (!Array.isArray(payload.events) || payload.events.length === 0) {
    throw new DomainError('invalid-argument', 'events must be a non-empty array.');
  }

  if (payload.events.length > MAX_BATCH_EVENTS) {
    throw new DomainError(
      'invalid-argument',
      `Batch exceeds maximum size of ${MAX_BATCH_EVENTS} events.`,
    );
  }

  const batchId = buildDeterministicBatchId(authenticatedUid, payload);
  const batchRef = db.collection('ingestBatches').doc(`${authenticatedUid}_${batchId}`);
  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx: Transaction) => {
    const batchSnap = await tx.get(batchRef);
    if (batchSnap.exists) {
      const stored = batchSnap.data() as { response: EventBatchIngestResponse };
      return stored.response;
    }

    const candidateEvents: ActivityEvent[] = [];
    const rejectedEventIds: string[] = [];

    for (const event of payload.events) {
      if (
        !event ||
        !event.eventId ||
        (event.userId && event.userId !== authenticatedUid) ||
        !event.capturedAtUtc
      ) {
        if (event?.eventId) {
          rejectedEventIds.push(event.eventId);
        }
        continue;
      }

      candidateEvents.push({
        ...event,
        userId: authenticatedUid,
      });
    }

    const eventRefs = candidateEvents.map((event) =>
      db.collection('activityEvents').doc(sanitizeDocKey(event.eventId)),
    );
    const existingEventSnaps = eventRefs.length > 0 ? await tx.getAll(...eventRefs) : [];

    const newEvents: ActivityEvent[] = [];
    const acceptedEventIds: string[] = [];

    for (let i = 0; i < candidateEvents.length; i += 1) {
      const event = candidateEvents[i];
      acceptedEventIds.push(event.eventId);
      if (!existingEventSnaps[i].exists) {
        newEvents.push(event);
      }
    }

    const eventsByBlockId = new Map<string, { dateKey: string; events: ActivityEvent[] }>();
    for (const event of newEvents) {
      if (!isCountableActiveSample(event)) {
        continue;
      }
      const dateKey = extractDateKey(event.capturedAtUtc);
      const blockId = `${authenticatedUid}_${dateKey}_unclassified_unclassified`;
      const group = eventsByBlockId.get(blockId);
      if (group) {
        group.events.push(event);
      } else {
        eventsByBlockId.set(blockId, { dateKey, events: [event] });
      }
    }

    const blockEntries = [...eventsByBlockId.entries()];
    const blockRefs = blockEntries.map(([blockId]) =>
      db.collection('dailyBlocks').doc(blockId),
    );
    const existingBlockSnaps = blockRefs.length > 0 ? await tx.getAll(...blockRefs) : [];

    for (let i = 0; i < newEvents.length; i += 1) {
      const event = newEvents[i];
      const eventRef = db.collection('activityEvents').doc(sanitizeDocKey(event.eventId));
      tx.set(eventRef, event);
    }

    const updatedBlockIds: string[] = [];
    for (let i = 0; i < blockEntries.length; i += 1) {
      const [blockId, group] = blockEntries[i];
      const snap = existingBlockSnaps[i];
      const existingBlock = snap.exists ? (snap.data() as DailyBlock) : undefined;
      if (existingBlock && existingBlock.status !== 'pending') {
        continue;
      }

      const updatedBlock = buildUpdatedDailyBlock(
        existingBlock,
        blockId,
        authenticatedUid,
        group.dateKey,
        group.events,
        nowIso,
      );
      tx.set(blockRefs[i], updatedBlock);
      updatedBlockIds.push(blockId);
    }

    const response: EventBatchIngestResponse = {
      acceptedEventIds,
      rejectedEventIds,
      updatedBlockIds,
      processedAtUtc: nowIso,
    };

    tx.set(batchRef, {
      batchId,
      userId: authenticatedUid,
      machineName: payload.machineName ?? 'unknown',
      rdpSessionId: payload.rdpSessionId ?? 'unknown',
      createdAtUtc: nowIso,
      response,
    });

    return response;
  });
}
