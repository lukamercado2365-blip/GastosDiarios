# Dispositivos, Cámara, Comprobantes y Sensor (`Sprint 4`)

Documentación técnica y evidencias de las capacidades del dispositivo incorporadas en **ExpenseTracker** (`React Native` con **Expo SDK 57**).

---

## 1. Cámara y comprobantes

### 1.1. Librería utilizada y justificación
Se utilizó **`expo-image-picker`** (`~57.0.22`) encapsulada en `src/services/receiptImage.js` y `src/hooks/useReceiptPicker.js`:
- **Criterio de elección (*“¿necesito simplemente una foto o necesito controlar el proceso de captura?”*):** en ExpenseTracker la persona usuaria únicamente necesita sacar una fotografía del ticket o seleccionar una imagen existente para adjuntarla al gasto. No se requiere controlar la vista previa de cámara en tiempo real, aplicar superposiciones ni grabación continua.
- Por eso, `expo-image-picker` (`launchCameraAsync` y `launchImageLibraryAsync`) delega la captura a la aplicación de cámara nativa y al selector de galería del sistema operativo, reduciendo complejidad, errores entre fabricantes y necesidades de permisos extra frente a `expo-camera`.

### 1.2. Gestión de permisos (just-in-time y degradación elegante)
La aplicación **nunca** solicita permisos de cámara al abrirse ni al ingresar al formulario de alta. Todo el flujo está encapsulado en `useReceiptPicker`:

1. **Solicitud *just-in-time* y Pre-Permission Dialog:** al presionar **“📷 Fotografiar comprobante”**, primero se consulta `getCameraPermissionsAsync()`. Si el permiso aún no fue otorgado, la app muestra un modal explicativo propio (**“Acceso a la cámara”**) indicando para qué se solicita y aclarando que también puede elegirse una imagen de galería o cargarse el gasto sin foto.
2. **Diálogo del sistema:** recién cuando la persona confirma en **“Continuar”**, se ejecuta `requestCameraPermissionsAsync()` (mostrando el diálogo nativo de Android/iOS o el selector por proyecto de Expo Go).
3. **Rechazo o cancelación:** si la persona cancela la cámara o rechaza el permiso (`granted === false`), la app no se bloquea ni cierra; muestra un aviso (**“Permiso de cámara denegado”**) ofreciendo **“Elegir de la galería”** o **“Abrir Ajustes”** (`Linking.openSettings()`), y permite seguir registrando gastos sin comprobante.

| Diálogo previo propio (*Pre-Permission*) | Pedido del sistema / Expo Go al continuar | Rechazo con fallback a galería y Ajustes |
| :---: | :---: | :---: |
| ![Pre-Permission Dialog](docs/evidencias/camara-pre-permiso.jpg) | ![Diálogo de permiso del sistema](docs/evidencias/camara-permiso-sistema.jpg) | ![Aviso ante permiso rechazado](docs/evidencias/camara-permiso-denegado.jpg) |

### 1.3. Optimización local antes de subir
Antes de previsualizar o enviar el comprobante a Cloudinary, `optimizeReceiptImage(asset)` (`src/services/receiptImage.js`) procesa la imagen localmente con **`expo-image-manipulator`** (`~57.0.23`) usando la API contextual `ImageManipulator.manipulate()`:
- **Redimensión condicional:** solo aplica `resize({ width: 1200 })` cuando `asset.width > 1200`. Si la imagen capturada o elegida de galería mide `1200 px` o menos de ancho, **no se agranda**.
- **Compresión y formato:** exporta como `SaveFormat.JPEG` con `compress: 0.6` y libera las referencias nativas (`release()`) en un bloque `finally`.
- **Medición real en teléfono físico (Android, Expo Go SDK 57):**
  - **Prueba 1 (ticket Pago Fácil, `1200 × 1600 px`):** Original **`2.64 MB`** → Optimizada **`74.2 KB`** (reducción del ~97,2%).
  - **Prueba 2 (comprobante, `1200 × 1600 px`):** Original **`2.83 MB`** → Optimizada **`53.0 KB`** (reducción del ~98,1%).

