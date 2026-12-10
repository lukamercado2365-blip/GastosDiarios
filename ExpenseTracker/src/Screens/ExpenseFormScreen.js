/*
 * Archivo: src/Screens/ExpenseFormScreen.js
 * Responsabilidad: formulario para crear o editar gastos con validaciones, autocompletado desde portapapeles y adjunto/subida de comprobantes.
 * Se conecta con: ExpensesContext.js, SettingsContext.js, useClipboard.js, useReceiptPicker.js, cloudinary.js, receiptImage.js, TicketCameraModal.js y categories.js.
 */
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import TicketCameraModal from '../Components/TicketCameraModal';
import { CATEGORIES, getCategory } from '../data/categories';
import { useExpenses } from '../context/ExpensesContext';
import { useSettings } from '../context/SettingsContext';
import { useClipboard } from '../hooks/useClipboard';
import { useReceiptPicker } from '../hooks/useReceiptPicker';
import { uploadReceipt } from '../services/cloudinary';
import { formatFileSize } from '../services/receiptImage';

// Recibe onNavigateToExpenses para volver al listado y initialExpense (null en alta, objeto gasto en edición).
export default function ExpenseFormScreen({ onNavigateToExpenses, initialExpense = null }) {
  const { addExpense, updateExpense, queueReceiptUpload, cancelPendingReceiptUpload } = useExpenses();
  const { theme } = useSettings();
  // Sensor Portapapeles: lectura bajo demanda, modales de explicación/confirmación y errores controlados.
  const {
    isAvailable: isClipboardAvailable,
    isReading: isReadingClipboard,
    error: clipboardError,
    prePermissionVisible: clipboardPrePermissionVisible,
    confirmationVisible: clipboardConfirmationVisible,
    detectedExpense,
    pasteFromClipboard,
    confirmPrePermission: confirmClipboardPrePermission,
    dismissPrePermission: dismissClipboardPrePermission,
    confirmDetectedExpense,
    cancelDetectedExpense,
    clearError: clearClipboardError,
  } = useClipboard();
  // Captura/selección y optimización local de comprobantes (cámara guiada, cámara nativa o galería).
  const {
    receipt,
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
    clearReceipt,
  } = useReceiptPicker();
  // Define si el formulario crea un registro nuevo o edita uno existente.
  const isEditing = Boolean(initialExpense);
  const [nombre, setNombre] = useState(
    initialExpense ? (initialExpense.title || initialExpense.description || '') : ''
  );
  const [monto, setMonto] = useState(
    initialExpense && initialExpense.amount !== undefined && initialExpense.amount !== null
      ? String(initialExpense.amount)
      : ''
  );
  const [categoria, setCategoria] = useState(
    initialExpense?.category ? getCategory(initialExpense.category) : null
  );
  const [notes, setNotes] = useState(initialExpense?.notes || '');
  const [categoryMenuVisible, setCategoryMenuVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);
  // Cachea { uri, url } tras subir a Cloudinary para no re-subir el mismo archivo si el usuario reintenta guardar.
  const [uploadedReceipt, setUploadedReceipt] = useState(null);
  // DECISIÓN: Ref síncrona anti-doble envío; frena taps repetidos antes de que React aplique setIsSaving(true).
  const isSavingRef = useRef(false);

  // Normaliza coma decimal y habilita Guardar solo con nombre no vacío, monto > 0 y categoría elegida.
  const parsedAmount = Number(monto.replace(',', '.'));
  const isValid = nombre.trim().length > 0 && Number.isFinite(parsedAmount) && parsedAmount > 0 && categoria !== null;

  // Flujo completo de guardado: valida -> sube foto a Cloudinary (o encola offline) -> guarda gasto + receiptUrl en Firestore.
  const handleGuardar = async ({ saveWithoutReceipt = false, queueOfflineReceipt = false } = {}) => {
    if (isSavingRef.current) return;
    if (!isValid) {
      Alert.alert('Datos incompletos', 'Por favor ingresá un nombre y un monto mayor a cero, y seleccioná una categoría.');
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    let uploadFailed = false;
    let queuedOffline = false;

    try {
      let receiptUrl = null;
      if (saveWithoutReceipt) {
        receiptUrl = isEditing ? (initialExpense.receiptUrl ?? null) : null;
      } else if (receipt) {
        if (uploadedReceipt?.uri === receipt.uri) {
          receiptUrl = uploadedReceipt.url;
        } else if (queueOfflineReceipt) {
          queuedOffline = true;
          receiptUrl = isEditing ? (initialExpense.receiptUrl ?? null) : null;
        } else {
          // 1. Chequea si el teléfono está sin internet antes de intentar subir a Cloudinary.
          const netState = await NetInfo.fetch().catch(() => null);
          const isCurrentlyOffline =
            netState && (netState.isConnected === false || netState.isInternetReachable === false);

          if (isCurrentlyOffline) {
            // Sin red: guardamos el gasto con receiptUrl nulo/previo y dejamos la foto en la cola offline persistente.
            queuedOffline = true;
            receiptUrl = isEditing ? (initialExpense.receiptUrl ?? null) : null;
          } else {
            uploadFailed = true;
            setIsUploadingReceipt(true);
            try {
              receiptUrl = await uploadReceipt(receipt);
            } finally {
              setIsUploadingReceipt(false);
            }
            uploadFailed = false;
            setUploadedReceipt({ uri: receipt.uri, url: receiptUrl });
          }
        }
      } else if (isEditing) {
        receiptUrl = initialExpense.receiptUrl ?? null;
      }

      const payload = {
        title: nombre.trim(),
        description: nombre.trim(),
        amount: parsedAmount,
        category: categoria.label,
        notes: notes.trim(),
        receiptUrl,
      };

      let targetExpenseId = initialExpense?.id ?? null;
      let pendingWrite = null;

      // 2. Primero guarda el gasto en Firestore (obteniendo el ID al toque) y luego anota la foto en cola si quedó offline.
      if (isEditing) {
        pendingWrite = updateExpense(initialExpense.id, payload);
      } else {
        const writeResult = addExpense(payload);
        targetExpenseId = writeResult?.id ?? null;
        pendingWrite = writeResult?.promise ?? writeResult;
      }

      // DECISIÓN: No hacemos await sobre Firestore para que, si no hay internet, la Sync Queue en RAM no bloquee la navegación.
      Promise.resolve(pendingWrite).catch((writeError) => {
        console.error('Error al sincronizar el gasto con Firestore:', writeError);
      });

      if (queuedOffline && receipt && targetExpenseId) {
        // Copia la foto al disco del teléfono vinculada a este targetExpenseId para subirla al reconectar.
        await queueReceiptUpload(targetExpenseId, receipt);
      } else if (receiptUrl && targetExpenseId && !saveWithoutReceipt) {
        await cancelPendingReceiptUpload(targetExpenseId);
      }

      setNombre('');
      setMonto('');
      setCategoria(null);
      setNotes('');
      setUploadedReceipt(null);
      clearReceipt();

      Alert.alert(
        queuedOffline
          ? 'Gasto guardado (comprobante en cola)'
          : isEditing
            ? 'Gasto actualizado'
            : 'Gasto guardado',
        queuedOffline
          ? 'Sin conexión: el comprobante quedó guardado localmente en cola y se subirá automáticamente a Cloudinary cuando vuelva internet.'
          : isEditing
            ? '¡Los cambios se guardaron con éxito!'
            : '¡El gasto se registró con éxito!',
        [{ text: 'Aceptar', onPress: onNavigateToExpenses }]
      );
    } catch (error) {
      if (uploadFailed) {
        // 3. Si falló Cloudinary, ofrece cancelar, reintentar o mandar la foto a la cola offline sin perder el formulario.
        Alert.alert(
          'No se pudo subir el comprobante',
          `${error.message || 'Revisá tu conexión e intentá nuevamente.'}\n\nPodés guardar el comprobante en la cola offline para subirlo automáticamente al reconectar, o reintentar ahora.`,
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Guardar en cola offline', onPress: () => handleGuardar({ queueOfflineReceipt: true }) },
            { text: 'Reintentar', onPress: () => handleGuardar() },
          ]
        );
      } else {
        Alert.alert('No se pudo guardar el gasto', error.message || 'Intentá nuevamente.');
      }
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
      setIsUploadingReceipt(false);
    }
  };

  const originalSizeLabel = formatFileSize(receipt?.originalSizeBytes);
  const optimizedSizeLabel = formatFileSize(receipt?.optimizedSizeBytes);

  // Detecta qué campos ya tenían texto escrito para advertir al usuario antes de sobrescribirlos con el portapapeles.
  const willOverwriteMonto = monto.trim().length > 0;
  const willOverwriteNombre = Boolean(detectedExpense?.suggestedTitle) && nombre.trim().length > 0;
  const willOverwriteCategoria = Boolean(detectedExpense?.suggestedCategory) && categoria !== null;
  const overwrittenFields = [
    willOverwriteNombre ? 'Nombre' : null,
    willOverwriteMonto ? 'Monto' : null,
    willOverwriteCategoria ? 'Categoría' : null,
  ].filter(Boolean);
  const overwrittenFieldsLabel =
    overwrittenFields.length <= 2
      ? overwrittenFields.join(' y ')
      : `${overwrittenFields.slice(0, -1).join(', ')} y ${overwrittenFields[overwrittenFields.length - 1]}`;
  const hasOverwriteWarning = overwrittenFields.length > 0;

  // Carga en los inputs los datos validados del portapapeles recién cuando el usuario confirma en el modal.
  const handleApplyDetectedExpense = () => {
    const data = confirmDetectedExpense();
    if (!data) {
      return;
    }
    setMonto(String(data.amount));
    if (data.suggestedTitle) {
      setNombre(data.suggestedTitle);
    }
    if (data.suggestedCategory) {
      setCategoria(data.suggestedCategory);
    }
    clearClipboardError();
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.backgroundAlt }]}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onNavigateToExpenses}
              accessibilityRole="button"
              accessibilityLabel="Volver al listado de gastos"
            >
              <Ionicons name="arrow-back" size={20} color={theme.accentGreen} />
              <Text style={[styles.backButtonText, { color: theme.accentGreen }]}>Volver al listado</Text>
            </TouchableOpacity>

            <Text style={[styles.title, { color: theme.textPrimary }]}>{isEditing ? 'Editar Gasto' : 'Cargar Gasto'}</Text>

            {/* Botón del sensor Portapapeles y cartel de feedback/error */}
            <View style={styles.clipboardSection}>
              <TouchableOpacity
                style={[
                  styles.clipboardButton,
                  { backgroundColor: theme.accentBlueSoft, borderColor: theme.accentBlueBorder },
                  (!isClipboardAvailable || isReadingClipboard || isSaving) && [
                    styles.clipboardButtonDisabled,
                    { backgroundColor: theme.disabledBg, borderColor: theme.disabledBorder },
                  ],
                ]}
                onPress={pasteFromClipboard}
                disabled={!isClipboardAvailable || isReadingClipboard || isSaving}
                accessibilityRole="button"
                accessibilityLabel="Pegar desde el portapapeles"
              >
                {isReadingClipboard ? (
                  <ActivityIndicator size="small" color={theme.accentBlue} />
                ) : (
                  <Ionicons
                    name="clipboard-outline"
                    size={18}
                    color={isClipboardAvailable ? theme.accentBlue : theme.disabledText}
                  />
                )}
                <Text
                  style={[
                    styles.clipboardButtonText,
                    { color: theme.accentBlue },
                    !isClipboardAvailable && [styles.clipboardButtonTextDisabled, { color: theme.disabledText }],
                  ]}
                >
                  {isReadingClipboard ? 'Leyendo portapapeles…' : 'Pegar desde el portapapeles'}
                </Text>
              </TouchableOpacity>

              {clipboardError ? (
                <View
                  style={[
                    styles.clipboardFeedbackBox,
                    { backgroundColor: theme.bannerBg, borderColor: theme.bannerBorder },
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <Ionicons name="information-circle-outline" size={18} color={theme.bannerText} />
                  <Text style={[styles.clipboardFeedbackText, { color: theme.bannerText }]}>{clipboardError}</Text>
                </View>
              ) : null}
            </View>

            {/* Campos de texto del formulario: Nombre, Monto, Categoría y Notas */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Nombre del gasto</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceSubtle,
                    borderColor: theme.borderInput,
                    color: theme.textPrimary,
                  },
                ]}
                placeholder="Ej. Almuerzo"
                placeholderTextColor={theme.placeholder}
                value={nombre}
                onChangeText={setNombre}
                accessibilityLabel="Nombre del gasto"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Monto</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceSubtle,
                    borderColor: theme.borderInput,
                    color: theme.textPrimary,
                  },
                ]}
                placeholder="Ej. 1500"
                placeholderTextColor={theme.placeholder}
                value={monto}
                onChangeText={setMonto}
                keyboardType="decimal-pad"
                accessibilityLabel="Monto del gasto"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Categoría</Text>
              <TouchableOpacity
                style={[
                  styles.categorySelector,
                  { backgroundColor: theme.surfaceSubtle, borderColor: theme.borderInput },
                ]}
                onPress={() => setCategoryMenuVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={categoria ? `Categoría: ${categoria.label}` : 'Elegir categoría'}
              >
                {categoria ? (
                  <View style={styles.categoryValue}>
                    <Ionicons name={categoria.icon} size={20} color={categoria.color} />
                    <Text style={[styles.categoryValueText, { color: theme.textPrimary }]}>{categoria.label}</Text>
                  </View>
                ) : (
                  <Text style={[styles.placeholderText, { color: theme.placeholder }]}>Seleccioná una categoría</Text>
                )}
                <Ionicons name="chevron-down" size={20} color={theme.textSlate} />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Notas (opcional)</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.surfaceSubtle,
                    borderColor: theme.borderInput,
                    color: theme.textPrimary,
                  },
                ]}
                placeholder="Ej. Compra semanal"
                placeholderTextColor={theme.placeholder}
                value={notes}
                onChangeText={setNotes}
                accessibilityLabel="Notas del gasto"
              />
            </View>

            {/* Sección Comprobante: spinner de optimización, vista previa con peso real o botones de captura */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Comprobante (opcional)</Text>

              {isProcessingReceipt ? (
                <View
                  style={[
                    styles.processingBox,
                    { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                  ]}
                >
                  <ActivityIndicator size="small" color={theme.accentGreen} />
                  <Text style={[styles.processingText, { color: theme.textSecondary }]}>Optimizando comprobante...</Text>
                </View>
              ) : receipt ? (
                <View
                  style={[
                    styles.previewBox,
                    { backgroundColor: theme.surfaceSubtle, borderColor: theme.borderInput },
                  ]}
                >
                  <Image
                    source={{ uri: receipt.uri }}
                    style={[styles.receiptPreview, { backgroundColor: theme.surfaceImage }]}
                    resizeMode="contain"
                    accessibilityLabel="Vista previa del comprobante"
                  />
                  <Text style={[styles.receiptMetaText, { color: theme.textSecondary }]}>
                    {receipt.width} × {receipt.height} px
                    {originalSizeLabel && optimizedSizeLabel
                      ? ` · Original: ${originalSizeLabel} → Optimizada: ${optimizedSizeLabel}`
                      : optimizedSizeLabel
                        ? ` · Optimizada: ${optimizedSizeLabel}`
                        : ''}
                  </Text>
                  <View style={styles.previewActionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.previewActionButton,
                        styles.retakeButton,
                        { backgroundColor: theme.accentBlueSoft, borderColor: theme.accentBlueBorder },
                      ]}
                      onPress={handleCustomCameraPress}
                      accessibilityRole="button"
                      accessibilityLabel="Volver a tomar foto del comprobante"
                    >
                      <Ionicons name="camera-outline" size={16} color={theme.accentBlue} />
                      <Text style={[styles.retakeButtonText, { color: theme.accentBlue }]}>Volver a tomar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.previewActionButton,
                        styles.removePhotoButton,
                        { backgroundColor: theme.accentRedSoft, borderColor: theme.accentRedBorder },
                      ]}
                      onPress={clearReceipt}
                      accessibilityRole="button"
                      accessibilityLabel="Quitar foto del comprobante"
                    >
                      <Ionicons name="trash-outline" size={16} color={theme.accentRedText} />
                      <Text style={[styles.removePhotoButtonText, { color: theme.accentRedText }]}>Quitar foto</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.receiptButtonsContainer}>
                  <TouchableOpacity
                    style={[
                      styles.cameraButton,
                      { backgroundColor: theme.accentGreenSoft, borderColor: theme.accentGreen },
                    ]}
                    onPress={handleCustomCameraPress}
                    accessibilityRole="button"
                    accessibilityLabel="Encuadrar ticket con cámara guiada"
                  >
                    <Text style={[styles.cameraButtonText, { color: theme.accentGreenText }]}>
                      📷 Encuadrar ticket (cámara guiada)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.galleryButton,
                      { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderInput },
                    ]}
                    onPress={handleCameraPress}
                    accessibilityRole="button"
                    accessibilityLabel="Fotografiar con cámara del sistema"
                  >
                    <Ionicons name="camera-outline" size={18} color={theme.textSecondary} />
                    <Text style={[styles.galleryButtonText, { color: theme.textSecondary }]}>
                      Cámara del sistema
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.galleryButton,
                      { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderInput },
                    ]}
                    onPress={handleGalleryPress}
                    accessibilityRole="button"
                    accessibilityLabel="Elegir de la galería"
                  >
                    <Ionicons name="images-outline" size={18} color={theme.textSecondary} />
                    <Text style={[styles.galleryButtonText, { color: theme.textSecondary }]}>Elegir de la galería</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Botón principal Guardar / Guardar cambios */}
            <TouchableOpacity
              style={[styles.button, (!isValid || isProcessingReceipt || isSaving) && styles.buttonDisabled]}
              onPress={() => handleGuardar()}
              activeOpacity={0.8}
              disabled={!isValid || isProcessingReceipt || isSaving}
            >
              {isSaving ? <ActivityIndicator size="small" color="#ffffff" /> : null}
              <Text style={[styles.buttonText, isSaving && styles.savingButtonText]}>
                {isUploadingReceipt ? 'Subiendo comprobante…' : isSaving ? 'Guardando…' : isEditing ? 'Guardar cambios' : 'Guardar'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Modal selector de categoría */}
      <Modal
        visible={categoryMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryMenuVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setCategoryMenuVisible(false)}>
          <Pressable
            style={[styles.categoryMenu, { backgroundColor: theme.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={[styles.menuTitle, { color: theme.textPrimary }]}>Elegí una categoría</Text>
            <ScrollView>
              {CATEGORIES.map((option) => (
                <TouchableOpacity
                  key={option.id}
                  style={styles.categoryOption}
                  onPress={() => {
                    setCategoria(option);
                    setCategoryMenuVisible(false);
                  }}
                >
                  <View style={[styles.categoryIcon, { backgroundColor: `${option.color}20` }]}>
                    <Ionicons name={option.icon} size={20} color={option.color} />
                  </View>
                  <Text style={[styles.categoryOptionText, { color: theme.textBody }]}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal pre-permiso de cámara: explica por qué se pide acceso y ofrece galería como alternativa */}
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
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>Acceso a la cámara</Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Necesitamos usar la cámara para fotografiar el ticket o comprobante de tu gasto. La imagen se optimiza en tu teléfono antes de guardarse.
            </Text>
            <Text style={[styles.permissionNote, { color: theme.textMuted }]}>
              Si preferís no dar permiso, podés elegir una foto de la galería o cargar el gasto sin comprobante.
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
              <Text style={[styles.permissionSecondaryButtonText, { color: theme.textPrimary }]}>Elegir de la galería</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={dismissPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Cancelar"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>Ahora no</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal explicativo previo al primer uso del portapapeles */}
      <Modal
        visible={clipboardPrePermissionVisible}
        transparent
        animationType="fade"
        onRequestClose={dismissClipboardPrePermission}
      >
        <Pressable style={styles.modalBackdrop} onPress={dismissClipboardPrePermission}>
          <Pressable
            style={[styles.permissionDialog, { backgroundColor: theme.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.permissionIconBadge,
                styles.clipboardIconBadge,
                { backgroundColor: theme.accentBlueSoft },
              ]}
            >
              <Ionicons name="clipboard-outline" size={28} color={theme.accentBlue} />
            </View>
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>Acceso al portapapeles</Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Vamos a leer el texto que copiaste para detectar el monto y sugerir el nombre del gasto automáticamente.
            </Text>
            <Text style={[styles.permissionNote, { color: theme.textMuted }]}>
              Solo leemos el portapapeles cuando tocás este botón y nunca completamos los campos sin tu confirmación previa. En iOS o la web el sistema puede mostrarte un aviso de permiso.
            </Text>
            <TouchableOpacity
              style={[styles.permissionPrimaryButton, styles.clipboardPrimaryButton]}
              onPress={confirmClipboardPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Continuar y leer el portapapeles"
            >
              <Text style={styles.permissionPrimaryButtonText}>Continuar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={dismissClipboardPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Cancelar lectura del portapapeles"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>Ahora no</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal de confirmación: muestra monto/título/categoría detectados antes de pisar el formulario */}
      <Modal
        visible={clipboardConfirmationVisible && Boolean(detectedExpense)}
        transparent
        animationType="fade"
        onRequestClose={cancelDetectedExpense}
      >
        <Pressable style={styles.modalBackdrop} onPress={cancelDetectedExpense}>
          <Pressable
            style={[styles.permissionDialog, { backgroundColor: theme.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.permissionIconBadge,
                styles.clipboardIconBadge,
                { backgroundColor: theme.accentBlueSoft },
              ]}
            >
              <Ionicons name="checkmark-done-outline" size={28} color={theme.accentBlue} />
            </View>
            <Text style={[styles.permissionTitle, { color: theme.textPrimary }]}>¿Completar con lo detectado?</Text>
            <Text style={[styles.permissionBody, { color: theme.textSecondary }]}>
              Revisá los datos encontrados en tu portapapeles antes de cargarlos en el formulario:
            </Text>

            <View
              style={[
                styles.detectedPreviewBox,
                { backgroundColor: theme.surfaceMuted, borderColor: theme.borderSlate },
              ]}
            >
              <View style={styles.detectedRow}>
                <Text style={[styles.detectedLabel, { color: theme.textSlate }]}>Monto detectado</Text>
                <Text style={[styles.detectedAmountValue, { color: theme.accentGreen }]}>
                  {detectedExpense ? `$${detectedExpense.amount.toLocaleString('es-AR')}` : ''}
                </Text>
              </View>
              <View style={styles.detectedRow}>
                <Text style={[styles.detectedLabel, { color: theme.textSlate }]}>Nombre sugerido</Text>
                <Text style={[styles.detectedTitleValue, { color: theme.textPrimary }]}>
                  {detectedExpense?.suggestedTitle || 'Sin descripción (solo se completará el monto)'}
                </Text>
              </View>
              {detectedExpense?.suggestedCategory ? (
                <View style={styles.detectedRow}>
                  <Text style={[styles.detectedLabel, { color: theme.textSlate }]}>Categoría detectada</Text>
                  <Text style={[styles.detectedTitleValue, { color: theme.textPrimary }]}>
                    {detectedExpense.suggestedCategory.label}
                  </Text>
                </View>
              ) : null}
            </View>

            {hasOverwriteWarning ? (
              <View
                style={[
                  styles.overwriteWarningBox,
                  { backgroundColor: theme.bannerBg, borderColor: theme.bannerBorder },
                ]}
              >
                <Ionicons name="warning-outline" size={18} color={theme.bannerIcon} />
                <Text style={[styles.overwriteWarningText, { color: theme.bannerText }]}>
                  Ya tenés datos escritos en {overwrittenFieldsLabel}. Si aceptás, se reemplazarán por estos valores.
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.permissionPrimaryButton, styles.clipboardPrimaryButton]}
              onPress={handleApplyDetectedExpense}
              accessibilityRole="button"
              accessibilityLabel="Aceptar y completar formulario con los datos detectados"
            >
              <Text style={styles.permissionPrimaryButtonText}>
                {hasOverwriteWarning ? 'Reemplazar y completar' : 'Completar formulario'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={cancelDetectedExpense}
              accessibilityRole="button"
              accessibilityLabel="Cancelar y dejar el formulario como estaba"
            >
              <Text style={[styles.permissionCancelButtonText, { color: theme.textMuted }]}>Cancelar</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal Bonus 4: cámara propia con recuadro guía para encuadrar el ticket */}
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
  keyboardContainer: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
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
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginBottom: 20,
  },
  backButtonText: {
    color: '#2b8a3e',
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
    color: '#1f2937',
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
    color: '#374151',
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: '#f9fafb',
    color: '#111827',
  },
  categorySelector: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: '#f9fafb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  categoryValue: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryValueText: {
    fontSize: 16,
    color: '#111827',
    marginLeft: 10,
  },
  placeholderText: {
    fontSize: 16,
    color: '#888',
  },
  button: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: '#2563eb',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  savingButtonText: {
    marginLeft: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  categoryMenu: {
    maxHeight: '80%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
  },
  menuTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
    marginBottom: 12,
  },
  categoryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  categoryIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  categoryOptionText: {
    fontSize: 16,
    color: '#212529',
  },
  receiptButtonsContainer: {
    gap: 10,
  },
  cameraButton: {
    backgroundColor: '#e8f5e9',
    borderWidth: 1,
    borderColor: '#2b8a3e',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraButtonText: {
    color: '#1b5e20',
    fontSize: 15,
    fontWeight: '600',
  },
  galleryButton: {
    flexDirection: 'row',
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  galleryButtonText: {
    color: '#374151',
    fontSize: 15,
    fontWeight: '600',
  },
  processingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 18,
    borderRadius: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  processingText: {
    fontSize: 14,
    color: '#4b5563',
    fontWeight: '500',
  },
  previewBox: {
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    padding: 10,
  },
  receiptPreview: {
    width: '100%',
    height: 190,
    borderRadius: 8,
    backgroundColor: '#e5e7eb',
  },
  receiptMetaText: {
    fontSize: 12,
    color: '#4b5563',
    textAlign: 'center',
    marginTop: 8,
  },
  previewActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  previewActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  retakeButton: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  retakeButtonText: {
    color: '#1d4ed8',
    fontSize: 14,
    fontWeight: '600',
  },
  removePhotoButton: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  removePhotoButtonText: {
    color: '#dc2626',
    fontSize: 14,
    fontWeight: '600',
  },
  permissionDialog: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 22,
    alignItems: 'center',
  },
  permissionIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#e8f5e9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  permissionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
    marginBottom: 8,
    textAlign: 'center',
  },
  permissionBody: {
    fontSize: 14,
    color: '#374151',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  permissionNote: {
    fontSize: 13,
    color: '#6b7280',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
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
    backgroundColor: '#f3f4f6',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginBottom: 8,
  },
  permissionSecondaryButtonText: {
    color: '#1f2937',
    fontSize: 14,
    fontWeight: '600',
  },
  permissionCancelButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  permissionCancelButtonText: {
    color: '#6b7280',
    fontSize: 14,
    fontWeight: '500',
  },
  clipboardSection: {
    marginBottom: 18,
  },
  clipboardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  clipboardButtonDisabled: {
    backgroundColor: '#f3f4f6',
    borderColor: '#e5e7eb',
  },
  clipboardButtonText: {
    color: '#1d4ed8',
    fontSize: 14,
    fontWeight: '600',
  },
  clipboardButtonTextDisabled: {
    color: '#9ca3af',
  },
  clipboardFeedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
  },
  clipboardFeedbackText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#92400e',
  },
  clipboardIconBadge: {
    backgroundColor: '#eff6ff',
  },
  clipboardPrimaryButton: {
    backgroundColor: '#1d4ed8',
  },
  detectedPreviewBox: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    marginTop: 4,
    marginBottom: 14,
    gap: 10,
  },
  detectedRow: {
    gap: 2,
  },
  detectedLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  detectedAmountValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#2b8a3e',
  },
  detectedTitleValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
  },
  overwriteWarningBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 8,
    padding: 10,
    marginBottom: 14,
  },
  overwriteWarningText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#92400e',
  },
});
