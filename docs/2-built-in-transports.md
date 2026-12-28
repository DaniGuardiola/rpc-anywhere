<div align="left">

[**Previous: RPC**](./1-rpc.md)

</div>
<div align="right">

[**Next: Bridging transports**](./3-bridging-transports.md)

</div>

<h1>Built-in transports</h1>

RPC Anywhere comes with transports for the most common cases. Pass one to `createRPC`, or set it later with `rpc.setTransport(transport)`.

- [Iframes](#iframes)
- [Workers](#workers)
- [Browser extensions](#browser-extensions)
- [Broadcast channels](#broadcast-channels)
- [Message ports, windows and service workers](#message-ports-windows-and-service-workers)

## Options

All of them have these two options. You only need them when something else sends messages through the same place.

- `transportId`: a string or a number that is added to every message. Messages without it are ignored, so it has to be the same in both ends.
- `filter`: a function that is called for every message, and returns `false` to ignore it. It receives the [`MessageEvent`](https://developer.mozilla.org/en-US/docs/Web/API/MessageEvent), except in browser extensions, where it receives the message and the port.

Messages that don't look like the ones from RPC Anywhere are always ignored. But if other code uses the same format, like another RPC on the same window, you need one of these options.

## Iframes

In the page that contains the iframe:

```ts
import { createIframeTransport, createRPC } from "rpc-anywhere";

const iframe = document.querySelector("iframe")!;

const rpc = createRPC<ParentSchema, IframeSchema>({
  transport: await createIframeTransport(iframe, {
    targetOrigin: "https://iframe.example.com",
  }),
});
```

In the iframe:

```ts
import { createIframeParentTransport, createRPC } from "rpc-anywhere";

const rpc = createRPC<IframeSchema, ParentSchema>({
  transport: await createIframeParentTransport({
    allowedOrigin: "https://example.com",
  }),
});
```

Both functions return a promise that resolves when the two ends are connected. The page can call `createIframeTransport` at any time, but the iframe has to call `createIframeParentTransport` before it finishes loading, for example at the top level of its script. If it calls it later, the promise in the page can stay pending.

If there is more than one connection with the same iframe, give each one its own `transportId`. If the code that connects runs in a window that is not the direct parent of the iframe, for example because the iframe is in a popup, use [`createTransportFromMessagePort`](#message-ports-windows-and-service-workers) instead.

### Security

The iframe only accepts connections from its parent window, and after that, all messages go through a private [`MessageChannel`](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel). But by default, neither end checks which page is on the other side. Two options do that:

- `targetOrigin`, in `createIframeTransport`: the origin that the iframe must have. It works like [the one in `postMessage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#targetorigin). Set it if you send anything private, because the iframe could have navigated to another page.
- `allowedOrigin`, in `createIframeParentTransport`: the origin that the parent window must have, or an array of them. Set it if other sites can embed your page and shouldn't be able to use its requests. Write origins like `"https://example.com"`, without a slash at the end.

When the origin is not the right one, the promise stays pending.

Don't use `filter` for this. In iframe transports, `event.origin` and `event.source` are always empty, because the messages come from the private channel.

## Workers

In the page:

```ts
import { createRPC, createWorkerTransport } from "rpc-anywhere";

const worker = new Worker(new URL("./worker.ts", import.meta.url), {
  type: "module",
});

const rpc = createRPC<ParentSchema, WorkerSchema>({
  transport: createWorkerTransport(worker),
});
```

In the worker:

```ts
import { createRPC, createWorkerParentTransport } from "rpc-anywhere";

const rpc = createRPC<WorkerSchema, ParentSchema>({
  transport: createWorkerParentTransport(),
});
```

This is for [dedicated workers](https://developer.mozilla.org/en-US/docs/Web/API/Worker). With a [`SharedWorker`](https://developer.mozilla.org/en-US/docs/Web/API/SharedWorker), use [its message ports](#message-ports-windows-and-service-workers).

## Browser extensions

This works with [runtime ports](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/Port). For example, to connect a content script and a service worker, in the content script:

```ts
import { createRPC, createTransportFromBrowserRuntimePort } from "rpc-anywhere";

const port = browser.runtime.connect({ name: "my-rpc" });

const rpc = createRPC<ScriptSchema, WorkerSchema>({
  transport: createTransportFromBrowserRuntimePort(port),
});
```

In the service worker:

```ts
import { createRPC, createTransportFromBrowserRuntimePort } from "rpc-anywhere";

browser.runtime.onConnect.addListener((port) => {
  if (port.name !== "my-rpc") return;
  const rpc = createRPC<WorkerSchema, ScriptSchema>({
    transport: createTransportFromBrowserRuntimePort(port),
  });
});
```

It works the same with `chrome` instead of `browser`, and with any other kind of runtime port, like the ones for tabs, other extensions or native apps.

You are in charge of the port. In particular, browsers disconnect it when they stop the service worker, and then you need to connect again and call `rpc.setTransport()` with the new port.

It's best to have a port just for the RPC. If you share it, use the `transportId` option.

## Broadcast channels

A [`BroadcastChannel`](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel) connects all the tabs, windows, iframes and workers with the same origin that use the same name:

```ts
import { createRPC, createTransportFromBroadcastChannel } from "rpc-anywhere";

const channel = new BroadcastChannel("my-channel");

const rpc = createRPC<Schema>({
  transport: createTransportFromBroadcastChannel(channel),
});
```

There can be more than two ends, and each message reaches all the others. That is fine for messages, but be careful with requests: all the ends that handle them answer, and only the first answer is used. And because every end numbers its requests from 1, an answer meant for another end can be taken as your own if both have a request in progress.

## Message ports, windows and service workers

`createTransportFromMessagePort` works with any object that has `postMessage(message)` and `addEventListener("message", listener)`. The transports for iframes, workers and broadcast channels use it. If you can use one of those, do.

```ts
import { createRPC, createTransportFromMessagePort } from "rpc-anywhere";

const { port1, port2 } = new MessageChannel();

const rpc = createRPC<Schema>({
  transport: createTransportFromMessagePort(port1),
});
```

`port2` is for the other end. You can [transfer it](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects) to a worker or a window, for example. The transport starts the port when it is passed to an RPC, so you don't have to call `port.start()`.

Sometimes, messages are sent to one object and received in another. For example, a page receives the messages of its service worker in `navigator.serviceWorker`, but sends them to a `ServiceWorker` object. The `remotePort` option is the one to send them to:

```ts
import { createRPC, createTransportFromMessagePort } from "rpc-anywhere";

const { active } = await navigator.serviceWorker.ready;

const rpc = createRPC<PageSchema, WorkerSchema>({
  transport: createTransportFromMessagePort(navigator.serviceWorker, {
    remotePort: active!,
  }),
});
```

Keep in mind:

- Nothing waits for the other end to be ready. What you send to a window before it is listening is lost.
- Windows and service workers can receive messages from many places. Use `transportId` or `filter` to tell them apart, and check `event.origin` or `event.source` in the filter if you need to know who sent them.
- Messages can only be sent to a window with the same origin, because the transport doesn't set a `targetOrigin`. [Iframe transports](#iframes) don't have this limit.

---

<div align="left">

[**Previous: RPC**](./1-rpc.md)

</div>
<div align="right">

[**Next: Bridging transports**](./3-bridging-transports.md)

</div>
