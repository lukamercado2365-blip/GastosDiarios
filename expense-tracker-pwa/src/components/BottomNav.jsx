// Barra de navegación inferior con enlaces a Inicio, Gastos y Ajustes.
import TabLink from './TabLink';

// Pestañas fijas visibles en la barra de navegación
const tabs = [
  { to: '/', label: 'Inicio', end: true },
  { to: '/expenses', label: 'Gastos', end: false },
  { to: '/settings', label: 'Ajustes', end: false },
];

export default function BottomNav() {
  return (
    <nav className="bottom-nav">
      {tabs.map((tab) => (
        <TabLink key={tab.to} to={tab.to} label={tab.label} end={tab.end} />
      ))}
    </nav>
  );
}
