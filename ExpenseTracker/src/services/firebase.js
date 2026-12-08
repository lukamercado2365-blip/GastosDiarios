/*
 * Archivo: src/services/firebase.js
 * Responsabilidad: inicializa Firebase App y Cloud Firestore para sincronizar la colección compartida de gastos.
 * Se conecta con: ExpensesContext.js (consume db e isFirebaseConfigured).
 */
import { getApps, initializeApp } from 'firebase/app';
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

// Instancia compartida consumida por ExpensesContext (sin Auth para compartir la colección expenses con la PWA).
export const auth = null;
export const db = app ? getFirestore(app) : null;
