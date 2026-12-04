import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import {
  findWhatsAppUid,
  getRemoteAgentControl,
  parseWhatsAppCommand,
  phoneLinkId,
  processWhatsAppMessage,
} from '../src/services/whatsappService';

type DocumentData = Record<string, unknown>;

class MemorySnapshot {
  constructor(private readonly value: DocumentData | undefined) {}
  get exists(): boolean { return this.value !== undefined; }
  data(): DocumentData | undefined { return this.value; }
  get(field: string): unknown { return this.value?.[field]; }
}

class MemoryDocument {
  constructor(
    private readonly db: MemoryFirestore,
    readonly collectionName: string,
    readonly id: string,
  ) {}
  async get(): Promise<MemorySnapshot> { return new MemorySnapshot(this.db.read(this.collectionName, this.id)); }
}

class MemoryCollection {
  constructor(private readonly db: MemoryFirestore, private readonly name: string) {}
  doc(id: string): MemoryDocument { return new MemoryDocument(this.db, this.name, id); }
}

class MemoryTransaction {
  constructor(private readonly db: MemoryFirestore) {}
  async get(ref: MemoryDocument): Promise<MemorySnapshot> { return ref.get(); }
  set(ref: MemoryDocument, value: DocumentData): this { this.db.write(ref, value); return this; }
  create(ref: MemoryDocument, value: DocumentData): this {
    if (this.db.read(ref.collectionName, ref.id) !== undefined) throw new Error(`Document already exists: ${ref.id}`);
    this.db.write(ref, value);
    return this;
  }
  update(ref: MemoryDocument, value: DocumentData): this {
    const previous = this.db.read(ref.collectionName, ref.id);
    if (!previous) throw new Error(`Document does not exist: ${ref.id}`);
    this.db.write(ref, { ...previous, ...value });
    return this;
  }
}

class MemoryFirestore {
  private readonly collections = new Map<string, Map<string, DocumentData>>();
  collection(name: string): MemoryCollection { return new MemoryCollection(this, name); }
  read(collection: string, id: string): DocumentData | undefined { return this.collections.get(collection)?.get(id); }
  write(ref: MemoryDocument, value: DocumentData): void {
    let documents = this.collections.get(ref.collectionName);
    if (!documents) { documents = new Map(); this.collections.set(ref.collectionName, documents); }
    documents.set(ref.id, value);
  }
  async runTransaction<T>(callback: (transaction: MemoryTransaction) => Promise<T>): Promise<T> {
    return callback(new MemoryTransaction(this));
  }
  count(collection: string): number { return this.collections.get(collection)?.size ?? 0; }
}

function metaMessage(id: string, text: string, at: Date) {
  return { id, from: '5215551234567', timestamp: Math.floor(at.getTime() / 1000).toString(), text };
}

