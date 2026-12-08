/*
 * Archivo: src/services/firebase.js
 * Responsabilidad: inicializa Firebase App, Auth anónima persistente y Cloud Firestore.
 * Se conecta con: ExpensesContext.js (consume auth, db e isFirebaseConfigured).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps, initializeApp } from 'firebase/app';
import { getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Variables de entorno públicas de Expo (.env) para conectar con el proyecto Firebase compartido.
const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

// Permite que la app arranque sin romperse aunque falte el archivo .env en desarrollo.
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

// Reutiliza la instancia ya inicializada (por ejemplo, tras Fast Refresh) o crea una nueva.
const app = isFirebaseConfigured
  ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))
  : null;

// Crea o recupera Firebase Auth guardando la sesión anónima en AsyncStorage para conservar el UID al cerrar la app.
// DECISIÓN: En React Native sin getReactNativePersistence(AsyncStorage), Firebase generaría un UID nuevo en cada reinicio y el usuario perdería sus gastos.
function createAuthInstance(firebaseApp) {
  if (!firebaseApp) {
    return null;
  }

  try {
    return initializeAuth(firebaseApp, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    // Si Auth ya fue inicializado previamente (Fast Refresh), getAuth() devuelve la instancia activa.
    return getAuth(firebaseApp);
  }
}

// Instancias compartidas consumidas por ExpensesContext.
export const auth = createAuthInstance(app);
export const db = app ? getFirestore(app) : null;
