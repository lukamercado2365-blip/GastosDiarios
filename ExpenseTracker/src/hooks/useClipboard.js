// Hook que encapsula disponibilidad, explicación previa, lectura/confirmación y copia en el portapapeles.
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STORAGE_KEYS } from '../constants/storageKeys';
import {
  detectCategoryFromText,
  isClipboardAvailable,
  parseAmountFromText,
  readClipboardText,
  suggestTitleFromText,
  writeClipboardText,
} from '../services/clipboard';

export function useClipboard() {
  // Estados de disponibilidad, progreso, modales de explicación/confirmación y datos detectados
  const [isAvailable, setIsAvailable] = useState(true);
  const [isReading, setIsReading] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [error, setError] = useState(null);
  const [hasAcceptedExplanation, setHasAcceptedExplanation] = useState(false);
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [detectedExpense, setDetectedExpense] = useState(null);

  const copiedTimerRef = useRef(null);

  // Al montar: verifica si el portapapeles funciona en el entorno y si ya aceptó la explicación previa
  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      try {
        const [available, acceptedValue] = await Promise.all([
          isClipboardAvailable(),
          AsyncStorage.getItem(STORAGE_KEYS.CLIPBOARD_EXPLANATION_ACCEPTED).catch(() => null),
        ]);

        if (!isMounted) {
          return;
        }

        setIsAvailable(available);
        if (!available) {
          setError(
            'El portapapeles no está disponible en este entorno (en web requiere HTTPS y permiso habilitado). Podés cargar el gasto manualmente.'
          );
        }
        setHasAcceptedExplanation(acceptedValue === 'true');
      } catch {
        if (isMounted) {
          setIsAvailable(false);
          setError('No se pudo verificar el acceso al portapapeles. Podés cargar el gasto manualmente.');
        }
      }
    };

    initialize();

    return () => {
      isMounted = false;
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  // Lee el portapapeles, extrae monto/título/categoría y pide confirmación antes de llenar el formulario.
  const readAndDetect = useCallback(async () => {
    setIsReading(true);
    setError(null);

    try {
      const text = await readClipboardText();
      if (!text || !text.trim()) {
        setError('El portapapeles está vacío o no contiene texto. Copiá un monto o comprobante e intentá de nuevo.');
        return null;
      }

      const amount = parseAmountFromText(text);
      if (amount === null) {
        setError('No se detectó un monto válido en el texto copiado (ej. "$1.250,50" o "3200"). El formulario quedó intacto.');
        return null;
      }

      const suggestedTitle = suggestTitleFromText(text);
      const suggestedCategory = detectCategoryFromText(text);
      const detected = {
        amount,
        suggestedTitle,
        suggestedCategory,
      };

      setDetectedExpense(detected);
      setConfirmationVisible(true);
      return detected;
    } catch (err) {
      if (err?.code === 'CLIPBOARD_PERMISSION_DENIED') {
        setIsAvailable(false);
        setError('Permiso de portapapeles denegado. Podés habilitarlo en la configuración o cargar el gasto manualmente.');
      } else if (err?.code === 'CLIPBOARD_UNAVAILABLE') {
        setIsAvailable(false);
        setError('El portapapeles no está disponible en este entorno. Podés cargar el gasto manualmente.');
      } else {
        setError('No se pudo leer el portapapeles. Podés seguir cargando el gasto manualmente.');
      }
      return null;
    } finally {
      setIsReading(false);
    }
  }, []);

  // Acción del botón "Pegar": muestra explicación la primera vez o lee directo si ya la aceptó
  const pasteFromClipboard = useCallback(async () => {
    setError(null);

    const available = await isClipboardAvailable();
    if (!available) {
      setIsAvailable(false);
      setError('El portapapeles no está disponible en este entorno. Podés cargar el gasto manualmente.');
      return;
    }

    if (!hasAcceptedExplanation) {
      setPrePermissionVisible(true);
      return;
    }

    await readAndDetect();
  }, [hasAcceptedExplanation, readAndDetect]);

  // Guarda que el usuario aceptó la explicación inicial y ejecuta la lectura
  const confirmPrePermission = useCallback(async () => {
    setPrePermissionVisible(false);
    setHasAcceptedExplanation(true);

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.CLIPBOARD_EXPLANATION_ACCEPTED, 'true');
    } catch {
      // Si falla guardar la preferencia, igualmente continuamos con la lectura solicitada
    }

    await readAndDetect();
  }, [readAndDetect]);

  const dismissPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
  }, []);

  // Devuelve los datos detectados para rellenar el formulario al confirmar en el modal
  const confirmDetectedExpense = useCallback(() => {
    const selected = detectedExpense;
    setConfirmationVisible(false);
    setDetectedExpense(null);
    return selected;
  }, [detectedExpense]);

  const cancelDetectedExpense = useCallback(() => {
    setConfirmationVisible(false);
    setDetectedExpense(null);
  }, []);

  const copyToClipboard = useCallback(async (text) => {
    const success = await writeClipboardText(text);
    if (!success) {
      setError('No se pudo copiar el resumen al portapapeles.');
      return false;
    }

    setError(null);
    setIsCopied(true);
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = setTimeout(() => {
      setIsCopied(false);
    }, 2000);
    return true;
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    isAvailable,
    isReading,
    isCopied,
    error,
    prePermissionVisible,
    confirmationVisible,
    detectedExpense,
    pasteFromClipboard,
    confirmPrePermission,
    dismissPrePermission,
    confirmDetectedExpense,
    cancelDetectedExpense,
    copyToClipboard,
    clearError,
  };
}
