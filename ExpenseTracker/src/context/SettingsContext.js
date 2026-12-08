/*
 * Archivo: src/context/SettingsContext.js
 * Responsabilidad: administra las preferencias locales del dispositivo (notificaciones y modo oscuro) y las persiste en AsyncStorage.
 * Se conecta con: storageKeys.js, theme.js, App.js, SettingsScreen.js y useDailyReminder.js.
 */
import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STORAGE_KEYS } from '../constants/storageKeys';
import { getTheme } from '../constants/theme';

const SettingsContext = createContext(null);

// Valores iniciales por defecto cuando es el primer inicio y todavía no hay datos guardados.
const DEFAULT_SETTINGS = {
  notifications: false,
  darkMode: false,
};

// Proveedor global que hidrata las preferencias desde AsyncStorage al arrancar y guarda cada cambio posterior.
export function SettingsProvider({ children }) {
  // Preferencias activas en memoria; comienzan con DEFAULT_SETTINGS hasta hidratar desde disco.
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  // DECISIÓN: La bandera isLoaded indica si AsyncStorage ya terminó de leerse; sin ella, el efecto de guardado pisaría los datos reales con DEFAULT_SETTINGS al montar.
  const [isLoaded, setIsLoaded] = useState(false);
  // Bandera de seguridad: si falló la lectura o el JSON vino corrupto, bloquea el guardado para no destruir datos previos.
  const [hydrationFailed, setHydrationFailed] = useState(false);

  // Efecto de carga inicial ([]): se ejecuta una sola vez al montar para leer la clave '@expensetracker/settings'.
  useEffect(() => {
    let isMounted = true;

    const loadSettings = async () => {
      try {
        const savedSettings = await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS);

        // Evita actualizar estado si el componente se desmontó antes de terminar la lectura asíncrona.
        if (!isMounted) {
          return;
        }

        if (savedSettings !== null) {
          const parsedSettings = JSON.parse(savedSettings);
          if (parsedSettings && typeof parsedSettings === 'object' && !Array.isArray(parsedSettings)) {
            // Valida tipo campo por campo para tolerar objetos parciales o versiones viejas guardadas.
            setSettings({
              notifications:
                typeof parsedSettings.notifications === 'boolean'
                  ? parsedSettings.notifications
                  : DEFAULT_SETTINGS.notifications,
              darkMode:
                typeof parsedSettings.darkMode === 'boolean'
                  ? parsedSettings.darkMode
                  : DEFAULT_SETTINGS.darkMode,
            });
          } else {
            console.error('Los ajustes guardados en AsyncStorage no tienen formato de objeto.');
            setHydrationFailed(true);
          }
        }
      } catch (error) {
        console.error('Error al cargar los ajustes desde AsyncStorage:', error);
        if (isMounted) {
          setHydrationFailed(true);
        }
      } finally {
        if (isMounted) {
          setIsLoaded(true);
        }
      }
    };

    loadSettings();

    return () => {
      isMounted = false;
    };
  }, []);

  // Efecto de guardado ([settings, isLoaded, hydrationFailed]): persiste en AsyncStorage cada cambio solo después de hidratar sin errores.
  // DECISIÓN: Guardamos preferencias en AsyncStorage (local) y no en Firestore porque tema y alarmas son propios de cada teléfono y deben cargar sin red.
  useEffect(() => {
    if (!isLoaded || hydrationFailed) {
      return;
    }

    const saveSettings = async () => {
      try {
        await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
      } catch (error) {
        console.error('Error al guardar los ajustes en AsyncStorage:', error);
      }
    };

    saveSettings();
  }, [settings, isLoaded, hydrationFailed]);

  // Actualiza el flag de notificaciones conservando el resto del objeto de preferencias.
  const setNotifications = (value) => {
    setSettings((prev) => ({ ...prev, notifications: Boolean(value) }));
  };

  // Activa o desactiva el modo oscuro global.
  const setDarkMode = (value) => {
    setSettings((prev) => ({ ...prev, darkMode: Boolean(value) }));
  };

  const theme = getTheme(settings.darkMode);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        theme,
        isLoaded,
        setNotifications,
        setDarkMode,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

// Hook de acceso al contexto: valida que se use dentro de SettingsProvider y devuelve { settings, theme, isLoaded, setNotifications, setDarkMode }.
export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings debe ser utilizado dentro de un SettingsProvider');
  }
  return context;
}

export default SettingsContext;
