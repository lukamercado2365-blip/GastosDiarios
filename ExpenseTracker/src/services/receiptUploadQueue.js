// Cola persistente en disco + AsyncStorage para subir comprobantes capturados sin conexión.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File as ExpoFile, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { STORAGE_KEYS } from '../constants/storageKeys';

let activeFlushPromise = null;

// Copia el archivo fuera del caché temporal hacia Paths.document para que sobreviva cierres de app.
export async function persistReceiptFileLocally(uri) {
  if (!uri || Platform.OS === 'web') {
    return uri;
  }

  try {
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

// Elimina del disco la copia local una vez que la foto ya subió a Cloudinary o se borró el gasto
export async function deleteLocalReceiptFile(localUri) {
  if (!localUri || Platform.OS === 'web' || !String(localUri).includes('pending-receipts')) {
    return;
  }

  try {
    const targetFile = new ExpoFile(localUri);
    if (targetFile.exists) {
      targetFile.delete();
    }
  } catch (error) {
    console.warn('No se pudo eliminar el archivo local temporal de comprobante:', error);
  }
}

// Lee y guarda en AsyncStorage la lista de comprobantes pendientes de subir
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

export async function savePendingReceiptQueue(items, storage = AsyncStorage) {
  const safeItems = Array.isArray(items) ? items : [];
  await storage.setItem(STORAGE_KEYS.PENDING_RECEIPT_UPLOADS, JSON.stringify(safeItems));
  return safeItems;
}

// Guarda la imagen en almacenamiento permanente y agrega el gasto a la cola offline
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

// Quita un gasto de la cola pendiente y borra su copia local del teléfono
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

// Sube de a uno los comprobantes pendientes y evita ejecuciones paralelas con activeFlushPromise.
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
      // Verificamos si el ítem no fue cancelado o reemplazado mientras se procesaban los anteriores.
      const currentQueue = await loadPendingReceiptQueue(storage);
      const liveItem = currentQueue.find((q) => String(q.expenseId) === String(item.expenseId));
      if (!liveItem || liveItem.queuedAt !== item.queuedAt) {
        continue;
      }

      try {
        const secureUrl = await uploadFn({
          uri: liveItem.localUri,
          name: liveItem.name || 'receipt.jpg',
          type: liveItem.type || 'image/jpeg',
        });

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
