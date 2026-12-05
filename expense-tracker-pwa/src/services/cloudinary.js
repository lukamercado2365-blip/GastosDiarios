/** Agrega una transformación de tamaño a una URL de entrega de Cloudinary. */
export function getReceiptThumbnail(url, width = 200) {
  if (typeof url !== 'string' || !url) return url;
  const safeWidth = Math.max(1, Math.round(Number(width) || 200));
  return url.replace('/upload/', `/upload/w_${safeWidth},q_auto/`);
}
