# Seguridad del Módulo Time Tracker (Criterio R3)

## 1. Alcance y Principios de Seguridad
El módulo **Time Tracker** opera para un despacho contable con catálogo de **103 clientes** mediante un agente local en **C# / .NET 8 NativeAOT**, sincronización con la plataforma web existente y **Firebase/Firestore**.

Principios aplicados:
- **Mínimo privilegio y separación de roles (`OPERATOR`, `SUPERVISOR`, `ADMIN`):** validados por identidad (`request.auth.uid`) y rol en Firestore, con bloqueo por defecto (`fail-closed`).
- **Escritura controlada de `timeEntries` (`LEA_MEMORY`):** bloqueada directamente desde cliente para evitar manipulación o confirmación indebida sin pasar por el flujo backend/privilegiado.
- **Privacidad operativa:** el agente no implementa *keylogger* ni captura de pantalla (*screenshots*), y no almacena contraseñas en texto plano.

---

## 2. Análisis de Riesgos y Mitigaciones

| Riesgo | Impacto | Mitigación Implementada |
| :--- | :--- | :--- |
| Acceso o modificación cruzada entre operadores | Alto | Reglas de Firestore condicionadas a `resource.data.userId == request.auth.uid` y `request.resource.data.userId == request.auth.uid`. |
| Alteración de catálogos (`clients`, `processCatalog`) o umbrales (`trackerSettings`) por operadores | Alto | Escritura restringida a `SUPERVISOR` y `ADMIN`; `OPERATOR` solo tiene lectura. |
| Inserción/edición directa de `timeEntries` desde cliente | Alto | `allow create, update, delete: if false;` para clientes; solo escritura privilegiada/backend. |
| Extracción de cola *offline* en disco si se compromete el equipo | Alto | Base local `.sqlite` cifrada con **SQLCipher** y clave protegida por **DPAPI (`CurrentUser`)** en `%LOCALAPPDATA%`. |
| Fuga de rutas locales, URLs o RFCs de clientes en *logs* | Medio | Sanitización de *logs* antes de emitir o persistir mensajes, y limpieza de buffers sensibles en memoria (`CryptographicOperations.ZeroMemory`). |
| Exposición o abuso de acceso remoto por RDP en estaciones de trabajo | Alto | Endurecimiento de RDP a nivel de sistema/red (NLA, red corporativa/VPN, bloqueo de fuerza bruta y sesiones mínimas necesarias). |

---

## 3. Cifrado Local: DPAPI y SQLCipher (.NET 8 NativeAOT)
- **Protección de llave con DPAPI:** la clave simétrica de cifrado de la base local se cifra con `ProtectedData.Protect(..., DataProtectionScope.CurrentUser)` y se almacena bajo `%LOCALAPPDATA%\TimeTrackerAgent\security\`. Queda vinculada al perfil de Windows del usuario actual.
- **Cifrado de base de datos con SQLCipher:** la cola *offline* `.sqlite` se abre usando la llave descifrada en memoria; sin la clave correcta, el archivo resulta ilegible desde visores externos.
- **Limpieza de memoria:** los arreglos de bytes con claves o datos sensibles se limpian con `CryptographicOperations.ZeroMemory(...)` tras su uso, evitando patrones incompatibles con **NativeAOT**.

---

## 4. Hardening de RDP (Escritorio Remoto)
Para reducir la superficie de ataque en equipos Windows donde corre el agente o se accede a entornos del despacho:
1. **Autenticación a nivel de red (NLA):** exigir NLA para que el usuario se autentique antes de establecer sesión RDP.
2. **Restricción de red y puerto:** exponer RDP únicamente en red local/VPN segmentada (nunca directo a Internet) y restringir IPs origen mediante firewall.
3. **Políticas de cuenta y bloqueo:** aplicar contraseñas robustas, bloqueo ante intentos fallidos y tiempo de espera/cierre de sesión inactiva.
4. **Principio de menor privilegio:** limitar quiénes pertenecen a *Remote Desktop Users* y evitar cuentas administrativas compartidas.

---

## 5. Bitácoras y Auditoría
- **Sanitización obligatoria:** los *logs* del agente deben enmascarar rutas de archivos/red, URLs y RFCs antes de escribirse o enviarse.
- **Prohibición de datos sensibles:** nunca registrar contraseñas, *tokens* en claro, pulsaciones de teclado ni capturas de pantalla.
- **Trazabilidad de eventos de seguridad:** registrar intentos de autenticación/sincronización, errores de apertura/cifrado de cola *offline* y cambios administrativos en catálogos/configuración.

---

## 6. Pruebas de Verificación
1. **Reglas de Firestore (`@firebase/rules-unit-testing` en Emulator):** ejecutar `npm test` en `security/tests/` verificando rechazo sin login, aislamiento entre `Operador A` y `Operador B`, bloqueo de escritura directa en `timeEntries` y restricción de `trackerSettings`/`clients` para `OPERATOR`.
2. **Auditoría de agente y `.sqlite`:** comprobar que el archivo `.sqlite` no se puede leer sin clave en un visor externo, que no existen *keylogger*, *screenshots* ni contraseñas en código/logs, y que las rutas/URLs/RFCs salen sanitizadas.