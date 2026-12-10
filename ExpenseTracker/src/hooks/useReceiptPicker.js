/*
 * Archivo: src/hooks/useReceiptPicker.js
 * Responsabilidad: hook que centraliza permisos de cámara just-in-time, diálogo previo, galería, cámara guiada y optimización de comprobantes.
 * Se conecta con: receiptImage.js, ExpenseFormScreen.js y ExpenseDetailScreen.js.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import {
  getCameraPermission,
  openCameraCapture,
  openDeviceSettings,
  openGalleryPicker,
  optimizeReceiptImage,
  requestCameraPermission,
} from '../services/receiptImage';

// En iOS UIKit necesita terminar la animación de cierre del Modal (~350ms) antes de abrir ImagePicker u otro Modal.
const MODAL_DISMISS_DELAY_MS = Platform.OS === 'ios' ? 350 : 150;

// DECISIÓN: Reutilizamos este hook tanto en alta (ExpenseFormScreen) como en detalle (ExpenseDetailScreen) pasando el callback opcional onReceiptSelected.
export function useReceiptPicker({ onReceiptSelected } = {}) {
  // Imagen optimizada resultante ({ uri, width, height, originalSizeBytes, optimizedSizeBytes }).
  const [receipt, setReceipt] = useState(null);
  // Muestra spinner mientras ImageManipulator recorta/redimensiona/comprime en el teléfono.
  const [isProcessing, setIsProcessing] = useState(false);
  // Controla el modal explicativo propio previo a pedir permiso nativo de cámara.
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  // Controla la apertura del visor guiado TicketCameraModal.
  const [customCameraVisible, setCustomCameraVisible] = useState(false);
  // Recuerda si el usuario eligió cámara 'system' o 'custom' antes de pasar por el modal de pre-permiso.
  const pendingCameraModeRef = useRef('system');
  const modalTransitionTimerRef = useRef(null);

  useEffect(() => () => {
    if (modalTransitionTimerRef.current) {
      clearTimeout(modalTransitionTimerRef.current);
      modalTransitionTimerRef.current = null;
    }
  }, []);

  const scheduleAfterModalClose = useCallback((action) => {
    if (modalTransitionTimerRef.current) {
      clearTimeout(modalTransitionTimerRef.current);
    }
    modalTransitionTimerRef.current = setTimeout(() => {
      modalTransitionTimerRef.current = null;
      action();
    }, MODAL_DISMISS_DELAY_MS);
  }, []);

  // Optimiza la imagen capturada o elegida (máx. 1200 px, JPEG 0.6) y notifica a la pantalla consumidora.
  const optimizeAndSelectAsset = useCallback(async (asset) => {
    if (!asset?.uri) {
      return null;
    }

    setIsProcessing(true);
    try {
      const optimized = await optimizeReceiptImage(asset);
      setReceipt(optimized);
      if (onReceiptSelected) {
        await onReceiptSelected(optimized);
      }
      return optimized;
    } catch (error) {
      console.error('Error al optimizar el comprobante:', error);
      Alert.alert(
        'No se pudo procesar la imagen',
        'Ocurrió un error al optimizar el comprobante. Podés intentarlo de nuevo o guardar el gasto sin foto.'
      );
      return null;
    } finally {
      setIsProcessing(false);
    }
  }, [onReceiptSelected]);

  // Ignora cancelaciones del selector nativo y manda la primera foto válida a optimización.
  const processPickerResult = useCallback(async (result) => {
    if (!result || result.canceled || !result.assets?.length) {
      return null;
    }
    return optimizeAndSelectAsset(result.assets[0]);
  }, [optimizeAndSelectAsset]);

  // Abre la galería del dispositivo; funciona también como alternativa sin permiso de cámara.
  const handleGalleryPress = useCallback(async () => {
    try {
      const result = await openGalleryPicker();
      await processPickerResult(result);
    } catch (error) {
      console.error('Error al elegir imagen de la galería:', error);
      Alert.alert(
        'Error con la galería',
        'No se pudo abrir la galería de imágenes. Podés continuar cargando el gasto sin comprobante.'
      );
    }
  }, [processPickerResult]);

  // Degradación elegante si se deniega la cámara: ofrece ir a la galería o abrir Ajustes sin bloquear el gasto.
  const showDeniedFallbackAlert = useCallback(() => {
    Alert.alert(
      'Permiso de cámara denegado',
      'Podés elegir una foto del comprobante desde tu galería o habilitar el permiso de cámara desde los Ajustes del teléfono.',
      [
        { text: 'Elegir de la galería', onPress: handleGalleryPress },
        {
          text: 'Abrir Ajustes',
          onPress: () => {
            openDeviceSettings().catch(() => {
              Alert.alert('Ajustes no disponibles', 'Habilitá el permiso de cámara manualmente desde la configuración del dispositivo.');
            });
          },
        },
        { text: 'Cancelar', style: 'cancel' },
      ]
    );
  }, [handleGalleryPress]);

  // Lanza la cámara nativa del sistema y optimiza la foto resultante.
  const launchCameraAndOptimize = useCallback(async () => {
    try {
      const result = await openCameraCapture();
      await processPickerResult(result);
    } catch (error) {
      console.error('Error al abrir la cámara:', error);
      Alert.alert(
        'Cámara no disponible',
        'No se pudo iniciar la cámara en este dispositivo. Podés elegir una imagen de la galería.',
        [
          { text: 'Elegir de la galería', onPress: handleGalleryPress },
          { text: 'Cancelar', style: 'cancel' },
        ]
      );
    }
  }, [handleGalleryPress, processPickerResult]);

  // Flujo just-in-time: solo verifica/pide permiso de cámara cuando el usuario toca fotografiar, nunca al abrir la app.
  const requestCameraForMode = useCallback(async (mode) => {
    pendingCameraModeRef.current = mode;
    try {
      const currentPermission = await getCameraPermission();

      if (currentPermission.granted) {
        if (mode === 'custom') {
          setCustomCameraVisible(true);
        } else {
          await launchCameraAndOptimize();
        }
        return;
      }

      if (currentPermission.status === 'denied' && currentPermission.canAskAgain === false) {
        showDeniedFallbackAlert();
        return;
      }

      // Muestra primero nuestro modal explicativo (Pre-Permission) antes del diálogo nativo del SO.
      setPrePermissionVisible(true);
    } catch (error) {
      console.error('Error al verificar permiso de cámara:', error);
      showDeniedFallbackAlert();
    }
  }, [launchCameraAndOptimize, showDeniedFallbackAlert]);

  // Abre cámara del sistema verificando permisos primero.
  const handleCameraPress = useCallback(async () => {
    await requestCameraForMode('system');
  }, [requestCameraForMode]);

  // Abre cámara guiada propia (TicketCameraModal) verificando permisos primero.
  const handleCustomCameraPress = useCallback(async () => {
    await requestCameraForMode('custom');
  }, [requestCameraForMode]);

  // Tras aceptar el diálogo explicativo, dispara requestCameraPermissionsAsync() del sistema.
  const confirmPrePermission = useCallback(async () => {
    setPrePermissionVisible(false);
    try {
      const permission = await requestCameraPermission();
      const nextStep = permission.granted
        ? () => {
            if (pendingCameraModeRef.current === 'custom') {
              setCustomCameraVisible(true);
            } else {
              launchCameraAndOptimize();
            }
          }
        : showDeniedFallbackAlert;

      // En iOS esperamos a que termine el cierre del Modal pre-permiso antes de presentar cámara, visor o alerta.
      if (Platform.OS === 'ios') {
        scheduleAfterModalClose(nextStep);
      } else if (permission.granted && pendingCameraModeRef.current === 'system') {
        await launchCameraAndOptimize();
      } else {
        nextStep();
      }
    } catch (error) {
      console.error('Error al solicitar permiso de cámara:', error);
      showDeniedFallbackAlert();
    }
  }, [launchCameraAndOptimize, scheduleAfterModalClose, showDeniedFallbackAlert]);

  const dismissPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
  }, []);

  // Pasa del modal pre-permiso a galería esperando a que termine de cerrarse el Modal en iOS/Android.
  const switchToGalleryFromPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
    scheduleAfterModalClose(handleGalleryPress);
  }, [handleGalleryPress, scheduleAfterModalClose]);

  const closeCustomCamera = useCallback(() => {
    setCustomCameraVisible(false);
  }, []);

  const handleCustomCameraCapture = useCallback(async (photo) => {
    setCustomCameraVisible(false);
    await optimizeAndSelectAsset(photo);
  }, [optimizeAndSelectAsset]);

  // Permite cambiar desde la cámara guiada a la cámara nativa esperando al cierre del modal.
  const switchToSystemCamera = useCallback(() => {
    setCustomCameraVisible(false);
    scheduleAfterModalClose(launchCameraAndOptimize);
  }, [launchCameraAndOptimize, scheduleAfterModalClose]);

  const clearReceipt = useCallback(() => {
    setReceipt(null);
  }, []);

  return {
    receipt,
    isProcessing,
    prePermissionVisible,
    customCameraVisible,
    handleCameraPress,
    handleCustomCameraPress,
    handleGalleryPress,
    confirmPrePermission,
    dismissPrePermission,
    switchToGalleryFromPrePermission,
    closeCustomCamera,
    handleCustomCameraCapture,
    switchToSystemCamera,
    clearReceipt,
  };
}
