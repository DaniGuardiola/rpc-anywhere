import {
  type _RPCMessagePacket,
  type _RPCMessagePacketFromSchema,
  type _RPCPacket,
  type _RPCRequestPacket,
  type _RPCRequestPacketFromSchema,
  type _RPCResponsePacket,
  type _RPCResponsePacketFromSchema,
  type RPCMessageHandlerFn,
  type RPCMessagePayload,
  type RPCMessagesProxy,
  type RPCRequestHandler,
  type RPCRequestHandlerFn,
  type RPCRequestOptions,
  type RPCRequestResponse,
  type RPCRequestsProxy,
  type RPCSchema,
  type RPCTransport,
  type WildcardRPCMessageHandlerFn,
} from "./types.ts";

const MAX_ID = 1e10;
const DEFAULT_MAX_REQUEST_TIME = 1000;
const MAX_TIMEOUT = 2 ** 31 - 1; // `setTimeout` fires immediately above this

function getErrorMessage(error: unknown): string {
  try {
    const message = (error as { message?: unknown } | null)?.message;
    return typeof message === "string" ? message : String(error);
  } catch {
    // reading a property or converting a thrown value can throw too
    return "Unknown error";
  }
}

/**
 * Whether a message looks like the ones that RPC instances send. Transports can
 * also receive messages from other code, for example when they share a window.
 */
function isRPCPacket(message: any) {
  switch (message?.type) {
    case "request":
      return "id" in message && "method" in message;
    case "response":
      return (
        typeof message.id === "number" && typeof message.success === "boolean"
      );
    case "message":
      return "id" in message;
    default:
      return false;
  }
}

function missingTransportMethodError(methods: string[], action: string) {
  const methodsString = methods.map((method) => `"${method}"`).join(", ");
  return new Error(
    `This RPC instance cannot ${action} because the transport did not provide one or more of these methods: ${methodsString}`,
  );
}

type DebugHooks = {
  /**
   * A function that will be called when the RPC sends a low-level
   * message.
   */
  onSend?: (packet: _RPCPacket) => void;

  /**
   * A function that will be called when the RPC receives a low-level
   * message.
   */
  onReceive?: (packet: _RPCPacket) => void;
};

export type _RPCOptions<Schema extends RPCSchema> = {
  /**
   * A transport object that will be used to send and receive
   * messages.
   */
  transport?: RPCTransport;

  /**
   * The functions that will be used to handle requests.
   */
  requestHandler?: RPCRequestHandler<Schema["requests"]>;

  /**
   * The maximum time to wait for a response to a request, in
   * milliseconds. If exceeded, the promise will be rejected.
   * @default 1000
   */
  maxRequestTime?: number;

  /**
   * A collection of optional functions that will be called when
   * the RPC sends or receives a low-level message. Useful for
   * debugging and logging.
   */
  _debugHooks?: DebugHooks;
};

export function _createRPC<
  Schema extends RPCSchema = RPCSchema,
  RemoteSchema extends RPCSchema = Schema,
