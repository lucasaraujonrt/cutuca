import type { SendWindow } from './types';
interface LocalParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
}
export declare function isValidTimeZone(timeZone: string): boolean;
export declare function resolveTimeZone(timeZone: string | undefined, fallback: string): string;
export declare function localParts(date: Date, timeZone: string): LocalParts;
export declare function parseClock(value: string): number;
export declare function assertWindow(window: SendWindow): void;
/** "YYYY-MM-DD" in the given timezone. */
export declare function localDateKey(date: Date, timeZone: string): string;
/** Start of the local day containing `date`, and start of the next one. */
export declare function localDayBounds(date: Date, timeZone: string): [Date, Date];
/** Null when `now` is inside the window (or there is none); otherwise the next opening. */
export declare function nextWindowOpen(now: Date, timeZone: string, window: SendWindow | undefined): Date | null;
/** Window opening on the next local day, or local midnight when there is no window. */
export declare function nextLocalDayOpen(now: Date, timeZone: string, window: SendWindow | undefined): Date;
export {};