![Vista previa optimizada del comprobante](docs/evidencias/camara-preview-optimizada.jpg)

### 1.4. Carga en Cloudinary y relación con Firestore
La carga del comprobante y el guardado del gasto son dos operaciones separadas en capas:
1. **`src/services/cloudinary.js` (`uploadReceipt()`):** construye un `FormData` con el archivo (`ExpoFile` de `expo-file-system`) y el preset **`unsigned`** (`EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET`, por defecto `expense-tracker`), enviando un `POST` mediante `expo/fetch` a `https://api.cloudinary.com/v1_1/<cloud_name>/image/upload`. Ninguna credencial privada (`API Key` / `API Secret`) aparece en el código ni en el repositorio.
2. **Al guardar en `ExpenseFormScreen`:** al presionar **Guardar** con un comprobante adjunto, espera a `uploadReceipt()` mostrando indicador de carga (**“Subiendo comprobante…”** / **“Guardando…”**) y deshabilitando el botón para evitar envíos duplicados.
3. **`ExpensesContext` y Firestore:** cuando Cloudinary responde con `secure_url`, el formulario pasa esa URL en `receiptUrl` a `addExpense()` (o `updateExpense()` al editar), guardando **únicamente la URL** en Firestore (nunca binarios ni base64). Si el gasto no tiene comprobante, `receiptUrl` se guarda como `null`; al editar un gasto existente con comprobante sin reemplazar la foto, se conserva su `receiptUrl`. Los gastos anteriores del Sprint 3 sin `receiptUrl` se muestran normalmente.
4. **Transformaciones por URL (`getReceiptThumbnail(url, width)`):**
   - El listado (`App.js`) solicita miniaturas chicas (`w_200,q_auto`) insertando la transformación después de `/upload/`.
   - El detalle (`ExpenseDetailScreen.js`) solicita una versión mayor (`w_800,q_auto`) y permite abrir la URL original completa en un visor modal a pantalla completa al tocarla.

| Guardado con comprobante optimizado (`53.0 KB`) | Listado con miniaturas (`w_200,q_auto`) desde Cloudinary |
| :---: | :---: |
| ![Guardado con comprobante optimizado](docs/evidencias/comprobante-guardando.jpg) | ![Listado con miniaturas de comprobantes](docs/evidencias/comprobante-listado-miniaturas.jpg) |

*(Pendiente agregar enlace o archivo del video corto/GIF mostrando el flujo completo: captura → guardado → detalle).*

### 1.5. Qué pasa si se intenta guardar un gasto con comprobante sin conexión
A diferencia de `addDoc()` en Firestore (que encola escrituras en la Sync Queue en memoria sin bloquear la navegación), la subida HTTP a **Cloudinary requiere conexión en ese momento**:
- Si `uploadReceipt()` falla por falta de red o timeout, la app captura el error de red, detiene la subida antes de perder la foto y muestra un `Alert` claro con **3 opciones**:
  - **Reintentar:** vuelve a intentar subir la imagen optimizada a Cloudinary y guardar el gasto.
  - **Guardar sin comprobante:** registra el gasto en Firestore con `receiptUrl: null` sin esperar confirmación del servidor (vuelve al listado de inmediato mostrando `Pendiente de sincronizar`).
  - **Cancelar:** deja el formulario intacto con la vista previa lista para intentar más tarde cuando vuelva la conexión.

---

## 2. Sensor: Portapapeles

### 2.1. Sensor elegido y uso dentro de ExpenseTracker
- **Capacidad del dispositivo elegida:** Portapapeles del sistema (*Clipboard*).
- **Uso en la app:**
  - En `ExpenseFormScreen` (`src/Screens/ExpenseFormScreen.js`), el botón **"Pegar desde el portapapeles"** permite leer bajo demanda un texto copiado (por ejemplo un comprobante de transferencia, mensaje de WhatsApp o resumen copiado), extraer automáticamente el monto (incluyendo formatos argentinos como `"$1.250,50"`, `"1250,5"`, `"ARS 3.200"`, `"$ 3200"`), detectar la categoría si viene como un segmento coincidente (sin dejar `"· · Categoría"` mezclado en el título) y sugerir un nombre/descripción limpio cuando el texto contiene palabras útiles. Antes de modificar el formulario, la app muestra un diálogo de confirmación con los datos detectados (y avisa explícitamente si va a reemplazar campos que ya tenían texto).
  - En `ExpenseDetailScreen` (`src/Screens/ExpenseDetailScreen.js`), el botón **"Copiar resumen"** copia al portapapeles una línea con título, monto, categoría y fecha del gasto, mostrando feedback visual `"Copiado"`.