>(
  /**
   * The options that will be used to configure the RPC instance.
   */
  options: _RPCOptions<Schema> = {},
) {
  // setters
  // -------

  let debugHooks: DebugHooks = {};

  /**
   * Sets the debug hooks that will be used to debug the RPC instance.
   */
  function _setDebugHooks(newDebugHooks: DebugHooks) {
    debugHooks = newDebugHooks;
  }

  let transport: RPCTransport = {};

  /**
   * Sets the transport that will be used to send and receive requests,
   * responses and messages.
   */
  function setTransport(newTransport: RPCTransport) {
    if (transport.unregisterHandler) transport.unregisterHandler();
    transport = newTransport;
    transport.registerHandler?.(handler);
  }

  let requestHandler: RPCRequestHandlerFn<Schema["requests"]> | undefined =
    undefined;

  /**
   * Sets the function that will be used to handle requests from the
   * remote RPC instance.
   */
  function setRequestHandler(
    /**
     * The function that will be set as the "request handler" function.
     */
    handler: RPCRequestHandler<Schema["requests"]>,
  ) {
    if (typeof handler === "function") {
      requestHandler = handler;
      return;
    }
    requestHandler = (method: keyof Schema["requests"], params: any) => {
      // what every object inherits, like `toString`, is not a handler
      const isInherited =
        method in Object.prototype && !Object.hasOwn(handler, method);
      const handlerFn = isInherited ? undefined : handler[method];
      if (handlerFn) return handlerFn(params);
      const fallbackHandler = handler._;
      if (!fallbackHandler)
        throw new Error(
          `The requested method has no handler: ${method as string}`,
        );
      return fallbackHandler(method, params);
    };
  }

  // options
  // -------

  const { maxRequestTime: defaultMaxRequestTime = DEFAULT_MAX_REQUEST_TIME } =
    options;
  if (options.transport) setTransport(options.transport);
  if (options.requestHandler) setRequestHandler(options.requestHandler);
  if (options._debugHooks) _setDebugHooks(options._debugHooks);

  // requests
  // --------

  let lastRequestId = 0;
  function getRequestId() {
    if (lastRequestId <= MAX_ID) return ++lastRequestId;
    return (lastRequestId = 0);
  }
  const requestListeners = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (error: Error) => void }
  >();
  const requestTimeouts = new Map<number, ReturnType<typeof setTimeout>>();

  /**
   * Sends a request to the remote RPC endpoint and returns a promise
   * with the response.
   */
  function requestFn<Method extends keyof RemoteSchema["requests"]>(
    method: Method,
    ...args: "params" extends keyof RemoteSchema["requests"][Method]
      ? undefined extends RemoteSchema["requests"][Method]["params"]
        ? [
            params?: RemoteSchema["requests"][Method]["params"],
            options?: RPCRequestOptions,
          ]
        : [
            params: RemoteSchema["requests"][Method]["params"],
            options?: RPCRequestOptions,
          ]
      : [params?: undefined, options?: RPCRequestOptions]
  ): Promise<RPCRequestResponse<RemoteSchema["requests"], Method>> {
    const [params, { maxRequestTime = defaultMaxRequestTime } = {}] = args;
    const requestId = getRequestId();
    return new Promise((resolve, reject) => {
      if (!transport.send)
        throw missingTransportMethodError(["send"], "make requests");
      const request: _RPCRequestPacket = {
        type: "request",
        id: requestId,
        method,
        params,
      };
      requestListeners.set(requestId, { resolve, reject });
      const startTimeout = (time: number) => {
        const timeout = setTimeout(
          () => {
            if (time > MAX_TIMEOUT) startTimeout(time - MAX_TIMEOUT);
            else reject(new Error("RPC request timed out."));
          },
          Math.min(time, MAX_TIMEOUT),
        );
        requestTimeouts.set(requestId, timeout);
      };
      if (maxRequestTime !== Infinity) startTimeout(maxRequestTime);
      debugHooks.onSend?.(request);
      transport.send(request);
    }).finally(() => {
      clearTimeout(requestTimeouts.get(requestId));
      requestTimeouts.delete(requestId);
      requestListeners.delete(requestId);
    }) as Promise<any>;
  }

  /**
   * Sends a request to the remote RPC endpoint and returns a promise
   * with the response.
   *
   * It can also be used as a proxy to send requests by using the request
   * name as a property name.
   *
   * @example
   *
   * ```js
   * await rpc.request("methodName", { param: "value" });
   * // or
   * await rpc.request.methodName({ param: "value" });
   * ```
   */
  const request = new Proxy(requestFn, {
    get: (target, prop, receiver) => {
      // a `then` method would make `await` treat this as a promise
      if (prop === "then" || prop in target)
        return Reflect.get(target, prop, receiver);
      // @ts-expect-error Not very important.
      return (params: unknown) => requestFn(prop, params);
    },
  }) as typeof requestFn & RPCRequestsProxy<RemoteSchema["requests"]>;

  const requestProxy = request as RPCRequestsProxy<RemoteSchema["requests"]>;

  // messages
  // --------

  function sendFn<Message extends keyof Schema["messages"]>(
    /**
     * The name of the message to send.
     */
    message: Message,
    ...args: void extends RPCMessagePayload<Schema["messages"], Message>
      ? []
      : undefined extends RPCMessagePayload<Schema["messages"], Message>
        ? [payload?: RPCMessagePayload<Schema["messages"], Message>]
        : [payload: RPCMessagePayload<Schema["messages"], Message>]
  ) {
    const payload = args[0];
    if (!transport.send)
      throw missingTransportMethodError(["send"], "send messages");
    const rpcMessage: _RPCMessagePacket = {
      type: "message",
      id: message as string,
      payload,
    };
    debugHooks.onSend?.(rpcMessage);
    transport.send(rpcMessage);
  }

  /**
   * Sends a message to the remote RPC endpoint.
   *
   * It can also be used as a proxy to send messages by using the message
   * name as a property name.
   *
   * @example
   *
   * ```js
   * rpc.send("messageName", { content: "value" });
   * // or
   * rpc.send.messageName({ content: "value" });
   * ```
   */
  const send = new Proxy(sendFn, {
    get: (target, prop, receiver) => {
      // a `then` method would make `await` treat this as a promise
      if (prop === "then" || prop in target)
        return Reflect.get(target, prop, receiver);
      // @ts-expect-error Not very important.
      return (payload: unknown) => sendFn(prop, payload);
    },
  }) as typeof sendFn & RPCMessagesProxy<Schema["messages"]>;

  const sendProxy = send as RPCMessagesProxy<Schema["messages"]>;

  const messageListeners = new Map<any, Set<(payload: any) => void>>();
  const wildcardMessageListeners = new Set<
    (messageName: any, payload: any) => void
  >();

  /**
   * Adds a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function addMessageListener(
    /**
     * The name of the message to listen to. Use "*" to listen to all
     * messages.
     */
    message: "*",
    /**
     * The function that will be called when a message is received.
     */
    listener: WildcardRPCMessageHandlerFn<RemoteSchema["messages"]>,
  ): void;
  /**
   * Adds a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function addMessageListener<Message extends keyof RemoteSchema["messages"]>(
    /**
     * The name of the message to listen to. Use "*" to listen to all
     * messages.
     */
    message: Message,
    /**
     * The function that will be called when a message is received.
     */
    listener: RPCMessageHandlerFn<RemoteSchema["messages"], Message>,
  ): void;
  /**
   * Adds a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function addMessageListener<Message extends keyof RemoteSchema["messages"]>(
    /**
     * The name of the message to listen to. Use "*" to listen to all
     * messages.
     */
    message: "*" | Message,
    /**
     * The function that will be called when a message is received.
     */
    listener:
      | WildcardRPCMessageHandlerFn<RemoteSchema["messages"]>
      | RPCMessageHandlerFn<RemoteSchema["messages"], Message>,
  ): void {
    if (!transport.registerHandler)
      throw missingTransportMethodError(
        ["registerHandler"],
        "register message listeners",
      );
    if (message === "*") {
      wildcardMessageListeners.add(listener as any);
      return;
    }
    if (!messageListeners.has(message))
      messageListeners.set(message, new Set());
    messageListeners.get(message)?.add(listener as any);
  }

  /**
   * Removes a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function removeMessageListener(
    /**
     * The name of the message to remove the listener for. Use "*" to
     * remove a listener for all messages.
     */
    message: "*",
    /**
     * The listener function that will be removed.
     */
    listener: WildcardRPCMessageHandlerFn<RemoteSchema["messages"]>,
  ): void;
  /**
   * Removes a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function removeMessageListener<
    Message extends keyof RemoteSchema["messages"],
  >(
    /**
     * The name of the message to remove the listener for. Use "*" to
     * remove a listener for all messages.
     */
    message: Message,
    /**
     * The listener function that will be removed.
     */
    listener: RPCMessageHandlerFn<RemoteSchema["messages"], Message>,
  ): void;
  /**
   * Removes a listener for a message (or all if "*" is used) from the
   * remote RPC endpoint.
   */
  function removeMessageListener<
    Message extends keyof RemoteSchema["messages"],
  >(
    /**
     * The name of the message to remove the listener for. Use "*" to
     * remove a listener for all messages.
     */
    message: "*" | Message,
    /**
     * The listener function that will be removed.
     */
    listener:
      | WildcardRPCMessageHandlerFn<RemoteSchema["messages"]>
      | RPCMessageHandlerFn<RemoteSchema["messages"], Message>,
  ): void {
    if (message === "*") {
      wildcardMessageListeners.delete(listener as any);
      return;
    }
    messageListeners.get(message)?.delete(listener as any);
    if (messageListeners.get(message)?.size === 0)
      messageListeners.delete(message);
  }

  // message handling
  // ----------------

  // async so that an error in a listener is reported without stopping the rest
  // eslint-disable-next-line @typescript-eslint/require-await
  async function callListener<Args extends unknown[]>(
    listener: (...args: Args) => void,
    ...args: Args
  ) {
    listener(...args);
  }

  async function handler(
    message:
      | _RPCRequestPacketFromSchema<Schema["requests"]>
      | _RPCResponsePacketFromSchema<RemoteSchema["requests"]>
      | _RPCMessagePacketFromSchema<RemoteSchema["messages"]>,
  ) {
    if (!isRPCPacket(message)) return;
    debugHooks.onReceive?.(message);
    if (message.type === "request") {
      if (!transport.send || !requestHandler)
        throw missingTransportMethodError(
          ["send", "requestHandler"],
          "handle requests",
        );
      const { id, method, params } = message;
      let response: _RPCResponsePacket;
      try {
        response = {
          type: "response",
          id,
          success: true,
          payload: await requestHandler(method, params),
        };
        debugHooks.onSend?.(response);
        transport.send(response);
      } catch (error) {
        // also reached when the transport can't send the payload
        response = {
          type: "response",
          id,
          success: false,
          error: getErrorMessage(error),
        };
        debugHooks.onSend?.(response);
        transport.send(response);
      }
      return;
    }
    if (message.type === "response") {
      const { resolve, reject } = requestListeners.get(message.id) ?? {};
      if (!message.success) reject?.(new Error(message.error));
      else resolve?.(message.payload);
      return;
    }
    if (message.type === "message") {
      for (const listener of wildcardMessageListeners)
        void callListener(listener, message.id, message.payload);
      const listeners = messageListeners.get(message.id);
      if (!listeners) return;
      for (const listener of listeners)
        void callListener(listener, message.payload);
    }
  }

  // proxy
  // -----

  /**
   * A proxy object that can be used to send requests and messages.
   */
  const proxy = { send: sendProxy, request: requestProxy };

  return {
    setTransport,
    setRequestHandler,
    request,
    requestProxy,
    send,
    sendProxy,
    addMessageListener,
    removeMessageListener,
    proxy,
    _setDebugHooks,
  };
}

export type RPCInstance<
  Schema extends RPCSchema = RPCSchema,
  RemoteSchema extends RPCSchema = Schema,
> = ReturnType<typeof _createRPC<Schema, RemoteSchema>>;
