import { describeFirestoreError } from '../../firebase/firestore.js';
import { CONTENT_STATUS, CONTENT_TYPE_LABELS, songLabel } from '../../utils/constants.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { loadDashboardData } from './dashboard-service.js';

const LIST_LIMIT = 8;

export async function render(container) {
  try {
    const { projects, content } = await loadDashboardData();
    renderDashboard(container, buildSummary(projects, content));
  } catch (error) {
    console.error('Loading dashboard failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

// ---------- Data shaping (pure) ----------

// Active projects = folders currently in Drive. Available content = "Por publicar" and still in Drive.
function buildSummary(projects, content) {
  const activeProjects = projects.filter((project) => project.inDrive).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const byProjectThenFile = (a, b) =>
    (projectNames.get(a.projectId) ?? '').localeCompare(projectNames.get(b.projectId) ?? '', 'es') ||
    a.fileName.localeCompare(b.fileName, 'es');

  const available = content
    .filter((item) => item.status === CONTENT_STATUS.PENDING && item.inDrive)
    .sort(byProjectThenFile);
  const published = content
    .filter((item) => item.status === CONTENT_STATUS.PUBLISHED)
    .sort(byProjectThenFile);

  const countsByProject = new Map(activeProjects.map((project) => [project.id, { available: 0, published: 0 }]));
  available.forEach((item) => countsByProject.get(item.projectId) && (countsByProject.get(item.projectId).available += 1));
  published.forEach((item) => countsByProject.get(item.projectId) && (countsByProject.get(item.projectId).published += 1));

  return { activeProjects, available, published, projectNames, countsByProject };
}

// ---------- Rendering ----------

function renderStatCards({ activeProjects, available, published }) {
  const cards = [
    { modifier: 'projects', label: 'Proyectos activos', value: activeProjects.length, hint: 'Carpetas en Drive' },
    { modifier: 'content', label: 'Contenido disponible', value: available.length, hint: 'Por publicar' },
    { modifier: 'published', label: 'Publicadas', value: published.length, hint: 'Marcadas como publicado' },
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
          <h2 class="card__title">Publicadas</h2>
          <span class="card__meta">${summary.published.length}</span>
        </header>
        ${renderContentPanel(summary.published, summary.projectNames, 'Todavía no hay contenido marcado como publicado.')}
      </section>
    </div>
  `;
}
