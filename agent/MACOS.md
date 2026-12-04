# Agente local en macOS

El agente comparte con Windows el contrato de eventos, SQLCipher, el outbox y el transporte HTTP. En macOS la captura usa Core Graphics para inactividad/bloqueo y AppleScript/System Events para consultar app, ventana, URL y ruta.

## Requisitos

- Una versión de macOS compatible con .NET 8 NativeAOT.
- .NET 8 SDK y Xcode Command Line Tools para publicar NativeAOT.
- Chrome, Edge, Safari, Microsoft Excel y Finder usan las reglas de lectura que reconoce el agente; otras apps siguen registrando nombre y título cuando macOS permite consultarlos.
- Ejecutar el agente dentro de la sesión gráfica iniciada del usuario, no como daemon sin sesión.

## Publicar

El RID depende del procesador de la Mac:

```bash
dotnet publish agent/LocalAgent.csproj -c Release -r osx-arm64 -o agent/bin/Release/osx-arm64
# Para Macs Intel:
dotnet publish agent/LocalAgent.csproj -c Release -r osx-x64 -o agent/bin/Release/osx-x64
```

Inicia Auth, Firestore y Functions Emulator, ejecuta el seed de `backend/` y configura el agente:

```bash
bash scripts/configure-agent-emulator.sh
```

El seed agrega la ruta `~/Clients/DEMO_ALFA` del usuario que ejecuta Node en `folderPaths`. Crea esa carpeta y abre desde Excel un libro guardado ahí para comprobar la clasificación Nivel 1.

Después abre Terminal y ejecuta el binario publicado:

```bash
"$PWD/agent/bin/Release/osx-arm64/ProTime.LocalAgent"
```

En una Mac Intel usa la carpeta `osx-x64`.

## Permisos de macOS

Al iniciar por primera vez, macOS puede pedir permiso para consultar la app activa y automatizar las aplicaciones soportadas. En **System Settings → Privacy & Security** concede **Accessibility** y **Automation** a la identidad que macOS muestre para el agente/Terminal. Permite controlar System Events, Finder, Excel y el navegador usado en la demo. Si se deniegan, el agente sigue pudiendo guardar eventos, pero URL, título o ruta pueden quedar vacíos.

La llave de SQLCipher se guarda en el Llavero de inicio de sesión del usuario. La base local queda bajo `~/Library/Application Support/ProTime/Agent/`.

## Límites por plataforma

- En macOS se detectan bloqueo de pantalla e inactividad; el concepto de desconexión de sesión RDP de Windows no aplica a una Mac local.
- El acceso a título, URL y ruta depende de permisos y de que la app exponga esos datos mediante Apple Events/Accesibilidad. Libros de Excel sin guardar no tienen una ruta local.
- La lectura del estado de bloqueo y las automatizaciones deben validarse en cada versión soportada de macOS y con los permisos concedidos.
- `PROTIME_SYNC_URL` permite cambiar el destino antes de crear `config.json`. El script de demo configura el endpoint local de Firebase Emulator.
