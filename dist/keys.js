"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stepKey = stepKey;
exports.holdoutKey = holdoutKey;
exports.capKey = capKey;
exports.holdoutBucket = holdoutBucket;
exports.isHeldOut = isHeldOut;
exports.normalizeKeyword = normalizeKeyword;
exports.isStopKeyword = isStopKeyword;
/** JSON array encoding keeps keys unambiguous whatever characters the ids contain. */
function encode(parts) {
    return JSON.stringify(parts);
}
/** Identity of a step and its reservation key: one tuple, one function. */
function stepKey(nudgeId, recipientId, dedupeKey, stepIndex) {
    return encode(['step', nudgeId, recipientId, dedupeKey, stepIndex]);
}
function holdoutKey(nudgeId, recipientId, dedupeKey) {
    return encode(['holdout', nudgeId, recipientId, dedupeKey]);
}
function capKey(channel, recipientId, localDate, slot) {
    return encode(['cap', channel, recipientId, localDate, slot]);
}
function fnv1a(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}
/** Stable bucket 0-99 for (nudgeId, recipientId). */
function holdoutBucket(nudgeId, recipientId) {
    return fnv1a(encode([nudgeId, recipientId])) % 100;
}
function isHeldOut(nudgeId, recipientId, holdoutPercent) {
    return holdoutBucket(nudgeId, recipientId) < holdoutPercent;
}
/** Upper case, no accents, no surrounding punctuation or whitespace. */
function normalizeKeyword(text) {
    return text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toUpperCase()
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}
function isStopKeyword(text, keywords) {
    const normalized = normalizeKeyword(text);
    return normalized !== '' && keywords.some((keyword) => normalizeKeyword(keyword) === normalized);
}
