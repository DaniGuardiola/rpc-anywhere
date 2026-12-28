---
"rpc-anywhere": major
---

Messages that were not sent by an RPC are ignored. Before, each one was an unhandled error, for example when something else used the same window. The `onReceive` debug hook is not called for them either.
