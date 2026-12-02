const { createCutuca, MemoryStore, createFakeChannel } = require('cutuca');

async function main() {
  const push = createFakeChannel();
  const kit = createCutuca({
    store: new MemoryStore(),
    defaultTimeZone: 'America/Sao_Paulo',
    channels: { push: { adapter: push } },
    nudges: [{ id: 'welcome', steps: [{ channel: 'push' }], isDone: async () => false }],
  });
  const result = await kit.trigger('welcome', { id: 'user-1' }, { name: 'Ana' });
  const entries = await kit.runDue();
  console.log(result.status, entries.map((e) => e.type), push.sent.length);
}
main();
