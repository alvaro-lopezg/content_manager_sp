import { openModal } from '../../components/modal.js';
import { notify } from '../../components/notifications.js';
import { describeFirestoreError } from '../../firebase/firestore.js';
import { PLATFORMS, PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS, CONTENT_STATUS_LABELS, CONTENT_TYPE_LABELS, songLabel } from '../../utils/constants.js';
import { toDateKey, toTimeKey, parseDateKey } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { requestCalendarAccessToken, clearCalendarAccessToken, describeCalendarAuthError, currentUserEmail } from '../../firebase/auth.js';
import { describeCalendarError, isCalendarAuthExpired, CalendarApiError } from '../../calendar/calendar-api.js';
import { createPublications, updatePublication, deletePublication, syncCalendarEvent, PublicationValidationError } from './publication-service.js';
import { isSchedulable, validateContentSelection, formatsForFileCount, parseNotifyEmails, calendarAction, PUBLICATION_LIMITS } from './publication-model.js';

const DEFAULT_TIME = '19:00';
const LAST_INVITEES_KEY = 'soulInPill.lastInvitees';

// ---------- Google Calendar invitations ----------

function projectNamesOf(library) {
  return new Map(library.projects.map((project) => [project.id, project.name]));
}

function rememberedInvitees(members) {
  try {
    const stored = JSON.parse(localStorage.getItem(LAST_INVITEES_KEY));
    if (Array.isArray(stored)) return stored;
  } catch {
    // Nothing stored yet.
  }
  return members.map((member) => member.email); // first time: everyone
}

function rememberInvitees(emails) {
  localStorage.setItem(LAST_INVITEES_KEY, JSON.stringify(emails));
}

function renderNotifyFields(members, selectedEmails) {
  const memberEmails = new Set(members.map((member) => member.email));
  const extraEmails = selectedEmails.filter((email) => !memberEmails.has(email));
  const checkboxes = members
    .map(
      (member) => `
        <label class="notify__member">
          <input type="checkbox" name="notify" value="${escapeHtml(member.email)}" ${selectedEmails.includes(member.email) ? 'checked' : ''}>
          <span>${escapeHtml(member.name)}</span>
          <span class="notify__email">${escapeHtml(member.email)}</span>
        </label>`,
    )
    .join('');
  return `
    <fieldset class="form__field notify">
      <legend class="form__label">Avisar a (Google Calendar) <span class="form__optional">(opcional)</span></legend>
      <div class="notify__members">${checkboxes}</div>
      <input class="form__input" name="notifyExtra" autocomplete="off" inputmode="email"
             placeholder="Otros correos, separados por coma" value="${escapeHtml(extraEmails.join(', '))}">
      <p class="form__hint">Se crea un evento en tu Google Calendar y se invita a estas personas. Sin fecha o sin invitados, no hay evento.</p>
      <p class="form__error" data-error-for="notify"></p>
    </fieldset>`;
}

function readNotifyEmails(form) {
  const selected = [...form.querySelectorAll('input[name="notify"]:checked')].map((checkbox) => checkbox.value);
  return parseNotifyEmails(selected, form.elements.notifyExtra.value);
}

// Starts the Calendar permission request. Must run in the click/submit handler before any await.
function startCalendarToken() {
  const tokenPromise = requestCalendarAccessToken();
  tokenPromise.catch(() => {}); // handled where it is awaited
  return tokenPromise;
}

// Whether saving this publication needs the Calendar permission of the current user.
export function needsCalendarToken(publication, { deleted = false } = {}) {
  const action = calendarAction(publication, { deleted });
  if (action === 'none') return false;
  return action === 'create' || !publication.calendarOwner || publication.calendarOwner === currentUserEmail();
}

/**
 * Updates Google Calendar after publications were saved or deleted. Calendar problems never undo the save:
 * they are returned as messages to show.
 * contextFor(publication) -> { contentItems, projectName, songText }
 */
export async function syncCalendarAndReport(publications, contextFor, tokenPromise, { deleted = false } = {}) {
  const problems = new Set();
  if (!tokenPromise && publications.every((publication) => calendarAction(publication, { deleted }) === 'none')) return [];
  for (const publication of publications) {
    try {
      const result = await syncCalendarEvent(publication, { deleted, context: contextFor(publication), tokenPromise });
      if (result.status === 'not-owner') {
        problems.add(`La invitación de Google Calendar la creó ${result.owner}; solo esa persona puede actualizarla.`);
      }
    } catch (error) {
      console.error('Google Calendar update failed:', error);
      if (isCalendarAuthExpired(error)) clearCalendarAccessToken();
      problems.add(error instanceof CalendarApiError || error instanceof TypeError ? describeCalendarError(error) : describeCalendarAuthError(error));
    }
  }
  return [...problems];
}

