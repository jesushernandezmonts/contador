import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type {
  ActivityEvent,
  BlockEvidenceItem,
  Client,
  DailyBlock,
  EventBatchIngestRequest,
  EventBatchIngestResponse,
  ProcessCatalogItem,
} from '../../../contracts/time-tracker.types';
import { DomainError } from '../errors/DomainError';
import { DEFAULT_PROCESS_CATALOG } from '../config/defaultProcessCatalog';

const MAX_BATCH_EVENTS = 250;

interface SampleClassification {
  clientId: string | null;
  clientName: string;
  processId: string | null;
  processName: string;
  method: DailyBlock['classificationMethod'];
  confidence: number;
}

interface BlockEventGroup {
  dateKey: string;
  classification: SampleClassification;
  events: ActivityEvent[];
}

interface ControlInterval {
  mode: string;
  startedAtUtc: string;
  endedAtUtc: string | null;
}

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
  const parsed = new Date(capturedAtUtc);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainError('invalid-argument', `Invalid capturedAtUtc timestamp: '${capturedAtUtc}'.`);
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parsed);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function activityStartAtUtc(event: ActivityEvent): string {
  return new Date(Date.parse(event.capturedAtUtc) - event.durationSeconds * 1000).toISOString();
}

function durationOutsideControlIntervals(event: ActivityEvent, intervals: ControlInterval[]): number {
  const end = Date.parse(event.capturedAtUtc);
  const start = end - event.durationSeconds * 1000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || event.durationSeconds <= 0) return 0;
  const ranges = intervals
    .filter((item) => item.mode === 'paused' || item.mode === 'outside' || item.mode === 'meeting')
    .map((item) => [Math.max(start, Date.parse(item.startedAtUtc)), Math.min(end, item.endedAtUtc ? Date.parse(item.endedAtUtc) : Date.now())] as const)
    .filter(([rangeStart, rangeEnd]) => Number.isFinite(rangeStart) && rangeEnd > rangeStart)
    .sort((a, b) => a[0] - b[0]);

  let coveredMs = 0;
  let cursorStart = -1;
  let cursorEnd = -1;
  for (const [rangeStart, rangeEnd] of ranges) {
    if (cursorStart < 0) { cursorStart = rangeStart; cursorEnd = rangeEnd; continue; }
    if (rangeStart <= cursorEnd) cursorEnd = Math.max(cursorEnd, rangeEnd);
    else { coveredMs += cursorEnd - cursorStart; cursorStart = rangeStart; cursorEnd = rangeEnd; }
  }
  if (cursorStart >= 0) coveredMs += cursorEnd - cursorStart;
  return Math.max(0, event.durationSeconds - Math.min(event.durationSeconds, Math.ceil(coveredMs / 1000)));
}

function normalizeWindowsPath(value: string): string {
  return value.trim().replaceAll('/', '\\').replace(/\\+$/, '').toLocaleLowerCase('en-US');
}

function classifySample(
  event: ActivityEvent,
  clients: Client[],
  processes: ProcessCatalogItem[],
): SampleClassification {
  const filePath = event.filePath ? normalizeWindowsPath(event.filePath) : '';
  const client = filePath
    ? clients.find((item) => (item.folderPaths ?? []).some((folder) => {
        const root = normalizeWindowsPath(folder);
        return filePath === root || filePath.startsWith(`${root}\\`);
      }))
    : undefined;
  const appText = `${event.processName ?? ''} ${event.windowTitle}`.toLocaleLowerCase('en-US');
  const urlText = `${event.browserUrl ?? ''} ${event.browserTabTitle ?? ''}`.toLocaleLowerCase('en-US');
  const process = processes.find((item) =>
    (item.processNames ?? []).some((name) => appText.includes(name.toLocaleLowerCase('en-US'))) ||
    (item.urlPatterns ?? []).some((pattern) => urlText.includes(pattern.toLocaleLowerCase('en-US'))) ||
    (item.titleKeywords ?? []).some((keyword) =>
      appText.includes(keyword.toLocaleLowerCase('en-US')) || urlText.includes(keyword.toLocaleLowerCase('en-US')),
    ),
  );

  return {
    clientId: client?.id ?? null,
    clientName: client?.name ?? 'Sin clasificar',
    processId: process?.id ?? null,
    processName: process?.name ?? 'Sin clasificar',
    method: client ? 'folder_path' : 'unclassified',
    confidence: client ? 1 : 0,
  };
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
  classification: SampleClassification,
  nowIso: string,
): DailyBlock {
  const base: DailyBlock = existing ?? {
    id: blockId,
    userId: uid,
    dateKey,
    clientId: classification.clientId,
    clientName: classification.clientName,
    processId: classification.processId,
    processName: classification.processName,
    classificationMethod: classification.method,
    classificationConfidence: classification.confidence,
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
    firstActivityAtUtc: activityStartAtUtc(events[0]),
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

    const activityStart = activityStartAtUtc(event);
    if (activityStart < firstAt) {
      firstAt = activityStart;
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
  const [clientsSnapshot, processesSnapshot, intervalsSnapshot] = await Promise.all([
    db.collection('clients').get(),
    db.collection('processCatalog').get(),
    db.collection('activityControlIntervals').where('userId', '==', authenticatedUid).get(),
  ]);
  const controlIntervals = intervalsSnapshot.docs.map((document) => document.data() as ControlInterval);
  const clients = clientsSnapshot.docs
    .map((document) => ({ ...(document.data() as Client), id: document.id }))
    .filter((client) => client.isActive !== false && Array.isArray(client.folderPaths));
  const storedProcesses = processesSnapshot.docs
    .map((document) => ({ ...(document.data() as ProcessCatalogItem), id: document.id }))
    .filter((process) => process.isActive !== false);
  const processes = storedProcesses.length > 0 ? storedProcesses : DEFAULT_PROCESS_CATALOG;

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

    const eventsByBlockId = new Map<string, BlockEventGroup>();
    for (const event of newEvents) {
      if (!isCountableActiveSample(event)) {
        continue;
      }
      const countableDuration = durationOutsideControlIntervals(event, controlIntervals);
      if (countableDuration <= 0) continue;
      const effectiveEvent = countableDuration === event.durationSeconds
        ? event
        : { ...event, durationSeconds: countableDuration };
      const dateKey = extractDateKey(effectiveEvent.capturedAtUtc);
      const classification = classifySample(effectiveEvent, clients, processes);
      const blockId = [authenticatedUid, dateKey, classification.clientId ?? 'unclassified', classification.processId ?? 'unclassified']
        .map(sanitizeDocKey)
        .join('_');
      const group = eventsByBlockId.get(blockId);
      if (group) {
        group.events.push(effectiveEvent);
      } else {
        eventsByBlockId.set(blockId, { dateKey, classification, events: [effectiveEvent] });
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
        group.classification,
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
