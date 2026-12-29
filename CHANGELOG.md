# RPC Anywhere

## 2.0.0

### Major Changes

- Returning `rpc.request` or `rpc.send` from an async function works. Before, it hung and sent a request or a message called `then`.
  
  If you have a request or a message called `then`, use `rpc.request("then", params)` or `rpc.send("then", payload)`. `rpc.request.then` and `rpc.send.then` don't exist anymore, also in the types.
- The package is now ESM only. In Node.js, it needs version 22.12 or later, which can also load ES modules with `require()`. If you use a tool that can't, switch to `import()`.
  
  TypeScript files that compile to CommonJS with `"module": "nodenext"` need TypeScript 5.8 or later. In Jest, set `transformIgnorePatterns` to `["/node_modules/(?!(.pnpm|rpc-anywhere)/)"]`, so that Babel transforms the package. The Babel config has to be a `babel.config.js`.
- Iframes only accept connections from their parent window. Before, any other window that could reach the iframe was able to connect first. If you connect to an iframe from a window that is not its direct parent, use `createTransportFromMessagePort` instead.
  
  There is also a new `allowedOrigin` option in `createIframeParentTransport`, to choose which sites can connect: `createIframeParentTransport({ allowedOrigin: "https://example.com" })`.
- Messages that don't have the format of an RPC message are ignored. Before, each one was an unhandled error, for example when something else used the same window, and some could settle a request. The `onReceive` debug hook is not called for them either. If other code sends messages with the same format, use the `transportId` or `filter` options.
- `createServerRPC` now returns only what a server can do. `request`, `addMessageListener` and the like are gone from its type. There was nothing to use them with, because the schema of a client is empty. If you use them, switch to `createRPC` with a schema for each end.
- Importing the package no longer adds browser types to your project, and it has no dependencies. Before, `Window`, `document`, `importScripts` and others were available everywhere, even in Bun or Node.js projects. ([#31](https://github.com/DaniGuardiola/rpc-anywhere/issues/31))
  
  If your code uses browser APIs and stops type checking, add `"dom"` to `lib` in your `tsconfig.json`. If it uses `browser` or `chrome` types from an extension, install `@types/webextension-polyfill` or `@types/chrome`.
  
  Transports now accept any object with the right methods, and all of them are still exported from `rpc-anywhere`. In a `filter`, the event only has the properties of a `MessageEvent` (`data`, `origin`, `source`, `ports` and `lastEventId`). To use others, annotate it: `filter: (event: MessageEvent) => ...`. In the browser extension transport, the `port` that `filter` receives only has `name`, `sender`, `postMessage` and `onMessage`, and you can annotate it with the type from your extension types in the same way.
  
  `createTransportFromMessagePort` needs an object with `postMessage`, or the `remotePort` option. For example, `navigator.serviceWorker` can only receive messages, so passing it alone is now a type error. Before, it failed when something was sent.

### Minor Changes

- You can set `maxRequestTime` for only one request: `rpc.request("name", params, { maxRequestTime: 5000 })`.

### Patch Changes

- `filter` and `transportId` can be used together. Before, every message was an unhandled error.
- Requests can no longer call what every object inherits. For example, `rpc.request("toString")` succeeded in the other end. Now it is rejected, or handled by the `_` fallback, like any other request without a handler.
- A `maxRequestTime` of more than 24 days works. Before, requests timed out immediately.
- When a message listener throws, the others are still called. The error is still reported as an unhandled rejection.

## 1.7.1

### Patch Changes

Compatible with 1.7.0 on the other end of the connection.

- Fix: requests are rejected right away when the handler throws something other than a local `Error` (a string, an error from another window or `vm` context...), or when its response can't be sent (e.g. it contains a function). Before, they timed out, with an unhandled rejection in the handler's end, which is the one that needs 1.7.1. ([#33](https://github.com/DaniGuardiola/rpc-anywhere/issues/33), based on the work of horror894 in [#34](https://github.com/DaniGuardiola/rpc-anywhere/pull/34))
- Fix: memory leak in the end that makes requests. Every request was kept in memory after it finished. ([#33](https://github.com/DaniGuardiola/rpc-anywhere/issues/33), also based on the work of horror894)
- Fix: `createIframeTransport` works with cross-origin iframes that have already loaded, instead of throwing a `SecurityError`. ([#29](https://github.com/DaniGuardiola/rpc-anywhere/issues/29))
- Fix: iframe transports keep the messages that arrive before they are passed to an RPC instance, on both ends.
- Fix: `addMessageListener`, `request` and other methods are no longer missing from the types in projects without `strictNullChecks`. ([#28](https://github.com/DaniGuardiola/rpc-anywhere/issues/28))
- Fix: `createTransportFromMessagePort` starts `MessagePort`s, so calling `port.start()` is not necessary anymore.
- Fix: `0` and `""` work as a `transportId`. Both ends need 1.7.1 for this one.
- Fix: calling `start()` twice on a transport bridge no longer duplicates messages.
- Fix: type errors in the README example, and wrong `createTransportFromMessagePort` calls and a missing variable in the documentation.

## 1.7.0

### Minor Changes

- a8a6c04: Fix: detect if iframes are already loaded.

## 1.6.0

### Minor Changes

- e76f323: Added iframe transport.
- e76f323: Updated demo to use the new iframe transport.
- e76f323: Improved README and added better examples.
- e76f323: Added worker transport.
- e76f323: Added broadcast channel transport.
- e76f323: Improved documentation.
- e76f323: Improved the `createTransportFromMessagePort` API.

## 1.5.0

### Minor Changes

- db13394: Publish CJS version.

## 1.4.0

### Minor Changes

- fefe796: Fixed message port transport.
- fefe796: Added debug hooks for logging and debugging.
- 14c38f9: Support "void" in RPCSchema, useful for inferring from request handler when there are no messages.
- fefe796: Added a cool demo!
- 14c38f9: Updated and improved documentation.

### Patch Changes

- fefe796: Better naming for low-level message types.
- 14c38f9: Improve test coverage.
- fefe796: Reduced chance of colision for the transport id key.

## 1.3.4

### Patch Changes

- 4046d0b: Fix: transport utils - ID and filter exclusivity check.

## 1.3.3

### Patch Changes

- 1c92feb: Fix: createTransportFromBrowserRuntimePort send function will actually send now.

## 1.3.2

### Patch Changes

- 2e447f8: Fix: better filter type for `createTransportFromBrowserRuntimePort`'s `filter` option.

## 1.3.1

### Patch Changes

- 4058d02: Fix: better browser runtime port transport port type.

## 1.3.0

### Minor Changes

- df6222f: Added transport identification options to browser runtime port transport.
- df6222f: Merged `request` and `requestProxy` into `request`.
- df6222f: Added transport utils to simplify the creation of identifiable transports.
- df6222f: Refactored from class to functions.

  - `new RPC()` -> `createRPC()`
  - `RPC.asClient()` -> `createClientRPC()`
  - `RPC.asServer()` -> `createServerRPC()`

- df6222f: Added proxy API for message sending.
- df6222f: New feature: transport bridges.
- df6222f: Centralized transport methods in transport object.
- df6222f: Added `proxy` property.
- df6222f: Added message port transport (iframes, window objects, service workers, etc)
- df6222f: Added `requestProxy` and `sendProxy` with "just the proxy" types.
- df6222f: Greatly improved type safety: schema dependent methods and options.

### Patch Changes

- df6222f: Improved documentation.
- df6222f: Added (very!) exhaustive type tests.
- df6222f: Added JSDoc tests.
- df6222f: Fix: invalid message payload type inference.
- df6222f: Improved unit tests.

## 1.2.0

### Minor Changes

- f9d8b76: Improved types, including a fix that caused errors in correct request handlers when the request was defined as "void" in the schema.

### Patch Changes

- f9d8b76: Bumped dependencies to latest.

## 1.1.0

### Minor Changes

- 63d54c9: Added JSDoc comments everywhere.

## 1.0.0

### Major Changes

- 708a3b3: Initial release.
