// Contexto global de gastos: Auth anónimo, sincronización real-time con Firestore y cola offline de fotos.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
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
import { auth, db, isFirebaseConfigured } from '../services/firebase';
import { isCloudinaryConfigured, uploadReceipt } from '../services/cloudinary';
import {
  enqueuePendingReceiptUpload,
  loadPendingReceiptQueue,
  processPendingReceiptQueue,
  removePendingReceiptUpload,
} from '../services/receiptUploadQueue';

const ExpensesContext = createContext(null);

// Helpers para apuntar a la subcolección privada del usuario y normalizar campos antes de guardar
function getExpensesCollection(uid) {
  return uid ? collection(db, 'users', uid, 'expenses') : collection(db, 'expenses');
}

function getExpenseDoc(uid, id) {
  return uid ? doc(db, 'users', uid, 'expenses', id) : doc(db, 'expenses', id);
}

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

export function ExpensesProvider({ children }) {
  // Estados de lista cruda de Firestore, auth, carga inicial y cola de comprobantes offline
  const [rawExpenses, setRawExpenses] = useState([]);
  const [isLoaded, setIsLoaded] = useState(() => !isFirebaseConfigured || !db);
  const [userId, setUserId] = useState(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseConfigured || !auth);
  const [pendingReceipts, setPendingReceipts] = useState([]);
  const [isQueueLoaded, setIsQueueLoaded] = useState(false);
  const [isSyncingReceipts, setIsSyncingReceipts] = useState(false);
  const userIdRef = useRef(null);
  const pendingReceiptsRef = useRef([]);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    pendingReceiptsRef.current = pendingReceipts;
  }, [pendingReceipts]);

  // Al iniciar la app: lee desde AsyncStorage las fotos pendientes que quedaron en cola offline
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

  // Inicia sesión anónima automática para aislar los gastos por usuario en Firestore.
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      return undefined;
    }

    return onAuthStateChanged(auth, (user) => {
      if (user) {
        setUserId(user.uid);
        setAuthReady(true);
      } else {
        signInAnonymously(auth).catch((error) => {
          console.error('Error al iniciar sesión anónima en Firebase Auth:', error);
          setAuthReady(true);
        });
      }
    });
  }, []);

  // Suscripción en tiempo real a Firestore; includeMetadataChanges detecta escrituras offline pendientes.
  useEffect(() => {
    if (!authReady || !isFirebaseConfigured || !db) {
      return undefined;
    }

    const expensesQuery = query(getExpensesCollection(userId), orderBy('createdAt', 'desc'));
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
  }, [authReady, userId]);

  // Actualiza solo la URL del comprobante en Firestore usando updateDoc
  const updateExpenseReceipt = useCallback(async (id, receiptUrl, explicitUserId = undefined) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return null;
    }

    const targetUid = explicitUserId !== undefined ? explicitUserId : userIdRef.current;
    return updateDoc(getExpenseDoc(targetUid, id), { receiptUrl: receiptUrl ?? null });
  }, []);

  // Sube todas las fotos pendientes de la cola a Cloudinary y actualiza cada gasto en Firestore
  const flushPendingReceipts = useCallback(async () => {
    if (!isFirebaseConfigured || !db || !isCloudinaryConfigured) {
      return { processed: 0, failed: 0, queue: pendingReceiptsRef.current };
    }

    setIsSyncingReceipts(true);
    try {
      const result = await processPendingReceiptQueue({
        uploadFn: uploadReceipt,
        updateReceiptFn: (expenseId, secureUrl, queuedUid) =>
          updateExpenseReceipt(expenseId, secureUrl, queuedUid ?? userIdRef.current),
      });
      pendingReceiptsRef.current = result.queue;
      setPendingReceipts(result.queue);
      return result;
    } finally {
      setIsSyncingReceipts(false);
    }
  }, [updateExpenseReceipt]);

  // Al iniciar online o recuperar conectividad, intentamos subir los comprobantes pendientes en cola.
  useEffect(() => {
    if (!authReady || !isQueueLoaded || !isFirebaseConfigured || !db || !isCloudinaryConfigured) {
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
  }, [authReady, flushPendingReceipts, isQueueLoaded]);

  // Operaciones sobre la cola local de fotos (agregar o cancelar un pendiente)
  const queueReceiptUpload = useCallback(async (expenseId, receiptFile) => {
    const nextQueue = await enqueuePendingReceiptUpload({
      expenseId,
      userId: userIdRef.current,
      uri: receiptFile?.uri,
      name: receiptFile?.name || 'receipt.jpg',
      type: receiptFile?.type || 'image/jpeg',
    });
    pendingReceiptsRef.current = nextQueue;
    setPendingReceipts(nextQueue);
    return nextQueue;
  }, []);

  const cancelPendingReceiptUpload = useCallback(async (expenseId) => {
    const nextQueue = await removePendingReceiptUpload(expenseId);
    pendingReceiptsRef.current = nextQueue;
    setPendingReceipts(nextQueue);
    return nextQueue;
  }, []);

  // CRUD en Firestore: addExpense usa doc()+setDoc() para tener el ID ya disponible offline
  const addExpense = useCallback((data) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return { id: null, promise: Promise.resolve(null) };
    }

    const newDocRef = doc(getExpensesCollection(userIdRef.current));
    const writePromise = setDoc(newDocRef, {
      ...normalizeExpensePayload(data),
      createdAt: serverTimestamp(),
    });

    // Devolvemos la referencia con `.id` disponible inmediatamente (útil offline) y la promesa adjunta.
    return {
      id: newDocRef.id,
      promise: writePromise,
    };
  }, []);

  // Actualiza título, monto, categoría, notas o comprobante de un gasto existente
  const updateExpense = useCallback(async (id, data) => {
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return null;
    }

    return updateDoc(getExpenseDoc(userIdRef.current, id), normalizeExpensePayload(data));
  }, []);

  // Borra el gasto de Firestore y limpia su foto pendiente de la cola offline si tenía
  const removeExpense = useCallback(async (id) => {
    await cancelPendingReceiptUpload(id);
    if (!isFirebaseConfigured || !db) {
      console.warn('Firestore no está configurado. Verificá las variables EXPO_PUBLIC_FIREBASE_*.');
      return Promise.resolve();
    }
    return deleteDoc(getExpenseDoc(userIdRef.current, id));
  }, [cancelPendingReceiptUpload]);

  // Combina los gastos de Firestore con la cola local para mostrar miniaturas offline pendientes.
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
        userId,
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

export function useExpenses() {
  const context = useContext(ExpensesContext);
  if (!context) throw new Error('useExpenses debe ser utilizado dentro de un ExpensesProvider');
  return context;
}

export default ExpensesContext;
