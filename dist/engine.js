"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCutuca = createCutuca;
const node_crypto_1 = require("node:crypto");
const decide_1 = require("./decide");
const keys_1 = require("./keys");
const time_1 = require("./time");
const CLAIM_BATCH = 100;
const MAX_BATCHES = 1000;
function validate(config, defaultTimeZone) {
    if (!(0, time_1.isValidTimeZone)(defaultTimeZone))
        throw new Error(`cutuca: invalid defaultTimeZone "${defaultTimeZone}"`);
    for (const channel of Object.values(config.channels)) {
        if (channel.window)
            (0, time_1.assertWindow)(channel.window);
    }
    const nudges = new Map();
    for (const nudge of config.nudges) {
        if (nudges.has(nudge.id))
            throw new Error(`cutuca: duplicate nudge "${nudge.id}"`);
        if (nudge.steps.length === 0)
            throw new Error(`cutuca: nudge "${nudge.id}" has no steps`);
        const holdout = nudge.holdoutPercent ?? 0;
        if (holdout < 0 || holdout > 100)
            throw new Error(`cutuca: holdoutPercent of "${nudge.id}" must be 0-100`);
        for (const step of nudge.steps) {
            if (!config.channels[step.channel]) {
                throw new Error(`cutuca: nudge "${nudge.id}" uses unknown channel "${step.channel}"`);
            }
            if (step.window)
                (0, time_1.assertWindow)(step.window);
        }
        nudges.set(nudge.id, nudge);
    }
    return nudges;
}
function createCutuca(config) {
    const { store, channels } = config;
    const defaultTimeZone = config.defaultTimeZone ?? 'UTC';
    const nudges = validate(config, defaultTimeZone);
    const clock = config.clock ?? (() => new Date());
    const stopKeywords = config.stopKeywords ?? ['SAIR', 'STOP'];
    const optOutReply = config.optOutReply ?? 'You will not receive more messages here.';
    const defaultReply = config.defaultReply ?? 'This number does not read replies.';
    const claimTimeoutMs = config.claimTimeoutMs ?? 5 * 60_000;
    const retryDelayMs = config.retryDelayMs ?? 60_000;
    async function log(step, type, at, extra = {}) {
        const entry = {
            at,
            type,
            recipientId: step.recipient.id,
            nudgeId: step.nudgeId,
            channel: step.channel,
            stepIndex: step.stepIndex,
            stepId: step.id,
            ...extra,
        };
        await store.appendLog(entry);
        return entry;
    }
    async function scheduleNext(step, now) {
        const nextIndex = step.stepIndex + 1;
        const next = nudges.get(step.nudgeId)?.steps[nextIndex];
        if (!next)
            return;
        await store.insertStep({
            id: (0, keys_1.stepKey)(step.nudgeId, step.recipient.id, step.dedupeKey, nextIndex),
            nudgeId: step.nudgeId,
            recipient: step.recipient,
            dedupeKey: step.dedupeKey,
            stepIndex: nextIndex,
            channel: next.channel,
            payload: step.payload,
            dueAt: new Date(now.getTime() + (next.wait ?? 0)),
            status: 'pending',
            claims: 0,
        });
    }
    /** Writes the outcome only if this worker still owns the claim. */
    async function finish(step, now, status, type, options = {}) {
        const owned = await store.finishStep(step.id, step.claimId ?? '', { status, dueAt: options.dueAt });
        if (!owned)
            return [];
        const entry = await log(step, type, now, { until: options.dueAt, detail: options.detail });
        if (options.advance)
            await scheduleNext(step, now);
        return [entry];
    }
    async function process(step, now) {
        const nudge = nudges.get(step.nudgeId);
        const stepConfig = nudge?.steps[step.stepIndex];
        const channel = channels[step.channel];
        if (!nudge || !stepConfig || !channel) {
            return finish(step, now, 'cancelled', 'refused', { detail: 'nudge or channel is no longer configured' });
        }
        const timeZone = (0, time_1.resolveTimeZone)(step.recipient.timeZone, defaultTimeZone);
        const window = stepConfig.window ?? channel.window;
        const dailyCap = stepConfig.dailyCap ?? channel.dailyCap;
        const contact = await store.getContactState(step.recipient.id, step.channel);
        const [dayStart, dayEnd] = (0, time_1.localDayBounds)(now, timeZone);
        const sentToday = dailyCap === undefined ? 0 : await store.countSends(step.recipient.id, step.channel, dayStart, dayEnd);
        let done;
        try {
            done = await nudge.isDone(step.recipient, step.payload);
        }
        catch (error) {
            const dueAt = new Date(now.getTime() + retryDelayMs);
            return finish(step, now, 'pending', 'check-failed', { dueAt, detail: String(error) });
        }
        const decision = (0, decide_1.decide)({
            now,
            timeZone,
            done,
            optedOut: contact.optedOut,
            requiresConsent: channel.requiresConsent ?? false,
            hasConsent: contact.consent,
            window,
            dailyCap,
            sentToday,
        });
        if (decision.action === 'cancel')
            return finish(step, now, 'cancelled', 'cancelled-done');
        if (decision.action === 'skip') {
            const type = decision.reason === 'opted-out' ? 'skipped-opted-out' : 'skipped-no-consent';
            return finish(step, now, 'skipped', type, { advance: true });
        }
        if (decision.action === 'defer') {
            return finish(step, now, 'pending', 'deferred', { dueAt: decision.until, detail: decision.reason });
        }
        if (!(await store.reserve(step.id, now))) {
            // Held by a worker that crashed mid-send: the outcome is in doubt, so never send again.
            // On a first claim another worker owns this step right now and will record the outcome.
            if (step.claims <= 1)
                return [];
            return finish(step, now, 'unknown', 'unknown', { advance: true, detail: 'reservation held by an unfinished attempt' });
        }
        let slot;
        if (dailyCap !== undefined) {
            const localDate = (0, time_1.localDateKey)(now, timeZone);
            for (let n = 1; n <= dailyCap && !slot; n += 1) {
                const candidate = (0, keys_1.capKey)(step.channel, step.recipient.id, localDate, n);
                if (await store.reserve(candidate, now))
                    slot = candidate;
            }
            if (!slot) {
                await store.release(step.id);
                const dueAt = (0, time_1.nextLocalDayOpen)(now, timeZone, window);
                return finish(step, now, 'pending', 'deferred', { dueAt, detail: 'daily-cap' });
            }
        }
        let result;
        try {
            result = await channel.adapter.send({
                nudgeId: step.nudgeId,
                channel: step.channel,
                recipient: step.recipient,
                payload: step.payload,
                stepIndex: step.stepIndex,
                reservationKey: step.id,
            });
        }
        catch (error) {
            result = { status: 'unknown', reason: String(error) };
        }
        if (result.status === 'sent') {
            return finish(step, now, 'sent', 'sent', { advance: true, detail: result.providerId });
        }
        if (result.status === 'refused') {
            await store.release(step.id);
            if (slot)
                await store.release(slot);
            return finish(step, now, 'refused', 'refused', { advance: true, detail: result.reason });
        }
        return finish(step, now, 'unknown', 'unknown', { advance: true, detail: result.reason });
    }
    async function trigger(nudgeId, recipient, payload = {}, options = {}) {
        const nudge = nudges.get(nudgeId);
        const first = nudge?.steps[0];
        if (!nudge || !first)
            throw new Error(`cutuca: unknown nudge "${nudgeId}"`);
        const now = clock();
        const dedupeKey = options.dedupeKey ?? '';
        if ((0, keys_1.isHeldOut)(nudgeId, recipient.id, nudge.holdoutPercent ?? 0)) {
            if (await store.reserve((0, keys_1.holdoutKey)(nudgeId, recipient.id, dedupeKey), now)) {
                await store.appendLog({ at: now, type: 'holdout', recipientId: recipient.id, nudgeId });
            }
            return { status: 'holdout' };
        }
        const stepId = (0, keys_1.stepKey)(nudgeId, recipient.id, dedupeKey, 0);
        const inserted = await store.insertStep({
            id: stepId,
            nudgeId,
            recipient,
            dedupeKey,
            stepIndex: 0,
            channel: first.channel,
            payload,
            dueAt: new Date(now.getTime() + (options.delay ?? 0) + (first.wait ?? 0)),
            status: 'pending',
            claims: 0,
        });
        return inserted ? { status: 'scheduled', stepId } : { status: 'duplicate' };
    }
    async function runDue(now = clock()) {
        const written = [];
        const staleBefore = new Date(now.getTime() - claimTimeoutMs);
        for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
            const steps = await store.claimDue(now, { limit: CLAIM_BATCH, claimId: (0, node_crypto_1.randomUUID)(), staleBefore });
            if (steps.length === 0)
                break;
            for (const step of steps)
                written.push(...(await process(step, now)));
        }
        return written;
    }
    async function handleInbound(channel, recipientId, text) {
        if (!(0, keys_1.isStopKeyword)(text, stopKeywords))
            return { kind: 'reply', reply: defaultReply };
        const now = clock();
        await store.setOptOut(recipientId, channel, now);
        await store.appendLog({ at: now, type: 'opted-out', recipientId, channel });
        for (const step of await store.cancelPending(recipientId, channel)) {
            await log(step, 'skipped-opted-out', now);
            await scheduleNext(step, now);
        }
        return { kind: 'opt-out', reply: optOutReply };
    }
    async function recordConsent(recipientId, channel, granted) {
        await store.setConsent(recipientId, channel, granted, clock());
    }
    return { trigger, runDue, handleInbound, recordConsent };
}
