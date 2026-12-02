const { createNudgeKit, MemoryStore, createFakeChannel } = require('nudgekit');

async function main() {
  let now = new Date('2026-12-02T22:55:00Z'); // 19:55 in Sao Paulo
  const done = new Set();
  const window = { start: '09:00', end: '20:00' };
  const kit = createNudgeKit({
    store: new MemoryStore(),
    clock: () => now,
    channels: {
      push: { adapter: createFakeChannel() },
      whatsapp: { adapter: createFakeChannel(), requiresConsent: true, dailyCap: 1, window },
    },
    nudges: [{
      id: 'welcome',
      steps: [{ channel: 'push' }, { channel: 'whatsapp', wait: 10 * 60_000 }],
      isDone: async (recipient) => done.has(recipient.id),
    }],
  });
  const run = async (iso) => {
    now = new Date(iso);
    for (const e of await kit.runDue()) console.log(iso, e.recipientId, e.channel, e.type, e.until?.toISOString() ?? '');
  };
  await kit.recordConsent('ana', 'whatsapp', true);
  await kit.trigger('welcome', { id: 'ana', timeZone: 'America/Sao_Paulo' }, { name: 'Ana' });
  await kit.trigger('welcome', { id: 'bia', timeZone: 'America/Sao_Paulo' }, { name: 'Bia' });
  await run('2026-12-02T22:55:00Z'); // push goes to both
  done.add('bia'); //                   Bia does the step, Ana does not
  await run('2026-12-02T23:05:00Z'); // 20:05 local: Bia is cancelled, Ana waits for 09:00
  await run('2026-12-03T12:00:00Z'); // 09:00 local: WhatsApp goes to Ana
  console.log(await kit.handleInbound('whatsapp', 'ana', 'sair'));
}
main();
