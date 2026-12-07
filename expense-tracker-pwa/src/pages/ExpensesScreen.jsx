// Listado completo de gastos en la PWA: permite crear, editar, borrar y ver total acumulado.
import { useState } from 'react';
import { useExpenses } from '../context/ExpensesContext';
import ExpenseCard from '../components/ExpenseCard';
import NewExpenseModal from '../components/NewExpenseModal';

export default function ExpensesScreen() {
  const { expenses, addExpense, updateExpense, removeExpense } = useExpenses();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);

  const totalAmount = expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  // Handlers para abrir el modal en modo alta o edición y delegar el guardado al Context
  const handleOpenCreate = () => {
    setEditingExpense(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (expense) => {
    setEditingExpense(expense);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingExpense(null);
  };

  const handleSaveModal = (data) => {
    if (editingExpense) {
      return updateExpense(editingExpense.id, data);
    }
    return addExpense(data);
  };

  return (
    <div>
      {/* Encabezado del listado + botón de alta */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#333' }}>Listado de Gastos</h2>
        <button
          onClick={handleOpenCreate}
          className="btn-primary tap-feedback"
          style={{ padding: '0.5rem 0.85rem', fontSize: '0.9rem' }}
        >
          + Cargar gasto
        </button>
      </div>

      {/* Estado vacío o lista de tarjetas ExpenseCard */}
      {expenses.length === 0 ? (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            padding: '2.5rem 1rem',
            textAlign: 'center',
            border: '1px solid #e0e0e0',
            marginTop: '1rem',
          }}
        >
          <p style={{ color: '#495057', fontSize: '1.1rem', fontWeight: '600', margin: '0 0 0.5rem 0' }}>
            Todavía no registraste gastos
          </p>
          <p style={{ color: '#6c757d', fontSize: '0.9rem', margin: 0 }}>
            Tocá en &quot;+ Cargar gasto&quot; para registrar el primero.
          </p>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {expenses.map((expense) => (
            <li key={expense.id}>
              <ExpenseCard
                expense={expense}
                onEdit={handleOpenEdit}
                onDelete={removeExpense}
              />
            </li>
          ))}
        </ul>
      )}

      {/* Tarjeta inferior con suma total y modal compartido de alta/edición */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#e8f5e9',
          padding: '1rem',
          borderRadius: '8px',
          marginTop: '1rem',
          color: '#1b5e20',
          fontWeight: '700',
        }}
      >
        <span>Total de gastos</span>
        <span style={{ fontSize: '1.15rem' }}>${totalAmount.toLocaleString('es-AR')}</span>
      </div>

      <NewExpenseModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onSave={handleSaveModal}
        initialExpense={editingExpense}
      />
    </div>
  );
}
