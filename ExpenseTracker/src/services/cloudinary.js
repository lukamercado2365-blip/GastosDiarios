const CLOUD_NAME = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

export const isCloudinaryConfigured = Boolean(CLOUD_NAME && UPLOAD_PRESET);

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

  const formData = new FormData();
  formData.append('file', filePayload);
  formData.append('upload_preset', UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
    {
      method: 'POST',
      body: formData,
    }
  );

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

  return data.secure_url;
}
