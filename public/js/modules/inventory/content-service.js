// Firestore access for content items and the Drive settings document.
import { db, collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where, serverTimestamp, toDate } from '../../firebase/firestore.js';
import { CONTENT_STATUS_LABELS, normalizeContentStatus } from '../../utils/constants.js';

const SETTINGS_DOC = doc(db, 'settings', 'drive');
export const CONTENT_LIMITS = Object.freeze({ descriptionMax: 1000 });

export class ContentValidationError extends Error {
  constructor(fieldErrors) {
    super('Invalid content data');
    this.fieldErrors = fieldErrors;
  }
}

// ---------- Settings ----------

export async function getDriveSettings() {
  const snapshot = await getDoc(SETTINGS_DOC);
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  return {
    rootFolderId: data.rootFolderId,
    rootFolderName: data.rootFolderName ?? '',
    lastSyncAt: toDate(data.lastSyncAt),
  };
}

// Stores which folder was synced and when (the folder is found by name on every sync).
export async function recordDriveSync(folder) {
  await setDoc(SETTINGS_DOC, {
    rootFolderId: folder.id,
    rootFolderName: folder.name,
    lastSyncAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// ---------- Content ----------

function toContentItem(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    name: data.name,
    code: data.code ?? '',
    fileName: data.fileName ?? '',
    projectId: data.projectId,
    type: data.type,
    songCode: data.songCode ?? '',
    songName: data.songName ?? '',
    songFolderId: data.songFolderId ?? '',
    driveUrl: data.driveUrl,
    description: data.description ?? '',
    status: normalizeContentStatus(data.status),
    inDrive: data.inDrive !== false,
  };
}

export async function listContent() {
  const snapshot = await getDocs(collection(db, 'content'));
  return snapshot.docs.map(toContentItem);
}

export async function listContentByProject(projectId) {
  const snapshot = await getDocs(query(collection(db, 'content'), where('projectId', '==', projectId)));
  return snapshot.docs.map(toContentItem).sort((a, b) => a.fileName.localeCompare(b.fileName, 'es'));
}

export function validateContentInput(input) {
  const values = {
    description: String(input.description ?? '').trim(),
    status: input.status,
  };
  const fieldErrors = {};
  if (values.description.length > CONTENT_LIMITS.descriptionMax) {
    fieldErrors.description = `Máximo ${CONTENT_LIMITS.descriptionMax} caracteres.`;
  }
  if (!(values.status in CONTENT_STATUS_LABELS)) fieldErrors.status = 'Selecciona un estado.';
  return { values, fieldErrors };
}

// Only description and status are editable: everything else comes from Drive.
export async function updateContent(contentId, input) {
  const { values, fieldErrors } = validateContentInput(input);
  if (Object.keys(fieldErrors).length > 0) throw new ContentValidationError(fieldErrors);
  await updateDoc(doc(db, 'content', contentId), { ...values, updatedAt: serverTimestamp() });
}
