// Pure data shaping for the dashboard. No Firestore access, so it can be tested with Node.
import { CONTENT_STATUS, PUBLICATION_STATUS } from '../../utils/constants.js';

export const LIST_LIMIT = 8;

// Active projects = folders currently in Drive. Available content = "Por publicar" and still in Drive.
export function buildSummary(projects, content) {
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

// Posts (publications), not files: published this month, in total, and the most recent ones.
export function buildPublicationSummary(publications, now = new Date()) {
  const dateOf = (publication) => publication.publishedAt ?? publication.scheduledAt ?? null;
  const published = publications
    .filter((publication) => publication.status === PUBLICATION_STATUS.PUBLISHED && dateOf(publication))
    .sort((a, b) => dateOf(b) - dateOf(a));
  const thisMonth = published.filter((publication) => {
    const date = dateOf(publication);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  }).length;
  return { total: published.length, thisMonth, recent: published.slice(0, LIST_LIMIT) };
}
