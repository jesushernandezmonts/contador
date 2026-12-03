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


describe('Catálogo oficial de 14 procesos - palabras clave', () => {
  const officialCatalog: EngineCatalogs = {
    ...catalogs,
    processCatalog: [
      { id: 'constancias_32d', name: 'CONSTANCIA DE SITUACION FISCAL Y 32-D (IMSS-SAT-INFO)', description: '', processNames: [], urlPatterns: [], titleKeywords: ['32-d', 'situacion fiscal'], isActive: true, sortOrder: 1 },
      { id: 'diot', name: 'INFORMATIVA FEDERAL DIOT', description: '', processNames: [], urlPatterns: [], titleKeywords: ['diot'], isActive: true, sortOrder: 5 },
      { id: 'ss_sua_sipare_idse', name: 'S.S. SUA-SIPARE-IDSE-CONCILIACION', description: '', processNames: [], urlPatterns: [], titleKeywords: ['sua', 'sipare', 'idse'], isActive: true, sortOrder: 6 },
      { id: 'movimientos_imss', name: 'MOVIMIENTOS IMSS', description: '', processNames: [], urlPatterns: [], titleKeywords: ['imss'], isActive: true, sortOrder: 7 },
      { id: 'contabilidad_electronica', name: 'CONTABILIDAD ELECTRONICA', description: '', processNames: [], urlPatterns: [], titleKeywords: ['contabilidad electronica'], isActive: true, sortOrder: 8 },
      { id: 'informativas_icsoe_sisub_siroc', name: 'INFORMATIVAS S.S. ICSOE-SISUB-SIROC', description: '', processNames: [], urlPatterns: [], titleKeywords: ['icsoe', 'sisub', 'siroc'], isActive: true, sortOrder: 9 },
      { id: 'estados_financieros', name: 'ESTADOS FINANCIEROS', description: '', processNames: [], urlPatterns: [], titleKeywords: ['estados financieros'], isActive: true, sortOrder: 10 },
      { id: 'papeles_trabajo_impuestos', name: 'PAPELES DE TRABAJO - DETERM. DE IMPUESTOS', description: '', processNames: [], urlPatterns: [], titleKeywords: ['papeles de trabajo', 'determinacion'], isActive: true, sortOrder: 12 },
      { id: 'defensa_fiscal', name: 'MEDIOS DE DEFENSA', description: '', processNames: [], urlPatterns: [], titleKeywords: ['defensa', 'recurso'], isActive: true, sortOrder: 13 },
      { id: 'atencion_cliente_reunion', name: 'ATENCION A CLIENTE - REUNION', description: '', processNames: [], urlPatterns: [], titleKeywords: ['atencion a cliente', 'reunion'], isActive: true, sortOrder: 14 },
    ],
  };

  it.each([
    ['Opinion 32-D y situacion fiscal', 'constancias_32d'],
    ['Carga batch DIOT Noviembre', 'diot'],
    ['Conciliacion SUA y SIPARE', 'ss_sua_sipare_idse'],
    ['Movimientos afiliatorios IMSS', 'movimientos_imss'],
    ['Envio Contabilidad Electronica SAT', 'contabilidad_electronica'],
    ['Informativa ICSOE y SISUB', 'informativas_icsoe_sisub_siroc'],
    ['Estados Financieros Q3.xlsx', 'estados_financieros'],
    ['Papeles de trabajo determinacion ISR', 'papeles_trabajo_impuestos'],
    ['Recurso de revocacion defensa fiscal', 'defensa_fiscal'],
    ['Reunion atencion a cliente', 'atencion_cliente_reunion'],
  ])('clasifica "%s" como "%s"', (windowTitle, expectedProcessId) => {
    const engine = new ClassificationEngine(officialCatalog);
    const blocks = engine.execute([
      createEvent('user1', 0, {
        filePath: 'Z:\\Clientes\\ACME\\doc.xlsx',
        windowTitle,
      }),
    ]);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].processId).toBe(expectedProcessId);
  });
});