- **Privacidad:** la app **nunca** lee el portapapeles automáticamente al abrir la pantalla ni registra en consola (`console.log`) el texto leído. Solo accede al portapapeles cuando la persona usuaria toca explícitamente el botón.

### 2.2. Librería / API utilizada y por qué se eligió
- **Librería:** `expo-clipboard` (`~57.0.2`, instalada mediante `npx expo install expo-clipboard` para compatibilidad con Expo SDK 57).
- **Encapsulamiento:**
  - `src/services/clipboard.js` es el único módulo del proyecto que importa `expo-clipboard`. Expone `isClipboardAvailable()`, `readClipboardText()`, `writeClipboardText(text)` y las funciones puras de parseo `parseAmountFromText(text)`, `suggestTitleFromText(text)` y `detectCategoryFromText(text)`.
  - `src/hooks/useClipboard.js` concentra el estado de disponibilidad, lectura, copiado, error, diálogo previo de explicación (persistido con `AsyncStorage`) y confirmación de datos detectados. Las pantallas consumen únicamente este hook.
- **Por qué se eligió frente a alternativas:**
  - Frente al módulo deprecado `Clipboard` del core de React Native (ya removido del núcleo en versiones actuales) y a `@react-native-clipboard/clipboard` (librería de terceros), `expo-clipboard` es el módulo oficial mantenido para Expo SDK 57, funciona en Android, iOS y Web con una sola API asíncrona (`getStringAsync`, `setStringAsync`), contempla la etiqueta `android.isSensitive` y el componente nativo `ClipboardPasteButton` para iOS 16+ si en el futuro se quisiera evitar el diálogo del sistema.

### 2.3. Permisos y comportamiento por plataforma (verificado en Expo SDK 57)
`expo-clipboard` **no** expone métodos tipo `getPermissionsAsync()` / `requestPermissionsAsync()`: el acceso se solicita *just-in-time* en el momento en que la app llama a `getStringAsync()`.

| Plataforma | Permisos y avisos del sistema | Restricciones verificadas en la doc y código de SDK 57 |
| --- | --- | --- |
| **Android** | No requiere declarar un permiso en tiempo de instalación ni en `AndroidManifest` para `getStringAsync()` / `setStringAsync()`. Desde Android 12/13+, el sistema operativo muestra automáticamente un *toast* nativo (`"Se copió al portapapeles."` / aviso de pegado). | En Android 10+ el acceso al portapapeles está restringido si la app está en segundo plano (solo puede leerse cuando está en primer plano y con foco, lo cual coincide con el botón bajo demanda). |
| **iOS** | Desde **iOS 16+**, al invocar `getStringAsync()` sobre texto copiado en otra aplicación, el sistema muestra un aviso nativo pidiendo permiso para pegar. | Si la persona rechaza el permiso en iOS 16+, `getStringAsync()` devuelve cadena vacía (`""`); por limitación del SO no se puede distinguir entre portapapeles vacío y permiso denegado. (Expo ofrece `ClipboardPasteButton` / `UIPasteControl` para evitar el diálogo del sistema en iOS 16+). |
| **Web** | Usa la **AsyncClipboard API** (`navigator.clipboard.readText` / `read` / `writeText`). Al leer con `getStringAsync()`, el navegador pide permiso explícito para *"ver texto e imágenes copiados en el portapapeles"* (`clipboard-read`). | Requiere **contexto seguro** (`HTTPS` o `localhost`), gesto del usuario e implementaciones que varían según navegador (WebKit/Safari restringe ciertas lecturas asíncronas). Si `navigator.clipboard` no existe o el permiso está denegado, `expo-clipboard` lanza `ClipboardUnavailableException` (`ERR_CLIPBOARD_UNAVAILABLE`) o `NoPermissionException` (`ERR_NO_PERMISSION`). |

