import { nextLocalDayOpen, nextWindowOpen } from './time';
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

export type Decision =
  | { action: 'cancel'; reason: 'done' }
  | { action: 'skip'; reason: 'opted-out' | 'no-consent' }
  | { action: 'defer'; reason: 'outside-window' | 'daily-cap'; until: Date }
  | { action: 'send' };

/**
 * Pure: the same input always gives the same decision, and nothing is read or written.
 * The engine calls this for every step; hosts can call it to preview or test rules.
 */
export function decide(input: DecisionInput): Decision {
  if (input.done) return { action: 'cancel', reason: 'done' };
  if (input.optedOut) return { action: 'skip', reason: 'opted-out' };
  if (input.requiresConsent && !input.hasConsent) return { action: 'skip', reason: 'no-consent' };

  const opensAt = nextWindowOpen(input.now, input.timeZone, input.window);
  if (opensAt) return { action: 'defer', reason: 'outside-window', until: opensAt };

  if (input.dailyCap !== undefined && input.sentToday >= input.dailyCap) {
    return {
      action: 'defer',
      reason: 'daily-cap',
      until: nextLocalDayOpen(input.now, input.timeZone, input.window),
    };
  }
  return { action: 'send' };
}
