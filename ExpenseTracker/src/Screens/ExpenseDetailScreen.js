/*
 * Archivo: src/Screens/ExpenseDetailScreen.js
 * Responsabilidad: muestra el detalle completo de un gasto, permite copiar un resumen al portapapeles y agregar/cambiar/quitar o ampliar el comprobante.
 * Se conecta con: ExpensesContext.js, SettingsContext.js, useClipboard.js, useReceiptPicker.js, cloudinary.js, TicketCameraModal.js y categories.js.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import TicketCameraModal from '../Components/TicketCameraModal';
import { useExpenses } from '../context/ExpensesContext';
import { useSettings } from '../context/SettingsContext';
import { getCategory } from '../data/categories';
import { useClipboard } from '../hooks/useClipboard';
import { useReceiptPicker } from '../hooks/useReceiptPicker';
import { getReceiptThumbnail, uploadReceipt } from '../services/cloudinary';

// Formatea montos con separador de miles argentino.
function formatAmount(amount) {
  return `$${Number(amount).toLocaleString('es-AR')}`;
}

// Convierte fechas ISO o YYYY-MM-DD a DD/MM/AAAA sin alterar la fecha original ante fallos.
function formatDate(dateString) {
  if (!dateString) return 'Sin fecha';
  try {
    const cleanDate = String(dateString).split('T')[0];
    const parts = cleanDate.split('-');
    if (parts.length === 3) {
      const [year, month, day] = parts;
      return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
    }
  } catch {
    return dateString;
  }
  return dateString;
}

// Adjunta o reemplaza el comprobante del gasto: si hay red sube a Cloudinary y guarda receiptUrl; si no hay red o falla, encola offline.
async function attachReceiptToExpense({
  targetId,
  optimized,
  forceQueue = false,
  queueReceiptUpload,
  cancelPendingReceiptUpload,
  updateExpenseReceipt,
  setIsUpdatingReceipt,
}) {
  if (!optimized?.uri || !targetId) return;

  setIsUpdatingReceipt(true);
  try {
    if (forceQueue) {
      await queueReceiptUpload(targetId, optimized);
      Alert.alert(
        'Comprobante en cola',
        'Sin conexión: el comprobante quedó guardado localmente y se subirá automáticamente cuando vuelva internet.'
      );
      return;
    }

    const netState = await NetInfo.fetch().catch(() => null);
    const isCurrentlyOffline =
      netState && (netState.isConnected === false || netState.isInternetReachable === false);

    if (isCurrentlyOffline) {
      await queueReceiptUpload(targetId, optimized);
      Alert.alert(
        'Comprobante en cola',
        'Sin conexión: el comprobante quedó guardado localmente y se subirá automáticamente cuando vuelva internet.'
      );
      return;
    }

    const secureUrl = await uploadReceipt(optimized);
    await cancelPendingReceiptUpload(targetId);
    Promise.resolve(updateExpenseReceipt(targetId, secureUrl)).catch((error) => {
      console.error('Error al actualizar receiptUrl en Firestore:', error);
    });
    Alert.alert('Comprobante actualizado', 'El comprobante se guardó correctamente.');
  } catch (error) {
    Alert.alert(
      'No se pudo subir el comprobante',
      `${error.message || 'Revisá tu conexión e intentá nuevamente.'}\n\nPodés guardarlo en cola offline para que se suba al reconectar.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Guardar en cola offline',
          onPress: () =>
            attachReceiptToExpense({
              targetId,
              optimized,
              forceQueue: true,
              queueReceiptUpload,
              cancelPendingReceiptUpload,
              updateExpenseReceipt,
              setIsUpdatingReceipt,
            }),
        },
        {
          text: 'Reintentar',
          onPress: () =>
            attachReceiptToExpense({
              targetId,
              optimized,
              forceQueue: false,
              queueReceiptUpload,
              cancelPendingReceiptUpload,
              updateExpenseReceipt,
              setIsUpdatingReceipt,
            }),
        },
      ]
    );
  } finally {
    setIsUpdatingReceipt(false);
  }
}

// Recibe { expenseId, onNavigateBack, onEditExpense } desde App.js para mostrar y operar sobre un gasto puntual.
export default function ExpenseDetailScreen({ expenseId, onNavigateBack, onEditExpense }) {
  const {
    expenses,
    removeExpense,
    updateExpenseReceipt,
    queueReceiptUpload,
    cancelPendingReceiptUpload,
  } = useExpenses();
  const { theme } = useSettings();
  const { isCopied, copyToClipboard } = useClipboard();
  // Modales locales: visor en pantalla completa, selector de origen de foto y spinner de subida.
  const [isReceiptViewerVisible, setIsReceiptViewerVisible] = useState(false);
  const [receiptSourceModalVisible, setReceiptSourceModalVisible] = useState(false);
  const [isUpdatingReceipt, setIsUpdatingReceipt] = useState(false);
  const pendingSourceActionRef = useRef(null);
  const sourceActionTimerRef = useRef(null);

  useEffect(() => () => {
    if (sourceActionTimerRef.current) {
      clearTimeout(sourceActionTimerRef.current);
      sourceActionTimerRef.current = null;
    }
  }, []);

  // Ejecuta la acción elegida (galería/cámara) recién después de cerrar el Modal para evitar bloqueos de UIKit en iOS.
  const runPendingSourceAction = useCallback(() => {
    if (sourceActionTimerRef.current) {
      clearTimeout(sourceActionTimerRef.current);
      sourceActionTimerRef.current = null;
    }
    const action = pendingSourceActionRef.current;
    pendingSourceActionRef.current = null;
    if (action) {
      action();
    }
  }, []);

  const selectReceiptSource = useCallback((action) => {
    pendingSourceActionRef.current = action;
    setReceiptSourceModalVisible(false);
    if (sourceActionTimerRef.current) {
      clearTimeout(sourceActionTimerRef.current);
    }
    // En iOS onDismiss dispara al terminar el cierre nativo; el timer actúa como respaldo en Android/Web.
    sourceActionTimerRef.current = setTimeout(
      runPendingSourceAction,
      Platform.OS === 'ios' ? 450 : 120
    );
  }, [runPendingSourceAction]);

  // Callback memorizado que recibe la imagen ya optimizada desde useReceiptPicker y la sube o encola.
  const uploadAndAttachReceipt = useCallback(
    (optimized) =>
      attachReceiptToExpense({
        targetId: expenseId,
        optimized,
        forceQueue: false,
        queueReceiptUpload,
        cancelPendingReceiptUpload,
        updateExpenseReceipt,
        setIsUpdatingReceipt,
      }),
    [expenseId, cancelPendingReceiptUpload, queueReceiptUpload, updateExpenseReceipt]
  );

  // Conecta useReceiptPicker con uploadAndAttachReceipt para actualizar el comprobante directo desde el detalle.
  const {
    isProcessing: isProcessingReceipt,
    prePermissionVisible,
    customCameraVisible,
    handleCameraPress,
    handleCustomCameraPress,
    handleGalleryPress,
    confirmPrePermission,
    dismissPrePermission,
    switchToGalleryFromPrePermission,
    closeCustomCamera,
    handleCustomCameraCapture,
    switchToSystemCamera,
  } = useReceiptPicker({ onReceiptSelected: uploadAndAttachReceipt });

  // DECISIÓN: Recibimos solo expenseId y buscamos el gasto en ExpensesContext para que la vista se actualice en vivo si cambia en Firestore o en la cola offline.
  const expense = expenses.find((item) => String(item.id) === String(expenseId));

  // Pide confirmación y elimina el gasto completo antes de regresar al listado.
  const handleDelete = () => {
    if (!expense) return;
    const itemTitle = expense.title || expense.description || 'este gasto';

    Alert.alert(
      'Eliminar gasto',
      `¿Estás seguro de que querés eliminar "${itemTitle}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            removeExpense(expense.id);
            onNavigateBack();
          },
        },
      ]
    );
  };

  // Quita el comprobante adjunto limpiando primero la cola offline y luego poniendo receiptUrl en null en Firestore.
  const handleRemoveReceipt = () => {
    if (!expense) return;

    Alert.alert(
      'Quitar comprobante',
      '¿Querés quitar el comprobante adjunto de este gasto?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar',
          style: 'destructive',
          onPress: async () => {
            setIsUpdatingReceipt(true);
            try {
              await cancelPendingReceiptUpload(expense.id);
              Promise.resolve(updateExpenseReceipt(expense.id, null)).catch((error) => {
                console.error('Error al quitar comprobante en Firestore:', error);
              });
            } finally {
              setIsUpdatingReceipt(false);
            }
          },
        },
      ]
    );
  };

  // Estado defensivo si el gasto fue borrado o el identificador no existe en el contexto.
  if (!expense) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.backgroundAlt }]}>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Text style={[styles.notFoundTitle, { color: theme.textPrimary }]}>Gasto no encontrado</Text>
          <Text style={[styles.notFoundText, { color: theme.textSubtle }]}>
            No existe ningún gasto registrado con el identificador #{expenseId}.
          </Text>
          <TouchableOpacity style={styles.buttonBack} onPress={onNavigateBack}>
            <Text style={styles.buttonBackText}>Volver al listado</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // En la vista previa usa w_800 (o archivo local en cola); en el visor modal abre la URL original completa.
  const categoryInfo = getCategory(expense.category);
  const itemTitle = expense.title || expense.description || 'Sin título';
  const displayedReceiptUri =
    expense.hasPendingReceiptUpload && expense.pendingReceiptLocalUri
      ? expense.pendingReceiptLocalUri
      : expense.receiptUrl
        ? getReceiptThumbnail(expense.receiptUrl, 800)
        : expense.pendingReceiptLocalUri || null;
  const fullScreenReceiptUri =
    expense.hasPendingReceiptUpload && expense.pendingReceiptLocalUri
      ? expense.pendingReceiptLocalUri
      : expense.receiptUrl || expense.pendingReceiptLocalUri || null;

  // Arma una línea legible con los datos del gasto y la copia al portapapeles vía useClipboard.
  const handleCopySummary = async () => {
    const summary = `${itemTitle} · ${formatAmount(expense.amount)} · ${categoryInfo.label} · ${formatDate(expense.createdAt || expense.date)}`;
    const copied = await copyToClipboard(summary);
    if (!copied) {
      Alert.alert('No se pudo copiar', 'El portapapeles no está disponible en este momento.');
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.backgroundAlt }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          {/* Encabezado con Volver, Editar y Eliminar */}
          <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onNavigateBack}
              accessibilityRole="button"
              accessibilityLabel="Volver al listado"
            >
              <Ionicons name="arrow-back" size={20} color={theme.accentGreen} />
              <Text style={[styles.backButtonText, { color: theme.accentGreen }]}>Volver</Text>
            </TouchableOpacity>

            <View style={styles.headerActions}>
              {onEditExpense && (
                <TouchableOpacity
                  style={styles.editButton}
                  onPress={() => onEditExpense(expense)}
                  accessibilityRole="button"
                  accessibilityLabel="Editar gasto"
                >
                  <Ionicons name="create-outline" size={20} color={theme.accentGreen} />
                  <Text style={[styles.editButtonText, { color: theme.accentGreen }]}>Editar</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.deleteButton}
                onPress={handleDelete}
                accessibilityRole="button"
                accessibilityLabel="Eliminar gasto"
              >
                <Ionicons name="trash-outline" size={20} color={theme.accentRed} />
                <Text style={[styles.deleteButtonText, { color: theme.accentRed }]}>Eliminar</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Descripción</Text>
            <Text style={[styles.title, { color: theme.textPrimary }]}>{itemTitle}</Text>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Monto</Text>
            <Text style={[styles.amount, { color: theme.accentGreen }]}>{formatAmount(expense.amount)}</Text>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Categoría</Text>
            <View
              style={[
                styles.categoryBadge,
                {
                  backgroundColor: `${categoryInfo.color}${theme.isDark ? '26' : '15'}`,
                  borderColor: `${categoryInfo.color}40`,
                },
              ]}
            >
              <Ionicons name={categoryInfo.icon} size={18} color={categoryInfo.color} />
              <Text style={[styles.categoryText, { color: categoryInfo.color }]}>
                {categoryInfo.label}
              </Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Fecha</Text>
            <Text style={[styles.valueText, { color: theme.textPrimary }]}>{formatDate(expense.createdAt || expense.date)}</Text>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Notas</Text>
            <View style={[styles.notesBox, { backgroundColor: theme.surfaceMuted, borderColor: theme.borderLight }]}>
              <Text
                style={
                  expense.notes
                    ? [styles.notesText, { color: theme.textBody }]
                    : [styles.noNotesText, { color: theme.textMutedItalic }]
                }
              >
                {expense.notes || 'Sin notas adicionales'}
              </Text>
            </View>
          </View>

          {/* Bloque Comprobante: imagen w_800 o foto local en cola + acciones Cambiar/Quitar/Agregar */}
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.textSubtle }]}>Comprobante</Text>
            {isProcessingReceipt || isUpdatingReceipt ? (
              <View
                style={[
                  styles.receiptStatusBox,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.borderLight },
                ]}
              >
                <ActivityIndicator size="small" color={theme.accentGreen} />
                <Text style={[styles.receiptStatusText, { color: theme.textSecondary }]}>
                  {isProcessingReceipt ? 'Optimizando comprobante…' : 'Actualizando comprobante…'}
                </Text>
              </View>
            ) : displayedReceiptUri ? (
              <View>
                <TouchableOpacity
                  onPress={() => setIsReceiptViewerVisible(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Ver comprobante en tamaño completo"
                >
                  <Image
                    source={{ uri: displayedReceiptUri }}
                    style={[styles.receiptImage, { backgroundColor: theme.surfaceSecondary }]}
                    resizeMode="contain"
                    accessibilityLabel="Comprobante del gasto"
                  />
                  <Text style={[styles.receiptHint, { color: theme.textMuted }]}>
                    Tocá la imagen para verla completa
                  </Text>
                </TouchableOpacity>

                {expense.hasPendingReceiptUpload && (
                  <View
                    style={[
                      styles.pendingBanner,
                      { backgroundColor: theme.bannerBg, borderColor: theme.bannerBorder, marginTop: 8 },
                    ]}
                  >
                    <Text style={[styles.pendingBannerText, { color: theme.bannerText }]}>
                      ⏳ Comprobante en cola de subida offline
                    </Text>
                  </View>
                )}

                <View style={styles.receiptActionsRow}>
                  <TouchableOpacity
                    style={[
                      styles.receiptActionButton,
                      { backgroundColor: theme.accentBlueSoft, borderColor: theme.accentBlueBorder },
                    ]}
                    onPress={() => setReceiptSourceModalVisible(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Cambiar comprobante"
                  >
                    <Ionicons name="camera-outline" size={16} color={theme.accentBlue} />
                    <Text style={[styles.receiptActionText, { color: theme.accentBlue }]}>
                      Cambiar
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.receiptActionButton,
                      { backgroundColor: theme.accentRedSoft, borderColor: theme.accentRedBorder },
                    ]}
                    onPress={handleRemoveReceipt}
                    accessibilityRole="button"
                    accessibilityLabel="Quitar comprobante"
                  >
                    <Ionicons name="trash-outline" size={16} color={theme.accentRedText} />
                    <Text style={[styles.receiptActionText, { color: theme.accentRedText }]}>
                      Quitar
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={[
                  styles.addReceiptButton,
                  { backgroundColor: theme.accentGreenSoft, borderColor: theme.accentGreen },
                ]}
                onPress={() => setReceiptSourceModalVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="Agregar comprobante al gasto"
              >
                <Ionicons name="camera-outline" size={18} color={theme.accentGreenText} />
                <Text style={[styles.addReceiptButtonText, { color: theme.accentGreenText }]}>
                  Agregar comprobante
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {expense.hasPendingWrites && (
            <View
              style={[
                styles.pendingBanner,
                { backgroundColor: theme.bannerBg, borderColor: theme.bannerBorder },
              ]}
            >
              <Text style={[styles.pendingBannerText, { color: theme.bannerText }]}>
                ⏳ Pendiente de sincronizar (en Sync Queue local)
              </Text>
            </View>
          )}

          {/* Botón para copiar un resumen rápido al portapapeles */}
          <TouchableOpacity
            style={[
              styles.copySummaryButton,
              { backgroundColor: theme.accentBlueSoft, borderColor: theme.accentBlueBorder },
              isCopied && [
                styles.copySummaryButtonCopied,
                { backgroundColor: theme.accentGreenSoft, borderColor: theme.accentGreen },
              ],
            ]}
            onPress={handleCopySummary}
            accessibilityRole="button"
            accessibilityLabel={isCopied ? 'Resumen copiado al portapapeles' : 'Copiar resumen del gasto'}
          >
            <Ionicons
              name={isCopied ? 'checkmark-circle-outline' : 'copy-outline'}
              size={18}
              color={isCopied ? theme.accentGreen : theme.accentBlue}
            />
            <Text
              style={[
                styles.copySummaryButtonText,
                { color: theme.accentBlue },
                isCopied && [styles.copySummaryButtonTextCopied, { color: theme.accentGreenText }],
              ]}
            >
              {isCopied ? 'Copiado' : 'Copiar resumen'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal visor en pantalla completa del comprobante */}
      <Modal
        visible={isReceiptViewerVisible && Boolean(fullScreenReceiptUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setIsReceiptViewerVisible(false)}
      >
        <Pressable
          style={styles.receiptViewerBackdrop}
          onPress={() => setIsReceiptViewerVisible(false)}
          accessibilityRole="button"
          accessibilityLabel="Cerrar comprobante"
        >
          <TouchableOpacity
            style={styles.receiptViewerClose}
            onPress={() => setIsReceiptViewerVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Cerrar comprobante"
          >
            <Ionicons name="close" size={28} color="#ffffff" />
          </TouchableOpacity>
          {fullScreenReceiptUri ? (
            <Image
              source={{ uri: fullScreenReceiptUri }}
              style={styles.receiptFullImage}
              resizeMode="contain"
              accessibilityLabel="Comprobante en tamaño completo"
            />
          ) : null}
        </Pressable>
      </Modal>

      {/* Modal para elegir origen del comprobante (cámara guiada, cámara del sistema o galería) */}
      <Modal
        visible={receiptSourceModalVisible}
        transparent
        animationType="fade"
        onDismiss={runPendingSourceAction}
        onRequestClose={() => setReceiptSourceModalVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setReceiptSourceModalVisible(false)}>
          <Pressable
            style={[styles.permissionDialog, { backgroundColor: theme.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>
              {displayedReceiptUri ? 'Cambiar comprobante' : 'Agregar comprobante'}
            </Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Elegí cómo querés capturar o seleccionar el ticket:
            </Text>
            <TouchableOpacity
              style={styles.permissionPrimaryButton}
              onPress={() => selectReceiptSource(handleCustomCameraPress)}
              accessibilityRole="button"
              accessibilityLabel="Encuadrar ticket con cámara guiada"
            >
              <Text style={styles.permissionPrimaryButtonText}>
                📷 Encuadrar ticket (cámara guiada)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.permissionSecondaryButton, { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => selectReceiptSource(handleCameraPress)}
              accessibilityRole="button"
              accessibilityLabel="Usar cámara del sistema"
            >
              <Text style={[styles.permissionSecondaryButtonText, { color: theme.textPrimary }]}>
                Cámara del sistema
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.permissionSecondaryButton, { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => selectReceiptSource(handleGalleryPress)}
              accessibilityRole="button"
              accessibilityLabel="Elegir de la galería"
            >
              <Text style={[styles.permissionSecondaryButtonText, { color: theme.textPrimary }]}>
                Elegir de la galería
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={() => setReceiptSourceModalVisible(false)}
              accessibilityRole="button"
              accessibilityLabel="Cancelar"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>
                Cancelar
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal pre-permiso de cámara antes de solicitar el permiso al sistema */}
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
              <Ionicons name="camera-outline" size={28} color={theme.accentGreen} />
            </View>
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>
              Acceso a la cámara
            </Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Necesitamos usar la cámara para fotografiar el ticket o comprobante de este gasto.
            </Text>
            <TouchableOpacity
              style={styles.permissionPrimaryButton}
              onPress={confirmPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Continuar y solicitar permiso de cámara"
            >
              <Text style={styles.permissionPrimaryButtonText}>Continuar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.permissionSecondaryButton, { backgroundColor: theme.surfaceSecondary }]}
              onPress={switchToGalleryFromPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Elegir de la galería"
            >
              <Text style={[styles.permissionSecondaryButtonText, { color: theme.textPrimary }]}>
                Elegir de la galería
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={dismissPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Cancelar"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>
                Ahora no
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <TicketCameraModal
        visible={customCameraVisible}
        onClose={closeCustomCamera}
        onCapture={handleCustomCameraCapture}
        onSwitchToSystemCamera={switchToSystemCamera}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f2f4f7',
  },
  container: {
    padding: 20,
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
    paddingBottom: 12,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButtonText: {
    color: '#2b8a3e',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editButtonText: {
    color: '#2b8a3e',
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 4,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deleteButtonText: {
    color: '#dc3545',
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 6,
  },
  section: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    color: '#6c757d',
    textTransform: 'uppercase',
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1f2937',
  },
  amount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2b8a3e',
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 2,
  },
  categoryText: {
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 6,
  },
  valueText: {
    fontSize: 16,
    color: '#1f2937',
  },
  notesBox: {
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e9ecef',
    marginTop: 4,
  },
  notesText: {
    fontSize: 15,
    color: '#212529',
    lineHeight: 20,
  },
  noNotesText: {
    fontSize: 14,
    color: '#8c959f',
    fontStyle: 'italic',
  },
  receiptImage: {
    width: '100%',
    height: 260,
    backgroundColor: '#f3f4f6',
    borderRadius: 8,
  },
  receiptHint: {
    color: '#6b7280',
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center',
  },
  receiptStatusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  receiptStatusText: {
    fontSize: 14,
    fontWeight: '500',
  },
  receiptActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  receiptActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  receiptActionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  addReceiptButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  addReceiptButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  receiptViewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  receiptViewerClose: {
    alignSelf: 'flex-end',
    padding: 8,
  },
  receiptFullImage: {
    width: '100%',
    height: '85%',
  },
  pendingBanner: {
    backgroundColor: '#fef3c7',
    borderColor: '#f59e0b',
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  pendingBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#92400e',
  },
  copySummaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  copySummaryButtonCopied: {
    backgroundColor: '#dcfce7',
    borderColor: '#86efac',
  },
  copySummaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1d4ed8',
  },
  copySummaryButtonTextCopied: {
    color: '#15803d',
  },
  notFoundTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1f2937',
    textAlign: 'center',
    marginBottom: 8,
  },
  notFoundText: {
    fontSize: 15,
    color: '#6c757d',
    textAlign: 'center',
    marginBottom: 20,
  },
  buttonBack: {
    backgroundColor: '#2b8a3e',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonBackText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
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
    marginBottom: 12,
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
    marginBottom: 14,
  },
  permissionPrimaryButton: {
    width: '100%',
    backgroundColor: '#2b8a3e',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 8,
  },
  permissionPrimaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  permissionSecondaryButton: {
    width: '100%',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginBottom: 8,
  },
  permissionSecondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  permissionCancelButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  permissionCancelButtonText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
