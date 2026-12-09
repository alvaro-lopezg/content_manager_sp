import { openModal } from '../../components/modal.js';
import { notify } from '../../components/notifications.js';
import { describeFirestoreError } from '../../firebase/firestore.js';
import { PLATFORMS, PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS, CONTENT_STATUS_LABELS } from '../../utils/constants.js';
import { toDateKey, toTimeKey, parseDateKey } from '../../utils/date-utils.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { createPublications, updatePublication, PublicationValidationError } from './publication-service.js';
import { isSchedulable, PUBLICATION_LIMITS } from './publication-model.js';

const DEFAULT_TIME = '19:00';

// ---------- Shared pieces ----------

function formatOptions(platformCode, selectedFormat) {
  return Object.entries(PLATFORMS[platformCode].formats)
    .map(([value, label]) => `<option value="${value}" ${value === selectedFormat ? 'selected' : ''}>${label}</option>`)
    .join('');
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

function renderContentOptions(library, selectedContentId) {
  return library.projects
    .map((project) => {
      const items = library.content
        .filter((item) => item.projectId === project.id && isSchedulable(item))
        .sort((a, b) => a.fileName.localeCompare(b.fileName, 'es'));
      if (items.length === 0) return '';
      const options = items
        .map(
          (item) =>
            `<option value="${escapeHtml(item.id)}" ${item.id === selectedContentId ? 'selected' : ''}>${escapeHtml(item.name)} (${CONTENT_STATUS_LABELS[item.status].toLowerCase()})</option>`,
        )
        .join('');
      return `<optgroup label="${escapeHtml(project.name)}">${options}</optgroup>`;
    })
    .join('');
}

function renderPlatformTargets() {
  return Object.entries(PLATFORMS)
    .map(
      ([code, platform]) => `
        <div class="target platform-accent--${code.toLowerCase()}">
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

export function openScheduleForm({ library, contentId = '', date = null, onSaved }) {
  const requested = contentId ? library.content.find((item) => item.id === contentId) : null;
  if (contentId && !(requested && isSchedulable(requested))) {
    notify('Esa pieza no se puede programar (está descartada o ya no está en Drive). Elige otra.', 'error');
    contentId = '';
  }
  const contentOptions = renderContentOptions(library, contentId);
  if (!contentOptions) {
    notify('No hay piezas disponibles para programar. Sincroniza Drive desde el Inventario.', 'error');
    return;
  }
  const initialDate = date ? parseDateKey(toDateKey(date), DEFAULT_TIME) : null;

  const { element, close } = openModal({
    title: 'Programar publicación',
    bodyHtml: `
      <form class="form" novalidate>
        <div class="form__field">
          <label class="form__label" for="pub-content">Pieza</label>
          <select class="form__input" id="pub-content" name="contentId" required>
            ${contentId ? '' : '<option value="">Elige una pieza…</option>'}
            ${contentOptions}
          </select>
          <p class="form__error" data-error-for="content"></p>
        </div>

        <fieldset class="form__field targets">
          <legend class="form__label">Redes y formato</legend>
          <div class="targets__list">${renderPlatformTargets()}</div>
          <p class="form__hint">Se crea una publicación por red. Después puedes ajustar cada una.</p>
          <p class="form__error" data-error-for="targets"></p>
          <p class="form__error" data-error-for="format"></p>
        </fieldset>

        ${renderDateTimeFields('scheduled', 'Fecha', initialDate, { hint: 'Sin fecha queda como borrador.' })}
        ${renderCaptionFields()}

        <footer class="form__actions">
          <button type="button" class="button button--ghost" data-modal-close>Cancelar</button>
          <button type="submit" class="button button--primary">Programar</button>
        </footer>
      </form>`,
  });

  const form = element.querySelector('form');
  form.addEventListener('change', (event) => {
    if (event.target.name === 'target') {
      form.elements[`format-${event.target.value}`].disabled = !event.target.checked;
    }
  });
  form.elements.contentId.focus();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const contentItem = library.content.find((item) => item.id === form.elements.contentId.value);
    const targets = [...form.querySelectorAll('input[name="target"]:checked')].map((checkbox) => ({
      platform: checkbox.value,
      format: form.elements[`format-${checkbox.value}`].value,
    }));
    const dateKey = form.elements.scheduledDate.value;
    const scheduledAt = readDate(form, 'scheduled');

    const fieldErrors = {};
    if (!contentItem) fieldErrors.content = 'Elige una pieza.';
    if (targets.length === 0) fieldErrors.targets = 'Elige al menos una red.';
    if (dateKey && !scheduledAt) fieldErrors.scheduledAt = 'La fecha no es válida.';
    showFieldErrors(form, fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    const created = await submitWithErrors(form, () =>
      createPublications(
        { contentItem, scheduledAt, caption: form.elements.caption.value, hashtagsText: form.elements.hashtags.value },
        targets,
      ),
    );
    if (created) {
      close();
      notify(created === 1 ? 'Publicación creada.' : `${created} publicaciones creadas.`);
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

export function openPublicationForm({ publication, contentItem, projectName, onSaved }) {
  const platform = PLATFORMS[publication.platform];
  const defaultPublishedAt = publication.publishedAt ?? (publication.scheduledAt && publication.scheduledAt <= new Date() ? publication.scheduledAt : new Date());

  const { element, close } = openModal({
    title: contentItem?.name ?? 'Publicación',
    bodyHtml: `
      <form class="form" novalidate>
        <div class="content-summary">
          <div>
            <p><strong>${escapeHtml(platform?.name ?? publication.platform)}</strong></p>
            <p class="text-muted">${escapeHtml(projectName ?? '')}</p>
          </div>
          <div class="form__field content-summary__format">
            <label class="form__label" for="pub-format">Formato</label>
            <select class="form__input" id="pub-format" name="format">${formatOptions(publication.platform, publication.format)}</select>
          </div>
        </div>
        <p class="form__error" data-error-for="format"></p>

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

        <footer class="form__actions">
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

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const scheduledDateKey = form.elements.scheduledDate.value;
    const scheduledAt = readDate(form, 'scheduled');
    if (scheduledDateKey && !scheduledAt) {
      showFieldErrors(form, { scheduledAt: 'La fecha no es válida.' });
      return;
    }

    const result = await submitWithErrors(form, () =>
      updatePublication(publication, {
        format: form.elements.format.value,
        status: selectedStatus(),
        scheduledAt,
        publishedAt: readDate(form, 'published'),
        caption: form.elements.caption.value,
        hashtagsText: form.elements.hashtags.value,
        publicationUrl: form.elements.publicationUrl.value,
      }),
    );
    if (result) {
      close();
      notify(
        result.contentStatusChange
          ? `Guardado. La pieza quedó como "${CONTENT_STATUS_LABELS[result.contentStatusChange]}".`
          : 'Cambios guardados.',
      );
      onSaved();
    }
  });
}
