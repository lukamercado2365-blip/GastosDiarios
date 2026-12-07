// Servicio de Cloudinary: subida de comprobantes con preset unsigned y URLs redimensionadas.
import { fetch as expoFetch } from 'expo/fetch';
import { File as ExpoFile } from 'expo-file-system';

// Credenciales públicas de Cloudinary desde .env (sin API Key ni Secret en el cliente)
const CLOUD_NAME = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

export const isCloudinaryConfigured = Boolean(CLOUD_NAME && UPLOAD_PRESET);

/** Agrega una transformación de tamaño a una URL de entrega de Cloudinary. */
export function getReceiptThumbnail(url, width = 200) {
  if (typeof url !== 'string' || !url) return url;
  const safeWidth = Math.max(1, Math.round(Number(width) || 200));
  return url.replace('/upload/', `/upload/w_${safeWidth},q_auto/`);
}

/**
 * Sube una imagen de comprobante a Cloudinary usando el Upload Preset unsigned.
 * @param {string | { uri: string, type?: string, name?: string }} file
 * @returns {Promise<string>} URL pública segura (`secure_url`).
 */
export async function uploadReceipt(file) {
  if (!isCloudinaryConfigured) {
    throw new Error(
      'Cloudinary no está configurado. Verificá EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME y EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET en el .env.'
    );
  }

  const filePayload =
    typeof file === 'string'
      ? { uri: file, type: 'image/jpeg', name: 'receipt.jpg' }
      : {
          uri: file?.uri,
          type: file?.type || 'image/jpeg',
          name: file?.name || 'receipt.jpg',
        };

  if (!filePayload.uri) {
    throw new Error('No se proporcionó una imagen válida para subir.');
  }

  // Prepara el archivo local como FormData junto al upload_preset unsigned
  const uploadFile = new ExpoFile(filePayload.uri);
  const formData = new FormData();
  formData.append('file', uploadFile, filePayload.name);
  formData.append('upload_preset', UPLOAD_PRESET);

  // Envía la imagen por POST HTTP a Cloudinary y distingue errores de red para mostrar mensajes claros
  let response;
  try {
    response = await expoFetch(
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
      {
        method: 'POST',
        body: formData,
      }
    );
  } catch (error) {
    const rawMessage = String(error?.message || '');
    const isNetworkError =
      /network|unknownhost|failed to fetch|fetch failed|timed out|timeout|internet|offline/i.test(
        rawMessage
      );
    throw new Error(
      isNetworkError
        ? 'No se pudo conectar con Cloudinary. Verificá tu conexión a internet.'
        : rawMessage || 'Error de red al subir el comprobante a Cloudinary.'
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message =
      data?.error?.message || `Error ${response.status} al subir el comprobante a Cloudinary.`;
    throw new Error(message);
  }

  if (!data?.secure_url) {
    throw new Error('Cloudinary no devolvió una secure_url válida.');
  }

  // Devuelve solo la URL segura (secure_url) que luego se guarda en Firestore
  return data.secure_url;
}
