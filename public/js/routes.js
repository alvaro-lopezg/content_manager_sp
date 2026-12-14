// Single source of truth for navigation: the sidebar and the router both read this list.
// `load` returns a module that exports render(container, route).

export const ROUTES = Object.freeze([
  {
    path: 'dashboard',
    label: 'Dashboard',
    title: 'Dashboard',
    icon: 'dashboard',
    load: () => import('./modules/dashboard/dashboard.js'),
  },
  {
    path: 'today',
    label: 'Hoy',
    title: 'Hoy',
    icon: 'today',
    load: () => import('./modules/planner/today.js'),
  },
  {
    path: 'inventory',
    label: 'Inventario',
    title: 'Inventario de contenido',
    icon: 'inventory',
    load: () => import('./modules/inventory/inventory.js'),
  },
  {
    path: 'planner',
    label: 'Planificador',
    title: 'Planificador de publicaciones',
    icon: 'planner',
    load: () => import('./modules/planner/planner.js'),
  },
  {
    path: 'history',
    label: 'Historial',
    title: 'Historial de publicaciones',
    icon: 'history',
    load: () => import('./modules/planner/history.js'),
  },
]);

export const DEFAULT_ROUTE = ROUTES[0];

export function findRoute(path) {
  return ROUTES.find((route) => route.path === path) ?? null;
}
