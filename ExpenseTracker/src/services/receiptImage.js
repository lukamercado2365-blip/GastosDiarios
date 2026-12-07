// Servicio de imágenes: permisos de cámara/galería, cálculo de recorte al recuadro y compresión JPEG.
import { Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File as ExpoFile } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

// Límites de optimización: máximo 1200 px de ancho y calidad JPEG 0.6
export const MAX_RECEIPT_WIDTH = 1200;
export const RECEIPT_JPEG_QUALITY = 0.6;

// Calcula el peso en bytes a partir de una cadena base64 para medir la compresión resultante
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

// Obtiene el tamaño real en disco (nativo) o por Blob (web) del archivo original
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

// Convierte bytes a texto legible ("74.2 KB", "2.64 MB") para mostrar en la vista previa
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

// Wrappers de permisos y selectores del sistema (expo-image-picker)
export async function getCameraPermission() {
  return ImagePicker.getCameraPermissionsAsync();
}

export async function requestCameraPermission() {
  return ImagePicker.requestCameraPermissionsAsync();
}

export async function openDeviceSettings() {
  return Linking.openSettings();
}

export async function openCameraCapture() {
  return ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
  });
}

export async function openGalleryPicker() {
  return ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
  });
}

/**
 * Calcula el rectángulo de recorte en coordenadas de la imagen capturada
 * a partir del recuadro guía mostrado sobre un `CameraView` con `FILL_CENTER`.
 */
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

/**
 * Optimiza la imagen localmente: si trae `cropRect` recorta al recuadro guía,
 * limita el ancho máximo a 1200 px (sin agrandar imágenes menores) y guarda JPEG 0.6.
 */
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
      // Si viene de la cámara guiada, recorta primero lo que quedó dentro del recuadro
      context.crop(cropRect);
    }

    const effectiveWidth = hasValidCrop ? cropRect.width : originalWidth;
    if (effectiveWidth > MAX_RECEIPT_WIDTH) {
      // Solo achica si supera los 1200 px; nunca agranda fotos más chicas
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
