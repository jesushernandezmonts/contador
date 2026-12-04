
import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions'

// Los valores se toman de variables de entorno (.env).
const useEmulators =
  !import.meta.env.PROD &&
  (import.meta.env.VITE_USE_EMULATORS === 'true' ||
    import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true')
const emulatorProjectId = 'demo-contability-test'

export const firebaseConfig = {
  apiKey: useEmulators
    ? 'demo-api-key'
    : import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: useEmulators
    ? `${emulatorProjectId}.firebaseapp.com`
    : import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: useEmulators
    ? emulatorProjectId
    : import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: useEmulators
    ? `${emulatorProjectId}.appspot.com`
    : import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: useEmulators
    ? '000000000000'
    : import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: useEmulators
    ? '1:000000000000:web:demo'
    : import.meta.env.VITE_FIREBASE_APP_ID,
}

// Validar las variables de configuración.
const missing = useEmulators
  ? []
  : Object.entries(firebaseConfig)
      .filter(([, value]) => !value)
      .map(([key]) => key)

if (missing.length > 0) {
  throw new Error(
    `Faltan variables de entorno de Firebase: ${missing.join(', ')}. ` +
    'Revisa tu archivo .env y reinicia npm run dev.'
  )
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
export const functions = getFunctions(app, 'us-central1')

// Conexiones locales, únicamente cuando se habilitan explícitamente.
if (useEmulators) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectFunctionsEmulator(functions, '127.0.0.1', 5001)

  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {
    disableWarnings: true,
  })

  console.info('Firebase conectado a los emuladores locales')
}
