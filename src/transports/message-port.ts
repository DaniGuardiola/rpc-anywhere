import {
  rpcTransportMessageIn,
  rpcTransportMessageOut,
  type RPCTransportOptions,
} from "../transport-utils.ts";
import { type RPCTransport } from "../types.ts";

/**
 * An object that receives messages, like a `MessagePort`, a `Window` or a
 * `Worker`.
 */
export type RPCMessageReceiver = {
  addEventListener(type: "message", listener: (event: any) => void): void;
  removeEventListener(type: "message", listener: (event: any) => void): void;
};

/**
 * An object that messages can be sent to, like a `MessagePort`, a `Window` or a
 * `Worker`.
 */
export type RPCMessageSender = {
  postMessage(message: any): void;
};

/**
 * The properties of a
 * [`MessageEvent`](https://developer.mozilla.org/en-US/docs/Web/API/MessageEvent).
 */
export type RPCMessageEvent = {
  readonly data: any;
  readonly lastEventId: string;
  readonly origin: string;
  readonly ports: readonly any[];
  readonly source: any;
};

/**
 * Options for the message port transport.
 */
export type RPCMessagePortTransportOptions = Pick<
  RPCTransportOptions,
  "transportId"
> & {
  /**
   * A filter function that determines if a message should be processed or
   * ignored. Like the `transportId` option, but more flexible to allow for
   * more complex use-cases.
   *
   * It receives the
   * [`MessageEvent`](https://developer.mozilla.org/en-US/docs/Web/API/MessageEvent)
   * object as its only argument. For example, messages can be filtered
   * based on `event.origin` or `event.source`. Only messages sent to a window
   * have them, so they are always empty in iframe transports, which use a
   * private `MessageChannel`.
   */
  filter?(this: void, event: RPCMessageEvent): boolean;

  /**
   * The remote port to send messages to through `postMessage(message)`.
   */
  remotePort?: RPCMessageSender;
};

/**
 * Creates a transport from objects that support `postMessage(message)`
 * and `addEventListener("message", listener)`. This includes `Window`,
 * `Worker`, `MessagePort`, and `BroadcastChannel`.
 *
 * This is useful for RPCs between, among other things, iframes or workers.
 *
 * If messages are received in one object and sent to another, pass the first
 * one as the port, and the second one in the `remotePort` option. Then, the
 * port doesn't need to support `postMessage(message)`.
 */
export function createTransportFromMessagePort(
  /**
   * The local port that will receive "message" events through
   * `addEventListener("message", listener)`.
   */
  port: RPCMessageReceiver,

  /**
   * Options for the message port transport.
   */
  options: RPCMessagePortTransportOptions & { remotePort: RPCMessageSender },
): RPCTransport;

/**
 * Creates a transport from objects that support `postMessage(message)`
 * and `addEventListener("message", listener)`. This includes `Window`,
 * `Worker`, `MessagePort`, and `BroadcastChannel`.
 *
 * This is useful for RPCs between, among other things, iframes or workers.
 */
export function createTransportFromMessagePort(
  /**
   * The local port that will receive "message" events through
   * `addEventListener("message", listener)`. If the `remotePort` option is
   * omitted, it will also be used to send messages through
   * `postMessage(message)`.
   */
  port: RPCMessageReceiver & RPCMessageSender,

  /**
   * Options for the message port transport.
   */
  options?: RPCMessagePortTransportOptions,
): RPCTransport;

export function createTransportFromMessagePort(
  port: RPCMessageReceiver,
  options: RPCMessagePortTransportOptions = {},
): RPCTransport {
  options = { ...options }; // the object can be reused with other options
  const { filter, remotePort } = options;

  // Without `remotePort`, the types above require a port that can send.
  const remote = remotePort ?? (port as RPCMessageReceiver & RPCMessageSender);

  let transportHandler: ((event: RPCMessageEvent) => void) | undefined;
  return {
    send(data) {
      remote.postMessage(rpcTransportMessageOut(data, options));
    },
    registerHandler(handler) {
      transportHandler = (event) => {
        const message = event.data;
        const [ignore, data] = rpcTransportMessageIn(message, {
          ...options,
          filter: () => filter?.(event),
        });
        if (ignore) return;
        handler(data);
      };
      port.addEventListener("message", transportHandler);
      // Ports queue messages until started. This doesn't call `port.start`
      // because a page's global `start` function is also `window.start`, or use
      // `instanceof` because it fails with ports from other windows.
      try {
        MessagePort.prototype.start.call(port);
      } catch {
        // it isn't a port
      }
    },
    unregisterHandler() {
      if (transportHandler)
        port.removeEventListener("message", transportHandler);
    },
  };
}
