// Minimal Google Calendar v3 REST client. Events live in the primary calendar of the signed-in user;
// sendUpdates=all makes Google email the invitations, changes and cancellations to the attendees.

const EVENTS_ENDPOINT = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export class CalendarApiError extends Error {
  constructor(message, status, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

async function calendarRequest(token, method, eventId, body) {
  const url = new URL(eventId ? `${EVENTS_ENDPOINT}/${encodeURIComponent(eventId)}` : EVENTS_ENDPOINT);
  url.searchParams.set('sendUpdates', 'all');

  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    let reason = '';
    try {
      const errorBody = await response.json();
      reason = errorBody.error?.errors?.[0]?.reason ?? errorBody.error?.status ?? '';
    } catch {
      // Body was not JSON; keep the status code only.
    }
    throw new CalendarApiError(`Calendar API request failed (${response.status} ${reason})`, response.status, reason);
  }
  return response.status === 204 ? null : response.json();
}

export const createEvent = (token, event) => calendarRequest(token, 'POST', null, event);
export const updateEvent = (token, eventId, event) => calendarRequest(token, 'PATCH', eventId, event);

// An event already deleted in Calendar is not an error.
export async function deleteEvent(token, eventId) {
  try {
    await calendarRequest(token, 'DELETE', eventId);
  } catch (error) {
    if (!(error instanceof CalendarApiError && (error.status === 404 || error.status === 410))) throw error;
  }
}

export function isEventGone(error) {
  return error instanceof CalendarApiError && (error.status === 404 || error.status === 410);
}

export function isCalendarAuthExpired(error) {
  return error instanceof CalendarApiError && error.status === 401;
}

const CALENDAR_ERROR_MESSAGES = {
  401: 'El permiso de Google Calendar venció. Intenta de nuevo.',
  403: 'Google Calendar rechazó la solicitud. Revisa que la Google Calendar API esté habilitada y que diste el permiso.',
};

export function describeCalendarError(error) {
  if (error instanceof CalendarApiError) return CALENDAR_ERROR_MESSAGES[error.status] ?? 'Google Calendar respondió con un error.';
  if (error instanceof TypeError) return 'No se pudo conectar con Google Calendar. Revisa tu internet.';
  return 'Ocurrió un error con Google Calendar.';
}
