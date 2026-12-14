// Month grid + selected-day panel (pure: returns HTML strings).
import { PLATFORMS, PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS, songLabel } from '../../utils/constants.js';
import {
  addDays,
  startOfWeek,
  startOfMonth,
  addMonths,
  isSameDay,
  isSameMonth,
  formatTime,
  formatLongDate,
  toDateKey,
} from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MAX_DOTS = 4;

// Grid covers whole weeks (Monday to Sunday) around the month: [start, end).
export function getMonthGridRange(monthDate) {
  const start = startOfWeek(startOfMonth(monthDate));
  const end = addDays(startOfWeek(addDays(addMonths(monthDate, 1), -1)), 7);
  return { start, end };
}

export function publicationsOnDay(publications, day) {
  return publications
    .filter((publication) => publication.scheduledAt && isSameDay(publication.scheduledAt, day))
    .sort((a, b) => a.scheduledAt - b.scheduledAt);
}

// ---------- Month grid ----------

export function renderMonthGrid({ monthDate, publications, selectedDay, today = new Date() }) {
  const { start, end } = getMonthGridRange(monthDate);
  const cells = [];

  for (let day = start; day < end; day = addDays(day, 1)) {
    const active = publicationsOnDay(publications, day).filter((publication) => publication.status !== PUBLICATION_STATUS.CANCELLED);
    const classes = [
      'month__day',
      !isSameMonth(day, monthDate) && 'is-outside',
      isSameDay(day, today) && 'is-today',
      selectedDay && isSameDay(day, selectedDay) && 'is-selected',
    ]
      .filter(Boolean)
      .join(' ');
    const dots = active
      .slice(0, MAX_DOTS)
      .map((publication) => `<span class="month__dot platform-accent--${publication.platform.toLowerCase()}"></span>`)
      .join('');
    const extra = active.length > MAX_DOTS ? `<span class="month__more">+${active.length - MAX_DOTS}</span>` : '';

    cells.push(`
      <button type="button" class="${classes}" data-day="${toDateKey(day)}"
              aria-label="${escapeHtml(formatLongDate(day))}: ${active.length} publicaciones"
              aria-pressed="${Boolean(selectedDay && isSameDay(day, selectedDay))}">
        <span class="month__number">${day.getDate()}</span>
        <span class="month__dots">${dots}${extra}</span>
      </button>`);
  }

  return `
    <div class="month">
      ${WEEKDAY_HEADERS.map((label) => `<span class="month__weekday">${label}</span>`).join('')}
      ${cells.join('')}
    </div>`;
}

// ---------- Publication card ----------

// lookup: { contentById: Map, projectNames: Map }
export function renderPublicationCard(publication, lookup, { showTime = true } = {}) {
  const contentItem = lookup.contentById.get(publication.contentIds[0]);
  const extraFiles = publication.contentIds.length - 1;
  const platform = PLATFORMS[publication.platform];
  const formatLabel = platform?.formats[publication.format] ?? publication.format;
  const statusBadge =
    publication.status === PUBLICATION_STATUS.SCHEDULED
      ? ''
      : `<span class="badge badge--${publication.status.toLowerCase()}">${PUBLICATION_STATUS_LABELS[publication.status]}</span>`;

  return `
    <button type="button"
            class="pub-card pub-card--${publication.status.toLowerCase()} platform-accent--${publication.platform.toLowerCase()}"
            data-publication-id="${escapeHtml(publication.id)}">
      <span class="pub-card__top">
        ${showTime && publication.scheduledAt ? `<span class="pub-card__time">${formatTime(publication.scheduledAt)}</span>` : ''}
        <span class="pub-card__platform">${escapeHtml(platform?.name ?? publication.platform)} · ${escapeHtml(formatLabel)}</span>
        ${statusBadge}
      </span>
      <span class="pub-card__name">${escapeHtml(contentItem?.name ?? 'Pieza no encontrada')}${extraFiles > 0 ? ` <span class="pub-card__more">+${extraFiles}</span>` : ''}</span>
      <span class="pub-card__project">${escapeHtml([lookup.projectNames.get(publication.projectId), songLabel(contentItem)].filter(Boolean).join(' · '))}</span>
      ${publication.caption ? `<span class="pub-card__caption">${escapeHtml(publication.caption)}</span>` : ''}
    </button>`;
}

// ---------- Selected day ----------

export function renderDayPanel({ day, publications, lookup }) {
  const dayPublications = publicationsOnDay(publications, day);
  const title = formatLongDate(day);

  return `
    <section class="card day-panel">
      <header class="day-panel__header">
        <h2 class="day-panel__title">${title.charAt(0).toUpperCase() + title.slice(1)}</h2>
        <button type="button" class="button button--primary" data-schedule-day>+ Programar este día</button>
      </header>
      ${
        dayPublications.length
          ? `<div class="day-panel__list">${dayPublications.map((publication) => renderPublicationCard(publication, lookup)).join('')}</div>`
          : '<p class="day-panel__empty">Nada programado este día.</p>'
      }
    </section>`;
}
