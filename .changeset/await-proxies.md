---
"rpc-anywhere": major
---

Returning `rpc.request` or `rpc.send` from an async function works. Before, it hung and sent a request or a message called `then`.

If you have a request or a message called `then`, use `rpc.request("then", params)` or `rpc.send("then", payload)`. `rpc.request.then` and `rpc.send.then` don't exist anymore, also in the types.
