import { describe, expect, it } from 'vitest';
import { stepKey } from './keys';
import type { MemoryStore } from './memory-store';
import { MINUTE, ana, setup } from './test-helpers';
import type { SendResult, Step, Store } from './types';

const pushKey = stepKey('welcome', 'ana', '', 0);

/** Adapter response that stays in flight until `release` is called. */
function gate() {
  let release: (result: SendResult) => void = () => undefined;
  const pending = new Promise<SendResult>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

describe('reserve before send', () => {
  it('writes the reservation before the adapter is called', async () => {
    const t = setup();
    let reservedAtSend = false;
    t.push.respondWith((message) => {
      reservedAtSend = t.store.hasReservation(message.reservationKey);
      return { status: 'sent' };
    });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();

    expect(reservedAtSend).toBe(true);
    expect(t.push.sent[0]?.reservationKey).toBe(pushKey);
  });

  it('releases the reservation on a definite refusal and moves to the next step', async () => {
    const t = setup();
    t.push.respondWith({ status: 'refused', reason: 'no device token' });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();

    expect(t.store.hasReservation(pushKey)).toBe(false);
    expect(t.types()).toEqual(['refused']);

    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.push.sent).toHaveLength(1);
    expect(t.whatsapp.sent).toHaveLength(1);
    expect(t.types()).toEqual(['refused', 'sent']);
  });

  it('keeps the reservation on an unknown outcome and never sends that step again', async () => {
    const t = setup();
    t.push.respondWith({ status: 'unknown', reason: 'timeout' });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();
    t.advance(60 * MINUTE);
    await t.kit.runDue();
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(1);
    expect(t.store.hasReservation(pushKey)).toBe(true);
    expect(t.types()).toEqual(['unknown', 'sent']);
    expect(t.whatsapp.sent).toHaveLength(1);
  });

  it('treats an adapter that throws as an unknown outcome', async () => {
    const t = setup();
    t.push.respondWith(() => {
      throw new Error('socket hang up');
    });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(1);
    expect(t.store.hasReservation(pushKey)).toBe(true);
    expect(t.store.entries()[0]).toMatchObject({ type: 'unknown', detail: 'Error: socket hang up' });
  });
});

describe('concurrency', () => {
  it('does not double-send when two runDue calls overlap', async () => {
    const t = setup();
    const inFlight = gate();
    t.push.respondWith(() => inFlight.pending);
    await t.kit.trigger('welcome', ana);

    const first = t.kit.runDue();
    const second = t.kit.runDue();
    await second;
    inFlight.release({ status: 'sent' });
    await first;

    expect(t.push.sent).toHaveLength(1);
    expect(t.types()).toEqual(['sent']);
  });

  it('still sends once when the store hands the same step to two workers', async () => {
    const handedOut: Step[][] = [];
    const leaky = (store: MemoryStore): Store =>
      new Proxy(store, {
        get(target, property) {
          if (property !== 'claimDue') {
            const value = Reflect.get(target, property) as unknown;
            return typeof value === 'function' ? value.bind(target) : value;
          }
          return async (...args: Parameters<Store['claimDue']>) => {
            const fresh = await target.claimDue(...args);
            if (fresh.length > 0) handedOut.push(fresh);
            return handedOut.length === 1 && fresh.length === 0 ? (handedOut.shift() ?? []) : fresh;
          };
        },
      });
    const t = setup({ wrapStore: leaky });
    const inFlight = gate();
    t.push.respondWith(() => inFlight.pending);
    await t.kit.trigger('welcome', ana);

    const first = t.kit.runDue();
    const second = t.kit.runDue();
    await second;
    inFlight.release({ status: 'sent' });
    await first;

    expect(t.push.sent).toHaveLength(1);
    expect(t.types()).toEqual(['sent']);
  });

  it('records unknown, without sending, for a step whose worker died after reserving', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana);
    const [crashed] = await t.store.claimDue(t.now(), { limit: 10, claimId: 'dead', staleBefore: new Date(0) });
    await t.store.reserve(crashed?.id ?? '', t.now());

    t.advance(4 * MINUTE);
    await t.kit.runDue();
    expect(t.types()).toEqual([]);

    t.advance(1 * MINUTE);
    await t.kit.runDue();
    expect(t.push.sent).toHaveLength(0);
    expect(t.types()).toEqual(['unknown']);
  });

  it('lets only the worker that owns the claim record the outcome', async () => {
    const t = setup();
    const inFlight = gate();
    t.push.respondWith(() => inFlight.pending);
    await t.kit.trigger('welcome', ana);

    const slow = t.kit.runDue();
    await Promise.resolve();
    t.advance(6 * MINUTE);
    await t.kit.runDue();
    inFlight.release({ status: 'sent' });
    await slow;

    expect(t.push.sent).toHaveLength(1);
    expect(t.types()).toEqual(['unknown']);
    expect(t.store.allSteps()).toHaveLength(2);
  });
});
