/*
 * Archivo: index.js
 * Responsabilidad: punto de entrada de Expo/React Native que registra el componente raíz.
 * Se conecta con: App.js (componente principal de la aplicación).
 */
import { registerRootComponent } from 'expo';

import App from './App';

// DECISIÓN: registerRootComponent registra 'main' y configura el entorno tanto para Expo Go como para builds nativos.
registerRootComponent(App);
