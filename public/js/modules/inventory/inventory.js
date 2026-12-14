import { notify } from '../../components/notifications.js';
import { describeFirestoreError } from '../../firebase/firestore.js';
import { requestDriveAccessToken, clearDriveAccessToken, describeDriveAuthError } from '../../firebase/auth.js';
import { findFoldersByName, driveFolderUrl, describeDriveError, isDriveAuthExpired, DriveApiError } from '../../drive/drive-api.js';
import { CONTENT_TYPE_PLURAL_LABELS, CONTENT_STATUS, CONTENT_STATUS_LABELS, DRIVE_ROOT_FOLDER_NAME, PROJECT_TYPE_LABELS, songLabel } from '../../utils/constants.js';
import { formatDate, formatTime } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { getDriveSettings, recordDriveSync, listContent, listContentByProject } from './content-service.js';
import { listProjects, getProject } from './project-service.js';
import { syncDriveFolder, SyncAbortedError } from './drive-sync.js';
import { WARNING_LABELS } from './drive-sync-plan.js';
import { openContentForm } from './content-form.js';

// Routes:
//   #/inventory                          project folders
//   #/inventory/<projectId>              a single's content, or an album's own content + its songs
//   #/inventory/<projectId>/<songCode>   content of one song of an album
export async function render(container, route, params = []) {
  const [projectId, songCode] = params;
  try {
    if (projectId) {
      await renderProjectContent(container, projectId, songCode ?? null);
    } else {
      await renderProjectList(container, await getDriveSettings());
    }
  } catch (error) {
    console.error('Loading inventory failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

// ---------- Shared ----------

function statusBadge(status) {
  return `<span class="badge badge--${status.toLowerCase()}">${CONTENT_STATUS_LABELS[status]}</span>`;
}

function missingTag(inDrive) {
  return inDrive ? '' : '<span class="tag tag--warning">No está en Drive</span>';
}

function pluralizePieces(count) {
  return `${count} ${count === 1 ? 'pieza' : 'piezas'}`;
}

function pluralizeSongs(count) {
  return `${count} ${count === 1 ? 'canción' : 'canciones'}`;
}

// Songs of an album in track order: [{ code, label, folderId, items }]. Starts from the song folders
// recorded by the sync (empty songs included) and adds any song only known from its content.
function groupBySong(project, items) {
  const songs = new Map(
    project.songs.map((song) => [
      song.code,
      { code: song.code, label: songLabel({ songCode: song.code, songName: song.name }), folderId: song.folderId, items: [] },
    ]),
  );
  for (const item of items.filter((candidate) => candidate.songCode)) {
    if (!songs.has(item.songCode)) {
      songs.set(item.songCode, { code: item.songCode, label: songLabel(item), folderId: item.songFolderId, items: [] });
    }
    songs.get(item.songCode).items.push(item);
  }
  return [...songs.values()].sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true }));
}

function projectTypeText(project, items) {
  if (project.type !== 'ALBUM') return PROJECT_TYPE_LABELS.SINGLE;
  return `${PROJECT_TYPE_LABELS.ALBUM} · ${pluralizeSongs(groupBySong(project, items).length)}`;
}

function driveButton(folderId) {
  return folderId
    ? `<a class="button button--ghost" href="${escapeHtml(driveFolderUrl(folderId))}" target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>`
    : '';
}

function renderTypeSections(items) {
  // Same order as the Drive subfolders: REELS, BTS, PHOTOS, COVERS.
  return Object.entries(CONTENT_TYPE_PLURAL_LABELS)
    .map(([type, label]) => ({ label, items: items.filter((item) => item.type === type) }))
    .filter((section) => section.items.length > 0)
    .map(renderTypeSection)
    .join('');
}

function renderNotFound(message, href, linkText) {
  return `
    <section class="card empty-state">
      <h2 class="empty-state__title">${message}</h2>
      <p><a href="${href}">${linkText}</a></p>
    </section>`;
}

function countByStatus(items) {
  const counts = Object.fromEntries(Object.keys(CONTENT_STATUS).map((status) => [status, 0]));
  items.forEach((item) => (counts[item.status] += 1));
  return counts;
}

