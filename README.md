<p align="center"><img src="https://raw.githubusercontent.com/lucasaraujonrt/cutuca/main/assets/icon-128.png" width="96" height="96" alt="cutuca icon: a hand poking a chat bubble"></p>

# cutuca

cutuca decides, per recipient, whether a nudge goes out, when, and through which channel.
You describe a nudge as a ladder of channels (push first, WhatsApp ten minutes later if the recipient still has not done the thing), and the engine applies consent, opt-out, send windows, daily caps and a holdout group before each send.
It has no scheduler and no storage of its own: your job runner calls it, and all state lives behind a `Store` interface you implement.

Status: v0. No runtime dependencies. Node 20 or later.

## For AI agents

`llms.txt` is a single-file guide written for coding agents: the four calls, the configuration, how to write an adapter and a `Store` (with the SQL shape of each atomic method), the order of the rules, and the mistakes to avoid. It ships in the package, so an agent can read `node_modules/cutuca/llms.txt` without network access. Point your agent at it before asking for an integration.

## Quick start

This is `examples/quickstart.js`. Run it with `pnpm build && pnpm example`.

```js
const { createCutuca, MemoryStore, createFakeChannel } = require('cutuca');

async function main() {
  let now = new Date('2026-12-02T22:55:00Z'); // 19:55 in Sao Paulo
  const done = new Set();
  const window = { start: '09:00', end: '20:00' };
  const kit = createCutuca({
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
```

Output:

```text
2026-12-02T22:55:00Z ana push sent
2026-12-02T22:55:00Z bia push sent
2026-12-02T23:05:00Z ana whatsapp deferred 2026-12-03T12:00:00.000Z
2026-12-02T23:05:00Z bia whatsapp cancelled-done
2026-12-03T12:00:00Z ana whatsapp sent
{ kind: 'opt-out', reply: 'You will not receive more messages here.' }
```

## API

```ts
const kit = createCutuca(config);

kit.trigger(nudgeId, recipient, payload?, { delay?, dedupeKey? }); // records the first pending step
kit.runDue(now?);                                  // processes due steps, returns the log entries written
kit.handleInbound(channel, recipientId, text);     // opt-out keywords, fixed replies
kit.recordConsent(recipientId, channel, granted);
```

`delay` and `wait` are milliseconds. `trigger` returns `scheduled`, `holdout` or `duplicate`. A second `trigger` for the same nudge and recipient is a `duplicate` unless you pass a different `dedupeKey`.

`handleInbound` takes the recipient id, not a phone number. Your webhook maps the sender to a recipient first. It returns the reply text; sending it is your job.

Also exported: `decide` (the pure decision function the engine uses), `MemoryStore`, `createFakeChannel`, `isHeldOut`, `holdoutBucket`, `isStopKeyword`, `stepKey`, and every type.

### Rules, in the order they are applied

Before every send, the engine reads the current state and applies these in order. The first one that matches wins.

1. `isDone(recipient, payload)` is true: the step and the rest of the ladder are cancelled (`cancelled-done`).
2. The recipient opted out of the channel: the step is skipped and the ladder moves on (`skipped-opted-out`).
3. The channel has `requiresConsent` and no consent is recorded: skipped, the ladder moves on (`skipped-no-consent`).
4. The local time is outside the send window: the step is deferred to the next opening (`deferred`).
5. The daily cap for the local day is reached: the step is deferred to the next local day (`deferred`).
6. Otherwise the engine reserves the step, then calls the adapter.

Local time and local day use the recipient's `timeZone`, or `defaultTimeZone` (default `UTC`) when it is missing or invalid. The daily cap is per recipient and channel, across all nudges. A ladder step can override the channel's `window` and `dailyCap`.

If `isDone` throws, the step is neither sent nor cancelled. It is retried after `retryDelayMs` (`check-failed`).

Holdout is decided at `trigger`: a stable hash of `(nudgeId, recipientId)` puts `holdoutPercent` of recipients in a group that is logged as `holdout` once and never gets a step.

