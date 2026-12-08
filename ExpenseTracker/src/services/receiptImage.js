/*
 * Archivo: src/services/receiptImage.js
 * Responsabilidad: encapsula expo-image-picker (permisos y captura nativa) y optimiza fotos localmente con expo-image-manipulator.
 * Se conecta con: useReceiptPicker.js, TicketCameraModal.js y ExpenseFormScreen.js.
 */
import { Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File as ExpoFile } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

// Topes locales de optimización para reducir peso de MB a decenas de KB sin perder legibilidad del ticket.
export const MAX_RECEIPT_WIDTH = 1200;
export const RECEIPT_JPEG_QUALITY = 0.6;

// Calcula el tamaño exacto en bytes a partir del string base64 devuelto tras la compresión.
function getBase64ByteLength(base64) {
  if (!base64 || typeof base64 !== 'string') {
    return null;
  }
  const sanitized = base64.replace(/\s+/g, '');
  if (!sanitized.length) {
    return null;
  }
  const padding = sanitized.endsWith('==') ? 2 : sanitized.endsWith('=') ? 1 : 0;
  return Math.floor((sanitized.length * 3) / 4) - padding;
}

// Consulta el peso real del archivo original en disco (nativo) o vía Blob (web) para mostrar la reducción de tamaño.
async function getUriFileSize(uri, fallbackSize = null) {
  if (typeof fallbackSize === 'number' && fallbackSize > 0) {
    return fallbackSize;
  }
  if (!uri) {
    return null;
  }

  if (Platform.OS !== 'web') {
    try {
      const nativeFile = new ExpoFile(uri);
      const info = nativeFile.info?.();
      if (typeof info?.size === 'number' && info.size > 0) {
        return info.size;
      }
      if (typeof nativeFile.size === 'number' && nativeFile.size > 0) {
        return nativeFile.size;
      }
    } catch {
      return null;
    }
    return null;
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    return typeof blob?.size === 'number' && blob.size > 0 ? blob.size : null;
  } catch {
    return null;
  }
}

// Convierte una cantidad de bytes a texto legible ("74.2 KB", "2.64 MB") o devuelve null si no es válido.
export function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Consulta el estado actual del permiso de cámara sin abrir el diálogo del sistema.
export async function getCameraPermission() {
  return ImagePicker.getCameraPermissionsAsync();
}

// Dispara el diálogo nativo del sistema operativo para pedir permiso de cámara.
export async function requestCameraPermission() {
  return ImagePicker.requestCameraPermissionsAsync();
}

// Abre la pantalla de Ajustes del teléfono cuando el usuario denegó el permiso permanentemente.
export async function openDeviceSettings() {
  return Linking.openSettings();
}

// DECISIÓN: Para captura rápida delegamos en la cámara nativa vía expo-image-picker, evitando mantener controles de hardware extra.
export async function openCameraCapture() {
  return ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
  });
}

// Abre la galería del dispositivo; en Android/iOS modernos usa el Photo Picker sin requerir permiso amplio de almacenamiento.
export async function openGalleryPicker() {
  return ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
  });
}

// Convierte el recuadro guía medido en pantalla a coordenadas reales de la foto (compensando el recorte FILL_CENTER de CameraView).
export function calculateFrameCropRect({
  imageWidth,
  imageHeight,
  viewWidth,
  viewHeight,
  frameRect,
}) {
  if (
    !(imageWidth > 0) ||
    !(imageHeight > 0) ||
    !(viewWidth > 0) ||
    !(viewHeight > 0) ||
    !frameRect ||
    !(frameRect.width > 0) ||
    !(frameRect.height > 0)
  ) {
    return null;
  }

  const maxWidth = Math.floor(imageWidth);
  const maxHeight = Math.floor(imageHeight);
  if (maxWidth < 1 || maxHeight < 1) {
    return null;
  }

  const scale = Math.max(viewWidth / maxWidth, viewHeight / maxHeight);
  const scaledImageWidth = maxWidth * scale;
  const scaledImageHeight = maxHeight * scale;
  const offsetX = (viewWidth - scaledImageWidth) / 2;
  const offsetY = (viewHeight - scaledImageHeight) / 2;

  const rawOriginX = Math.round((frameRect.x - offsetX) / scale);
  const rawOriginY = Math.round((frameRect.y - offsetY) / scale);
  const rawWidth = Math.round(frameRect.width / scale);
  const rawHeight = Math.round(frameRect.height / scale);

  const originX = Math.max(0, Math.min(maxWidth - 1, rawOriginX));
  const originY = Math.max(0, Math.min(maxHeight - 1, rawOriginY));
  const width = Math.max(1, Math.min(maxWidth - originX, rawWidth));
  const height = Math.max(1, Math.min(maxHeight - originY, rawHeight));

  if (width < 1 || height < 1) {
    return null;
  }

  return { originX, originY, width, height };
}

// Recorta (si viene de cámara guiada), redimensiona a <=1200 px y comprime a JPEG 0.6 antes de previsualizar o subir.
// DECISIÓN: Liberamos las referencias nativas en finally (release()) para prevenir fugas de memoria al procesar varias fotos.
export async function optimizeReceiptImage(asset) {
  if (!asset?.uri) {
    throw new Error('No se recibió una imagen válida para optimizar.');
  }

  const originalWidth = Number(asset.width) || 0;
  const originalHeight = Number(asset.height) || 0;
  const originalSizeBytes = await getUriFileSize(asset.uri, asset.fileSize);
  const cropRect = asset.cropRect;
  const hasValidCrop =
    cropRect &&
    originalWidth > 0 &&
    originalHeight > 0 &&
    cropRect.originX >= 0 &&
    cropRect.originY >= 0 &&
    cropRect.width >= 1 &&
    cropRect.height >= 1 &&
    cropRect.originX + cropRect.width <= originalWidth &&
    cropRect.originY + cropRect.height <= originalHeight;

  const context = ImageManipulator.manipulate(asset.uri);
  let renderedImage = null;

  try {
    if (hasValidCrop) {
      context.crop(cropRect);
    }

    const effectiveWidth = hasValidCrop ? cropRect.width : originalWidth;
    if (effectiveWidth > MAX_RECEIPT_WIDTH) {
      // Nunca agranda imágenes menores a 1200 px para no degradar nitidez ni aumentar peso.
      context.resize({ width: MAX_RECEIPT_WIDTH });
    }

    renderedImage = await context.renderAsync();
    const saved = await renderedImage.saveAsync({
      compress: RECEIPT_JPEG_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    });

    const optimizedSizeBytes =
      getBase64ByteLength(saved.base64) ?? (await getUriFileSize(saved.uri));

    return {
      uri: saved.uri,
      width: saved.width,
      height: saved.height,
      originalWidth,
      originalHeight,
      originalSizeBytes,
      optimizedSizeBytes,
      type: 'image/jpeg',
      name: 'receipt.jpg',
    };
  } finally {
    renderedImage?.release?.();
    context.release?.();
  }
}
