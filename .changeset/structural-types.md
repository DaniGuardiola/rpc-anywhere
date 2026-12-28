---
"rpc-anywhere": major
---

Importing the package no longer adds browser types to your project, and it has no dependencies. Before, `Window`, `document`, `importScripts` and others were available everywhere, even in Bun or Node.js projects. ([#31](https://github.com/DaniGuardiola/rpc-anywhere/issues/31))

If your code uses browser APIs and stops type checking, add `"dom"` to `lib` in your `tsconfig.json`. If it uses `browser` or `chrome` types from an extension, install `@types/webextension-polyfill` or `@types/chrome`.

Transports now accept any object with the right methods, and all of them are still exported from `rpc-anywhere`. In a `filter`, the event only has the properties of a `MessageEvent` (`data`, `origin`, `source`, `ports` and `lastEventId`). To use others, annotate it: `filter: (event: MessageEvent) => ...`. In the browser extension transport, the `port` that `filter` receives only has `name`, `sender`, `postMessage` and `onMessage`, and you can annotate it with the type from your extension types in the same way.

`createTransportFromMessagePort` needs an object with `postMessage`, or the `remotePort` option. For example, `navigator.serviceWorker` can only receive messages, so passing it alone is now a type error. Before, it failed when something was sent.
