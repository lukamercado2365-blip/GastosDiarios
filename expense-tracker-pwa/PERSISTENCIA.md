# Persistencia, Sincronización y Modo Offline en la PWA (`#per-s3-us6`)

Explicación simple de **cómo guarda datos la versión web (PWA)**, **cómo funciona sin internet** y **en qué se diferencia de la app móvil**.

---

## 1. Dónde se guarda cada cosa en la PWA

| Qué guardamos | Dónde se guarda | Archivo responsable | Para qué sirve |
| --- | --- | --- | --- |
| **Gastos** | **Cloud Firestore** + disco del navegador (**`IndexedDB`**) | `src/services/firebase.js` y `src/context/ExpensesContext.jsx` | Sincroniza en tiempo real (`onSnapshot`) y guarda copia/cola offline en disco con `persistentLocalCache`. |
| **Respaldo sin `.env`** | `localStorage` (`@expensetracker/expenses`) | `src/context/ExpensesContext.jsx` | Si faltan las variables `VITE_FIREBASE_*`, permite seguir cargando gastos localmente. |
| **Ajustes** (`notifications`, `darkMode`) | `localStorage` (`@expensetracker/settings`) | `src/context/SettingsContext.jsx` | Guarda preferencias del dispositivo al instante sin internet. |
| **Archivos de la web** | **Cache Storage** (Service Worker) | `vite.config.js` (`vite-plugin-pwa`) | Guarda HTML, JS, CSS e íconos para que la app abra aunque no haya señal. |

---

## 2. Cómo avisa si falta sincronizar (`hasPendingWrites`)

1. En `src/services/firebase.js` activamos la caché en disco (`IndexedDB`) para varias pestañas:
   `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`.
2. En `src/context/ExpensesContext.jsx` escuchamos Firestore con `{ includeMetadataChanges: true }` y leemos `expenseDoc.metadata.hasPendingWrites`.
3. Mientras esté sin confirmar en la nube (`hasPendingWrites === true`), [`ExpenseCard.jsx`](src/components/ExpenseCard.jsx) y [`ExpenseDetailScreen.jsx`](src/pages/ExpenseDetailScreen.jsx) muestran **`⏳ Pendiente de sincronizar`**. Cuando vuelve internet y sube, el aviso se borra solo.

---

## 3. Diferencia clave sin internet: PWA vs React Native

| Qué probamos sin internet | Celular (React Native / Expo Go) | Web (PWA) | Por qué pasa |
| --- | --- | --- | --- |
| **Crear un gasto offline** | Se ve al instante (`Pendiente de sincronizar`) | Se ve al instante (`⏳ Pendiente de sincronizar`) | Firestore lo anota en su cola local antes de enviarlo. |
| **Reconectar sin cerrar la app** | Sube a Firebase | Sube a Firebase | Vacía la cola pendiente apenas vuelve la red. |
| **Crear gasto offline, CERRAR la app y reabrir con red** | **Se pierde** (Firestore guarda en RAM y al cerrar se borra) | **Se conserva y se sube solo** | El navegador guarda la cola en disco (**`IndexedDB`**); React Native no tiene `IndexedDB` y usa memoria RAM. |
| **Abrir la app desde cero offline** | No carga los gastos de Firebase | **Abre igual y muestra los gastos cacheados** | La PWA tiene Service Worker (archivos) + `IndexedDB` (datos). |

---

## 4. Respaldo en `localStorage` (si no hay `.env`)

- `SettingsContext.jsx` y el modo respaldo de `ExpensesContext.jsx` leen `localStorage` directo al iniciar (`useState(() => ...)`), evitando parpadeos vacíos.
- Todas las lecturas usan `try/catch`: si el JSON guardado está dañado, restauran valores seguros (`{ notifications: true, darkMode: false }` o `[]`) para no romper la página.

---

## 5. Bonus 3 (`#per-s3-us7`): Edición, banner offline y sesión anónima

- **Edición en tiempo real (`updateDoc`):** [`NewExpenseModal.jsx`](src/components/NewExpenseModal.jsx) se reutiliza con `initialExpense` desde el listado o el detalle y actualiza Firestore al instante.
- **Aviso `"⚠️ Sin conexión"`:** [`MainLayout.jsx`](src/layouts/MainLayout.jsx) escucha `navigator.onLine` y los eventos `online` / `offline` de `window`.
- **Colección compartida entre móvil y PWA (`expenses`):** anteriormente probamos `signInAnonymously` con subcolecciones privadas `users/{uid}/expenses`, pero al generar un `uid` distinto por dispositivo cada app veía sus propios gastos por separado. Actualmente ambas apps comparten la colección raíz **`expenses`** (`allow read, write: if true;` en `firestore.rules`) para sincronizar en tiempo real entre React Native y la PWA sin login. *(En producción se unificaría con login real Google/Email o grupos `memberUids`).*

---

## 6. Evidencias de referencia (`docs/evidencias/`)

- Capturas de pruebas 1 a 4 (`prueba1-*` a `prueba4-*`) y video/GIF `sincronizacion-tiempo-real.gif` mostrando la app móvil y la PWA sincronizando en vivo.