function calendarContextFor(contentById, projectNames) {
  return (publication) => {
    const contentItems = publication.contentIds.map((id) => contentById.get(id));
    return { contentItems, projectName: projectNames.get(publication.projectId) ?? '', songText: songLabel(contentItems[0]) };
  };
}

function renderCalendarStatus(publication) {
  if (publication.calendarEventId && publication.calendarOwner && publication.calendarOwner !== currentUserEmail()) {
    return `<p class="form__hint calendar-status">📅 La invitación de Google Calendar la creó ${escapeHtml(publication.calendarOwner)}. Tus cambios se guardan aquí, pero solo esa persona puede actualizar el evento.</p>`;
  }
  if (publication.calendarEventId) return '<p class="form__hint calendar-status">📅 En Google Calendar. Los cambios que guardes se envían a los invitados.</p>';
  if (calendarAction(publication) === 'create') {
    return '<p class="form__hint calendar-status calendar-status--missing">📅 Aún no está en Google Calendar. Al guardar se vuelve a intentar.</p>';
  }
  return '';
}

function notifySaved(message, calendarProblems) {
  if (calendarProblems.length) notify(`${message} Pero Google Calendar no se actualizó: ${calendarProblems.join(' ')}`, 'error');
  else notify(message);
}

// ---------- Shared pieces ----------

function formatOptions(platformCode, selectedFormat, fileCount = 1) {
  const usable = formatsForFileCount(platformCode, fileCount);
  return Object.entries(PLATFORMS[platformCode].formats)
    .filter(([value]) => usable.includes(value))
    .map(([value, label]) => `<option value="${value}" ${value === selectedFormat ? 'selected' : ''}>${label}</option>`)
    .join('');
}

function renderPieceList(contentItems) {
  if (contentItems.length < 2) return '';
  const rows = contentItems.map((item) => `<li>${escapeHtml(item?.name ?? 'Pieza no encontrada')}</li>`).join('');
  return `<div class="form__field"><p class="form__label">Carrusel de ${contentItems.length} archivos</p><ol class="piece-list">${rows}</ol></div>`;
}

function renderCaptionFields(caption = '', hashtags = []) {
  return `
    <div class="form__field">
      <label class="form__label" for="pub-caption">Caption <span class="form__optional">(opcional)</span></label>
      <textarea class="form__input" id="pub-caption" name="caption" rows="4" maxlength="${PUBLICATION_LIMITS.captionMax}">${escapeHtml(caption)}</textarea>
      <p class="form__error" data-error-for="caption"></p>
    </div>
    <div class="form__field">
      <label class="form__label" for="pub-hashtags">Hashtags <span class="form__optional">(opcional)</span></label>
      <input class="form__input" id="pub-hashtags" name="hashtags" autocomplete="off"
             placeholder="#SoulInPill #UnBolero" value="${escapeHtml(hashtags.join(' '))}">
      <p class="form__hint">Separados por espacio. El # se agrega solo si falta.</p>
      <p class="form__error" data-error-for="hashtags"></p>
    </div>`;
}

function renderDateTimeFields(prefix, label, date, { required = false, hint = '' } = {}) {
  return `
    <div class="form__row" data-group="${prefix}">
      <div class="form__field">
        <label class="form__label" for="${prefix}-date">${label}${required ? '' : ' <span class="form__optional">(opcional)</span>'}</label>
        <input class="form__input" type="date" id="${prefix}-date" name="${prefix}Date" value="${date ? toDateKey(date) : ''}">
      </div>
      <div class="form__field">
        <label class="form__label" for="${prefix}-time">Hora</label>
        <input class="form__input" type="time" id="${prefix}-time" name="${prefix}Time" value="${date ? toTimeKey(date) : DEFAULT_TIME}">
      </div>
    </div>
    ${hint ? `<p class="form__hint">${hint}</p>` : ''}
    <p class="form__error" data-error-for="${prefix}At"></p>`;
}

