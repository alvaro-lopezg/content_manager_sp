// Pure rules for publications: validation, hashtag parsing and the content-status rule.
// No Firestore access here, so this file can be tested in isolation.

import { PLATFORMS, PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS, CONTENT_STATUS } from '../../utils/constants.js';

export const PUBLICATION_LIMITS = Object.freeze({ captionMax: 2200, hashtagsMax: 30, urlMax: 500, filesMax: 20, inviteesMax: 20 });
const HASHTAG_PATTERN = /^#[\p{L}\p{N}_]{1,100}$/u;

export function isValidFormat(platform, format) {
  return Boolean(PLATFORMS[platform]?.formats[format]);
}

export function allowsMultipleFiles(platform, format) {
  return Boolean(PLATFORMS[platform]?.multiFileFormats.includes(format));
}

// Formats of a platform usable with this many files.
export function formatsForFileCount(platform, fileCount) {
  const formats = Object.keys(PLATFORMS[platform]?.formats ?? {});
  return fileCount > 1 ? formats.filter((format) => allowsMultipleFiles(platform, format)) : formats;
}

/**
 * Checks the pieces chosen for one publication (in carousel order).
 * Returns an error message, or null when the selection is valid.
 */
export function validateContentSelection(contentItems) {
  if (contentItems.length === 0) return 'Elige al menos una pieza.';
  if (contentItems.length > PUBLICATION_LIMITS.filesMax) return `Máximo ${PUBLICATION_LIMITS.filesMax} archivos por publicación.`;
  if (new Set(contentItems.map((item) => item.id)).size !== contentItems.length) return 'Hay piezas repetidas.';
  if (!contentItems.every(isSchedulable)) return 'Alguna pieza no se puede programar (descartada o ya no está en Drive).';
  if (new Set(contentItems.map((item) => item.projectId)).size > 1) return 'Todas las piezas deben ser del mismo proyecto.';
  return null;
}

