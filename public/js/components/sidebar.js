import { ROUTES } from '../routes.js';
import { icon, LOGO_SVG } from './icons.js';

export function renderSidebar(container) {
  const navItems = ROUTES.map(
    (route) => `
      <li>
        <a class="sidebar__link" href="#/${route.path}" data-route="${route.path}">
          ${icon(route.icon)}
          <span>${route.label}</span>
        </a>
      </li>`,
  ).join('');

  container.innerHTML = `
    <div class="sidebar__brand">
      ${LOGO_SVG}
      <div>
        <div class="sidebar__brand-name">Soul in Pill</div>
        <div class="sidebar__brand-tagline">Content Manager</div>
      </div>
    </div>
    <nav class="sidebar__nav">
      <ul>${navItems}</ul>
    </nav>
    <div class="sidebar__footer">Rap · Jazz · Funk · Alt hip-hop</div>
  `;
}

export function setActiveSidebarLink(container, path) {
  container.querySelectorAll('[data-route]').forEach((link) => {
    const isActive = link.dataset.route === path;
    link.classList.toggle('is-active', isActive);
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}
