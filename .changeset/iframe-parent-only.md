---
"rpc-anywhere": major
---

Iframes only accept connections from their parent window. Before, any other window that could reach the iframe was able to connect first. If you connect to an iframe from a window that is not its direct parent, use `createTransportFromMessagePort` instead.

There is also a new `allowedOrigin` option in `createIframeParentTransport`, to choose which sites can connect: `createIframeParentTransport({ allowedOrigin: "https://example.com" })`.
