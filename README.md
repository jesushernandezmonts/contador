# Contador — tracer y plataforma contable

Este repositorio reúne dos componentes que se ejecutan y despliegan por separado:

- `agent/`: agente local de captura para Windows.
- `Contability_Project/`: plataforma web React/Vite y Cloud Functions de Firebase.

La integración no inicia el agente desde el navegador. El agente debe ejecutarse
por separado en cada equipo autorizado.

## Ejecutar Contability

Desde PowerShell, en la carpeta de la aplicación:

```powershell
Set-Location .\Contability_Project
npm ci
Copy-Item .env.example .env
# Completa .env con la configuración Firebase del entorno de desarrollo.
npm run dev
```

Para validar la aplicación y sus Cloud Functions:

```powershell
npm run build
npm --prefix functions ci
npm --prefix functions run build
```

Consulta [`Contability_Project/README.md`](./Contability_Project/README.md) para
la configuración detallada de Firebase. No agregues `.env`, credenciales ni
datos locales al control de versiones.
