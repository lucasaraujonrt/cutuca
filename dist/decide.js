"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decide = decide;
const time_1 = require("./time");
/**
 * Pure: the same input always gives the same decision, and nothing is read or written.
 * The engine calls this for every step; hosts can call it to preview or test rules.
 */
function decide(input) {
    if (input.done)
        return { action: 'cancel', reason: 'done' };
    if (input.optedOut)
        return { action: 'skip', reason: 'opted-out' };
    if (input.requiresConsent && !input.hasConsent)
        return { action: 'skip', reason: 'no-consent' };
    const opensAt = (0, time_1.nextWindowOpen)(input.now, input.timeZone, input.window);
    if (opensAt)
        return { action: 'defer', reason: 'outside-window', until: opensAt };
    if (input.dailyCap !== undefined && input.sentToday >= input.dailyCap) {
        return {
            action: 'defer',
            reason: 'daily-cap',
            until: (0, time_1.nextLocalDayOpen)(input.now, input.timeZone, input.window),
        };
    }
    return { action: 'send' };
}
