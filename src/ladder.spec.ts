import { describe, expect, it } from 'vitest';
import { MINUTE, ana, setup } from './test-helpers';

describe('ladder', () => {
  it('sends nothing before the trigger delay has passed', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana, { name: 'Ana' }, { delay: 10 * MINUTE });

    t.advance(9 * MINUTE);
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(0);
    expect(t.types()).toEqual([]);
  });

  it('walks the ladder one channel at a time, waiting between steps', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana, { name: 'Ana' }, { delay: 10 * MINUTE });

    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.push.sent.map((m) => m.payload)).toEqual([{ name: 'Ana' }]);
    expect(t.whatsapp.sent).toHaveLength(0);

    t.advance(9 * MINUTE);
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(0);

    t.advance(1 * MINUTE);
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(1);
    expect(t.types()).toEqual(['sent', 'sent']);
  });

  it('cancels the rest of the ladder once the outcome is done', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();

    t.outcome.done = true;
    t.advance(10 * MINUTE);
    await t.kit.runDue();
    t.advance(60 * MINUTE);
    await t.kit.runDue();

    expect(t.whatsapp.sent).toHaveLength(0);
    expect(t.types()).toEqual(['sent', 'cancelled-done']);
    expect(t.store.allSteps().map((s) => s.status)).toEqual(['sent', 'cancelled']);
  });

  it('checks the outcome before the first send too', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana);
    t.outcome.done = true;
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(0);
    expect(t.types()).toEqual(['cancelled-done']);
  });

  it('neither sends nor cancels when the outcome check fails, and retries later', async () => {
    let failing = true;
    const t = setup({
      nudge: {
        isDone: async () => {
          if (failing) throw new Error('db down');
          return false;
        },
      },
    });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();
    expect(t.push.sent).toHaveLength(0);
    expect(t.types()).toEqual(['check-failed']);

    failing = false;
    t.advance(1 * MINUTE);
    await t.kit.runDue();
    expect(t.push.sent).toHaveLength(1);
  });

  it('ignores a repeated trigger unless a dedupe key marks a new occurrence', async () => {
    const t = setup();
    expect((await t.kit.trigger('welcome', ana)).status).toBe('scheduled');
    expect((await t.kit.trigger('welcome', ana)).status).toBe('duplicate');
    await t.kit.runDue();
    expect((await t.kit.trigger('welcome', ana)).status).toBe('duplicate');
    expect((await t.kit.trigger('welcome', ana, {}, { dedupeKey: '2026-12' })).status).toBe('scheduled');
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(2);
  });

  it('rejects a nudge that points at an unknown channel', () => {
    expect(() => setup({ nudge: { steps: [{ channel: 'sms' }] } })).toThrow(/unknown channel "sms"/);
  });
});
