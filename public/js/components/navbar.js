import { icon } from './icons.js';
import { formatLongDate } from '../utils/date-utils.js';

export function renderNavbar(container, { onMenuClick, onSignOut }) {
  container.innerHTML = `
    <button class="navbar__menu-button" type="button" aria-label="Abrir menú" aria-controls="sidebar" aria-expanded="false">
      ${icon('menu')}
    </button>
    <h1 class="navbar__title"></h1>
    <span class="navbar__date">${formatLongDate(new Date())}</span>
    <div class="navbar__user">
      <span class="navbar__user-name"></span>
      <button type="button" class="button button--ghost button--small" data-sign-out>Salir</button>
    </div>
  `;

  container.querySelector('.navbar__menu-button').addEventListener('click', onMenuClick);
  container.querySelector('[data-sign-out]').addEventListener('click', onSignOut);
}

export function setNavbarTitle(container, title) {
  container.querySelector('.navbar__title').textContent = title;
}

export function setNavbarUser(container, user) {
  container.querySelector('.navbar__user-name').textContent = user.displayName || user.email;
}

export function setMenuExpanded(container, isExpanded) {
  container.querySelector('.navbar__menu-button').setAttribute('aria-expanded', String(isExpanded));
}
