/*
 * Archivo: src/services/cloudinary.js
 * Responsabilidad: sube comprobantes a Cloudinary mediante preset unsigned y genera URLs optimizadas por transformación.
 * Se conecta con: ExpenseFormScreen.js, ExpenseDetailScreen.js, ExpensesContext.js y App.js.
 */
import { fetch as expoFetch } from 'expo/fetch';
import { File as ExpoFile } from 'expo-file-system';

// DECISIÓN: Solo usamos cloud_name y un upload_preset unsigned (públicos); nunca se incluyen API Key ni API Secret en la app móvil.
const CLOUD_NAME = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

export const isCloudinaryConfigured = Boolean(CLOUD_NAME && UPLOAD_PRESET);

// Inserta parámetros de ancho y calidad automática en la URL de Cloudinary (ej. w_200 en listado, w_800 en detalle).
export function getReceiptThumbnail(url, width = 200) {
  if (typeof url !== 'string' || !url) return url;
  const safeWidth = Math.max(1, Math.round(Number(width) || 200));
  return url.replace('/upload/', `/upload/w_${safeWidth},q_auto/`);
}

// Sube la imagen optimizada a Cloudinary vía POST FormData y devuelve solo secure_url para guardar en Firestore.
// DECISIÓN: Guardamos binarios en Cloudinary y solo la URL en Firestore para mantener livianos los documentos y no usar base64.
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

  // Empaqueta el archivo local con ExpoFile dentro de FormData junto al upload_preset unsigned.
  const uploadFile = new ExpoFile(filePayload.uri);
  const formData = new FormData();
  formData.append('file', uploadFile, filePayload.name);
  formData.append('upload_preset', UPLOAD_PRESET);

  // Envía el POST a Cloudinary diferenciando errores de red (sin conexión/timeout) de errores HTTP del servidor.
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

  // Devuelve la URL HTTPS segura que luego se guarda como receiptUrl en Firestore.
  return data.secure_url;
}
