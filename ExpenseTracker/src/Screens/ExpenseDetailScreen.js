import React, { useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useExpenses } from '../context/ExpensesContext';
import { getCategory } from '../data/categories';
import { useClipboard } from '../hooks/useClipboard';
import { getReceiptThumbnail } from '../services/cloudinary';

function formatAmount(amount) {
  return `$${Number(amount).toLocaleString('es-AR')}`;
}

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

export default function ExpenseDetailScreen({ expenseId, onNavigateBack, onEditExpense }) {
  const { expenses, removeExpense } = useExpenses();
  const { isCopied, copyToClipboard } = useClipboard();
  const [isReceiptViewerVisible, setIsReceiptViewerVisible] = useState(false);

  // El detalle recibe solo el id por parámetro y busca el gasto en el Context
  const expense = expenses.find((item) => String(item.id) === String(expenseId));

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

  if (!expense) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.card}>
          <Text style={styles.notFoundTitle}>Gasto no encontrado</Text>
          <Text style={styles.notFoundText}>
            No existe ningún gasto registrado con el identificador #{expenseId}.
          </Text>
          <TouchableOpacity style={styles.buttonBack} onPress={onNavigateBack}>
            <Text style={styles.buttonBackText}>Volver al listado</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const categoryInfo = getCategory(expense.category);
  const itemTitle = expense.title || expense.description || 'Sin título';

  const handleCopySummary = async () => {
    const summary = `${itemTitle} · ${formatAmount(expense.amount)} · ${categoryInfo.label} · ${formatDate(expense.createdAt || expense.date)}`;
    const copied = await copyToClipboard(summary);
    if (!copied) {
      Alert.alert('No se pudo copiar', 'El portapapeles no está disponible en este momento.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onNavigateBack}
              accessibilityRole="button"
              accessibilityLabel="Volver al listado"
            >
              <Ionicons name="arrow-back" size={20} color="#2b8a3e" />
              <Text style={styles.backButtonText}>Volver</Text>
            </TouchableOpacity>

            <View style={styles.headerActions}>
              {onEditExpense && (
                <TouchableOpacity
                  style={styles.editButton}
                  onPress={() => onEditExpense(expense)}
                  accessibilityRole="button"
                  accessibilityLabel="Editar gasto"
                >
                  <Ionicons name="create-outline" size={20} color="#2b8a3e" />
                  <Text style={styles.editButtonText}>Editar</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.deleteButton}
                onPress={handleDelete}
                accessibilityRole="button"
                accessibilityLabel="Eliminar gasto"
              >
                <Ionicons name="trash-outline" size={20} color="#dc3545" />
                <Text style={styles.deleteButtonText}>Eliminar</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Descripción</Text>
            <Text style={styles.title}>{itemTitle}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Monto</Text>
            <Text style={styles.amount}>{formatAmount(expense.amount)}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Categoría</Text>
            <View style={[styles.categoryBadge, { backgroundColor: `${categoryInfo.color}15`, borderColor: `${categoryInfo.color}40` }]}>
              <Ionicons name={categoryInfo.icon} size={18} color={categoryInfo.color} />
              <Text style={[styles.categoryText, { color: categoryInfo.color }]}>
                {categoryInfo.label}
              </Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Fecha</Text>
            <Text style={styles.valueText}>{formatDate(expense.createdAt || expense.date)}</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Notas</Text>
            <View style={styles.notesBox}>
              <Text style={expense.notes ? styles.notesText : styles.noNotesText}>
                {expense.notes || 'Sin notas adicionales'}
              </Text>
            </View>
          </View>

          {expense.receiptUrl && (
            <View style={styles.section}>
              <Text style={styles.label}>Comprobante</Text>
              <TouchableOpacity
                onPress={() => setIsReceiptViewerVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="Ver comprobante en tamaño completo"
              >
                <Image
                  source={{ uri: getReceiptThumbnail(expense.receiptUrl, 800) }}
                  style={styles.receiptImage}
                  resizeMode="contain"
                  accessibilityLabel="Comprobante del gasto"
                />
                <Text style={styles.receiptHint}>Tocá la imagen para verla completa</Text>
              </TouchableOpacity>
            </View>
          )}

          {expense.hasPendingWrites && (
            <View style={styles.pendingBanner}>
              <Text style={styles.pendingBannerText}>
                ⏳ Pendiente de sincronizar (en Sync Queue local)
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.copySummaryButton, isCopied && styles.copySummaryButtonCopied]}
            onPress={handleCopySummary}
            accessibilityRole="button"
            accessibilityLabel={isCopied ? 'Resumen copiado al portapapeles' : 'Copiar resumen del gasto'}
          >
            <Ionicons
              name={isCopied ? 'checkmark-circle-outline' : 'copy-outline'}
              size={18}
              color={isCopied ? '#15803d' : '#1d4ed8'}
            />
            <Text style={[styles.copySummaryButtonText, isCopied && styles.copySummaryButtonTextCopied]}>
              {isCopied ? 'Copiado' : 'Copiar resumen'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <Modal
        visible={isReceiptViewerVisible}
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
          <Image
            source={{ uri: expense.receiptUrl }}
            style={styles.receiptFullImage}
            resizeMode="contain"
            accessibilityLabel="Comprobante en tamaño completo"
          />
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
});
