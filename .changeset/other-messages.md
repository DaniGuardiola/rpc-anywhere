---
"rpc-anywhere": major
---

Messages that don't have the format of an RPC message are ignored. Before, each one was an unhandled error, for example when something else used the same window, and some could settle a request. The `onReceive` debug hook is not called for them either. If other code sends messages with the same format, use the `transportId` or `filter` options.
