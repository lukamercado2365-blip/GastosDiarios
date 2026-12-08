# Persistencia, Sincronización y Modo Offline (`#per-s3-us6`)

Resumen simple de **dónde se guarda cada dato**, **cómo funciona sin internet** y **por qué la app móvil y la web se comportan distinto cuando las cerrás offline**.

---

## 1. Dónde se guarda cada cosa (en resumen)

| Qué guardamos | Dónde se guarda | En el celular (React Native) | En la web (PWA) |
| --- | --- | --- | --- |
| **Gastos** | **Cloud Firestore** (en la nube) | `src/context/ExpensesContext.js` (`doc()` + `setDoc()`, `updateDoc()`, `deleteDoc()`) | `src/context/ExpensesContext.jsx` (`addDoc()`, `updateDoc()`, `deleteDoc()`) |
| **Ajustes** (`notifications`, `darkMode`) | **Memoria local del dispositivo** (no usa internet) | `AsyncStorage` (`@expensetracker/settings`) en `SettingsContext.js` | `localStorage` (`@expensetracker/settings`) en `SettingsContext.jsx` |
| **Fotos sin conexión** *(Bonus 4)* | **Disco del teléfono + cola local** | `Paths.document` + `AsyncStorage` (`receiptUploadQueue.js`) | No sube fotos; solo muestra la URL guardada en Firestore |

> **Respaldo de la PWA sin `.env`:** si corrés `expense-tracker-pwa` sin claves de Firebase configuradas, guarda y lee gastos en `localStorage` (`@expensetracker/expenses`) para poder usarla igual.

### Cómo se conecta Firebase (`.env`)
- **Celular (`ExpenseTracker/.env`):** usa variables `EXPO_PUBLIC_FIREBASE_*`.
- **Web (`expense-tracker-pwa/.env` o Vercel):** usa variables `VITE_FIREBASE_*`.

---

## 2. Cómo sabe la app si un gasto todavía no se subió (`Pendiente de sincronizar`)

Cuando cargás un gasto **sin internet**, Firestore no falla ni frena la pantalla: primero lo anota en su **cola interna de espera** (*Sync Queue*) y lo muestra al instante en la lista.

Para que la persona vea si ya llegó a la nube o todavía está esperando señal:
1. Las dos apps escuchan Firestore en tiempo real con `onSnapshot(..., { includeMetadataChanges: true })`.
2. Esa opción nos da el dato **`hasPendingWrites`**:
   - **`true`:** el gasto está guardado en el dispositivo, todavía **no llegó** al servidor.
   - **`false`:** ya **se confirmó** en Firebase.
3. Mientras sea `true`, se muestra el aviso **`Pendiente de sincronizar`** (`App.js` / `ExpenseDetailScreen.js` en móvil, y `ExpenseCard.jsx` / `ExpenseDetailScreen.jsx` en la PWA). Apenas vuelve internet, desaparece solo.

---

## 3. Las 4 pruebas sin internet (Celular vs PWA)

| # | Qué probamos | En el Celular (React Native + Expo Go) | En la Web (PWA) |
| --- | --- | --- | --- |
| **1** | **Sin internet, crear un gasto.** ¿Se ve en la lista? | **Sí.** Aparece al toque con `Pendiente de sincronizar`. | **Sí.** Aparece al toque con `⏳ Pendiente de sincronizar`. |
| **2** | **Volver a conectar.** ¿Se sube a Firebase? | **Sí.** Si la app seguía abierta, sube el gasto y se va el aviso pendiente. | **Sí.** Sube el gasto desde el disco (`IndexedDB`) y se va el aviso. |
| **3** | **Sin internet, crear un gasto, CERRAR la app y volver a abrir con red.** ¿Sobrevive? | **No.** Al cerrar la app se borra lo que esperaba subir en Firestore.* | **Sí.** Al volver a abrir la web o PWA instalada, se sube solo. |
| **4** | **Sin internet, abrir la app desde cero.** ¿Carga y muestra gastos? | **No.** Al no tener caché en disco de Firestore, no carga los gastos de la nube (solo mantiene ajustes en `AsyncStorage`). | **Sí.** Abre igual y muestra los gastos guardados en el navegador. |

