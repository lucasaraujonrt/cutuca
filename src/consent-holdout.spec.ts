import { describe, expect, it } from 'vitest';
import { holdoutBucket, isHeldOut } from './keys';
import { MINUTE, ana, setup } from './test-helpers';

describe('consent', () => {
  it('skips a channel that requires consent when none is recorded', async () => {
    const t = setup({ whatsapp: { requiresConsent: true } });
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();
    t.advance(10 * MINUTE);
    await t.kit.runDue();

    expect(t.whatsapp.sent).toHaveLength(0);
    expect(t.types()).toEqual(['sent', 'skipped-no-consent']);
  });

  it('sends once consent is recorded, and stops again when it is withdrawn', async () => {
    const t = setup({ whatsapp: { requiresConsent: true } });
    await t.kit.recordConsent('ana', 'whatsapp', true);
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'a' });
    await t.kit.runDue();
    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(1);

    await t.kit.recordConsent('ana', 'whatsapp', false);
    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'b' });
    await t.kit.runDue();
    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(1);
  });
});

describe('inbound messages', () => {
  it.each(['SAIR', 'sair', ' Sair. ', 'saír', 'STOP', 'stop!'])('opts out on %j', async (text) => {
    const t = setup({ config: { optOutReply: 'Pronto, sem mais mensagens.' } });
    const result = await t.kit.handleInbound('whatsapp', 'ana', text);

    expect(result).toEqual({ kind: 'opt-out', reply: 'Pronto, sem mais mensagens.' });
    expect(t.types()).toEqual(['opted-out']);
  });

  it.each(['quero sair daqui', 'oi', 'stopwatch', ''])('answers %j with the fixed reply', async (text) => {
    const t = setup({ config: { defaultReply: 'Este numero nao le respostas.' } });
    const result = await t.kit.handleInbound('whatsapp', 'ana', text);

    expect(result).toEqual({ kind: 'reply', reply: 'Este numero nao le respostas.' });
    expect(t.types()).toEqual([]);
  });

  it('accepts custom stop keywords', async () => {
    const t = setup({ config: { stopKeywords: ['PARAR'] } });

    expect((await t.kit.handleInbound('whatsapp', 'ana', 'parar')).kind).toBe('opt-out');
    expect((await t.kit.handleInbound('whatsapp', 'ana', 'sair')).kind).toBe('reply');
  });

  it('cancels the pending step on that channel and keeps other channels alive', async () => {
    const t = setup();
    await t.kit.trigger('welcome', ana);
    await t.kit.runDue();
    await t.kit.handleInbound('whatsapp', 'ana', 'sair');

    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.whatsapp.sent).toHaveLength(0);
    expect(t.types()).toEqual(['sent', 'opted-out', 'skipped-opted-out']);

    await t.kit.trigger('welcome', ana, {}, { dedupeKey: 'again' });
    await t.kit.runDue();
    t.advance(10 * MINUTE);
    await t.kit.runDue();
    expect(t.push.sent).toHaveLength(2);
    expect(t.whatsapp.sent).toHaveLength(0);
    expect(t.types().slice(3)).toEqual(['sent', 'skipped-opted-out']);
  });
});

describe('holdout', () => {
  const ids = Array.from({ length: 1000 }, (_, i) => `user-${i}`);

  it('holds nobody out at 0 and everybody at 100', async () => {
    expect(ids.some((id) => isHeldOut('welcome', id, 0))).toBe(false);
    expect(ids.every((id) => isHeldOut('welcome', id, 100))).toBe(true);
  });

  it('assigns a stable bucket per (nudge, recipient), close to the requested share', () => {
    const held = ids.filter((id) => isHeldOut('welcome', id, 50));

    expect(held.length).toBeGreaterThan(440);
    expect(held.length).toBeLessThan(560);
    expect(holdoutBucket('welcome', 'ana')).toBe(holdoutBucket('welcome', 'ana'));
    expect(ids.some((id) => holdoutBucket('welcome', id) !== holdoutBucket('other', id))).toBe(true);
  });

  it('records a held-out recipient once and never sends to them', async () => {
    const t = setup({ nudge: { holdoutPercent: 100 } });
    expect(await t.kit.trigger('welcome', ana)).toEqual({ status: 'holdout' });
    expect(await t.kit.trigger('welcome', ana)).toEqual({ status: 'holdout' });
    t.advance(60 * MINUTE);
    await t.kit.runDue();

    expect(t.push.sent).toHaveLength(0);
    expect(t.store.allSteps()).toEqual([]);
    expect(t.store.entries()).toMatchObject([{ type: 'holdout', recipientId: 'ana', nudgeId: 'welcome' }]);
  });

  it('splits a population the same way on every run', async () => {
    const t = setup({ nudge: { holdoutPercent: 50, steps: [{ channel: 'push' }] } });
    for (const id of ids.slice(0, 100)) await t.kit.trigger('welcome', { id });
    await t.kit.runDue();

    const expected = ids.slice(0, 100).filter((id) => !isHeldOut('welcome', id, 50));
    expect(t.push.sent.map((m) => m.recipient.id)).toEqual(expected);
    expect(t.types().filter((type) => type === 'holdout')).toHaveLength(100 - expected.length);
  });
});
