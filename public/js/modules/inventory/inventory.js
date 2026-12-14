import { notify } from '../../components/notifications.js';
import { describeFirestoreError } from '../../firebase/firestore.js';
import { requestDriveAccessToken, clearDriveAccessToken, describeDriveAuthError } from '../../firebase/auth.js';
import { findFoldersByName, driveFolderUrl, describeDriveError, isDriveAuthExpired, DriveApiError } from '../../drive/drive-api.js';
import { CONTENT_TYPE_PLURAL_LABELS, CONTENT_STATUS, CONTENT_STATUS_LABELS, DRIVE_ROOT_FOLDER_NAME } from '../../utils/constants.js';
import { formatDate, formatTime } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { getDriveSettings, recordDriveSync, listContent, listContentByProject } from './content-service.js';
import { listProjects, getProject } from './project-service.js';
import { syncDriveFolder, SyncAbortedError } from './drive-sync.js';
import { WARNING_LABELS } from './drive-sync-plan.js';
import { openContentForm } from './content-form.js';

// Routes: #/inventory (project folders) and #/inventory/<projectId> (content of one folder).
export async function render(container, route, params = []) {
  const [projectId] = params;
  try {
    if (projectId) {
      await renderProjectContent(container, projectId);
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
      <span class="folder-card__total">${pluralizePieces(items.length)}</span>
      <span class="folder-card__counts">${renderStatusCounts(countByStatus(items))}</span>
      ${missingTag(project.inDrive)}
    </a>`;
}

// ---------- Level 2: content of one folder ----------

async function renderProjectContent(container, projectId) {
  const [project, items] = await Promise.all([getProject(projectId), listContentByProject(projectId)]);

  if (!project) {
    container.innerHTML = `
      <section class="card empty-state">
        <h2 class="empty-state__title">Proyecto no encontrado</h2>
        <p><a href="#/inventory">Volver al inventario</a></p>
      </section>`;
    return;
  }

  // Same order as the Drive subfolders: REELS, BTS, PHOTOS, COVERS.
  const sections = Object.entries(CONTENT_TYPE_PLURAL_LABELS)
    .map(([type, label]) => ({ label, items: items.filter((item) => item.type === type) }))
    .filter((section) => section.items.length > 0);

  container.innerHTML = `
    <a class="back-link" href="#/inventory">← Inventario</a>

    <section class="page-header">
      <div>
        <h2 class="inventory__project-name">${escapeHtml(project.name)} ${missingTag(project.inDrive)}</h2>
        <p class="inventory__project-meta mono">${escapeHtml(project.code)}</p>
        <p class="inventory__summary">
          <span>${pluralizePieces(items.length)}</span>
          ${renderStatusCounts(countByStatus(items))}
        </p>
      </div>
      ${
        project.driveFolderId
          ? `<a class="button button--ghost" href="${escapeHtml(driveFolderUrl(project.driveFolderId))}" target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>`
          : ''
      }
    </section>

    ${
      sections.length
        ? sections.map(renderTypeSection).join('')
        : `<section class="card empty-state">
             <p>Esta carpeta no tiene contenido. Agrega archivos en REELS, BTS, PHOTOS o COVERS y sincroniza.</p>
           </section>`
    }`;

  container.querySelectorAll('[data-content-id]').forEach((row) =>
    row.addEventListener('click', () => {
      const item = items.find((candidate) => candidate.id === row.dataset.contentId);
      if (item) openContentForm({ item, onSaved: () => renderProjectContent(container, projectId) });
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
