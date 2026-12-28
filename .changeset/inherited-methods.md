---
"rpc-anywhere": patch
---

Requests can no longer call what every object inherits. For example, `rpc.request("toString")` succeeded in the other end. Now it is rejected, or handled by the `_` fallback, like any other request without a handler.