function readDate(form, prefix) {
  const dateKey = form.elements[`${prefix}Date`]?.value;
  if (!dateKey) return null;
  return parseDateKey(dateKey, form.elements[`${prefix}Time`]?.value || DEFAULT_TIME);
}

function showFieldErrors(form, fieldErrors) {
  form.querySelectorAll('[data-error-for]').forEach((element) => {
    element.textContent = fieldErrors[element.dataset.errorFor] ?? '';
  });
}

async function submitWithErrors(form, action) {
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    return await action();
  } catch (error) {
    if (error instanceof PublicationValidationError) {
      showFieldErrors(form, error.fieldErrors);
    } else {
      console.error('Saving publication failed:', error);
      notify(describeFirestoreError(error), 'error');
    }
    return null;
  } finally {
    submitButton.disabled = false;
  }
}

// ---------- Schedule (create) ----------

function renderPiecePicker(library) {
  return library.projects
    .map((project) => {
      // Album-wide pieces first, then each song in track order.
      const items = library.content
        .filter((item) => item.projectId === project.id && isSchedulable(item))
        .sort((a, b) => a.songCode.localeCompare(b.songCode, 'es', { numeric: true }) || a.fileName.localeCompare(b.fileName, 'es'));
      if (items.length === 0) return '';
      const rows = items
        .map(
          (item, index) => `
            ${item.songCode && item.songCode !== items[index - 1]?.songCode ? `<p class="piece-picker__song">${escapeHtml(songLabel(item))}</p>` : ''}
            <label class="piece-picker__item">
              <input type="checkbox" name="piece" value="${escapeHtml(item.id)}" data-project-id="${escapeHtml(item.projectId)}">
              <span class="piece-picker__name">${escapeHtml(item.name)}</span>
              <span class="piece-picker__meta">${escapeHtml(CONTENT_TYPE_LABELS[item.type] ?? item.type)} · ${CONTENT_STATUS_LABELS[item.status].toLowerCase()}</span>
            </label>`,
        )
        .join('');
      return `<div class="piece-picker__group"><p class="piece-picker__project">${escapeHtml(project.name)}</p>${rows}</div>`;
    })
    .join('');
}

function renderSelectedOrder(selectedItems) {
  if (selectedItems.length < 2) return '';
  const rows = selectedItems
    .map(
      (item, index) => `
        <li class="piece-order__item" data-piece-id="${escapeHtml(item.id)}">
          <span class="piece-order__position">${index + 1}</span>
          <span class="piece-order__name">${escapeHtml(item.name)}</span>
          <button type="button" class="button button--ghost button--small" data-move="-1" aria-label="Subir" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="button button--ghost button--small" data-move="1" aria-label="Bajar" ${index === selectedItems.length - 1 ? 'disabled' : ''}>↓</button>
        </li>`,
    )
    .join('');
  return `<p class="form__label">Orden del carrusel</p><ol class="piece-order">${rows}</ol>`;
}

function renderPlatformTargets() {
  return Object.entries(PLATFORMS)
    .map(
      ([code, platform]) => `
        <div class="target platform-accent--${code.toLowerCase()}" data-platform="${code}">
          <label class="target__toggle">
            <input type="checkbox" name="target" value="${code}">
            <span>${platform.name}</span>
          </label>
          <select class="form__input target__format" name="format-${code}" aria-label="Formato en ${platform.name}" disabled>
            ${formatOptions(code)}
          </select>
        </div>`,
    )
    .join('');
}

// With several pieces only carousel-type formats are usable; a platform without one is turned off.
function applyFileCountToTargets(form, fileCount) {
  for (const target of form.querySelectorAll('[data-platform]')) {
    const platform = target.dataset.platform;
    const checkbox = target.querySelector('input[name="target"]');
    const select = target.querySelector('select');
    const usable = formatsForFileCount(platform, fileCount);
    for (const option of select.options) option.disabled = !usable.includes(option.value);
    if (usable.length === 0) checkbox.checked = false;
    checkbox.disabled = usable.length === 0;
    target.classList.toggle('is-unavailable', usable.length === 0);
    if (!usable.includes(select.value) && usable.length > 0) select.value = usable[0];
    select.disabled = !checkbox.checked;
  }
}

