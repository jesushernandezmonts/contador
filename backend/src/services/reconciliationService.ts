import { randomUUID } from 'node:crypto';
import type { DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore';
import type {
  BlockEvidenceItem,
  DailyBlock,
} from '../../../contracts/time-tracker.types';
import { DomainError } from '../errors/DomainError';
import {
  type ContabilityTimeEntry,
  mapDailyBlockToContabilityTimeEntry,
} from '../mappers/timeEntryMapper';

export interface ConfirmBlocksInput {
  blockIds: string[];
}

export interface ConfirmBlocksResult {
  confirmedBlockIds: string[];
  createdTimeEntryIds: string[];
}

export interface ReassignBlockInput {
  blockId: string;
  clientId?: string | null;
  clientName?: string | null;
  processId?: string | null;
  processName?: string | null;
}

export interface MergeBlocksInput {
  blockIds: string[];
  targetClientId?: string | null;
  targetClientName?: string | null;
  targetProcessId?: string | null;
  targetProcessName?: string | null;
}

export interface SplitBlockInput {
  blockId: string;
  partASeconds: number;
  partBSeconds: number;
  partBClientId?: string | null;
  partBClientName?: string | null;
  partBProcessId?: string | null;
  partBProcessName?: string | null;
}

export interface AdjustBlockTimeInput {
  blockId: string;
  newTotalSeconds: number;
  adjustmentReason: string;
}

export interface DiscardBlockInput {
  blockId: string;
}

export interface CreateManualBlockInput {
  clientId: string;
  clientName: string;
  processId: string;
  processName: string;
  dateKey: string;
  durationSeconds: number;
  notes: string;
}

function assertPendingOwnedBlock(
  snap: DocumentSnapshot,
  blockId: string,
  uid: string,
): DailyBlock {
  if (!snap.exists) {
    throw new DomainError('not-found', `DailyBlock '${blockId}' was not found.`);
  }

  const block = snap.data() as DailyBlock;
  if (block.userId !== uid) {
    throw new DomainError(
      'permission-denied',
      `DailyBlock '${blockId}' does not belong to authenticated user.`,
    );
  }

  if (block.status !== 'pending') {
    throw new DomainError(
      'failed-precondition',
      `DailyBlock '${blockId}' is '${block.status}' and cannot be modified.`,
    );
  }

  return block;
}

function combineEvidenceItems(blocks: DailyBlock[]): BlockEvidenceItem[] {
  const combined = new Map<string, BlockEvidenceItem>();

  for (const block of blocks) {
    for (const item of block.evidenceItems ?? []) {
      const key = `${item.processName}|${item.windowTitle}|${item.filePath ?? ''}|${item.browserUrl ?? ''}`;
      const prev = combined.get(key);
      if (prev) {
        combined.set(key, {
          ...prev,
          durationSeconds: prev.durationSeconds + item.durationSeconds,
        });
      } else {
        combined.set(key, { ...item });
      }
    }
  }

  return [...combined.values()];
}

function assertAssignedValue(value: string | null | undefined, fieldLabel: string): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'Sin clasificar') {
    throw new DomainError('invalid-argument', `${fieldLabel} must be assigned.`);
  }
  return trimmed;
}

/**
 * Atomically confirms one or more DailyBlocks and writes corresponding `timeEntries`
 * documents in Contability_Project schema, rejecting double confirmation.
 */
export async function confirmBlocks(
  db: Firestore,
  uid: string,
  input: ConfirmBlocksInput,
): Promise<ConfirmBlocksResult> {
  const uniqueIds = [...new Set((input.blockIds ?? []).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new DomainError('invalid-argument', 'At least one blockId is required.');
  }

  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx: Transaction) => {
    const blockRefs = uniqueIds.map((id) => db.collection('dailyBlocks').doc(id));
    const entryRefs = uniqueIds.map((id) => db.collection('timeEntries').doc(id));

    const [blockSnaps, entrySnaps] = await Promise.all([
      tx.getAll(...blockRefs),
      tx.getAll(...entryRefs),
    ]);

    const updates: Array<{
      blockRef: FirebaseFirestore.DocumentReference;
      entryRef: FirebaseFirestore.DocumentReference;
      updatedBlock: DailyBlock;
      timeEntry: ContabilityTimeEntry;
    }> = [];

    for (let i = 0; i < uniqueIds.length; i += 1) {
      const blockId = uniqueIds[i];
      const block = assertPendingOwnedBlock(blockSnaps[i], blockId, uid);

      if (entrySnaps[i].exists) {
        throw new DomainError(
          'failed-precondition',
          `TimeEntry for DailyBlock '${blockId}' already exists.`,
        );
      }

      const timeEntry = mapDailyBlockToContabilityTimeEntry(block);
      const updatedBlock: DailyBlock = {
        ...block,
        status: 'confirmed',
        confirmedAtUtc: nowIso,
        confirmedByUserId: uid,
        updatedAtUtc: nowIso,
      };

      updates.push({
        blockRef: blockRefs[i],
        entryRef: entryRefs[i],
        updatedBlock,
        timeEntry,
      });
    }

    for (const item of updates) {
      tx.set(item.blockRef, item.updatedBlock);
      tx.set(item.entryRef, item.timeEntry);
    }

    return {
      confirmedBlockIds: uniqueIds,
      createdTimeEntryIds: uniqueIds,
    };
  });
}

