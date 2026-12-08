/*
 * Archivo: src/Components/TicketCameraModal.js
 * Responsabilidad: componente reutilizable de cámara guiada con expo-camera, recuadro de encuadre, linterna y cálculo de recorte.
 * Se conecta con: receiptImage.js (calculateFrameCropRect), ExpenseFormScreen.js y ExpenseDetailScreen.js.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { calculateFrameCropRect } from '../services/receiptImage';

// Contenido interno montado solo cuando visible=true para reiniciar estados de cámara y linterna en cada apertura.
function TicketCameraModalContent({
  onClose,
  onCapture,
  onSwitchToSystemCamera,
}) {
  // Referencia al componente nativo CameraView para disparar takePictureAsync().
  const cameraRef = useRef(null);
  const rafRef = useRef(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isTakingPicture, setIsTakingPicture] = useState(false);
  const [isModalShown, setIsModalShown] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  // Dimensiones reales del contenedor para dimensionar el preview y mapear coordenadas del recorte.
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  // Guarda offsets relativos medidos por onLayout para obtener la posición exacta del marco verde en pantalla.
  const layoutRectsRef = useRef({
    overlay: { x: 0, y: 0 },
    frameContainer: { x: 0, y: 0 },
    maskMiddleRow: { x: 0, y: 0 },
    ticketFrame: { x: 0, y: 0, width: 0, height: 0 },
  });

  // Efecto de montaje ([]): asegura que isModalShown pase a true incluso en entornos donde Modal.onShow no se dispare.
  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      setIsModalShown(true);
    }, 180);

    return () => {
      clearTimeout(fallbackTimer);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  // Espera al siguiente frame de animación tras onShow antes de montar CameraView (evita vista recortada en Android).
  const handleModalShow = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setIsModalShown(true);
    });
  }, []);

  // Registra el tamaño de la vista y la posición del marco guía en pantalla.
  const handleContainerLayout = useCallback((event) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setContainerSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
    }
  }, []);

  const updateLayoutRect = useCallback((key) => (event) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    layoutRectsRef.current[key] = { x, y, width, height };
  }, []);

  // DECISIÓN: Montar CameraView recién cuando el modal es visible y está medido evita que PreviewView en Android arranque con tamaño 0.
  const shouldMountCamera =
    isModalShown && containerSize.width > 0 && containerSize.height > 0;

  const handleClose = useCallback(() => {
    setTorchEnabled(false);
    onClose?.();
  }, [onClose]);

  // Si falla el hardware de cámara dentro del modal, ofrece pasar a la cámara nativa del sistema.
  const handleCameraMountError = useCallback(
    (event) => {
      console.warn('Error al montar CameraView:', event?.nativeEvent?.message);
      Alert.alert(
        'No se pudo iniciar la cámara guiada',
        'Podés reintentar o usar la cámara del sistema.',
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
    },
    [handleClose, onSwitchToSystemCamera]
  );

  // Toma la foto en máxima calidad, traduce el recuadro guía a píxeles de imagen y entrega { ...photo, cropRect } a onCapture.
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
        const { overlay, frameContainer, maskMiddleRow, ticketFrame } = layoutRectsRef.current;
        const frameRect = {
          x: overlay.x + frameContainer.x + maskMiddleRow.x + ticketFrame.x,
          y: overlay.y + frameContainer.y + maskMiddleRow.y + ticketFrame.y,
          width: ticketFrame.width,
          height: ticketFrame.height,
        };
        const cropRect = calculateFrameCropRect({
          imageWidth: photo.width,
          imageHeight: photo.height,
          viewWidth: containerSize.width,
          viewHeight: containerSize.height,
          frameRect,
        });

        setTorchEnabled(false);
        await onCapture?.(cropRect ? { ...photo, cropRect } : photo);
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
      visible
      animationType="fade"
      presentationStyle="fullScreen"
      onShow={handleModalShow}
      onRequestClose={handleClose}
    >
      <View style={styles.container} onLayout={handleContainerLayout}>
        {/* 1. Preview en vivo: en Expo SDK 58 CameraView no debe llevar hijos adentro, por eso el overlay va como hermano. */}
        {shouldMountCamera ? (
          <CameraView
            ref={cameraRef}
            style={[
              styles.camera,
              { width: containerSize.width, height: containerSize.height },
            ]}
            facing="back"
            enableTorch={torchEnabled}
            onCameraReady={() => setIsCameraReady(true)}
            onMountError={handleCameraMountError}
          />
        ) : null}

        {!shouldMountCamera || !isCameraReady ? (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <ActivityIndicator size="small" color="#ffffff" />
            <Text style={styles.loadingText}>Iniciando cámara…</Text>
          </View>
        ) : null}

        {/* 2. Capa superpuesta: barra superior, recuadro guía del ticket y botón disparador */}
        <SafeAreaView
          style={styles.overlay}
          pointerEvents="box-none"
          onLayout={updateLayoutRect('overlay')}
        >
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

          <View
            style={styles.frameContainer}
            pointerEvents="none"
            onLayout={updateLayoutRect('frameContainer')}
          >
            <View style={styles.maskTop} />
            <View
              style={styles.maskMiddleRow}
              onLayout={updateLayoutRect('maskMiddleRow')}
            >
              <View style={styles.maskSide} />
              <View
                style={styles.ticketFrame}
                onLayout={updateLayoutRect('ticketFrame')}
              >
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

// Componente público: recibe { visible, onClose, onCapture, onSwitchToSystemCamera } y desmonta la cámara al cerrarse.
export default function TicketCameraModal({
  visible,
  onClose,
  onCapture,
  onSwitchToSystemCamera,
}) {
  if (!visible) {
    return null;
  }

  return (
    <TicketCameraModalContent
      onClose={onClose}
      onCapture={onCapture}
      onSwitchToSystemCamera={onSwitchToSystemCamera}
    />
  );
}

const FRAME_BORDER_COLOR = '#4ade80';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  camera: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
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
