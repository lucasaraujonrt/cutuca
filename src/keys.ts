/** JSON array encoding keeps keys unambiguous whatever characters the ids contain. */
function encode(parts: Array<string | number>): string {
  return JSON.stringify(parts);
}

/** Identity of a step and its reservation key: one tuple, one function. */
export function stepKey(nudgeId: string, recipientId: string, dedupeKey: string, stepIndex: number): string {
  return encode(['step', nudgeId, recipientId, dedupeKey, stepIndex]);
}

export function holdoutKey(nudgeId: string, recipientId: string, dedupeKey: string): string {
  return encode(['holdout', nudgeId, recipientId, dedupeKey]);
}

export function capKey(channel: string, recipientId: string, localDate: string, slot: number): string {
  return encode(['cap', channel, recipientId, localDate, slot]);
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Stable bucket 0-99 for (nudgeId, recipientId). */
export function holdoutBucket(nudgeId: string, recipientId: string): number {
  return fnv1a(encode([nudgeId, recipientId])) % 100;
}

export function isHeldOut(nudgeId: string, recipientId: string, holdoutPercent: number): boolean {
  return holdoutBucket(nudgeId, recipientId) < holdoutPercent;
}

/** Upper case, no accents, no surrounding punctuation or whitespace. */
export function normalizeKeyword(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function isStopKeyword(text: string, keywords: readonly string[]): boolean {
  const normalized = normalizeKeyword(text);
  return normalized !== '' && keywords.some((keyword) => normalizeKeyword(keyword) === normalized);
}
