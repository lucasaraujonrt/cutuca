"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createFakeChannel = createFakeChannel;
/** Channel adapter that records messages instead of delivering them. For tests and examples. */
function createFakeChannel(initial = { status: 'sent' }) {
    let responder = initial;
    const sent = [];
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
