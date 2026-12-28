<p align="center">
  <img alt="The RPC Anywhere logo" src="https://github.com/DaniGuardiola/rpc-anywhere/raw/main/logo.png">
</p>

Call functions in an iframe, a worker or a browser extension as if they were local, with types on both sides.

In a worker:

```ts
// worker.ts
import {
  createRPCRequestHandler,
  createServerRPC,
  createWorkerParentTransport,
  type RPCSchema,
} from "rpc-anywhere";

const requestHandler = createRPCRequestHandler({
  countWords: ({ text }: { text: string }) => text.split(/\s+/).length,
});

export type WorkerSchema = RPCSchema<void, typeof requestHandler>;

createServerRPC<WorkerSchema>({
  transport: createWorkerParentTransport(),
  requestHandler,
});
```

In the page:

```ts
// main.ts
import { createClientRPC, createWorkerTransport } from "rpc-anywhere";
import type { WorkerSchema } from "./worker.ts";

const worker = new Worker(new URL("./worker.ts", import.meta.url), {
  type: "module",
});
const rpc = createClientRPC<WorkerSchema>({
  transport: createWorkerTransport(worker),
});

const words = await rpc.request.countWords({ text: "Hello from the page" });
console.log(words); // 4
```

Your editor suggests `countWords`, checks its parameters, and knows that `words` is a number.

There is also [a demo with an iframe](https://rpc-anywhere.dio.la/).

## Install

```sh
npm install rpc-anywhere
```

It is 2.4 kB, minified and gzipped, with every transport included. Bundlers leave out the ones you don't use. It has no dependencies. It is ESM only, and if you use it in Node.js, it needs version 22.12 or later.

## Both ways

There doesn't have to be a client and a server. With `createRPC`, each end has its own schema, and can do two things:

- **Requests** call a function in the other end, and wait for its result.
- **Messages** are sent without waiting for anything back.

For example, in an iframe:

```ts
// iframe.ts
import {
  createIframeParentTransport,
  createRPC,
  createRPCRequestHandler,
  type RPCSchema,
} from "rpc-anywhere";
import type { ParentSchema } from "./parent.ts";

const requestHandler = createRPCRequestHandler({
  greet: ({ name }: { name: string }) => `Hello, ${name}!`,
});

export type IframeSchema = RPCSchema<
  { messages: { buttonClicked: { button: string } } },
  typeof requestHandler
>;

const rpc = createRPC<IframeSchema, ParentSchema>({
  transport: await createIframeParentTransport(),
  requestHandler,
});

document.querySelector("button")?.addEventListener("click", () => {
  rpc.send.buttonClicked({ button: "blue" });
});

rpc.addMessageListener("userLoggedIn", ({ name }) => {
  console.log(`${name} logged in`);
});
```

And in the page that contains it:

```ts
// parent.ts
import { createIframeTransport, createRPC, type RPCSchema } from "rpc-anywhere";
import type { IframeSchema } from "./iframe.ts";

export type ParentSchema = RPCSchema<{
  messages: { userLoggedIn: { name: string } };
}>;

const iframe = document.querySelector("iframe")!;
const rpc = createRPC<ParentSchema, IframeSchema>({
  transport: await createIframeTransport(iframe),
});

console.log(await rpc.request.greet({ name: "world" })); // Hello, world!

rpc.send.userLoggedIn({ name: "Dani" });

rpc.addMessageListener("buttonClicked", ({ button }) => {
  console.log(`The ${button} button was clicked`);
});
```

You can write the types of the requests by hand, like the ones of the messages, or get them from the request handler as above.

## Transports

A transport is how messages get to the other end. These are included:

| Between                                                                | Use                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A page and an iframe                                                   | `createIframeTransport` and, in the iframe, `createIframeParentTransport` |
| A page and a worker                                                    | `createWorkerTransport` and, in the worker, `createWorkerParentTransport` |
| The parts of a browser extension                                       | `createTransportFromBrowserRuntimePort`                                   |
| Tabs, windows and workers with the same origin                         | `createTransportFromBroadcastChannel`                                     |
| Message ports, service workers, and anything else with `postMessage()` | `createTransportFromMessagePort`                                          |

For anything else, like WebSockets or Electron IPC, [write your own](./docs/4-creating-a-custom-transport.md). It is an object with a function to send messages and another one to receive them.

## Good to know

- Requests time out after one second. Set `maxRequestTime`, in milliseconds, to change it for all of them, or for only one: `rpc.request("countWords", { text }, { maxRequestTime: 5000 })`.
- When a function throws, the request rejects with a new `Error` that has the same message. The rest of the original error is lost.
- Types are not checked when the code runs. If you don't trust the other end, validate what it sends.
- By default, `createIframeTransport` connects to whatever page is in the iframe, and `createIframeParentTransport` to whatever page contains it. Set `targetOrigin` in the first and `allowedOrigin` in the second to choose who they talk to.

## Documentation

- [RPC](./docs/1-rpc.md): schemas, requests, messages, and every option.
- [Built-in transports](./docs/2-built-in-transports.md)
- [Bridging transports](./docs/3-bridging-transports.md), when messages have to go through somewhere else on their way.
- [Creating a custom transport](./docs/4-creating-a-custom-transport.md)
- [API reference](https://www.jsdocs.io/package/rpc-anywhere)

The RPC in [Electrobun](https://github.com/blackboardsh/electrobun) is based on RPC Anywhere, and [Teampilot AI](https://teampilot.ai/) uses it.

## Contributing

Contributions are welcome! Before big changes, please [open an issue](https://github.com/DaniGuardiola/rpc-anywhere/issues) so we can talk about them first.

You need [Bun](https://bun.com) 1.5 or later, and Chrome to run the tests, except on macOS.

```sh
bun install
bun check && bun lint && bun fmt && bun test
bun demo # open the address that it prints
```

The [demo](https://rpc-anywhere.dio.la/) is built from `main` and deployed by Cloudflare Pages on every push. It uses Bun 1.4.2, with `SKIP_DEPENDENCY_INSTALL=true`, this command, and `dist-demo` as the output directory:

```sh
bun install --ignore-scripts --frozen-lockfile && bun run build-pages
```