/**
 * Reassigns client and/or process metadata on a pending DailyBlock.
 */
export async function reassignBlock(
  db: Firestore,
  uid: string,
  input: ReassignBlockInput,
): Promise<DailyBlock> {
  if (!input.blockId) {
    throw new DomainError('invalid-argument', 'blockId is required.');
  }
  if (input.clientId === undefined && input.processId === undefined) {
    throw new DomainError(
      'invalid-argument',
      'At least clientId or processId must be provided.',
    );
  }

  const nowIso = new Date().toISOString();
  const blockRef = db.collection('dailyBlocks').doc(input.blockId);

  return db.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(blockRef);
    const block = assertPendingOwnedBlock(snap, input.blockId, uid);

    const nextClientId =
      input.clientId !== undefined ? input.clientId : block.clientId;
    const nextClientName =
      input.clientId !== undefined
        ? (input.clientName ?? (nextClientId ? nextClientId : 'Sin clasificar'))
        : block.clientName;

    const nextProcessId =
      input.processId !== undefined ? input.processId : block.processId;
    const nextProcessName =
      input.processId !== undefined
        ? (input.processName ?? (nextProcessId ? nextProcessId : 'Sin clasificar'))
        : block.processName;

    const updated: DailyBlock = {
      ...block,
      clientId: nextClientId,
      clientName: nextClientName,
      processId: nextProcessId,
      processName: nextProcessName,
      classificationMethod: 'manual',
      classificationConfidence: 1,
      updatedAtUtc: nowIso,
    };

    tx.set(blockRef, updated);
    return updated;
  });
}

/**
 * Merges two or more pending DailyBlocks owned by the same user into a single block.
 */
