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
  updateDoc,
  toDate,
} from '../../firebase/firestore.js';
import { currentUserEmail } from '../../firebase/auth.js';
import { createEvent, updateEvent, deleteEvent, isEventGone } from '../../calendar/calendar-api.js';
import { normalizeContentStatus, publicationContentIds, PUBLICATION_STATUS } from '../../utils/constants.js';
import { validatePublication, validateContentSelection, nextContentStatus, calendarAction, buildCalendarEvent } from './publication-model.js';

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
    notifyEmails: data.notifyEmails ?? [],
    calendarEventId: data.calendarEventId ?? null,
    calendarOwner: data.calendarOwner ?? null,
  };
}

// ---------- Reads ----------

// Content and project names for labels and the "schedule" picker, plus the band members to invite.
export async function loadLibrary() {
  const [projectSnapshot, contentSnapshot, memberSnapshot] = await Promise.all([
    getDocs(collection(db, 'projects')),
    getDocs(collection(db, 'content')),
    getDocs(collection(db, 'allowedUsers')),
  ]);
  const members = memberSnapshot.docs
    .map((snapshot) => ({ email: snapshot.id.toLowerCase(), name: snapshot.data().name || snapshot.id }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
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
  return { projects, content, members };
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
 * shared: { contentItems (carousel order), scheduledAt, caption, hashtagsText, notifyEmails }
 * targets: [{ platform, format }]
 * Returns the created publications (same shape as the ones read from Firestore).
 */
export async function createPublications(shared, targets) {
  const { contentItems, notifyEmails = [], ...fields } = shared;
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
  const created = documents.map((values) => {
    const reference = doc(collection(db, PUBLICATIONS));
    const publication = {
      ...values,
      contentIds: contentItems.map((item) => item.id),
      projectId: contentItems[0].projectId,
      notifyEmails,
      calendarEventId: null,
      calendarOwner: null,
    };
    batch.set(reference, { ...publication, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return { id: reference.id, ...publication };
  });
  await batch.commit();
  return created;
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
 * in the same batch. input.notifyEmails (optional) replaces the invitees.
 * Returns { contentStatusChange, publication }: the new piece status when at least one piece changed,
 * and the publication as saved.
 */
export async function updatePublication(publication, input) {
  const { values, fieldErrors } = validatePublication({ ...input, platform: publication.platform, fileCount: publication.contentIds.length });
  if (Object.keys(fieldErrors).length > 0) throw new PublicationValidationError(fieldErrors);

  const batch = writeBatch(db);
  const notifyEmails = input.notifyEmails ?? publication.notifyEmails ?? [];
  batch.update(doc(db, PUBLICATIONS, publication.id), {
    ...values,
    contentIds: publication.contentIds,
    notifyEmails,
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
  return { contentStatusChange, publication: { ...publication, ...values, notifyEmails } };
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

// ---------- Google Calendar ----------

/**
 * Brings the Google Calendar event of a publication in line with it, after it was saved or deleted.
 * The event lives in the calendar of whoever created it; only that person can change it.
 * tokenPromise: from requestCalendarAccessToken(), started inside the click handler.
 * context: { contentItems, projectName, songText }
 * Returns { status: 'none' | 'created' | 'updated' | 'deleted' | 'not-owner', owner }.
 * Throws on Calendar or permission errors: the publication itself is already saved.
 */
export async function syncCalendarEvent(publication, { deleted = false, context, tokenPromise }) {
  const action = calendarAction(publication, { deleted });
  if (action === 'none') return { status: 'none' };

  const me = currentUserEmail();
  if (action !== 'create' && publication.calendarOwner && publication.calendarOwner !== me) {
    return { status: 'not-owner', owner: publication.calendarOwner };
  }

  const token = await tokenPromise;
  const reference = doc(db, PUBLICATIONS, publication.id);
  const buildEvent = () =>
    buildCalendarEvent(publication, {
      ...context,
      appUrl: `${window.location.origin}/#/today`,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  const recordEvent = (eventId) =>
    updateDoc(reference, { calendarEventId: eventId, calendarOwner: eventId ? me : null, updatedAt: serverTimestamp() });

  if (action === 'delete') {
    await deleteEvent(token, publication.calendarEventId);
    if (!deleted) await recordEvent(null);
    return { status: 'deleted' };
  }

  if (action === 'update') {
    try {
      await updateEvent(token, publication.calendarEventId, buildEvent());
      return { status: 'updated' };
    } catch (error) {
      if (!isEventGone(error)) throw error; // deleted by hand in Calendar: create it again below
    }
  }

  const event = await createEvent(token, buildEvent());
  await recordEvent(event.id);
  return { status: 'created' };
}