describe('WhatsApp agent control', () => {
  it('parses the supported commands and remote/in-person meeting details', () => {
    expect(parseWhatsAppCommand('PAUSA llamada urgente')).toEqual({ kind: 'pause', reason: 'llamada urgente' });
    expect(parseWhatsAppCommand('FUERA cli-1 proc-1 | Visita al SAT')).toEqual({
      kind: 'outside', clientId: 'cli-1', processId: 'proc-1', description: 'Visita al SAT',
    });
    expect(parseWhatsAppCommand('REGRESO')).toEqual({ kind: 'return' });
    expect(parseWhatsAppCommand('ESTADO')).toEqual({ kind: 'status' });
    expect(parseWhatsAppCommand('REUNIÓN cli-1 proc-1 remota | Revisión de nómina | Google Meet | María López')).toEqual({
      kind: 'start_meeting', clientId: 'cli-1', processId: 'proc-1', modality: 'remote',
      description: 'Revisión de nómina', medium: 'Google Meet', contact: 'María López',
    });
    expect(parseWhatsAppCommand('REUNION cli-1 proc-1 presencial | Firma de documentos')).toMatchObject({
      kind: 'start_meeting', modality: 'in_person', medium: null, contact: null,
    });
    expect(parseWhatsAppCommand('comando desconocido')).toEqual({ kind: 'unknown' });
  });

  it('pauses, deduplicates a repeated Meta message, and resumes on REGRESO', async () => {
    const db = new MemoryFirestore();
    const start = new Date(Date.now() - 120_000);
    const pause = metaMessage('wamid-pause-1', 'PAUSA llamada urgente', start);

    const firstReply = await processWhatsAppMessage(db as unknown as Firestore, 'user-1', pause);
    const duplicateReply = await processWhatsAppMessage(db as unknown as Firestore, 'user-1', pause);
    expect(duplicateReply).toBe(firstReply);
    expect(db.count('whatsappMessages')).toBe(1);
    expect(db.count('activityControlIntervals')).toBe(1);
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({
      paused: true, mode: 'paused', reason: 'llamada urgente',
    });

    const returnAt = new Date(start.getTime() + 90_000);
    await processWhatsAppMessage(db as unknown as Firestore, 'user-1', metaMessage('wamid-return-1', 'REGRESO', returnAt));
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({ paused: false, mode: 'active' });
    const metaReturnTime = new Date(Math.floor(returnAt.getTime() / 1000) * 1000).toISOString();
    expect(db.read('activityControlIntervals', 'wamid-pause-1')).toMatchObject({ status: 'closed', endedAtUtc: metaReturnTime });
  });

  it('records a linked outside activity as a pending client/process block at return', async () => {
    const db = new MemoryFirestore();
    db.write(db.collection('clients').doc('cli-1'), { name: 'Cliente 1', isActive: true });
    db.write(db.collection('processCatalog').doc('proc-1'), { name: 'Constancias', isActive: true });
    const start = new Date(Date.now() - 180_000);

    await processWhatsAppMessage(db as unknown as Firestore, 'user-1', metaMessage('wamid-outside-1', 'FUERA cli-1 proc-1 | Visita al SAT', start));
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({ paused: true, mode: 'outside' });

    const returnAt = new Date(start.getTime() + 120_000);
    const reply = await processWhatsAppMessage(db as unknown as Firestore, 'user-1', metaMessage('wamid-return-2', 'REGRESO', returnAt));
    const block = db.read('dailyBlocks', 'blk_wa_wamid-return-2');
    expect(reply).toContain('bloque pendiente');
    expect(block).toMatchObject({
      clientId: 'cli-1', clientName: 'Cliente 1', processId: 'proc-1', processName: 'Constancias',
      status: 'pending', totalSeconds: 120, toolsUsed: ['WhatsApp'], notes: 'Visita al SAT',
    });
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({ paused: false, mode: 'active' });
  });

  it('pauses for a remote meeting, records its client/contact, and resumes on FIN REUNION', async () => {
    const db = new MemoryFirestore();
    db.write(db.collection('clients').doc('cli-1'), { name: 'Cliente 1', isActive: true });
    db.write(db.collection('processCatalog').doc('proc-1'), { name: 'Nómina', isActive: true });
    const start = new Date(Date.now() - 180_000);

    await processWhatsAppMessage(db as unknown as Firestore, 'user-1', metaMessage(
      'wamid-meeting-1', 'REUNIÓN cli-1 proc-1 remota | Revisión de nómina | Google Meet | María López', start,
    ));
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({ paused: true, mode: 'meeting' });

    const end = new Date(start.getTime() + 120_000);
    const reply = await processWhatsAppMessage(db as unknown as Firestore, 'user-1', metaMessage('wamid-meeting-end-1', 'FIN REUNION', end));
    const block = db.read('dailyBlocks', 'blk_meeting_user-1_wamid-meeting-1');
    expect(reply).toContain('Reunión cerrada');
    expect(block).toMatchObject({
      clientId: 'cli-1', processId: 'proc-1', status: 'pending', totalSeconds: 120,
      activityDetails: { kind: 'meeting', modality: 'remote', medium: 'Google Meet', contact: 'María López' },
    });
    expect(await getRemoteAgentControl(db as unknown as Firestore, 'user-1')).toMatchObject({ paused: false, mode: 'active' });
  });

  it('links a phone after normalizing its country-code number', async () => {
    const db = new MemoryFirestore();
    const linkId = phoneLinkId('+52 1555-123-4567');
    db.write(db.collection('whatsappPhoneLinks').doc(linkId), { uid: 'user-1' });
    expect(await findWhatsAppUid(db as unknown as Firestore, '+52 1555-123-4567')).toBe('user-1');
    expect(await findWhatsAppUid(db as unknown as Firestore, '5215559990000')).toBeNull();
  });
});
