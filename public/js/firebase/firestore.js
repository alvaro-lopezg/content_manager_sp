// Single entry point to Firestore. Service files import from here, never from the CDN,
// so the SDK version is defined in one place.
import { getFirestore } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseApp } from './firebase-config.js';

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
  query,
  where,
  orderBy,
  serverTimestamp,
  deleteField,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

export const db = getFirestore(firebaseApp);

// Converts a Firestore Timestamp (or null) into a JS Date (or null).
export function toDate(value) {
  return value && typeof value.toDate === 'function' ? value.toDate() : null;
}

const ERROR_MESSAGES = {
  'permission-denied': 'No tienes permiso para esta acción.',
  unavailable: 'Sin conexión con la base de datos. Revisa tu internet e intenta de nuevo.',
  'not-found': 'El registro no existe.',
  'deadline-exceeded': 'La base de datos tardó demasiado en responder. Intenta de nuevo.',
};

export function describeFirestoreError(error) {
  return ERROR_MESSAGES[error?.code] ?? 'Ocurrió un error inesperado. Revisa la consola para más detalles.';
}
