// Tarjeta de gasto en lista: muestra estado de sincronización, miniatura w_200 de Cloudinary y enlace al detalle.
import { Link } from 'react-router-dom';
import CategoryBadge from './CategoryBadge';
import { getReceiptThumbnail } from '../services/cloudinary';

function formatAmount(amount) {
  return `$${Number(amount).toLocaleString('es-AR')}`;
}

export default function ExpenseCard({ expense, onDelete, onEdit }) {
  if (!expense) return null;

  const itemTitle = expense.title || expense.description || 'Sin título';

  return (
    <div
      className="expense-card tap-feedback"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '1rem',
        backgroundColor: '#ffffff',
        borderRadius: '8px',
        border: '1px solid #e0e0e0',
        marginBottom: '0.75rem',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      {/* Área clickeable izquierda: título, miniatura Cloudinary, categoría y aviso si está pendiente offline */}
      <Link
        to={`/expenses/${expense.id}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.25rem',
          alignItems: 'flex-start',
          textDecoration: 'none',
          color: 'inherit',
          flex: 1,
        }}
      >
        <span
          style={{
            color: '#212529',
            fontWeight: '600',
            fontSize: '1rem',
          }}
        >
          {itemTitle}
        </span>
        {/* Miniatura optimizada w_200 si el gasto tiene comprobante subido desde el celular */}
        {expense.receiptUrl && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginTop: '0.2rem',
            }}
          >
            <img
              src={getReceiptThumbnail(expense.receiptUrl, 200)}
              alt={`Miniatura del comprobante de ${itemTitle}`}
              style={{
                width: '44px',
                height: '44px',
                objectFit: 'cover',
                borderRadius: '6px',
                backgroundColor: '#e5e7eb',
              }}
            />
            <span style={{ fontSize: '0.78rem', color: '#4b5563' }}>
              Comprobante adjunto
            </span>
          </div>
        )}
        <CategoryBadge category={expense.category} />
        {expense.hasPendingWrites && (
          <span
            style={{
              fontSize: '0.75rem',
              color: '#b45309',
              backgroundColor: '#fef3c7',
              border: '1px solid #f59e0b',
              borderRadius: '10px',
              padding: '2px 8px',
              fontWeight: '600',
              marginTop: '2px',
            }}
          >
            ⏳ Pendiente de sincronizar
          </span>
        )}
      </Link>
      {/* Zona derecha: importe y botones opcionales de editar y eliminar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <span
          style={{
            color: '#2b8a3e',
            fontWeight: '700',
            fontSize: '1.05rem',
            whiteSpace: 'nowrap',
          }}
        >
          {formatAmount(expense.amount)}
        </span>
        {onEdit && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onEdit(expense);
            }}
            aria-label={`Editar ${itemTitle}`}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#2b8a3e',
              fontSize: '1rem',
              padding: '4px',
            }}
          >
            ✏️
          </button>
        )}
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (window.confirm(`¿Estás seguro de que querés eliminar "${itemTitle}"?`)) {
                onDelete(expense.id);
              }
            }}
            aria-label={`Eliminar ${itemTitle}`}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#dc3545',
              fontSize: '1rem',
              padding: '4px',
            }}
          >
            🗑️
          </button>
        )}
      </div>
    </div>
  );
}
