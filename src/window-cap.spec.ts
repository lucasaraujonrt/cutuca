import { describe, expect, it } from 'vitest';
import { decide } from './decide';
import { MINUTE, ana, setup } from './test-helpers';
import type { NudgeDefinition } from './types';

const window = { start: '09:00', end: '20:00' };
const whatsappOnly: Partial<NudgeDefinition> = { steps: [{ channel: 'whatsapp' }] };

describe('send window in the recipient timezone', () => {
  it('defers a step that falls after the window to the next opening, then sends', async () => {
    // 23:30 on Dec 2 in Sao Paulo is already Dec 3 in UTC.
    const t = setup({ start: '2026-12-03T02:30:00Z', whatsapp: { window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana);
    const [entry] = await t.kit.runDue();

    expect(entry).toMatchObject({ type: 'deferred', detail: 'outside-window' });
    expect(entry?.until?.toISOString()).toBe('2026-12-03T12:00:00.000Z');
    expect(t.whatsapp.sent).toHaveLength(0);

    t.setNow('2026-12-03T11:59:00Z');
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(0);

    t.setNow('2026-12-03T12:00:00Z');
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(1);
    expect(t.types()).toEqual(['deferred', 'sent']);
  });

  it('defers a step that falls before the window to the same local day', async () => {
    const t = setup({ start: '2026-12-02T10:00:00Z', whatsapp: { window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana);
    const [entry] = await t.kit.runDue();

    expect(entry?.until?.toISOString()).toBe('2026-12-02T12:00:00.000Z');
  });

  it('uses each recipient timezone, not the server one', async () => {
    const t = setup({ start: '2026-12-02T10:00:00Z', whatsapp: { window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', { id: 'lis', timeZone: 'Europe/Lisbon' });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();

    expect(t.whatsapp.sent.map((m) => m.recipient.id)).toEqual(['lis']);
  });

  it('opens at the right instant across a daylight saving change', async () => {
    // 21:00 EST on Mar 7, 2026. Clocks move forward on Mar 8, so 09:00 is EDT (UTC-4).
    const t = setup({ start: '2026-03-08T02:00:00Z', whatsapp: { window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', { id: 'ny', timeZone: 'America/New_York' });
    const [entry] = await t.kit.runDue();

    expect(entry?.until?.toISOString()).toBe('2026-03-08T13:00:00.000Z');
  });

  it('falls back to the default timezone when the recipient one is invalid or missing', async () => {
    const t = setup({ start: '2026-12-03T02:30:00Z', whatsapp: { window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', { id: 'bad', timeZone: 'Mars/Olympus' });
    await t.kit.trigger('welcome', { id: 'none' });
    const entries = await t.kit.runDue();

    expect(entries.map((e) => e.until?.toISOString())).toEqual([
      '2026-12-03T12:00:00.000Z',
      '2026-12-03T12:00:00.000Z',
    ]);
  });
});

describe('daily cap in the recipient timezone', () => {
  it('counts the local day, not the UTC day, and defers instead of dropping', async () => {
    // 20:30 in Sao Paulo, Dec 2.
    const t = setup({ start: '2026-12-02T23:30:00Z', whatsapp: { dailyCap: 1 }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    await t.kit.runDue();

    // 21:30 in Sao Paulo: a new UTC day, the same local day.
    t.setNow('2026-12-03T00:30:00Z');
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    const [entry] = await t.kit.runDue();

    expect(t.whatsapp.sent).toHaveLength(1);
    expect(entry).toMatchObject({ type: 'deferred', detail: 'daily-cap' });
    expect(entry?.until?.toISOString()).toBe('2026-12-03T03:00:00.000Z');

    t.setNow('2026-12-03T03:00:00Z');
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(2);
    expect(t.types()).toEqual(['sent', 'deferred', 'sent']);
  });

  it('defers a capped step to the next day window opening when there is a window', async () => {
    const t = setup({ whatsapp: { dailyCap: 1, window }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    const entries = await t.kit.runDue();

    expect(entries.map((e) => e.type)).toEqual(['sent', 'deferred']);
    expect(entries[1]?.until?.toISOString()).toBe('2026-12-03T12:00:00.000Z');
  });

  it('does not let a refused send use up the cap', async () => {
    const t = setup({ whatsapp: { dailyCap: 1 }, nudge: whatsappOnly });
    t.whatsapp.respondWith({ status: 'refused', reason: 'invalid number' });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    await t.kit.runDue();

    t.whatsapp.respondWith({ status: 'sent' });
    t.advance(1 * MINUTE);
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    await t.kit.runDue();

    expect(t.types()).toEqual(['refused', 'sent']);
  });

  it('counts an unknown outcome against the cap', async () => {
    const t = setup({ whatsapp: { dailyCap: 1 }, nudge: whatsappOnly });
    t.whatsapp.respondWith({ status: 'unknown', reason: 'timeout' });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    await t.kit.runDue();

    expect(t.whatsapp.sent).toHaveLength(1);
    expect(t.types()).toEqual(['unknown', 'deferred']);
  });

  it('allows up to the cap and defers the one after it', async () => {
    const t = setup({ whatsapp: { dailyCap: 2 }, nudge: whatsappOnly });
    for (const key of ['a', 'b', 'c']) await t.kit.trigger('welcome', ana, {}, { dedupeKey: key });
    await t.kit.runDue();

    expect(t.whatsapp.sent).toHaveLength(2);
    expect(t.types()).toEqual(['sent', 'sent', 'deferred']);
  });

  it('uses every slot of a cap above one when runs overlap', async () => {
    const t = setup({ whatsapp: { dailyCap: 2 }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    const first = t.kit.runDue();
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    await Promise.all([first, t.kit.runDue()]);

    expect(t.whatsapp.sent).toHaveLength(2);
    expect(t.types()).toEqual(['sent', 'sent']);
  });

  it('holds the cap when two runs process different nudges for one recipient at once', async () => {
    const t = setup({ whatsapp: { dailyCap: 1 }, nudge: whatsappOnly });
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    const first = t.kit.runDue();
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    await Promise.all([first, t.kit.runDue()]);

    expect(t.whatsapp.sent).toHaveLength(1);
    expect(t.types().sort()).toEqual(['deferred', 'sent']);
  });
});

describe('decide (pure)', () => {
  const base = {
    now: new Date('2026-12-02T15:00:00Z'),
    timeZone: 'America/Sao_Paulo',
    done: false,
    optedOut: false,
    requiresConsent: true,
    hasConsent: true,
    window,
    dailyCap: 1,
    sentToday: 0,
  };

  it('applies the rules in a fixed order', () => {
    expect(decide(base)).toEqual({ action: 'send' });
    expect(decide({ ...base, sentToday: 1 }).action).toBe('defer');
    expect(decide({ ...base, sentToday: 1, hasConsent: false })).toEqual({ action: 'skip', reason: 'no-consent' });
    expect(decide({ ...base, hasConsent: false, optedOut: true })).toEqual({ action: 'skip', reason: 'opted-out' });
    expect(decide({ ...base, optedOut: true, done: true })).toEqual({ action: 'cancel', reason: 'done' });
  });

  it('treats the window end as closed', () => {
    const at = (iso: string) => decide({ ...base, now: new Date(iso) }).action;
    expect(at('2026-12-02T12:00:00Z')).toBe('send');
    expect(at('2026-12-02T22:59:00Z')).toBe('send');
    expect(at('2026-12-02T23:00:00Z')).toBe('defer');
  });
});
