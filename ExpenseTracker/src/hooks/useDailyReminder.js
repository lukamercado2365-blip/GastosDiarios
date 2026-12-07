// Hook que vincula Ajustes con notificaciones diarias: permisos just-in-time, horarios y prueba.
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

export function useDailyReminder() {
  // Ajustes globales + estados locales de horario, espera, modal previo y mensaje de feedback
  const { settings, isLoaded, setNotifications } = useSettings();
  const [reminderTime, setReminderTime] = useState(DEFAULT_REMINDER_TIME);
  const [isUpdating, setIsUpdating] = useState(false);
  const [prePermissionVisible, setPrePermissionVisible] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const isSupported = isNotificationsSupported();

  // Al iniciar: carga de AsyncStorage la hora guardada del recordatorio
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

  // Si las notificaciones están activas y ya contamos con permiso, aseguramos que el recordatorio diario exista.
  // Al iniciar: carga de AsyncStorage la hora guardada del recordatorio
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

  // Programa el recordatorio diario y actualiza el estado global + mensaje visual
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

  // Activa o desactiva el recordatorio; si falta permiso, abre el modal explicativo antes del sistema.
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

      // Just-in-time: mostramos primero nuestro modal explicativo propio
      setPrePermissionVisible(true);
    } catch (error) {
      console.error('Error al verificar permiso de notificaciones:', error);
      setNotifications(false);
      setFeedbackMessage('No se pudo consultar el permiso de notificaciones.');
    }
  }, [enableWithSchedule, isSupported, reminderTime, setNotifications, showDeniedAlert]);

  // Se ejecuta cuando acepta nuestro modal previo y dispara el diálogo nativo de permiso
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

  // Cambia el horario elegido y reprograma la notificación si estaba activada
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

  // Envía una notificación de prueba inmediata (o pide permiso primero si falta)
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
