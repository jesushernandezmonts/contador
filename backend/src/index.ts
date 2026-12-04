import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https';
import type { EventBatchIngestRequest } from '../../contracts/time-tracker.types';
import type { DailyBlock } from '../../contracts/time-tracker.types';
import { adminAuth, adminDb } from './config/firebase';
import { DomainError, type DomainErrorCode } from './errors/DomainError';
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

export const getDailyBlocksFn = withAuthenticatedCall(
  async (uid, data: { dateKey?: string }) => {
    const dateKey = data?.dateKey;
    if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new DomainError('invalid-argument', 'dateKey must use YYYY-MM-DD format.');
    }
    const snapshot = await adminDb.collection('dailyBlocks').where('userId', '==', uid).get();
    return snapshot.docs
      .map((document) => document.data() as DailyBlock)
      .filter((block) => !dateKey || block.dateKey === dateKey);
  },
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

const DOMAIN_ERROR_HTTP_STATUS: Record<DomainErrorCode, number> = {
  'invalid-argument': 400,
  unauthenticated: 401,
  'permission-denied': 403,
  'not-found': 404,
  'failed-precondition': 412,
};

/**
 * Direct HTTP endpoint compatible with the C# RDP Agent (`ProTime.LocalAgent`)
 * which sends EventBatchIngestRequest directly with `Authorization: Bearer <idToken>`.
 */
export const ingestActivityEvents = onRequest(async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing Bearer token.' });
    return;
  }

  let uid: string;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    uid = decoded.uid;
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
    return;
  }

  try {
    const result = await ingestActivityBatch(
      adminDb,
      uid,
      req.body as EventBatchIngestRequest,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof DomainError) {
      res.status(DOMAIN_ERROR_HTTP_STATUS[error.code] ?? 400).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Unexpected backend error.' });
  }
});

// Export clean names matching specification endpoints as well.
export {
  adjustBlockTimeFn as adjustBlockTime,
  confirmBlocksFn as confirmBlocks,
  createManualBlockFn as createManualBlock,
  discardBlockFn as discardBlock,
  getAgentConfigFn as getAgentConfig,
  getDailyBlocksFn as getDailyBlocks,
  ingestActivityBatchFn as ingestActivityBatch,
  mergeBlocksFn as mergeBlocks,
  reassignBlockFn as reassignBlock,
  splitBlockFn as splitBlock,
};
