---
"rpc-anywhere": major
---

`createServerRPC` now returns only what a server can do. `request`, `addMessageListener` and the like are gone from its type. There was nothing to use them with, because the schema of a client is empty. If you use them, switch to `createRPC` with a schema for each end.
