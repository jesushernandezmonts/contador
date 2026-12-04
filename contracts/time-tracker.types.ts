/**
 * Shared TypeScript contracts for the Accounting Firm Time Tracker module.
 * Keep strictly aligned with contracts/TimeTrackerContracts.cs (camelCase properties, snake_case enum strings).
 */

export type RdpSessionState = 'active' | 'locked' | 'disconnected';

export type ActivityEventType =
  | 'activity_sample'
  | 'idle_started'
  | 'idle_resumed'
  | 'session_locked'
  | 'session_unlocked'
  | 'session_disconnected'
  | 'session_reconnected';

export type ClassificationMethod =
  | 'folder_path'
  | 'system_header'
  | 'client_alias'
  | 'temporal_inheritance'
  | 'manual'
  | 'unclassified';

export type DailyBlockOrigin = 'automatic' | 'adjusted' | 'manual';

export type DailyBlockStatus =
  | 'pending'
  | 'confirmed'
  | 'discarded'
  | 'merged'
  | 'split';

export type IdleResolutionAction =
  | 'discard'
  | 'keep_previous'
  | 'reassign_offline';

export type UserRole = 'admin' | 'supervisor' | 'accountant';

export type DailyBlockReconcileAction =
  | 'confirm'
  | 'reassign'
  | 'merge'
  | 'split'
  | 'edit_time'
  | 'discard';

export const PROCESS_IDS = {
  NOMINAS: 'nominas',
  CONSTANCIAS_32D: 'constancias_32d',
  CONTABILIDAD: 'contabilidad',
  DETERMINACION_IMPUESTOS: 'determinacion_impuestos',
  DEFENSA_FISCAL: 'defensa_fiscal',
} as const;

export const TRACKER_LIMITS = {
  DEFAULT_SAMPLING_INTERVAL_SECONDS: 2,
  MIN_IDLE_THRESHOLD_SECONDS: 180,
  MAX_IDLE_THRESHOLD_SECONDS: 600,
  DEFAULT_IDLE_THRESHOLD_SECONDS: 300,
  MIN_TEMPORAL_INHERITANCE_SECONDS: 60,
  MAX_TEMPORAL_INHERITANCE_SECONDS: 300,
  DEFAULT_TEMPORAL_INHERITANCE_SECONDS: 300,
} as const;

/**
 * Privacy-safe metadata sample captured by the C# RDP Local Agent.
 * Never includes screenshots, keystrokes, cell contents, or form inputs.
 */
export interface ActivityEvent {
  eventId: string;
  userId: string;
  rdpSessionId: string;
  machineName: string;
  rdpSessionState: RdpSessionState;
  eventType: ActivityEventType;
  /** ISO-8601 UTC timestamp. */
  capturedAtUtc: string;
  durationSeconds: number;
  processName: string | null;
  windowTitle: string;
  filePath: string | null;
  browserUrl: string | null;
  browserTabTitle: string | null;
  idleSeconds: number;
  isIdle: boolean;
}

/**
 * Accounting workflow process definition used for parallel process classification.
 */
export interface ProcessCatalogItem {
  id: string;
  name: string;
  description: string;
  processNames: string[];
  urlPatterns: string[];
  titleKeywords: string[];
  isActive: boolean;
  sortOrder: number;
}

/**
 * Per-client cascading classification rules (Levels 1-3 + Stage 2 learned patterns).
 */
export interface ClientRule {
  id: string;
  clientId: string;
  clientName: string;
  rfc: string | null;
  /** Level 1: exact root directories (e.g., Z:\Clientes\ACME\). */
  folderPaths: string[];
  /** Level 2: Aspel COI/NOI company codes or titles. */
  aspelCompanyCodes: string[];
  /** Level 2: SAT, IMSS/IDSE, or INFONAVIT portal session identifiers. */
  portalIdentifiers: string[];
  /** Level 3: short names, acronyms, and keyword aliases. */
  aliases: string[];
  /** Stage 2: normalized patterns promoted from user reassignments. */
  learnedPatterns: string[];
  priority: number;
  isActive: boolean;
  /** ISO-8601 UTC timestamp. */
  updatedAtUtc: string;
}

/**
 * Aggregated resource detail shown when expanding a consolidated DailyBlock.
 */