export function openScheduleForm({ library, contentId = '', date = null, onSaved }) {
  const requested = contentId ? library.content.find((item) => item.id === contentId) : null;
  if (contentId && !(requested && isSchedulable(requested))) {
    notify('Esa pieza no se puede programar (está descartada o ya no está en Drive). Elige otra.', 'error');
    contentId = '';
  }
  const picker = renderPiecePicker(library);
  if (!picker) {
    notify('No hay piezas disponibles para programar. Sincroniza Drive desde el Inventario.', 'error');
    return;
  }
  const initialDate = date ? parseDateKey(toDateKey(date), DEFAULT_TIME) : null;
  const contentById = new Map(library.content.map((item) => [item.id, item]));
  let selectedIds = contentId ? [contentId] : [];

  const { element, close } = openModal({
    title: 'Programar publicación',
    bodyHtml: `
      <form class="form" novalidate>
        <fieldset class="form__field">
          <legend class="form__label">Piezas <span class="form__optional" data-piece-count></span></legend>
          <div class="piece-picker">${picker}</div>
          <p class="form__hint">Varias piezas = un carrusel (Instagram y TikTok Carrusel, Facebook Post), hasta ${PUBLICATION_LIMITS.filesMax}, del mismo proyecto.</p>
          <div data-piece-order></div>
          <p class="form__error" data-error-for="content"></p>
        </fieldset>

        <fieldset class="form__field targets">
          <legend class="form__label">Redes y formato</legend>
          <div class="targets__list">${renderPlatformTargets()}</div>
          <p class="form__hint">Se crea una publicación por red. Después puedes ajustar cada una.</p>
          <p class="form__error" data-error-for="targets"></p>
          <p class="form__error" data-error-for="format"></p>
        </fieldset>

        ${renderDateTimeFields('scheduled', 'Fecha', initialDate, { hint: 'Sin fecha queda como borrador.' })}
        ${renderCaptionFields()}
        ${renderNotifyFields(library.members, rememberedInvitees(library.members))}

        <footer class="form__actions">
          <button type="button" class="button button--ghost" data-modal-close>Cancelar</button>
          <button type="submit" class="button button--primary">Programar</button>
        </footer>
      </form>`,
  });

  const form = element.querySelector('form');
  const orderElement = form.querySelector('[data-piece-order]');
  const countElement = form.querySelector('[data-piece-count]');
  const pieceCheckboxes = [...form.querySelectorAll('input[name="piece"]')];

  // Keeps checkboxes, carousel order and network formats in step with the selection.
  const syncSelection = () => {
    const selectedProject = selectedIds.length ? contentById.get(selectedIds[0]).projectId : null;
    const isFull = selectedIds.length >= PUBLICATION_LIMITS.filesMax;
    for (const checkbox of pieceCheckboxes) {
      checkbox.checked = selectedIds.includes(checkbox.value);
      const otherProject = selectedProject && checkbox.dataset.projectId !== selectedProject;
      checkbox.disabled = !checkbox.checked && (otherProject || isFull);
    }
    countElement.textContent = selectedIds.length ? `(${selectedIds.length} elegida${selectedIds.length === 1 ? '' : 's'})` : '';
    orderElement.innerHTML = renderSelectedOrder(selectedIds.map((id) => contentById.get(id)));
    applyFileCountToTargets(form, selectedIds.length);
  };

  form.addEventListener('change', (event) => {
    if (event.target.name === 'piece') {
      const id = event.target.value;
      selectedIds = event.target.checked ? [...selectedIds, id] : selectedIds.filter((selectedId) => selectedId !== id);
      syncSelection();
    } else if (event.target.name === 'target') {
      form.elements[`format-${event.target.value}`].disabled = !event.target.checked;
    }
  });

  orderElement.addEventListener('click', (event) => {
    const button = event.target.closest('[data-move]');
    if (!button) return;
    const index = selectedIds.indexOf(button.closest('[data-piece-id]').dataset.pieceId);
    const newIndex = index + Number(button.dataset.move);
    if (newIndex < 0 || newIndex >= selectedIds.length) return;
    [selectedIds[index], selectedIds[newIndex]] = [selectedIds[newIndex], selectedIds[index]];
    syncSelection();
  });

  syncSelection();
  (pieceCheckboxes.find((checkbox) => checkbox.checked) ?? pieceCheckboxes[0]).focus();
  form.querySelector('input[name="piece"]:checked')?.scrollIntoView({ block: 'nearest' });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const contentItems = selectedIds.map((id) => contentById.get(id));
    const targets = [...form.querySelectorAll('input[name="target"]:checked')].map((checkbox) => ({
      platform: checkbox.value,
      format: form.elements[`format-${checkbox.value}`].value,
    }));
    const dateKey = form.elements.scheduledDate.value;
    const scheduledAt = readDate(form, 'scheduled');

    const invitees = readNotifyEmails(form);

    const fieldErrors = {};
    const selectionError = validateContentSelection(contentItems);
    if (selectionError) fieldErrors.content = selectionError;
    if (targets.length === 0) fieldErrors.targets = 'Elige al menos una red.';
    if (dateKey && !scheduledAt) fieldErrors.scheduledAt = 'La fecha no es válida.';
    if (invitees.error) fieldErrors.notify = invitees.error;
    showFieldErrors(form, fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    // Ask for the Calendar permission now, while we are still inside the user's click.
    const tokenPromise = scheduledAt && invitees.emails.length ? startCalendarToken() : null;

    const created = await submitWithErrors(form, () =>
      createPublications(
        {
          contentItems,
          scheduledAt,
          caption: form.elements.caption.value,
          hashtagsText: form.elements.hashtags.value,
          notifyEmails: invitees.emails,
        },
        targets,
      ),
    );
    if (created) {
      rememberInvitees(invitees.emails);
      close();
      const calendarProblems = tokenPromise
        ? await syncCalendarAndReport(created, calendarContextFor(contentById, projectNamesOf(library)), tokenPromise)
        : [];
      const invited = tokenPromise && !calendarProblems.length ? ' Invitaciones de Calendar enviadas.' : '';
      notifySaved(`${created.length === 1 ? 'Publicación creada.' : `${created.length} publicaciones creadas.`}${invited}`, calendarProblems);
      onSaved(scheduledAt);
    }
  });
}

