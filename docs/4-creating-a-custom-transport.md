<div align="left">

[**Previous: Bridging transports**](./3-bridging-transports.md)

</div>

<h1>Creating a custom transport</h1>

An RPC transport is the channel through which messages are sent and received between point A and point B. The specific implementation depends on the context, but the requirements to create a transport that an RPC instance can use are always the same:

- Provide a `send` function that takes an arbitrary message and sends it to the other endpoint.
- Provide a `registerHandler` method that takes ("registers") a callback and calls it whenever a message is received from the other endpoint.
- Provide an `unregisterHandler` method that removes or deactivates the previously set handler. This might be necessary if the transport is updated at runtime (through `rpc.setTransport(transport)`), as it is called as a way to clean up the previous transport's handler before registering the new handler.

For example, this is a transport for a `WebSocket`:

```ts
import type { RPCTransport } from "rpc-anywhere";

export function createTransportFromWebSocket(socket: WebSocket): RPCTransport {
  let listener: ((event: MessageEvent<string>) => void) | undefined;
  return {
    send(message) {
      socket.send(JSON.stringify(message));
    },
    registerHandler(handler) {
      listener = (event) => handler(JSON.parse(event.data));
      socket.addEventListener("message", listener);
    },
    unregisterHandler() {
      if (listener) socket.removeEventListener("message", listener);
    },
  };
}
```

It is a function, so each transport has its own `listener` variable. `unregisterHandler` needs it to remove the listener later.

This one sends everything as JSON, so it only supports what JSON does. Messages are plain objects, and what you pass as parameters, responses and message contents is inside of them as is. Also, `send` fails until the socket is open, so wait for its `open` event before you send anything.

Depending on the context, there is something else to consider: certain ways to send and receive messages can be used by multiple sources, like other transports, libraries, user code, etc. This can result in issues because the transport might receive messages that are not meant for it.

For example, an iframe can send messages to its parent window with `window.parent.postMessage(message)`, and the parent window receives them with `window.addEventListener("message", handler)`. If multiple sources send messages to the same window, the handler will be called for all of them, even if they are not meant for the transport.

RPC instances ignore messages that don't look like the ones from another RPC instance, but they can't tell two RPC connections apart.

There are many ways to solve this problem, like including a unique ID in messages or filtering by checking some contextual information (e.g. a window message event's `origin` property). If you think this might be relevant for your transport, consider adding some way to differentiate a transport's messages from others.

All built-in transports provide ways to achieve this by either providing a unique ID or a custom filtering function. They use [a few utilities](../src/transport-utils.ts) that are also available for you to use. If you want to see how they work, [check out the source of the built-in transports](../src/transports), as well as [the source of the utilities](../src/transport-utils.ts).

---

<div align="left">

[**Previous: Bridging transports**](./3-bridging-transports.md)

</div>
