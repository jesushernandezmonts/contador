# Diseño de Infraestructura de Red y Continuidad (Criterio R1)

## 1. Topología Lógica y Física

```mermaid
flowchart TB
  subgraph LAN_DESPACHO["Red Local del Despacho (VLAN 10 - Operación Contable)"]
    PC1["Estación Contador 1"]
    PC2["Estación Contador 2"]
  end

  subgraph DMZ_SERVERS["VLAN 20 - Servidores Aplicativos"]
    RDP_SRV["Windows Server RDP<br/>(Aspel COI/NOI + Excel + Agente C# NativeAOT)"]
    NAS["Servidor de Archivos (Z:\Clientes\...)"]
    RDP_SRV <-->|"SMB3 cifrado"| NAS
  end

  subgraph CLOUD_FIREBASE["Nube Segura (Google Cloud / Firebase)"]
    AUTH["Firebase Auth (JWT / Bearer)"]
    FN["Cloud Functions v2 (HTTPS TLS 1.3)"]
    FS["Cloud Firestore (Reglas por UID/Rol)"]
  end

  PC1 -->|"RDP (TCP 3389 sobre VPN/LAN)"| RDP_SRV
  PC2 -->|"RDP (TCP 3389 sobre VPN/LAN)"| RDP_SRV
  RDP_SRV -->|"HTTPS Saliente (443)"| FN
  FN --> FS
  PC1 -->|"HTTPS (443) Bandeja Web"| FN
  PC1 -->|"HTTPS (443) Auth"| AUTH
```

## 2. Plan de Direccionamiento y Segmentación (VLANs Sugeridas)

| Segmento / VLAN | Subred Sugerida | Propósito | Política de Acceso |
|---|---|---|---|
| **VLAN 10 — Operación** | `10.10.10.0/24` | Estaciones de trabajo de contadores | Acceso solo a RDP (`3389`) y HTTPS (`443`) hacia la Bandeja Web. |
| **VLAN 20 — Servidores** | `10.10.20.0/24` | Windows Server RDP (Aspel NOI/COI) y NAS (`Z:\`) | Aislado de acceso directo externo; salida HTTPS (`443`) únicamente a Firebase. |
| **VLAN 99 — Administración** | `10.10.99.0/24` | Gestión de TI, bitácoras y respaldos | Acceso restringido por firewall y MFA. |

## 3. Análisis Costo–Beneficio (On-Premise vs. Híbrido Nube), Escalabilidad y Redundancia

- **Modelo Híbrido elegido:** mantiene **Aspel COI/NOI y carpetas de clientes on-premise** (sin migrar software contable legado ni exponer archivos fiscales en la nube), mientras delega **autenticación, clasificación y conciliación en Firebase** (pago por uso, sin servidores web propios que administrar).
- **Resiliencia y Continuidad:** si cae la conexión a internet del despacho, el Agente C# encola los eventos en `outbox.sqlite` (cifrado con **SQLCipher + DPAPI**) y sincroniza de forma idempotente (`batchId`) al restablecerse la red, eliminando la cola local tras confirmación.
- **Escalabilidad en RDP:** al usar **NativeAOT** con *buffer* en RAM (*flush* cada 60 s o cambio de ventana), soporta decenas de sesiones RDP concurrentes sin degradar Aspel NOI.
