import type { ChannelAdapter, OutboundMessage, SendResult } from './types';

export type FakeResponder = SendResult | ((message: OutboundMessage) => SendResult | Promise<SendResult>);

export interface FakeChannel extends ChannelAdapter {
  /** Every message the adapter was asked to send, in order. */
  readonly sent: OutboundMessage[];
  /** Changes what the next sends answer. Default is `{ status: 'sent' }`. */
  respondWith(responder: FakeResponder): void;
}

/** Channel adapter that records messages instead of delivering them. For tests and examples. */
export function createFakeChannel(initial: FakeResponder = { status: 'sent' }): FakeChannel {
  let responder = initial;
  const sent: OutboundMessage[] = [];
  return {
    sent,
    respondWith(next) {
      responder = next;
    },
    async send(message) {
      sent.push(message);
      return typeof responder === 'function' ? responder(message) : responder;
    },
  };
}
