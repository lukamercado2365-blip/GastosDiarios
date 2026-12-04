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
import { CATEGORIES, getCategory } from '../data/categories';
import { useExpenses } from '../context/ExpensesContext';
import { useReceiptPicker } from '../hooks/useReceiptPicker';
import { uploadReceipt } from '../services/cloudinary';
import { formatFileSize } from '../services/receiptImage';

export default function ExpenseFormScreen({ onNavigateToExpenses, initialExpense = null }) {
  const { addExpense, updateExpense } = useExpenses();
  const {
    receipt,
    isProcessing: isProcessingReceipt,
    prePermissionVisible,
    handleCameraPress,
    handleGalleryPress,
    confirmPrePermission,
    dismissPrePermission,
    switchToGalleryFromPrePermission,
    clearReceipt,
  } = useReceiptPicker();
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
  const [uploadedReceipt, setUploadedReceipt] = useState(null);
  const isSavingRef = useRef(false);

  const parsedAmount = Number(monto.replace(',', '.'));
  const isValid = nombre.trim().length > 0 && Number.isFinite(parsedAmount) && parsedAmount > 0 && categoria !== null;

  const handleGuardar = async ({ saveWithoutReceipt = false } = {}) => {
    if (isSavingRef.current) return;
    if (!isValid) {
      Alert.alert('Datos incompletos', 'Por favor ingresá un nombre y un monto mayor a cero, y seleccioná una categoría.');
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    let uploadFailed = false;

    try {
      let receiptUrl = null;
      if (saveWithoutReceipt) {
        receiptUrl = isEditing ? (initialExpense.receiptUrl ?? null) : null;
      } else if (receipt) {
        if (uploadedReceipt?.uri === receipt.uri) {
          receiptUrl = uploadedReceipt.url;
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

      if (isEditing) {
        await updateExpense(initialExpense.id, payload);
      } else {
        await addExpense(payload);
      }

      setNombre('');
      setMonto('');
      setCategoria(null);
      setNotes('');
      setUploadedReceipt(null);
      clearReceipt();

      Alert.alert(isEditing ? 'Gasto actualizado' : 'Gasto guardado', '¡Los cambios se guardaron con éxito!', [
        { text: 'Aceptar', onPress: onNavigateToExpenses },
      ]);
    } catch (error) {
      if (uploadFailed) {
        Alert.alert(
          'No se pudo subir el comprobante',
          `${error.message || 'Revisá tu conexión e intentá nuevamente.'}\n\nPodés reintentar o guardar el gasto sin comprobante.`,
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Guardar sin comprobante', onPress: () => handleGuardar({ saveWithoutReceipt: true }) },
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onNavigateToExpenses}
              accessibilityRole="button"
              accessibilityLabel="Volver al listado de gastos"
            >
              <Ionicons name="arrow-back" size={20} color="#2b8a3e" />
              <Text style={styles.backButtonText}>Volver al listado</Text>
            </TouchableOpacity>

            <Text style={styles.title}>{isEditing ? 'Editar Gasto' : 'Cargar Gasto'}</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Nombre del gasto</Text>
              <TextInput
                style={styles.input}
                placeholder="Ej. Almuerzo"
                placeholderTextColor="#888"
                value={nombre}
                onChangeText={setNombre}
                accessibilityLabel="Nombre del gasto"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Monto</Text>
              <TextInput
                style={styles.input}
                placeholder="Ej. 1500"
                placeholderTextColor="#888"
                value={monto}
                onChangeText={setMonto}
                keyboardType="decimal-pad"
                accessibilityLabel="Monto del gasto"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Categoría</Text>
              <TouchableOpacity
                style={styles.categorySelector}
                onPress={() => setCategoryMenuVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={categoria ? `Categoría: ${categoria.label}` : 'Elegir categoría'}
              >
                {categoria ? (
                  <View style={styles.categoryValue}>
                    <Ionicons name={categoria.icon} size={20} color={categoria.color} />
                    <Text style={styles.categoryValueText}>{categoria.label}</Text>
                  </View>
                ) : (
                  <Text style={styles.placeholderText}>Seleccioná una categoría</Text>
                )}
                <Ionicons name="chevron-down" size={20} color="#687078" />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Notas (opcional)</Text>
              <TextInput
                style={styles.input}
                placeholder="Ej. Compra semanal"
                placeholderTextColor="#888"
                value={notes}
                onChangeText={setNotes}
                accessibilityLabel="Notas del gasto"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Comprobante (opcional)</Text>

              {isProcessingReceipt ? (
                <View style={styles.processingBox}>
                  <ActivityIndicator size="small" color="#2b8a3e" />
                  <Text style={styles.processingText}>Optimizando comprobante...</Text>
                </View>
              ) : receipt ? (
                <View style={styles.previewBox}>
                  <Image
                    source={{ uri: receipt.uri }}
                    style={styles.receiptPreview}
                    resizeMode="cover"
                    accessibilityLabel="Vista previa del comprobante"
                  />
                  <Text style={styles.receiptMetaText}>
                    {receipt.width} × {receipt.height} px
                    {originalSizeLabel && optimizedSizeLabel
                      ? ` · Original: ${originalSizeLabel} → Optimizada: ${optimizedSizeLabel}`
                      : optimizedSizeLabel
                        ? ` · Optimizada: ${optimizedSizeLabel}`
                        : ''}
                  </Text>
                  <View style={styles.previewActionsRow}>
                    <TouchableOpacity
                      style={[styles.previewActionButton, styles.retakeButton]}
                      onPress={handleCameraPress}
                      accessibilityRole="button"
                      accessibilityLabel="Volver a tomar foto del comprobante"
                    >
                      <Ionicons name="camera-outline" size={16} color="#1d4ed8" />
                      <Text style={styles.retakeButtonText}>Volver a tomar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.previewActionButton, styles.removePhotoButton]}
                      onPress={clearReceipt}
                      accessibilityRole="button"
                      accessibilityLabel="Quitar foto del comprobante"
                    >
                      <Ionicons name="trash-outline" size={16} color="#dc2626" />
                      <Text style={styles.removePhotoButtonText}>Quitar foto</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.receiptButtonsContainer}>
                  <TouchableOpacity
                    style={styles.cameraButton}
                    onPress={handleCameraPress}
                    accessibilityRole="button"
                    accessibilityLabel="Fotografiar comprobante"
                  >
                    <Text style={styles.cameraButtonText}>📷 Fotografiar comprobante</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.galleryButton}
                    onPress={handleGalleryPress}
                    accessibilityRole="button"
                    accessibilityLabel="Elegir de la galería"
                  >
                    <Ionicons name="images-outline" size={18} color="#374151" />
                    <Text style={styles.galleryButtonText}>Elegir de la galería</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={[styles.button, (!isValid || isProcessingReceipt || isSaving) && styles.buttonDisabled]}
              onPress={handleGuardar}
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

      <Modal
        visible={categoryMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryMenuVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setCategoryMenuVisible(false)}>
          <Pressable style={styles.categoryMenu} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.menuTitle}>Elegí una categoría</Text>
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
                  <Text style={styles.categoryOptionText}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={prePermissionVisible}
        transparent
        animationType="fade"
        onRequestClose={dismissPrePermission}
      >
        <Pressable style={styles.modalBackdrop} onPress={dismissPrePermission}>
          <Pressable style={styles.permissionDialog} onPress={(event) => event.stopPropagation()}>
            <View style={styles.permissionIconBadge}>
              <Ionicons name="camera-outline" size={28} color="#2b8a3e" />
            </View>
            <Text style={styles.permissionTitle}>Acceso a la cámara</Text>
            <Text style={styles.permissionBody}>
              Necesitamos usar la cámara para fotografiar el ticket o comprobante de tu gasto. La imagen se optimiza en tu teléfono antes de guardarse.
            </Text>
            <Text style={styles.permissionNote}>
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
              style={styles.permissionSecondaryButton}
              onPress={switchToGalleryFromPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Elegir de la galería"
            >
              <Text style={styles.permissionSecondaryButtonText}>Elegir de la galería</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.permissionCancelButton}
              onPress={dismissPrePermission}
              accessibilityRole="button"
              accessibilityLabel="Cancelar"
            >
              <Text style={styles.permissionCancelButtonText}>Ahora no</Text>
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
});
