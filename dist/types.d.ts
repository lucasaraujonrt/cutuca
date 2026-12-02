export type Payload = Record<string, unknown>;
export interface Recipient {
    /** Stable id of the recipient in the host system. */
    id: string;
    /** IANA timezone, e.g. "America/Sao_Paulo". Falls back to the configured default. */
    timeZone?: string;
}
/** Local time window in which a channel may send, as "HH:MM" (24h). `start` must be before `end`. */
export interface SendWindow {
    start: string;
    end: string;
}
export interface OutboundMessage {
    nudgeId: string;
    channel: string;
    recipient: Recipient;
    payload: Payload;
    stepIndex: number;
    /** Unique per (nudge, recipient, dedupeKey, step). Safe to pass to a provider as an idempotency key. */
    reservationKey: string;
}
export type SendResult = {
    status: 'sent';
    providerId?: string;
}
/** The provider definitely did not deliver. The reservation is released. */
 | {
    status: 'refused';
    reason: string;
}
/** Timeout or doubt. The reservation is kept and the step is never sent again. */
 | {
    status: 'unknown';
    reason: string;
};
export interface ChannelAdapter {
    send(message: OutboundMessage): Promise<SendResult>;
}
export interface ChannelConfig {
    adapter: ChannelAdapter;
    /** When true, nothing is sent without recorded consent. */
    requiresConsent?: boolean;
    /** Maximum sends per recipient per local day on this channel, across all nudges. */
    dailyCap?: number;
    window?: SendWindow;
}
export interface LadderStep {
    channel: string;
    /** Milliseconds to wait after the previous step was resolved (or after the trigger, for the first step). */
    wait?: number;
    /** Overrides the channel's daily cap for this step. */
    dailyCap?: number;
    /** Overrides the channel's send window for this step. */
    window?: SendWindow;
}
export interface NudgeDefinition {
    id: string;
    steps: LadderStep[];
    /** Outcome check, re-evaluated right before every send. True cancels the rest of the ladder. */
    isDone(recipient: Recipient, payload: Payload): Promise<boolean>;
    /** 0-100. Share of recipients that are recorded as `holdout` and never sent to. */
    holdoutPercent?: number;
}
export type StepStatus = 'pending' | 'processing' | 'sent' | 'refused' | 'unknown' | 'cancelled' | 'skipped';
export interface Step {
    /** Also the reservation key. Built by `stepKey`. */
    id: string;
    nudgeId: string;
    recipient: Recipient;
    dedupeKey: string;
    stepIndex: number;
    channel: string;
    payload: Payload;
    dueAt: Date;
    status: StepStatus;
    /** Set by `Store.claimDue`. `finishStep` only applies while it still matches. */
    claimId?: string;
    claimedAt?: Date;
    /**
     * Claims since the step last became `pending`. Above 1 means a previous worker claimed it
     * and never finished. `finishStep` resets it to 0 when the new status is `pending`.
     */
    claims: number;
}
export type LogType = 'sent' | 'refused' | 'unknown' | 'deferred' | 'cancelled-done' | 'skipped-no-consent' | 'skipped-opted-out' | 'holdout' | 'opted-out' | 'check-failed';
export interface LogEntry {
    at: Date;
    type: LogType;
    recipientId: string;
    nudgeId?: string;
    channel?: string;
    stepIndex?: number;
    stepId?: string;
    /** For `deferred` and `check-failed`: when the step becomes due again. */
    until?: Date;
    detail?: string;
}
export interface ContactState {
    consent: boolean;
    optedOut: boolean;
}
export interface ClaimOptions {
    limit: number;
    /** Token written on every claimed step. */
    claimId: string;
    /** Steps left in `processing` since before this instant are claimed again. */
    staleBefore: Date;
}
/**
 * All state lives behind this interface. Every method must be atomic on its own;
 * `insertStep`, `claimDue`, `finishStep` and `reserve` are what the delivery guarantees rest on.
 */
export interface Store {
    /** Inserts a pending step. Returns false, changing nothing, if a step with the same id exists. */
    insertStep(step: Step): Promise<boolean>;
    /**
     * Atomically moves due `pending` steps (and stale `processing` ones) to `processing`,
     * stamping `claimId`, `claimedAt` and incrementing `claims`. A step is handed to one caller only.
     */
    claimDue(now: Date, options: ClaimOptions): Promise<Step[]>;
    /**
     * Compare-and-set: applies only while the step is `processing` with this `claimId`.
     * Clears the claim, and resets `claims` to 0 when the new status is `pending`.
     */
    finishStep(id: string, claimId: string, patch: {
        status: StepStatus;
        dueAt?: Date;
    }): Promise<boolean>;
    /** Marks the recipient's `pending` steps on a channel as `skipped` and returns them. */
    cancelPending(recipientId: string, channel: string): Promise<Step[]>;
    /** Unique insert. Returns false if the key is already held. */
    reserve(key: string, at: Date): Promise<boolean>;
    release(key: string): Promise<void>;
    getContactState(recipientId: string, channel: string): Promise<ContactState>;
    setConsent(recipientId: string, channel: string, granted: boolean, at: Date): Promise<void>;
    setOptOut(recipientId: string, channel: string, at: Date): Promise<void>;
    /** Append-only. */
    appendLog(entry: LogEntry): Promise<void>;
    /** Number of `sent` and `unknown` log entries for the recipient on the channel in [from, to). */
    countSends(recipientId: string, channel: string, from: Date, to: Date): Promise<number>;
}
export interface CutucaConfig {
    store: Store;
    channels: Record<string, ChannelConfig>;
    nudges: NudgeDefinition[];
    /** Used when a recipient has no (or an invalid) timezone. Default "UTC". */
    defaultTimeZone?: string;
    /** Whole-message keywords that opt a recipient out. Default ["SAIR", "STOP"]. */
    stopKeywords?: string[];
    /** Fixed reply returned after an opt-out. */
    optOutReply?: string;
    /** Fixed reply returned for any other inbound text. */
    defaultReply?: string;
    /** Injected clock. Default `() => new Date()`. */
    clock?: () => Date;
    /** A step left in `processing` this long is claimed again. Default 5 minutes. */
    claimTimeoutMs?: number;
    /** Delay before a step is retried after `isDone` threw. Default 1 minute. */
    retryDelayMs?: number;
}
export interface TriggerOptions {
    /** Milliseconds before the first step becomes due. */
    delay?: number;
    /** Distinguishes occurrences of the same nudge for the same recipient. Default "". */
    dedupeKey?: string;
}
export type TriggerResult = {
    status: 'scheduled';
    stepId: string;
} | {
    status: 'holdout';
} | {
    status: 'duplicate';
};
export type InboundResult = {
    kind: 'opt-out';
    reply: string;
} | {
    kind: 'reply';
    reply: string;
};
export interface Cutuca {
    trigger(nudgeId: string, recipient: Recipient, payload?: Payload, options?: TriggerOptions): Promise<TriggerResult>;
    /** Processes every step due at `now` and returns the log entries it wrote. */
    runDue(now?: Date): Promise<LogEntry[]>;
    /**
     * `recipientId` is the host's id for the sender: the host maps a phone number or
     * device token to it before calling. The returned reply is for the host to send.
     */
    handleInbound(channel: string, recipientId: string, text: string): Promise<InboundResult>;
    recordConsent(recipientId: string, channel: string, granted: boolean): Promise<void>;
}
