import type { ClaimOptions, ContactState, LogEntry, Step, StepStatus, Store } from './types';

/** In-memory `Store` for tests, examples and single-process prototypes. Nothing is persisted. */
export class MemoryStore implements Store {
  private readonly steps = new Map<string, Step>();
  private readonly reservations = new Map<string, Date>();
  private readonly contacts = new Map<string, ContactState>();
  private readonly log: LogEntry[] = [];

  async insertStep(step: Step): Promise<boolean> {
    if (this.steps.has(step.id)) return false;
    this.steps.set(step.id, structuredClone(step));
    return true;
  }

  async claimDue(now: Date, options: ClaimOptions): Promise<Step[]> {
    const claimed: Step[] = [];
    for (const step of this.steps.values()) {
      if (claimed.length >= options.limit) break;
      const due = step.status === 'pending' && step.dueAt <= now;
      const stale =
        step.status === 'processing' && step.claimedAt !== undefined && step.claimedAt <= options.staleBefore;
      if (!due && !stale) continue;
      step.status = 'processing';
      step.claimId = options.claimId;
      step.claimedAt = now;
      step.claims += 1;
      claimed.push(structuredClone(step));
    }
    return claimed;
  }

  async finishStep(id: string, claimId: string, patch: { status: StepStatus; dueAt?: Date }): Promise<boolean> {
    const step = this.steps.get(id);
    if (!step || step.status !== 'processing' || step.claimId !== claimId) return false;
    step.status = patch.status;
    if (patch.status === 'pending') step.claims = 0;
    if (patch.dueAt) step.dueAt = patch.dueAt;
    step.claimId = undefined;
    step.claimedAt = undefined;
    return true;
  }

  async cancelPending(recipientId: string, channel: string): Promise<Step[]> {
    const cancelled: Step[] = [];
    for (const step of this.steps.values()) {
      if (step.status !== 'pending' || step.recipient.id !== recipientId || step.channel !== channel) continue;
      step.status = 'skipped';
      cancelled.push(structuredClone(step));
    }
    return cancelled;
  }

  async reserve(key: string, at: Date): Promise<boolean> {
    if (this.reservations.has(key)) return false;
    this.reservations.set(key, at);
    return true;
  }

  async release(key: string): Promise<void> {
    this.reservations.delete(key);
  }

  async getContactState(recipientId: string, channel: string): Promise<ContactState> {
    return { ...this.contact(recipientId, channel) };
  }

  async setConsent(recipientId: string, channel: string, granted: boolean): Promise<void> {
    this.contact(recipientId, channel).consent = granted;
  }

  async setOptOut(recipientId: string, channel: string): Promise<void> {
    this.contact(recipientId, channel).optedOut = true;
  }

  async appendLog(entry: LogEntry): Promise<void> {
    this.log.push(structuredClone(entry));
  }

  async countSends(recipientId: string, channel: string, from: Date, to: Date): Promise<number> {
    return this.log.filter(
      (entry) =>
        (entry.type === 'sent' || entry.type === 'unknown') &&
        entry.recipientId === recipientId &&
        entry.channel === channel &&
        entry.at >= from &&
        entry.at < to,
    ).length;
  }

  /** Copy of the append-only log, oldest first. */
  entries(): LogEntry[] {
    return structuredClone(this.log);
  }

  /** Copy of every step, in insertion order. */
  allSteps(): Step[] {
    return structuredClone([...this.steps.values()]);
  }

  hasReservation(key: string): boolean {
    return this.reservations.has(key);
  }

  private contact(recipientId: string, channel: string): ContactState {
    const key = JSON.stringify([recipientId, channel]);
    let state = this.contacts.get(key);
    if (!state) {
      state = { consent: false, optedOut: false };
      this.contacts.set(key, state);
    }
    return state;
  }
}
