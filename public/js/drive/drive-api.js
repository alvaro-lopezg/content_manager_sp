// Minimal Google Drive v3 REST client (read-only metadata). No SDK: plain fetch with a Bearer token.

const FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,}$/;
const CHILD_FIELDS = 'nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)';

export class DriveApiError extends Error {
  constructor(message, status, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

export function driveFolderUrl(folderId) {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

async function driveGet(token, path, params) {
  const url = new URL(path ? `${FILES_ENDPOINT}/${encodeURIComponent(path)}` : FILES_ENDPOINT);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    let reason = '';
    try {
      const body = await response.json();
      reason = body.error?.errors?.[0]?.reason ?? body.error?.status ?? '';
    } catch {
      // Body was not JSON; keep the status code only.
    }
    throw new DriveApiError(`Drive API request failed (${response.status} ${reason})`, response.status, reason);
  }
  return response.json();
}

// Folders with this exact name that the user can access: owned, shared with them, or in shared drives.
// `name` must be a trusted constant (it is placed inside the query string).
export async function findFoldersByName(token, name) {
  const page = await driveGet(token, '', {
    q: `name = '${name}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`,
    fields: 'files(id,name,owners(displayName),driveId)',
    pageSize: '10',
    corpora: 'allDrives',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  return page.files ?? [];
}

// Direct children of a folder (files and subfolders), all pages.
export async function listFolderChildren(token, folderId) {
  if (!DRIVE_ID_PATTERN.test(folderId)) throw new DriveApiError('Invalid folder ID', 400, 'invalidId');

  const children = [];
  let pageToken = null;
  do {
    const page = await driveGet(token, '', {
      q: `'${folderId}' in parents and trashed = false`,
      fields: CHILD_FIELDS,
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}),
    });
    children.push(...(page.files ?? []));
    pageToken = page.nextPageToken ?? null;
  } while (pageToken);

  return children;
}

export function isDriveAuthExpired(error) {
  return error instanceof DriveApiError && error.status === 401;
}

export function describeDriveError(error) {
  if (!(error instanceof DriveApiError)) {
    return error instanceof TypeError
      ? 'Sin conexión con Google Drive. Revisa tu internet.'
      : 'Error inesperado al leer Drive. Revisa la consola.';
  }
  if (error.status === 401) return 'El permiso de Drive expiró. Presiona el botón de nuevo.';
  if (error.reason === 'accessNotConfigured' || error.reason === 'SERVICE_DISABLED') {
    return 'La Google Drive API no está habilitada en el proyecto de Google Cloud.';
  }
  if (error.reason === 'insufficientPermissions' || error.reason === 'PERMISSION_DENIED') {
    return 'Falta el permiso de Drive. Al dar el permiso, marca la casilla de acceso a Drive.';
  }
  if (error.status === 404 || error.reason === 'notFound') return 'No se encontró la carpeta o tu cuenta no tiene acceso a ella.';
  if (error.status === 429 || error.reason === 'rateLimitExceeded' || error.reason === 'userRateLimitExceeded') {
    return 'Google Drive limitó las solicitudes. Espera un minuto e intenta de nuevo.';
  }
  return 'Error al leer Google Drive. Revisa la consola.';
}
