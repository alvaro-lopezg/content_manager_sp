import { describeFirestoreError } from '../../firebase/firestore.js';
import { addMonths, startOfDay, startOfMonth, isSameMonth, toDateKey, parseDateKey, formatMonthYear } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { loadLibrary, listPublicationsBetween, listDrafts, migrateLegacyPublications } from './publication-service.js';
import { getMonthGridRange, renderMonthGrid, renderDayPanel, renderPublicationCard } from './calendar.js';
import { openScheduleForm, openPublicationForm } from './publication-form.js';

// Routes:
//   #/planner                     current month, today selected
//   #/planner/day/2026-12-09      month of that day, that day selected
//   #/planner/new/<contentId>     today selected, schedule form open for that piece
export async function render(container, route, params = []) {
  const [mode, value] = params;
  const requestedDay = (mode === 'day' || mode === 'week') && parseDateKey(value);
  const selectedDay = startOfDay(requestedDay || new Date());

  if (mode === 'new') {
    // Drop the "new" part so a reload does not reopen the form.
    history.replaceState(null, '', dayHref(selectedDay));
  }

  try {
    await renderPlanner(container, selectedDay, mode === 'new' ? value : null);
  } catch (error) {
    console.error('Loading planner failed:', error);
    container.innerHTML = `<p class="error-state">${escapeHtml(describeFirestoreError(error))}</p>`;
  }
}

function dayHref(day) {
  return `#/planner/day/${toDateKey(day)}`;
}

async function renderPlanner(container, initialDay, contentIdToSchedule = null) {
  const monthDate = startOfMonth(initialDay);
  const { start, end } = getMonthGridRange(monthDate);
  await migrateLegacyPublications();
  const [library, publications, drafts] = await Promise.all([loadLibrary(), listPublicationsBetween(start, end), listDrafts()]);

  const lookup = {
    contentById: new Map(library.content.map((item) => [item.id, item])),
    projectNames: new Map(library.projects.map((project) => [project.id, project.name])),
  };
  // Drafts with a tentative date already show in the calendar.
  const undatedDrafts = drafts.filter((draft) => !draft.scheduledAt);
  const publicationsById = new Map([...publications, ...undatedDrafts].map((publication) => [publication.id, publication]));
  let selectedDay = initialDay;

  // Fresh root on every render so event listeners never pile up across refreshes.
  const root = document.createElement('div');
  container.replaceChildren(root);
  root.innerHTML = `
    <section class="planner__toolbar">
      <div class="planner__nav">
        <a class="button button--ghost button--small" href="${dayHref(addMonths(monthDate, -1))}" aria-label="Mes anterior">◄</a>
        <h2 class="planner__range">${formatMonthYear(monthDate)}</h2>
        <a class="button button--ghost button--small" href="${dayHref(addMonths(monthDate, 1))}" aria-label="Mes siguiente">►</a>
        <a class="button button--ghost button--small" href="#/planner">Hoy</a>
      </div>
    </section>

    <div class="planner__layout">
      <div data-month></div>
      <div data-day-panel></div>
    </div>

    <section class="card planner__drafts">
      <header class="card__header">
        <h2 class="card__title">Borradores sin fecha</h2>
        <span class="card__meta">${undatedDrafts.length}</span>
      </header>
      ${
        undatedDrafts.length
          ? `<div class="planner__drafts-list">${undatedDrafts.map((draft) => renderPublicationCard(draft, lookup, { showTime: false })).join('')}</div>`
          : '<p class="text-muted">No hay borradores. Una publicación sin fecha queda aquí.</p>'
      }
    </section>`;

  const monthElement = root.querySelector('[data-month]');
  const dayPanelElement = root.querySelector('[data-day-panel]');

  const refreshOn = (day) => renderPlanner(container, startOfDay(day));

  const openSchedule = (options = {}) =>
    openScheduleForm({
      library,
      date: selectedDay,
      ...options,
      onSaved: (scheduledAt) => {
        const targetDay = scheduledAt ?? selectedDay;
        if (isSameMonth(targetDay, monthDate)) {
          history.replaceState(null, '', dayHref(targetDay));
          refreshOn(targetDay);
        } else {
          window.location.hash = dayHref(targetDay);
        }
      },
    });

  const openPublication = (publicationId) => {
    const publication = publicationsById.get(publicationId);
    if (!publication) return;
    openPublicationForm({
      publication,
      contentItems: publication.contentIds.map((id) => lookup.contentById.get(id)),
      projectName: lookup.projectNames.get(publication.projectId),
      members: library.members,
      onSaved: () => refreshOn(selectedDay),
    });
  };

  const renderSelection = () => {
    monthElement.innerHTML = renderMonthGrid({ monthDate, publications, selectedDay });
    dayPanelElement.innerHTML = renderDayPanel({ day: selectedDay, publications, lookup });
    dayPanelElement.querySelector('[data-schedule-day]').addEventListener('click', () => openSchedule());
  };

  // Clicking a day of this month selects it without reloading; a day of another month opens that month.
  monthElement.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-day]');
    if (!cell) return;
    const day = parseDateKey(cell.dataset.day);
    if (!isSameMonth(day, monthDate)) {
      window.location.hash = dayHref(day);
      return;
    }
    selectedDay = day;
    history.replaceState(null, '', dayHref(day));
    renderSelection();
  });

  // Publication cards live in the day panel and in the drafts list.
  root.addEventListener('click', (event) => {
    const card = event.target.closest('[data-publication-id]');
    if (card) openPublication(card.dataset.publicationId);
  });

  renderSelection();
  if (contentIdToSchedule) openSchedule({ contentId: contentIdToSchedule });
}
