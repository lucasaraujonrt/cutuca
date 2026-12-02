import type { ClaimOptions, ContactState, LogEntry, Step, StepStatus, Store } from './types';
/** In-memory `Store` for tests, examples and single-process prototypes. Nothing is persisted. */
export declare class MemoryStore implements Store {
    private readonly steps;
    private readonly reservations;
    private readonly contacts;
    private readonly log;
    insertStep(step: Step): Promise<boolean>;
    claimDue(now: Date, options: ClaimOptions): Promise<Step[]>;
    finishStep(id: string, claimId: string, patch: {
        status: StepStatus;
        dueAt?: Date;
    }): Promise<boolean>;
    cancelPending(recipientId: string, channel: string): Promise<Step[]>;
    reserve(key: string, at: Date): Promise<boolean>;
    release(key: string): Promise<void>;
    getContactState(recipientId: string, channel: string): Promise<ContactState>;
    setConsent(recipientId: string, channel: string, granted: boolean): Promise<void>;
    setOptOut(recipientId: string, channel: string): Promise<void>;
    appendLog(entry: LogEntry): Promise<void>;
    countSends(recipientId: string, channel: string, from: Date, to: Date): Promise<number>;
    /** Copy of the append-only log, oldest first. */
    entries(): LogEntry[];
    /** Copy of every step, in insertion order. */
    allSteps(): Step[];
    hasReservation(key: string): boolean;
    private contact;
}
