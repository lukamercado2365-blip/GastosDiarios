/*
 * Archivo: src/Screens/SettingsScreen.js
 * Responsabilidad: pantalla de Ajustes para configurar recordatorios diarios (permiso, horario y prueba) y modo oscuro.
 * Se conecta con: SettingsContext.js, useDailyReminder.js, notifications.js y App.js.
 */
import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { useDailyReminder } from '../hooks/useDailyReminder';
import { REMINDER_PRESETS } from '../services/notifications';

// Recibe onNavigateBack para regresar al listado; delega la lógica de alarmas en useDailyReminder y el tema en useSettings.
export default function SettingsScreen({ onNavigateBack }) {
  const { settings, theme, setDarkMode } = useSettings();
  const {
    isSupported,
    notificationsEnabled,
    reminderTimeLabel,
    isUpdating,
    prePermissionVisible,
    feedbackMessage,
    handleToggleNotifications,
    confirmPrePermission,
    dismissPrePermission,
    handleSelectReminderTime,
    handleSendTestNotification,
  } = useDailyReminder();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={styles.container}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onNavigateBack}
          accessibilityRole="button"
          accessibilityLabel="Volver al listado de gastos"
        >
          <Ionicons name="arrow-back" size={20} color={theme.accentGreen} />
          <Text style={[styles.backButtonText, { color: theme.accentGreen }]}>Volver</Text>
        </TouchableOpacity>

        <Text style={[styles.title, { color: theme.textTitle }]}>Ajustes</Text>

        {/* Tarjeta principal con Notificaciones (interruptor + horarios + prueba) y Modo oscuro */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Interruptor de recordatorio diario */}
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={[styles.settingLabel, { color: theme.textBody }]}>Notificaciones</Text>
              <Text style={[styles.settingSubtitle, { color: theme.textMuted }]}>
                {!isSupported
                  ? 'Disponible en Android e iOS'
                  : notificationsEnabled
                    ? `Recordatorio diario a las ${reminderTimeLabel} hs`
                    : 'Recordatorio diario desactivado'}
              </Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={handleToggleNotifications}
              disabled={isUpdating}
              trackColor={{ false: theme.switchTrackFalse, true: theme.switchTrackTrue }}
              thumbColor={notificationsEnabled ? theme.accentGreen : theme.switchThumbOff}
              accessibilityLabel="Activar o desactivar notificaciones"
            />
          </View>

          {/* Panel expandido con horarios predefinidos y botón de notificación de prueba */}
          {notificationsEnabled && isSupported && (
            <View style={[styles.reminderConfigBox, { borderTopColor: theme.border }]}>
              <Text style={[styles.reminderConfigTitle, { color: theme.textSecondary }]}>
                Horario del recordatorio diario
              </Text>
              <View style={styles.presetsRow}>
                {REMINDER_PRESETS.map((preset) => {
                  const isActive = preset.label === reminderTimeLabel;
                  return (
                    <TouchableOpacity
                      key={preset.label}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: isActive ? theme.accentGreenSoft : theme.surfaceSecondary,
                          borderColor: isActive ? theme.accentGreen : theme.borderInput,
                        },
                      ]}
                      onPress={() => handleSelectReminderTime(preset)}
                      disabled={isUpdating}
                      accessibilityRole="button"
                      accessibilityLabel={`Programar recordatorio a las ${preset.label}`}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          { color: isActive ? theme.accentGreenText : theme.textSecondary },
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[
                  styles.testNotificationButton,
                  { backgroundColor: theme.accentBlueSoft, borderColor: theme.accentBlueBorder },
                ]}
                onPress={handleSendTestNotification}
                disabled={isUpdating}
                accessibilityRole="button"
                accessibilityLabel="Enviar notificación de prueba"
              >
                <Ionicons name="notifications-outline" size={16} color={theme.accentBlue} />
                <Text style={[styles.testNotificationText, { color: theme.accentBlue }]}>
                  Enviar notificación de prueba
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {feedbackMessage ? (
            <Text style={[styles.feedbackText, { color: theme.accentGreenSubtleText }]}>
              {feedbackMessage}
            </Text>
          ) : null}

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Interruptor de modo oscuro global */}
          <View style={styles.settingRow}>
            <Text style={[styles.settingLabel, { color: theme.textBody }]}>Modo oscuro</Text>
            <Switch
              value={settings.darkMode}
              onValueChange={setDarkMode}
              trackColor={{ false: theme.switchTrackFalse, true: theme.switchTrackTrue }}
              thumbColor={settings.darkMode ? theme.accentGreen : theme.switchThumbOff}
              accessibilityLabel="Activar o desactivar modo oscuro"
            />
          </View>
        </View>
      </View>

      {/* Modal pre-permiso (just-in-time): explica para qué se piden las notificaciones antes del diálogo nativo */}
      <Modal
        visible={prePermissionVisible}
        transparent
        animationType="fade"
        onRequestClose={dismissPrePermission}
      >
        <Pressable style={styles.modalBackdrop} onPress={dismissPrePermission}>
          <Pressable
            style={[styles.permissionDialog, { backgroundColor: theme.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={[styles.permissionIconBadge, { backgroundColor: theme.accentGreenSoft }]}>
              <Ionicons name="notifications-outline" size={28} color={theme.accentGreen} />
            </View>
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>
              Recordatorios diarios
            </Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Te enviaremos una única notificación local por día a las {reminderTimeLabel} hs para recordarte registrar los gastos del día.
            </Text>
            <Text style={[styles.permissionNote, { color: theme.textMuted }]}>
              Podés cambiar el horario o desactivarla en cualquier momento desde Ajustes.
            </Text>
            <TouchableOpacity
              style={styles.permissionPrimaryButton}
              onPress={confirmPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Continuar y solicitar permiso de notificaciones"
            >
              <Text style={styles.permissionPrimaryButtonText}>Continuar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={dismissPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Cancelar activación de notificaciones"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>
                Ahora no
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight : 0,
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  backButtonText: {
    color: '#2b8a3e',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 6,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333333',
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    paddingHorizontal: 16,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  settingInfo: {
    flex: 1,
    marginRight: 12,
  },
  settingLabel: {
    fontSize: 16,
    color: '#212529',
    fontWeight: '500',
  },
  settingSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  reminderConfigBox: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingBottom: 14,
  },
  reminderConfigTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  presetChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  testNotificationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  testNotificationText: {
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '500',
    paddingBottom: 12,
  },
  divider: {
    height: 1,
    backgroundColor: '#e0e0e0',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  permissionDialog: {
    borderRadius: 16,
    padding: 22,
    alignItems: 'center',
  },
  permissionIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  permissionTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  permissionBody: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  permissionNote: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  permissionPrimaryButton: {
    backgroundColor: '#2b8a3e',
    borderRadius: 8,
    paddingVertical: 12,
    width: '100%',
    alignItems: 'center',
    marginBottom: 8,
  },
  permissionPrimaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  permissionCancelButton: {
    paddingVertical: 8,
    width: '100%',
    alignItems: 'center',
  },
  permissionCancelButtonText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
