param(
  [string]$AgentPublishDir = (Join-Path $PSScriptRoot '..\agent\bin\Release\net8.0\win-x64\publish'),
  [string]$AuthEmulatorUrl = 'http://127.0.0.1:9099'
)

$ErrorActionPreference = 'Stop'
$resolvedPublishDir = (Resolve-Path -LiteralPath $AgentPublishDir).Path
$urlReader = Join-Path $resolvedPublishDir 'UrlReader\ProTime.UrlReader.exe'
if (-not (Test-Path -LiteralPath $urlReader)) {
  $legacyUrlReader = Join-Path $PSScriptRoot '..\agent\bin\Release\net8.0-windows\win-x64\publish\UrlReader\ProTime.UrlReader.exe'
  if (Test-Path -LiteralPath $legacyUrlReader) { $urlReader = $legacyUrlReader }
}
if (-not (Test-Path -LiteralPath $urlReader)) {
  throw "No encuentro el auxiliar UI Automation en '$urlReader'. Publica primero agent/UrlReader/UrlReader.csproj."
}

$authEndpoint = "$($AuthEmulatorUrl.TrimEnd('/'))/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-key"
$authBody = @{
  email = 'operator.demo@mock.local'
  password = 'DemoPassword123!'
  returnSecureToken = $true
} | ConvertTo-Json
$auth = Invoke-RestMethod -Method Post -Uri $authEndpoint -ContentType 'application/json' -Body $authBody
if ($auth.localId -ne 'seed-operator-01' -or -not $auth.idToken) {
  throw 'La cuenta demo no coincide con seed-operator-01. Ejecuta primero backend/scripts/seed.ts contra el emulador.'
}

$localAgentDir = Join-Path $env:LOCALAPPDATA 'ProTime\Agent'
New-Item -ItemType Directory -Force -Path $localAgentDir | Out-Null
$configPath = Join-Path $localAgentDir 'config.json'
$databasePath = Join-Path $localAgentDir 'outbox.sqlite'
$config = [ordered]@{
  userId = 'seed-operator-01'
  syncUrl = 'http://127.0.0.1:5001/demo-timetracker/us-central1/ingestActivityEvents'
  firebaseAuthToken = $auth.idToken
  idleThresholdSeconds = 300
  samplingIntervalSeconds = 2
  databasePath = $databasePath
  browserUrlReaderPath = $urlReader
}
$json = $config | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($configPath, $json, [System.Text.UTF8Encoding]::new($false))
Write-Host "Agente configurado para $($config.syncUrl)"
Write-Host "Usuario Firebase: $($config.userId)"
Write-Host "Cola SQLCipher: $databasePath"
Write-Host 'El token del emulador quedó guardado en config.json y dura una hora.'