// "SoulInPill, #UnBolero #UnBolero" -> { hashtags: ["#SoulInPill", "#UnBolero"], invalid: [] }
export function parseHashtags(text) {
  const tokens = String(text ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((token) => (token.startsWith('#') ? token : `#${token}`));

  const hashtags = [];
  const invalid = [];
  for (const token of tokens) {
    if (!HASHTAG_PATTERN.test(token)) invalid.push(token);
    else if (!hashtags.some((existing) => existing.toLowerCase() === token.toLowerCase())) hashtags.push(token);
  }
  return { hashtags, invalid };
}

/**
 * Validates the editable fields of one publication.
 * input: { platform, format, fileCount, status, scheduledAt: Date|null, publishedAt: Date|null, caption, hashtagsText, publicationUrl }
 * Returns { values, fieldErrors }.
 */
export function validatePublication(input) {
  const { hashtags, invalid } = parseHashtags(input.hashtagsText);
  const publicationUrl = String(input.publicationUrl ?? '').trim();
  const status = input.status;
  // A published post always has a calendar slot: fall back to the publication date.
  const scheduledAt = input.scheduledAt ?? (status === PUBLICATION_STATUS.PUBLISHED ? input.publishedAt : null) ?? null;

  const values = {
    platform: input.platform,
    format: input.format,
    status,
    scheduledAt,
    publishedAt: status === PUBLICATION_STATUS.PUBLISHED ? input.publishedAt ?? null : null,
    caption: String(input.caption ?? '').trim(),
    hashtags,
    publicationUrl: status === PUBLICATION_STATUS.PUBLISHED && publicationUrl ? publicationUrl : null,
  };
  const fieldErrors = {};

  if (!PLATFORMS[values.platform]) fieldErrors.platform = 'Elige una red.';
  else if (!isValidFormat(values.platform, values.format)) fieldErrors.format = 'Elige un formato válido para esta red.';
  else if ((input.fileCount ?? 1) > 1 && !allowsMultipleFiles(values.platform, values.format)) {
    fieldErrors.format = `${PLATFORMS[values.platform].name} ${PLATFORMS[values.platform].formats[values.format]} admite un solo archivo.`;
  }

  if (!(status in PUBLICATION_STATUS_LABELS)) fieldErrors.status = 'Elige un estado.';
  if (status === PUBLICATION_STATUS.SCHEDULED && !values.scheduledAt) fieldErrors.scheduledAt = 'Una publicación programada necesita fecha y hora.';
  if (status === PUBLICATION_STATUS.PUBLISHED && !values.publishedAt) fieldErrors.publishedAt = 'Indica cuándo se publicó.';

  if (values.caption.length > PUBLICATION_LIMITS.captionMax) fieldErrors.caption = `Máximo ${PUBLICATION_LIMITS.captionMax} caracteres.`;
  if (invalid.length) fieldErrors.hashtags = `Hashtags no válidos: ${invalid.join(' ')}`;
  else if (hashtags.length > PUBLICATION_LIMITS.hashtagsMax) fieldErrors.hashtags = `Máximo ${PUBLICATION_LIMITS.hashtagsMax} hashtags.`;

  if (values.publicationUrl && (!/^https:\/\/\S+$/.test(values.publicationUrl) || values.publicationUrl.length > PUBLICATION_LIMITS.urlMax)) {
    fieldErrors.publicationUrl = 'Pega un enlace que empiece con https://';
  }

  return { values, fieldErrors };
}

// Content that can be scheduled: still in Drive and not discarded (already published content can go to another network).
export function isSchedulable(contentItem) {
  return contentItem.inDrive && contentItem.status !== CONTENT_STATUS.DISCARDED;
}

/**
 * Content status after a publication changes.
 * Rule: content becomes PUBLISHED as soon as one of its publications is published.
 * If none is published any more and the content was PUBLISHED, it goes back to PENDING.
 * DISCARDED content only changes when one of its publications gets published.
 * Returns the new status, or null when nothing changes.
 */
export function nextContentStatus(currentContentStatus, publicationStatuses) {
  const anyPublished = publicationStatuses.includes(PUBLICATION_STATUS.PUBLISHED);
  if (anyPublished && currentContentStatus !== CONTENT_STATUS.PUBLISHED) return CONTENT_STATUS.PUBLISHED;
  if (!anyPublished && currentContentStatus === CONTENT_STATUS.PUBLISHED) return CONTENT_STATUS.PENDING;
  return null;
}

// ---------- "Today" view ----------

// Text to paste in the social network: caption, a blank line, then the hashtags.
export function buildCopyText(publication) {
  const hashtags = (publication.hashtags ?? []).join(' ');
  return [publication.caption ?? '', hashtags].filter(Boolean).join('\n\n');
}

/**
 * Splits publications for the "Today" view.
 * overdue: still SCHEDULED for a day before today (nobody marked them).
 * today:   scheduled for today, except cancelled ones; pending first, then by time.
 */
export function selectTodayPublications(publications, now = new Date()) {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const byTime = (a, b) => a.scheduledAt - b.scheduledAt;
  const isDone = (publication) => publication.status === PUBLICATION_STATUS.PUBLISHED;

  const overdue = publications
    .filter((publication) => publication.status === PUBLICATION_STATUS.SCHEDULED && publication.scheduledAt && publication.scheduledAt < dayStart)
    .sort(byTime);
  const today = publications
    .filter((publication) => publication.status !== PUBLICATION_STATUS.CANCELLED && publication.scheduledAt >= dayStart && publication.scheduledAt < dayEnd)
    .sort((a, b) => isDone(a) - isDone(b) || byTime(a, b));

  return { overdue, today };
}

// Input for updatePublication that marks a publication as published now, keeping everything else.
export function markPublishedInput(publication, publicationUrl, now = new Date()) {
  return {
    format: publication.format,
    fileCount: publication.contentIds.length,
    status: PUBLICATION_STATUS.PUBLISHED,
    scheduledAt: publication.scheduledAt,
    publishedAt: now,
    caption: publication.caption,
    hashtagsText: (publication.hashtags ?? []).join(' '),
    publicationUrl,
  };
}

// ---------- History ----------

// When a post went out: its publication date, or its slot for older records without one.
export function publicationDate(publication) {
  return publication.publishedAt ?? publication.scheduledAt ?? null;
}

/**
 * Published publications for the history, newest first, grouped by month.
 * filters: { platform: '' | code, projectId: '' | id }
 * Returns [{ monthDate, publications }].
 */
export function groupPublishedByMonth(publications, { platform = '', projectId = '' } = {}) {
  const published = publications
    .filter(
      (publication) =>
        publication.status === PUBLICATION_STATUS.PUBLISHED &&
        publicationDate(publication) &&
        (!platform || publication.platform === platform) &&
        (!projectId || publication.projectId === projectId),
    )
    .sort((a, b) => publicationDate(b) - publicationDate(a));

  const groups = new Map();
  for (const publication of published) {
    const date = publicationDate(publication);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    if (!groups.has(key)) groups.set(key, { monthDate: new Date(date.getFullYear(), date.getMonth(), 1), publications: [] });
    groups.get(key).publications.push(publication);
  }
  return [...groups.values()];
}

// ---------- Google Calendar invitations ----------

const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const CALENDAR_EVENT_MINUTES = 30;

/**
 * Invitees from the ticked band members plus extra addresses typed by hand (comma, space or newline separated).
 * Returns { emails (lowercase, no duplicates), error }.
 */
export function parseNotifyEmails(selectedEmails, extraText = '') {
  const typed = String(extraText).split(/[\s,;]+/).filter(Boolean);
  const invalid = typed.filter((email) => !EMAIL_PATTERN.test(email));
  const emails = [...new Set([...selectedEmails, ...typed.filter((email) => EMAIL_PATTERN.test(email))].map((email) => email.toLowerCase()))];
  if (invalid.length) return { emails, error: `Correos no válidos: ${invalid.join(' ')}` };
  if (emails.length > PUBLICATION_LIMITS.inviteesMax) return { emails, error: `Máximo ${PUBLICATION_LIMITS.inviteesMax} invitados.` };
  return { emails, error: null };
}

/**
 * What to do in Google Calendar after a publication is saved or deleted.
 * An event exists while the publication has a date, is scheduled or published, and has invitees.
 * Returns 'create' | 'update' | 'delete' | 'none'.
 */
export function calendarAction(publication, { deleted = false } = {}) {
  const wantsEvent =
    !deleted &&
    Boolean(publication.scheduledAt) &&
    [PUBLICATION_STATUS.SCHEDULED, PUBLICATION_STATUS.PUBLISHED].includes(publication.status) &&
    (publication.notifyEmails ?? []).length > 0;
  if (publication.calendarEventId) return wantsEvent ? 'update' : 'delete';
  return wantsEvent ? 'create' : 'none';
}

/**
 * Google Calendar event body for one publication.
 * context: { contentItems (carousel order), projectName, songText, appUrl, timeZone }
 */
export function buildCalendarEvent(publication, { contentItems, projectName = '', songText = '', appUrl = '', timeZone = 'UTC' }) {
  const platform = PLATFORMS[publication.platform];
  const formatLabel = platform?.formats[publication.format] ?? publication.format;
  const firstName = contentItems[0]?.name ?? 'Pieza';
  const extra = contentItems.length > 1 ? ` +${contentItems.length - 1}` : '';
  const where = [projectName, songText].filter(Boolean).join(' · ');
  const marker = publication.status === PUBLICATION_STATUS.PUBLISHED ? '✅' : '📣';

  const files = contentItems
    .map((item, index) => `${contentItems.length > 1 ? `${index + 1}. ` : ''}${item?.name ?? 'Pieza no encontrada'}${item?.driveUrl ? `: ${item.driveUrl}` : ''}`)
    .join('\n');
  const copyText = buildCopyText(publication);
  const description = [
    `${platform?.name ?? publication.platform} · ${formatLabel}${where ? ` · ${where}` : ''}`,
    copyText ? `Caption:\n${copyText}` : '',
    files ? `${contentItems.length > 1 ? 'Archivos' : 'Archivo'}:\n${files}` : '',
    appUrl ? `Abrir en la app: ${appUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const start = publication.scheduledAt;
  const end = new Date(start.getTime() + CALENDAR_EVENT_MINUTES * 60 * 1000);
  return {
    summary: `${marker} ${platform?.name ?? publication.platform} ${formatLabel} · ${firstName}${extra}${projectName ? ` (${projectName})` : ''}`,
    description,
    start: { dateTime: start.toISOString(), timeZone },
    end: { dateTime: end.toISOString(), timeZone },
    attendees: (publication.notifyEmails ?? []).map((email) => ({ email })),
    reminders: { useDefault: true },
  };
}
