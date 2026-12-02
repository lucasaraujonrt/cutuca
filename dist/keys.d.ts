/** Identity of a step and its reservation key: one tuple, one function. */
export declare function stepKey(nudgeId: string, recipientId: string, dedupeKey: string, stepIndex: number): string;
export declare function holdoutKey(nudgeId: string, recipientId: string, dedupeKey: string): string;
export declare function capKey(channel: string, recipientId: string, localDate: string, slot: number): string;
/** Stable bucket 0-99 for (nudgeId, recipientId). */
export declare function holdoutBucket(nudgeId: string, recipientId: string): number;
export declare function isHeldOut(nudgeId: string, recipientId: string, holdoutPercent: number): boolean;
/** Upper case, no accents, no surrounding punctuation or whitespace. */
export declare function normalizeKeyword(text: string): string;
export declare function isStopKeyword(text: string, keywords: readonly string[]): boolean;
