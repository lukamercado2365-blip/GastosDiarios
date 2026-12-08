/*
 * Archivo: App.js
 * Responsabilidad: punto de entrada de la UI; provee los contextos globales, coordina la navegación entre pantallas y renderiza el listado de gastos.
 * Se conecta con: ExpensesContext, SettingsContext, WelcomeScreen, ExpenseFormScreen, ExpenseDetailScreen, SettingsScreen, categories.js y cloudinary.js.
 */
import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Platform,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import WelcomeScreen from './src/Screens/WelcomeScreen';
import ExpenseFormScreen from './src/Screens/ExpenseFormScreen';
import ExpenseDetailScreen from './src/Screens/ExpenseDetailScreen';
import SettingsScreen from './src/Screens/SettingsScreen';
import { getCategory } from './src/data/categories';
import { ExpensesProvider, useExpenses } from './src/context/ExpensesContext';
import { SettingsProvider, useSettings } from './src/context/SettingsContext';
import { getReceiptThumbnail } from './src/services/cloudinary';

function formatAmount(amount) {
  return `$${Number(amount).toLocaleString('es-AR')}`;
}

// Contenido principal separado de App() para poder leer los hooks useExpenses() y useSettings() dentro de sus Providers.
function ExpenseTrackerContent() {
  // DECISIÓN: Navegación controlada por estado ('welcome' | 'expenses' | 'form' | 'detail' | 'settings') en lugar de React Navigation, para mantener un flujo simple sin dependencias extra.
  const [currentScreen, setCurrentScreen] = useState('welcome');
  // Guarda el ID del gasto elegido para pasarlo por props a ExpenseDetailScreen.
  const [selectedExpenseId, setSelectedExpenseId] = useState(null);
  // Si es null el formulario crea un gasto nuevo; si tiene un objeto gasto, abre el formulario en modo edición.
  const [editingExpense, setEditingExpense] = useState(null);
  // Refleja si el dispositivo perdió conexión para mostrar el banner superior "Sin conexión".
  const [isOffline, setIsOffline] = useState(false);

  // Consume los gastos en tiempo real, el estado de subida de cola offline y las preferencias visuales.
  const { expenses, isLoaded: isExpensesLoaded, isSyncingReceipts, removeExpense } = useExpenses();
  const { isLoaded: isSettingsLoaded, theme } = useSettings();
  // Esperamos a ambos contextos antes de mostrar pantallas para evitar parpadeos con el tema o listas vacías iniciales.
  const isLoaded = isExpensesLoaded && isSettingsLoaded;

  // Se suscribe una sola vez al montar ([]) para escuchar cambios de conectividad y limpiar el listener al desmontar.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(state.isConnected === false || state.isInternetReachable === false);
    });
    return () => unsubscribe();
  }, []);

  // Intercepta el botón físico Atrás en Android según la pantalla actual ([currentScreen]) para volver al listado en vez de cerrar la app.
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }

    const backSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentScreen === 'form' || currentScreen === 'detail' || currentScreen === 'settings') {
        setEditingExpense(null);
        setCurrentScreen('expenses');
        return true;
      }
      return false;
    });

    return () => backSubscription.remove();
  }, [currentScreen]);

  // Pide confirmación al usuario antes de eliminar el gasto en Firestore y limpiar su comprobante pendiente.
  const handleConfirmDelete = (id, title) => {
    Alert.alert(
      'Eliminar gasto',
      `¿Estás seguro de que querés eliminar "${title}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: () => removeExpense(id) },
      ]
    );
  };

  // Guarda el ID seleccionado y navega a la pantalla de detalle (equivale a pasar un parámetro de ruta).
  const handleOpenDetail = (id) => {
    setSelectedExpenseId(id);
    setCurrentScreen('detail');
  };

  // Renderiza cada tarjeta de gasto dentro del FlatList (equivale a un componente ExpenseCard): título, miniatura, categoría, estado offline, monto y eliminar.
  const renderItem = ({ item }) => {
    const categoryInfo = getCategory(item.category);
    const itemTitle = item.title || item.description || 'Sin título';

    return (
      <View style={[styles.itemCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity
          style={styles.expenseDescription}
          onPress={() => handleOpenDetail(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`Ver detalle de ${itemTitle}`}
        >
          <Text style={[styles.description, { color: theme.textBody }]}>{itemTitle}</Text>
          {(item.receiptUrl || item.hasPendingReceiptUpload) && (
            <View style={styles.receiptIndicator}>
              {/* DECISIÓN: Si el comprobante está en cola offline mostramos el archivo local; si ya subió, pedimos a Cloudinary una miniatura liviana (w_200). */}
              <Image
                source={{
                  uri:
                    item.hasPendingReceiptUpload && item.pendingReceiptLocalUri
                      ? item.pendingReceiptLocalUri
                      : getReceiptThumbnail(item.receiptUrl, 200),
                }}
                style={[styles.receiptThumbnail, { backgroundColor: theme.surfaceImage }]}
                resizeMode="cover"
                accessibilityLabel={`Miniatura del comprobante de ${itemTitle}`}
              />
              <Text
                style={[
                  styles.receiptIndicatorText,
                  { color: item.hasPendingReceiptUpload ? theme.pendingText : theme.textSecondary },
                ]}
              >
                {item.hasPendingReceiptUpload ? 'Comprobante en cola offline' : 'Comprobante adjunto'}
              </Text>
            </View>
          )}
          <View style={styles.categoryLabel}>
            <Ionicons name={categoryInfo.icon} size={15} color={categoryInfo.color} />
            <Text style={[styles.categoryText, { color: categoryInfo.color }]}>
              {categoryInfo.label}
            </Text>
          </View>
          {/* Indica si el gasto se creó/editó sin red y espera en la Sync Queue local de Firestore */}
          {item.hasPendingWrites && (
            <View style={styles.pendingRow}>
              <Ionicons name="cloud-upload-outline" size={14} color={theme.pendingText} />
              <Text style={[styles.pendingText, { color: theme.pendingText }]}>Pendiente de sincronizar</Text>
            </View>
          )}
        </TouchableOpacity>
        <View style={styles.amountContainer}>
          <TouchableOpacity onPress={() => handleOpenDetail(item.id)}>
            <Text style={[styles.amount, { color: theme.accentGreen }]}>{formatAmount(item.amount)}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={() => handleConfirmDelete(item.id, itemTitle)}
            accessibilityRole="button"
            accessibilityLabel={`Eliminar gasto ${itemTitle}`}
          >
            <Ionicons name="trash-outline" size={18} color={theme.accentRed} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // Calcula el total acumulado para mostrarlo en el pie del listado.
  const totalAmount = expenses.reduce((total, expense) => total + (Number(expense.amount) || 0), 0);

  // Pantalla de carga inicial: frena el renderizado hasta que AsyncStorage y Firestore estén listos.
  if (!isLoaded) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <StatusBar style={theme.statusBarStyle} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.accentGreen} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <StatusBar style={theme.statusBarStyle} />
      {/* Banners superiores: avisan falta de internet o subida automática de comprobantes pendientes */}
      {isOffline && (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: theme.bannerBg, borderBottomColor: theme.bannerBorder },
          ]}
          accessibilityLiveRegion="polite"
        >
          <Ionicons name="cloud-offline-outline" size={16} color={theme.bannerText} />
          <Text style={[styles.offlineBannerText, { color: theme.bannerText }]}>Sin conexión</Text>
        </View>
      )}
      {!isOffline && isSyncingReceipts && (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: theme.accentBlueSoft, borderBottomColor: theme.accentBlueBorder },
          ]}
          accessibilityLiveRegion="polite"
        >
          <ActivityIndicator size="small" color={theme.accentBlue} />
          <Text style={[styles.offlineBannerText, { color: theme.accentBlue }]}>
            Subiendo comprobantes pendientes…
          </Text>
        </View>
      )}
      {/* Enrutamiento condicional por estado: cada pantalla recibe callbacks para volver o pasar datos */}
      {currentScreen === 'welcome' ? (
        <WelcomeScreen onNavigateToExpenses={() => setCurrentScreen('expenses')} />
      ) : currentScreen === 'form' ? (
        <ExpenseFormScreen
          // DECISIÓN: La prop key fuerza a React a remontar el formulario y reiniciar estados al cambiar entre alta y edición.
          key={editingExpense?.id ?? 'new'}
          initialExpense={editingExpense}
          onNavigateToExpenses={() => {
            setEditingExpense(null);
            setCurrentScreen('expenses');
          }}
        />
      ) : currentScreen === 'detail' ? (
        <ExpenseDetailScreen
          expenseId={selectedExpenseId}
          onNavigateBack={() => setCurrentScreen('expenses')}
          onEditExpense={(expenseToEdit) => {
            setEditingExpense(expenseToEdit);
            setCurrentScreen('form');
          }}
        />
      ) : currentScreen === 'settings' ? (
        <SettingsScreen onNavigateBack={() => setCurrentScreen('expenses')} />
      ) : (
        <View style={styles.container}>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: theme.textTitle }]}>Listado de Gastos</Text>
            <TouchableOpacity
              style={styles.settingsButton}
              onPress={() => setCurrentScreen('settings')}
              accessibilityRole="button"
              accessibilityLabel="Ir a Ajustes"
            >
              <Ionicons name="settings-outline" size={24} color={theme.textTitle} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => {
              setEditingExpense(null);
              setCurrentScreen('form');
            }}
          >
            <Ionicons name="add-circle-outline" size={20} color="#ffffff" />
            <Text style={styles.addButtonText}>Cargar gasto</Text>
          </TouchableOpacity>

          {expenses.length === 0 ? (
            // Estado vacío cuando todavía no hay gastos cargados
            <View style={[styles.emptyContainer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="receipt-outline" size={48} color={theme.disabledText} />
              <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>Todavía no registraste gastos</Text>
              <Text style={[styles.emptySubtitle, { color: theme.textMuted }]}>Presioná &quot;Cargar gasto&quot; para registrar el primero.</Text>
            </View>
          ) : (
            // DECISIÓN: FlatList virtualiza las filas en memoria para mantener buen rendimiento aunque crezca la lista de gastos.
            <FlatList
              data={expenses}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderItem}
              contentContainerStyle={styles.listContainer}
              ListFooterComponent={(
                <View style={[styles.totalCard, { backgroundColor: theme.accentGreenSoft }]}>
                  <Text style={[styles.totalLabel, { color: theme.accentGreenText }]}>Total de gastos</Text>
                  <Text style={[styles.totalAmount, { color: theme.accentGreenText }]}>{formatAmount(totalAmount)}</Text>
                </View>
              )}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

// Componente raíz exportado: envuelve la app con los Providers de gastos y ajustes para que toda pantalla acceda al estado global.
export default function App() {
  return (
    <ExpensesProvider>
      <SettingsProvider>
        <ExpenseTrackerContent />
      </SettingsProvider>
    </ExpensesProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight : 0,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef3c7',
    borderBottomWidth: 1,
    borderBottomColor: '#f59e0b',
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 6,
  },
  offlineBannerText: {
    color: '#92400e',
    fontSize: 13,
    fontWeight: '700',
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333333',
  },
  settingsButton: {
    padding: 4,
  },
  addButton: {
    flexDirection: 'row',
    backgroundColor: '#2b8a3e',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  addButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  listContainer: {
    paddingBottom: 20,
    flexGrow: 1,
  },
  itemCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingVertical: 16,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  expenseDescription: {
    flex: 1,
    marginRight: 12,
  },
  description: {
    fontSize: 16,
    color: '#212529',
    fontWeight: '500',
  },
  receiptIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  receiptThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: '#e5e7eb',
  },
  receiptIndicatorText: {
    color: '#4b5563',
    fontSize: 12,
  },
  categoryLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  categoryText: {
    fontSize: 13,
    marginLeft: 5,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  pendingText: {
    fontSize: 12,
    color: '#d97706',
    fontWeight: '600',
    marginLeft: 4,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  amount: {
    fontSize: 16,
    color: '#2b8a3e',
    fontWeight: 'bold',
  },
  deleteButton: {
    marginLeft: 12,
    padding: 4,
  },
  totalCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#e8f5e9',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 4,
  },
  totalLabel: {
    color: '#1b5e20',
    fontSize: 16,
    fontWeight: '700',
  },
  totalAmount: {
    color: '#1b5e20',
    fontSize: 18,
    fontWeight: '700',
  },
  emptyContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingVertical: 40,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e0e0e0',
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#374151',
    marginTop: 12,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
  },
});
