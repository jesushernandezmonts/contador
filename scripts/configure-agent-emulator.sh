#!/usr/bin/env bash
set -euo pipefail

AUTH_EMULATOR_URL="${AUTH_EMULATOR_URL:-http://127.0.0.1:9099}"
PROJECT_ID="${PROJECT_ID:-demo-timetracker}"
FUNCTIONS_EMULATOR_URL="${FUNCTIONS_EMULATOR_URL:-http://127.0.0.1:5001}"
DEMO_EMAIL="${DEMO_EMAIL:-operator.demo@mock.local}"
DEMO_PASSWORD="${DEMO_PASSWORD:-DemoPassword123!}"
LOCAL_AGENT_DIR="${HOME}/Library/Application Support/ProTime/Agent"
CONFIG_PATH="${LOCAL_AGENT_DIR}/config.json"

auth_response="$(curl --fail --silent --show-error \
  "${AUTH_EMULATOR_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-key" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${DEMO_EMAIL}\",\"password\":\"${DEMO_PASSWORD}\",\"returnSecureToken\":true}")"

mkdir -p "${LOCAL_AGENT_DIR}"
chmod 700 "${LOCAL_AGENT_DIR}"
AUTH_RESPONSE="${auth_response}" CONFIG_PATH="${CONFIG_PATH}" PROJECT_ID="${PROJECT_ID}" FUNCTIONS_EMULATOR_URL="${FUNCTIONS_EMULATOR_URL}" python3 - <<'PY'
import json
import os
import pathlib
import tempfile

auth = json.loads(os.environ['AUTH_RESPONSE'])
if auth.get('localId') != 'seed-operator-01' or not auth.get('idToken'):
    raise SystemExit('La cuenta demo no coincide. Ejecuta backend/scripts/seed.ts en el emulador.')

directory = pathlib.Path(os.environ['CONFIG_PATH']).parent
database = directory / 'outbox.sqlite'
config = {
    'userId': auth['localId'],
    'syncUrl': f"{os.environ['FUNCTIONS_EMULATOR_URL'].rstrip('/')}/{os.environ['PROJECT_ID']}/us-central1/ingestActivityEvents",
    'firebaseAuthToken': auth['idToken'],
    'idleThresholdSeconds': 300,
    'samplingIntervalSeconds': 2,
    'databasePath': str(database),
    'browserUrlReaderPath': '',
}
target = pathlib.Path(os.environ['CONFIG_PATH'])
fd, temporary = tempfile.mkstemp(prefix='config-', dir=directory)
try:
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        json.dump(config, stream, indent=2)
        stream.write('\n')
    os.chmod(temporary, 0o600)
    os.replace(temporary, target)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
PY

echo "Agente macOS configurado en: ${CONFIG_PATH}"
echo "SyncUrl: ${FUNCTIONS_EMULATOR_URL}/${PROJECT_ID}/us-central1/ingestActivityEvents"
