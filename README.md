# Pro Time

Time tracking module for RDP workstations. Shared wire types live in `contracts/`; the Windows agent sends batches to the Firebase HTTPS function `ingestActivityEvents`.

## Local Firebase Emulator

Requirements: Node.js 20, Firebase CLI, and .NET 8 SDK with the Windows NativeAOT C++ workload/toolchain installed.

```powershell
cd backend
npm install
npm run build
cd ..
firebase emulators:start --only auth,functions,firestore
```

The emulator uses project `demo-pro-time`. Its ingest endpoint is `http://127.0.0.1:5001/demo-pro-time/us-central1/ingestActivityEvents`. Emulator mode accepts unauthenticated batches for local development; deployed mode requires a Firebase ID token whose UID matches `userId`.

Publish the NativeAOT agent and its UI Automation sidecar from a Windows x64 developer prompt. UI Automation uses the Windows desktop framework, which is not NativeAOT-compatible, so it runs in a small companion process. The outbox, capture hooks, aggregation, and sync loop are the NativeAOT executable.

```powershell
cd Agent
dotnet publish -c Release -r win-x64
dotnet publish UrlReader/UrlReader.csproj -c Release -r win-x64 --self-contained -o bin/Release/net8.0-windows/win-x64/publish/UrlReader
```

On first start, the agent creates `%LOCALAPPDATA%\ProTime\Agent\config.json`. Set `UserId` to a Firebase UID, `SyncUrl` to the endpoint above, `IdleThresholdSeconds` from 180 to 600, and `SamplingIntervalSeconds` to the desired interval. The `UrlReader` directory must sit beside the native executable; `BrowserUrlReaderPath` in the config points to it. The encrypted SQLCipher outbox (`outbox.sqlite`) and a DPAPI-protected per-user key (`outbox.sqlite.key`) are stored beside this file. Do not copy the key file to another Windows user or machine.

The agent records foreground process/window metadata and browser URLs for Chrome, Edge, and IE. It does not capture screenshots, keystrokes, or application form contents. Duration stays in one active in-memory window block and is checkpointed at window changes or at 60-second intervals. Lock, disconnect, idle, unlock, and reconnect boundaries are emitted as contract events. A return popup appears after idle or RDP pause. Confirmed event IDs are removed after the server accepts them; offline or rejected events stay queued, with retries backed off to 30 seconds.

## Manual smoke check

1. Open Excel and Chrome and leave the agent running for five minutes. Measure the steady-state ProTime process memory in Task Manager; the target is under 35 MB. Confirm there is one active in-memory window block and at most minute-sized outbox checkpoints, never one database row per sampling tick.
2. Set `IdleThresholdSeconds` to 180 for the check. Leave the mouse idle until the threshold is reached, then move it; verify the active duration pauses and the return popup appears. Repeat with Win+L and an RDP disconnect/reconnect.
3. Since the Functions Emulator is on `127.0.0.1`, disconnecting the PC's internet alone does not make that local endpoint offline. For this check, point `SyncUrl` at `http://127.0.0.1:5999/unavailable`, restart the agent, and work for one minute. Stop the agent (it checkpoints the current block), then verify the local `outbox.sqlite` contains the queued event. With a standard SQLite CLI and no key, `sqlite3 "$env:LOCALAPPDATA\ProTime\Agent\outbox.sqlite" "SELECT * FROM outbox;"` should fail with `file is not a database`. Restore the emulator URL and restart the agent; verify Firestore receives the batch and the local queue empties.

The emulator's current function stores raw `ActivityEvent` documents. Daily block classification and reconciliation are separate engine work and are not performed by this ingest endpoint yet.
