/*
 * Archivo: src/context/ExpensesContext.js
 * Responsabilidad: gestiona el estado global de gastos en la colección compartida de Firestore y cola offline de comprobantes.
 * Se conecta con: firebase.js, cloudinary.js, receiptUploadQueue.js, App.js, WelcomeScreen.js, ExpenseFormScreen.js y ExpenseDetailScreen.js.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../services/firebase';
import { isCloudinaryConfigured, uploadReceipt } from '../services/cloudinary';
import {
  enqueuePendingReceiptUpload,
  loadPendingReceiptQueue,
  processPendingReceiptQueue,
  removePendingReceiptUpload,
} from '../services/receiptUploadQueue';

const ExpensesContext = createContext(null);

// Resuelve la colección compartida `expenses` para sincronizar en tiempo real entre React Native y la PWA.
function getExpensesCollection() {
  return collection(db, 'expenses');
}

// Resuelve la referencia a un documento de gasto puntual dentro de la colección compartida `expenses`.
function getExpenseDoc(id) {
  return doc(db, 'expenses', id);
}

// Normaliza tipos y nombres de campos antes de escribir en Firestore; guarda title y description por compatibilidad con sprints previos.
function normalizeExpensePayload(data) {
  const title = data.title || data.description || 'Sin título';
  const categoryName = typeof data.category === 'object' && data.category !== null
    ? data.category.label
    : (data.category || 'Otros');

  return {
    title,
    description: title,
    amount: Number(data.amount) || 0,
    category: categoryName,
    notes: data.notes || '',
    receiptUrl: data.receiptUrl ?? null,
  };
}

// Proveedor global que expone la lista combinada de gastos, operaciones CRUD y sincronización automática de fotos pendientes.
export function ExpensesProvider({ children }) {
  // Gastos recibidos directamente desde Firestore (sin enriquecer con la cola local).
  const [rawExpenses, setRawExpenses] = useState([]);
  // Se marca en true cuando llega el primer snapshot de Firestore (o al inicio si Firebase no está configurado).
  const [isLoaded, setIsLoaded] = useState(() => !isFirebaseConfigured || !db);
  // Comprobantes guardados localmente que esperan conexión para subirse a Cloudinary.
  const [pendingReceipts, setPendingReceipts] = useState([]);
  // Indica que la cola local de AsyncStorage ya se leyó en memoria antes de intentar vaciarla.
  const [isQueueLoaded, setIsQueueLoaded] = useState(false);
  // Muestra el banner azul "Subiendo comprobantes pendientes…" mientras corre la cola.
  const [isSyncingReceipts, setIsSyncingReceipts] = useState(false);
  // Ref espejo para que callbacks y listeners de red lean siempre la cola actual sin recrearse.
  const pendingReceiptsRef = useRef([]);

  useEffect(() => {
    pendingReceiptsRef.current = pendingReceipts;
  }, [pendingReceipts]);

  // Efecto de inicio ([]): hidrata desde AsyncStorage los comprobantes pendientes que sobrevivieron a cierres de la app.
  useEffect(() => {
    let mounted = true;
    loadPendingReceiptQueue()
      .then((queue) => {
        if (mounted) {
          pendingReceiptsRef.current = queue;
          setPendingReceipts(queue);
          setIsQueueLoaded(true);
        }
      })
      .catch(() => {
        if (mounted) {
          setIsQueueLoaded(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Efecto de suscripción ([]): escucha cambios en tiempo real en la colección compartida `expenses`.
  // DECISIÓN: includeMetadataChanges: true expone hasPendingWrites para avisar qué gastos están solo en la Sync Queue en RAM.
  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return undefined;
    }

    const expensesQuery = query(getExpensesCollection(), orderBy('createdAt', 'desc'));
    return onSnapshot(
      expensesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setRawExpenses(snapshot.docs.map((expenseDoc) => {
          const data = expenseDoc.data();
          return {
            ...data,
            id: expenseDoc.id,
            createdAt: data.createdAt?.toDate?.().toISOString() ?? data.createdAt ?? '',
            hasPendingWrites: Boolean(expenseDoc.metadata?.hasPendingWrites),
          };
        }));
        setIsLoaded(true);
      },
      (error) => {
        console.error('Error al sincronizar gastos desde Firestore:', error);
        setIsLoaded(true);
      }
    );
  }, []);

  // Actualiza únicamente el campo receiptUrl de un gasto existente en Firestore mediante updateDoc.
  const updateExpenseReceipt = useCallback(async (id, receiptUrl) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return null;
    }

    return updateDoc(getExpenseDoc(id), { receiptUrl: receiptUrl ?? null });
  }, []);

  // Procesa la cola offline: sube cada foto a Cloudinary y actualiza su receiptUrl en Firestore.
  const flushPendingReceipts = useCallback(async () => {
    if (!isFirebaseConfigured || !db || !isCloudinaryConfigured) {
      return { processed: 0, failed: 0, queue: pendingReceiptsRef.current };
    }

    setIsSyncingReceipts(true);
    try {
      const result = await processPendingReceiptQueue({
        uploadFn: uploadReceipt,
        updateReceiptFn: (expenseId, secureUrl) => updateExpenseReceipt(expenseId, secureUrl),
      });
      pendingReceiptsRef.current = result.queue;
      setPendingReceipts(result.queue);
      return result;
    } finally {
      setIsSyncingReceipts(false);
    }
  }, [updateExpenseReceipt]);

  // Efecto de reconexión ([flushPendingReceipts, isQueueLoaded]): vacía la cola offline apenas hay internet tras hidratar AsyncStorage.
  useEffect(() => {
    if (!isQueueLoaded || !isFirebaseConfigured || !db || !isCloudinaryConfigured) {
      return undefined;
    }

    let active = true;
    let previousOnline = null;

    const handleNetworkState = (state) => {
      if (!active || !state) return;
      const isOnline = state.isConnected !== false && state.isInternetReachable !== false;
      const shouldFlush = previousOnline === null ? isOnline : (!previousOnline && isOnline);
      previousOnline = isOnline;

      if (shouldFlush && pendingReceiptsRef.current.length > 0) {
        // Si volvió internet y quedaron fotos en cola, las sube automáticamente a Cloudinary.
        flushPendingReceipts().catch((error) => {
          console.warn('Error al vaciar cola de comprobantes offline:', error);
        });
      }
    };

    NetInfo.fetch().then(handleNetworkState).catch(() => {});
    const unsubscribe = NetInfo.addEventListener(handleNetworkState);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [flushPendingReceipts, isQueueLoaded]);

  // Guarda la foto en almacenamiento persistente y la suma a la cola offline asociada al expenseId.
  const queueReceiptUpload = useCallback(async (expenseId, receiptFile) => {
    const nextQueue = await enqueuePendingReceiptUpload({
      expenseId,
      userId: null,
      uri: receiptFile?.uri,
      name: receiptFile?.name || 'receipt.jpg',
      type: receiptFile?.type || 'image/jpeg',
    });
    pendingReceiptsRef.current = nextQueue;
    setPendingReceipts(nextQueue);
    return nextQueue;
  }, []);

  // Elimina una entrada de la cola offline y borra su copia local del disco si existía.
  const cancelPendingReceiptUpload = useCallback(async (expenseId) => {
    const nextQueue = await removePendingReceiptUpload(expenseId);
    pendingReceiptsRef.current = nextQueue;
    setPendingReceipts(nextQueue);
    return nextQueue;
  }, []);

  // Crea un gasto en Firestore y devuelve { id, promise }.
  // DECISIÓN: Usa doc() + setDoc() en lugar de addDoc() para obtener el ID sincrónicamente offline y poder encolar la foto de inmediato.
  const addExpense = useCallback((data) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return { id: null, promise: Promise.resolve(null) };
    }

    // doc() crea el ID al instante sin esperar red; setDoc() guarda los datos del gasto ahí adentro.
    const newDocRef = doc(getExpensesCollection());
    const writePromise = setDoc(newDocRef, {
      ...normalizeExpensePayload(data),
      createdAt: serverTimestamp(),
    });

    return {
      id: newDocRef.id,
      promise: writePromise,
    };
  }, []);

  // Actualiza los campos de un gasto existente en Firestore usando updateDoc().
  const updateExpense = useCallback(async (id, data) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return null;
    }

    return updateDoc(getExpenseDoc(id), normalizeExpensePayload(data));
  }, []);

  // Limpia cualquier comprobante pendiente en cola y elimina el documento de Firestore con deleteDoc().
  const removeExpense = useCallback(async (id) => {
    await cancelPendingReceiptUpload(id);
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return Promise.resolve();
    }
    return deleteDoc(getExpenseDoc(id));
  }, [cancelPendingReceiptUpload]);

  // Combina los gastos de Firestore con la cola local usando useMemo para mostrar miniaturas locales sin esperar a la nube.
  const expenses = useMemo(() => {
    if (pendingReceipts.length === 0) {
      return rawExpenses;
    }

    const pendingMap = new Map(
      pendingReceipts.map((item) => [String(item.expenseId), item])
    );

    return rawExpenses.map((expense) => {
      const pending = pendingMap.get(String(expense.id));
      if (!pending) {
        return expense;
      }
      return {
        ...expense,
        hasPendingReceiptUpload: true,
        pendingReceiptLocalUri: pending.localUri,
      };
    });
  }, [rawExpenses, pendingReceipts]);

  return (
    <ExpensesContext.Provider
      value={{
        expenses,
        isLoaded,
        userId: null,
        pendingReceiptsCount: pendingReceipts.length,
        isSyncingReceipts,
        addExpense,
        updateExpense,
        updateExpenseReceipt,
        removeExpense,
        queueReceiptUpload,
        cancelPendingReceiptUpload,
        flushPendingReceipts,
      }}
    >
      {children}
    </ExpensesContext.Provider>
  );
}

// Hook de acceso al contexto de gastos; lanza error claro si se invoca fuera de ExpensesProvider.
export function useExpenses() {
  const context = useContext(ExpensesContext);
  if (!context) throw new Error('useExpenses debe ser utilizado dentro de un ExpensesProvider');
  return context;
}

export default ExpensesContext;
