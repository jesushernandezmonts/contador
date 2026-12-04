import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  type AppUser,
  type Client,
  type DailyBlock,
  PROCESS_IDS,
  type TrackerSettings,
} from '../../contracts/time-tracker.types';
import { DEFAULT_PROCESS_CATALOG } from '../src/config/defaultProcessCatalog';

const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'demo-timetracker';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = PROJECT_ID;

function assertLocalEmulatorTarget(envName: string, hostValue: string): void {
  if (!hostValue.startsWith('127.0.0.1:') && !hostValue.startsWith('localhost:')) {
    throw new Error(
      `Refusing to run seed against non-local ${envName}='${hostValue}'.`,
    );
  }
}

assertLocalEmulatorTarget('FIREBASE_AUTH_EMULATOR_HOST', process.env.FIREBASE_AUTH_EMULATOR_HOST);
assertLocalEmulatorTarget('FIRESTORE_EMULATOR_HOST', process.env.FIRESTORE_EMULATOR_HOST);

const app = getApps().length > 0 ? getApp() : initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);

interface SeedUserSpec {
  uid: string;
  email: string;
  password: string;
  displayName: string;
  role: AppUser['role'];
  contabilityRole: 'OPERATOR' | 'ADMIN';
  assignedClientIds: string[];
}

const SEED_USERS: SeedUserSpec[] = [
  {
    uid: 'seed-operator-01',
    email: 'operator.demo@mock.local',
    password: 'DemoPassword123!',
    displayName: 'Contador Operador Demo',
    role: 'accountant',
    contabilityRole: 'OPERATOR',
    assignedClientIds: ['client-demo-alfa', 'client-demo-beta', 'client-demo-gamma'],
  },
  {
    uid: 'seed-admin-01',
    email: 'admin.demo@mock.local',
    password: 'DemoPassword123!',
    displayName: 'Administrador Demo',
    role: 'admin',
    contabilityRole: 'ADMIN',
    assignedClientIds: [],
  },
];

async function upsertAuthAndFirestoreUser(spec: SeedUserSpec, nowIso: string): Promise<void> {
  try {
    await auth.getUser(spec.uid);
    await auth.updateUser(spec.uid, {
      email: spec.email,
      password: spec.password,
      displayName: spec.displayName,
      disabled: false,
    });
  } catch {
    await auth.createUser({
      uid: spec.uid,
      email: spec.email,
      password: spec.password,
      displayName: spec.displayName,
      emailVerified: true,
    });
  }

  await auth.setCustomUserClaims(spec.uid, {
    role: spec.contabilityRole,
    appRole: spec.role,
  });

  const userDoc: AppUser & { contabilityRole: 'OPERATOR' | 'ADMIN' } = {
    id: spec.uid,
    email: spec.email,
    displayName: spec.displayName,
    role: spec.role,
    contabilityRole: spec.contabilityRole,
    isActive: true,
    assignedClientIds: spec.assignedClientIds,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
  };

  await db.collection('users').doc(spec.uid).set(userDoc);
}

