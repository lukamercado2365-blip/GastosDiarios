/*
 * Archivo: src/hooks/useClipboard.js
 * Responsabilidad: hook que encapsula el estado del sensor Portapapeles (disponibilidad, diálogo previo, parseo, confirmación y copiado).
 * Se conecta con: clipboard.js, storageKeys.js, ExpenseFormScreen.js y ExpenseDetailScreen.js.
 */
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

// DECISIÓN: Encapsular el portapapeles en un hook propio mantiene a las pantallas libres de lógica de permisos, timers y manejo de errores.
export function useClipboard() {
  // Indica si la API funciona en este entorno (false deshabilita el botón y muestra aviso manual).
  const [isAvailable, setIsAvailable] = useState(true);
  // Muestra spinner mientras se lee de forma asíncrona el texto copiado.
  const [isReading, setIsReading] = useState(false);
  // Activa el feedback temporal "Copiado" durante 2 segundos en ExpenseDetailScreen.
  const [isCopied, setIsCopied] = useState(false);
  // Mensaje informativo cuando falla lectura, falta permiso o el texto no trae monto válido.
  const [error, setError] = useState(null);
  // Recuerda si el usuario ya aceptó el modal explicativo inicial (guardado en AsyncStorage).
  const [hasAcceptedExplanation, setHasAcceptedExplanation] = useState(false);
  // Controla la visibilidad del modal previo antes del primer acceso al portapapeles.
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  // Controla el modal de confirmación con monto, título y categoría detectados antes de pisar el formulario.
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  // Almacena temporalmente { amount, suggestedTitle, suggestedCategory } mientras el usuario decide confirmar.
  const [detectedExpense, setDetectedExpense] = useState(null);

  // Ref del timeout de "Copiado" para cancelarlo si se vuelve a copiar o se desmonta la pantalla.
  const copiedTimerRef = useRef(null);

  // Efecto al montar ([]): verifica disponibilidad segura (sin leer contenido) y si ya aceptó la explicación en AsyncStorage.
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

  // Lee el portapapeles bajo demanda, extrae monto/título/categoría y abre confirmación; ante falla degrada dejando el formulario intacto.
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

  // DECISIÓN: Nunca leemos al montar por privacidad; recién al tocar el botón verificamos entorno, mostramos explicación la primera vez y luego leemos.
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

  // Guarda en AsyncStorage que aceptó la explicación inicial para no repetirla y dispara la lectura.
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

  // Cierra el modal de confirmación y entrega al formulario los datos detectados para aplicarlos.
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

  // Copia texto al portapapeles y activa isCopied durante 2 segundos como feedback visual.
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