export async function mergeBlocks(
  db: Firestore,
  uid: string,
  input: MergeBlocksInput,
): Promise<DailyBlock> {
  const uniqueIds = [...new Set((input.blockIds ?? []).filter(Boolean))];
  if (uniqueIds.length < 2) {
    throw new DomainError(
      'invalid-argument',
      'At least two distinct pending blockIds are required to merge.',
    );
  }

  const nowIso = new Date().toISOString();
  const mergedId = `blk_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

  return db.runTransaction(async (tx: Transaction) => {
    const refs = uniqueIds.map((id) => db.collection('dailyBlocks').doc(id));
    const snaps = await tx.getAll(...refs);
    const blocks = snaps.map((snap, idx) =>
      assertPendingOwnedBlock(snap, uniqueIds[idx], uid),
    );

    const totalSeconds = blocks.reduce((sum, b) => sum + b.totalSeconds, 0);
    const automaticSeconds = blocks.reduce((sum, b) => sum + b.automaticSeconds, 0);
    const manualAdjustmentSeconds = blocks.reduce(
      (sum, b) => sum + b.manualAdjustmentSeconds,
      0,
    );

    const toolsUsed = [...new Set(blocks.flatMap((b) => b.toolsUsed ?? []))];
    const sourceEventIds = [...new Set(blocks.flatMap((b) => b.sourceEventIds ?? []))];
    const evidenceItems = combineEvidenceItems(blocks);
    const notesList = blocks
      .map((b) => b.notes?.trim())
      .filter((note): note is string => Boolean(note));

    const firstActivityAtUtc = blocks.reduce(
      (min, b) => (b.firstActivityAtUtc < min ? b.firstActivityAtUtc : min),
      blocks[0].firstActivityAtUtc,
    );
    const lastActivityAtUtc = blocks.reduce(
      (max, b) => (b.lastActivityAtUtc > max ? b.lastActivityAtUtc : max),
      blocks[0].lastActivityAtUtc,
    );

    const primaryClientBlock = blocks.find((b) => b.clientId !== null) ?? blocks[0];
    const primaryProcessBlock = blocks.find((b) => b.processId !== null) ?? blocks[0];

    const hasManualOrAdjusted = blocks.some((b) => b.origin !== 'automatic');

    const mergedBlock: DailyBlock = {
      id: mergedId,
      userId: uid,
      dateKey: blocks[0].dateKey,
      clientId:
        input.targetClientId !== undefined
          ? input.targetClientId
          : primaryClientBlock.clientId,
      clientName:
        input.targetClientName !== undefined && input.targetClientName !== null
          ? input.targetClientName
          : primaryClientBlock.clientName,
      processId:
        input.targetProcessId !== undefined
          ? input.targetProcessId
          : primaryProcessBlock.processId,
      processName:
        input.targetProcessName !== undefined && input.targetProcessName !== null
          ? input.targetProcessName
          : primaryProcessBlock.processName,
      classificationMethod:
        input.targetClientId || input.targetProcessId
          ? 'manual'
          : primaryClientBlock.classificationMethod,
      classificationConfidence: 1,
      origin: hasManualOrAdjusted ? 'adjusted' : 'automatic',
      status: 'pending',
      totalSeconds,
      automaticSeconds,
      manualAdjustmentSeconds,
      adjustmentReason: null,
      notes: notesList.length > 0 ? notesList.join(' | ') : null,
      toolsUsed,
      evidenceItems,
      sourceEventIds,
      mergedFromBlockIds: uniqueIds,
      splitFromBlockId: null,
      firstActivityAtUtc,
      lastActivityAtUtc,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    };

    for (let i = 0; i < refs.length; i += 1) {
      tx.set(refs[i], {
        ...blocks[i],
        status: 'merged',
        updatedAtUtc: nowIso,
      } satisfies DailyBlock);
    }

    tx.set(db.collection('dailyBlocks').doc(mergedId), mergedBlock);
    return mergedBlock;
  });
}

/**
 * Splits a pending DailyBlock into two blocks whose durations sum exactly to the original.
 */
export async function splitBlock(
  db: Firestore,
  uid: string,
  input: SplitBlockInput,
): Promise<{ partA: DailyBlock; partB: DailyBlock }> {
  if (!input.blockId) {
    throw new DomainError('invalid-argument', 'blockId is required.');
  }
  if (
    !Number.isInteger(input.partASeconds) ||
    !Number.isInteger(input.partBSeconds) ||
    input.partASeconds <= 0 ||
    input.partBSeconds <= 0
  ) {
    throw new DomainError(
      'invalid-argument',
      'partASeconds and partBSeconds must be positive integers.',
    );
  }

  const nowIso = new Date().toISOString();
  const blockRef = db.collection('dailyBlocks').doc(input.blockId);
  const partAId = `${input.blockId}_a_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
  const partBId = `${input.blockId}_b_${randomUUID().replace(/-/g, '').slice(0, 6)}`;

  return db.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(blockRef);
    const original = assertPendingOwnedBlock(snap, input.blockId, uid);

    if (input.partASeconds + input.partBSeconds !== original.totalSeconds) {
      throw new DomainError(
        'invalid-argument',
        `Split durations (${input.partASeconds} + ${input.partBSeconds}) must equal original duration (${original.totalSeconds}).`,
      );
    }

    const partA: DailyBlock = {
      ...original,
      id: partAId,
      totalSeconds: input.partASeconds,
      automaticSeconds: input.partASeconds,
      manualAdjustmentSeconds: 0,
      splitFromBlockId: original.id,
      mergedFromBlockIds: [],
      status: 'pending',
      updatedAtUtc: nowIso,
    };

    const partB: DailyBlock = {
      ...original,
      id: partBId,
      clientId:
        input.partBClientId !== undefined ? input.partBClientId : original.clientId,
      clientName:
        input.partBClientName !== undefined && input.partBClientName !== null
          ? input.partBClientName
          : original.clientName,
      processId:
        input.partBProcessId !== undefined ? input.partBProcessId : original.processId,
      processName:
        input.partBProcessName !== undefined && input.partBProcessName !== null
          ? input.partBProcessName
          : original.processName,
      classificationMethod:
        input.partBClientId || input.partBProcessId
          ? 'manual'
          : original.classificationMethod,
      totalSeconds: input.partBSeconds,
      automaticSeconds: input.partBSeconds,
      manualAdjustmentSeconds: 0,
      splitFromBlockId: original.id,
      mergedFromBlockIds: [],
      status: 'pending',
      updatedAtUtc: nowIso,
    };

    tx.set(blockRef, {
      ...original,
      status: 'split',
      updatedAtUtc: nowIso,
    } satisfies DailyBlock);
    tx.set(db.collection('dailyBlocks').doc(partAId), partA);
    tx.set(db.collection('dailyBlocks').doc(partBId), partB);

    return { partA, partB };
  });
}

