---
"rpc-anywhere": patch
---

Returning `rpc.request` or `rpc.send` from an async function works. Before, it hung and sent a request or a message called `then`.
