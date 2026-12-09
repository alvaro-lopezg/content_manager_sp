import { escapeHtml } from '../utils/html-utils.js';

// Opens a native <dialog>. `bodyHtml` is trusted markup built by the caller (escape user data there).
// Returns { element, close }. The dialog removes itself from the DOM when closed.
export function openModal({ title, bodyHtml }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'modal-title');
  dialog.innerHTML = `
    <header class="modal__header">
      <h2 class="modal__title" id="modal-title">${escapeHtml(title)}</h2>
      <button type="button" class="modal__close" data-modal-close aria-label="Cerrar">&times;</button>
    </header>
    <div class="modal__body">${bodyHtml}</div>
  `;

  const close = () => dialog.close();

  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-modal-close]')) close();
  });
  // Navigating (e.g. a link inside the dialog) closes it.
  window.addEventListener('hashchange', close);
  dialog.addEventListener('close', () => {
    window.removeEventListener('hashchange', close);
    dialog.remove();
  });

  document.body.append(dialog);
  dialog.showModal();

  return { element: dialog, close };
}
