import type { ChannelAdapter, OutboundMessage, SendResult } from './types';
export type FakeResponder = SendResult | ((message: OutboundMessage) => SendResult | Promise<SendResult>);
export interface FakeChannel extends ChannelAdapter {
    /** Every message the adapter was asked to send, in order. */
    readonly sent: OutboundMessage[];
    /** Changes what the next sends answer. Default is `{ status: 'sent' }`. */
    respondWith(responder: FakeResponder): void;
}
/** Channel adapter that records messages instead of delivering them. For tests and examples. */
export declare function createFakeChannel(initial?: FakeResponder): FakeChannel;