- **Explicación previa propia (Pre-Permission Dialog):** antes de leer el portapapeles por primera vez, `useClipboard` muestra un modal explicativo propio en `ExpenseFormScreen` detallando para qué se lee el portapapeles y aclarando que nunca se aplica nada sin confirmación. Al aceptar (**"Continuar"**), se guarda en `AsyncStorage` (`@expensetracker/clipboard_explanation_accepted`) para no repetirlo en cada uso.

### 2.4. Tabla de compatibilidad

| Dispositivo / Navegador | Versión / Entorno | Resultado | Observaciones |
| --- | --- | --- | --- |
| **Teléfono Android físico (Samsung)** | Android + Expo Go 57.0.9 | **funciona** | Probado en dispositivo real: copiado de resumen en `ExpenseDetailScreen` con estado `"Copiado"` y *toast* nativo del sistema (`"Se copió al portapapeles."`), lectura en `ExpenseFormScreen`, detección de montos (`$30.000`, `$20.000`), confirmación con advertencia de sobrescritura y degradación elegante sin monto. |
| **iOS físico (Expo Go)** | iOS 16+ (pendiente de prueba) | pendiente de probar | En Expo Go de App Store depende de compatibilidad de SDK 57 (si App Store distribuye SDK superior requiere dev build o rama dedicada); en iOS 16+ dispara prompt nativo de pegado. |
| **Navegador móvil / desktop (Expo Web)** | Chrome / Edge / Safari (pendiente de prueba) | pendiente de probar | Requiere HTTPS / `localhost` y confirmación de permiso `clipboard-read` del navegador. |
| **Verificación estática y de parseo (Windows 11)** | Node.js `v20.20.0` / `v20.20.1` | funciona parcialmente | Verificado `expo-clipboard` (`~57.0.2`), `npm run lint` (`expo lint` sin errores), `npx expo-doctor` y funciones puras `parseAmountFromText` / `suggestTitleFromText`. |

### 2.5. Qué pasa cuando no está disponible o se rechaza / falla el acceso
- **Verificación previa segura (`isClipboardAvailable()`):** al iniciar el hook y antes de leer, verifica sin abrir diálogos ni leer contenido si `Clipboard.getStringAsync` existe y, en Web, si el contexto es seguro (`window.isSecureContext !== false`), existe `navigator.clipboard` y `navigator.permissions.query({ name: 'clipboard-read' })` no está en `'denied'`.
- **Si no está disponible o el permiso fue denegado:** el botón **"Pegar desde el portapapeles"** se deshabilita visualmente y debajo aparece un aviso claro explicando el motivo (por ejemplo, requerimiento de HTTPS/permiso en Web o permiso denegado) e indicando que el gasto puede cargarse manualmente.
- **Si falla la lectura o el portapapeles está vacío / sin monto:** todas las llamadas están envueltas en `try/catch`; ante portapapeles vacío, texto sin números reconocibles o rechazo en tiempo de ejecución (`CLIPBOARD_PERMISSION_DENIED` / `CLIPBOARD_UNAVAILABLE` / error genérico), se muestra un mensaje informativo debajo del botón y el formulario permanece intacto, 100% operable manualmente.
- **Si se cancela la explicación previa o la confirmación:** no se lee el portapapeles (si cancela el pre-diálogo) ni se sobrescriben los campos `Nombre` o `Monto`.

