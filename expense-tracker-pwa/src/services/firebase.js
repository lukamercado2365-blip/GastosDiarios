// Inicializa Firebase Auth y Firestore con caché local persistente en IndexedDB (soporte offline multi-pestaña).
import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

// Credenciales públicas de Vite para conectar la PWA con Firebase
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Si faltan claves en .env, la PWA funciona en modo respaldo con localStorage
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

const app = isFirebaseConfigured
  ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))
  : null;

// Configura Firestore con IndexedDB persistente para mantener cola y caché offline entre pestañas
function createFirestoreInstance(firebaseApp) {
  if (!firebaseApp) {
    return null;
  }

  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch (error) {
    console.warn('No se pudo inicializar persistentLocalCache; usando getFirestore():', error);
    return getFirestore(firebaseApp);
  }
}

export const auth = app ? getAuth(app) : null;
export const db = createFirestoreInstance(app);
