// engine/classification.engine.test.ts
import { describe, it, expect } from 'vitest';
import { ClassificationEngine, EngineCatalogs } from './classification.engine.js';
import {
  ActivityEvent,
  ClientRule,
  ProcessCatalogItem,
} from '../contracts/time-tracker.types.js';

// --- Catálogos de prueba basados en el spec ---
const catalogs: EngineCatalogs = {
  processCatalog: [
    { id: 'contabilidad', name: 'Contabilidad', description: '', processNames: ['excel', 'contpaq'], urlPatterns: [], titleKeywords: ['balanza', 'poliza'], isActive: true, sortOrder: 1 },
    { id: 'nominas', name: 'Nóminas', description: '', processNames: ['nomina', 'noi'], urlPatterns: [], titleKeywords: ['sua', 'idse'], isActive: true, sortOrder: 2 },
    { id: 'determinacion_impuestos', name: 'Determinación de Impuestos', description: '', processNames: [], urlPatterns: ['sat.gob.mx', 'portalsat'], titleKeywords: ['constancia', 'declaracion'], isActive: true, sortOrder: 3 },
  ],
  clientRules: [
    {
      id: 'r1', clientId: 'bs_ecologico', clientName: 'BS Ecológico', rfc: null,
      folderPaths: ['Z:\\Clientes\\BS_ECOLOGICO\\'], aspelCompanyCodes: ['BSECO1'], portalIdentifiers: ['BSECO_PORTAL'], aliases: ['bs ecologico', 'bseco'], learnedPatterns: [],
      priority: 10, isActive: true, updatedAtUtc: '2025-01-01T00:00:00Z',
    },
    {
      id: 'r2', clientId: 'acme', clientName: 'ACME', rfc: null,
      folderPaths: ['Z:\\Clientes\\ACME\\'], aspelCompanyCodes: ['ACME1'], portalIdentifiers: [], aliases: ['acme corp'], learnedPatterns: [],
      priority: 10, isActive: true, updatedAtUtc: '2025-01-01T00:00:00Z',
    },
    {
      id: 'r3', clientId: 'beta', clientName: 'BETA', rfc: null,
      folderPaths: ['Z:\\Clientes\\BETA\\'], aspelCompanyCodes: ['BETA1'], portalIdentifiers: [], aliases: ['beta sa'], learnedPatterns: [],
      priority: 10, isActive: true, updatedAtUtc: '2025-01-01T00:00:00Z',
    },
  ],
};

const t0 = new Date('2025-01-15T09:00:00Z');
const createEvent = (userId: string, mins: number, overrides: Partial<ActivityEvent> = {}): ActivityEvent => ({
  eventId: Math.random().toString(),
  userId: userId,
  rdpSessionId: 'session-1',
  machineName: 'PC-01',
  rdpSessionState: 'active',
  eventType: 'activity_sample',
  capturedAtUtc: new Date(t0.getTime() + mins * 60000).toISOString(),
  durationSeconds: 60,
  processName: 'EXCEL.EXE',
  windowTitle: 'Sin título - Excel',
  filePath: null,
  browserUrl: null,
  browserTabTitle: null,
  idleSeconds: 0,
  isIdle: false,
  ...overrides,
});

describe('Prueba 2 - Casos clave del spec', () => {
  it('Spec 1: Ruta Z:\\Clientes\\BS_ECOLOGICO\\... asigna cliente exacto (Nivel 1)', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [createEvent('user1', 0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', windowTitle: 'balanza - Excel' })];
    const blocks = engine.execute(events);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].clientId).toBe('bs_ecologico');
    expect(blocks[0].clientName).toBe('BS Ecológico');
    expect(blocks[0].classificationMethod).toBe('folder_path');
  });

    it('Spec 2: WhatsApp/Correo de 2 min pegado a un cliente hereda ese cliente (Nivel 4)', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      createEvent('user1', 0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', windowTitle: 'balanza - Excel' }),
      createEvent('user1', 2, { processName: 'WhatsApp.exe', windowTitle: 'WhatsApp Web', filePath: null })
    ];
    const blocks = engine.execute(events);

    // Debe haber 2 bloques: uno de Contabilidad y uno de WhatsApp
    expect(blocks).toHaveLength(2);
    
    // El bloque de WhatsApp debe tener el cliente heredado
    const whatsappBlock = blocks.find(b => b.toolsUsed.includes('WhatsApp.exe'));
    expect(whatsappBlock).toBeDefined();
    expect(whatsappBlock?.clientId).toBe('bs_ecologico'); 
    expect(whatsappBlock?.processId).toBeNull(); // Sin proceso asignado
    expect(whatsappBlock?.classificationMethod).toBe('temporal_inheritance'); // Mantuvo la herencia del cliente
  });

  it('Spec 3: Interrupción de Cliente B en medio de Cliente A (Caso A) → devuelve 2 bloques de A sumando bien el tiempo', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      // Evento 1: Cliente A (BS_ECOLOGICO) durante 60s
      createEvent('user1', 0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', durationSeconds: 60 }),
      // Evento 2: Cliente B (ACME) irrumpe durante 30s
      createEvent('user1', 1, { filePath: 'Z:\\Clientes\\ACME\\2025\\poliza.xlsx', durationSeconds: 30 }),
      // Evento 3: Vuelve a Cliente A durante 45s
      createEvent('user1', 2, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\poliza.xlsx', durationSeconds: 45 }),
    ];
    const blocks = engine.execute(events);

    const bsEcoBlocks = blocks.filter(b => b.clientId === 'bs_ecologico');
    const acmeBlocks = blocks.filter(b => b.clientId === 'acme');

    // Debe haber 2 bloques de BS Ecológico (antes y después de la interrupción)
    expect(bsEcoBlocks).toHaveLength(2);
    // Y 1 bloque de ACME
    expect(acmeBlocks).toHaveLength(1);

    // Sumar bien el tiempo de A: 60s + 45s = 105s
    const totalBsEcoSeconds = bsEcoBlocks.reduce((acc, b) => acc + b.totalSeconds, 0);
    expect(totalBsEcoSeconds).toBe(105);
  });

  it('Spec 4: Mismo cliente cambiando de Nóminas a Impuestos (Caso B) → devuelve 2 bloques separados', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      // Evento 1: Cliente BS Ecológico, Proceso Nóminas (por Aspel NOI en el título)
      createEvent('user1', 0, { processName: 'AspelNOI.exe', windowTitle: 'NOI - BSECO1', filePath: null, durationSeconds: 60 }),
      // Evento 2: Cliente BS Ecológico, Proceso Impuestos (por URL SAT)
      createEvent('user1', 1, { processName: 'chrome.exe', browserUrl: 'https://sat.gob.mx', browserTabTitle: 'Declaración', windowTitle: 'Declaración - Chrome', filePath: null, durationSeconds: 60 }),
    ];
    const blocks = engine.execute(events);

    // Debe haber 2 bloques separados
    expect(blocks).toHaveLength(2);
    
    const nominasBlock = blocks.find(b => b.processId === 'nominas');
    const impuestosBlock = blocks.find(b => b.processId === 'determinacion_impuestos');
    
    expect(nominasBlock).toBeDefined();
    expect(impuestosBlock).toBeDefined();
    // Ambos deben ser del cliente BS Ecológico (heredado para el segundo)
    expect(nominasBlock?.clientId).toBe('bs_ecologico');
    expect(impuestosBlock?.clientId).toBe('bs_ecologico');
  });
});


