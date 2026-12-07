// Pantalla de inicio de la PWA con bienvenida, resumen total, accesos rápidos y últimos 3 movimientos.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useExpenses } from '../context/ExpensesContext';
import NewExpenseModal from '../components/NewExpenseModal';
import ExpenseCard from '../components/ExpenseCard';

export default function HomeScreen() {
  const { expenses, addExpense } = useExpenses();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Calcula el monto total y cantidad de movimientos para el resumen
  const totalAmount = expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const totalMovements = expenses.length;

  return (
    <section className="welcome-screen">
      <section className="welcome-card">
        <header className="welcome-card-header">
          <h1 className="welcome-title">ExpenseTracker</h1>
          <p className="welcome-greeting">¡Te damos la bienvenida!</p>
        </header>

        <p className="welcome-description">
          Registrá y controlá tus gastos diarios de forma simple.
        </p>

        {/* Tarjeta resumen del total gastado */}
        <section className="welcome-summary">
          <p className="summary-title">Total registrado</p>
          <p className="summary-total">${totalAmount.toLocaleString('es-AR')}</p>
          <p className="summary-movements">
            {totalMovements === 0
              ? 'Todavía no registraste gastos'
              : `${totalMovements} ${totalMovements === 1 ? 'movimiento registrado' : 'movimientos registrados'}`}
          </p>
        </section>

        {/* Botones para abrir modal de carga rápida o ir al listado completo */}
        <section className="welcome-actions">
          <button
            type="button"
            className="btn-welcome-primary tap-feedback"
            onClick={() => setIsModalOpen(true)}
          >
            Registrar Nuevo Gasto
          </button>
          <Link to="/expenses" className="btn-welcome-secondary tap-feedback">
            Ver Listado Completo
          </Link>
        </section>

        {/* Muestra hasta los 3 gastos más recientes usando ExpenseCard */}
        <section className="welcome-recent" aria-labelledby="recent-expenses-title">
          <div className="welcome-recent-heading">
            <h2 id="recent-expenses-title">Gastos recientes</h2>
            <Link to="/expenses" className="tap-feedback">Ver todos</Link>
          </div>
          {expenses.length === 0 ? (
            <p style={{ color: '#6c757d', textAlign: 'center', padding: '1rem', fontStyle: 'italic' }}>
              Todavía no registraste gastos
            </p>
          ) : (
            expenses.slice(0, 3).map((expense) => (
              <ExpenseCard key={expense.id} expense={expense} />
            ))
          )}
        </section>
      </section>

      {/* Modal para cargar un gasto nuevo desde el inicio */}
      <NewExpenseModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={addExpense}
      />
    </section>
  );
}
