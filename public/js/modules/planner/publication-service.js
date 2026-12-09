// Firestore access for the planner: publications, plus read access to content and projects.
// Changing a publication's status also updates its content's status in the same batch.
import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  serverTimestamp,
  toDate,
} from '../../firebase/firestore.js';
import { normalizeContentStatus, PUBLICATION_STATUS } from '../../utils/constants.js';
import { validatePublication, nextContentStatus, isSchedulable } from './publication-model.js';

const PUBLICATIONS = 'publications';

export class PublicationValidationError extends Error {
  constructor(fieldErrors) {
    super('Invalid publication data');
    this.fieldErrors = fieldErrors;
  }
}

// ---------- Mapping ----------

function toPublication(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    contentId: data.contentId,
    projectId: data.projectId,
    platform: data.platform,
    format: data.format,
    status: data.status,
    scheduledAt: toDate(data.scheduledAt),
    publishedAt: toDate(data.publishedAt),
    caption: data.caption ?? '',
    hashtags: data.hashtags ?? [],
    publicationUrl: data.publicationUrl ?? null,
  };
}

// ---------- Reads ----------

// Content and project names for labels and the "schedule" picker.
export async function loadLibrary() {
  const [projectSnapshot, contentSnapshot] = await Promise.all([
    getDocs(collection(db, 'projects')),
    getDocs(collection(db, 'content')),
  ]);
  const projects = projectSnapshot.docs
    .map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const content = contentSnapshot.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      name: data.name,
      fileName: data.fileName ?? '',
      driveUrl: data.driveUrl ?? '',
      projectId: data.projectId,
      type: data.type,
      status: normalizeContentStatus(data.status),
      inDrive: data.inDrive !== false,
    };
  });
  return { projects, content };
}

// Publications whose calendar slot falls in [start, end).
export async function listPublicationsBetween(start, end) {
  const snapshot = await getDocs(
    query(collection(db, PUBLICATIONS), where('scheduledAt', '>=', start), where('scheduledAt', '<', end)),
  );
  return snapshot.docs.map(toPublication).sort((a, b) => a.scheduledAt - b.scheduledAt);
}

// All publications still waiting to be published (used to find overdue ones).
export async function listScheduled() {
  const snapshot = await getDocs(query(collection(db, PUBLICATIONS), where('status', '==', PUBLICATION_STATUS.SCHEDULED)));
  return snapshot.docs.map(toPublication);
}

export async function listDrafts() {
  const snapshot = await getDocs(query(collection(db, PUBLICATIONS), where('status', '==', PUBLICATION_STATUS.DRAFT)));
  return snapshot.docs.map(toPublication);
}

// ---------- Writes ----------

/**
 * Creates one publication per target network.
 * shared: { contentItem, scheduledAt, caption, hashtagsText }
 * targets: [{ platform, format }]
 */
export async function createPublications(shared, targets) {
  if (!isSchedulable(shared.contentItem)) {
    throw new PublicationValidationError({ content: 'Esta pieza no se puede programar (descartada o ya no está en Drive).' });
  }
  if (targets.length === 0) throw new PublicationValidationError({ targets: 'Elige al menos una red.' });

  const status = shared.scheduledAt ? PUBLICATION_STATUS.SCHEDULED : PUBLICATION_STATUS.DRAFT;
  const documents = targets.map((target) => {
    const { values, fieldErrors } = validatePublication({ ...shared, ...target, status, publishedAt: null });
    if (Object.keys(fieldErrors).length > 0) throw new PublicationValidationError(fieldErrors);
    return values;
  });

  const batch = writeBatch(db);
  documents.forEach((values) => {
    batch.set(doc(collection(db, PUBLICATIONS)), {
      ...values,
      contentId: shared.contentItem.id,
      projectId: shared.contentItem.projectId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return documents.length;
}

// Updates one publication. If its status changes, the content status is recalculated in the same batch.
export async function updatePublication(publication, input) {
  const { values, fieldErrors } = validatePublication({ ...input, platform: publication.platform });
  if (Object.keys(fieldErrors).length > 0) throw new PublicationValidationError(fieldErrors);

  const batch = writeBatch(db);
  batch.update(doc(db, PUBLICATIONS, publication.id), { ...values, updatedAt: serverTimestamp() });

  let contentStatusChange = null;
  if (values.status !== publication.status) {
    const [contentSnapshot, siblingsSnapshot] = await Promise.all([
      getDoc(doc(db, 'content', publication.contentId)),
      getDocs(query(collection(db, PUBLICATIONS), where('contentId', '==', publication.contentId))),
    ]);
    if (contentSnapshot.exists()) {
      const statuses = siblingsSnapshot.docs.map((sibling) =>
        sibling.id === publication.id ? values.status : sibling.data().status,
      );
      contentStatusChange = nextContentStatus(normalizeContentStatus(contentSnapshot.data().status), statuses);
      if (contentStatusChange) {
        batch.update(contentSnapshot.ref, { status: contentStatusChange, updatedAt: serverTimestamp() });
      }
    }
  }

  await batch.commit();
  return { contentStatusChange };
}