describe('Casos borde de prioridad (Niveles 1-4) y Etapa 2', () => {
  it('Nivel 1 (ruta de carpeta) gana sobre Nivel 3 (alias en título)', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      createEvent('user1', 0, {
        filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2026\\acme_corp_revision.xlsx',
        windowTitle: 'acme corp revision - Excel',
      }),
    ];
    const blocks = engine.execute(events);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].clientId).toBe('bs_ecologico');
    expect(blocks[0].classificationMethod).toBe('folder_path');
  });

  it('Nivel 2 (encabezado Aspel/Portal) gana sobre Nivel 3 (alias en título)', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      createEvent('user1', 0, {
        processName: 'NOI.exe',
        windowTitle: 'Aspel NOI - ACME1 (referencia beta sa)',
        filePath: null,
      }),
    ];
    const blocks = engine.execute(events);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].clientId).toBe('acme');
    expect(blocks[0].classificationMethod).toBe('system_header');
    expect(blocks[0].processId).toBe('nominas');
  });

  it('Nivel 4 (herencia temporal) aplica dentro de 1-5 min y NO hereda si supera el límite', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      createEvent('user1', 0, {
        filePath: 'Z:\\Clientes\\BETA\\balanza.xlsx',
        windowTitle: 'balanza.xlsx - Excel',
      }),
      createEvent('user1', 4, {
        processName: 'WhatsApp.exe',
        windowTitle: 'WhatsApp Web',
        filePath: null,
      }),
      createEvent('user1', 12, {
        processName: 'OUTLOOK.EXE',
        windowTitle: 'Bandeja de entrada - Outlook',
        filePath: null,
      }),
    ];
    const blocks = engine.execute(events);

    const whatsappBlock = blocks.find((b) => b.toolsUsed.includes('WhatsApp.exe'));
    const outlookBlock = blocks.find((b) => b.toolsUsed.includes('OUTLOOK.EXE'));

    expect(whatsappBlock?.clientId).toBe('beta');
    expect(whatsappBlock?.classificationMethod).toBe('temporal_inheritance');
    expect(outlookBlock?.clientId).toBeNull();
    expect(outlookBlock?.classificationMethod).toBe('unclassified');
  });

  it('Desambigua herramientas compartidas (Excel / SAT) por palabras clave del proceso', () => {
    const engine = new ClassificationEngine(catalogs);
    const events = [
      createEvent('user1', 0, {
        processName: 'EXCEL.EXE',
        filePath: 'Z:\\Clientes\\ACME\\balanza_nov.xlsx',
        windowTitle: 'balanza_nov.xlsx - Excel',
      }),
      createEvent('user1', 10, {
        processName: 'chrome.exe',
        browserUrl: 'https://portalsat.sat.gob.mx/declaracion',
        windowTitle: 'SAT Declaración Provisional - acme corp',
        filePath: null,
      }),
    ];
    const blocks = engine.execute(events);

    expect(blocks).toHaveLength(2);
    expect(blocks[0].processId).toBe('contabilidad');
    expect(blocks[1].processId).toBe('determinacion_impuestos');
  });

  it('Etapa 2: learnedRules clasifica un archivo/título ambiguo antes de caer a Sin clasificar', () => {
    const engine = new ClassificationEngine({
      ...catalogs,
      learnedRules: [
        {
          pattern: 'archivo_ambiguo_sin_nombre.pdf',
          clientId: 'beta',
          processId: 'determinacion_impuestos',
        },
      ],
    });

    const blocks = engine.execute([
      createEvent('user1', 0, {
        processName: 'Acrobat.exe',
        windowTitle: 'archivo_ambiguo_sin_nombre.pdf - Adobe Acrobat',
        filePath: null,
      }),
    ]);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].clientId).toBe('beta');
    expect(blocks[0].processId).toBe('determinacion_impuestos');
    expect(blocks[0].classificationMethod).toBe('manual');
  });
});
