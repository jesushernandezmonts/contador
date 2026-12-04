param(
  [Parameter(Mandatory = $true)]
  [string]$AgentPublishDir,
  [string]$AuthEmulatorUrl = 'http://127.0.0.1:9099',
  [string]$FunctionsEmulatorUrl = 'http://127.0.0.1:5001',
  [string]$ProjectId = 'demo-contability-test'
)

$ErrorActionPreference = 'Stop'
$resolvedAgentDir = (Resolve-Path -LiteralPath $AgentPublishDir).Path
$agentExe = Join-Path $resolvedAgentDir 'ProTime.LocalAgent.exe'
$urlReaderExe = Join-Path $resolvedAgentDir 'UrlReader\ProTime.UrlReader.exe'

if (-not (Test-Path -LiteralPath $agentExe)) {
  throw "No se encontró ProTime.LocalAgent.exe en '$resolvedAgentDir'."
}
if (-not (Test-Path -LiteralPath $urlReaderExe)) {
  throw "No se encontró el auxiliar UrlReader en '$urlReaderExe'."
}

$authEndpoint = "$($AuthEmulatorUrl.TrimEnd('/'))/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key"
$authBody = @{
  email = 'seed-op-1@demo.test'
  password = 'Prueba123!'
  returnSecureToken = $true
} | ConvertTo-Json
$auth = Invoke-RestMethod `
  -Method Post `
  -Uri $authEndpoint `
  -ContentType 'application/json' `
  -Body $authBody

if ($auth.localId -ne 'seed-op-1' -or -not $auth.idToken) {
  throw 'La cuenta demo no coincide con seed-op-1. Inicia los emuladores y ejecuta npm run seed.'
}

$agentConfigDir = Join-Path $env:LOCALAPPDATA 'ProTime\Agent'
$demoDataDir = Join-Path $env:LOCALAPPDATA 'ProTime\ContabilityDemo'
New-Item -ItemType Directory -Force -Path $agentConfigDir, $demoDataDir | Out-Null
$configPath = Join-Path $agentConfigDir 'config.json'

if (Test-Path -LiteralPath $configPath) {
  $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $backupPath = "$configPath.backup-$timestamp"
  Copy-Item -LiteralPath $configPath -Destination $backupPath
  Write-Host "Se conservó la configuración anterior en: $backupPath"
}

$config = [ordered]@{
  userId = $auth.localId
  syncUrl = "$($FunctionsEmulatorUrl.TrimEnd('/'))/$ProjectId/us-central1/ingestActivityEvents"
  firebaseAuthToken = $auth.idToken
  idleThresholdSeconds = 300
  samplingIntervalSeconds = 2
  databasePath = Join-Path $demoDataDir 'outbox.sqlite'
  browserUrlReaderPath = $urlReaderExe
}

[System.IO.File]::WriteAllText(
  $configPath,
  ($config | ConvertTo-Json -Depth 5),
  [System.Text.UTF8Encoding]::new($false)
)

Write-Host "Agente configurado para: $($config.syncUrl)"
Write-Host "Usuario demo: $($config.userId)"
Write-Host "Configuración guardada en: $configPath"
Write-Host 'El token del emulador dura una hora; vuelve a ejecutar este script si expira.'
