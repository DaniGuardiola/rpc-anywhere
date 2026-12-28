import {
  createTransportFromMessagePort,
  type RPCMessagePortTransportOptions,
} from "./message-port.ts";
import { type RPCTransport, type RPCTransportHandler } from "../types.ts";

const IFRAME_MSG_KEY = "[iframe-transport]";
const IFRAME_READY_MSG = "[iframe-transport-ready]";

const MIN_RETRY_DELAY = 50;
const MAX_RETRY_DELAY = 60000;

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
  addEventListener(type: "load", listener: () => void): void;
  removeEventListener(type: "load", listener: () => void): void;
};

/**
 * Whether the iframe is known to be loading. It can't be known if it is
 * cross-origin, because `contentDocument` is `null` then.
 */
function isLoading({ contentDocument }: RPCIframeElement) {
  return (
    contentDocument !== null &&
    (contentDocument.URL === "about:blank" ||
      contentDocument.readyState !== "complete")
  );
}

/**
 * Connects to the iframe by sending it ports until it answers through one of
 * them. A single port is not enough because there is no way to know whether
 * the iframe is already listening.
 */
async function connectToIframe(
  iframe: RPCIframeElement,
  id: string | number,
  targetOrigin: string,
) {
  return new Promise<MessagePort>((resolve, reject) => {
    const ports: MessagePort[] = [];
    let retryTimeout: ReturnType<typeof setTimeout>;
    let loaded = false;

    function handleLoad() {
      loaded = true;
      clearTimeout(retryTimeout);
      sendPort(MIN_RETRY_DELAY);
    }

    function stop(connectedPort?: MessagePort) {
      clearTimeout(retryTimeout);
      iframe.removeEventListener("load", handleLoad);
      for (const port of ports) if (port !== connectedPort) port.close();
    }

    function sendPort(retryDelay: number) {
      retryTimeout = setTimeout(
        () => sendPort(Math.min(retryDelay * 1.5, MAX_RETRY_DELAY)),
        retryDelay,
      );
      loaded = loaded || !isLoading(iframe);
      if (!loaded || !iframe.contentWindow) return;
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      port1.addEventListener("message", function ready(event) {
        if (event.data !== IFRAME_READY_MSG) return;
        port1.removeEventListener("message", ready);
        stop(port1);
        resolve(port1);
      });
      port1.start();
      try {
        const message = { [IFRAME_MSG_KEY]: id };
        iframe.contentWindow.postMessage(message, targetOrigin, [port2]);
      } catch (error) {
        stop();
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- it comes from postMessage
        reject(error);
      }
    }

    iframe.addEventListener("load", handleLoad);
    sendPort(MIN_RETRY_DELAY);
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
   * The target origin of the iframe. This is used to restrict the domains
   * that can communicate with the iframe. If not set, the iframe will accept
   * messages from any origin. [Learn more about `targetOrigin` on MDN.](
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
 * The target iframe must use `createIframeParentTransport` with a matching
 * `transportId` or `filter` option (if set).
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
  const { transportId = "default", targetOrigin = "*" } = options;
  const port = await connectToIframe(iframe, transportId, targetOrigin);
  const transport = createTransportFromMessagePort(port, options);

  // the port is already started, so messages that arrive before there is a
  // handler have to be kept
  const earlyEvents: MessageEvent[] = [];
  const keepEvent = (event: MessageEvent) => earlyEvents.push(event);
  port.addEventListener("message", keepEvent);

  return {
    ...transport,
    registerHandler(handler: RPCTransportHandler) {
      port.removeEventListener("message", keepEvent);
      transport.registerHandler?.(handler);
      // wait until the code that is setting up the RPC has finished
      queueMicrotask(() => {
        for (const event of earlyEvents.splice(0)) port.dispatchEvent(event);
      });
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
 * The parent window must use `createIframeTransport` with a matching
 * `transportId` or `filter` option (if set).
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
  const { transportId = "default", allowedOrigin = "*" } = options;
  const port = await waitForInit(transportId, allowedOrigin);
  port.postMessage(IFRAME_READY_MSG);
  return createTransportFromMessagePort(port, options);
}
