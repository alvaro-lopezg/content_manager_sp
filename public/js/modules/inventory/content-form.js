import { openModal } from '../../components/modal.js';
import { notify } from '../../components/notifications.js';
import { describeFirestoreError } from '../../firebase/firestore.js';
import { CONTENT_STATUS, CONTENT_STATUS_LABELS, CONTENT_TYPE_LABELS, songLabel } from '../../utils/constants.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { updateContent, validateContentInput, ContentValidationError, CONTENT_LIMITS } from './content-service.js';

const DRIVE_URL_PATTERN = /^https:\/\/(drive|docs)\.google\.com\//;

function renderStatusChoices(currentStatus) {
  return Object.entries(CONTENT_STATUS_LABELS)
    .map(
      ([value, label]) => `
        <label class="status-choice status-choice--${value.toLowerCase()}">
          <input type="radio" name="status" value="${value}" ${value === currentStatus ? 'checked' : ''}>
          <span>${label}</span>
        </label>`,
    )
    .join('');
}

function renderForm(item) {
  const driveLink =
    item.inDrive && DRIVE_URL_PATTERN.test(item.driveUrl)
      ? `<a href="${escapeHtml(item.driveUrl)}" target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>`
      : '<span class="tag tag--warning">No está en Drive</span>';
  const canSchedule = item.inDrive && item.status !== CONTENT_STATUS.DISCARDED;

  return `
    <form class="form" novalidate>
      <div class="content-summary">
        <div>
          <p class="mono content-summary__file">${escapeHtml(item.fileName)}</p>
          <p class="text-muted">${escapeHtml(CONTENT_TYPE_LABELS[item.type] ?? item.type)}${item.songCode ? ` · ${escapeHtml(songLabel(item))}` : ''}</p>
        </div>
        ${driveLink}
      </div>

      <fieldset class="form__field status-choices">
        <legend class="form__label">Estado</legend>
        <div class="status-choices__options">${renderStatusChoices(item.status)}</div>
        <p class="form__error" data-error-for="status"></p>
      </fieldset>

      <div class="form__field">
        <label class="form__label" for="content-description">Notas <span class="form__optional">(opcional)</span></label>
        <textarea class="form__input" id="content-description" name="description" rows="3"
                  maxlength="${CONTENT_LIMITS.descriptionMax}" placeholder="Ej. usar para el teaser de diciembre">${escapeHtml(item.description)}</textarea>
        <p class="form__error" data-error-for="description"></p>
      </div>

      <footer class="form__actions">
        ${canSchedule ? `<a class="button button--ghost form__actions-start" href="#/planner/new/${encodeURIComponent(item.id)}">Programar publicación</a>` : ''}
        <button type="button" class="button button--ghost" data-modal-close>Cancelar</button>
        <button type="submit" class="button button--primary">Guardar</button>
      </footer>
    </form>`;
}

function showFieldErrors(form, fieldErrors) {
  form.querySelectorAll('[data-error-for]').forEach((element) => {
    element.textContent = fieldErrors[element.dataset.errorFor] ?? '';
  });
}

export function openContentForm({ item, onSaved }) {
  const { element, close } = openModal({ title: item.name, bodyHtml: renderForm(item) });
  const form = element.querySelector('form');
  const submitButton = form.querySelector('[type="submit"]');
  form.querySelector('input[name="status"]:checked')?.focus();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(form));
    const { fieldErrors } = validateContentInput(input);
    showFieldErrors(form, fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    submitButton.disabled = true;
    try {
      await updateContent(item.id, input);
      close();
      notify('Cambios guardados.');
      onSaved();
    } catch (error) {
      if (error instanceof ContentValidationError) {
        showFieldErrors(form, error.fieldErrors);
      } else {
        console.error('Saving content failed:', error);
        notify(describeFirestoreError(error), 'error');
      }
    } finally {
      submitButton.disabled = false;
    }
  });
}
