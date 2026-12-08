/*
 * Archivo: src/hooks/useDailyReminder.js
 * Responsabilidad: hook que coordina permisos just-in-time, programación diaria y envío de prueba de recordatorios en Ajustes.
 * Se conecta con: SettingsContext.js, notifications.js y SettingsScreen.js.
 */
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useSettings } from '../context/SettingsContext';
import {
  cancelDailyExpenseReminder,
  DEFAULT_REMINDER_TIME,
  formatReminderTime,
  getNotificationPermission,
  isNotificationsSupported,
  loadReminderTime,
  openDeviceSettings,
  requestNotificationPermission,
  saveReminderTime,
  scheduleDailyExpenseReminder,
  sendTestNotificationNow,
} from '../services/notifications';

// Encapsula el flujo completo del recordatorio diario y expone estados y handlers listos para SettingsScreen.
export function useDailyReminder() {
  const { settings, isLoaded, setNotifications } = useSettings();
  // Horario elegido para el recordatorio diario (por defecto 20:00 hasta cargar de AsyncStorage).
  const [reminderTime, setReminderTime] = useState(DEFAULT_REMINDER_TIME);
  // Bloquea controles mientras se programa o cancela una notificación en el sistema.
  const [isUpdating, setIsUpdating] = useState(false);
  // Controla el diálogo explicativo propio previo a solicitar permiso al sistema operativo.
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  // Mensaje breve de confirmación o degradación elegante debajo de los ajustes de notificación.
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const isSupported = isNotificationsSupported();

  // Efecto inicial ([]): carga de AsyncStorage la hora guardada del recordatorio sin bloquear el render.
  useEffect(() => {
    let mounted = true;
    loadReminderTime().then((loadedTime) => {
      if (mounted) {
        setReminderTime(loadedTime);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Efecto de sincronización: cuando los ajustes cargaron y hay permiso, asegura la alarma diaria en el horario activo.
  // DECISIÓN: No pide permiso automáticamente al abrir Ajustes; solo sincroniza si el usuario ya lo otorgó antes.
  useEffect(() => {
    if (!isLoaded || !isSupported || !settings.notifications) {
      return;
    }

    getNotificationPermission()
      .then((perm) => {
        if (perm?.granted) {
          return scheduleDailyExpenseReminder(reminderTime.hour, reminderTime.minute);
        }
        return null;
      })
      .catch((error) => {
        console.warn('No se pudo sincronizar el recordatorio diario:', error);
      });
  }, [isLoaded, isSupported, settings.notifications, reminderTime.hour, reminderTime.minute]);

  // Muestra alerta con acceso directo a Ajustes del teléfono si el permiso fue rechazado.
  const showDeniedAlert = useCallback(() => {
    Alert.alert(
      'Permiso de notificaciones denegado',
      'Podés activar las notificaciones en cualquier momento desde los Ajustes del teléfono para recibir tu recordatorio diario.',
      [
        {
          text: 'Abrir Ajustes',
          onPress: () => {
            openDeviceSettings().catch(() => {
              Alert.alert(
                'Ajustes no disponibles',
                'Habilitá las notificaciones manualmente desde la configuración del dispositivo.'
              );
            });
          },
        },
        { text: 'Entendido', style: 'cancel' },
      ]
    );
  }, []);

  // Programa la notificación diaria en el horario targetTime y actualiza SettingsContext + feedback.
  const enableWithSchedule = useCallback(async (targetTime) => {
    setIsUpdating(true);
    setFeedbackMessage('');
    try {
      await scheduleDailyExpenseReminder(targetTime.hour, targetTime.minute);
      setNotifications(true);
      setFeedbackMessage(`Recordatorio diario programado para las ${formatReminderTime(targetTime)} hs.`);
    } catch (error) {
      console.error('Error al programar recordatorio diario:', error);
      setFeedbackMessage('No se pudo programar la notificación en este dispositivo.');
    } finally {
      setIsUpdating(false);
    }
  }, [setNotifications]);

  // Maneja el Switch de notificaciones: si apaga, cancela; si enciende, verifica soporte y permisos just-in-time.
  const handleToggleNotifications = useCallback(async (nextValue) => {
    setFeedbackMessage('');

    if (!nextValue) {
      setIsUpdating(true);
      try {
        await cancelDailyExpenseReminder();
        setNotifications(false);
        setFeedbackMessage('Recordatorio diario desactivado.');
      } finally {
        setIsUpdating(false);
      }
      return;
    }

    if (!isSupported) {
      setNotifications(false);
      setFeedbackMessage('Las notificaciones locales de Expo requieren Android o iOS (no disponibles en Web).');
      return;
    }

    try {
      const currentPermission = await getNotificationPermission();
      if (currentPermission.granted) {
        await enableWithSchedule(reminderTime);
        return;
      }

      if (currentPermission.status === 'denied' && currentPermission.canAskAgain === false) {
        setNotifications(false);
        showDeniedAlert();
        return;
      }

      // Just-in-time: mostramos primero nuestro modal explicativo antes de pedir permiso nativo.
      setPrePermissionVisible(true);
    } catch (error) {
      console.error('Error al verificar permiso de notificaciones:', error);
      setNotifications(false);
      setFeedbackMessage('No se pudo consultar el permiso de notificaciones.');
    }
  }, [enableWithSchedule, isSupported, reminderTime, setNotifications, showDeniedAlert]);

  // Se invoca al aceptar el modal previo: pide el permiso al SO y programa el recordatorio si se otorga.
  const confirmPrePermission = useCallback(async () => {
    setPrePermissionVisible(false);
    setIsUpdating(true);
    try {
      const permission = await requestNotificationPermission();
      if (permission.granted) {
        await enableWithSchedule(reminderTime);
      } else {
        setNotifications(false);
        showDeniedAlert();
      }
    } catch (error) {
      console.error('Error al solicitar permiso de notificaciones:', error);
      setNotifications(false);
      showDeniedAlert();
    } finally {
      setIsUpdating(false);
    }
  }, [enableWithSchedule, reminderTime, setNotifications, showDeniedAlert]);

  const dismissPrePermission = useCallback(() => {
    setPrePermissionVisible(false);
    setNotifications(false);
  }, [setNotifications]);

  // Guarda el nuevo horario en AsyncStorage y reprograma la notificación diaria si está activa.
  const handleSelectReminderTime = useCallback(async (nextTime) => {
    setIsUpdating(true);
    setFeedbackMessage('');
    try {
      const saved = await saveReminderTime(nextTime);
      setReminderTime(saved);
      if (settings.notifications && isSupported) {
        const perm = await getNotificationPermission();
        if (perm.granted) {
          await scheduleDailyExpenseReminder(saved.hour, saved.minute);
          setFeedbackMessage(`Horario actualizado a las ${formatReminderTime(saved)} hs.`);
        }
      }
    } catch (error) {
      console.error('Error al cambiar horario de recordatorio:', error);
      setFeedbackMessage('No se pudo actualizar el horario del recordatorio.');
    } finally {
      setIsUpdating(false);
    }
  }, [isSupported, settings.notifications]);

  // Dispara una notificación local en 2 segundos para validar permisos y entrega en el dispositivo.
  const handleSendTestNotification = useCallback(async () => {
    if (!isSupported) {
      setFeedbackMessage('Las notificaciones de prueba solo están disponibles en Android o iOS.');
      return;
    }

    setIsUpdating(true);
    setFeedbackMessage('');
    try {
      const perm = await getNotificationPermission();
      if (!perm.granted) {
        setPrePermissionVisible(true);
        return;
      }
      await sendTestNotificationNow();
      setFeedbackMessage('Notificación de prueba enviada (aparecerá en ~2 segundos).');
    } catch (error) {
      console.error('Error al enviar notificación de prueba:', error);
      setFeedbackMessage('No se pudo disparar la notificación de prueba.');
    } finally {
      setIsUpdating(false);
    }
  }, [isSupported]);

  return {
    isSupported,
    notificationsEnabled: Boolean(settings.notifications),
    reminderTime,
    reminderTimeLabel: formatReminderTime(reminderTime),
    isUpdating,
    prePermissionVisible,
    feedbackMessage,
    handleToggleNotifications,
    confirmPrePermission,
    dismissPrePermission,
    handleSelectReminderTime,
    handleSendTestNotification,
  };
}
