import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import type { EventBatchIngestRequest } from '../../contracts/time-tracker.types';
import { adminDb } from './config/firebase';
import { DomainError } from './errors/DomainError';
import { getAgentConfig } from './services/agentConfigService';
import { ingestActivityBatch } from './services/ingestService';
import {
  adjustBlockTime,
  type AdjustBlockTimeInput,
  confirmBlocks,
  type ConfirmBlocksInput,
  createManualBlock,
  type CreateManualBlockInput,
  discardBlock,
  type DiscardBlockInput,
  mergeBlocks,
  type MergeBlocksInput,
  reassignBlock,
  type ReassignBlockInput,
  splitBlock,
  type SplitBlockInput,
} from './services/reconciliationService';

function requireAuthUid(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Authenticated Firebase user is required.');
  }
  return uid;
}

function withAuthenticatedCall<TInput, TOutput>(
  handler: (uid: string, data: TInput) => Promise<TOutput>,
) {
  return onCall<TInput>(async (request) => {
    const uid = requireAuthUid(request);
    try {
      return await handler(uid, request.data);
    } catch (error) {
      if (error instanceof DomainError) {
        throw new HttpsError(error.code, error.message);
      }
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError('internal', 'Unexpected backend error.');
    }
  });
}

export const ingestActivityBatchFn = withAuthenticatedCall(
  (uid, data: EventBatchIngestRequest) => ingestActivityBatch(adminDb, uid, data),
);

export const getAgentConfigFn = withAuthenticatedCall((_uid, _data: Record<string, never>) =>
  getAgentConfig(adminDb),
);

export const confirmBlocksFn = withAuthenticatedCall((uid, data: ConfirmBlocksInput) =>
  confirmBlocks(adminDb, uid, data),
);

export const reassignBlockFn = withAuthenticatedCall((uid, data: ReassignBlockInput) =>
  reassignBlock(adminDb, uid, data),
);

export const mergeBlocksFn = withAuthenticatedCall((uid, data: MergeBlocksInput) =>
  mergeBlocks(adminDb, uid, data),
);

export const splitBlockFn = withAuthenticatedCall((uid, data: SplitBlockInput) =>
  splitBlock(adminDb, uid, data),
);

export const adjustBlockTimeFn = withAuthenticatedCall((uid, data: AdjustBlockTimeInput) =>
  adjustBlockTime(adminDb, uid, data),
);

export const discardBlockFn = withAuthenticatedCall((uid, data: DiscardBlockInput) =>
  discardBlock(adminDb, uid, data),
);

export const createManualBlockFn = withAuthenticatedCall(
  (uid, data: CreateManualBlockInput) => createManualBlock(adminDb, uid, data),
);

// Export clean names matching specification endpoints as well.
export {
  adjustBlockTimeFn as adjustBlockTime,
  confirmBlocksFn as confirmBlocks,
  createManualBlockFn as createManualBlock,
  discardBlockFn as discardBlock,
  getAgentConfigFn as getAgentConfig,
  ingestActivityBatchFn as ingestActivityBatch,
  mergeBlocksFn as mergeBlocks,
  reassignBlockFn as reassignBlock,
  splitBlockFn as splitBlock,
};
