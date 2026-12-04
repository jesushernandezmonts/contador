// engine/classification.engine.ts
import {
  ActivityEvent,
  ClientRule,
  ProcessCatalogItem,
  DailyBlock,
  ClassificationMethod,
  TRACKER_LIMITS,
} from '../contracts/time-tracker.types.js';

export interface LearnedRule {
  pattern: string;
  clientId: string;
  processId?: string | null;
}

export interface EngineCatalogs {
  clientRules: ClientRule[];
  processCatalog: ProcessCatalogItem[];
  learnedRules?: LearnedRule[];
}

export class ClassificationEngine {
  private rules: ClientRule[];
  private processes: ProcessCatalogItem[];
  private learnedRules: LearnedRule[];

  constructor(catalogs: EngineCatalogs) {
    // Solo reglas activas, ordenadas por prioridad (mayor primero)
    this.rules = catalogs.clientRules
      .filter((r) => r.isActive)
      .sort((a, b) => b.priority - a.priority);
    this.processes = catalogs.processCatalog.filter((p) => p.isActive);
    this.learnedRules = [...(catalogs.learnedRules ?? [])];
  }

  /** Stage 2 hook: memorizes a pattern from a manual reassignment. */
  public registerLearnedRule(rule: LearnedRule): void {
    const normalized = rule.pattern.trim().toLowerCase();
    if (!normalized) return;
    this.learnedRules.push({ ...rule, pattern: normalized });
  }

  public execute(events: ActivityEvent[]): DailyBlock[] {
    // 1. Ordenar por usuario y tiempo
    const sorted = [...events].sort(
      (a, b) =>
        a.userId.localeCompare(b.userId) ||
        a.capturedAtUtc.localeCompare(b.capturedAtUtc)
    );

    // 2. Clasificar cada evento
    const classified = sorted.map((ev) => this.classifyEvent(ev));

    // 3. Agrupar en bloques (Caso A y Caso B)
    return this.groupIntoBlocks(classified);
  }

  // ==========================================
  // CLASIFICACIÓN (Cadena de Prioridad)
  // ==========================================
  private classifyEvent(ev: ActivityEvent): {
    event: ActivityEvent;
    client: ClientRule | null;
    process: ProcessCatalogItem | null;
    method: ClassificationMethod;
    confidence: number;
  } {
    // Nivel 1: Folder Path (exact root directories)
    if (ev.filePath) {
      const rule = this.rules.find((r) =>
        r.folderPaths.some((fp) =>
          ev.filePath!.toLowerCase().startsWith(fp.toLowerCase())
        )
      );
      if (rule) {
        return {
          event: ev,
          client: rule,
          process: this.detectProcess(ev, rule),
          method: 'folder_path',
          confidence: 1.0,
        };
      }
    }

    // Nivel 2: Regex/System Header (Aspel COI/NOI, SAT, IMSS)
    const ruleL2 = this.rules.find((r) => {
      const text = `${ev.windowTitle} ${ev.browserTabTitle || ''}`.toLowerCase();
      const matchAspel = r.aspelCompanyCodes.some((code) =>
        text.includes(code.toLowerCase())
      );
      const matchPortal = r.portalIdentifiers.some((pid) =>
        text.includes(pid.toLowerCase())
      );
      return matchAspel || matchPortal;
    });
    if (ruleL2) {
      return {
        event: ev,
        client: ruleL2,
        process: this.detectProcess(ev, ruleL2),
        method: 'system_header',
        confidence: 0.95,
      };
    }

    // Nivel 3: Aliases (short names, acronyms)
    const ruleL3 = this.rules.find((r) => {
      const text = `${ev.windowTitle} ${ev.browserTabTitle || ''} ${ev.filePath || ''}`.toLowerCase();
      return r.aliases.some((alias) => text.includes(alias.toLowerCase()));
    });
    if (ruleL3) {
      return {
        event: ev,
        client: ruleL3,
        process: this.detectProcess(ev, ruleL3),
        method: 'client_alias',
        confidence: 0.70,
      };
    }
        // Nivel 4: Cruce App/URL para procesos y herencia posterior
    const processL4 = this.detectProcess(ev, null);
    if (processL4) {
      return {
        event: ev,
        client: null,
        process: processL4,
        method: 'temporal_inheritance', // El agrupador luego verá si hereda cliente
        confidence: 0.55,
      };
    }


     // Si es WhatsApp o similar, forzamos proceso null y method unclassified
    const appsMensajeria = ['whatsapp', 'outlook', 'teams', 'correo', 'mail'];
    const appText = `${ev.processName || ''} ${ev.windowTitle}`.toLowerCase();
    if (appsMensajeria.some(app => appText.includes(app))) {
      return {
        event: ev,
        client: null,
        process: null, // CRUCIAL: Forzamos a que no herede proceso
        method: 'unclassified', 
        confidence: 0.0,
      };
    }

    // Etapa 2: Reglas memorizadas por reasignaciones manuales previas
    const learnedText = `${ev.windowTitle} ${ev.filePath || ''} ${ev.browserUrl || ''}`.toLowerCase();
    const learnedMatch = this.learnedRules.find((lr) =>
      learnedText.includes(lr.pattern.toLowerCase()),
    );
    if (learnedMatch) {
      const learnedClient = this.rules.find((r) => r.clientId === learnedMatch.clientId) ?? null;
      const learnedProcess =
        (learnedMatch.processId
          ? this.processes.find((p) => p.id === learnedMatch.processId) ?? null
          : null) ?? this.detectProcess(ev, learnedClient);
      if (learnedClient) {
        return {
          event: ev,
          client: learnedClient,
          process: learnedProcess,
          method: 'manual',
          confidence: 0.85,
        };
      }
    }

    // Sin clasificar
    return {
      event: ev,
      client: null,
      process: null,
      method: 'unclassified',
      confidence: 0.0,
    };
  }


