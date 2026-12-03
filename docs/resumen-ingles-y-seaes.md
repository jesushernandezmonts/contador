# Technical Summary & SEAES Criteria (Criterios T3 y T4)

## 1. Technical Summary in English (Criterio T3)

We built an intelligent, privacy-first **Time Tracker & Daily Reconciliation** module tailored for an accounting firm operating over **Windows Server Remote Desktop (RDP)** with legacy desktop software (**Aspel COI, Aspel NOI, Microsoft Excel, PDF viewers**) and tax portals (**SAT, IMSS, INFONAVIT**).

### Architecture & Key Engineering Decisions
- **Lightweight RDP Local Agent (`agent/` — C# / .NET 8 NativeAOT):** Captures foreground window metadata (`SetWinEventHook`, `QueryFullProcessImageName`, `GetWindowText`), browser URLs via **UI Automation** (no browser extension required), OS idle time (`GetLastInputInfo`), and instant pause on RDP lock/disconnect (`WM_WTSSESSION_CHANGE`). Events are buffered in RAM and persisted only to a **DPAPI + SQLCipher** encrypted `outbox.sqlite` every 60 seconds or on window switch, deleting local rows immediately after confirmed sync.
- **Zero-Surveillance Guarantee:** Strictly no screenshots and no keylogging—only window/process metadata.
- **Cascading Classification & Consolidation Engine (`engine/` — TypeScript):** Classifies events in strict priority (**Level 1:** root folder path `Z:\Clientes\...`; **Level 2:** Aspel/portal headers; **Level 3:** client aliases; **Level 4:** 1–5 min temporal inheritance for messaging/email) plus a **Stage 2 learned-rules hook**, grouping activity into `[User + Date + Client + Process]` blocks across five real accounting workflows.
- **Transactional Cloud Backend (`backend/` — Firebase Cloud Functions v2 + Firestore):** Provides idempotent batch ingestion (`batchId`), versioned agent configuration, and atomic `runTransaction` reconciliation (`confirmBlocks`, `reassignBlock`, `mergeBlocks`, `splitBlock`, `adjustBlockTime`, `discardBlock`, `createManualBlock`), mapping confirmed entries to `Contability_Project` (`timeEntries`).
- **Role-Based Security (`security/`) & Reconciliation UI (`src/` — React + TypeScript + Vite):** Enforces UID/role isolation and delivers a keyboard-accessible daily review inbox inspired by the LIA Memory / LemonSuite workflow.

---

## 2. Criterios Transversales SEAES (Criterio T4)

| Criterio SEAES | Evidencia Concreta en el Producto |
|---|---|
| **1. Responsabilidad Social** | Protección estricta de la privacidad laboral y fiscal: **cero capturas de pantalla y cero *keylogger***; solo se procesan metadatos de ventana y rutas con almacenamiento local cifrado (**DPAPI + SQLCipher**). |
| **2. Vanguardia** | Arquitectura híbrida moderna con **C# .NET 8 NativeAOT** en Windows Server RDP, **Firebase Cloud Functions v2** transaccionales e **idempotencia por `batchId`**. |
| **3. Excelencia** | Contratos compartidos tipados 1-a-1 (`contracts/`), motor puro con pruebas unitarias de prioridad (Niveles 1–4) y suite de integración automatizada contra **Firebase Emulators**. |
| **4. Inclusión** | Interfaz web de conciliación con navegación por teclado, estados visuales claros (ámbar para `"Sin clasificar"`) y diseño accesible para distintos perfiles de colaboradores. |
| **5. Innovación Social** | Elimina la carga administrativa de llenar bitácoras manuales en despachos contables, reduciendo errores de costeo y mejorando la calidad de vida operativa del equipo contable. |