### Channel adapter

```ts
interface ChannelAdapter {
  send(message: OutboundMessage): Promise<SendResult>;
}

interface OutboundMessage {
  nudgeId: string;
  channel: string;
  recipient: Recipient;       // { id, timeZone? }
  payload: Payload;           // whatever you passed to trigger
  stepIndex: number;
  reservationKey: string;     // unique per step, usable as a provider idempotency key
}

type SendResult =
  | { status: 'sent'; providerId?: string }
  | { status: 'refused'; reason: string }   // definitely not delivered
  | { status: 'unknown'; reason: string };  // timeout or doubt
```

What each result does:

| Result | Reservation | Daily cap | Ladder |
| --- | --- | --- | --- |
| `sent` | kept | counted | next step is scheduled after its `wait` |
| `refused` | released | not counted | next step is scheduled after its `wait` |
| `unknown`, or the adapter throws | kept | counted | next step is scheduled after its `wait` |

A step is never sent twice. After `unknown` the message may or may not have arrived, so that step is not retried; the ladder still moves to the next channel, which checks `isDone` first. Return `refused` only when you are sure nothing was delivered.

### Store

```ts
interface Store {
  insertStep(step: Step): Promise<boolean>;                    // false if the id already exists
  claimDue(now: Date, options: ClaimOptions): Promise<Step[]>; // atomic: one caller per step
  finishStep(id: string, claimId: string, patch: { status: StepStatus; dueAt?: Date }): Promise<boolean>;
  cancelPending(recipientId: string, channel: string): Promise<Step[]>;
  reserve(key: string, at: Date): Promise<boolean>;            // unique insert
  release(key: string): Promise<void>;
  getContactState(recipientId: string, channel: string): Promise<ContactState>;
  setConsent(recipientId: string, channel: string, granted: boolean, at: Date): Promise<void>;
  setOptOut(recipientId: string, channel: string, at: Date): Promise<void>;
  appendLog(entry: LogEntry): Promise<void>;                   // append-only
  countSends(recipientId: string, channel: string, from: Date, to: Date): Promise<number>;
}
```

The delivery guarantees rest on four methods being atomic: `insertStep` and `reserve` are unique inserts, `claimDue` hands a step to one caller, and `finishStep` applies only while the caller still owns the claim. In SQL these are a unique index, `UPDATE ... WHERE status = 'pending' ... RETURNING`, and `UPDATE ... WHERE claim_id = $1`. `src/types.ts` documents each method, and `src/memory-store.ts` is a reference implementation in about 100 lines.

A step left in `processing` longer than `claimTimeoutMs` (default 5 minutes) is claimed again. If its reservation is already held, the first worker may have sent it, so it is logged as `unknown` and not sent. Keep `claimTimeoutMs` longer than one `runDue` call can take: steps are sent one after another in batches of 100, and a step still in flight when the timeout passes is logged as `unknown` by the next run.

### Log

Every decision is appended through `Store.appendLog` with a `type`: `sent`, `refused`, `unknown`, `deferred`, `cancelled-done`, `skipped-no-consent`, `skipped-opted-out`, `holdout`, `opted-out`, `check-failed`. Entries carry the recipient, nudge, channel and step, plus `until` for deferrals.

## What it does not do

- It does not send anything. There is no WhatsApp, push, email or SMS client; you write the adapter.
- It does not schedule. Call `runDue` from a cron job or a queue worker.
- It does not persist. `MemoryStore` is for tests; production needs your own `Store`.
- It does not know whether a message was opened or read. Escalation and cancellation depend only on `isDone`.
- It does not generate text or use AI. Replies are fixed strings you configure.
- It does not merge several pending items into one message (a digest).
- It does not support send windows that cross midnight. `start` must be before `end`.
- It does not map phone numbers or device tokens to recipients.
- It does not undo an opt-out. `recordConsent(..., true)` does not clear it; that is a change in your `Store`.

## Development

```bash
pnpm install
pnpm build
pnpm test
```

## License

MIT
