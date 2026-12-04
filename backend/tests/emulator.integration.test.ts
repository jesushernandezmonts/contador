import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ActivityEvent,
  DailyBlock,
  EventBatchIngestRequest,
} from '../../contracts/time-tracker.types';
import { PROCESS_IDS } from '../../contracts/time-tracker.types';

const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'demo-timetracker';
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const FUNCTIONS_EMULATOR_URL = `http://127.0.0.1:5001/${PROJECT_ID}/us-central1`;

process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR_HOST;
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const adminApp = getApps().length > 0 ? getApp() : initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(adminApp);

interface EmulatorAuthSession {
  uid: string;
  idToken: string;
}

async function createEmulatorUser(email: string): Promise<EmulatorAuthSession> {
  const response = await fetch(
    `http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'EmulatorTestPassword123!',
        returnSecureToken: true,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Failed to create emulator user: ${await response.text()}`);
  }
  const data = (await response.json()) as { localId: string; idToken: string };
  return { uid: data.localId, idToken: data.idToken };
}

async function clearFirestoreEmulator(): Promise<void> {
  const response = await fetch(
    `http://${FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    throw new Error(`Failed to clear Firestore emulator: ${response.status}`);
  }
}

async function callFunction<TInput, TOutput>(
  functionName: string,
  idToken: string | null,
  data: TInput,
): Promise<{ ok: boolean; status: number; result?: TOutput; error?: { status: string; message: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetch(`${FUNCTIONS_EMULATOR_URL}/${functionName}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });

  const body = (await response.json()) as {
    result?: TOutput;
    error?: { status: string; message: string };
  };

  return {
    ok: response.ok,
    status: response.status,
    result: body.result,
    error: body.error,
  };
}

function makeDailyBlock(overrides: Partial<DailyBlock> & { id: string; userId: string }): DailyBlock {
  return {
    dateKey: '2026-12-03',
    clientId: 'client-mock-1',
    clientName: 'Cliente Mock SA de CV',
    processId: PROCESS_IDS.NOMINAS,
    processName: 'Nóminas',
    classificationMethod: 'folder_path',
    classificationConfidence: 1,
    origin: 'automatic',
    status: 'pending',
    totalSeconds: 1800,
    automaticSeconds: 1800,
    manualAdjustmentSeconds: 0,
    adjustmentReason: null,
    notes: null,
    toolsUsed: ['NOI.exe', 'EXCEL.EXE'],
    evidenceItems: [
      {
        processName: 'NOI.exe',
        windowTitle: 'Empresa 01 - Cliente Mock',
        filePath: null,
        browserUrl: null,
        durationSeconds: 1800,
      },
    ],
    sourceEventIds: ['evt-seed-1'],
    mergedFromBlockIds: [],
    splitFromBlockId: null,
    firstActivityAtUtc: '2026-12-03T15:00:00.000Z',
    lastActivityAtUtc: '2026-12-03T15:30:00.000Z',
    confirmedAtUtc: null,
    confirmedByUserId: null,
    updatedAtUtc: '2026-12-03T15:30:00.000Z',
    ...overrides,
  };
}

