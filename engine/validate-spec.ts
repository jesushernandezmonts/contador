// engine/validate-spec.ts
import { ClassificationEngine, EngineCatalogs } from './classification.engine.js';
import { ActivityEvent } from '../contracts/time-tracker.types.js';

const catalogs: EngineCatalogs = {
  processCatalog: [
    { id: 'contabilidad', name: 'Contabilidad', description: '', processNames: ['excel', 'contpaq'], urlPatterns: [], titleKeywords: ['balanza', 'poliza'], isActive: true, sortOrder: 1 },
    { id: 'nominas', name: 'Nóminas', description: '', processNames: ['nomina', 'noi'], urlPatterns: [], titleKeywords: ['sua', 'idse'], isActive: true, sortOrder: 2 },
    { id: 'determinacion_impuestos', name: 'Determinación de Impuestos', description: '', processNames: [], urlPatterns: ['sat.gob.mx'], titleKeywords: ['constancia', 'declaracion'], isActive: true, sortOrder: 3 },
  ],
  clientRules: [
    { id: 'r1', clientId: 'bs_ecologico', clientName: 'BS Ecológico', rfc: null, folderPaths: ['Z:\\Clientes\\BS_ECOLOGICO\\'], aspelCompanyCodes: ['BSECO1'], portalIdentifiers: [], aliases: ['bs ecologico'], learnedPatterns: [], priority: 10, isActive: true, updatedAtUtc: '2025-01-01T00:00:00Z' },
    { id: 'r2', clientId: 'acme', clientName: 'ACME', rfc: null, folderPaths: ['Z:\\Clientes\\ACME\\'], aspelCompanyCodes: ['ACME1'], portalIdentifiers: [], aliases: ['acme corp'], learnedPatterns: [], priority: 10, isActive: true, updatedAtUtc: '2025-01-01T00:00:00Z' },
  ],
};

const t0 = new Date('2025-01-15T09:00:00Z');
const createEvent = (mins: number, overrides: Partial<ActivityEvent> = {}): ActivityEvent => ({
  eventId: Math.random().toString(),
  userId: 'user1', rdpSessionId: 'session-1', machineName: 'PC-01', rdpSessionState: 'active',
  eventType: 'activity_sample', capturedAtUtc: new Date(t0.getTime() + mins * 60000).toISOString(),
  durationSeconds: 60, processName: 'EXCEL.EXE', windowTitle: 'Sin título - Excel',
  filePath: null, browserUrl: null, browserTabTitle: null, idleSeconds: 0, isIdle: false,
  ...overrides,
});

const engine = new ClassificationEngine(catalogs);

// --- Caso 1: Ruta BS_ECOLOGICO ---
console.log('\n--- CASO 1: Ruta BS_ECOLOGICO ---');
const blocks1 = engine.execute([createEvent(0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', windowTitle: 'balanza - Excel' })]);
console.log(`Cliente: ${blocks1[0].clientName} | Proceso: ${blocks1[0].processName} | Método: ${blocks1[0].classificationMethod}`);

// --- Caso 2: WhatsApp 2 min después ---
console.log('\n--- CASO 2: WhatsApp 2 min después ---');
const blocks2 = engine.execute([
  createEvent(0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', windowTitle: 'balanza - Excel' }),
  createEvent(2, { processName: 'WhatsApp.exe', windowTitle: 'WhatsApp Web', filePath: null })
]);
const whatsappBlock = blocks2.find(b => b.toolsUsed.includes('WhatsApp.exe'));
console.log(`Cliente heredado: ${whatsappBlock?.clientName} | Método: ${whatsappBlock?.classificationMethod}`);

// --- Caso 3: Interrupción de Cliente B (Caso A) ---
console.log('\n--- CASO 3: Interrupción de Cliente B en medio de A ---');
const blocks3 = engine.execute([
  createEvent(0, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\balanza.xlsx', durationSeconds: 60 }),
  createEvent(1, { filePath: 'Z:\\Clientes\\ACME\\2025\\poliza.xlsx', durationSeconds: 30 }),
  createEvent(2, { filePath: 'Z:\\Clientes\\BS_ECOLOGICO\\2025\\poliza.xlsx', durationSeconds: 45 }),
]);
const bsEcoBlocks = blocks3.filter(b => b.clientId === 'bs_ecologico');
const acmeBlocks = blocks3.filter(b => b.clientId === 'acme');
console.log(`Bloques BS Ecológico: ${bsEcoBlocks.length} | Tiempo total A: ${bsEcoBlocks.reduce((a, b) => a + b.totalSeconds, 0)}s (esperado: 105s)`);
console.log(`Bloques ACME (intruso): ${acmeBlocks.length} | Tiempo: ${acmeBlocks.reduce((a, b) => a + b.totalSeconds, 0)}s`);

// --- Caso 4: Nóminas → Impuestos ---
console.log('\n--- CASO 4: Mismo cliente, cambia de Nóminas a Impuestos ---');
const blocks4 = engine.execute([
  createEvent(0, { processName: 'AspelNOI.exe', windowTitle: 'NOI - BSECO1', filePath: null, durationSeconds: 60 }),
  createEvent(1, { processName: 'chrome.exe', browserUrl: 'https://sat.gob.mx', browserTabTitle: 'Declaración', windowTitle: 'Declaración - Chrome', filePath: null, durationSeconds: 60 }),
]);
console.log(`Bloques totales: ${blocks4.length} (esperado: 2)`);
blocks4.forEach((b, i) => {
  console.log(`  Bloque ${i + 1}: Cliente: ${b.clientName} | Proceso: ${b.processName} | Tiempo: ${b.totalSeconds}s`);
});