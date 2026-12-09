const DISPLAY_MS = 4000;

function getContainer() {
  let container = document.getElementById('notifications');
  if (!container) {
    container = document.createElement('div');
    container.id = 'notifications';
    container.className = 'notifications';
    container.setAttribute('aria-live', 'polite');
    document.body.append(container);
  }
  return container;
}

// type: 'success' | 'error'
export function notify(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `notification notification--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.textContent = message;

  getContainer().append(toast);
  setTimeout(() => toast.remove(), DISPLAY_MS);
}