describe('Firebase Emulators integration — Time Tracker Backend', () => {
  let userSession: EmulatorAuthSession;

  beforeAll(async () => {
    userSession = await createEmulatorUser(`accountant_${Date.now()}@mock.local`);
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
  });

  afterAll(async () => {
    await clearFirestoreEmulator();
  });

  it('Test 1: ingestActivityBatch with the same batchId twice does not duplicate records', async () => {
    await db.collection('clients').doc('client-path-demo').set({
      name: 'Cliente Demo por Ruta',
      isActive: true,
      folderPaths: ['Z:\\Clientes\\Mock'],
      aliases: [],
      aspelCompanyCodes: [],
      portalIdentifiers: [],
    });

    const events: ActivityEvent[] = [
      {
        eventId: 'evt-rdp-1',
        userId: userSession.uid,
        rdpSessionId: 'rdp-sess-12',
        machineName: 'WIN-SRV-CONTAB',
        rdpSessionState: 'active',
        eventType: 'activity_sample',
        capturedAtUtc: '2026-12-03T16:00:00.000Z',
        durationSeconds: 120,
        processName: 'EXCEL.EXE',
        windowTitle: 'Balanza_Papel_Trabajo_Mock.xlsx - Excel',
        filePath: 'Z:\\Clientes\\Mock\\Papel_Trabajo_Mock.xlsx',
        browserUrl: null,
        browserTabTitle: null,
        idleSeconds: 0,
        isIdle: false,
      },
      {
        eventId: 'evt-rdp-2',
        userId: userSession.uid,
        rdpSessionId: 'rdp-sess-12',
        machineName: 'WIN-SRV-CONTAB',
        rdpSessionState: 'active',
        eventType: 'activity_sample',
        capturedAtUtc: '2026-12-03T16:02:00.000Z',
        durationSeconds: 180,
        processName: 'NOI.exe',
        windowTitle: 'Empresa 01 - Mock',
        filePath: null,
        browserUrl: null,
        browserTabTitle: null,
        idleSeconds: 0,
        isIdle: false,
      },
    ];

    const payload: EventBatchIngestRequest = {
      batchId: 'batch-retry-001',
      userId: userSession.uid,
      machineName: 'WIN-SRV-CONTAB',
      rdpSessionId: 'rdp-sess-12',
      events,
    };

    const firstRes = await callFunction<EventBatchIngestRequest, { acceptedEventIds: string[]; updatedBlockIds: string[] }>(
      'ingestActivityBatch',
      userSession.idToken,
      payload,
    );
    expect(firstRes.ok).toBe(true);
    expect(firstRes.result?.acceptedEventIds).toEqual(['evt-rdp-1', 'evt-rdp-2']);

    const secondRes = await callFunction<EventBatchIngestRequest, { acceptedEventIds: string[]; updatedBlockIds: string[] }>(
      'ingestActivityBatch',
      userSession.idToken,
      payload,
    );
    expect(secondRes.ok).toBe(true);
    expect(secondRes.result?.acceptedEventIds).toEqual(['evt-rdp-1', 'evt-rdp-2']);

    const storedEvents = await db.collection('activityEvents').get();
    expect(storedEvents.size).toBe(2);

    const storedBlocks = await db.collection('dailyBlocks').get();
    expect(storedBlocks.size).toBe(2);
    const totalDuration = storedBlocks.docs.reduce(
      (sum, doc) => sum + (doc.data() as DailyBlock).totalSeconds,
      0,
    );
    expect(totalDuration).toBe(300);
    const nominasBlock = storedBlocks.docs
      .map((doc) => doc.data() as DailyBlock)
      .find((b) => b.processId === PROCESS_IDS.NOMINAS);
    expect(nominasBlock?.totalSeconds).toBe(180);
    const blocks = storedBlocks.docs.map((document) => document.data() as DailyBlock);
    expect(blocks.reduce((sum, block) => sum + block.totalSeconds, 0)).toBe(300);
    const pathClassifiedBlock = blocks.find((block) => block.classificationMethod === 'folder_path');
    expect(pathClassifiedBlock?.clientId).toBe('client-path-demo');
    expect(pathClassifiedBlock?.processId).toBe('contabilidad');
    expect(pathClassifiedBlock?.evidenceItems[0].filePath).toBe(
      'Z:\\Clientes\\Mock\\Papel_Trabajo_Mock.xlsx',
    );
  });

  it('Test 2: mergeBlocks sums exact durations and combines toolsUsed', async () => {
    const block1 = makeDailyBlock({
      id: 'blk-merge-1',
      userId: userSession.uid,
      totalSeconds: 1200,
      automaticSeconds: 1200,
      toolsUsed: ['EXCEL.EXE'],
      sourceEventIds: ['e1'],
    });
    const block2 = makeDailyBlock({
      id: 'blk-merge-2',
      userId: userSession.uid,
      totalSeconds: 900,
      automaticSeconds: 900,
      toolsUsed: ['NOI.exe', 'chrome.exe'],
      sourceEventIds: ['e2', 'e3'],
      firstActivityAtUtc: '2026-12-03T16:00:00.000Z',
      lastActivityAtUtc: '2026-12-03T16:15:00.000Z',
    });

    await Promise.all([
      db.collection('dailyBlocks').doc(block1.id).set(block1),
      db.collection('dailyBlocks').doc(block2.id).set(block2),
    ]);

    const res = await callFunction<{ blockIds: string[] }, DailyBlock>(
      'mergeBlocks',
      userSession.idToken,
      { blockIds: [block1.id, block2.id] },
    );

    expect(res.ok).toBe(true);
    expect(res.result?.totalSeconds).toBe(2100);
    expect(res.result?.toolsUsed).toEqual(['EXCEL.EXE', 'NOI.exe', 'chrome.exe']);
    expect(res.result?.mergedFromBlockIds).toEqual([block1.id, block2.id]);

    const orig1 = (await db.collection('dailyBlocks').doc(block1.id).get()).data() as DailyBlock;
    const orig2 = (await db.collection('dailyBlocks').doc(block2.id).get()).data() as DailyBlock;
    expect(orig1.status).toBe('merged');
    expect(orig2.status).toBe('merged');
  });

  it('Test 3: splitBlock fails when partA + partB does not equal original duration', async () => {
    const original = makeDailyBlock({
      id: 'blk-split-1',
      userId: userSession.uid,
      totalSeconds: 3600,
      automaticSeconds: 3600,
    });
    await db.collection('dailyBlocks').doc(original.id).set(original);

    const badSplit = await callFunction(
      'splitBlock',
      userSession.idToken,
      {
        blockId: original.id,
        partASeconds: 1800,
        partBSeconds: 1200,
      },
    );

    expect(badSplit.ok).toBe(false);
    expect(badSplit.error?.status).toBe('INVALID_ARGUMENT');

    const stored = (await db.collection('dailyBlocks').doc(original.id).get()).data() as DailyBlock;
    expect(stored.status).toBe('pending');
    expect(stored.totalSeconds).toBe(3600);
  });

  it('Test 4: confirmBlocks creates Contability_Project TimeEntry and rejects double confirmation', async () => {
    const block = makeDailyBlock({
      id: 'blk-confirm-1',
      userId: userSession.uid,
      clientId: 'cli-abc',
      clientName: 'Cliente Mock ABC',
      processId: PROCESS_IDS.CONTABILIDAD,
      processName: 'Contabilidad',
      totalSeconds: 2700,
      automaticSeconds: 2700,
      notes: 'Pólizas noviembre',
    });
    await db.collection('dailyBlocks').doc(block.id).set(block);

    const firstConfirm = await callFunction<{ blockIds: string[] }, { confirmedBlockIds: string[]; createdTimeEntryIds: string[] }>(
      'confirmBlocks',
      userSession.idToken,
      { blockIds: [block.id] },
    );
    expect(firstConfirm.ok).toBe(true);
    expect(firstConfirm.result?.createdTimeEntryIds).toEqual([block.id]);

    const timeEntrySnap = await db.collection('timeEntries').doc(block.id).get();
    expect(timeEntrySnap.exists).toBe(true);
    expect(timeEntrySnap.data()).toEqual({
      userId: userSession.uid,
      clientId: 'cli-abc',
      projectId: PROCESS_IDS.CONTABILIDAD,
      taskId: block.id,
      startTime: block.firstActivityAtUtc,
      endTime: block.lastActivityAtUtc,
      duration: 2700,
      description: 'Contabilidad — Pólizas noviembre',
      type: 'LEA_MEMORY',
      status: 'STOPPED',
    });

    const secondConfirm = await callFunction(
      'confirmBlocks',
      userSession.idToken,
      { blockIds: [block.id] },
    );
    expect(secondConfirm.ok).toBe(false);
    expect(secondConfirm.error?.status).toBe('FAILED_PRECONDITION');
  });

  it('Test 5: adjustBlockTime fails without reason and discardBlock never writes to timeEntries', async () => {
    const block = makeDailyBlock({
      id: 'blk-adj-disc-1',
      userId: userSession.uid,
      totalSeconds: 1500,
      automaticSeconds: 1500,
    });
    await db.collection('dailyBlocks').doc(block.id).set(block);

    const adjustMissingReason = await callFunction(
      'adjustBlockTime',
      userSession.idToken,
      {
        blockId: block.id,
        newTotalSeconds: 2400,
        adjustmentReason: '   ',
      },
    );
    expect(adjustMissingReason.ok).toBe(false);
    expect(adjustMissingReason.error?.status).toBe('INVALID_ARGUMENT');

    const adjustValid = await callFunction<unknown, DailyBlock>(
      'adjustBlockTime',
      userSession.idToken,
      {
        blockId: block.id,
        newTotalSeconds: 2400,
        adjustmentReason: 'Llamada telefónica de aclaración con el cliente',
      },
    );
    expect(adjustValid.ok).toBe(true);
    expect(adjustValid.result?.origin).toBe('adjusted');
    expect(adjustValid.result?.totalSeconds).toBe(2400);

    const discardRes = await callFunction<unknown, DailyBlock>(
      'discardBlock',
      userSession.idToken,
      { blockId: block.id },
    );
    expect(discardRes.ok).toBe(true);
    expect(discardRes.result?.status).toBe('discarded');

    const timeEntries = await db.collection('timeEntries').get();
    expect(timeEntries.empty).toBe(true);
  });

  it('Bonus integration: getAgentConfig returns 5 processes, clients, and clamped idleThresholdMinutes', async () => {
    await db.collection('trackerSettings').doc('default').set({
      idleThresholdSeconds: 420,
    });
    await db.collection('clients').doc('cli-mock-1').set({
      name: 'Despacho Mock SA',
      rfc: 'DMO010101AAA',
      isActive: true,
      folderPaths: ['Z:\\Clientes\\Mock'],
      aspelCompanyCodes: ['Empresa 01'],
      portalIdentifiers: ['DMO010101AAA'],
      aliases: ['Mock', 'DMO'],
    });

    const configRes = await callFunction<Record<string, never>, {
      version: string;
      idleThresholdMinutes: number;
      processCatalog: Array<{ name: string }>;
      clients: Array<{ id: string; folderPaths: string[]; aliases: string[] }>;
    }>('getAgentConfig', userSession.idToken, {});

    expect(configRes.ok).toBe(true);
    expect(configRes.result?.idleThresholdMinutes).toBe(7);
    expect(configRes.result?.processCatalog).toHaveLength(14);
    expect(configRes.result?.processCatalog.map((p) => p.name)).toContain(
      'CONSTANCIA DE SITUACION FISCAL Y 32-D (IMSS-SAT-INFO)',
    );
    expect(configRes.result?.processCatalog.map((p) => p.name)).toContain(
      'ATENCION A CLIENTE - REUNION',
    );
    expect(configRes.result?.clients).toHaveLength(1);
    expect(configRes.result?.clients[0].folderPaths).toEqual(['Z:\\Clientes\\Mock']);
  });

  it('Integration (Angy C# Agent): direct HTTP POST to ingestActivityEvents without batchId or {data} wrapper succeeds', async () => {
    const agentPayload: EventBatchIngestRequest = {
      userId: userSession.uid,
      machineName: 'WIN-RDP-SRV01',
      rdpSessionId: 'WIN-RDP-SRV01:4',
      events: [
        {
          eventId: 'c3f1a2b4c5d6e7f80910111213141516',
          userId: userSession.uid,
          rdpSessionId: 'WIN-RDP-SRV01:4',
          machineName: 'WIN-RDP-SRV01',
          rdpSessionState: 'active',
          eventType: 'activity_sample',
          capturedAtUtc: '2026-12-03T18:30:00.000Z',
          durationSeconds: 60,
          processName: 'NOI.exe',
          windowTitle: 'Empresa 01 - Comercializadora Alfa Demo',
          filePath: null,
          browserUrl: null,
          browserTabTitle: null,
          idleSeconds: 0,
          isIdle: false,
        },
      ],
    };

    const httpRes = await fetch(`${FUNCTIONS_EMULATOR_URL}/ingestActivityEvents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userSession.idToken}`,
      },
      body: JSON.stringify(agentPayload),
    });

    expect(httpRes.status).toBe(200);
    const body = (await httpRes.json()) as {
      acceptedEventIds: string[];
      rejectedEventIds: string[];
      updatedBlockIds: string[];
    };
    expect(body.acceptedEventIds).toEqual(['c3f1a2b4c5d6e7f80910111213141516']);
    expect(body.rejectedEventIds).toEqual([]);
    expect(body.updatedBlockIds).toHaveLength(1);

    const eventsSnap = await db.collection('activityEvents').get();
    expect(eventsSnap.size).toBe(1);

    const inboxRes = await callFunction<{ dateKey: string }, DailyBlock[]>(
      'getDailyBlocks',
      userSession.idToken,
      { dateKey: '2026-12-03' },
    );
    expect(inboxRes.ok).toBe(true);
    expect(inboxRes.result).toHaveLength(1);
    expect(inboxRes.result?.[0].evidenceItems[0].windowTitle).toBe(
      'Empresa 01 - Comercializadora Alfa Demo',
    );
  });
});
