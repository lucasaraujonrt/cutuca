import type { SendWindow } from './types';
export interface DecisionInput {
    now: Date;
    /** A valid IANA timezone. */
    timeZone: string;
    done: boolean;
    optedOut: boolean;
    requiresConsent: boolean;
    hasConsent: boolean;
    window?: SendWindow;
    dailyCap?: number;
    /** Sends already made to this recipient on this channel in the current local day. */
    sentToday: number;
}
export type Decision = {
    action: 'cancel';
    reason: 'done';
} | {
    action: 'skip';
    reason: 'opted-out' | 'no-consent';
} | {
    action: 'defer';
    reason: 'outside-window' | 'daily-cap';
    until: Date;
} | {
    action: 'send';
};
/**
 * Pure: the same input always gives the same decision, and nothing is read or written.
 * The engine calls this for every step; hosts can call it to preview or test rules.
 */
export declare function decide(input: DecisionInput): Decision;
