import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

const PROJECT_ID = 'timetracker-hackaton-2026';
const rulesPath = path.resolve(process.cwd(), '../firestore.rules');

describe('Firestore Security Rules - Tests Negativos y Roles', () => {
  let testEnv;

  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: fs.readFileSync(rulesPath, 'utf8'),
        host: '127.0.0.1',
        port: 8080,
      },
    });

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'users/opA'), { role: 'OPERATOR' });
      await setDoc(doc(db, 'users/opB'), { role: 'OPERATOR' });
      await setDoc(doc(db, 'users/sup1'), { role: 'SUPERVISOR' });
      await setDoc(doc(db, 'users/adm1'), { role: 'ADMIN' });

      await setDoc(doc(db, 'activities/actB1'), {
        userId: 'opB',
        processName: 'EXCEL.EXE',
        durationSeconds: 600,
      });

      await setDoc(doc(db, 'timeEntries/entryB1'), {
        userId: 'opB',
        sourceFlow: 'LEA_MEMORY',
        status: 'pending',
      });

      await setDoc(doc(db, 'trackerSettings/default'), {
        idleThresholdSeconds: 300,
      });

      await setDoc(doc(db, 'clients/client1'), {
        clientName: 'Cliente Contable 001',
      });
    });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('Rechaza cualquier lectura o escritura sin login', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(getDoc(doc(unauthDb, 'activities/actB1')));
    await assertFails(getDoc(doc(unauthDb, 'timeEntries/entryB1')));
    await assertFails(getDoc(doc(unauthDb, 'trackerSettings/default')));
    await assertFails(getDoc(doc(unauthDb, 'clients/client1')));
    await assertFails(
      setDoc(doc(unauthDb, 'activities/actAnon'), {
        userId: 'anon',
        durationSeconds: 60,
      })
    );
    await assertFails(
      setDoc(doc(unauthDb, 'timeEntries/entryAnon'), {
        userId: 'anon',
        sourceFlow: 'LEA_MEMORY',
      })
    );
  });

  it('Operador A no puede leer ni editar actividades o entradas de Operador B', async () => {
    const opADb = testEnv.authenticatedContext('opA').firestore();

    await assertFails(getDoc(doc(opADb, 'activities/actB1')));
    await assertFails(updateDoc(doc(opADb, 'activities/actB1'), { durationSeconds: 10 }));
    await assertFails(getDoc(doc(opADb, 'timeEntries/entryB1')));
    await assertFails(updateDoc(doc(opADb, 'timeEntries/entryB1'), { status: 'confirmed' }));

    // Operador A sí puede gestionar su propia actividad
    await assertSucceeds(
      setDoc(doc(opADb, 'activities/actA1'), {
        userId: 'opA',
        processName: 'CHROME.EXE',
        durationSeconds: 300,
      })
    );
    await assertSucceeds(
      updateDoc(doc(opADb, 'activities/actA1'), { durationSeconds: 450 })
    );
  });

  it('Nadie desde cliente escribe directo en timeEntries', async () => {
    const opADb = testEnv.authenticatedContext('opA').firestore();
    const supDb = testEnv.authenticatedContext('sup1').firestore();
    const admDb = testEnv.authenticatedContext('adm1').firestore();

    const payload = {
      userId: 'opA',
      sourceFlow: 'LEA_MEMORY',
      status: 'confirmed',
    };

    await assertFails(setDoc(doc(opADb, 'timeEntries/directOp'), payload));
    await assertFails(setDoc(doc(supDb, 'timeEntries/directSup'), payload));
    await assertFails(setDoc(doc(admDb, 'timeEntries/directAdm'), payload));
    await assertFails(updateDoc(doc(admDb, 'timeEntries/entryB1'), { status: 'confirmed' }));

    // Escritura privilegiada (backend / Admin SDK bypass) sí es permitida
    await assertSucceeds(
      testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'timeEntries/backendEntry1'), payload);
      })
    );
  });

  it('Operador no puede editar trackerSettings ni clients; SUPERVISOR y ADMIN sí', async () => {
    const opADb = testEnv.authenticatedContext('opA').firestore();
    const supDb = testEnv.authenticatedContext('sup1').firestore();
    const admDb = testEnv.authenticatedContext('adm1').firestore();

    await assertFails(updateDoc(doc(opADb, 'trackerSettings/default'), { idleThresholdSeconds: 900 }));
    await assertFails(setDoc(doc(opADb, 'clients/clientNew'), { clientName: 'No Permitido' }));
    await assertFails(updateDoc(doc(opADb, 'clients/client1'), { clientName: 'Editado por Op' }));

    await assertSucceeds(updateDoc(doc(supDb, 'trackerSettings/default'), { idleThresholdSeconds: 600 }));
    await assertSucceeds(setDoc(doc(admDb, 'clients/clientNew'), { clientName: 'Cliente Permitido' }));
  });
});