### 2.6. Implementación equivalente en la PWA y diferencias técnicas
Sí podría implementarse en `expense-tracker-pwa` reutilizando las mismas funciones puras de parseo (`parseAmountFromText` y `suggestTitleFromText`), pero con diferencias importantes propias del entorno web:
1. **API nativa del navegador:** en la PWA se usaría directamente la **Clipboard API asíncrona** (`navigator.clipboard.readText()` y `navigator.clipboard.writeText()`), sin necesidad de `expo-clipboard`.
2. **Contexto seguro obligatorio:** `navigator.clipboard` solo existe en orígenes seguros (`https://` o `http://localhost`). Si se prueba la PWA en red local por `http://192.168.x.x`, la lectura del portapapeles no estará disponible.
3. **Permiso `clipboard-read` y gesto del usuario:** los navegadores exigen que la lectura ocurra dentro de un gesto directo del usuario (clic/tap) y muestran un prompt propio para el permiso `"clipboard-read"`. Si el usuario lo bloquea, debe rehabilitarlo desde el candado de la barra de direcciones.
4. **Soporte desigual entre navegadores:** Chrome/Edge soportan `navigator.permissions.query({ name: 'clipboard-read' })`, mientras que Firefox y Safari tienen restricciones distintas (Safari suele mostrar un menú contextual `"Pegar"` en cada lectura programática y no soporta consultar `clipboard-read` en la Permissions API).
5. **Escritura (`Copiar resumen`):** `navigator.clipboard.writeText()` suele permitirse con menos fricción tras un clic del usuario, aunque en navegadores antiguos o contextos no seguros puede requerir fallback o fallar si no hay foco activo.

### 2.7. Evidencias en dispositivo real (Android físico + Expo Go)

| Copiar resumen en detalle (`Copiado` + *toast*) | Confirmación con datos detectados |
| :---: | :---: |
| ![Copiar resumen al portapapeles](docs/evidencias/portapapeles-copiar-resumen.jpg) | ![Modal de confirmación de portapapeles](docs/evidencias/portapapeles-confirmacion.jpg) |

| Advertencia antes de sobrescribir campos | Formulario precargado tras confirmar | Degradación elegante sin monto detectado |
| :---: | :---: | :---: |
| ![Aviso de sobrescritura](docs/evidencias/portapapeles-sobrescritura.jpg) | ![Formulario completado desde portapapeles](docs/evidencias/portapapeles-formulario-completado.jpg) | ![Aviso sin monto válido](docs/evidencias/portapapeles-vacio.jpg) |

*(Opcional si se vuelve a reiniciar `AsyncStorage`: capturar también el modal inicial `"Acceso al portapapeles"` en `docs/evidencias/portapapeles-pre-permiso.jpg`).*

---

## 3. Bonus 4 (`#per-s4-us6`): Recordatorios, Cámara Guiada, Cola Offline y Visibilidad Multiplataforma

### 3.1. Notificaciones para recordar registrar los gastos del día
- **Implementación en React Native (`expo-notifications` `~57.0.26`):**
  - Encapsulada en `src/services/notifications.js` y `src/hooks/useDailyReminder.js`, conectada al switch **Notificaciones** de `SettingsScreen.js`.
  - Configura `Notifications.setNotificationHandler` para mostrar alertas en primer plano, crea el canal `daily-reminders` en Android y solicita el permiso **just-in-time** mediante un diálogo previo propio (**"Recordatorios diarios"**) antes de invocar `requestPermissionsAsync()`.
  - Programa un disparador diario (`SchedulableTriggerInputTypes.DAILY`) en el horario seleccionado (`12:00`, `18:00`, `20:00`, `21:30`), más un botón **"Enviar notificación de prueba"** (`TIME_INTERVAL` de 2 segundos).
- **Enfoque equivalente en la PWA (Push API + Service Worker) y limitaciones por plataforma:**
  - En una PWA, las notificaciones en segundo plano dependen de la **Notifications API** + **Push API** + un **Service Worker** activo con servidor de claves **VAPID** (y requieren contexto seguro **HTTPS**).
  - **Limitaciones clave:**
    - **iPhone / iPad (iOS):** Safari solo habilita la Push API y `Notification` a partir de **iOS 16.4+**, y **únicamente si la PWA está instalada en la pantalla de inicio** (*Agregar a inicio*); desde una pestaña común de Safari no se muestran notificaciones push.
    - **Android (Chrome / Edge):** soporta Push API incluso sin instalar la app, pero requiere permiso explícito otorgado tras un gesto del usuario.
    - **React Native con Expo Go (SDK 53+/57):** las notificaciones **locales programadas** (`scheduleNotificationAsync`) funcionan directamente en Expo Go en Android e iOS, pero las notificaciones **push remotas** (FCM/APNs) requieren un *Development Build* o build nativo.

