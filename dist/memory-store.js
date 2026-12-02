"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MemoryStore = void 0;
/** In-memory `Store` for tests, examples and single-process prototypes. Nothing is persisted. */
class MemoryStore {
    steps = new Map();
    reservations = new Map();
    contacts = new Map();
    log = [];
    async insertStep(step) {
        if (this.steps.has(step.id))
            return false;
        this.steps.set(step.id, structuredClone(step));
        return true;
    }
    async claimDue(now, options) {
        const claimed = [];
        for (const step of this.steps.values()) {
            if (claimed.length >= options.limit)
                break;
            const due = step.status === 'pending' && step.dueAt <= now;
            const stale = step.status === 'processing' && step.claimedAt !== undefined && step.claimedAt <= options.staleBefore;
            if (!due && !stale)
                continue;
            step.status = 'processing';
            step.claimId = options.claimId;
            step.claimedAt = now;
            step.claims += 1;
            claimed.push(structuredClone(step));
        }
        return claimed;
    }
    async finishStep(id, claimId, patch) {
        const step = this.steps.get(id);
        if (!step || step.status !== 'processing' || step.claimId !== claimId)
            return false;
        step.status = patch.status;
        if (patch.status === 'pending')
            step.claims = 0;
        if (patch.dueAt)
            step.dueAt = patch.dueAt;
        step.claimId = undefined;
        step.claimedAt = undefined;
        return true;
    }
    async cancelPending(recipientId, channel) {
        const cancelled = [];
        for (const step of this.steps.values()) {
            if (step.status !== 'pending' || step.recipient.id !== recipientId || step.channel !== channel)
                continue;
            step.status = 'skipped';
            cancelled.push(structuredClone(step));
        }
        return cancelled;
    }
    async reserve(key, at) {
        if (this.reservations.has(key))
            return false;
        this.reservations.set(key, at);
        return true;
    }
    async release(key) {
        this.reservations.delete(key);
    }
    async getContactState(recipientId, channel) {
        return { ...this.contact(recipientId, channel) };
    }
    async setConsent(recipientId, channel, granted) {
        this.contact(recipientId, channel).consent = granted;
    }
    async setOptOut(recipientId, channel) {
        this.contact(recipientId, channel).optedOut = true;
    }
    async appendLog(entry) {
        this.log.push(structuredClone(entry));
    }
    async countSends(recipientId, channel, from, to) {
        return this.log.filter((entry) => (entry.type === 'sent' || entry.type === 'unknown') &&
            entry.recipientId === recipientId &&
            entry.channel === channel &&
            entry.at >= from &&
            entry.at < to).length;
    }
    /** Copy of the append-only log, oldest first. */
    entries() {
        return structuredClone(this.log);
    }
    /** Copy of every step, in insertion order. */
    allSteps() {
        return structuredClone([...this.steps.values()]);
    }
    hasReservation(key) {
        return this.reservations.has(key);
    }
    contact(recipientId, channel) {
        const key = JSON.stringify([recipientId, channel]);
        let state = this.contacts.get(key);
        if (!state) {
            state = { consent: false, optedOut: false };
            this.contacts.set(key, state);
        }
        return state;
    }
}
exports.MemoryStore = MemoryStore;
