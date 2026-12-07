// Hook que encapsula permisos de cámara (just-in-time + pre-permission), galería, cámara guiada y optimización.
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import {
  getCameraPermission,
  openCameraCapture,
  openDeviceSettings,
  openGalleryPicker,
  optimizeReceiptImage,
  requestCameraPermission,
} from '../services/receiptImage';

export function useReceiptPicker({ onReceiptSelected } = {}) {
  // Estados de la foto optimizada, procesamiento, modal pre-permiso y cámara guiada (Bonus 4)
  const [receipt, setReceipt] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  const [customCameraVisible, setCustomCameraVisible] = useState(false);
  const pendingCameraModeRef = useRef('system');

  // Optimiza la foto elegida (máx. 1200px, JPEG 0.6) y notifica al formulario o detalle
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

  const processPickerResult = useCallback(async (result) => {
    if (!result || result.canceled || !result.assets?.length) {
      return null;
    }
    return optimizeAndSelectAsset(result.assets[0]);
  }, [optimizeAndSelectAsset]);

  // Abre la galería del teléfono (también funciona como alternativa si se niega la cámara)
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

  // Degradación elegante si se deniega la cámara: ofrece galería o ir a Ajustes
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

  // Verifica el permiso antes de abrir la cámara; si nunca se pidió, muestra el diálogo previo propio.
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

      // Mostramos primero nuestro Pre-Permission Dialog antes de invocar requestCameraPermissionsAsync()
      setPrePermissionVisible(true);
    } catch (error) {
      console.error('Error al verificar permiso de cámara:', error);
      showDeniedFallbackAlert();
    }
  }, [launchCameraAndOptimize, showDeniedFallbackAlert]);

  // Acciones expuestas para elegir cámara del sistema, cámara guiada o galería
  const handleCameraPress = useCallback(async () => {
    await requestCameraForMode('system');
  }, [requestCameraForMode]);

  const handleCustomCameraPress = useCallback(async () => {
    await requestCameraForMode('custom');
  }, [requestCameraForMode]);

  // Al aceptar nuestro modal pre-permiso, invoca requestCameraPermissionsAsync() del sistema
  const confirmPrePermission = useCallback(async () => {
    setPrePermissionVisible(false);
    try {
      const permission = await requestCameraPermission();
      if (permission.granted) {
        if (pendingCameraModeRef.current === 'custom') {
          setCustomCameraVisible(true);
        } else {
          await launchCameraAndOptimize();
        }
      } else {
        showDeniedFallbackAlert();
      }
    } catch (error) {
      console.error('Error al solicitar permiso de cámara:', error);
      showDeniedFallbackAlert();
    }
  }, [launchCameraAndOptimize, showDeniedFallbackAlert]);

  const dismissPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
  }, []);

  const switchToGalleryFromPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
    setTimeout(() => {
      handleGalleryPress();
    }, 150);
  }, [handleGalleryPress]);

  const closeCustomCamera = useCallback(() => {
    setCustomCameraVisible(false);
  }, []);

  const handleCustomCameraCapture = useCallback(async (photo) => {
    setCustomCameraVisible(false);
    await optimizeAndSelectAsset(photo);
  }, [optimizeAndSelectAsset]);

  const switchToSystemCamera = useCallback(() => {
    setCustomCameraVisible(false);
    setTimeout(() => {
      launchCameraAndOptimize();
    }, 150);
  }, [launchCameraAndOptimize]);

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
