import { Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File as ExpoFile } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export const MAX_RECEIPT_WIDTH = 1200;
export const RECEIPT_JPEG_QUALITY = 0.6;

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
 * Optimiza la imagen localmente: ancho máximo 1200 px (sin agrandar imágenes menores)
 * y formato JPEG con compresión 0.6.
 */
export async function optimizeReceiptImage(asset) {
  if (!asset?.uri) {
    throw new Error('No se recibió una imagen válida para optimizar.');
  }

  const originalWidth = Number(asset.width) || 0;
  const originalHeight = Number(asset.height) || 0;
  const originalSizeBytes = await getUriFileSize(asset.uri, asset.fileSize);

  const context = ImageManipulator.manipulate(asset.uri);
  let renderedImage = null;

  try {
    if (originalWidth > MAX_RECEIPT_WIDTH) {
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
