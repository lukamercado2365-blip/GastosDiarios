# Guardado de comprobantes en dispositivos

La carga del comprobante y el guardado del gasto son dos operaciones distintas. Cloudinary necesita conexión para recibir la imagen, mientras que Firestore puede aceptar el gasto y sincronizarlo más tarde.

Al tocar **Guardar**, `ExpenseFormScreen` valida los datos y, si hay una imagen seleccionada, espera a `uploadReceipt()` en `src/services/cloudinary.js`. Durante la subida muestra **“Subiendo comprobante…”** y deshabilita el botón para evitar envíos duplicados. Cuando Cloudinary devuelve `secure_url`, la pantalla pasa esa URL como `receiptUrl` a `addExpense()` (o a `updateExpense()` al editar). El provider guarda ese campo junto con el gasto en Firestore. Sin imagen, el campo se guarda como `null`; al editar un gasto con comprobante existente, la URL se conserva si no se adjunta una nueva imagen.

Si la subida falla, la pantalla ofrece **Reintentar** o **Guardar sin comprobante**. La primera opción vuelve a intentar la subida; la segunda continúa con `receiptUrl: null` para un gasto nuevo. Así, una escritura de Firestore que puede quedar pendiente offline no se confunde con la subida, que requiere conexión en ese momento.

El listado usa `getReceiptThumbnail(url, 200)` para mostrar una miniatura de Cloudinary. El detalle solicita una imagen de 800 píxeles y permite abrir la URL original en un visor a pantalla completa. La transformación se agrega después de `/upload/` y no cambia la URL que queda almacenada en Firestore.
