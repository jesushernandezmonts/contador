import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type {
  Client,
  ProcessCatalogItem,
  TrackerSettings,
} from '../../../contracts/time-tracker.types';
import {
  clampIdleThresholdMinutes,
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  DEFAULT_PROCESS_CATALOG,
} from '../config/defaultProcessCatalog';

export interface LightweightClientConfig {
  id: string;
  name: string;
  rfc: string | null;
  folderPaths: string[];
  aspelCompanyCodes: string[];
  portalIdentifiers: string[];
  aliases: string[];
}

export interface AgentConfigResponse {
  version: string;
  idleThresholdMinutes: number;
  processCatalog: ProcessCatalogItem[];
  clients: LightweightClientConfig[];
}

/**
 * Returns a single lightweight, versioned configuration snapshot for the RDP C# Agent.
 */
export async function getAgentConfig(db: Firestore): Promise<AgentConfigResponse> {
  const [settingsSnap, processSnap, clientsSnap] = await Promise.all([
    db.collection('trackerSettings').doc('default').get(),
    db.collection('processCatalog').get(),
    db.collection('clients').get(),
  ]);

  let idleThresholdMinutes = DEFAULT_IDLE_THRESHOLD_MINUTES;
  if (settingsSnap.exists) {
    const data = settingsSnap.data() as Partial<TrackerSettings> & {
      idleThresholdMinutes?: number;
    };
    if (typeof data.idleThresholdMinutes === 'number') {
      idleThresholdMinutes = clampIdleThresholdMinutes(data.idleThresholdMinutes);
    } else if (typeof data.idleThresholdSeconds === 'number') {
      idleThresholdMinutes = clampIdleThresholdMinutes(data.idleThresholdSeconds / 60);
    }
  }

  const firestoreProcesses = processSnap.docs
    .map((doc) => ({ ...(doc.data() as ProcessCatalogItem), id: doc.id }))
    .filter((item) => item.isActive !== false)
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

  const processCatalog =
    firestoreProcesses.length > 0 ? firestoreProcesses : DEFAULT_PROCESS_CATALOG;

  const clients: LightweightClientConfig[] = clientsSnap.docs
    .map((doc) => {
      const client = doc.data() as Partial<Client>;
      return {
        id: doc.id,
        name: client.name ?? doc.id,
        rfc: client.rfc ?? null,
        folderPaths: Array.isArray(client.folderPaths) ? client.folderPaths : [],
        aspelCompanyCodes: Array.isArray(client.aspelCompanyCodes)
          ? client.aspelCompanyCodes
          : [],
        portalIdentifiers: Array.isArray(client.portalIdentifiers)
          ? client.portalIdentifiers
          : [],
        aliases: Array.isArray(client.aliases) ? client.aliases : [],
        isActive: client.isActive !== false,
      };
    })
    .filter((client) => client.isActive)
    .map(({ isActive: _isActive, ...lightweight }) => lightweight)
    .sort((a, b) => a.name.localeCompare(b.name));

  const payload = {
    idleThresholdMinutes,
    processCatalog,
    clients,
  };

  const version = createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 16);

  return {
    version,
    ...payload,
  };
}