// ---------- Edit ----------

function renderStatusChoices(currentStatus) {
  return Object.entries(PUBLICATION_STATUS_LABELS)
    .map(
      ([value, label]) => `
        <label class="status-choice status-choice--${value.toLowerCase()}">
          <input type="radio" name="status" value="${value}" ${value === currentStatus ? 'checked' : ''}>
          <span>${label}</span>
        </label>`,
    )
    .join('');
}

// contentItems: the publication's pieces in carousel order (undefined for a piece no longer in the library).
// members: band members that can be invited (library.members).
export function openPublicationForm({ publication, contentItems, projectName, members = [], onSaved }) {
  const fileCount = publication.contentIds.length;
  const calendarContext = () => ({ contentItems, projectName: projectName ?? '', songText: songLabel(contentItems[0]) });
  const platform = PLATFORMS[publication.platform];
  const defaultPublishedAt = publication.publishedAt ?? (publication.scheduledAt && publication.scheduledAt <= new Date() ? publication.scheduledAt : new Date());

  const { element, close } = openModal({
    title: contentItems[0]?.name ?? 'Publicación',
    bodyHtml: `
      <form class="form" novalidate>
        <div class="content-summary">
          <div>
            <p><strong>${escapeHtml(platform?.name ?? publication.platform)}</strong></p>
            <p class="text-muted">${escapeHtml(projectName ?? '')}</p>
          </div>
          <div class="form__field content-summary__format">
            <label class="form__label" for="pub-format">Formato</label>
            <select class="form__input" id="pub-format" name="format">${formatOptions(publication.platform, publication.format, fileCount)}</select>
          </div>
        </div>
        <p class="form__error" data-error-for="format"></p>
        ${renderPieceList(contentItems)}

        <fieldset class="form__field status-choices">
          <legend class="form__label">Estado</legend>
          <div class="status-choices__options status-choices__options--four">${renderStatusChoices(publication.status)}</div>
          <p class="form__error" data-error-for="status"></p>
        </fieldset>

        ${renderDateTimeFields('scheduled', 'Fecha programada', publication.scheduledAt)}

        <div data-published-fields>
          ${renderDateTimeFields('published', 'Publicada el', defaultPublishedAt, { required: true })}
          <div class="form__field">
            <label class="form__label" for="pub-url">Enlace al post <span class="form__optional">(opcional)</span></label>
            <input class="form__input" id="pub-url" name="publicationUrl" type="url" placeholder="https://www.instagram.com/p/..."
                   value="${escapeHtml(publication.publicationUrl ?? '')}" autocomplete="off">
            <p class="form__error" data-error-for="publicationUrl"></p>
          </div>
        </div>

        ${renderCaptionFields(publication.caption, publication.hashtags)}
        ${renderNotifyFields(members, publication.notifyEmails)}
        ${renderCalendarStatus(publication)}

        <div class="delete-confirm" data-delete-confirm hidden>
          <p>Se borrará esta publicación de ${escapeHtml(platform?.name ?? publication.platform)}. No se puede recuperar.${
            publication.status === PUBLICATION_STATUS.PUBLISHED ? ' Si era la única publicada de su pieza, la pieza vuelve a "Por publicar".' : ''
          }</p>
          <div class="delete-confirm__actions">
            <button type="button" class="button button--ghost" data-delete-cancel>No borrar</button>
            <button type="button" class="button button--danger" data-delete-confirm-button>Eliminar publicación</button>
          </div>
        </div>

        <footer class="form__actions" data-form-actions>
          <button type="button" class="button button--ghost button--danger-text form__actions-start" data-delete>Eliminar</button>
          <button type="button" class="button button--ghost" data-modal-close>Cancelar</button>
          <button type="submit" class="button button--primary">Guardar</button>
        </footer>
      </form>`,
  });

  const form = element.querySelector('form');
  const publishedFields = form.querySelector('[data-published-fields]');
  const selectedStatus = () => form.querySelector('input[name="status"]:checked')?.value;
  const togglePublishedFields = () => (publishedFields.hidden = selectedStatus() !== PUBLICATION_STATUS.PUBLISHED);
  form.addEventListener('change', (event) => event.target.name === 'status' && togglePublishedFields());
  togglePublishedFields();
  form.querySelector('input[name="status"]:checked')?.focus();

  // Two-step delete: the first click asks for confirmation inside the form.
  const deleteConfirm = form.querySelector('[data-delete-confirm]');
  const formActions = form.querySelector('[data-form-actions]');
  const showDeleteConfirm = (isVisible) => {
    deleteConfirm.hidden = !isVisible;
    formActions.hidden = isVisible;
    (isVisible ? deleteConfirm.querySelector('[data-delete-cancel]') : formActions.querySelector('[data-delete]')).focus();
  };
  form.querySelector('[data-delete]').addEventListener('click', () => showDeleteConfirm(true));
  form.querySelector('[data-delete-cancel]').addEventListener('click', () => showDeleteConfirm(false));
  form.querySelector('[data-delete-confirm-button]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const tokenPromise = needsCalendarToken(publication, { deleted: true }) ? startCalendarToken() : null;
    try {
      const { contentStatusChange } = await deletePublication(publication);
      close();
      const calendarProblems = await syncCalendarAndReport([publication], calendarContext, tokenPromise, { deleted: true });
      notifySaved(
        contentStatusChange
          ? `Publicación eliminada. La pieza quedó como "${CONTENT_STATUS_LABELS[contentStatusChange]}".`
          : 'Publicación eliminada.',
        calendarProblems,
      );
      onSaved();
    } catch (error) {
      console.error('Deleting publication failed:', error);
      notify(describeFirestoreError(error), 'error');
      button.disabled = false;
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const scheduledDateKey = form.elements.scheduledDate.value;
    const scheduledAt = readDate(form, 'scheduled');
    if (scheduledDateKey && !scheduledAt) {
      showFieldErrors(form, { scheduledAt: 'La fecha no es válida.' });
      return;
    }

    const invitees = readNotifyEmails(form);
    if (invitees.error) {
      showFieldErrors(form, { notify: invitees.error });
      return;
    }
    const status = selectedStatus();
    // Ask for the Calendar permission now, while we are still inside the user's click.
    const tokenPromise = needsCalendarToken({ ...publication, status, scheduledAt, notifyEmails: invitees.emails })
      ? startCalendarToken()
      : null;

    const result = await submitWithErrors(form, () =>
      updatePublication(publication, {
        format: form.elements.format.value,
        status,
        scheduledAt,
        publishedAt: readDate(form, 'published'),
        caption: form.elements.caption.value,
        hashtagsText: form.elements.hashtags.value,
        publicationUrl: form.elements.publicationUrl.value,
        notifyEmails: invitees.emails,
      }),
    );
    if (result) {
      close();
      const calendarProblems = await syncCalendarAndReport([result.publication], calendarContext, tokenPromise);
      notifySaved(
        result.contentStatusChange
          ? `Guardado. La pieza quedó como "${CONTENT_STATUS_LABELS[result.contentStatusChange]}".`
          : 'Cambios guardados.',
        calendarProblems,
      );
      onSaved();
    }
  });
}
