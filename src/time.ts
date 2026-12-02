import type { SendWindow } from './types';

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let found = formatters.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formatters.set(timeZone, found);
  }
  return found;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(timeZone: string | undefined, fallback: string): string {
  return timeZone && isValidTimeZone(timeZone) ? timeZone : fallback;
}

export function localParts(date: Date, timeZone: string): LocalParts {
  const parts: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
  };
}

/** UTC instant of a local wall-clock time. `day` and `minutes` may overflow (day + 1 is tomorrow). */
function utcFromLocal(year: number, month: number, day: number, minutes: number, timeZone: string): Date {
  const target = Date.UTC(year, month - 1, day, 0, minutes);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const local = localParts(new Date(guess), timeZone);
    const shown = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
    if (shown === target) break;
    guess += target - shown;
  }
  return new Date(guess);
}

export function parseClock(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new Error(`nudgekit: invalid time "${value}", expected "HH:MM"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function assertWindow(window: SendWindow): void {
  if (parseClock(window.start) >= parseClock(window.end)) {
    throw new Error(`nudgekit: window start ${window.start} must be before end ${window.end}`);
  }
}

/** "YYYY-MM-DD" in the given timezone. */
export function localDateKey(date: Date, timeZone: string): string {
  const { year, month, day } = localParts(date, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Start of the local day containing `date`, and start of the next one. */
export function localDayBounds(date: Date, timeZone: string): [Date, Date] {
  const { year, month, day } = localParts(date, timeZone);
  return [utcFromLocal(year, month, day, 0, timeZone), utcFromLocal(year, month, day + 1, 0, timeZone)];
}

/** Null when `now` is inside the window (or there is none); otherwise the next opening. */
export function nextWindowOpen(now: Date, timeZone: string, window: SendWindow | undefined): Date | null {
  if (!window) return null;
  const start = parseClock(window.start);
  const end = parseClock(window.end);
  const { year, month, day, hour, minute } = localParts(now, timeZone);
  const current = hour * 60 + minute;
  if (current < start) return utcFromLocal(year, month, day, start, timeZone);
  if (current >= end) return utcFromLocal(year, month, day + 1, start, timeZone);
  return null;
}

/** Window opening on the next local day, or local midnight when there is no window. */
export function nextLocalDayOpen(now: Date, timeZone: string, window: SendWindow | undefined): Date {
  const { year, month, day } = localParts(now, timeZone);
  return utcFromLocal(year, month, day + 1, window ? parseClock(window.start) : 0, timeZone);
}
