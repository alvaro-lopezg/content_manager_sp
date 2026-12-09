import { APP_LOCALE } from './constants.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const shortDateFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
});

const weekdayFormatter = new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'short' });
const dayMonthFormatter = new Intl.DateTimeFormat(APP_LOCALE, { day: 'numeric', month: 'short' });

const longDateFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function formatDate(date) {
  return date ? shortDateFormatter.format(date) : '—';
}

export function formatTime(date) {
  return date ? timeFormatter.format(date) : '';
}

export function formatLongDate(date) {
  return longDateFormatter.format(date);
}

// "Hoy", "Mañana", "En 3 días", "Hace 2 días"
export function formatRelativeDay(date, now = new Date()) {
  const diffDays = Math.round((startOfDay(date) - startOfDay(now)) / MS_PER_DAY);

  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Mañana';
  if (diffDays === -1) return 'Ayer';
  if (diffDays > 1) return `En ${diffDays} días`;
  return `Hace ${Math.abs(diffDays)} días`;
}

// Monday of the week that contains `date`, at 00:00.
export function startOfWeek(date) {
  const day = startOfDay(date);
  const daysSinceMonday = (day.getDay() + 6) % 7;
  return addDays(day, -daysSinceMonday);
}

export function isSameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

export function formatWeekday(date) {
  return weekdayFormatter.format(date).replace('.', '');
}

export function formatDayMonth(date) {
  return dayMonthFormatter.format(date).replace('.', '');
}

// "8 – 14 dic 2026"
export function formatWeekRange(weekStart) {
  const weekEnd = addDays(weekStart, 6);
  const startText = weekStart.getMonth() === weekEnd.getMonth() ? String(weekStart.getDate()) : formatDayMonth(weekStart);
  return `${startText} – ${formatDayMonth(weekEnd)} ${weekEnd.getFullYear()}`;
}

const pad = (value) => String(value).padStart(2, '0');

// Local date -> "YYYY-MM-DD" (for <input type="date">).
export function toDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Local date -> "HH:MM" (for <input type="time">).
export function toTimeKey(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// "YYYY-MM-DD" (+ optional "HH:MM") -> local Date, or null if invalid.
export function parseDateKey(dateKey, timeKey = '00:00') {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey ?? '');
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeKey ?? '');
  if (!dateMatch || !timeMatch) return null;
  const [, year, month, day] = dateMatch.map(Number);
  const [, hours, minutes] = timeMatch.map(Number);
  const date = new Date(year, month - 1, day, hours, minutes);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

const monthYearFormatter = new Intl.DateTimeFormat(APP_LOCALE, { month: 'long', year: 'numeric' });

export function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

// First day of the month `months` away (day-of-month is not preserved on purpose).
export function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function isSameMonth(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

// "diciembre 2026" -> "Diciembre 2026"
export function formatMonthYear(date) {
  const text = monthYearFormatter.format(date).replace(' de ', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
