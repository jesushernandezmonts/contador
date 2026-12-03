# Time Tracker Backend (Firebase Cloud Functions v2 + Emulators)

## Prerequisites
- **Node.js 22**
- **JDK 21** (required by the Firestore Emulator)

### Windows Java Fix (`exit code 3221226505`)
If `firebase emulators:start` fails because Oracle's `javapath\java.exe` stub crashes with exit code `3221226505`, point `JAVA_HOME` and prepend JDK 21 to `PATH` in PowerShell before running emulators:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-21'
$env:PATH = "C:\Program Files\Java\jdk-21\bin;$env:PATH"
```

## Install & Build
```bash
cd backend
npm install
npm run build
```

## Start Emulators & Seed Demo Data
1. From the **repository root**, start Auth (`9099`), Firestore (`8080`), Functions (`5001`), and Emulator UI (`4000`):
```bash
npx --prefix backend firebase emulators:start --project demo-timetracker --only auth,firestore,functions
```

2. In a second terminal, populate mock users (`OPERATOR` / `ADMIN`), the 5 accounting processes, 3 active clients, `trackerSettings` (`300s`), and 5 `pending` `DailyBlock` samples:
```bash
cd backend
npm run seed:emulator
```

### Seeded Emulator Accounts
- **Operator (`accountant` / `OPERATOR`):** `operator.demo@mock.local` / `DemoPassword123!` (`uid: seed-operator-01`)
- **Admin (`admin` / `ADMIN`):** `admin.demo@mock.local` / `DemoPassword123!` (`uid: seed-admin-01`)

## Run Integration Tests Against Emulators
```bash
cd backend
npm run test:emulator
```

## Available Callable Functions (`onCall` v2)
- `ingestActivityBatch`
- `getAgentConfig`
- `confirmBlocks`
- `reassignBlock`
- `mergeBlocks`
- `splitBlock`
- `adjustBlockTime`
- `discardBlock`
- `createManualBlock`
