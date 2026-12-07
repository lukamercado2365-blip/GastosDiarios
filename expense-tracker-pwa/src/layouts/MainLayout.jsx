// Layout principal con indicador online/offline, banner de instalación PWA y barra inferior.
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';
import InstallBanner from '../components/InstallBanner';
import BottomNav from '../components/BottomNav';

export default function MainLayout() {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Escucha eventos online/offline del navegador para mostrar el aviso de sin conexión
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <div className="app-container">
      {/* Encabezado superior fijo */}
      <header className="app-header">
        <h1 className="app-header-title">ExpenseTracker</h1>
      </header>

      {/* Banner amarillo visible automáticamente cuando el navegador pierde internet */}
      {!isOnline && (
        <div className="offline-banner" role="status">
          ⚠️ Sin conexión
        </div>
      )}

      {/* Área central: banner instalador PWA + pantalla activa (Outlet) */}
      <main className="app-main">
        <InstallBanner
          isInstallable={isInstallable}
          isInstalled={isInstalled}
          isIOS={isIOS}
          onInstall={promptInstall}
        />
        <Outlet />
      </main>

      {/* Barra de navegación inferior */}
      <BottomNav />
    </div>
  );
}