function renderStatusCounts(counts) {
  return Object.entries(CONTENT_STATUS_LABELS)
    .filter(([status]) => counts[status] > 0)
    .map(
      ([status, label]) =>
        `<span class="status-count status-count--${status.toLowerCase()}"><strong>${counts[status]}</strong> ${label.toLowerCase()}</span>`,
    )
    .join('');
}

// ---------- Sync ----------

class RootFolderError extends Error {}

// Finds the single Content_tracker folder the user can access.
async function findRootFolder(token) {
  const folders = await findFoldersByName(token, DRIVE_ROOT_FOLDER_NAME);
  if (folders.length === 0) {
    throw new RootFolderError(
      `Tu cuenta no tiene acceso a ninguna carpeta llamada ${DRIVE_ROOT_FOLDER_NAME}. Pide que la compartan con tu cuenta de Google.`,
    );
  }
  if (folders.length > 1) {
    throw new RootFolderError(
      `Tu cuenta ve ${folders.length} carpetas llamadas ${DRIVE_ROOT_FOLDER_NAME}. Deja solo una (renombra o quita las demás) y sincroniza de nuevo.`,
    );
  }
  return folders[0];
}

function notifySyncError(error) {
  console.error('Drive sync failed:', error);
  if (isDriveAuthExpired(error)) clearDriveAccessToken();
  if (error instanceof RootFolderError || error instanceof SyncAbortedError) {
    notify(error.message, 'error');
  } else if (error instanceof DriveApiError || error instanceof TypeError) {
    notify(describeDriveError(error), 'error');
  } else {
    notify(describeFirestoreError(error), 'error');
  }
}

// Must run inside the click handler: requestDriveAccessToken may open a Google popup.
async function handleSync(button, container) {
  let token;
  try {
    token = await requestDriveAccessToken();
  } catch (error) {
    console.error('Drive authorization failed:', error);
    notify(describeDriveAuthError(error), 'error');
    return;
  }

  button.disabled = true;
  button.textContent = 'Sincronizando…';
  try {
    const rootFolder = await findRootFolder(token);
    const result = await syncDriveFolder(token, rootFolder.id);
    await recordDriveSync(rootFolder);
    notify('Sincronización completa.');
    await renderProjectList(container, await getDriveSettings(), result);
  } catch (error) {
    notifySyncError(error);
    button.disabled = false;
    button.textContent = 'Sincronizar con Drive';
  }
}

function renderSyncResult({ summary, warnings }) {
  const facts = [
    [summary.projectsCreated, 'proyectos nuevos'],
    [summary.contentCreated, 'archivos nuevos'],
    [summary.contentUpdated, 'archivos actualizados'],
    [summary.contentDeleted, 'archivos eliminados (ya no están en Drive)'],
    [summary.projectsDeleted, 'proyectos eliminados (ya no están en Drive)'],
    [summary.publicationsDeleted, 'publicaciones eliminadas (sus archivos ya no están)'],
    [summary.publicationsTrimmed, 'carruseles a los que se les quitó un archivo borrado'],
  ].filter(([count]) => count > 0);

  const warningItems = warnings
    .map((warning) => `<li><span class="mono">${escapeHtml(warning.path)}</span> · ${escapeHtml(WARNING_LABELS[warning.kind] ?? warning.kind)}</li>`)
    .join('');

  return `
    <section class="card sync-result">
      <header class="card__header">
        <h2 class="card__title">Sincronización completa</h2>
        <button type="button" class="link-button" data-close-sync-result>Cerrar</button>
      </header>
      <ul class="sync-result__facts">
        ${
          facts.length
            ? facts.map(([count, label]) => `<li><strong>${count}</strong> ${label}</li>`).join('')
            : '<li>Todo estaba al día. No hubo cambios.</li>'
        }
      </ul>
      ${
        warnings.length
          ? `<details class="sync-result__warnings">
               <summary>${warnings.length} elementos no siguen la convención y no se importaron</summary>
               <ul>${warningItems}</ul>
             </details>`
          : ''
      }
    </section>`;
}

