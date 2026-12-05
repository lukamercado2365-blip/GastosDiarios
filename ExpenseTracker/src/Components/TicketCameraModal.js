import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView } from 'expo-camera';

/**
 * Modal de cámara guiada con `expo-camera` (`CameraView`).
 * Renderiza el overlay guía como hermano de `CameraView` (sin hijos anidados)
 * para mantener compatibilidad total con Expo SDK 57.
 */
export default function TicketCameraModal({
  visible,
  onClose,
  onCapture,
  onSwitchToSystemCamera,
}) {
  const cameraRef = useRef(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isTakingPicture, setIsTakingPicture] = useState(false);

  const handleClose = () => {
    setTorchEnabled(false);
    onClose?.();
  };

  const handleTakePicture = async () => {
    if (!cameraRef.current || isTakingPicture) {
      return;
    }

    setIsTakingPicture(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 1,
      });

      if (photo?.uri) {
        setTorchEnabled(false);
        await onCapture?.(photo);
      } else {
        Alert.alert('No se pudo capturar', 'Intentá sacar la foto nuevamente.');
      }
    } catch (error) {
      console.error('Error al capturar foto con expo-camera:', error);
      Alert.alert(
        'Error al capturar',
        'No pudimos tomar la fotografía con la cámara guiada. Podés usar la cámara del sistema.',
        [
          onSwitchToSystemCamera
            ? {
                text: 'Cámara del sistema',
                onPress: () => {
                  setTorchEnabled(false);
                  onSwitchToSystemCamera();
                },
              }
            : null,
          { text: 'Cerrar', style: 'cancel', onPress: handleClose },
        ].filter(Boolean)
      );
    } finally {
      setIsTakingPicture(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <View style={styles.container}>
        {visible ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torchEnabled}
          />
        ) : null}

        <SafeAreaView style={styles.overlay} pointerEvents="box-none">
          <View style={styles.topBar}>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Cerrar cámara guiada"
            >
              <Ionicons name="close" size={26} color="#ffffff" />
            </TouchableOpacity>

            <Text style={styles.topTitle}>Encuadrar comprobante</Text>

            <TouchableOpacity
              style={[styles.iconButton, torchEnabled && styles.iconButtonActive]}
              onPress={() => setTorchEnabled((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={torchEnabled ? 'Apagar linterna' : 'Encender linterna'}
            >
              <Ionicons
                name={torchEnabled ? 'flash' : 'flash-outline'}
                size={22}
                color={torchEnabled ? '#fde047' : '#ffffff'}
              />
            </TouchableOpacity>
          </View>

          <View style={styles.frameContainer} pointerEvents="none">
            <View style={styles.maskTop} />
            <View style={styles.maskMiddleRow}>
              <View style={styles.maskSide} />
              <View style={styles.ticketFrame}>
                <View style={[styles.corner, styles.cornerTopLeft]} />
                <View style={[styles.corner, styles.cornerTopRight]} />
                <View style={[styles.corner, styles.cornerBottomLeft]} />
                <View style={[styles.corner, styles.cornerBottomRight]} />
              </View>
              <View style={styles.maskSide} />
            </View>
            <View style={styles.maskBottom}>
              <Text style={styles.guideText}>Alineá el ticket dentro del recuadro</Text>
              <Text style={styles.guideSubtext}>
                Asegurate de que el monto y la fecha sean legibles
              </Text>
            </View>
          </View>

          <View style={styles.bottomBar}>
            {onSwitchToSystemCamera ? (
              <TouchableOpacity
                style={styles.secondaryAction}
                onPress={() => {
                  setTorchEnabled(false);
                  onSwitchToSystemCamera();
                }}
                disabled={isTakingPicture}
                accessibilityRole="button"
                accessibilityLabel="Usar cámara del sistema"
              >
                <Ionicons name="phone-portrait-outline" size={18} color="#ffffff" />
                <Text style={styles.secondaryActionText}>Sistema</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.bottomSpacer} />
            )}

            <TouchableOpacity
              style={[styles.shutterOuter, isTakingPicture && styles.shutterDisabled]}
              onPress={handleTakePicture}
              disabled={isTakingPicture}
              accessibilityRole="button"
              accessibilityLabel="Tomar foto del comprobante"
            >
              <View style={styles.shutterInner}>
                {isTakingPicture ? <ActivityIndicator size="small" color="#111827" /> : null}
              </View>
            </TouchableOpacity>

            <View style={styles.bottomSpacer} />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const FRAME_BORDER_COLOR = '#4ade80';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  topTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonActive: {
    backgroundColor: 'rgba(250, 204, 21, 0.25)',
  },
  frameContainer: {
    flex: 1,
  },
  maskTop: {
    flex: 0.7,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
  },
  maskMiddleRow: {
    flex: 3.4,
    flexDirection: 'row',
  },
  maskSide: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
  },
  ticketFrame: {
    width: '78%',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    borderRadius: 12,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: FRAME_BORDER_COLOR,
  },
  cornerTopLeft: {
    top: -2,
    left: -2,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 12,
  },
  cornerTopRight: {
    top: -2,
    right: -2,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 12,
  },
  cornerBottomLeft: {
    bottom: -2,
    left: -2,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 12,
  },
  cornerBottomRight: {
    bottom: -2,
    right: -2,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 12,
  },
  maskBottom: {
    flex: 1.2,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  guideText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  guideSubtext: {
    color: '#d1d5db',
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  secondaryAction: {
    width: 84,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  secondaryActionText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  bottomSpacer: {
    width: 84,
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  shutterDisabled: {
    opacity: 0.6,
  },
  shutterInner: {
    width: '100%',
    height: '100%',
    borderRadius: 32,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
