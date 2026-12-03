/**
 * Dates for an absence. Days are calendar days in UTC ("2026-12-08"), because
 * a handover is planned in days and the people involved are rarely in one
 * time zone.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_ABSENCE_DAYS = 366;
export const DEFAULT_ABSENCE_DAYS = 14;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-12-08" -> ms at 00:00 UTC, or null when it is not a real date. */
export function parseDay(text) {
  const match = DAY.exec(String(text ?? '').trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  // Date.UTC rolls 31 February over into March; a rolled date is not what was typed.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return ms;
}

export function formatDay(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "8 Dec" (or "8 Dec 2027" when the year differs from `now`). */
export function shortDay(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const text = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return date.getUTCFullYear() === new Date(now).getUTCFullYear() ? text : `${text} ${date.getUTCFullYear()}`;
}

/** Any timestamp the graph returns (ISO string, epoch ms) -> ms, or null. */
export function toMs(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value);
  // A bare date is a day, not midnight in the reader's zone.
  const day = parseDay(text);
  if (day !== null) return day;
  const ms = /^\d{11,14}$/.test(text) ? Number(text) : Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The absence a handover covers.
 *
 * @returns {{ok: true, window: {from: string, to: string, start: number, end: number, days: number}} | {ok: false, error: string}}
 *   `start` is the first moment away and `end` the last (23:59:59.999 of `to`).
 */
export function resolveWindow({ from, to } = {}, now = Date.now()) {
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const hasFrom = from !== undefined && from !== null && from !== '';
  const hasTo = to !== undefined && to !== null && to !== '';
  const start = hasFrom ? parseDay(from) : today;
  if (start === null) return { ok: false, error: 'The first day away must be a date like 2026-12-08.' };
  const lastDay = hasTo ? parseDay(to) : start + (DEFAULT_ABSENCE_DAYS - 1) * DAY_MS;
  if (lastDay === null) return { ok: false, error: 'The last day away must be a date like 2026-12-19.' };
  if (lastDay < start) return { ok: false, error: 'The last day away is before the first day away.' };
  const days = Math.round((lastDay - start) / DAY_MS) + 1;
  if (days > MAX_ABSENCE_DAYS) return { ok: false, error: `A handover covers at most ${MAX_ABSENCE_DAYS} days.` };
  if (lastDay < today - MAX_ABSENCE_DAYS * DAY_MS) return { ok: false, error: 'That absence ended more than a year ago.' };
  return { ok: true, window: { from: formatDay(start), to: formatDay(lastDay), start, end: lastDay + DAY_MS - 1, days } };
}

export const inWindow = (ms, window) => ms !== null && ms >= window.start && ms <= window.end;

/** Whole days from `a` to `b`, never negative. */
export const daysBetween = (a, b) => Math.max(0, Math.round((b - a) / DAY_MS));

/** How far ahead to ask the graph for calendar events so the whole absence is covered. */
export function lookAheadDuration(window, now = Date.now()) {
  const days = Math.min(MAX_ABSENCE_DAYS, Math.max(1, Math.ceil((window.end - now) / DAY_MS)));
  return `P${days}D`;
}
