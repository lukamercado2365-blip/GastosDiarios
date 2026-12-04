import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import {
  getCameraPermission,
  openCameraCapture,
  openDeviceSettings,
  openGalleryPicker,
  optimizeReceiptImage,
  requestCameraPermission,
} from '../services/receiptImage';

export function useReceiptPicker() {
  const [receipt, setReceipt] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);

  const processPickerResult = useCallback(async (result) => {
    if (!result || result.canceled || !result.assets?.length) {
      return null;
    }

    setIsProcessing(true);
    try {
      const optimized = await optimizeReceiptImage(result.assets[0]);
      setReceipt(optimized);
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
  }, []);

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

  const handleCameraPress = useCallback(async () => {
    try {
      const currentPermission = await getCameraPermission();

      if (currentPermission.granted) {
        await launchCameraAndOptimize();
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

  const confirmPrePermission = useCallback(async () => {
    setPrePermissionVisible(false);
    try {
      const permission = await requestCameraPermission();
      if (permission.granted) {
        await launchCameraAndOptimize();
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

  const clearReceipt = useCallback(() => {
    setReceipt(null);
  }, []);

  return {
    receipt,
    isProcessing,
    prePermissionVisible,
    handleCameraPress,
    handleGalleryPress,
    confirmPrePermission,
    dismissPrePermission,
    switchToGalleryFromPrePermission,
    clearReceipt,
  };
}
