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
  return firebaseSignOut(auth);
}

// ---------- Google Drive access (read-only metadata) ----------
// The Drive permission is requested only when syncing, not at login.
// Google access tokens last ~1 hour; we cache it for this browser tab only.

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.metadata.readonly';
const DRIVE_TOKEN_STORAGE_KEY = 'soulInPill.driveAccessToken';
const DRIVE_TOKEN_LIFETIME_MS = 50 * 60 * 1000;

const DRIVE_AUTH_ERROR_MESSAGES = {
  'auth/popup-closed-by-user': 'Cerraste la ventana de Google antes de dar el permiso de Drive.',
  'auth/cancelled-popup-request': 'Cerraste la ventana de Google antes de dar el permiso de Drive.',
  'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
  'auth/user-mismatch': 'Elegiste otra cuenta. Usa la misma cuenta con la que iniciaste sesión.',
  'auth/network-request-failed': 'Sin conexión. Revisa tu internet e intenta de nuevo.',
};

function getCachedDriveAccessToken() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(DRIVE_TOKEN_STORAGE_KEY));
    return stored && stored.expiresAt > Date.now() ? stored.token : null;
  } catch {
    return null;
  }
}

export function clearDriveAccessToken() {
  sessionStorage.removeItem(DRIVE_TOKEN_STORAGE_KEY);
}

// Call it directly from a click handler: when there is no valid token it opens a Google popup,
// and browsers block popups that are not triggered by a user action.
export async function requestDriveAccessToken() {
  const cachedToken = getCachedDriveAccessToken();
  if (cachedToken) return cachedToken;

  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  provider.setCustomParameters({ login_hint: auth.currentUser?.email ?? '' });

  const result = await reauthenticateWithPopup(auth.currentUser, provider);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error('Google did not return a Drive access token');

  sessionStorage.setItem(
    DRIVE_TOKEN_STORAGE_KEY,
    JSON.stringify({ token, expiresAt: Date.now() + DRIVE_TOKEN_LIFETIME_MS }),
  );
  return token;
}

export function describeDriveAuthError(error) {
  return DRIVE_AUTH_ERROR_MESSAGES[error?.code] ?? 'No se pudo obtener el permiso de Drive. Intenta de nuevo.';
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
