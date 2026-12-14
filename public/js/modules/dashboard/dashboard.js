import { describeFirestoreError } from '../../firebase/firestore.js';
import { CONTENT_TYPE_LABELS, PLATFORMS, songLabel } from '../../utils/constants.js';
import { formatDayMonth } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { loadDashboardData } from './dashboard-service.js';
import { buildSummary, buildPublicationSummary, LIST_LIMIT } from './dashboard-model.js';

export async function render(container) {
  try {
    const { projects, content, publications } = await loadDashboardData();
    renderDashboard(container, {
      ...buildSummary(projects, content),
      posts: buildPublicationSummary(publications),
      contentById: new Map(content.map((item) => [item.id, item])),
    });
  } catch (error) {
    console.error('Loading dashboard failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

// ---------- Rendering ----------

function renderStatCards({ activeProjects, available, published, posts }) {
  const cards = [
    { modifier: 'projects', label: 'Proyectos activos', value: activeProjects.length, hint: 'Carpetas en Drive' },
    { modifier: 'content', label: 'Contenido disponible', value: available.length, hint: 'Piezas por publicar' },
    { modifier: 'published', label: 'Piezas publicadas', value: published.length, hint: 'Archivos ya usados' },
    { modifier: 'posts', label: 'Publicaciones', value: posts.thisMonth, hint: `Este mes · ${posts.total} en total` },
  ];
  return cards
    .map(
      (card) => `
      <article class="card stat-card stat-card--${card.modifier}">
        <p class="stat-card__label">${card.label}</p>
        <p class="stat-card__value">${card.value}</p>
        <p class="stat-card__hint">${card.hint}</p>
      </article>`,
    )
    .join('');
}

function renderMoreLink(total) {
  return total > LIST_LIMIT
    ? `<p class="dashboard-list__more">y ${total - LIST_LIMIT} más · <a href="#/inventory">Ver en Inventario</a></p>`
    : '';
}

function renderProjectsPanel({ activeProjects, countsByProject }) {
  if (activeProjects.length === 0) {
    return '<p class="empty-state">No hay proyectos. Sincroniza Drive desde el <a href="#/inventory">Inventario</a>.</p>';
  }
  const rows = activeProjects
    .slice(0, LIST_LIMIT)
    .map((project) => {
      const counts = countsByProject.get(project.id);
      return `
        <li>
          <a class="dashboard-list__item" href="#/inventory/${encodeURIComponent(project.id)}">
            <span class="dashboard-list__text">
              <span class="table__primary">${escapeHtml(project.name)}</span>
              <span class="table__secondary mono">${escapeHtml(project.code)}</span>
            </span>
            <span class="dashboard-list__meta">
              <span class="status-count status-count--pending"><strong>${counts.available}</strong> por publicar</span>
              <span class="status-count status-count--published"><strong>${counts.published}</strong> publicadas</span>
            </span>
          </a>
        </li>`;
    })
    .join('');
  return `<ul class="dashboard-list">${rows}</ul>${renderMoreLink(activeProjects.length)}`;
}

function renderContentPanel(items, projectNames, emptyMessage) {
  if (items.length === 0) return `<p class="empty-state">${emptyMessage}</p>`;
  const rows = items
    .slice(0, LIST_LIMIT)
    .map(
      (item) => `
        <li>
          <a class="dashboard-list__item" href="#/inventory/${encodeURIComponent(item.projectId)}${item.songCode ? `/${encodeURIComponent(item.songCode)}` : ''}">
            <span class="dashboard-list__text">
              <span class="table__primary">${escapeHtml(item.name)}</span>
              <span class="table__secondary">${escapeHtml([projectNames.get(item.projectId) ?? '—', songLabel(item), CONTENT_TYPE_LABELS[item.type] ?? item.type].filter(Boolean).join(' · '))}</span>
            </span>
          </a>
        </li>`,
    )
    .join('');
  return `<ul class="dashboard-list">${rows}</ul>${renderMoreLink(items.length)}`;
}

function renderPostsPanel({ posts, contentById, projectNames }) {
  if (posts.total === 0) return '<p class="empty-state">Todavía no hay publicaciones marcadas como publicadas.</p>';
  const rows = posts.recent
    .map((publication) => {
      const firstPiece = contentById.get(publication.contentIds[0]);
      const extraFiles = publication.contentIds.length - 1;
      const platform = PLATFORMS[publication.platform];
      const date = publication.publishedAt ?? publication.scheduledAt;
      return `
        <li>
          <a class="dashboard-list__item platform-accent--${publication.platform.toLowerCase()}" href="#/history">
            <span class="dashboard-list__text">
              <span class="table__primary">${escapeHtml(firstPiece?.name ?? 'Pieza no encontrada')}${extraFiles > 0 ? ` +${extraFiles}` : ''}</span>
              <span class="table__secondary">${escapeHtml([projectNames.get(publication.projectId), songLabel(firstPiece)].filter(Boolean).join(' · '))}</span>
            </span>
            <span class="dashboard-list__meta">
              <span class="dashboard-post__platform">${escapeHtml(platform?.name ?? publication.platform)} · ${escapeHtml(platform?.formats[publication.format] ?? publication.format)}</span>
              <span class="dashboard-post__date">${formatDayMonth(date)}</span>
            </span>
          </a>
        </li>`;
    })
    .join('');
  const more = posts.total > LIST_LIMIT ? `y ${posts.total - LIST_LIMIT} más · ` : '';
  return `<ul class="dashboard-list">${rows}</ul><p class="dashboard-list__more">${more}<a href="#/history">Ver historial</a></p>`;
}

function renderDashboard(container, summary) {
  container.innerHTML = `
    <section class="page-header">
      <p class="page-subtitle">Resumen del contenido de Soul in Pill en Drive.</p>
    </section>

    <section class="stats-grid">${renderStatCards(summary)}</section>

    <div class="dashboard-grid">
      <section class="card">
        <header class="card__header">
          <h2 class="card__title">Proyectos activos</h2>
          <span class="card__meta">${summary.activeProjects.length}</span>
        </header>
        ${renderProjectsPanel(summary)}
      </section>

      <section class="card">
        <header class="card__header">
          <h2 class="card__title">Contenido disponible</h2>
          <span class="card__meta">${summary.available.length} por publicar</span>
        </header>
        ${renderContentPanel(summary.available, summary.projectNames, 'No hay contenido por publicar.')}
      </section>

      <section class="card">
        <header class="card__header">
          <h2 class="card__title">Piezas publicadas</h2>
          <span class="card__meta">${summary.published.length}</span>
        </header>
        ${renderContentPanel(summary.published, summary.projectNames, 'Todavía no hay contenido marcado como publicado.')}
      </section>

      <section class="card">
        <header class="card__header">
          <h2 class="card__title">Últimas publicaciones</h2>
          <span class="card__meta">${summary.posts.total}</span>
        </header>
        ${renderPostsPanel(summary)}
      </section>
    </div>
  `;
}
