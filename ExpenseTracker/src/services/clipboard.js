// Servicio del sensor Portapapeles: lectura/escritura segura y parseo de monto, título y categoría.
import { Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { CATEGORIES } from '../data/categories';

// Límites de seguridad y expresiones regulares para detectar montos, fechas y códigos largos
const MAX_SUGGESTED_TITLE_LENGTH = 60;
const MAX_REASONABLE_AMOUNT = 999999999;

const CURRENCY_PREFIX_REGEX = /(?:^|[\s(:=-])(?:ARS|AR\$|\$)\s*(\d[\d.,]*)/gi;
const CURRENCY_SUFFIX_REGEX = /(\d[\d.,]*)\s*(?:ARS|pesos)\b/gi;
const DATE_OR_TIME_REGEX = /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const LONG_DIGITS_REGEX = /\b\d{10,}\b/g;

// Construye un error tipado por código para que el hook muestre el mensaje correcto según la falla
function createClipboardError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * Normaliza una cadena numérica en formato argentino o internacional
 * (ej. "1.250,50", "1250,5", "3.200", "1,250.50") a número positivo.
 */
function normalizeNumericToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') {
    return null;
  }

  const cleaned = rawToken.trim().replace(/[.,]+$/, '');
  if (!/^\d[\d.,]*$/.test(cleaned)) {
    return null;
  }

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');
  let normalized = cleaned;

  if (hasDot && hasComma) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Formato argentino/europeo: 1.250,50
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato inglés: 1,250.50
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length > 2) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      const [intPart, decPart] = parts;
      if (decPart.length === 3 && intPart !== '0' && intPart.length <= 3) {
        // Separador de miles tipo 3,200
        normalized = `${intPart}${decPart}`;
      } else {
        // Decimal argentino tipo 1250,5 o 1250,50
        normalized = `${intPart}.${decPart}`;
      }
    }
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 2) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      const [intPart, decPart] = parts;
      if (decPart.length === 3 && intPart !== '0') {
        // Separador de miles argentino tipo 3.200 o 15.000
        normalized = `${intPart}${decPart}`;
      } else {
        // Decimal tipo 1250.5 o 1250.50
        normalized = `${intPart}.${decPart}`;
      }
    }
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_REASONABLE_AMOUNT) {
    return null;
  }

  return Math.round(value * 100) / 100;
}

// Busca el primer importe en el texto copiado (primero con moneda, sino número suelto válido)
function findAmountMatch(text) {
  if (!text || typeof text !== 'string') {
    return null;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }

  // 1. Priorizar montos acompañados de moneda ($, ARS, AR$, pesos)
  for (const regex of [CURRENCY_PREFIX_REGEX, CURRENCY_SUFFIX_REGEX]) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(trimmed)) !== null) {
      const amount = normalizeNumericToken(match[1]);
      if (amount !== null) {
        return {
          amount,
          matchedFragment: match[0],
        };
      }
    }
  }

  // 2. Fallback: primer número válido ignorando fechas, horas y códigos largos (CBU/teléfonos)
  const sanitized = trimmed
    .replace(DATE_OR_TIME_REGEX, ' ')
    .replace(LONG_DIGITS_REGEX, ' ');

  const numberMatches = sanitized.matchAll(/(?:^|[^\w.,])(\d[\d.,]*)(?![\w.,])/g);
  for (const match of numberMatches) {
    const amount = normalizeNumericToken(match[1]);
    if (amount !== null) {
      return {
        amount,
        matchedFragment: match[1],
      };
    }
  }

  return null;
}

