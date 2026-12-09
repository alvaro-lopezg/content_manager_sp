import { renderSidebar, setActiveSidebarLink } from './components/sidebar.js';
import { renderNavbar, setNavbarTitle, setNavbarUser, setMenuExpanded } from './components/navbar.js';
import { renderAuthLoading, renderSignIn, renderUnauthorized } from './components/auth-screen.js';
import { notify } from './components/notifications.js';
import { onAuthChange, signInWithGoogle, signOut, isUserAllowed } from './firebase/auth.js';
import { startRouter } from './router.js';

const APP_NAME = 'Soul in Pill · Content Manager';

const appElement = document.getElementById('app');
const authScreenElement = document.getElementById('auth-screen');
const sidebarElement = document.getElementById('sidebar');
const navbarElement = document.getElementById('navbar');
const viewElement = document.getElementById('view');

let isLayoutReady = false;

function setSidebarOpen(isOpen) {
  document.body.classList.toggle('sidebar-open', isOpen);
  setMenuExpanded(navbarElement, isOpen);
}

async function handleSignOut() {
  try {
    await signOut();
  } catch (error) {
    console.error('Sign-out failed:', error);
    notify('No se pudo cerrar la sesión. Intenta de nuevo.', 'error');
  }
}

function initLayout() {
  if (isLayoutReady) return;
  isLayoutReady = true;

  renderSidebar(sidebarElement);
  renderNavbar(navbarElement, {
    onMenuClick: () => setSidebarOpen(!document.body.classList.contains('sidebar-open')),
    onSignOut: handleSignOut,
  });

  // Close the mobile drawer when a link or the backdrop is clicked, or on Escape.
  sidebarElement.addEventListener('click', (event) => {
    if (event.target.closest('[data-route]')) setSidebarOpen(false);
  });
  document.querySelector('[data-sidebar-close]').addEventListener('click', () => setSidebarOpen(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setSidebarOpen(false);
  });
}

function handleRouteChange(route) {
  setActiveSidebarLink(sidebarElement, route.path);
  setNavbarTitle(navbarElement, route.title);
  document.title = `${route.title} · ${APP_NAME}`;
}

function showAuthScreen() {
  appElement.hidden = true;
  authScreenElement.hidden = false;
}

function showApp(user) {
  initLayout();
  setNavbarUser(navbarElement, user);
  authScreenElement.hidden = true;
  appElement.hidden = false;
  startRouter({ outlet: viewElement, onRouteChange: handleRouteChange });
}

async function handleAuthChange(user) {
  if (!user) {
    // Signing out reloads the page so no data from the previous session stays in memory.
    if (isLayoutReady) {
      window.location.reload();
      return;
    }
    showAuthScreen();
    renderSignIn(authScreenElement, { onSignIn: signInWithGoogle });
    return;
  }

  showAuthScreen();
  renderAuthLoading(authScreenElement);

  try {
    if (await isUserAllowed(user)) {
      showApp(user);
    } else {
      renderUnauthorized(authScreenElement, { email: user.email, onSignOut: handleSignOut });
    }
  } catch (error) {
    console.error('Authorization check failed:', error);
    renderSignIn(authScreenElement, { onSignIn: signInWithGoogle });
    notify('No se pudo verificar tu acceso. Revisa tu conexión e intenta de nuevo.', 'error');
  }
}

renderAuthLoading(authScreenElement);
onAuthChange(handleAuthChange);
