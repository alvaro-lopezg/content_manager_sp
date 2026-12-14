// "Hoy" view: what has to be published today, built for the phone.
// Each card opens the file in Drive, copies the caption and marks the publication as published.
import { describeFirestoreError } from '../../firebase/firestore.js';
import { formatTime, formatDayMonth, formatLongDate, startOfDay, addDays } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { PLATFORMS, PUBLICATION_STATUS, CONTENT_TYPE_LABELS, songLabel } from '../../utils/constants.js';
import { notify } from '../../components/notifications.js';
import { loadLibrary, listPublicationsBetween, listScheduled, updatePublication, migrateLegacyPublications, PublicationValidationError } from './publication-service.js';
import { buildCopyText, selectTodayPublications, markPublishedInput } from './publication-model.js';
import { needsCalendarToken, syncCalendarAndReport } from './publication-form.js';
import { requestCalendarAccessToken } from '../../firebase/auth.js';

const DRIVE_URL_PATTERN = /^https:\/\/(drive|docs)\.google\.com\//;

export async function render(container) {
  try {
    await renderToday(container);
  } catch (error) {
    console.error('Loading today view failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

async function renderToday(container) {
  const now = new Date();
  const dayStart = startOfDay(now);
  await migrateLegacyPublications();
  const [library, todays, scheduled] = await Promise.all([
    loadLibrary(),
    listPublicationsBetween(dayStart, addDays(dayStart, 1)),
    listScheduled(),
  ]);

  const publicationsById = new Map([...scheduled, ...todays].map((publication) => [publication.id, publication]));
  const { overdue, today } = selectTodayPublications([...publicationsById.values()], now);
  const lookup = {
    contentById: new Map(library.content.map((item) => [item.id, item])),
    projectNames: new Map(library.projects.map((project) => [project.id, project.name])),
  };
  const pendingToday = today.filter((publication) => publication.status !== PUBLICATION_STATUS.PUBLISHED).length;
  const title = formatLongDate(now);

  // Fresh root on every refresh, so listeners never pile up.
  const root = document.createElement('div');
  root.className = 'today';
  root.innerHTML = `
    <header class="page-header">
      <div>
        <h1>Hoy</h1>
        <p class="page-subtitle">${escapeHtml(title.charAt(0).toUpperCase() + title.slice(1))} · ${pendingToday} por publicar</p>
      </div>
      <a class="button button--ghost" href="#/planner">Ver calendario</a>
    </header>
    ${overdue.length ? renderSection('Atrasadas', overdue, lookup, { overdue: true }) : ''}
    ${
      today.length
        ? renderSection('Para hoy', today, lookup)
        : '<p class="empty-state today__empty">No hay nada programado para hoy.</p>'
    }`;
  container.replaceChildren(root);

  root.addEventListener('click', (event) => handleClick(event, publicationsById));
  root.addEventListener('submit', (event) => handleSubmit(event, publicationsById, lookup, () => renderToday(container)));
}

function renderSection(heading, publications, lookup, options = {}) {
  return `
    <section class="today__section">
      <h2 class="today__heading">${heading} <span class="today__count">${publications.length}</span></h2>
      <div class="today__list">${publications.map((publication) => renderCard(publication, lookup, options)).join('')}</div>
    </section>`;
}

function renderCard(publication, lookup, { overdue = false } = {}) {
  const contentItems = publication.contentIds.map((id) => lookup.contentById.get(id));
  const contentItem = contentItems[0];
  const isCarousel = contentItems.length > 1;
  const platform = PLATFORMS[publication.platform];
  const formatLabel = platform?.formats[publication.format] ?? publication.format;
  const isPublished = publication.status === PUBLICATION_STATUS.PUBLISHED;
  const when = overdue ? `${formatDayMonth(publication.scheduledAt)} · ${formatTime(publication.scheduledAt)}` : formatTime(publication.scheduledAt);
  const copyText = buildCopyText(publication);
  const id = escapeHtml(publication.id);

  return `
    <article class="today-card platform-accent--${publication.platform.toLowerCase()} ${isPublished ? 'is-done' : ''}" data-publication-id="${id}">
      <header class="today-card__top">
        <span class="today-card__time">${when}</span>
        <span class="today-card__platform">${escapeHtml(platform?.name ?? publication.platform)} · ${escapeHtml(formatLabel)}</span>
        ${isPublished ? '<span class="badge badge--published">Publicada</span>' : ''}
        ${overdue ? '<span class="badge badge--cancelled">Atrasada</span>' : ''}
      </header>
      <h3 class="today-card__name">${escapeHtml(contentItem?.name ?? 'Pieza no encontrada')}${isCarousel ? ` <span class="today-card__more">+${contentItems.length - 1}</span>` : ''}</h3>
      <p class="today-card__project">${escapeHtml([lookup.projectNames.get(publication.projectId), songLabel(contentItem)].filter(Boolean).join(' · '))}${
        isCarousel
          ? ` · Carrusel de ${contentItems.length} archivos`
          : contentItem
            ? ` · ${escapeHtml(CONTENT_TYPE_LABELS[contentItem.type] ?? contentItem.type)}`
            : ''
      }</p>
      ${isPublished ? '' : renderFiles(contentItems)}
      ${copyText ? `<p class="today-card__caption">${escapeHtml(copyText)}</p>` : '<p class="today-card__caption is-empty">Sin caption.</p>'}
      ${
        isPublished
          ? publication.publicationUrl
            ? `<a class="button button--ghost today-card__wide" href="${escapeHtml(publication.publicationUrl)}" target="_blank" rel="noopener">Ver publicación</a>`
            : ''
          : `
        <div class="today-card__actions">
          ${!isCarousel && driveUrlOf(contentItem) ? `<a class="button button--ghost" href="${escapeHtml(driveUrlOf(contentItem))}" target="_blank" rel="noopener">Abrir en Drive</a>` : ''}
          ${copyText ? '<button type="button" class="button button--ghost" data-copy>Copiar caption</button>' : ''}
          <button type="button" class="button button--primary" data-mark-published>Marcar publicada</button>
        </div>
        <form class="today-card__publish" data-publish-form hidden novalidate>
          <label class="form__label" for="url-${id}">Enlace del post <span class="form__optional">(opcional)</span></label>
          <input class="form__input" id="url-${id}" name="publicationUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://www.instagram.com/p/…">
          <p class="form__error" data-error hidden></p>
          <div class="today-card__actions">
            <button type="button" class="button button--ghost" data-cancel-publish>Cancelar</button>
            <button type="submit" class="button button--primary">Guardar como publicada</button>
          </div>
        </form>`
      }
    </article>`;
}

function driveUrlOf(contentItem) {
  return contentItem && DRIVE_URL_PATTERN.test(contentItem.driveUrl) ? contentItem.driveUrl : null;
}

// Carousel: every file in order, each with its own Drive link to download it on the phone.
function renderFiles(contentItems) {
  if (contentItems.length < 2) return '';
  const rows = contentItems
    .map((item, index) => {
      const url = driveUrlOf(item);
      const name = escapeHtml(item?.name ?? 'Pieza no encontrada');
      return `
        <li class="today-files__item">
          <span class="today-files__position">${index + 1}</span>
          ${url ? `<a class="today-files__link" href="${escapeHtml(url)}" target="_blank" rel="noopener">${name}</a>` : `<span>${name}</span>`}
        </li>`;
    })
    .join('');
  return `<ol class="today-files">${rows}</ol>`;
}

async function handleClick(event, publicationsById) {
  const card = event.target.closest('[data-publication-id]');
  if (!card) return;
  const publication = publicationsById.get(card.dataset.publicationId);

  if (event.target.closest('[data-copy]')) {
    await copyToClipboard(buildCopyText(publication));
  } else if (event.target.closest('[data-mark-published]')) {
    togglePublishForm(card, true);
  } else if (event.target.closest('[data-cancel-publish]')) {
    togglePublishForm(card, false);
  }
}

function togglePublishForm(card, isOpen) {
  card.querySelector('[data-mark-published]').closest('.today-card__actions').hidden = isOpen;
  const form = card.querySelector('[data-publish-form]');
  form.hidden = !isOpen;
  if (isOpen) form.elements.publicationUrl.focus();
}

async function handleSubmit(event, publicationsById, lookup, refresh) {
  const form = event.target.closest('[data-publish-form]');
  if (!form) return;
  event.preventDefault();

  const card = form.closest('[data-publication-id]');
  const publication = publicationsById.get(card.dataset.publicationId);
  const errorElement = form.querySelector('[data-error]');
  const submitButton = form.querySelector('[type="submit"]');
  errorElement.hidden = true;
  submitButton.disabled = true;
  // The Calendar event title gets a ✅; ask for the permission while still inside the user's click.
  const markedPublished = { ...publication, status: PUBLICATION_STATUS.PUBLISHED };
  const tokenPromise = needsCalendarToken(markedPublished) ? requestCalendarAccessToken() : null;
  tokenPromise?.catch(() => {});

  try {
    const { contentStatusChange, publication: saved } = await updatePublication(
      publication,
      markPublishedInput(publication, form.elements.publicationUrl.value),
    );
    const calendarProblems = await syncCalendarAndReport(
      [saved],
      (item) => {
        const contentItems = item.contentIds.map((id) => lookup.contentById.get(id));
        return { contentItems, projectName: lookup.projectNames.get(item.projectId) ?? '', songText: songLabel(contentItems[0]) };
      },
      tokenPromise,
    );
    const message = contentStatusChange ? 'Publicada. La pieza quedó como Publicado en el Inventario.' : 'Publicada.';
    if (calendarProblems.length) notify(`${message} Pero Google Calendar no se actualizó: ${calendarProblems.join(' ')}`, 'error');
    else notify(message);
    await refresh();
  } catch (error) {
    submitButton.disabled = false;
    if (error instanceof PublicationValidationError) {
      errorElement.textContent = Object.values(error.fieldErrors).join(' ');
      errorElement.hidden = false;
    } else {
      console.error('Marking publication as published failed:', error);
      notify(describeFirestoreError(error), 'error');
    }
  }
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify('Caption copiado.');
  } catch (error) {
    console.error('Clipboard write failed:', error);
    notify('No se pudo copiar. Mantén presionado el texto para copiarlo a mano.', 'error');
  }
}
