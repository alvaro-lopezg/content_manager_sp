import { DEFAULT_ROUTE, findRoute } from './routes.js';

// Minimal hash router: "#/inventory/abc123" -> inventory route with params ["abc123"].
// Each navigation loads the route's module lazily and calls render(container, route, params).
// Every navigation gets a fresh container, so a slow view that finishes after the user
// navigated away writes into a detached element and never overwrites the current view.

let isStarted = false;

function parseHash(hash) {
  const [path, ...params] = hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  return { path, params: params.map(decodeURIComponent) };
}

async function renderRoute(outlet, onRouteChange) {
  const { path, params } = parseHash(window.location.hash);
  const route = findRoute(path);

  if (!route) {
    window.location.replace(`#/${DEFAULT_ROUTE.path}`);
    return;
  }

  onRouteChange(route);
  const container = document.createElement('div');
  container.innerHTML = '<p class="loading-state">Cargando…</p>';
  outlet.replaceChildren(container);
  window.scrollTo(0, 0);

  try {
    const module = await route.load();
    await module.render(container, route, params);
    if (container.isConnected) outlet.focus({ preventScroll: true });
  } catch (error) {
    console.error(`Error rendering route "${route.path}":`, error);
    container.innerHTML = '<p class="error-state">No se pudo cargar esta sección. Revisa la consola para más detalles.</p>';
  }
}

export function startRouter({ outlet, onRouteChange }) {
  if (isStarted) return;
  isStarted = true;
  const handleNavigation = () => renderRoute(outlet, onRouteChange);
  window.addEventListener('hashchange', handleNavigation);
  handleNavigation();
}