// ---------- Level 1: project folders ----------

async function renderProjectList(container, settings, syncResult = null) {
  const [projects, contentItems] = await Promise.all([listProjects(), listContent()]);
  const itemsByProject = new Map();
  contentItems.forEach((item) => {
    if (!itemsByProject.has(item.projectId)) itemsByProject.set(item.projectId, []);
    itemsByProject.get(item.projectId).push(item);
  });

  const lastSyncText = settings?.lastSyncAt
    ? `Última sincronización: ${formatDate(settings.lastSyncAt)}, ${formatTime(settings.lastSyncAt)}`
    : 'Aún no se ha sincronizado';
  const rootLink = settings?.rootFolderId
    ? `<a class="mono" href="${escapeHtml(driveFolderUrl(settings.rootFolderId))}" target="_blank" rel="noopener noreferrer">${DRIVE_ROOT_FOLDER_NAME}</a>`
    : `<span class="mono">${DRIVE_ROOT_FOLDER_NAME}</span>`;

  container.innerHTML = `
    <section class="page-header">
      <div>
        <p class="page-subtitle">Carpeta de Drive: ${rootLink}</p>
        <p class="inventory__last-sync">${lastSyncText}</p>
      </div>
      <button type="button" class="button button--primary" data-sync>Sincronizar con Drive</button>
    </section>

    <div data-sync-result>${syncResult ? renderSyncResult(syncResult) : ''}</div>

    ${
      projects.length
        ? `<section class="folder-grid">${projects.map((project) => renderFolderCard(project, itemsByProject.get(project.id) ?? [])).join('')}</section>`
        : `<section class="card empty-state">
             <h2 class="empty-state__title">Aún no hay proyectos</h2>
             <p>Presiona "Sincronizar con Drive" para leer las carpetas dentro de <span class="mono">${DRIVE_ROOT_FOLDER_NAME}</span>.</p>
           </section>`
    }`;

  container.querySelector('[data-sync]').addEventListener('click', (event) => handleSync(event.currentTarget, container));
  container.querySelector('[data-close-sync-result]')?.addEventListener('click', () => {
    container.querySelector('[data-sync-result]').innerHTML = '';
  });
}

function renderFolderCard(project, items) {
  return `
    <a class="card folder-card ${project.inDrive ? '' : 'is-missing'}" href="#/inventory/${encodeURIComponent(project.id)}">
      <span class="folder-card__name">${escapeHtml(project.name)}</span>
      <span class="folder-card__code mono">${escapeHtml(project.code)}</span>
      <span class="folder-card__type">${escapeHtml(projectTypeText(project, items))}</span>
      <span class="folder-card__total">${pluralizePieces(items.length)}</span>
      <span class="folder-card__counts">${renderStatusCounts(countByStatus(items))}</span>
      ${missingTag(project.inDrive)}
    </a>`;
}

// ---------- Level 2 and 3: a project's content, or one song's content ----------

async function renderProjectContent(container, projectId, songCode) {
  const [project, items] = await Promise.all([getProject(projectId), listContentByProject(projectId)]);
  if (!project) {
    container.innerHTML = renderNotFound('Proyecto no encontrado', '#/inventory', 'Volver al inventario');
    return;
  }

  const refresh = () => renderProjectContent(container, projectId, songCode);
  if (songCode) {
    const song = groupBySong(project, items).find((candidate) => candidate.code === songCode);
    container.innerHTML = song
      ? renderSongPage(project, song)
      : renderNotFound('Canción no encontrada', `#/inventory/${encodeURIComponent(project.id)}`, `Volver a ${escapeHtml(project.name)}`);
    bindContentRows(container, song?.items ?? [], refresh);
    return;
  }

  container.innerHTML = project.type === 'ALBUM' ? renderAlbumPage(project, items) : renderSinglePage(project, items);
  bindContentRows(container, items, refresh);
}