/**
 * Adjusts totalSeconds on a pending DailyBlock, requiring a non-empty adjustmentReason
 * and setting origin to 'adjusted'.
 */
export async function adjustBlockTime(
  db: Firestore,
  uid: string,
  input: AdjustBlockTimeInput,
): Promise<DailyBlock> {
  if (!input.blockId) {
    throw new DomainError('invalid-argument', 'blockId is required.');
  }
  if (!Number.isInteger(input.newTotalSeconds) || input.newTotalSeconds <= 0) {
    throw new DomainError(
      'invalid-argument',
      'newTotalSeconds must be a positive integer.',
    );
  }
  const reason = input.adjustmentReason?.trim();
  if (!reason) {
    throw new DomainError(
      'invalid-argument',
      'adjustmentReason is required when modifying block duration.',
    );
  }

  const nowIso = new Date().toISOString();
  const blockRef = db.collection('dailyBlocks').doc(input.blockId);

  return db.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(blockRef);
    const block = assertPendingOwnedBlock(snap, input.blockId, uid);

    const updated: DailyBlock = {
      ...block,
      totalSeconds: input.newTotalSeconds,
      manualAdjustmentSeconds: input.newTotalSeconds - block.automaticSeconds,
      adjustmentReason: reason,
      origin: 'adjusted',
      updatedAtUtc: nowIso,
    };

    tx.set(blockRef, updated);
    return updated;
  });
}

/**
 * Marks a pending DailyBlock as discarded without touching `timeEntries`.
 */
export async function discardBlock(
  db: Firestore,
  uid: string,
  input: DiscardBlockInput,
): Promise<DailyBlock> {
  if (!input.blockId) {
    throw new DomainError('invalid-argument', 'blockId is required.');
  }

  const nowIso = new Date().toISOString();
  const blockRef = db.collection('dailyBlocks').doc(input.blockId);

  return db.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(blockRef);
    const block = assertPendingOwnedBlock(snap, input.blockId, uid);

    const discarded: DailyBlock = {
      ...block,
      status: 'discarded',
      updatedAtUtc: nowIso,
    };

    tx.set(blockRef, discarded);
    return discarded;
  });
}

/**
 * Creates a manual DailyBlock (offline calls, meetings, government office visits).
 */
export async function createManualBlock(
  db: Firestore,
  uid: string,
  input: CreateManualBlockInput,
): Promise<DailyBlock> {
  const clientId = assertAssignedValue(input.clientId, 'clientId');
  const clientName = assertAssignedValue(input.clientName, 'clientName');
  const processId = assertAssignedValue(input.processId, 'processId');
  const processName = assertAssignedValue(input.processName, 'processName');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateKey ?? '')) {
    throw new DomainError('invalid-argument', 'dateKey must match YYYY-MM-DD.');
  }
  if (!Number.isInteger(input.durationSeconds) || input.durationSeconds <= 0) {
    throw new DomainError(
      'invalid-argument',
      'durationSeconds must be a positive integer.',
    );
  }
  const notes = input.notes?.trim();
  if (!notes) {
    throw new DomainError('invalid-argument', 'notes are required for manual blocks.');
  }

  const nowIso = new Date().toISOString();
  const blockId = `blk_manual_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const block: DailyBlock = {
    id: blockId,
    userId: uid,
    dateKey: input.dateKey,
    clientId,
    clientName,
    processId,
    processName,
    classificationMethod: 'manual',
    classificationConfidence: 1,
    origin: 'manual',
    status: 'pending',
    totalSeconds: input.durationSeconds,
    automaticSeconds: 0,
    manualAdjustmentSeconds: input.durationSeconds,
    adjustmentReason: null,
    notes,
    toolsUsed: ['manual'],
    evidenceItems: [],
    sourceEventIds: [],
    mergedFromBlockIds: [],
    splitFromBlockId: null,
    firstActivityAtUtc: nowIso,
    lastActivityAtUtc: nowIso,
    confirmedAtUtc: null,
    confirmedByUserId: null,
    updatedAtUtc: nowIso,
  };

  await db.runTransaction(async (tx: Transaction) => {
    tx.set(db.collection('dailyBlocks').doc(blockId), block);
  });

  return block;
}
