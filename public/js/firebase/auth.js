import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { firebaseApp } from './firebase-config.js';
import { db, doc, getDoc } from './firestore.js';

const auth = getAuth(firebaseApp);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const SIGN_IN_ERROR_MESSAGES = {
  'auth/popup-closed-by-user': null, // user closed the popup: not an error worth showing
  'auth/cancelled-popup-request': null,
  'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase. Usa http://localhost, no 127.0.0.1.',
  'auth/network-request-failed': 'Sin conexión. Revisa tu internet e intenta de nuevo.',
};

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

// Returns null on success or when the user cancels; otherwise a message to display.
export async function signInWithGoogle() {
  try {
    await signInWithPopup(auth, googleProvider);
    return null;
  } catch (error) {
    console.error('Google sign-in failed:', error);
    if (error.code in SIGN_IN_ERROR_MESSAGES) return SIGN_IN_ERROR_MESSAGES[error.code];
    return 'No se pudo iniciar sesión. Intenta de nuevo.';
  }
}

export function signOut() {
  clearDriveAccessToken();
  clearCalendarAccessToken();
  return firebaseSignOut(auth);
}

// ---------- Google API access tokens (Drive, Calendar) ----------
// Each permission is requested only when needed (Drive when syncing, Calendar when inviting), not at login.
// Google access tokens last ~1 hour; we cache them for this browser tab only.

const TOKEN_LIFETIME_MS = 50 * 60 * 1000;

const GOOGLE_APIS = Object.freeze({
  drive: { scope: 'https://www.googleapis.com/auth/drive.metadata.readonly', storageKey: 'soulInPill.driveAccessToken', label: 'Drive' },
  calendar: { scope: 'https://www.googleapis.com/auth/calendar.events', storageKey: 'soulInPill.calendarAccessToken', label: 'Google Calendar' },
});

const API_AUTH_ERROR_MESSAGES = {
  'auth/popup-closed-by-user': (label) => `Cerraste la ventana de Google antes de dar el permiso de ${label}.`,
  'auth/cancelled-popup-request': (label) => `Cerraste la ventana de Google antes de dar el permiso de ${label}.`,
  'auth/popup-blocked': () => 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
  'auth/user-mismatch': () => 'Elegiste otra cuenta. Usa la misma cuenta con la que iniciaste sesión.',
  'auth/network-request-failed': () => 'Sin conexión. Revisa tu internet e intenta de nuevo.',
};

function getCachedToken(api) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(api.storageKey));
    return stored && stored.expiresAt > Date.now() ? stored.token : null;
  } catch {
    return null;
  }
}

// Call it directly from a click handler, before any await: when there is no valid token it opens
// a Google popup, and browsers block popups that are not triggered by a user action.
async function requestAccessToken(api) {
  const cachedToken = getCachedToken(api);
  if (cachedToken) return cachedToken;

  const provider = new GoogleAuthProvider();
  provider.addScope(api.scope);
  provider.setCustomParameters({ login_hint: auth.currentUser?.email ?? '' });

  const result = await reauthenticateWithPopup(auth.currentUser, provider);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error(`Google did not return a ${api.label} access token`);

  sessionStorage.setItem(api.storageKey, JSON.stringify({ token, expiresAt: Date.now() + TOKEN_LIFETIME_MS }));
  return token;
}

function describeAuthError(api, error) {
  return API_AUTH_ERROR_MESSAGES[error?.code]?.(api.label) ?? `No se pudo obtener el permiso de ${api.label}. Intenta de nuevo.`;
}

export const requestDriveAccessToken = () => requestAccessToken(GOOGLE_APIS.drive);
export const clearDriveAccessToken = () => sessionStorage.removeItem(GOOGLE_APIS.drive.storageKey);
export const describeDriveAuthError = (error) => describeAuthError(GOOGLE_APIS.drive, error);

export const requestCalendarAccessToken = () => requestAccessToken(GOOGLE_APIS.calendar);
export const clearCalendarAccessToken = () => sessionStorage.removeItem(GOOGLE_APIS.calendar.storageKey);
export const describeCalendarAuthError = (error) => describeAuthError(GOOGLE_APIS.calendar, error);

export function currentUserEmail() {
  return auth.currentUser?.email?.toLowerCase() ?? '';
}

// A user is allowed when allowedUsers/{email} exists. Security rules enforce the same check
// server-side; this only decides which screen to show.
export async function isUserAllowed(user) {
  if (!user?.email) return false;
  try {
    const snapshot = await getDoc(doc(db, 'allowedUsers', user.email.toLowerCase()));
    return snapshot.exists();
  } catch (error) {
    if (error.code === 'permission-denied') return false;
    throw error;
  }
}
