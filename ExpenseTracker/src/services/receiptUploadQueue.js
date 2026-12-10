/*
 * Archivo: src/services/receiptUploadQueue.js
 * Responsabilidad: administra la cola persistente offline de comprobantes (copia en disco + metadatos en AsyncStorage) y su sincronización secuencial.
 * Se conecta con: storageKeys.js, ExpensesContext.js, cloudinary.js y expo-file-system.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File as ExpoFile, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { STORAGE_KEYS } from '../constants/storageKeys';

// Lock en memoria para impedir que dos eventos de red disparen subidas duplicadas al mismo tiempo.
let activeFlushPromise = null;

// Copia la foto desde el caché temporal hacia Paths.document/pending-receipts/ para que el SO no la borre antes de reconectar.
// DECISIÓN: Guardar en Paths.document evita perder la foto si Android/iOS limpia la carpeta temporal entre sesiones.
export async function persistReceiptFileLocally(uri) {
  if (!uri || Platform.OS === 'web') {
    return uri;
  }

  try {
    // Crea la carpeta permanente "pending-receipts" y copia la foto ahí (fuera del caché temporal).
    const dir = new Directory(Paths.document, 'pending-receipts');
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }

    const fileName = `receipt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const destFile = new ExpoFile(dir, fileName);
    const sourceFile = new ExpoFile(uri);
    await sourceFile.copy(destFile);
    return destFile.uri || uri;
  } catch (error) {
    console.warn('No se pudo copiar el comprobante a almacenamiento persistente; usando URI original:', error);
    return uri;
  }
}

// Elimina del almacenamiento permanente la copia local del comprobante cuando ya subió o se canceló.
export async function deleteLocalReceiptFile(localUri) {
  if (!localUri || Platform.OS === 'web' || !String(localUri).includes('pending-receipts')) {
    return;
  }

  try {
    // Una vez subida o cancelada, borra la foto local para no llenar la memoria del teléfono.
    const targetFile = new ExpoFile(localUri);
    if (targetFile.exists) {
      targetFile.delete();
    }
  } catch (error) {
    console.warn('No se pudo eliminar el archivo local temporal de comprobante:', error);
  }
}

// Lee desde AsyncStorage ('@expensetracker/pending_receipt_uploads') el arreglo de comprobantes pendientes.
export async function loadPendingReceiptQueue(storage = AsyncStorage) {
  try {
    const raw = await storage.getItem(STORAGE_KEYS.PENDING_RECEIPT_UPLOADS);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Error al leer la cola de comprobantes pendientes:', error);
    return [];
  }
}

// Persiste el arreglo completo de pendientes en AsyncStorage bajo STORAGE_KEYS.PENDING_RECEIPT_UPLOADS.
export async function savePendingReceiptQueue(items, storage = AsyncStorage) {
  const safeItems = Array.isArray(items) ? items : [];
  await storage.setItem(STORAGE_KEYS.PENDING_RECEIPT_UPLOADS, JSON.stringify(safeItems));
  return safeItems;
}

// Copia la foto a disco permanente y registra o reemplaza la entrada del expenseId en la cola offline.
export async function enqueuePendingReceiptUpload(
  { expenseId, userId = null, uri, name = 'receipt.jpg', type = 'image/jpeg' },
  storage = AsyncStorage,
  persistFileFn = persistReceiptFileLocally,
  deleteFileFn = deleteLocalReceiptFile
) {
  if (!expenseId || !uri) {
    throw new Error('Se requiere expenseId y uri para encolar el comprobante.');
  }

  const queue = await loadPendingReceiptQueue(storage);
  const existing = queue.find((item) => String(item.expenseId) === String(expenseId));
  const localUri = await persistFileFn(uri);

  if (existing?.localUri && existing.localUri !== localUri) {
    await deleteFileFn(existing.localUri);
  }

  const entry = {
    expenseId: String(expenseId),
    userId: userId ?? null,
    localUri,
    name,
    type,
    attempts: 0,
    queuedAt: new Date().toISOString(),
  };

  const nextQueue = [
    ...queue.filter((item) => String(item.expenseId) !== String(expenseId)),
    entry,
  ];

  await savePendingReceiptQueue(nextQueue, storage);
  return nextQueue;
}

// Quita un gasto de la cola en AsyncStorage y borra su copia local en disco.
export async function removePendingReceiptUpload(
  expenseId,
  storage = AsyncStorage,
  deleteFileFn = deleteLocalReceiptFile
) {
  const queue = await loadPendingReceiptQueue(storage);
  const target = queue.find((item) => String(item.expenseId) === String(expenseId));
  if (!target) {
    return queue;
  }

  const nextQueue = queue.filter((item) => String(item.expenseId) !== String(expenseId));
  await savePendingReceiptQueue(nextQueue, storage);
  await deleteFileFn(target.localUri);
  return nextQueue;
}

// Recorre la cola secuencialmente, sube cada foto con uploadFn, actualiza Firestore con updateReceiptFn y limpia los completados.
// DECISIÓN: activeFlushPromise evita carreras si NetInfo dispara dos reconexiones seguidas mientras ya se está subiendo la cola.
export async function processPendingReceiptQueue({
  uploadFn,
  updateReceiptFn,
  storage = AsyncStorage,
  deleteFileFn = deleteLocalReceiptFile,
}) {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    const initialQueue = await loadPendingReceiptQueue(storage);
    if (initialQueue.length === 0) {
      return { processed: 0, failed: 0, queue: [] };
    }

    let processed = 0;
    let failed = 0;

    for (const item of initialQueue) {
      // Relee la cola antes de subir por si el usuario eliminó el gasto o cambió la foto mientras esperaba.
      const currentQueue = await loadPendingReceiptQueue(storage);
      const liveItem = currentQueue.find((q) => String(q.expenseId) === String(item.expenseId));
      if (!liveItem || liveItem.queuedAt !== item.queuedAt) {
        continue;
      }

      try {
        // 1) Sube la foto a Cloudinary desde el archivo guardado en disco.
        const secureUrl = await uploadFn({
          uri: liveItem.localUri,
          name: liveItem.name || 'receipt.jpg',
          type: liveItem.type || 'image/jpeg',
        });

        // 2) Pega el link (receiptUrl) al gasto en Firestore y borra la foto local del disco.
        await updateReceiptFn(liveItem.expenseId, secureUrl, liveItem.userId);
        await removePendingReceiptUpload(liveItem.expenseId, storage, deleteFileFn);
        processed += 1;
      } catch (error) {
        console.warn(`No se pudo subir el comprobante pendiente del gasto ${liveItem.expenseId}:`, error);
        failed += 1;

        const latestQueue = await loadPendingReceiptQueue(storage);
        const updatedQueue = latestQueue.map((q) =>
          String(q.expenseId) === String(liveItem.expenseId)
            ? {
                ...q,
                attempts: (Number(q.attempts) || 0) + 1,
                lastError: error?.message || 'Error al sincronizar comprobante',
              }
            : q
        );
        await savePendingReceiptQueue(updatedQueue, storage);
      }
    }

    const finalQueue = await loadPendingReceiptQueue(storage);
    return { processed, failed, queue: finalQueue };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}