// Normaliza texto (sin tildes ni mayúsculas) y limpia separadores para inferir título y categoría
function normalizeForCategoryMatch(value) {
  return String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function findCategoryForSegment(segment) {
  const normalizedSegment = normalizeForCategoryMatch(segment);
  if (!normalizedSegment) {
    return null;
  }

  return (
    CATEGORIES.find(
      (category) =>
        normalizeForCategoryMatch(category.label) === normalizedSegment ||
        normalizeForCategoryMatch(category.id) === normalizedSegment
    ) || null
  );
}

function cleanTextSegment(segment) {
  const cleaned = String(segment || '')
    .replace(/\s+/g, ' ')
    .replace(/\b(?:(?:de|del|por)\s+)+(?=a\b|en\b|para\b|hacia\b)/gi, '')
    .replace(/^(?:de|del|por|en|a)\s+/i, '')
    .replace(/\s+(?:de|del|por|en|a)$/i, '')
    .replace(/^[\s\-:|·,.;()]+|[\s\-:|·,.;()]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return /[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]{2,}/.test(cleaned) ? cleaned : '';
}

// Separa el texto restante en bloques para proponer un título limpio y detectar si coincide una categoría
function parseTextSegments(text) {
  if (!text || typeof text !== 'string') {
    return { suggestedTitle: '', suggestedCategory: null };
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return { suggestedTitle: '', suggestedCategory: null };
  }

  const amountMatch = findAmountMatch(trimmed);
  let candidate = trimmed;

  if (amountMatch?.matchedFragment) {
    candidate = candidate.replace(amountMatch.matchedFragment, ' ');
  }

  // Quitar fechas/horas aisladas que suelen venir en comprobantes
  candidate = candidate.replace(DATE_OR_TIME_REGEX, ' ');

  const cleanedSegments = candidate
    .split(/\s*(?:[·|]|\r?\n)+\s*/)
    .map(cleanTextSegment)
    .filter(Boolean);

  if (!cleanedSegments.length) {
    return { suggestedTitle: '', suggestedCategory: null };
  }

  let detectedCategory = null;
  const nonCategorySegments = [];

  for (const segment of cleanedSegments) {
    const matchedCategory = findCategoryForSegment(segment);
    if (!detectedCategory && matchedCategory) {
      detectedCategory = matchedCategory;
      continue;
    }
    nonCategorySegments.push(segment);
  }

  const titleSegments = nonCategorySegments.length > 0 ? nonCategorySegments : cleanedSegments;
  const joinedTitle = titleSegments.join(' · ').trim();
  const suggestedTitle =
    joinedTitle.length > MAX_SUGGESTED_TITLE_LENGTH
      ? joinedTitle.slice(0, MAX_SUGGESTED_TITLE_LENGTH).trim()
      : joinedTitle;

  return {
    suggestedTitle,
    suggestedCategory: detectedCategory,
  };
}

/**
 * Extrae el primer monto válido desde un texto copiado.
 * Soporta formatos argentinos ("$1.250,50", "1250,5", "ARS 3.200", "$ 3200")
 * y devuelve `null` si no encuentra un monto positivo reconocible.
 */
export function parseAmountFromText(text) {
  const result = findAmountMatch(text);
  return result ? result.amount : null;
}

/**
 * Detecta si algún segmento del texto copiado coincide con una categoría conocida.
 */
export function detectCategoryFromText(text) {
  return parseTextSegments(text).suggestedCategory;
}

/**
 * Propone un nombre/descripción breve a partir del texto copiado,
 * removiendo el monto detectado, conectores sueltos y la categoría si vino separada.
 */
export function suggestTitleFromText(text) {
  return parseTextSegments(text).suggestedTitle;
}

/**
 * Verifica si la API del portapapeles está disponible sin leer su contenido ni disparar diálogos.
 */
export async function isClipboardAvailable() {
  try {
    if (!Clipboard || typeof Clipboard.getStringAsync !== 'function') {
      return false;
    }

    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return false;
      }
      if (window.isSecureContext === false || !navigator.clipboard) {
        return false;
      }
      if (typeof navigator.permissions?.query === 'function') {
        try {
          const status = await navigator.permissions.query({ name: 'clipboard-read' });
          if (status?.state === 'denied') {
            return false;
          }
        } catch {
          // Algunos navegadores (Safari/Firefox) no soportan consultar 'clipboard-read'
        }
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Lee texto plano del portapapeles bajo demanda.
 * No loguea el contenido por privacidad.
 */
export async function readClipboardText() {
  const available = await isClipboardAvailable();
  if (!available) {
    throw createClipboardError(
      'CLIPBOARD_UNAVAILABLE',
      'El portapapeles no está disponible o el permiso fue denegado en este entorno.'
    );
  }

  try {
    const text = await Clipboard.getStringAsync();
    return typeof text === 'string' ? text : '';
  } catch (error) {
    const errorCode = error?.code;
    const errorName = error?.name;

    if (errorCode === 'ERR_NO_PERMISSION' || errorName === 'NotAllowedError') {
      throw createClipboardError(
        'CLIPBOARD_PERMISSION_DENIED',
        'No se otorgó permiso para leer el portapapeles.'
      );
    }

    if (errorCode === 'ERR_CLIPBOARD_UNAVAILABLE' || errorName === 'UnavailabilityError') {
      throw createClipboardError(
        'CLIPBOARD_UNAVAILABLE',
        'El portapapeles no está disponible en este dispositivo o navegador.'
      );
    }

    throw createClipboardError(
      'CLIPBOARD_READ_FAILED',
      'No se pudo leer el contenido del portapapeles.'
    );
  }
}

/**
 * Copia texto al portapapeles. Devuelve `true` si se copió correctamente o `false` si falló.
 */
export async function writeClipboardText(text) {
  if (typeof text !== 'string' || !text.length) {
    return false;
  }

  try {
    if (!Clipboard || typeof Clipboard.setStringAsync !== 'function') {
      return false;
    }
    const result = await Clipboard.setStringAsync(text);
    return result !== false;
  } catch {
    return false;
  }
}
