/*
 * Archivo: src/services/notifications.js
 * Responsabilidad: encapsula expo-notifications para programar recordatorios locales diarios, gestionar permisos y persistir horario/ID en AsyncStorage.
 * Se conecta con: storageKeys.js y useDailyReminder.js.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { STORAGE_KEYS } from '../constants/storageKeys';

const ANDROID_CHANNEL_ID = 'daily-reminders';

export const DEFAULT_REMINDER_TIME = { hour: 20, minute: 0 };

export const REMINDER_PRESETS = [
  { label: '12:00', hour: 12, minute: 0 },
  { label: '18:00', hour: 18, minute: 0 },
  { label: '20:00', hour: 20, minute: 0 },
  { label: '21:30', hour: 21, minute: 30 },
];

// Configura la política de primer plano para mostrar la alerta incluso cuando la app está abierta.
try {
  if (Platform.OS !== 'web' && typeof setNotificationHandler === 'function') {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }
} catch (error) {
  console.warn('No se pudo configurar el manejador de notificaciones:', error);
}

// Indica si el entorno soporta notificaciones locales de Expo (solo Android e iOS; Web usa degradación elegante).
export function isNotificationsSupported() {
  return Platform.OS !== 'web';
}

// Formatea { hour, minute } como cadena "HH:MM" para mostrar en la interfaz de Ajustes.
export function formatReminderTime(time = DEFAULT_REMINDER_TIME) {
  const hour = String(Number.isFinite(time?.hour) ? time.hour : DEFAULT_REMINDER_TIME.hour).padStart(2, '0');
  const minute = String(Number.isFinite(time?.minute) ? time.minute : DEFAULT_REMINDER_TIME.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

let androidChannelUnavailable = false;

// Crea el canal de notificaciones exigido desde Android 8+; si Expo Go no expone el módulo nativo, degrada al canal por defecto.
async function ensureAndroidChannel() {
  if (
    androidChannelUnavailable ||
    Platform.OS !== 'android' ||
    typeof setNotificationChannelAsync !== 'function'
  ) {
    return false;
  }

  try {
    await setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: 'Recordatorios diarios',
      importance: AndroidImportance?.DEFAULT ?? 5,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2b8a3e',
    });
    return true;
  } catch (error) {
    // En Expo Go Android NotificationsChannelsProvider puede no estar disponible; usar canal fallback sin ensuciar LogBox.
    androidChannelUnavailable = true;
    console.debug(
      'Canal personalizado no disponible en este entorno; usando canal por defecto:',
      error?.message || error
    );
    return false;
  }
}

// Consulta el estado del permiso de notificaciones sin lanzar diálogo al usuario.
export async function getNotificationPermission() {
  if (!isNotificationsSupported()) {
    return { granted: false, status: 'unavailable', canAskAgain: false };
  }
  return getPermissionsAsync();
}

// Pide permiso al sistema operativo y, si se aprueba, registra el canal Android.
export async function requestNotificationPermission() {
  if (!isNotificationsSupported()) {
    return { granted: false, status: 'unavailable', canAskAgain: false };
  }
  const permission = await requestPermissionsAsync();
  if (permission?.granted) {
    await ensureAndroidChannel();
  }
  return permission;
}

// Abre Ajustes del sistema operativo como salida cuando el usuario bloqueó notificaciones.
export async function openDeviceSettings() {
  return Linking.openSettings();
}

// Lee desde AsyncStorage ('@expensetracker/notification_reminder_time') el horario elegido o devuelve 20:00 por defecto.
export async function loadReminderTime(storage = AsyncStorage) {
  try {
    const raw = await storage.getItem(STORAGE_KEYS.NOTIFICATION_REMINDER_TIME);
    if (!raw) {
      return { ...DEFAULT_REMINDER_TIME };
    }
    const parsed = JSON.parse(raw);
    const hour = Number(parsed?.hour);
    const minute = Number(parsed?.minute);
    if (
      Number.isInteger(hour) &&
      hour >= 0 &&
      hour <= 23 &&
      Number.isInteger(minute) &&
      minute >= 0 &&
      minute <= 59
    ) {
      return { hour, minute };
    }
    return { ...DEFAULT_REMINDER_TIME };
  } catch {
    return { ...DEFAULT_REMINDER_TIME };
  }
}

// Valida y guarda el horario de recordatorio elegido en AsyncStorage.
export async function saveReminderTime(time, storage = AsyncStorage) {
  const normalized = {
    hour: Number.isInteger(time?.hour) ? time.hour : DEFAULT_REMINDER_TIME.hour,
    minute: Number.isInteger(time?.minute) ? time.minute : DEFAULT_REMINDER_TIME.minute,
  };
  await storage.setItem(STORAGE_KEYS.NOTIFICATION_REMINDER_TIME, JSON.stringify(normalized));
  return normalized;
}

// Cancela en el sistema operativo la notificación diaria previa cuyo ID estaba guardado en AsyncStorage.
export async function cancelDailyExpenseReminder(storage = AsyncStorage) {
  try {
    const existingId = await storage.getItem(STORAGE_KEYS.NOTIFICATION_REMINDER_ID);
    if (existingId && isNotificationsSupported()) {
      await cancelScheduledNotificationAsync(existingId);
    }
  } catch (error) {
    console.warn('No se pudo cancelar el recordatorio previo:', error);
  } finally {
    try {
      await storage.removeItem(STORAGE_KEYS.NOTIFICATION_REMINDER_ID);
    } catch {
      // Ignorar fallo de limpieza en almacenamiento
    }
  }
}

// Programa el disparador diario (DAILY) a la hora indicada y guarda su identificador en AsyncStorage para evitar duplicados al reprogramar.
// DECISIÓN: Usamos notificaciones locales programadas porque funcionan directo en Expo Go sin servidor push remoto (FCM/APNs).
export async function scheduleDailyExpenseReminder(
  hour = DEFAULT_REMINDER_TIME.hour,
  minute = DEFAULT_REMINDER_TIME.minute,
  storage = AsyncStorage
) {
  if (!isNotificationsSupported()) {
    return null;
  }

  const hasCustomChannel = await ensureAndroidChannel();
  await cancelDailyExpenseReminder(storage);

  const dailyType = SchedulableTriggerInputTypes?.DAILY ?? 'daily';
  const identifier = await scheduleNotificationAsync({
    content: {
      title: 'Recordatorio de Gastos Diarios',
      body: '¿Registraste tus gastos de hoy? Abrí ExpenseTracker para mantener tus cuentas al día.',
      sound: true,
    },
    trigger: {
      type: dailyType,
      hour,
      minute,
      ...(Platform.OS === 'android' && hasCustomChannel ? { channelId: ANDROID_CHANNEL_ID } : {}),
    },
  });

  await storage.setItem(STORAGE_KEYS.NOTIFICATION_REMINDER_ID, identifier);
  return identifier;
}

// Dispara una única notificación local a los 2 segundos para probar que los permisos y el canal funcionan.
export async function sendTestNotificationNow() {
  if (!isNotificationsSupported()) {
    return null;
  }

  const hasCustomChannel = await ensureAndroidChannel();
  const intervalType = SchedulableTriggerInputTypes?.TIME_INTERVAL ?? 'timeInterval';

  return scheduleNotificationAsync({
    content: {
      title: 'ExpenseTracker · Prueba',
      body: 'Así vas a recibir tu recordatorio diario para registrar los gastos del día.',
      sound: true,
    },
    trigger: {
      type: intervalType,
      seconds: 2,
      repeats: false,
      ...(Platform.OS === 'android' && hasCustomChannel ? { channelId: ANDROID_CHANNEL_ID } : {}),
    },
  });
}
