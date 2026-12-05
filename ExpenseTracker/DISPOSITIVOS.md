# Guardado de comprobantes en dispositivos

La carga del comprobante y el guardado del gasto son dos operaciones distintas. Cloudinary necesita conexión para recibir la imagen, mientras que Firestore puede aceptar el gasto y sincronizarlo más tarde.

Al tocar **Guardar**, `ExpenseFormScreen` valida los datos y, si hay una imagen seleccionada, espera a `uploadReceipt()` en `src/services/cloudinary.js`. Durante la subida muestra **“Subiendo comprobante…”** y deshabilita el botón para evitar envíos duplicados. Cuando Cloudinary devuelve `secure_url`, la pantalla pasa esa URL como `receiptUrl` a `addExpense()` (o a `updateExpense()` al editar). El provider guarda ese campo junto con el gasto en Firestore. Sin imagen, el campo se guarda como `null`; al editar un gasto con comprobante existente, la URL se conserva si no se adjunta una nueva imagen.

Si la subida falla, la pantalla ofrece **Reintentar** o **Guardar sin comprobante**. La primera opción vuelve a intentar la subida; la segunda continúa con `receiptUrl: null` para un gasto nuevo. Así, una escritura de Firestore que puede quedar pendiente offline no se confunde con la subida, que requiere conexión en ese momento.

El listado usa `getReceiptThumbnail(url, 200)` para mostrar una miniatura de Cloudinary. El detalle solicita una imagen de 800 píxeles y permite abrir la URL original en un visor a pantalla completa. La transformación se agrega después de `/upload/` y no cambia la URL que queda almacenada en Firestore.

---

## Sensor: Portapapeles

### 1. Sensor elegido y uso dentro de ExpenseTracker
- **Capacidad del dispositivo elegida:** Portapapeles del sistema (*Clipboard*).
- **Uso en la app:**
  - En `ExpenseFormScreen` (`src/Screens/ExpenseFormScreen.js`), el botón **"Pegar desde el portapapeles"** permite leer bajo demanda un texto copiado (por ejemplo un comprobante de transferencia, mensaje de WhatsApp o monto copiado desde el home banking), extraer automáticamente el monto (incluyendo formatos argentinos como `"$1.250,50"`, `"1250,5"`, `"ARS 3.200"`, `"$ 3200"`) y sugerir un nombre/descripción cuando el texto contiene palabras útiles. Antes de modificar el formulario, la app muestra un diálogo de confirmación con los datos detectados (y avisa explícitamente si va a reemplazar campos que ya tenían texto).
  - En `ExpenseDetailScreen` (`src/Screens/ExpenseDetailScreen.js`), el botón **"Copiar resumen"** copia al portapapeles una línea con título, monto, categoría y fecha del gasto, mostrando feedback visual `"Copiado"`.
- **Privacidad:** la app **nunca** lee el portapapeles automáticamente al abrir la pantalla ni registra en consola (`console.log`) el texto leído. Solo accede al portapapeles cuando la persona usuaria toca explícitamente el botón.

### 2. Librería / API utilizada y por qué se eligió
- **Librería:** `expo-clipboard` (`~57.0.2`, instalada mediante `npx expo install expo-clipboard` para compatibilidad con Expo SDK 57).
- **Encapsulamiento:**
  - `src/services/clipboard.js` es el único módulo del proyecto que importa `expo-clipboard`. Expone `isClipboardAvailable()`, `readClipboardText()`, `writeClipboardText(text)` y las funciones puras de parseo `parseAmountFromText(text)` y `suggestTitleFromText(text)`.
  - `src/hooks/useClipboard.js` concentra el estado de disponibilidad, lectura, copiado, error, diálogo previo de explicación (persistido con `AsyncStorage`) y confirmación de datos detectados. Las pantallas consumen únicamente este hook.
- **Por qué se eligió frente a alternativas:**
  - Frente al módulo deprecado `Clipboard` del core de React Native (ya removido del núcleo en versiones actuales) y a `@react-native-clipboard/clipboard` (librería de terceros), `expo-clipboard` es el módulo oficial mantenido para Expo SDK 57, funciona en Android, iOS y Web con una sola API asíncrona (`getStringAsync`, `setStringAsync`), contempla la etiqueta `android.isSensitive` y el componente nativo `ClipboardPasteButton` para iOS 16+ si en el futuro se quisiera evitar el diálogo del sistema.

