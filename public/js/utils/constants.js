// Domain enums and their UI labels. Stored values (keys) are what Firestore will hold.

export const PROJECT_TYPE_LABELS = Object.freeze({
  SINGLE: 'Sencillo',
  EP: 'EP',
  ALBUM: 'Álbum',
  SERIES: 'Serie',
});

export const PROJECT_STATUS_LABELS = Object.freeze({
  ACTIVE: 'Activo',
  ARCHIVED: 'Archivado',
});

export const CONTENT_TYPE_LABELS = Object.freeze({
  REEL: 'Reel',
  BTS: 'Behind the scenes',
  PHOTO: 'Foto',
  COVER: 'Portada',
});

// Section titles, in Drive subfolder order.
export const CONTENT_TYPE_PLURAL_LABELS = Object.freeze({
  REEL: 'Reels',
  BTS: 'Behind the scenes',
  PHOTO: 'Fotos',
  COVER: 'Portadas',
});

// Fixed name of the root Drive folder. The sync searches for it among folders the user can access.
export const DRIVE_ROOT_FOLDER_NAME = 'Content_tracker';

// Drive subfolder name (inside each project folder) -> content type.
export const DRIVE_TYPE_FOLDERS = Object.freeze({
  REELS: 'REEL',
  BTS: 'BTS',
  PHOTOS: 'PHOTO',
  COVERS: 'COVER',
});

export const CONTENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  PUBLISHED: 'PUBLISHED',
  DISCARDED: 'DISCARDED',
});

export const CONTENT_STATUS_LABELS = Object.freeze({
  PENDING: 'Por publicar',
  PUBLISHED: 'Publicado',
  DISCARDED: 'Descartado',
});

// Values stored before the status change (Dec 2026). The next Drive sync rewrites them.
export const LEGACY_CONTENT_STATUS = Object.freeze({
  READY: 'PENDING',
  ARCHIVED: 'DISCARDED',
});

export function normalizeContentStatus(status) {
  return LEGACY_CONTENT_STATUS[status] ?? (status in CONTENT_STATUS_LABELS ? status : CONTENT_STATUS.PENDING);
}

export const PUBLICATION_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  PUBLISHED: 'PUBLISHED',
  CANCELLED: 'CANCELLED',
});

export const PUBLICATION_STATUS_LABELS = Object.freeze({
  DRAFT: 'Borrador',
  SCHEDULED: 'Programada',
  PUBLISHED: 'Publicada',
  CANCELLED: 'Cancelada',
});

// Social platforms and the formats each one supports. Codes are stored in Firestore;
// firestore.rules repeats this table to validate platform/format pairs.
// multiFileFormats: formats that accept several files in one publication (mirrored in firestore.rules).
export const PLATFORMS = Object.freeze({
  INSTAGRAM: { name: 'Instagram', formats: { REEL: 'Reel', POST: 'Post', CAROUSEL: 'Carrusel', STORY: 'Story' }, multiFileFormats: ['CAROUSEL'] },
  TIKTOK: { name: 'TikTok', formats: { VIDEO: 'Video', CAROUSEL: 'Carrusel' }, multiFileFormats: ['CAROUSEL'] },
  YOUTUBE: { name: 'YouTube', formats: { SHORT: 'Short', VIDEO: 'Video' }, multiFileFormats: [] },
  FACEBOOK: { name: 'Facebook', formats: { REEL: 'Reel', POST: 'Post', STORY: 'Story' }, multiFileFormats: ['POST'] },
});

// Song of a piece inside an album: "01 · Intro" (track number from the folder code), "" outside songs.
export function songLabel(item) {
  if (!item?.songCode) return '';
  const track = item.songCode.match(/^(\d+)_/);
  return track ? `${track[1]} · ${item.songName}` : item.songName;
}

// Ordered pieces of a publication. Older documents stored a single `contentId`.
export function publicationContentIds(data) {
  if (Array.isArray(data.contentIds)) return data.contentIds;
  return data.contentId ? [data.contentId] : [];
}

export const APP_LOCALE = 'es-CO';
