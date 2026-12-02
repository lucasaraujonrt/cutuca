import { createNudgeKit } from './engine';
import { createFakeChannel } from './fake-channel';
import { MemoryStore } from './memory-store';
import type { ChannelConfig, NudgeDefinition, NudgeKitConfig, Recipient, Store } from './types';

export const MINUTE = 60_000;
/** 12:00 in America/Sao_Paulo (UTC-3, no DST). */
export const NOON_SP = '2026-12-02T15:00:00Z';
export const ana: Recipient = { id: 'ana', timeZone: 'America/Sao_Paulo' };

interface Overrides {
  start?: string;
  whatsapp?: Partial<ChannelConfig>;
  nudge?: Partial<NudgeDefinition>;
  config?: Partial<NudgeKitConfig>;
  wrapStore?: (store: MemoryStore) => Store;
}

/** Ladder under test: push, then WhatsApp 10 minutes later. */
export function setup(overrides: Overrides = {}) {
  const store = new MemoryStore();
  const push = createFakeChannel();
  const whatsapp = createFakeChannel();
  const outcome = { done: false };
  let now = new Date(overrides.start ?? NOON_SP);

  const kit = createNudgeKit({
    store: overrides.wrapStore ? overrides.wrapStore(store) : store,
    clock: () => now,
    defaultTimeZone: 'America/Sao_Paulo',
    channels: {
      push: { adapter: push },
      whatsapp: { adapter: whatsapp, ...overrides.whatsapp },
    },
    nudges: [
      {
        id: 'welcome',
        steps: [{ channel: 'push' }, { channel: 'whatsapp', wait: 10 * MINUTE }],
        isDone: async () => outcome.done,
        ...overrides.nudge,
      },
    ],
    ...overrides.config,
  });

  return {
    kit,
    store,
    push,
    whatsapp,
    outcome,
    now: () => now,
    setNow(iso: string) {
      now = new Date(iso);
    },
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
    types: () => store.entries().map((entry) => entry.type),
  };
}