### 3. Permisos y comportamiento por plataforma (verificado en Expo SDK 57)
`expo-clipboard` **no** expone métodos tipo `getPermissionsAsync()` / `requestPermissionsAsync()`: el acceso se solicita *just-in-time* en el momento en que la app llama a `getStringAsync()`.

| Plataforma | Permisos y avisos del sistema | Restricciones verificadas en la doc y código de SDK 57 |
| --- | --- | --- |
| **Android** | No requiere declarar un permiso en tiempo de instalación ni en `AndroidManifest` para `getStringAsync()` / `setStringAsync()`. Desde Android 12/13+, el sistema operativo muestra automáticamente una notificación tipo *toast* informando que la app pegó contenido del portapapeles. | En Android 10+ el acceso al portapapeles está restringido si la app está en segundo plano (solo puede leerse cuando está en primer plano y con foco, lo cual coincide con el botón bajo demanda). |
| **iOS** | Desde **iOS 16+**, al invocar `getStringAsync()` sobre texto copiado en otra aplicación, el sistema muestra un aviso nativo pidiendo permiso para pegar. | Si la persona rechaza el permiso en iOS 16+, `getStringAsync()` devuelve cadena vacía (`""`); por limitación del SO no se puede distinguir entre portapapeles vacío y permiso denegado. (Expo ofrece `ClipboardPasteButton` / `UIPasteControl` para evitar el diálogo del sistema en iOS 16+). |
| **Web** | Usa la **AsyncClipboard API** (`navigator.clipboard.readText` / `read` / `writeText`). Al leer con `getStringAsync()`, el navegador pide permiso explícito para *"ver texto e imágenes copiados en el portapapeles"* (`clipboard-read`). | Requiere **contexto seguro** (`HTTPS` o `localhost`), gesto del usuario e implementaciones que varían según navegador (WebKit/Safari restringe ciertas lecturas asíncronas). Si `navigator.clipboard` no existe o el permiso está denegado, `expo-clipboard` lanza `ClipboardUnavailableException` (`ERR_CLIPBOARD_UNAVAILABLE`) o `NoPermissionException` (`ERR_NO_PERMISSION`). |

- **Explicación previa propia (Pre-Permission Dialog):** antes de leer el portapapeles por primera vez, `useClipboard` muestra un modal explicativo propio en `ExpenseFormScreen` detallando para qué se lee el portapapeles y aclarando que nunca se aplica nada sin confirmación. Al aceptar (**"Continuar"**), se guarda en `AsyncStorage` (`@expensetracker/clipboard_explanation_accepted`) para no repetirlo en cada uso.

### 4. Tabla de compatibilidad

> **Nota:** Las filas correspondientes a dispositivos físicos y navegadores reales quedan marcadas como **"pendiente de probar"** para que el equipo registre sus pruebas manuales con Expo Go y navegadores reales.

| Dispositivo / Navegador | Versión de SO | Resultado | Observaciones |
| --- | --- | --- | --- |
| Android físico (Expo Go) | Android (pendiente) | pendiente de probar | Verificar modal de explicación previa, lectura de texto copiado desde otra app, toast del sistema al pegar y flujo de confirmación. |
| iOS físico (Expo Go) | iOS 16+ (pendiente) | pendiente de probar | Verificar el prompt nativo de pegado de iOS 16+ y comportamiento si se deniega ("No permitir pegar" → devuelve vacío). |
| Navegador móvil / desktop (Expo Web sobre HTTPS / localhost) | Chrome / Edge / Safari (pendiente) | pendiente de probar | Verificar prompt de permiso `clipboard-read` del navegador y copiado en `ExpenseDetailScreen`. |
| Verificación estática y lógica de parseo en entorno Node.js (Windows 11) | Node.js v20.20.0 | funciona parcialmente | Se verificó en esta sesión la instalación de `expo-clipboard` (`~57.0.2`), `npx expo lint`, `npx expo-doctor` y las funciones puras `parseAmountFromText` y `suggestTitleFromText` con casos reales. No reemplaza la prueba en dispositivo físico ni en navegador real. |

