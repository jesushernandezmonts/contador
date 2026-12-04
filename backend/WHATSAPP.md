# Control del agente por WhatsApp

El backend ofrece un webhook para WhatsApp Business Platform Cloud API. El teléfono solo envía comandos explícitos; no se captura actividad del móvil. El agente de Windows o macOS consulta el estado remoto `getAgentControl` cada cinco segundos y deja de sumar tiempo cuando el modo es `paused` o `outside`.

## Comandos

- `PAUSA [motivo]`: detiene el conteo hasta recibir `REGRESO`. No crea un bloque cobrable.
- `FUERA <idCliente> <idProceso> | <actividad>`: inicia una salida contabilizable y pausa el agente. Ejemplo con los datos demo: `FUERA client-demo-alfa constancias_32d | Visita al SAT`. Al regresar se crea un bloque manual pendiente en la Bandeja.
- `REGRESO`: cierra la pausa/salida y reanuda el agente. El webhook usa la hora del mensaje de WhatsApp para el intervalo.
- `ESTADO`: informa si el agente está activo o pausado.
- `REUNION <idCliente> <idProceso> remota|presencial | <actividad> [| <medio> | <contacto>]`: inicia una reunión vinculada al cliente y proceso, y pausa la captura automática. Ejemplo: `REUNION client-demo-alfa nominas remota | Revisión de nómina | Google Meet | María López`.
- `FIN REUNION`: cierra la reunión, reanuda el agente y crea el bloque pendiente con el intervalo de los mensajes.

Los ids de cliente y proceso son los ids de documento de Firestore en `clients` y `processCatalog`. El bloque de salida queda pendiente para revisión; si el id no existe, se muestra como sin clasificar.

## Vincular números

Un administrador crea `whatsappPhoneLinks/{sha256}` en Firestore con el campo `uid`. `sha256` es el SHA-256 hexadecimal del teléfono normalizado a solo dígitos, incluyendo código de país (por ejemplo, `521...`). Se puede generar en PowerShell:

```powershell
 $phone = "5215551234567"
 $bytes = [Text.Encoding]::UTF8.GetBytes($phone)
 $sha = [Security.Cryptography.SHA256]::HashData($bytes)
 [Convert]::ToHexString($sha).ToLowerInvariant()
```

No se procesa ningún mensaje de un número que no tenga ese vínculo.

## Meta y Firebase

1. Configura WhatsApp Business Platform Cloud API en Meta y suscribe la app al webhook `messages`.
2. Despliega las funciones y registra `https://<region>-<project>.cloudfunctions.net/whatsappWebhook` como callback. Usa el valor elegido como `WHATSAPP_VERIFY_TOKEN` para verificar el callback.
3. Guarda los secretos requeridos con Firebase CLI:

```powershell
firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN --project <project-id>
firebase functions:secrets:set WHATSAPP_APP_SECRET --project <project-id>
firebase functions:secrets:set WHATSAPP_ACCESS_TOKEN --project <project-id>
firebase functions:secrets:set WHATSAPP_PHONE_NUMBER_ID --project <project-id>
firebase deploy --only functions --project <project-id>
```

`WHATSAPP_APP_SECRET` es el secreto de la app Meta; el webhook valida `X-Hub-Signature-256` sobre el cuerpo original. `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_PHONE_NUMBER_ID` son los datos de Cloud API. La versión Graph predeterminada es `v27.0`; se puede fijar otra compatible mediante `WHATSAPP_GRAPH_API_VERSION` en el entorno de Functions.

4. Configura `FirebaseAuthToken` en el `config.json` del agente para que pueda consultar el callable autenticado `getAgentControl`. El agente conserva el comportamiento local si no tiene token o no puede consultar el backend; al recuperar conexión vuelve a sincronizar el estado remoto.

## Consistencia y límites

Los ids de mensajes entrantes se deduplican. Las muestras que lleguen después se recortan contra los intervalos de pausa/salida, incluso si estuvieron en la outbox offline. El agente consulta el estado remoto cada cinco segundos, así que el cambio no es instantáneo en la laptop: el intervalo del servidor empieza con la hora del mensaje. El teléfono sí necesita conectividad para entregar el comando. Meta puede exigir una plantilla aprobada para mensajes iniciados por el negocio fuera de la ventana de atención; este flujo solo responde a comandos entrantes.

Este webhook no se puede probar con Meta desde el emulador local sin exponerlo mediante una URL pública/túnel y configurar la app. Las credenciales de Meta y el vínculo de teléfonos también son requisitos de despliegue.