function renderProjectHeader(project, items, folderId, title = project.name, subtitle = project.code) {
  return `
    <section class="page-header">
      <div>
        <h2 class="inventory__project-name">${escapeHtml(title)} ${missingTag(project.inDrive)}</h2>
        <p class="inventory__project-meta"><span class="mono">${escapeHtml(subtitle)}</span></p>
        <p class="inventory__summary">
          <span>${pluralizePieces(items.length)}</span>
          ${renderStatusCounts(countByStatus(items))}
        </p>
      </div>
      ${driveButton(folderId)}
    </section>`;
}

function renderSinglePage(project, items) {
  const sections = renderTypeSections(items);
  return `
    <a class="back-link" href="#/inventory">← Inventario</a>
    ${renderProjectHeader(project, items, project.driveFolderId)}
    ${
      sections ||
      `<section class="card empty-state">
         <p>Esta carpeta no tiene contenido. Agrega archivos en REELS, BTS, PHOTOS o COVERS (o carpetas de canciones, si es un álbum) y sincroniza.</p>
       </section>`
    }`;
}

function renderAlbumPage(project, items) {
  const songs = groupBySong(project, items);
  const albumItems = items.filter((item) => !item.songCode);
  const songCards = songs
    .map(
      (song) => `
        <a class="card folder-card" href="#/inventory/${encodeURIComponent(project.id)}/${encodeURIComponent(song.code)}">
          <span class="folder-card__name">${escapeHtml(song.label)}</span>
          <span class="folder-card__code mono">${escapeHtml(song.code)}</span>
          <span class="folder-card__total">${pluralizePieces(song.items.length)}</span>
          <span class="folder-card__counts">${renderStatusCounts(countByStatus(song.items))}</span>
        </a>`,
    )
    .join('');

  return `
    <a class="back-link" href="#/inventory">← Inventario</a>
    ${renderProjectHeader(project, items, project.driveFolderId, project.name, `${project.code} · ${PROJECT_TYPE_LABELS.ALBUM}`)}
    <h3 class="inventory__section-title">Canciones <span class="card__meta">${songs.length}</span></h3>
    <section class="folder-grid">${songCards}</section>
    ${
      albumItems.length
        ? `<h3 class="inventory__section-title">Contenido del álbum completo <span class="card__meta">${albumItems.length}</span></h3>
           ${renderTypeSections(albumItems)}`
        : ''
    }`;
}

function renderSongPage(project, song) {
  return `
    <nav class="breadcrumb" aria-label="Ruta">
      <a href="#/inventory">Inventario</a> ›
      <a href="#/inventory/${encodeURIComponent(project.id)}">${escapeHtml(project.name)}</a> ›
      <span>${escapeHtml(song.label)}</span>
    </nav>
    ${renderProjectHeader(project, song.items, song.folderId, song.label, `${project.name} · ${song.code}`)}
    ${
      renderTypeSections(song.items) ||
      `<section class="card empty-state">
         <p>Esta canción aún no tiene contenido. Crea dentro de su carpeta REELS, BTS, PHOTOS o COVERS, sube los archivos y sincroniza.</p>
       </section>`
    }`;
}

function bindContentRows(container, items, onSaved) {
  container.querySelectorAll('[data-content-id]').forEach((row) =>
    row.addEventListener('click', () => {
      const item = items.find((candidate) => candidate.id === row.dataset.contentId);
      if (item) openContentForm({ item, onSaved });
    }),
  );
}

function renderTypeSection({ label, items }) {
  const rows = items
    .map(
      (item) => `
        <li>
          <button type="button" class="content-row ${item.inDrive ? '' : 'is-missing'}" data-content-id="${escapeHtml(item.id)}">
            <span class="content-row__text">
              <span class="content-row__name">${escapeHtml(item.name)}</span>
              <span class="content-row__file mono">${escapeHtml(item.fileName)}</span>
            </span>
            <span class="content-row__status">${missingTag(item.inDrive)}${statusBadge(item.status)}</span>
          </button>
        </li>`,
    )
    .join('');

  return `
    <section class="card content-section">
      <header class="card__header">
        <h3 class="card__title">${label}</h3>
        <span class="card__meta">${items.length}</span>
      </header>
      <ul class="content-list">${rows}</ul>
    </section>`;
}
