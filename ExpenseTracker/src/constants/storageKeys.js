/*
 * Archivo: src/constants/storageKeys.js
 * Responsabilidad: centraliza las claves de AsyncStorage para evitar colisiones y errores de tipeo.
 * Se conecta con: SettingsContext.js, useClipboard.js, notifications.js y receiptUploadQueue.js.
 */
// DECISIÓN: Usar el prefijo '@expensetracker/' evita pisar claves de otras librerías en AsyncStorage.
export const STORAGE_KEYS = {
  SETTINGS: '@expensetracker/settings',
  CLIPBOARD_EXPLANATION_ACCEPTED: '@expensetracker/clipboard_explanation_accepted',
  NOTIFICATION_REMINDER_ID: '@expensetracker/notification_reminder_id',
  NOTIFICATION_REMINDER_TIME: '@expensetracker/notification_reminder_time',
  PENDING_RECEIPT_UPLOADS: '@expensetracker/pending_receipt_uploads',
};
