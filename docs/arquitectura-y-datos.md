# Requisitos, Arquitectura y Modelo de Datos (Criterio D1)

## 1. Requisitos Priorizados e Historias de Usuario

| Prioridad | Historia de Usuario | Criterio de Aceptación |
|---|---|---|
| **P0** | Como **Contador (OPERATOR)**, quiero que el agente capture mi actividad en Excel, Aspel COI/NOI, PDF y navegadores dentro de mi sesión RDP **sin capturas de pantalla ni *keylogger***, para no perder horas facturables. | Solo captura `processName`, `windowTitle`, `filePath`, `browserUrl` e `idleSeconds`. |
| **P0** | Como **Contador**, quiero que los cambios rápidos de ventana se consoliden en **un solo bloque** `[Usuario] + [Fecha] + [Cliente] + [Proceso]`, para revisar de 8 a 15 bloques limpios al día. | Agrupa automáticamente y separa interrupciones de otro cliente (Caso A) o proceso (Caso B). |
| **P0** | Como **Contador**, quiero conciliar mis bloques diarios (**Confirmar, Reasignar, Fusionar, Dividir, Editar con motivo, Descartar, + Manual**) antes de impactar reportes. | Solo `confirmBlocks` escribe en `timeEntries` (`Contability_Project`) de forma atómica. |
| **P1** | Como **Administrador (ADMIN)**, quiero configurar rutas de carpeta, alias por cliente y el umbral de inactividad (3–10 min). | `getAgentConfig` entrega catálogos versionados y ligeros al agente RDP. |

## 2. Justificación de Arquitectura: C# .NET 8 NativeAOT vs. Electron

En el servidor Windows Server por Escritorio Remoto (RDP) operan múltiples contadores de forma simultánea ejecutando **Aspel COI/NOI** y **Microsoft Excel**:
- **Por qué NO Electron:** cada instancia de Chromium consume ~150–300 MB de RAM y genera caché pesada en disco, saturando la memoria compartida del servidor RDP.
- **Por qué C# / .NET 8 NativeAOT + React/TS + Firebase:**
  - El agente compilado nativamente (`PublishAot=true`) consume mínima RAM, accede directo a **Win32 (`SetWinEventHook`, `GetLastInputInfo`, `WM_WTSSESSION_CHANGE`)**, **UI Automation** y **DPAPI + SQLCipher**.
  - El núcleo de clasificación (`engine/`) es lógica pura en TypeScript reutilizada por **Cloud Functions v2 (`backend/`)**.
  - La Bandeja de Conciliación en **React + TypeScript + Vite** se integra limpiamente con **Firebase Auth, Firestore y Cloud Functions**.

## 3. Diagrama de Arquitectura del Sistema

```mermaid
flowchart LR
  subgraph RDP["Windows Server (Sesión RDP)"]
    A["Agente C# .NET 8 NativeAOT<br/>(Win32 + UIA + RDP Events)"] -->|"Buffer RAM + Flush 60s"| B[("outbox.sqlite<br/>SQLCipher + DPAPI")]
  end

  subgraph CLOUD["Firebase Cloud / Emulators"]
    C["Cloud Functions v2<br/>ingestActivityEvents / onCall"] --> D["Motor de Clasificación<br/>(engine/: Niveles 1-4 + Englobe)"]
    D --> E[("Firestore<br/>dailyBlocks / clients / timeEntries")]
    F["Firebase Auth<br/>(OPERATOR / ADMIN)"] --> C
  end

  subgraph WEB["Frontend React + TS + Vite"]
    G["Bandeja de Conciliación Diaria<br/>(Confirmar, Reasignar, Fusionar, Dividir)"]
  end

  B -->|"HTTPS POST + Bearer Token<br/>(Idempotente por batchId)"| C
  G <-->|"httpsCallable + Auth"| C
  G <-->|"Lectura controlada por Rules"| E
```

## 4. Diagrama Entidad–Relación (Modelo de Datos)

```mermaid
erDiagram
  APP_USER ||--o{ DAILY_BLOCK : "genera"
  APP_USER ||--o{ TIME_ENTRY : "confirma"
  CLIENT ||--o{ CLIENT_RULE : "define"
  CLIENT ||--o{ DAILY_BLOCK : "clasifica"
  CLIENT ||--o{ TIME_ENTRY : "imputa"
  PROCESS_CATALOG ||--o{ DAILY_BLOCK : "categoriza"
  PROCESS_CATALOG ||--o{ TIME_ENTRY : "categoriza"
  DAILY_BLOCK ||--o| TIME_ENTRY : "consolida_en"

  APP_USER {
    string id PK
    string email
    string role
    boolean isActive
  }
  CLIENT {
    string id PK
    string name
    string rfc
    string[] folderPaths
    string[] aliases
  }
  PROCESS_CATALOG {
    string id PK
    string name
    string[] processNames
    string[] titleKeywords
  }
  DAILY_BLOCK {
    string id PK
    string userId FK
    string dateKey
    string clientId FK
    string processId FK
    string status
    string origin
    int totalSeconds
  }
  TIME_ENTRY {
    string id PK
    string userId FK
    string clientId FK
    string projectId
    string taskId
    int duration
    string type
    string status
  }
```
