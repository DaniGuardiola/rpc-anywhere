---
"rpc-anywhere": patch
---

When a message listener throws, the others are still called. The error is still reported as an unhandled rejection.