### 3.2. Captura personalizada (`expo-camera`) vs. captura delegada al sistema (`expo-image-picker`)
Se agregó el visor personalizado `TicketCameraModal` (`src/components/TicketCameraModal.js`) utilizando **`CameraView`** de `expo-camera` (`~57.0.6`) con overlay hermano (`pointerEvents="box-none"`), recuadro guía con esquinas destacadas, control de linterna y botón alternativo para pasar a la cámara del sistema:

| Criterio | Cámara guiada (`expo-camera` / `getUserMedia()`) | Cámara del sistema (`expo-image-picker` / `<input capture>`) |
| --- | --- | --- |
| **Experiencia de usuario** | La persona nunca sale de la app y recibe un recuadro guía visual para encuadrar el ticket derecho y legible. | Sale momentáneamente a la app de cámara nativa del teléfono (familiar, pero sin guía visual para tickets). |
| **Control de interfaz** | Total: máscara oscura, marco de encuadre, mensajes guía y botón rápido de linterna. | Ninguno sobre el visor; solo se recibe la foto final al confirmar. |
| **Calidad / Procesado** | Depende de los parámetros de `CameraView` (`takePictureAsync`); en algunos equipos Android puede variar frente al HDR/enfoque nativo del fabricante. | Aprovecha 100% el posprocesamiento HDR, estabilización y enfoque del fabricante. |
| **Complejidad técnica** | Mayor: exige manejar ciclo de vida del modal, estado de cámara, linterna y evitar anidar hijos dentro de `CameraView` en SDK 57. | Menor: pocas líneas y menos fallos específicos entre dispositivos. |

> En ambas opciones la foto capturada pasa por `optimizeReceiptImage()` (`expo-image-manipulator`) antes de previsualizarse o subirse.

### 3.3. Cola de subida offline de comprobantes (`receiptUploadQueue.js`)
Para no perder comprobantes cuando se carga o edita un gasto sin internet:
1. En `ExpenseContext` (`addExpense`), se genera primero la referencia `doc(collection)` con `setDoc(...)` para disponer del `expenseId` de forma inmediata incluso sin conexión.
2. Si `NetInfo` detecta que el dispositivo está offline (o si `uploadReceipt()` falla por red), `ExpenseFormScreen` o `ExpenseDetailScreen` ofrecen/guardan el gasto con `receiptUrl: null` y llaman a `enqueuePendingReceiptUpload()` (`src/services/receiptUploadQueue.js`).
3. `persistReceiptFileLocally()` copia la imagen optimizada a `Paths.document/pending-receipts/` (almacenamiento persistente de la app, no caché temporal) y guarda la cola en `AsyncStorage` (`@expensetracker/pending_receipt_uploads`). *(En la PWA el equivalente sería guardar el `Blob` en `IndexedDB`)*.
4. Tanto en el listado (`App.js`) como en el detalle (`ExpenseDetailScreen.js`), la app muestra la miniatura local con la etiqueta **"Comprobante en cola offline"**.
5. Al reconectar (`NetInfo.addEventListener`), `ExpensesContext` dispara automáticamente `processPendingReceiptQueue()`: sube cada imagen pendiente a Cloudinary, actualiza el campo `receiptUrl` del documento en Firestore mediante `updateDoc()` y limpia la entrada y el archivo local.

### 3.4. Cambiar o quitar comprobantes desde el detalle y visualización en la PWA
- **En React Native (`ExpenseDetailScreen.js`):** cualquier gasto permite **Agregar**, **Cambiar** (cámara guiada, cámara del sistema o galería) o **Quitar** su comprobante desde la pantalla de detalle usando `updateDoc()` (`updateExpenseReceipt`) o encolando offline si no hay red.
- **En la PWA (`expense-tracker-pwa`):** dado que ambos proyectos leen la misma colección de Cloud Firestore, `ExpenseCard.jsx` muestra la miniatura (`w_200,q_auto`) y `ExpenseDetailScreen.jsx` muestra el comprobante (`w_800,q_auto`) con visor a pantalla completa al tocarlo, preservando `receiptUrl` al editar gastos desde la web (`ExpensesContext.jsx`).
