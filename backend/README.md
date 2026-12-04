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

## Live RDP Agent to Web Inbox (Windows)

The agent sends authenticated event batches to `http://127.0.0.1:5001/demo-timetracker/us-central1/ingestActivityEvents`. The backend consolidates active samples into `dailyBlocks`; the Vite inbox can read those real blocks while the emulator switch is enabled.

1. In terminal 1, start the Auth, Firestore, and Functions emulators from the repository root:
   ```powershell
   npx --prefix backend firebase emulators:start --project demo-timetracker --only auth,firestore,functions
   ```
2. In terminal 2, seed the demo operator and catalogs:
   ```powershell
   cd backend
   npm run seed:emulator
   cd ..
   ```
3. In terminal 3, publish the agent and its UI Automation sidecar using the .NET 8 SDK and Windows C++ build tools:
   ```powershell
   cd agent
   dotnet publish .\LocalAgent.csproj -c Release -r win-x64
   dotnet publish .\UrlReader\UrlReader.csproj -c Release -r win-x64 --self-contained -o .\bin\Release\net8.0-windows\win-x64\publish\UrlReader
   cd ..
   .\scripts\configure-agent-emulator.ps1
   ```
4. At the repository root, make the emulator-backed web mode active and start Vite:
   ```powershell
   Copy-Item .env.example .env.local
   npm install
   npm run dev
   ```
   The web inbox signs in to the seeded emulator operator and polls `getDailyBlocks` every five seconds. It shows real agent blocks; non-block panels and reconciliation mutations remain local mocks in this integration mode.
5. Run `agent\bin\Release\net8.0-windows\win-x64\publish\ProTime.LocalAgent.exe`, switch among Excel, NOI, and Chrome, and leave an active window open for at least one 60-second checkpoint. The resulting block should appear in **Bandeja Diaria** without reloading the page.

The local agent config stores a short-lived Firebase Emulator ID token in `%LOCALAPPDATA%\ProTime\Agent\config.json`; the setup script uses only the seeded emulator account, never a production credential. Rerun the setup script and restart the agent after the token expires.

The ingest path now checks Excel/Explorer `filePath` values against active clients' `folderPaths` and marks matching blocks with `classificationMethod: folder_path`. The seeded Alfa route is `Z:\Clientes\DEMO_ALFA`; open the demo workbook from that mapped folder to exercise Level 1. The full live flow, including Chrome, Win+L, and an offline queue replay, is documented in [`agent/DEMO-LIVE.md`](../agent/DEMO-LIVE.md).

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
