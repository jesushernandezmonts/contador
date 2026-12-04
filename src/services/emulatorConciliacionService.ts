import type { DailyBlock } from '../../contracts/time-tracker.types';
import type { BloqueTiempo, CategoriaProceso, Cliente, MeetingSession, Proceso, StartMeetingInput } from '../models';
import { MockConciliacionService } from './mockConciliacionService';

const env = import.meta.env;
export const isFirebaseEmulatorMode = env.VITE_USE_FIREBASE_EMULATOR === 'true';

const projectId = env.VITE_FIREBASE_PROJECT_ID || 'demo-timetracker';
const authEmulatorUrl = env.VITE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099';
const functionsEmulatorUrl = env.VITE_FUNCTIONS_EMULATOR_URL || 'http://127.0.0.1:5001';
const demoEmail = env.VITE_DEMO_EMAIL || '';
const demoPassword = env.VITE_DEMO_PASSWORD || '';
const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

let cachedToken: string | null = null;
let tokenExpiresAt = 0;
let cachedAgentConfig: AgentConfiguration | null = null;
let agentConfigExpiresAt = 0;

interface AgentConfiguration {
  processCatalog: Array<{
    id: string;
    name: string;
    processNames: string[];
    urlPatterns: string[];
    titleKeywords: string[];
    isActive: boolean;
    sortOrder: number;
  }>;
  clients: Array<{
    id: string;
    name: string;
    rfc: string | null;
    folderPaths: string[];
    aliases: string[];
  }>;
}

async function callEmulatorFunction<T>(name: string, data: unknown): Promise<T> {
  const token = await getEmulatorIdToken();
  const response = await fetch(`${functionsEmulatorUrl}/${projectId}/us-central1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data }),
  });
  const result = (await response.json()) as { result?: T; error?: { message?: string } };
  if (!response.ok || result.result === undefined) {
    throw new Error(result.error?.message ?? `Functions Emulator respondió HTTP ${response.status}.`);
  }
  return result.result;
}

async function getAgentConfig(): Promise<AgentConfiguration> {
  if (cachedAgentConfig && Date.now() < agentConfigExpiresAt) return cachedAgentConfig;
  cachedAgentConfig = await callEmulatorFunction<AgentConfiguration>('getAgentConfig', {});
  agentConfigExpiresAt = Date.now() + 60_000;
  return cachedAgentConfig;
}

async function getEmulatorIdToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;
  if (!demoEmail || !demoPassword) {
    throw new Error('Configura VITE_DEMO_EMAIL y VITE_DEMO_PASSWORD en .env.local.');
  }

  const response = await fetch(
    `${authEmulatorUrl}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demoEmail, password: demoPassword, returnSecureToken: true }),
    },
  );
  const result = (await response.json()) as { idToken?: string; expiresIn?: string; error?: { message?: string } };
  if (!response.ok || !result.idToken) {
    throw new Error(result.error?.message ?? `Auth Emulator respondió HTTP ${response.status}.`);
  }

  cachedToken = result.idToken;
  tokenExpiresAt = Date.now() + Math.max(60, Number(result.expiresIn ?? 3600) - 300) * 1000;
  return cachedToken;
}

function toLocalTime(iso: string): string {
  const parts = formatter.formatToParts(new Date(iso));
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

function toInboxBlock(block: DailyBlock): BloqueTiempo {
  const evidence = block.evidenceItems ?? [];
  const state = block.status === 'discarded'
    ? 'descartado'
    : block.status === 'confirmed'
      ? 'confirmado'
      : block.clientId && block.processId
        ? 'pendiente'
        : 'sin_clasificar';

  return {
    id: block.id,
    fecha: block.dateKey,
    horaInicio: toLocalTime(block.firstActivityAtUtc),
    horaFin: toLocalTime(block.lastActivityAtUtc),
    duracionMinutos: Math.max(1, Math.round(block.totalSeconds / 60)),
    clienteId: block.clientId,
    procesoId: block.processId,
    estado: state,
    origen: block.origin === 'manual' ? 'manual' : 'automatico',
    appOrigen: (block.toolsUsed ?? []).join(', ') || undefined,
    tituloVentana: evidence.map((item) => item.windowTitle).filter(Boolean).join(' · ') || undefined,
    rutaDetectada: evidence.find((item) => item.filePath)?.filePath ?? undefined,
    metodoClasificacion: block.classificationMethod,
    notas: block.notes ?? undefined,
    activityDetails: block.activityDetails,
  };
}

/** Loads real agent-created DailyBlocks from the local Functions Emulator.
 * Other demo CRUD operations deliberately remain backed by the existing mock service.
 */
export class EmulatorConciliacionService extends MockConciliacionService {
  override async getBloques(fecha?: string): Promise<BloqueTiempo[]> {
    const blocks = await callEmulatorFunction<DailyBlock[]>('getDailyBlocks', { dateKey: fecha });
    return blocks.map(toInboxBlock).sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  }

  override async getClientes(): Promise<Cliente[]> {
    const config = await getAgentConfig();
    return config.clients.map((client) => ({
      id: client.id,
      nombre: client.name,
      rfc: client.rfc ?? '',
      activo: true,
      folderPaths: client.folderPaths ?? [],
      aliases: client.aliases ?? [],
    }));
  }

  override async getProcesos(): Promise<Proceso[]> {
    const config = await getAgentConfig();
    return config.processCatalog.map((process) => {
      const categoria: CategoriaProceso = process.id === 'nominas'
        ? 'nomina'
        : process.id === 'contabilidad'
          ? 'contabilidad'
          : ['constancias_32d', 'determinacion_impuestos', 'defensa_fiscal'].includes(process.id)
            ? 'fiscal'
            : 'administrativo';
      return {
        id: process.id,
        codigo: process.id.toUpperCase(),
        nombre: process.name,
        categoria,
        facturable: true,
        activo: process.isActive,
        color: categoria === 'nomina' ? '#059669' : categoria === 'contabilidad' ? '#2563eb' : '#7c3aed',
      };
    });
  }

  override async getActiveMeeting(): Promise<MeetingSession | null> {
    return callEmulatorFunction<MeetingSession | null>('getActiveClientMeeting', {});
  }

  override async startMeeting(input: StartMeetingInput): Promise<MeetingSession> {
    return callEmulatorFunction<MeetingSession>('startClientMeeting', input);
  }

  override async finishMeeting(sessionId: string): Promise<BloqueTiempo> {
    const block = await callEmulatorFunction<DailyBlock>('finishClientMeeting', { sessionId });
    return toInboxBlock(block);
  }
}

export const emulatorConciliacionService = new EmulatorConciliacionService();