*\*Nota del Bonus 4: si bien los datos de Firestore sin internet en React Native se pierden al cerrar la app, las **fotos en cola** de `receiptUploadQueue.js` sí se copian al disco (`Paths.document` + `AsyncStorage`) y se suben al reconectar cuando el gasto ya existe.*

---

## 4. Por qué en la Prueba 3 la PWA lo conserva y React Native no

Aunque las dos apps usan la misma librería (`firebase/firestore`), cambia **dónde puede guardar la caché cada plataforma**:

- **En la Web (PWA):** los navegadores tienen una base de datos interna en disco llamada **`IndexedDB`**. En `expense-tracker-pwa/src/services/firebase.js` activamos **`persistentLocalCache`**: eso guarda tanto los gastos cacheados como la cola pendiente en el disco del dispositivo. Además, el **Service Worker** (`vite-plugin-pwa`) guarda HTML/JS/CSS para que la web abra aunque no haya internet.
- **En el Celular (React Native / Expo Go):** el SDK web de Firebase busca `IndexedDB`, pero React Native no lo trae. Por eso Firestore guarda la caché y la cola pendiente solo en **memoria RAM** (`memoryLocalCache`). Mientras no cierres la app funciona genial; si la cerrás por completo, el teléfono limpia la RAM y esa escritura pendiente se pierde.

---

## 5. Qué significan los términos clave (machete rápido)

- **`onSnapshot`**: escucha en tiempo real (si algo cambia en Firebase, actualiza la pantalla sola sin recargar).
- **`includeMetadataChanges: true`**: avisa no solo cuando cambian los datos, sino también cuando un gasto pasa de "esperando internet" a "ya guardado en el servidor".
- **`hasPendingWrites`**: `true` = falta subir a la nube; `false` = ya está en la nube.
- **`IndexedDB`**: base de datos en disco del navegador (la PWA la usa para no perder datos offline al cerrar).
- **Memoria RAM (`memoryLocalCache`)**: memoria temporal que se borra al cerrar la app (lo que usa Firestore en React Native).

---

## 6. Bonus 3 (`#per-s3-us7`): Edición, aviso offline y cuentas anónimas

1. **Editar gastos (`updateDoc`):** tanto `ExpenseFormScreen.js` (móvil) como `NewExpenseModal.jsx` (PWA) permiten editar un gasto existente y actualizarlo en tiempo real en Firestore.
2. **Cartel `"Sin conexión"`:**
   - Móvil (`App.js`): usa `NetInfo` (`@react-native-community/netinfo`).
   - PWA (`MainLayout.jsx`): usa `navigator.onLine` + eventos `online`/`offline` del navegador.
3. **Inicio de sesión anónimo (`signInAnonymously`) y reglas:**
   - Al abrir la app, Firebase crea un `uid` automático (en móvil se guarda en `AsyncStorage` con `getReactNativePersistence` para mantenerlo al cerrar).
   - Los gastos se guardan en **`users/{uid}/expenses`** y `firestore.rules` solo deja leer/escribir al dueño (`request.auth.uid == userId`).
4. **¿Por qué con usuarios anónimos el celu y la PWA dejan de ver los mismos gastos?**
   - Porque cada dispositivo recibe un `uid` anónimo distinto (`users/uid_celu/expenses` vs `users/uid_web/expenses`).
   - **Cómo se resolvería para compartir entre dispositivos:** agregando login real (Google o Email/Contraseña) vinculando la cuenta con `linkWithCredential` (así ambos comparten el mismo `uid`), o usando un documento grupal compartido (`workspaces/{id}/expenses` con una lista `memberUids`).

---

## 7. Registro de evidencias (Sprint 3)

Guardar capturas en `docs/evidencias/` si se requieren para la entrega:
- `prueba1-rn-offline.png` y `prueba1-pwa-offline.png`
- `prueba2-firestore-console.png` y `prueba2-ambas-apps-sincronizadas.png`
- `prueba3-rn-no-conservado.png` y `prueba3-pwa-conservado.png`
- `prueba4-rn-desde-cero-offline.png` y `prueba4-pwa-desde-cero-offline.png`
- `sincronizacion-tiempo-real.gif` (o `.mp4`)