export interface BlockEvidenceItem {
  processName: string;
  windowTitle: string;
  filePath: string | null;
  browserUrl: string | null;
  durationSeconds: number;
}

export interface MeetingActivityDetails {
  kind: 'meeting';
  modality: 'remote' | 'in_person';
  medium: string | null;
  contact: string | null;
  description: string;
}

/**
 * Consolidated activity block keyed by [userId + dateKey + clientId + processId]
 * displayed in the Daily Reconciliation Inbox before final confirmation.
 */
export interface DailyBlock {
  id: string;
  userId: string;
  /** Local business date formatted as YYYY-MM-DD. */
  dateKey: string;
  /** Null when unclassified (rendered in amber as "Sin clasificar"). */
  clientId: string | null;
  clientName: string;
  processId: string | null;
  processName: string;
  classificationMethod: ClassificationMethod;
  /** Confidence score between 0.0 and 1.0. */
  classificationConfidence: number;
  origin: DailyBlockOrigin;
  status: DailyBlockStatus;
  totalSeconds: number;
  automaticSeconds: number;
  manualAdjustmentSeconds: number;
  adjustmentReason: string | null;
  notes: string | null;
  toolsUsed: string[];
  evidenceItems: BlockEvidenceItem[];
  sourceEventIds: string[];
  mergedFromBlockIds: string[];
  splitFromBlockId: string | null;
  /** ISO-8601 UTC timestamp. */
  firstActivityAtUtc: string;
  /** ISO-8601 UTC timestamp. */
  lastActivityAtUtc: string;
  /** ISO-8601 UTC timestamp or null. */
  confirmedAtUtc: string | null;
  confirmedByUserId: string | null;
  /** ISO-8601 UTC timestamp. */
  updatedAtUtc: string;
  activityDetails?: MeetingActivityDetails;
}

/**
 * Finalized, validated accounting time entry persisted for costing and billing reports.
 */
export interface TimeEntry {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  processId: string;
  processName: string;
  /** Local business date formatted as YYYY-MM-DD. */
  dateKey: string;
  durationMinutes: number;
  durationSeconds: number;
  origin: DailyBlockOrigin;
  sourceBlockId: string | null;
  toolsUsed: string[];
  notes: string | null;
  adjustmentReason: string | null;
  billable: boolean;
  confirmedByUserId: string;
  /** ISO-8601 UTC timestamp. */
  confirmedAtUtc: string;
  /** ISO-8601 UTC timestamp. */
  createdAtUtc: string;
  /** ISO-8601 UTC timestamp. */
  updatedAtUtc: string;
}

/**
 * Main-platform compatible user profile model.
 */
export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  assignedClientIds: string[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

/**
 * Main-platform compatible client catalog model extended with tracker rules.
 */
export interface Client {
  id: string;
  name: string;
  legalName: string | null;
  rfc: string | null;
  isActive: boolean;
  folderPaths: string[];
  aspelCompanyCodes: string[];
  portalIdentifiers: string[];
  aliases: string[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

/**
 * Administrator-configurable operational thresholds for the tracker and engine.
 */
export interface TrackerSettings {
  id: string;
  idleThresholdSeconds: number;
  temporalInheritanceWindowSeconds: number;
  samplingIntervalSeconds: number;
  messagingProcessNames: string[];
  messagingUrlDomains: string[];
  updatedAtUtc: string;
  updatedByUserId: string;
}

/**
 * User decision emitted when returning from an idle period.
 */
export interface IdleResolutionPayload {
  eventId: string;
  userId: string;
  idleStartedAtUtc: string;
  idleEndedAtUtc: string;
  idleSeconds: number;
  action: IdleResolutionAction;
  targetClientId?: string | null;
  targetProcessId?: string | null;
  notes?: string | null;
}

/**
 * Batch payload uploaded from the C# RDP Agent RAM buffer / encrypted outbox.
 */
export interface EventBatchIngestRequest {
  batchId?: string;
  userId: string;
  machineName: string;
  rdpSessionId: string;
  events: ActivityEvent[];
}

export interface EventBatchIngestResponse {
  acceptedEventIds: string[];
  rejectedEventIds: string[];
  updatedBlockIds: string[];
  processedAtUtc: string;
}
