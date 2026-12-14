// Firestore access for the planner: publications, plus read access to content and projects.
// A publication holds one or more pieces (`contentIds`, in carousel order).
// Changing a publication's status also updates the status of its pieces in the same batch.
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
  deleteField,
  toDate,
} from '../../firebase/firestore.js';
import { normalizeContentStatus, publicationContentIds, PUBLICATION_STATUS } from '../../utils/constants.js';
import { validatePublication, validateContentSelection, nextContentStatus } from './publication-model.js';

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
    contentIds: publicationContentIds(data),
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
      songCode: data.songCode ?? '',
      songName: data.songName ?? '',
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

// Older publications stored a single `contentId`. Rewrites them as `contentIds: [id]` so that
// queries by piece (array-contains) find them. Runs once per page load, when the planner or Hoy opens.
let legacyMigrationDone = false;

export async function migrateLegacyPublications() {
  if (legacyMigrationDone) return 0;
  const snapshot = await getDocs(query(collection(db, PUBLICATIONS), where('contentId', '!=', null)));
  if (snapshot.empty) {
    legacyMigrationDone = true;
    return 0;
  }
  const batch = writeBatch(db);
  snapshot.docs.forEach((legacy) =>
    batch.update(legacy.ref, { contentIds: [legacy.data().contentId], contentId: deleteField(), updatedAt: serverTimestamp() }),
  );
  await batch.commit();
  legacyMigrationDone = true;
  return snapshot.size;
}

export async function listPublished() {
  const snapshot = await getDocs(query(collection(db, PUBLICATIONS), where('status', '==', PUBLICATION_STATUS.PUBLISHED)));
  return snapshot.docs.map(toPublication);
}

export async function listDrafts() {
  const snapshot = await getDocs(query(collection(db, PUBLICATIONS), where('status', '==', PUBLICATION_STATUS.DRAFT)));
  return snapshot.docs.map(toPublication);
}

// ---------- Writes ----------

/**
 * Creates one publication per target network, all with the same pieces.
 * shared: { contentItems (carousel order), scheduledAt, caption, hashtagsText }
 * targets: [{ platform, format }]
 */
export async function createPublications(shared, targets) {
  const { contentItems, ...fields } = shared;
  const selectionError = validateContentSelection(contentItems);
  if (selectionError) throw new PublicationValidationError({ content: selectionError });
  if (targets.length === 0) throw new PublicationValidationError({ targets: 'Elige al menos una red.' });

  const status = fields.scheduledAt ? PUBLICATION_STATUS.SCHEDULED : PUBLICATION_STATUS.DRAFT;
  const documents = targets.map((target) => {
    const { values, fieldErrors } = validatePublication({ ...fields, ...target, fileCount: contentItems.length, status, publishedAt: null });
    if (Object.keys(fieldErrors).length > 0) throw new PublicationValidationError(fieldErrors);
    return values;
  });

  const batch = writeBatch(db);
  documents.forEach((values) => {
    batch.set(doc(collection(db, PUBLICATIONS)), {
      ...values,
      contentIds: contentItems.map((item) => item.id),
      projectId: contentItems[0].projectId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return documents.length;
}

// New status of one piece, given the new status of the publication being saved
// (newStatus = null when the publication is being deleted).
async function contentStatusChangeFor(contentId, publication, newStatus) {
  const [contentSnapshot, siblingsSnapshot] = await Promise.all([
    getDoc(doc(db, 'content', contentId)),
    getDocs(query(collection(db, PUBLICATIONS), where('contentIds', 'array-contains', contentId))),
  ]);
  if (!contentSnapshot.exists()) return null;
  const statuses = siblingsSnapshot.docs
    .map((sibling) => (sibling.id === publication.id ? newStatus : sibling.data().status))
    .filter(Boolean);
  if (newStatus && !siblingsSnapshot.docs.some((sibling) => sibling.id === publication.id)) statuses.push(newStatus);
  const status = nextContentStatus(normalizeContentStatus(contentSnapshot.data().status), statuses);
  return status ? { ref: contentSnapshot.ref, status } : null;
}

/**
 * Updates one publication. If its status changes, the status of each of its pieces is recalculated
 * in the same batch. Returns { contentStatusChange }: the new piece status when at least one piece changed.
 */
export async function updatePublication(publication, input) {
  const { values, fieldErrors } = validatePublication({ ...input, platform: publication.platform, fileCount: publication.contentIds.length });
  if (Object.keys(fieldErrors).length > 0) throw new PublicationValidationError(fieldErrors);

  const batch = writeBatch(db);
  batch.update(doc(db, PUBLICATIONS, publication.id), {
    ...values,
    contentIds: publication.contentIds,
    contentId: deleteField(),
    updatedAt: serverTimestamp(),
  });

  let contentStatusChange = null;
  if (values.status !== publication.status) {
    const changes = await Promise.all(publication.contentIds.map((contentId) => contentStatusChangeFor(contentId, publication, values.status)));
    for (const change of changes.filter(Boolean)) {
      batch.update(change.ref, { status: change.status, updatedAt: serverTimestamp() });
      contentStatusChange = change.status;
    }
  }

  await batch.commit();
  return { contentStatusChange };
}

/**
 * Deletes one publication for good. Its pieces' status is recalculated in the same batch:
 * deleting the only published publication of a piece moves it back to "Por publicar".
 */
export async function deletePublication(publication) {
  const batch = writeBatch(db);
  batch.delete(doc(db, PUBLICATIONS, publication.id));

  let contentStatusChange = null;
  const changes = await Promise.all(publication.contentIds.map((contentId) => contentStatusChangeFor(contentId, publication, null)));
  for (const change of changes.filter(Boolean)) {
    batch.update(change.ref, { status: change.status, updatedAt: serverTimestamp() });
    contentStatusChange = change.status;
  }

  await batch.commit();
  return { contentStatusChange };
}