### 5. Qué pasa cuando no está disponible o se rechaza / falla el acceso
- **Verificación previa segura (`isClipboardAvailable()`):** al iniciar el hook y antes de leer, verifica sin abrir diálogos ni leer contenido si `Clipboard.getStringAsync` existe y, en Web, si el contexto es seguro (`window.isSecureContext !== false`), existe `navigator.clipboard` y `navigator.permissions.query({ name: 'clipboard-read' })` no está en `'denied'`.
- **Si no está disponible o el permiso fue denegado:** el botón **"Pegar desde el portapapeles"** se deshabilita visualmente y debajo aparece un aviso claro explicando el motivo (por ejemplo, requerimiento de HTTPS/permiso en Web o permiso denegado) e indicando que el gasto puede cargarse manualmente.
- **Si falla la lectura o el portapapeles está vacío / sin monto:** todas las llamadas están envueltas en `try/catch`; ante portapapeles vacío, texto sin números reconocibles o rechazo en tiempo de ejecución (`CLIPBOARD_PERMISSION_DENIED` / `CLIPBOARD_UNAVAILABLE` / error genérico), se muestra un mensaje informativo debajo del botón y el formulario permanece intacto, 100% operable manualmente.
- **Si se cancela la explicación previa o la confirmación:** no se lee el portapapeles (si cancela el pre-diálogo) ni se sobrescriben los campos `Nombre` o `Monto`.

### 6. Implementación equivalente en la PWA y diferencias técnicas
Sí podría implementarse en `expense-tracker-pwa` reutilizando las mismas funciones puras de parseo (`parseAmountFromText` y `suggestTitleFromText`), pero con diferencias importantes propias del entorno web:
1. **API nativa del navegador:** en la PWA se usaría directamente la **Clipboard API asíncrona** (`navigator.clipboard.readText()` y `navigator.clipboard.writeText()`), sin necesidad de `expo-clipboard`.
2. **Contexto seguro obligatorio:** `navigator.clipboard` solo existe en orígenes seguros (`https://` o `http://localhost`). Si se prueba la PWA en red local por `http://192.168.x.x`, la lectura del portapapeles no estará disponible.
3. **Permiso `clipboard-read` y gesto del usuario:** los navegadores exigen que la lectura ocurra dentro de un gesto directo del usuario (clic/tap) y muestran un prompt propio para el permiso `"clipboard-read"`. Si el usuario lo bloquea, debe rehabilitarlo desde el candado de la barra de direcciones.
4. **Soporte desigual entre navegadores:** Chrome/Edge soportan `navigator.permissions.query({ name: 'clipboard-read' })`, mientras que Firefox y Safari tienen restricciones distintas (Safari suele mostrar un menú contextual `"Pegar"` en cada lectura programática y no soporta consultar `clipboard-read` en la Permissions API).
5. **Escritura (`Copiar resumen`):** `navigator.clipboard.writeText()` suele permitirse con menos fricción tras un clic del usuario, aunque en navegadores antiguos o contextos no seguros puede requerir fallback o fallar si no hay foco activo.

### 7. Evidencias (capturas y/o video)

> **Nota para el equipo:** Guardar las capturas tomadas en dispositivos reales dentro de `docs/evidencias/` antes de presentar la entrega. Los archivos listados abajo sirven como referencia para que el equipo los complete tras probar en teléfono físico.

- `docs/evidencias/portapapeles-pre-permiso.jpg` — Diálogo previo explicando por qué se solicita leer el portapapeles la primera vez.
- `docs/evidencias/portapapeles-confirmacion.jpg` — Modal de confirmación mostrando el monto y nombre detectados antes de completar el formulario.
- `docs/evidencias/portapapeles-formulario-completado.jpg` — Formulario `ExpenseFormScreen` con los campos precargados tras aceptar la confirmación.
- `docs/evidencias/portapapeles-vacio.jpg` — Mensaje de degradación elegante cuando el portapapeles está vacío, no tiene monto o no tiene permiso disponible.
