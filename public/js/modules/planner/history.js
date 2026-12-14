// "Historial": published posts (publications, not files), newest first, grouped by month.
// Clicking a post opens the same publication window as the planner.
import { describeFirestoreError } from '../../firebase/firestore.js';
import { formatDayMonth, formatTime, formatMonthYear } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { PLATFORMS, songLabel } from '../../utils/constants.js';
import { loadLibrary, listPublished, migrateLegacyPublications } from './publication-service.js';
import { groupPublishedByMonth, publicationDate } from './publication-model.js';
import { openPublicationForm } from './publication-form.js';

const CAPTION_PREVIEW_LENGTH = 90;

export async function render(container) {
  try {
    await renderHistory(container, { platform: '', projectId: '' });
  } catch (error) {
    console.error('Loading history failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

async function renderHistory(container, filters) {
  await migrateLegacyPublications();
  const [library, published] = await Promise.all([loadLibrary(), listPublished()]);
  const lookup = {
    contentById: new Map(library.content.map((item) => [item.id, item])),
    projectNames: new Map(library.projects.map((project) => [project.id, project.name])),
  };
  const publicationsById = new Map(published.map((publication) => [publication.id, publication]));
  const projectsWithPosts = library.projects.filter((project) => published.some((publication) => publication.projectId === project.id));

  // Fresh root on every refresh, so listeners never pile up.
  const root = document.createElement('div');
  root.className = 'history';
  root.innerHTML = `
    <section class="page-header">
      <p class="page-subtitle">${published.length} ${published.length === 1 ? 'publicación' : 'publicaciones'} en total</p>
      <div class="history__filters">
        <select class="form__input" name="platform" aria-label="Filtrar por red">
          <option value="">Todas las redes</option>
          ${Object.entries(PLATFORMS)
            .map(([code, platform]) => `<option value="${code}" ${code === filters.platform ? 'selected' : ''}>${platform.name}</option>`)
            .join('')}
        </select>
        <select class="form__input" name="projectId" aria-label="Filtrar por proyecto">
          <option value="">Todos los proyectos</option>
          ${projectsWithPosts
            .map(
              (project) =>
                `<option value="${escapeHtml(project.id)}" ${project.id === filters.projectId ? 'selected' : ''}>${escapeHtml(project.name)}</option>`,
            )
            .join('')}
        </select>
      </div>
    </section>
    <div data-history-list></div>`;
  container.replaceChildren(root);

  const listElement = root.querySelector('[data-history-list]');
  const renderList = () => {
    listElement.innerHTML = renderMonths(groupPublishedByMonth(published, filters), lookup, published.length);
  };

  root.addEventListener('change', (event) => {
    if (!(event.target.name in filters)) return;
    filters[event.target.name] = event.target.value;
    renderList();
  });

  root.addEventListener('click', (event) => {
    const row = event.target.closest('[data-publication-id]');
    if (!row) return;
    const publication = publicationsById.get(row.dataset.publicationId);
    openPublicationForm({
      publication,
      contentItems: publication.contentIds.map((id) => lookup.contentById.get(id)),
      projectName: lookup.projectNames.get(publication.projectId),
      members: library.members,
      onSaved: () => renderHistory(container, filters),
    });
  });

  renderList();
}

function renderMonths(months, lookup, totalCount) {
  if (totalCount === 0) {
    return '<p class="empty-state">Todavía no hay publicaciones marcadas como publicadas. Márcalas desde el Planificador o desde Hoy.</p>';
  }
  if (months.length === 0) return '<p class="empty-state">Ninguna publicación coincide con el filtro.</p>';

  return months
    .map(({ monthDate, publications }) => {
      const title = formatMonthYear(monthDate);
      return `
        <section class="history__month">
          <h2 class="history__month-title">${escapeHtml(title.charAt(0).toUpperCase() + title.slice(1))}
            <span class="history__count">${publications.length} ${publications.length === 1 ? 'publicación' : 'publicaciones'}</span>
          </h2>
          <ul class="history__list">${publications.map((publication) => renderRow(publication, lookup)).join('')}</ul>
        </section>`;
    })
    .join('');
}

function renderRow(publication, lookup) {
  const contentItems = publication.contentIds.map((id) => lookup.contentById.get(id));
  const firstPiece = contentItems[0];
  const extraFiles = contentItems.length - 1;
  const platform = PLATFORMS[publication.platform];
  const date = publicationDate(publication);
  const caption = publication.caption.length > CAPTION_PREVIEW_LENGTH ? `${publication.caption.slice(0, CAPTION_PREVIEW_LENGTH)}…` : publication.caption;
  const context = [lookup.projectNames.get(publication.projectId), songLabel(firstPiece)].filter(Boolean).join(' · ');

  return `
    <li class="history-row platform-accent--${publication.platform.toLowerCase()}">
      <button type="button" class="history-row__main" data-publication-id="${escapeHtml(publication.id)}">
        <span class="history-row__when">
          <span class="history-row__date">${formatDayMonth(date)}</span>
          <span class="history-row__time">${formatTime(date)}</span>
        </span>
        <span class="history-row__body">
          <span class="history-row__top">
            <span class="history-row__platform">${escapeHtml(platform?.name ?? publication.platform)} · ${escapeHtml(platform?.formats[publication.format] ?? publication.format)}</span>
            <span class="history-row__context">${escapeHtml(context)}</span>
          </span>
          <span class="history-row__name">${escapeHtml(firstPiece?.name ?? 'Pieza no encontrada')}${extraFiles > 0 ? ` <span class="pub-card__more">+${extraFiles}</span>` : ''}</span>
          ${caption ? `<span class="history-row__caption">${escapeHtml(caption)}</span>` : ''}
        </span>
      </button>
      ${
        publication.publicationUrl
          ? `<a class="history-row__link" href="${escapeHtml(publication.publicationUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Ver publicación">↗</a>`
          : '<span class="history-row__link is-empty" title="Sin enlace al post">—</span>'
      }
    </li>`;
}
