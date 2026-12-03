import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type {
  ActivityEvent,
  BlockEvidenceItem,
  Client,
  ClientRule,
  DailyBlock,
  EventBatchIngestRequest,
  EventBatchIngestResponse,
  ProcessCatalogItem,
} from '../../../contracts/time-tracker.types';
import { ClassificationEngine } from '../../../engine/classification.engine';
import { DEFAULT_PROCESS_CATALOG } from '../config/defaultProcessCatalog';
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

function isCountableActiveSample(event: ActivityEvent): boolean {
  return (
    event.eventType === 'activity_sample' &&
    event.rdpSessionState === 'active' &&
    !event.isIdle &&
    Number.isFinite(event.durationSeconds) &&
    event.durationSeconds > 0
  );
}

function mergeEvidenceItems(
  existing: BlockEvidenceItem[],
  incoming: BlockEvidenceItem[],
): BlockEvidenceItem[] {
  const merged = [...existing];
  for (const item of incoming) {
    const idx = merged.findIndex(
      (prev) =>
        prev.processName === item.processName &&
        prev.windowTitle === item.windowTitle &&
        prev.filePath === item.filePath &&
        prev.browserUrl === item.browserUrl,
    );
    if (idx === -1) {
      merged.push({ ...item });
    } else {
      merged[idx] = {
        ...merged[idx],
        durationSeconds: merged[idx].durationSeconds + item.durationSeconds,
      };
    }
  }
  return merged;
}

function mergeDailyBlock(
  existing: DailyBlock | undefined,
  incoming: DailyBlock,
  blockId: string,
  nowIso: string,
): DailyBlock {
  if (!existing) {
    return {
      ...incoming,
      id: blockId,
      updatedAtUtc: nowIso,
    };
  }

  const existingIds = new Set(existing.sourceEventIds);
  const hasOverlap = incoming.sourceEventIds.some((id) => existingIds.has(id));
  const mergedSourceIds = [...new Set([...existing.sourceEventIds, ...incoming.sourceEventIds])];
  const mergedTools = [...new Set([...existing.toolsUsed, ...incoming.toolsUsed])];

  return {
    ...existing,
    automaticSeconds: hasOverlap
      ? existing.automaticSeconds
      : existing.automaticSeconds + incoming.automaticSeconds,
    totalSeconds: hasOverlap
      ? existing.totalSeconds
      : existing.totalSeconds + incoming.totalSeconds,
    toolsUsed: mergedTools,
    evidenceItems: hasOverlap
      ? existing.evidenceItems
      : mergeEvidenceItems(existing.evidenceItems, incoming.evidenceItems),
    sourceEventIds: mergedSourceIds,
    firstActivityAtUtc:
      incoming.firstActivityAtUtc < existing.firstActivityAtUtc
        ? incoming.firstActivityAtUtc
        : existing.firstActivityAtUtc,
    lastActivityAtUtc:
      incoming.lastActivityAtUtc > existing.lastActivityAtUtc
        ? incoming.lastActivityAtUtc
        : existing.lastActivityAtUtc,
    updatedAtUtc: nowIso,
  };
}

async function loadEngineCatalogs(db: Firestore): Promise<{
  clientRules: ClientRule[];
  processCatalog: ProcessCatalogItem[];
}> {
  const [clientsSnap, processSnap] = await Promise.all([
    db.collection('clients').get(),
    db.collection('processCatalog').get(),
  ]);

  const clientRules: ClientRule[] = clientsSnap.docs
    .map((doc) => {
      const c = doc.data() as Partial<Client>;
      return {
        id: doc.id,
        clientId: doc.id,
        clientName: c.name ?? doc.id,
        rfc: c.rfc ?? null,
        folderPaths: Array.isArray(c.folderPaths) ? c.folderPaths : [],
        aspelCompanyCodes: Array.isArray(c.aspelCompanyCodes) ? c.aspelCompanyCodes : [],
        portalIdentifiers: Array.isArray(c.portalIdentifiers) ? c.portalIdentifiers : [],
        aliases: Array.isArray(c.aliases) ? c.aliases : [],
        learnedPatterns: [],
        priority: 100,
        isActive: c.isActive !== false,
        updatedAtUtc: c.updatedAtUtc ?? new Date().toISOString(),
      };
    })
    .filter((r) => r.isActive);

  const firestoreProcesses = processSnap.docs
    .map((doc) => ({ ...(doc.data() as ProcessCatalogItem), id: doc.id }))
    .filter((p) => p.isActive !== false);

  return {
    clientRules,
    processCatalog:
      firestoreProcesses.length > 0 ? firestoreProcesses : DEFAULT_PROCESS_CATALOG,
  };
}

/**
 * Ingests an activity batch idempotently using `ingestBatches/{uid}_{batchId}`
 * inside a Firestore transaction and classifies active samples via ClassificationEngine.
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
  const catalogs = await loadEngineCatalogs(db);
  const engine = new ClassificationEngine(catalogs);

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

    const countableEvents = newEvents.filter(isCountableActiveSample);
    const classifiedBlocks =
      countableEvents.length > 0 ? engine.execute(countableEvents) : [];

    const blockTargets = classifiedBlocks.map((block) => ({
      blockId: `${authenticatedUid}_${block.dateKey}_${block.clientId ?? 'unclassified'}_${block.processId ?? 'unclassified'}`,
      block,
    }));

    const blockRefs = blockTargets.map(({ blockId }) =>
      db.collection('dailyBlocks').doc(blockId),
    );
    const existingBlockSnaps = blockRefs.length > 0 ? await tx.getAll(...blockRefs) : [];

    for (const event of newEvents) {
      const eventRef = db.collection('activityEvents').doc(sanitizeDocKey(event.eventId));
      tx.set(eventRef, event);
    }

    const updatedBlockIds: string[] = [];
    for (let i = 0; i < blockTargets.length; i += 1) {
      const { blockId, block } = blockTargets[i];
      const snap = existingBlockSnaps[i];
      const existingBlock = snap.exists ? (snap.data() as DailyBlock) : undefined;
      if (existingBlock && existingBlock.status !== 'pending') {
        continue;
      }

      const merged = mergeDailyBlock(existingBlock, block, blockId, nowIso);
      tx.set(blockRefs[i], merged);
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
