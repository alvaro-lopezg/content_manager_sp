import { escapeHtml } from '../utils/html-utils.js';

const LOGO = `
  <svg class="auth-card__logo" viewBox="0 0 32 32" aria-hidden="true">
    <g transform="rotate(-45 16 16)">
      <path d="M10 10H16V22H10A6 6 0 0 1 10 10Z" fill="var(--color-accent)"/>
      <path d="M16 10H22A6 6 0 0 1 22 22H16Z" fill="var(--color-pill)"/>
    </g>
  </svg>`;

function renderCard(container, innerHtml) {
  container.innerHTML = `
    <div class="auth-card card">
      ${LOGO}
      <h1 class="auth-card__title">Soul in Pill</h1>
      <p class="auth-card__subtitle">Content Manager</p>
      ${innerHtml}
    </div>`;
}

export function renderAuthLoading(container) {
  renderCard(container, '<p class="auth-card__message">Verificando sesión…</p>');
}

export function renderSignIn(container, { onSignIn }) {
  renderCard(
    container,
    `<button type="button" class="button button--primary auth-card__button">Entrar con Google</button>
     <p class="auth-card__error" role="alert" hidden></p>`,
  );

  const button = container.querySelector('button');
  const errorElement = container.querySelector('.auth-card__error');

  button.addEventListener('click', async () => {
    button.disabled = true;
    errorElement.hidden = true;
    const errorMessage = await onSignIn();
    button.disabled = false;
    if (errorMessage) {
      errorElement.textContent = errorMessage;
      errorElement.hidden = false;
    }
  });
}

export function renderUnauthorized(container, { email, onSignOut }) {
  renderCard(
    container,
    `<p class="auth-card__message">
       La cuenta <strong>${escapeHtml(email)}</strong> no tiene acceso.
       Pide que la agreguen a la lista de usuarios autorizados.
     </p>
     <button type="button" class="button button--ghost auth-card__button">Usar otra cuenta</button>`,
  );
  container.querySelector('button').addEventListener('click', onSignOut);
}
