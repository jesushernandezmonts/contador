import type { DailyBlock } from '../contracts/time-tracker.types';
import { DomainError } from '../errors/DomainError';

/**
 * Output schema expected by the main Contability_Project `timeEntries` collection.
 */
export interface ContabilityTimeEntry {
  userId: string;
  clientId: string;
  projectId: string;
  taskId: string;
  startTime: number;
  endTime: number;
  duration: number;
  description: string;
  type: 'LEA_MEMORY' | 'MANUAL';
  status: 'STOPPED';
  reportDetail: {
    clientId: string;
    clientName: string;
    userId: string;
    responsibleName: string;
    activity: string;
    purpose: string;
    date: string;
  };
}

export interface TimeEntryMappingOverrides {
  projectId?: string;
  taskId?: string;
}

/**
 * Maps a validated DailyBlock into the exact schema consumed by Contability_Project.
 */
export function mapDailyBlockToContabilityTimeEntry(
  block: DailyBlock,
  overrides: TimeEntryMappingOverrides = {},
): ContabilityTimeEntry {
  if (!block.clientId || block.clientName === 'Sin clasificar') {
    throw new DomainError(
      'failed-precondition',
      `DailyBlock '${block.id}' requires an assigned client before confirmation.`,
    );
  }

  if (!block.processId || block.processName === 'Sin clasificar') {
    throw new DomainError(
      'failed-precondition',
      `DailyBlock '${block.id}' requires an assigned process before confirmation.`,
    );
  }

  if (!Number.isFinite(block.totalSeconds) || block.totalSeconds <= 0) {
    throw new DomainError(
      'failed-precondition',
      `DailyBlock '${block.id}' must have positive duration before confirmation.`,
    );
  }

  const descriptionParts = [block.processName];
  if (block.notes && block.notes.trim().length > 0) {
    descriptionParts.push(block.notes.trim());
  }
  if (block.adjustmentReason && block.adjustmentReason.trim().length > 0) {
    descriptionParts.push(`Ajuste: ${block.adjustmentReason.trim()}`);
  }

  return {
    userId: block.userId,
    clientId: block.clientId,
    projectId: overrides.projectId ?? block.processId,
    taskId: overrides.taskId ?? block.id,
    startTime: Date.parse(block.firstActivityAtUtc),
    endTime: Date.parse(block.lastActivityAtUtc),
    duration: block.totalSeconds,
    description: descriptionParts.join(' — '),
    type: block.origin === 'manual' ? 'MANUAL' : 'LEA_MEMORY',
    status: 'STOPPED',
    reportDetail: {
      clientId: block.clientId,
      clientName: block.clientName,
      userId: block.userId,
      responsibleName: block.confirmedByUserId ?? block.userId,
      activity: block.processName,
      purpose: block.notes?.trim() || `Registro confirmado de ${block.processName}`,
      date: block.dateKey,
    },
  };
}
