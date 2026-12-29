import {
  createTransportFromMessagePort,
  type RPCMessagePortTransportOptions,
} from "./message-port.ts";
import { type RPCTransport, type RPCTransportHandler } from "../types.ts";

const IFRAME_MSG_KEY = "[iframe-transport]";
const IFRAME_READY_MSG = "[iframe-transport-ready]";

/**
 * An iframe element.
 */
export type RPCIframeElement = {
  readonly contentWindow: {
    postMessage(message: any, targetOrigin: string, transfer: any[]): void;
  } | null;
  readonly contentDocument: {
    readonly URL: string;
    readonly readyState: string;
  } | null;
  addEventListener(
    type: "load",
    listener: () => void,
    options: { once: true },
  ): void;
  removeEventListener(type: "load", listener: () => void): void;
};

/**
 * Sends a port to the iframe when it loads, and resolves with it when the
 * iframe answers. If the iframe is cross-origin there is no way to know if it
 * has already loaded, so it also sends one right away.
 */
async function connectToIframe(
  iframe: RPCIframeElement,
  id: string | number,
  targetOrigin: string,
) {
  const { contentDocument, contentWindow } = iframe;
  const isCrossOrigin = contentWindow !== null && contentDocument === null;
  const hasLoaded =
    contentDocument?.readyState === "complete" &&
    contentDocument.URL !== "about:blank";
  const ports: MessagePort[] = [];

  return new Promise<MessagePort>((resolve, reject) => {
    function sendPort() {
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      port1.addEventListener("message", function ready(event) {
        if (event.data !== IFRAME_READY_MSG) return;
        port1.removeEventListener("message", ready);
        iframe.removeEventListener("load", sendPort);
        for (const port of ports) if (port !== port1) port.close();
        resolve(port1);
      });
      port1.start();
      try {
        if (!iframe.contentWindow) throw new Error("Unexpected iframe state");
        const message = { [IFRAME_MSG_KEY]: id };
        iframe.contentWindow.postMessage(message, targetOrigin, [port2]);
      } catch (error) {
        iframe.removeEventListener("load", sendPort);
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- it comes from postMessage
        reject(error);
      }
    }

    if (!hasLoaded) iframe.addEventListener("load", sendPort, { once: true });
    if (hasLoaded || isCrossOrigin) sendPort();
  });
}

/**
 * Options for the iframe transport.
 */
export type RPCIframeTransportOptions = Omit<
  RPCMessagePortTransportOptions,
  "transportId" | "remotePort"
> & {
  /**
   * An identifier for the transport. This is used to match the iframe with
   * the parent window. If not set, a default value will be used when establishing
   * the connection.
   */
  transportId?: string | number;

  /**
   * The origin that the iframe must have. If not set, it connects to whatever
   * page is in the iframe. [Learn more about `targetOrigin` on MDN.](
   * https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#targetorigin)
   *
   * @default "*"
   */
  targetOrigin?: string;
};

/**
 * Creates a transport to communicate with an iframe. This is an asynchronous
 * process because it requires waiting for the iframe to load and signal that
 * it's ready to receive messages.
 *
 * The target iframe must use `createIframeParentTransport` with the same
 * `transportId` (if set).
 *
 * Uses `MessageChannel` under the hood. [Learn more about the Channel Messaging
 * API on MDN.](https://developer.mozilla.org/en-US/docs/Web/API/Channel_Messaging_API/Using_channel_messaging)
 *
 * Using the `transportId` option is recommended to
 * avoid conflicts with other connections. If security is a concern, the
 * `targetOrigin` option should be set to the expected origin of the iframe.
 * [Learn more about `targetOrigin` on MDN.](
 * https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#targetorigin).
 *
 * @example
 *
 * ```ts
 * const rpc = createRPC<ParentSchema, IframeSchema>({
 *   transport: await createIframeTransport(iframeElement, {
 *     transportId: "my-iframe"
 *   }),
 *   // ...
 * });
 * ```
 *
 */
export async function createIframeTransport(
  /**
   * The iframe element to communicate with.
   */
  iframe: RPCIframeElement,
  /**
   * Options for the iframe transport.
   */
  options: RPCIframeTransportOptions = {},
): Promise<RPCTransport> {
  options = { ...options }; // the object can be reused with other options
  const { transportId = "default", targetOrigin = "*" } = options;
  const port = await connectToIframe(iframe, transportId, targetOrigin);
  const transport = createTransportFromMessagePort(port, options);

  // the port is already started, so messages that arrive before there is a
  // handler have to be kept
  const earlyMessages: unknown[] = [];
  const earlyTransport = createTransportFromMessagePort(port, options);
  earlyTransport.registerHandler?.((message) => earlyMessages.push(message));

  return {
    ...transport,
    registerHandler(handler: RPCTransportHandler) {
      earlyTransport.unregisterHandler?.();
      transport.registerHandler?.(handler);
      // wait until the code that is setting up the RPC has finished
      for (const message of earlyMessages.splice(0))
        queueMicrotask(() => handler(message));
    },
  };
}

async function waitForInit(
  id: string | number,
  allowedOrigin: string | readonly string[],
) {
  const allowedOrigins = [allowedOrigin].flat();
  return new Promise<MessagePort>((resolve) => {
    window.addEventListener("message", function init(event) {
      const { data, origin, ports, source } = event;
      const [port] = ports;
      if (source !== window.parent || data?.[IFRAME_MSG_KEY] !== id || !port)
        return;
      if (!allowedOrigins.includes("*") && !allowedOrigins.includes(origin))
        return;
      window.removeEventListener("message", init);
      resolve(port);
    });
  });
}

/**
 * Options for the iframe parent transport.
 */
export type RPCIframeParentTransportOptions = Omit<
  RPCMessagePortTransportOptions,
  "transportId" | "remotePort"
> & {
  /**
   * An identifier for the transport. This is used to match the iframe with
   * the parent window. If not set, a default value will be used when establishing
   * the connection.
   */
  transportId?: string | number;

  /**
   * The origin of the parent window, or a list of them. Connections from pages
   * with any other origin are ignored. They must be written like in
   * [`event.origin`](https://developer.mozilla.org/en-US/docs/Web/API/MessageEvent/origin):
   * `"https://example.com"`, without a slash at the end.
   *
   * @default "*"
   */
  allowedOrigin?: string | readonly string[];
};

/**
 * Creates a transport to communicate with the parent window from an iframe. This
 * is an asynchronous process because it requires waiting for the parent window
 * to connect to the iframe.
 *
 * The parent window must use `createIframeTransport` with the same
 * `transportId` (if set).
 *
 * Only the parent window can connect. If the iframe can be embedded by pages
 * that you don't trust, set the `allowedOrigin` option.
 *
 * Using the `transportId` option is recommended to avoid conflicts with other
 * connections.
 *
 * @example
 *
 * ```ts
 * const rpc = createRPC<IframeSchema, ParentSchema>({
 *   transport: await createIframeParentTransport({ transportId: "my-iframe" }),
 *   // ...
 * });
 * ```
 */
export async function createIframeParentTransport(
  options: RPCIframeParentTransportOptions = {},
) {
  options = { ...options }; // the object can be reused with other options
  const { transportId = "default", allowedOrigin = "*" } = options;
  const port = await waitForInit(transportId, allowedOrigin);
  port.postMessage(IFRAME_READY_MSG);
  return createTransportFromMessagePort(port, options);
}
