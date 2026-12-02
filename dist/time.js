"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidTimeZone = isValidTimeZone;
exports.resolveTimeZone = resolveTimeZone;
exports.localParts = localParts;
exports.parseClock = parseClock;
exports.assertWindow = assertWindow;
exports.localDateKey = localDateKey;
exports.localDayBounds = localDayBounds;
exports.nextWindowOpen = nextWindowOpen;
exports.nextLocalDayOpen = nextLocalDayOpen;
const formatters = new Map();
function formatter(timeZone) {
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
function isValidTimeZone(timeZone) {
    try {
        formatter(timeZone);
        return true;
    }
    catch {
        return false;
    }
}
function resolveTimeZone(timeZone, fallback) {
    return timeZone && isValidTimeZone(timeZone) ? timeZone : fallback;
}
function localParts(date, timeZone) {
    const parts = {};
    for (const part of formatter(timeZone).formatToParts(date)) {
        if (part.type !== 'literal')
            parts[part.type] = Number(part.value);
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
function utcFromLocal(year, month, day, minutes, timeZone) {
    const target = Date.UTC(year, month - 1, day, 0, minutes);
    let guess = target;
    for (let i = 0; i < 3; i += 1) {
        const local = localParts(new Date(guess), timeZone);
        const shown = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
        if (shown === target)
            break;
        guess += target - shown;
    }
    return new Date(guess);
}
function parseClock(value) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    if (!match)
        throw new Error(`cutuca: invalid time "${value}", expected "HH:MM"`);
    return Number(match[1]) * 60 + Number(match[2]);
}
function assertWindow(window) {
    if (parseClock(window.start) >= parseClock(window.end)) {
        throw new Error(`cutuca: window start ${window.start} must be before end ${window.end}`);
    }
}
/** "YYYY-MM-DD" in the given timezone. */
function localDateKey(date, timeZone) {
    const { year, month, day } = localParts(date, timeZone);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
/** Start of the local day containing `date`, and start of the next one. */
function localDayBounds(date, timeZone) {
    const { year, month, day } = localParts(date, timeZone);
    return [utcFromLocal(year, month, day, 0, timeZone), utcFromLocal(year, month, day + 1, 0, timeZone)];
}
/** Null when `now` is inside the window (or there is none); otherwise the next opening. */
function nextWindowOpen(now, timeZone, window) {
    if (!window)
        return null;
    const start = parseClock(window.start);
    const end = parseClock(window.end);
    const { year, month, day, hour, minute } = localParts(now, timeZone);
    const current = hour * 60 + minute;
    if (current < start)
        return utcFromLocal(year, month, day, start, timeZone);
    if (current >= end)
        return utcFromLocal(year, month, day + 1, start, timeZone);
    return null;
}
/** Window opening on the next local day, or local midnight when there is no window. */
function nextLocalDayOpen(now, timeZone, window) {
    const { year, month, day } = localParts(now, timeZone);
    return utcFromLocal(year, month, day + 1, window ? parseClock(window.start) : 0, timeZone);
}
