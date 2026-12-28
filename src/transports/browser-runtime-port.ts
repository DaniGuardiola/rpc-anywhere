import {
  rpcTransportMessageIn,
  rpcTransportMessageOut,
  type RPCTransportOptions,
} from "../transport-utils.ts";
import { type RPCTransport } from "../types.ts";

/**
 * A
 * [`runtime.Port`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/Port)
 * from a browser extension.
 */
export type RPCBrowserRuntimePort = {
  name: string;
  sender?: any;
  postMessage(message: any): void;
  onMessage: {
    addListener(listener: (message: any, port: any) => void): void;
    removeListener(listener: (message: any, port: any) => void): void;
  };
};

/**
 * Options for the browser runtime port transport.
 */
export type RPCBrowserRuntimePortTransportOptions = Pick<
  RPCTransportOptions,
  "transportId"
> & {
  /**
   * A filter function that determines if a message should be processed or
   * ignored. Like the `transportId` option, but more flexible to allow for
   * more complex use-cases.
   *
   * It receives the message and the
   * [`runtime.Port`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/Port)
   * as arguments. For example, messages can be filtered
   * based on `port.name` or `port.sender`.
   */
  filter?(this: void, message: any, port: RPCBrowserRuntimePort): boolean;
};

/**
 * Creates a transport from a browser runtime port. Useful for RPCs
 * in browser extensions, like between content scripts and service workers
 * (background scripts). [Learn more on MDN.](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/Port)
 */
export function createTransportFromBrowserRuntimePort(
  /**
   * The browser runtime port.
   */
  port: RPCBrowserRuntimePort,
  /**
   * Options for the browser runtime port transport.
   */
  options: RPCBrowserRuntimePortTransportOptions = {},
): RPCTransport {
  options = { ...options }; // the object can be reused with other options
  const { filter } = options;
  let transportHandler:
    ((message: any, port: RPCBrowserRuntimePort) => void) | undefined;
  return {
    send(data) {
      port.postMessage(rpcTransportMessageOut(data, options));
    },
    registerHandler(handler) {
      transportHandler = (message, port) => {
        const [ignore, data] = rpcTransportMessageIn(message, {
          ...options,
          filter: () => filter?.(message, port),
        });
        if (ignore) return;
        handler(data);
      };
      port.onMessage.addListener(transportHandler);
    },
    unregisterHandler() {
      if (transportHandler) port.onMessage.removeListener(transportHandler);
    },
  };
}