  // ==========================================
  // DETECCIÓN DE PROCESO (App/URL/Keywords)
  // ==========================================
  private detectProcess(
    ev: ActivityEvent,
    rule: ClientRule | null
  ): ProcessCatalogItem | null {
    const appText = `${ev.processName || ''} ${ev.windowTitle}`.toLowerCase();
    const urlText = `${ev.browserUrl || ''} ${ev.browserTabTitle || ''}`.toLowerCase();

    for (const proc of this.processes) {
      // Buscar en nombres de proceso
      if (proc.processNames.some((pn) => appText.includes(pn.toLowerCase()))) {
        return proc;
      }
      // Buscar en URLs
      if (proc.urlPatterns.some((up) => urlText.includes(up.toLowerCase()))) {
        return proc;
      }
      // Buscar en palabras clave del título
      if (proc.titleKeywords.some((kw) => appText.includes(kw.toLowerCase()) || urlText.includes(kw.toLowerCase()))) {
        return proc;
      }
    }

    // Fallback: si la regla del cliente tiene un proceso por defecto (opcional, si lo agregas a ClientRule)
    return null;
  }

  // ==========================================
  // AGRUPADOR (Caso A y Caso B)
  // ==========================================
    private groupIntoBlocks(classified: ReturnType<typeof this.classifyEvent>[]): DailyBlock[] {
    const blocks: DailyBlock[] = [];
    const openBlocks = new Map<string, DailyBlock>(); // Llave: userId|dateKey|clientId|processId
    const lastKnownByUser = new Map<string, { timestamp: Date; client: ClientRule | null; process: ProcessCatalogItem | null }>();

    for (const item of classified) {
      const ev = item.event;
      const timestamp = new Date(ev.capturedAtUtc);
      const dateKey = timestamp.toISOString().split('T')[0]; // YYYY-MM-DD

      let finalClient = item.client;
      let finalProcess = item.process;
      let finalMethod = item.method;

      // --- Herencia Temporal ---
      // --- Herencia Temporal (Solo Cliente) ---
      const last = lastKnownByUser.get(ev.userId);
      if (!finalClient && last) {
        const diffSeconds = (timestamp.getTime() - last.timestamp.getTime()) / 1000;
        const window = TRACKER_LIMITS.DEFAULT_TEMPORAL_INHERITANCE_SECONDS;

        if (diffSeconds >= 0 && diffSeconds <= window) {
          if (last.client) {
            finalClient = last.client;
            finalMethod = 'temporal_inheritance';
          }
        }
      }

      // --- Caso A y Caso B: Cerrar bloques abiertos que no coincidan ---
      // Si el usuario tiene bloques abiertos y el cliente o proceso cambió, los cerramos.
      const currentKey = `${ev.userId}|${dateKey}|${finalClient?.clientId ?? 'unclassified'}|${finalProcess?.id ?? 'unclassified'}`;
      
      for (const [key, block] of openBlocks.entries()) {
        if (block.userId === ev.userId && block.dateKey === dateKey && key !== currentKey) {
          // Se cierra este bloque (queda en el array final, ya no se le agregan eventos)
          blocks.push(block);
          openBlocks.delete(key);
        }
      }

      // --- Abrir o actualizar el bloque actual ---
      if (!openBlocks.has(currentKey)) {
        const newBlock: DailyBlock = {
          id: crypto.randomUUID(),
          userId: ev.userId,
          dateKey: dateKey,
          clientId: finalClient?.clientId ?? null,
          clientName: finalClient?.clientName ?? 'Sin clasificar',
          processId: finalProcess?.id ?? null,
          processName: finalProcess?.name ?? 'Sin clasificar',
          classificationMethod: finalMethod,
          classificationConfidence: item.confidence,
          origin: 'automatic',
          status: 'pending',
          totalSeconds: 0,
          automaticSeconds: 0,
          manualAdjustmentSeconds: 0,
          adjustmentReason: null,
          notes: null,
          toolsUsed: [],
          evidenceItems: [],
          sourceEventIds: [],
          mergedFromBlockIds: [],
          splitFromBlockId: null,
          firstActivityAtUtc: ev.capturedAtUtc,
          lastActivityAtUtc: ev.capturedAtUtc,
          confirmedAtUtc: null,
          confirmedByUserId: null,
          updatedAtUtc: new Date().toISOString(),
        };
        openBlocks.set(currentKey, newBlock);
      }

      const block = openBlocks.get(currentKey)!;

      // Acumular datos
      block.totalSeconds += ev.durationSeconds;
      block.automaticSeconds += ev.durationSeconds;
      block.sourceEventIds.push(ev.eventId);
      block.lastActivityAtUtc = ev.capturedAtUtc;

      if (ev.processName && !block.toolsUsed.includes(ev.processName)) {
        block.toolsUsed.push(ev.processName);
      }

      block.evidenceItems.push({
        processName: ev.processName || 'Desconocido',
        windowTitle: ev.windowTitle,
        filePath: ev.filePath,
        browserUrl: ev.browserUrl,
        durationSeconds: ev.durationSeconds,
      });

      // Actualizar última actividad conocida para herencia
      if (finalClient || finalProcess) {
        lastKnownByUser.set(ev.userId, {
          timestamp,
          client: finalClient,
          process: finalProcess,
        });
      }
    }

    // Al final, todos los bloques que quedaron abiertos se agregan
    blocks.push(...openBlocks.values());

    // Ordenar para que sea predecible (por fecha y luego por primer evento)
    return blocks.sort((a, b) => a.firstActivityAtUtc.localeCompare(b.firstActivityAtUtc));
  }
}