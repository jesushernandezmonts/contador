# Guion de demo en vivo: Agente RDP → Bandeja

## Preparación

1. Confirma que el usuario de Windows tiene mapeada la unidad `Z:` y que existe `Z:\Clientes\DEMO_ALFA`. Si la demo usa otra ruta, cambia `folderPaths` del cliente `client-demo-alfa` en `backend/scripts/seed.ts` para que coincida.
2. En una terminal desde la raíz del repo, inicia Auth, Firestore y Functions:
   ```powershell
   npx --prefix backend firebase emulators:start --project demo-timetracker --only auth,firestore,functions
   ```
3. En otra terminal, siembra la cuenta y catálogos demo:
   ```powershell
   cd backend
   npm run seed:emulator
   cd ..
   ```
4. Publica el agente nativo y su auxiliar de UI Automation con .NET 8 SDK y el toolchain C++:
   ```powershell
   cd agent
   dotnet publish .\LocalAgent.csproj -c Release -r win-x64
   dotnet publish .\UrlReader\UrlReader.csproj -c Release -r win-x64 --self-contained -o .\bin\Release\net8.0-windows\win-x64\publish\UrlReader
   cd ..
   .\scripts\configure-agent-emulator.ps1
   ```
5. Desde la raíz, habilita el modo de emulador y arranca la Bandeja Web:
   ```powershell
   Copy-Item .env.example .env.local
   npm install
   npm run dev
   ```
6. Abre en Excel un libro guardado bajo `Z:\Clientes\DEMO_ALFA` y ejecuta `agent\bin\Release\net8.0-windows\win-x64\publish\ProTime.LocalAgent.exe` en la misma sesión de Windows.

## Recorrido

1. **Excel / Nivel 1:** deja el libro activo hasta el siguiente checkpoint de 60 segundos. La Bandeja debe mostrar el cliente **Comercializadora Alfa Demo SA de CV**, el proceso que coincida con el título del libro y la clasificación `folder_path`. La evidencia del bloque debe incluir la ruta completa del `.xlsx`.
2. **Chrome:** cambia a Chrome y navega a un sitio sin esquema visible, por ejemplo `sat.gob.mx`. Al siguiente cambio de ventana debe llegar `browserUrl` normalizada como `https://sat.gob.mx`.
3. **Pausa RDP:** pulsa Win+L, espera unos segundos, desbloquea. Comprueba que el tiempo se pausa mientras está bloqueado y que aparece el popup de retorno.
4. **Sin red / reenvío:** el emulador usa loopback, así que desconectar Internet no corta `127.0.0.1`. Para simular la caída del transporte sin detener Firestore, cierra el agente y cambia temporalmente `syncUrl` en `%LOCALAPPDATA%\ProTime\Agent\config.json` a `http://127.0.0.1:5999/unavailable`. Reinicia el agente y trabaja un minuto; detén el agente para guardar el bloque. Restaura la URL exacta `http://127.0.0.1:5001/demo-timetracker/us-central1/ingestActivityEvents`, vuelve a iniciar el agente y confirma que el evento aparece en la Bandeja y que se vacía la cola local.

La web actualiza la bandeja cada cinco segundos. El modo de emulador muestra los bloques reales del agente; los demás paneles y las acciones de conciliación continúan usando el servicio mock.
