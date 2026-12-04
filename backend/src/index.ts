import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import type { EventBatchIngestRequest } from '../../contracts/time-tracker.types';
import type { DailyBlock } from '../../contracts/time-tracker.types';
import { adminAuth, adminDb } from './config/firebase';
import { DomainError, type DomainErrorCode } from './errors/DomainError';
import { getAgentConfig } from './services/agentConfigService';
import { ingestActivityBatch } from './services/ingestService';
import {
  finishClientMeeting,
  getActiveClientMeeting,
  startClientMeeting,
  type StartMeetingInput,
} from './services/meetingService';
import { findWhatsAppUid, getRemoteAgentControl, processWhatsAppMessage } from './services/whatsappService';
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

export const getAgentControlFn = withAuthenticatedCall((uid) => getRemoteAgentControl(adminDb, uid));

export const startClientMeetingFn = withAuthenticatedCall((uid, data: StartMeetingInput) =>
  startClientMeeting(adminDb, uid, { ...data, source: 'web' }),
);

export const getActiveClientMeetingFn = withAuthenticatedCall((uid) => getActiveClientMeeting(adminDb, uid));

export const finishClientMeetingFn = withAuthenticatedCall((uid, data: { sessionId: string }) =>
  finishClientMeeting(adminDb, uid, data?.sessionId ?? '', 'web'),
);

const whatsappVerifyToken = defineSecret('WHATSAPP_VERIFY_TOKEN');
const whatsappAppSecret = defineSecret('WHATSAPP_APP_SECRET');
const whatsappAccessToken = defineSecret('WHATSAPP_ACCESS_TOKEN');
const whatsappPhoneNumberId = defineSecret('WHATSAPP_PHONE_NUMBER_ID');

interface MetaWhatsAppMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  text?: { body?: string };
  type?: string;
}

function readWhatsAppMessages(payload: unknown): MetaWhatsAppMessage[] {
  if (!payload || typeof payload !== 'object') return [];
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: MetaWhatsAppMessage[] } }> }> }).entry;
  return (entries ?? []).flatMap((entry) => (entry.changes ?? []).flatMap((change) => change.value?.messages ?? []));
}

async function sendWhatsAppText(to: string, body: string): Promise<void> {
  const version = process.env.WHATSAPP_GRAPH_API_VERSION ?? 'v27.0';
  const response = await fetch(`https://graph.facebook.com/${version}/${whatsappPhoneNumberId.value()}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${whatsappAccessToken.value()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body } }),
  });
  if (!response.ok) throw new Error(`WhatsApp Cloud API returned HTTP ${response.status}.`);
}

/** Official Meta WhatsApp Cloud API webhook. Phone numbers are linked by SHA-256 document id. */
export const whatsappWebhook = onRequest(
  { secrets: [whatsappVerifyToken, whatsappAppSecret, whatsappAccessToken, whatsappPhoneNumberId] },
  async (req, res) => {
    if (req.method === 'GET') {
      const mode = req.query['hub.mode'];
      const token = req.query['hub.verify_token'];
      const challenge = req.query['hub.challenge'];
      if (mode === 'subscribe' && token === whatsappVerifyToken.value() && typeof challenge === 'string') {
        res.status(200).send(challenge);
      } else {
        res.sendStatus(403);
      }
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).send('Method not allowed');
      return;
    }

    const signature = req.header('x-hub-signature-256') ?? '';
    const rawBody = req.rawBody;
    const expected = `sha256=${createHmac('sha256', whatsappAppSecret.value()).update(rawBody).digest('hex')}`;
    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (signatureBuffer.length !== expectedBuffer.length || !timingSafeEqual(signatureBuffer, expectedBuffer)) {
      res.sendStatus(401);
      return;
    }

    try {
      for (const message of readWhatsAppMessages(req.body)) {
        if (!message.id || !message.from || message.type !== 'text' || !message.text?.body) continue;
        const uid = await findWhatsAppUid(adminDb, message.from);
        if (!uid) continue;
        const reply = await processWhatsAppMessage(adminDb, uid, {
          id: message.id,
          from: message.from,
          timestamp: message.timestamp,
          text: message.text.body,
        });
        await sendWhatsAppText(message.from, reply);
      }
      res.sendStatus(200);
    } catch (error) {
      console.error('WhatsApp webhook processing failed.', error);
      res.sendStatus(500);
    }
  },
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
  getAgentControlFn as getAgentControl,
  startClientMeetingFn as startClientMeeting,
  getActiveClientMeetingFn as getActiveClientMeeting,
  finishClientMeetingFn as finishClientMeeting,
  getDailyBlocksFn as getDailyBlocks,
  ingestActivityBatchFn as ingestActivityBatch,
  mergeBlocksFn as mergeBlocks,
  reassignBlockFn as reassignBlock,
  splitBlockFn as splitBlock,
};