async function seed(): Promise<void> {
  const nowIso = new Date().toISOString();
  const dateKey = nowIso.slice(0, 10);

  for (const user of SEED_USERS) {
    await upsertAuthAndFirestoreUser(user, nowIso);
  }

  for (const processItem of DEFAULT_PROCESS_CATALOG) {
    await db.collection('processCatalog').doc(processItem.id).set(processItem);
  }

  const clients: Client[] = [
    {
      id: 'client-demo-alfa',
      name: 'Comercializadora Alfa Demo SA de CV',
      legalName: 'Comercializadora Alfa Demo SA de CV',
      rfc: 'CAD010101AAA',
      isActive: true,
      folderPaths: ['Z:\\Clientes\\DEMO_ALFA', join(homedir(), 'Clients', 'DEMO_ALFA')],
      aspelCompanyCodes: ['Empresa 01', '01 - ALFA'],
      portalIdentifiers: ['CAD010101AAA'],
      aliases: ['Alfa', 'CAD', 'Comercializadora Alfa'],
      createdAtUtc: nowIso,
      updatedAtUtc: nowIso,
    },
    {
      id: 'client-demo-beta',
      name: 'Servicios Beta Demo SC',
      legalName: 'Servicios Beta Demo SC',
      rfc: 'SBD020202BBB',
      isActive: true,
      folderPaths: ['Z:\\Despacho\\Clientes\\DEMO_BETA'],
      aspelCompanyCodes: ['Empresa 02', '02 - BETA'],
      portalIdentifiers: ['SBD020202BBB'],
      aliases: ['Beta', 'SBD', 'Servicios Beta'],
      createdAtUtc: nowIso,
      updatedAtUtc: nowIso,
    },
    {
      id: 'client-demo-gamma',
      name: 'Constructora Gamma Demo SA',
      legalName: 'Constructora Gamma Demo SA',
      rfc: 'CGD030303CCC',
      isActive: true,
      folderPaths: ['Z:\\Despacho\\Clientes\\DEMO_GAMMA'],
      aspelCompanyCodes: ['Empresa 03', '03 - GAMMA'],
      portalIdentifiers: ['CGD030303CCC'],
      aliases: ['Gamma', 'CGD', 'Constructora Gamma'],
      createdAtUtc: nowIso,
      updatedAtUtc: nowIso,
    },
  ];

  for (const client of clients) {
    await db.collection('clients').doc(client.id).set(client);
  }

  const settings: TrackerSettings = {
    id: 'default',
    idleThresholdSeconds: 300,
    temporalInheritanceWindowSeconds: 300,
    samplingIntervalSeconds: 2,
    messagingProcessNames: ['WhatsApp.exe', 'OUTLOOK.EXE', 'ms-teams.exe'],
    messagingUrlDomains: ['web.whatsapp.com', 'mail.google.com', 'outlook.office.com'],
    updatedAtUtc: nowIso,
    updatedByUserId: 'seed-admin-01',
  };
  await db.collection('trackerSettings').doc('default').set(settings);

  const sampleBlocks: DailyBlock[] = [
    {
      id: 'blk-seed-unclassified',
      userId: 'seed-operator-01',
      dateKey,
      clientId: null,
      clientName: 'Sin clasificar',
      processId: null,
      processName: 'Sin clasificar',
      classificationMethod: 'unclassified',
      classificationConfidence: 0,
      origin: 'automatic',
      status: 'pending',
      totalSeconds: 600,
      automaticSeconds: 600,
      manualAdjustmentSeconds: 0,
      adjustmentReason: null,
      notes: 'Pendiente de clasificar desde la bandeja diaria.',
      toolsUsed: ['chrome.exe', 'EXCEL.EXE'],
      evidenceItems: [
        {
          processName: 'EXCEL.EXE',
          windowTitle: 'Hoja_revision_pendiente.xlsx - Excel',
          filePath: null,
          browserUrl: null,
          durationSeconds: 600,
        },
      ],
      sourceEventIds: ['evt-seed-unclassified-1'],
      mergedFromBlockIds: [],
      splitFromBlockId: null,
      firstActivityAtUtc: `${dateKey}T14:00:00.000Z`,
      lastActivityAtUtc: `${dateKey}T14:10:00.000Z`,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    },
    {
      id: 'blk-seed-merge-1',
      userId: 'seed-operator-01',
      dateKey,
      clientId: 'client-demo-alfa',
      clientName: 'Comercializadora Alfa Demo SA de CV',
      processId: PROCESS_IDS.NOMINAS,
      processName: 'Nóminas',
      classificationMethod: 'folder_path',
      classificationConfidence: 1,
      origin: 'automatic',
      status: 'pending',
      totalSeconds: 1200,
      automaticSeconds: 1200,
      manualAdjustmentSeconds: 0,
      adjustmentReason: null,
      notes: 'Prenómina en Excel (candidato 1 para mergeBlocks).',
      toolsUsed: ['EXCEL.EXE'],
      evidenceItems: [
        {
          processName: 'EXCEL.EXE',
          windowTitle: 'Prenomina_Alfa_Q1.xlsx - Excel',
          filePath: 'Z:\\Clientes\\DEMO_ALFA\\Prenomina_Alfa_Q1.xlsx',
          browserUrl: null,
          durationSeconds: 1200,
        },
      ],
      sourceEventIds: ['evt-seed-merge-1'],
      mergedFromBlockIds: [],
      splitFromBlockId: null,
      firstActivityAtUtc: `${dateKey}T14:15:00.000Z`,
      lastActivityAtUtc: `${dateKey}T14:35:00.000Z`,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    },
    {
      id: 'blk-seed-merge-2',
      userId: 'seed-operator-01',
      dateKey,
      clientId: 'client-demo-alfa',
      clientName: 'Comercializadora Alfa Demo SA de CV',
      processId: PROCESS_IDS.NOMINAS,
      processName: 'Nóminas',
      classificationMethod: 'system_header',
      classificationConfidence: 0.95,
      origin: 'automatic',
      status: 'pending',
      totalSeconds: 900,
      automaticSeconds: 900,
      manualAdjustmentSeconds: 0,
      adjustmentReason: null,
      notes: 'Timbrado en Aspel NOI e IDSE (candidato 2 para mergeBlocks).',
      toolsUsed: ['NOI.exe', 'msedge.exe'],
      evidenceItems: [
        {
          processName: 'NOI.exe',
          windowTitle: 'Empresa 01 - Comercializadora Alfa Demo',
          filePath: null,
          browserUrl: null,
          durationSeconds: 600,
        },
        {
          processName: 'msedge.exe',
          windowTitle: 'IDSE IMSS - Movimientos Afiliatorios',
          filePath: null,
          browserUrl: 'idse.imss.gob.mx/imss/',
          durationSeconds: 300,
        },
      ],
      sourceEventIds: ['evt-seed-merge-2', 'evt-seed-merge-3'],
      mergedFromBlockIds: [],
      splitFromBlockId: null,
      firstActivityAtUtc: `${dateKey}T14:40:00.000Z`,
      lastActivityAtUtc: `${dateKey}T14:55:00.000Z`,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    },
    {
      id: 'blk-seed-split-long',
      userId: 'seed-operator-01',
      dateKey,
      clientId: 'client-demo-beta',
      clientName: 'Servicios Beta Demo SC',
      processId: PROCESS_IDS.CONTABILIDAD,
      processName: 'Contabilidad',
      classificationMethod: 'system_header',
      classificationConfidence: 0.92,
      origin: 'automatic',
      status: 'pending',
      totalSeconds: 5400,
      automaticSeconds: 5400,
      manualAdjustmentSeconds: 0,
      adjustmentReason: null,
      notes: 'Bloque largo de 90 min listo para probar splitBlock.',
      toolsUsed: ['COI.exe', 'EXCEL.EXE'],
      evidenceItems: [
        {
          processName: 'COI.exe',
          windowTitle: 'Empresa 02 - Servicios Beta Demo SC',
          filePath: null,
          browserUrl: null,
          durationSeconds: 3600,
        },
        {
          processName: 'EXCEL.EXE',
          windowTitle: 'Balanza_Beta_Demo.xlsx - Excel',
          filePath: 'Z:\\Despacho\\Clientes\\DEMO_BETA\\Balanza_Beta_Demo.xlsx',
          browserUrl: null,
          durationSeconds: 1800,
        },
      ],
      sourceEventIds: ['evt-seed-split-1', 'evt-seed-split-2'],
      mergedFromBlockIds: [],
      splitFromBlockId: null,
      firstActivityAtUtc: `${dateKey}T15:00:00.000Z`,
      lastActivityAtUtc: `${dateKey}T16:30:00.000Z`,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    },
    {
      id: 'blk-seed-confirm-ready',
      userId: 'seed-operator-01',
      dateKey,
      clientId: 'client-demo-gamma',
      clientName: 'Constructora Gamma Demo SA',
      processId: PROCESS_IDS.CONSTANCIAS_32D,
      processName: 'Constancias Sit. Fis / 32-D',
      classificationMethod: 'client_alias',
      classificationConfidence: 0.9,
      origin: 'automatic',
      status: 'pending',
      totalSeconds: 1800,
      automaticSeconds: 1800,
      manualAdjustmentSeconds: 0,
      adjustmentReason: null,
      notes: 'Descarga de Opinión 32-D y CSF lista para confirmBlocks.',
      toolsUsed: ['chrome.exe', 'Acrobat.exe'],
      evidenceItems: [
        {
          processName: 'chrome.exe',
          windowTitle: 'SAT - Opinión del cumplimiento 32-D',
          filePath: null,
          browserUrl: 'opiniones.sat.gob.mx/opinion',
          durationSeconds: 1200,
        },
        {
          processName: 'Acrobat.exe',
          windowTitle: '32D_Gamma_Demo.pdf - Adobe Acrobat',
          filePath: 'Z:\\Despacho\\Clientes\\DEMO_GAMMA\\32D_Gamma_Demo.pdf',
          browserUrl: null,
          durationSeconds: 600,
        },
      ],
      sourceEventIds: ['evt-seed-confirm-1', 'evt-seed-confirm-2'],
      mergedFromBlockIds: [],
      splitFromBlockId: null,
      firstActivityAtUtc: `${dateKey}T16:35:00.000Z`,
      lastActivityAtUtc: `${dateKey}T17:05:00.000Z`,
      confirmedAtUtc: null,
      confirmedByUserId: null,
      updatedAtUtc: nowIso,
    },
  ];

  for (const block of sampleBlocks) {
    await db.collection('dailyBlocks').doc(block.id).set(block);
  }

  console.log(
    JSON.stringify(
      {
        projectId: PROJECT_ID,
        authEmulatorHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
        firestoreEmulatorHost: process.env.FIRESTORE_EMULATOR_HOST,
        usersSeeded: SEED_USERS.map((u) => ({
          uid: u.uid,
          email: u.email,
          role: u.role,
          contabilityRole: u.contabilityRole,
        })),
        processesSeeded: DEFAULT_PROCESS_CATALOG.length,
        clientsSeeded: clients.length,
        dailyBlocksSeeded: sampleBlocks.map((b) => b.id),
      },
      null,
      2,
    ),
  );
}

seed().catch((error) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
});
